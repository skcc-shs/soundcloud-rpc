import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { replaceBundle } from './install';

describe('Mac app replacement', () => {
    let root: string, target: string, backup: string, staged: string;
    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'soundcloud-test-'));
        target = join(root, 'SoundCloud.app');
        backup = join(root, 'backup');
        staged = join(root, 'staged');
        mkdirSync(target);
        writeFileSync(join(target, 'version'), 'old');
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('keeps the previous app after installation', () => {
        mkdirSync(staged);
        writeFileSync(join(staged, 'version'), 'new');
        replaceBundle(target, staged, backup);
        expect(readFileSync(join(target, 'version'), 'utf8')).toBe('new');
        expect(readFileSync(join(backup, 'version'), 'utf8')).toBe('old');
    });
    it('restores the app if the replacement fails', () => {
        expect(() => replaceBundle(target, staged, backup)).toThrow();
        expect(readFileSync(join(target, 'version'), 'utf8')).toBe('old');
    });
});
