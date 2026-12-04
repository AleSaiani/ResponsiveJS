/**
 * Bundle the extension: four esbuild entries (panel, sidebar, devtools,
 * background) + static assets + the M4 browser-global bundle (fetched by the
 * panel to mount the overlay in the inspected page).
 *
 * dist/ is rebuilt from nothing (a file dropped from the sources must not
 * linger in the unpacked extension), and the manifest's version comes from
 * package.json: Chrome's `version` takes dotted integers only, so the
 * prerelease suffix travels in `version_name`.
 */

import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

await rm(join(root, 'dist'), { recursive: true, force: true });

await build({
    entryPoints: [
        join(root, 'src/panel.ts'),
        join(root, 'src/sidebar.ts'),
        join(root, 'src/devtools.ts'),
        join(root, 'src/background.ts'),
    ],
    bundle: true,
    format: 'iife',
    outdir: join(root, 'dist'),
    minify: true,
    target: 'es2022',
    logLevel: 'warning',
});

await mkdir(join(root, 'dist'), { recursive: true });
for (const file of ['devtools.html', 'panel.html', 'sidebar.html']) {
    await cp(join(root, file), join(root, 'dist', file));
}

const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
const release = /^(\d+)\.(\d+)\.(\d+)/.exec(pkg.version);
if (!release) throw new Error(`r$ devtool: package.json version "${pkg.version}" does not start with MAJOR.MINOR.PATCH`);
manifest.version = release.slice(1).join('.');
manifest.version_name = pkg.version;
await writeFile(join(root, 'dist', 'manifest.json'), `${JSON.stringify(manifest, null, 4)}\n`);

// the injectable overlay bundle from @responsivejs/design (built before us —
// pnpm orders workspace builds by dependency)
const require = createRequire(import.meta.url);
const designPkg = require.resolve('@responsivejs/design/package.json');
await cp(join(dirname(designPkg), 'dist', 'browser-global.js'), join(root, 'dist', 'browser-global.js'));

console.log('r$ devtool → dist/ (load unpacked in chrome://extensions)');
