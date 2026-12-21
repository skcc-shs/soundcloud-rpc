import { app, dialog, shell } from 'electron';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

const repo = 'skcc-shs/soundcloud-rpc';
const releases = `https://github.com/${repo}/releases`;
let busy = false;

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

async function downloadAndOpen(installer: NonNullable<ReturnType<typeof selectInstaller>>) {
    const dir = await mkdtemp(join(app.getPath('temp'), 'soundcloud-update-'));
    const file = join(dir, installer.name);
    try {
        const response = await fetch(installer.url, { signal: AbortSignal.timeout(600000) });
        if (!response.ok || !response.body) throw new Error(`Download failed (${response.status})`);
        const hash = createHash('sha256');
        await pipeline(
            response.body,
            async function* (chunks) {
                for await (const chunk of chunks) {
                    hash.update(chunk);
                    yield chunk;
                }
            },
            createWriteStream(file, { flags: 'wx' }),
        );
        if ('sha256:' + hash.digest('hex') !== installer.digest) throw new Error('Installer checksum mismatch');
        const error = await shell.openPath(file);
        if (error) throw new Error(error);
    } catch (error) {
        await rm(dir, { recursive: true, force: true });
        throw error;
    }
}

export async function checkMacUpdate(manual: boolean) {
    if (busy) {
        if (manual) await dialog.showMessageBox({ message: 'An update check or download is already in progress.' });
        return;
    }
    busy = true;
    let requested = manual;
    try {
        const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
            signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
        const current = app.getVersion();
        const installer = selectInstaller(current, (await response.json()) as Release);
        if (!installer) {
            if (manual) await dialog.showMessageBox({ message: `SoundCloud ${current} is up to date.` });
            return;
        }
        const choice = await dialog.showMessageBox({
            message: `SoundCloud ${installer.version} is available`,
            detail: `Installed version: ${current}. After the disk image opens, quit SoundCloud and drag the new app into Applications to replace it.`,
            buttons: ['Download and Open Installer', 'Later'],
            cancelId: 1,
        });
        if (choice.response !== 0) return;
        requested = true;
        await downloadAndOpen(installer);
    } catch (error) {
        console.error('Mac update failed', error);
        if (requested) {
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
