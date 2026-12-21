import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { dialog } from 'electron';
import { attachUpdateView, checkMacUpdate, selectInstaller } from './update';

vi.mock('electron', () => ({
    app: { getVersion: () => '0.2.9' },
    dialog: { showMessageBox: vi.fn(async () => ({ response: 1 })) },
}));

const asset = { name: 'soundcloud-0.2.10-mac.dmg', digest: 'sha256:' + 'a'.repeat(64) };
const release = { tag_name: 'v0.2.10', assets: [asset] };

describe('Mac release selection', () => {
    it('compares versions numerically and uses the fork only', () => {
        expect(selectInstaller('0.2.9', release)?.url).toBe(
            'https://github.com/skcc-shs/soundcloud-rpc/releases/download/v0.2.10/soundcloud-0.2.10-mac.dmg',
        );
    });
    it.each(['0.2.10', '0.3.0', '1.0.0'])('never reinstalls or downgrades %s', (current) => {
        expect(selectInstaller(current, release)).toBeUndefined();
    });
    it('rejects a missing installer, invalid checksum or prerelease', () => {
        expect(() => selectInstaller('0.2.9', { ...release, assets: [] })).toThrow();
        expect(() => selectInstaller('0.2.9', { ...release, assets: [{ ...asset, digest: '' }] })).toThrow();
        expect(() => selectInstaller('0.2.9', { ...release, tag_name: 'v0.2.10-beta' })).toThrow();
    });
});

it('keeps a silent update offer after Later and restores it when Settings reopens', async () => {
    const view = Object.assign(new EventEmitter(), { send: vi.fn(), isDestroyed: () => false });
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json(release)),
    );
    try {
        attachUpdateView(view as unknown as Electron.WebContents);
        await checkMacUpdate(false);
        expect(dialog.showMessageBox).not.toHaveBeenCalled();
        const offer = expect.objectContaining({
            current: '0.2.9',
            latest: '0.2.10',
            label: 'Update to 0.2.10',
            busy: false,
        });
        expect(view.send).toHaveBeenLastCalledWith('mac-update-state', offer);
        await checkMacUpdate(true);
        expect(dialog.showMessageBox).toHaveBeenCalledOnce();
        view.emit('did-finish-load');
        expect(view.send).toHaveBeenLastCalledWith('mac-update-state', offer);
    } finally {
        view.emit('destroyed');
        vi.unstubAllGlobals();
    }
});
