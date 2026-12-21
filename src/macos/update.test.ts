import { describe, expect, it, vi } from 'vitest';
import { selectInstaller } from './update';

vi.mock('electron', () => ({}));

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
