import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { Script, createContext } from 'vm';
import { describe, expect, it, vi } from 'vitest';
import { parseMetadata } from '../utils/metadataParser';

interface LoadedPlugin {
    onEnable?: () => void;
    onDisable?: () => void;
    contentScript?: () => string;
}

const pluginsDir = resolve(process.cwd(), 'plugins');
const pluginFiles = readdirSync(pluginsDir).filter((file) => file.endsWith('.js'));

// Mirrors PluginService.activatePlugin: same sandbox globals, nothing else.
function loadPlugin(file: string): { source: string; plugin: LoadedPlugin } {
    const source = readFileSync(resolve(pluginsDir, file), 'utf8');
    const module = { exports: {} as LoadedPlugin };
    const context = createContext({
        module,
        exports: module.exports,
        console: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
    });

    new Script(source, { filename: file }).runInContext(context);
    return { source, plugin: module.exports };
}

describe.each(pluginFiles)('bundled plugin %s', (file) => {
    it('declares a name and version', () => {
        const metadata = parseMetadata(loadPlugin(file).source, 'js');

        expect(metadata.name).not.toBe('');
        expect(metadata.version).toMatch(/^\d+\.\d+\.\d+$/);
    });

    it('returns a content script that parses and registers its cleanup hook', () => {
        const contentScript = loadPlugin(file).plugin.contentScript?.();
        if (contentScript === undefined) return;

        const cleanupName = `__scrpc_cleanup_${file.replace(/\.js$/, '').replace(/[^a-zA-Z0-9_]/g, '_')}`;
        expect(() => new Script(contentScript)).not.toThrow();
        expect(contentScript).toContain(cleanupName);
    });
});
