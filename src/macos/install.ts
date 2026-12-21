import { execFile } from 'node:child_process';
import { renameSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export function replaceBundle(target: string, staged: string, backup: string) {
    renameSync(target, backup);
    try {
        renameSync(staged, target);
    } catch (error) {
        renameSync(backup, target);
        throw error;
    }
}

// The caller verifies GitHub's digest before this image is mounted.
export async function installImage(image: string, version: string, target: string, backups: string) {
    const stage = await mkdtemp(join(dirname(target), '.soundcloud-update-'));
    const mount = join(stage, 'volume');
    const staged = join(stage, 'SoundCloud.app');
    try {
        await mkdir(mount);
        await run('/usr/bin/hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, image]);
        try {
            await run('/usr/bin/ditto', ['--norsrc', '--noextattr', join(mount, 'SoundCloud.app'), staged]);
        } finally {
            await run('/usr/bin/hdiutil', ['detach', mount]);
        }
        await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', staged]);
        const plist = join(staged, 'Contents/Info.plist');
        for (const [key, expected] of [
            ['CFBundleIdentifier', 'com.richardhbtz.soundcloud-rpc'],
            ['CFBundleShortVersionString', version],
            ['CFBundleExecutable', 'SoundCloud'],
        ]) {
            const { stdout } = await run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist]);
            if (stdout.trim() !== expected) throw new Error('Unexpected installer metadata: ' + key);
        }
        const { stdout } = await run('/usr/bin/file', ['-b', join(staged, 'Contents/MacOS/SoundCloud')]);
        if (!stdout.includes('arm64')) throw new Error('This update is not for Apple Silicon.');
        // Probe the staged Electron runtime before moving the working installation.
        await run(
            join(staged, 'Contents/MacOS/SoundCloud'),
            [
                '-e',
                `const load = require('module').createRequire(process.resourcesPath + '/app.asar/package.json');
            load('cross-fetch');
            load('electron-updater');
            load('tldts-experimental');`,
            ],
            { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 90000 },
        );
        await mkdir(backups, { recursive: true });
        const backupDir = await mkdtemp(join(backups, 'before-' + version + '-'));
        replaceBundle(target, staged, join(backupDir, 'SoundCloud.app'));
    } finally {
        await rm(stage, { recursive: true, force: true }).catch(console.error);
    }
}
