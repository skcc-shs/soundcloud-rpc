import { app, dialog, shell } from 'electron';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { installImage } from './install';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

const repo = 'skcc-shs/soundcloud-rpc';
const releases = `https://github.com/${repo}/releases`;
let busy = false;
type Phase = 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'installing' | 'error';
let state: { phase: Phase; latest?: string; percent?: number } = { phase: 'idle' };
const views = new Set<Electron.WebContents>();

function sendState(view: Electron.WebContents) {
    if (view.isDestroyed()) return;
    const { phase, latest, percent } = state;
    const [label, description] = {
        idle: ['Check for Updates', 'Check GitHub for a new version.'],
        checking: ['Checking…', 'Looking for updates…'],
        current: ['Check for Updates', 'You’re up to date.'],
        available: ['Update & Restart', `SoundCloud ${latest} is available. Playback will stop on restart.`],
        downloading: [
            percent === undefined ? 'Downloading…' : `Downloading ${percent}%`,
            `Getting SoundCloud ${latest}…`,
        ],
        installing: ['Installing…', 'SoundCloud will restart shortly.'],
        error: [latest ? 'Retry Update' : 'Try Again', 'Update failed. Please try again.'],
    }[phase];
    view.send('mac-update-state', {
        current: app.getVersion(),
        latest,
        installVersion: phase === 'available' ? latest : undefined,
        label,
        description,
        busy: ['checking', 'downloading', 'installing'].includes(phase),
    });
}

export function attachUpdateView(view: Electron.WebContents) {
    views.add(view);
    view.on('did-finish-load', () => sendState(view));
    view.once('destroyed', () => views.delete(view));
}

function publish(next: typeof state) {
    state = next;
    views.forEach(sendState);
}

export function requestUpdate(event: Electron.IpcMainEvent, displayedVersion?: string) {
    if (!views.has(event.sender) || event.senderFrame !== event.sender.mainFrame) return;
    const selected = state.phase === 'available' && displayedVersion === state.latest ? displayedVersion : undefined;
    return checkMacUpdate(true, selected);
}

interface Release {
    tag_name: string;
    assets: { name: string; digest: string }[];
}

export function selectInstaller(current: string, release: Release) {
    if (!/^v\d+\.\d+\.\d+$/.test(release.tag_name)) throw new Error('Unexpected release tag');
    const version = release.tag_name.slice(1);
    const installed = current.split('.').map(Number);
    const parts = version.split('.').map(Number);
    const index = parts.findIndex((value, i) => value !== installed[i]);
    if (index === -1 || parts[index] < installed[index]) return;

    const name = `soundcloud-${version}-mac.dmg`;
    const asset = release.assets.find((item) => item.name === name);
    if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) throw new Error('Missing verified Mac installer');
    return { name, version, digest: asset.digest, url: `${releases}/download/v${version}/${name}` };
}

async function downloadAndInstall(installer: NonNullable<ReturnType<typeof selectInstaller>>) {
    const dir = await mkdtemp(join(app.getPath('temp'), 'soundcloud-update-'));
    const file = join(dir, installer.name);
    try {
        const response = await fetch(installer.url, { signal: AbortSignal.timeout(600000) });
        if (!response.ok || !response.body) throw new Error(`Download failed (${response.status})`);
        const hash = createHash('sha256');
        const size = Number(response.headers.get('content-length'));
        let received = 0;
        await pipeline(
            response.body,
            async function* (chunks) {
                for await (const chunk of chunks) {
                    received += chunk.byteLength;
                    const percent = Math.min(100, Math.floor((100 * received) / size));
                    if (size > 0 && state.percent !== percent) publish({ ...state, percent });
                    hash.update(chunk);
                    yield chunk;
                }
            },
            createWriteStream(file, { flags: 'wx' }),
        );
        if ('sha256:' + hash.digest('hex') !== installer.digest) throw new Error('Installer checksum mismatch');
        publish({ phase: 'installing', latest: installer.version });
        const target = join(process.resourcesPath, '../..');
        if (!app.isPackaged || target !== '/Applications/SoundCloud.app' || process.arch !== 'arm64')
            throw new Error('Install the Apple Silicon app in /Applications to update in place.');
        await installImage(file, installer.version, target, join(app.getPath('userData'), 'backups'));
    } finally {
        await rm(dir, { recursive: true, force: true }).catch(console.error);
    }
}

// Release the singleton before quitting. macOS can keep an Electron process around
// after its windows close, so waiting on the old PID indefinitely would strand the user.
async function restartMacApp() {
    const helper = spawn(
        '/bin/sh',
        [
            '-c',
            'for i in 1 2 3 4 5 6 7 8; do kill -0 "$1" 2>/dev/null || break; /bin/sleep 0.5; done; exec /usr/bin/open -n "$2"',
            'soundcloud-restart',
            String(process.pid),
            '/Applications/SoundCloud.app',
        ],
        { detached: true, stdio: 'ignore', cwd: '/' },
    );
    await new Promise<void>((resolve, reject) => {
        helper.once('error', reject);
        helper.once('spawn', resolve);
    });
    helper.unref();
    app.releaseSingleInstanceLock();
    app.quit();
}

export async function checkMacUpdate(manual: boolean, selected?: string) {
    if (busy) {
        if (manual) await dialog.showMessageBox({ message: 'An update check or download is already in progress.' });
        return;
    }
    busy = true;
    const previous = state.latest;
    publish({ phase: 'checking', latest: previous });
    try {
        const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
            signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
        const current = app.getVersion();
        const installer = selectInstaller(current, (await response.json()) as Release);
        if (!installer) {
            publish({ phase: 'current' });
            if (manual) await dialog.showMessageBox({ message: `SoundCloud ${current} is up to date.` });
            return;
        }
        publish({ phase: 'available', latest: installer.version });
        if (!manual) return;
        // A version-specific click authorizes only the release displayed when the button was pressed.
        if (selected !== installer.version) {
            const choice = await dialog.showMessageBox({
                message: `SoundCloud ${installer.version} is available`,
                detail: `Installed version: ${current}. SoundCloud will download the update, back up the current app and restart. Playback will stop.`,
                buttons: ['Update and Restart', 'Later'],
                cancelId: 1,
            });
            if (choice.response !== 0) return;
        }
        publish({ phase: 'downloading', latest: installer.version });
        await downloadAndInstall(installer);
        await restartMacApp();
    } catch (error) {
        console.error('Mac update failed', error);
        publish({ phase: 'error', latest: state.latest });
        if (manual) {
            const choice = await dialog.showMessageBox({
                message: 'Could not complete the update',
                detail: String(error),
                buttons: ['Close', 'View Releases'],
                cancelId: 0,
            });
            if (choice.response === 1) await shell.openExternal(releases);
        }
    } finally {
        busy = false;
    }
}
