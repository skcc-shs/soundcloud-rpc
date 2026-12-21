// Run using the packaged Electron with ELECTRON_RUN_AS_NODE=1 so fs reads inside app.asar.
const { readFileSync, existsSync } = require('node:fs');
const { join, dirname } = require('node:path');
const { createRequire } = require('node:module');
const root = join(process.resourcesPath, 'app.asar');
const seen = new Set();
const missing = [];
function check(dir) {
    if (seen.has(dir)) return;
    seen.add(dir);
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    for (const dependency of Object.keys(manifest.dependencies || {})) {
        if (manifest.optionalDependencies?.[dependency]) continue;
        let parent = dir;
        while (true) {
            const child = join(parent, 'node_modules', dependency);
            if (existsSync(join(child, 'package.json'))) {
                check(child);
                break;
            }
            if (parent === root) {
                missing.push(manifest.name + ' -> ' + dependency);
                break;
            }
            parent = dirname(parent);
        }
    }
}
check(root);
if (missing.length) throw new Error('Missing packaged dependencies: ' + missing.join(', '));
const fromApp = createRequire(join(root, 'package.json'));
fromApp('cross-fetch');
fromApp('electron-updater');
console.log('Verified packaged dependency graph (' + seen.size + ' packages)');
