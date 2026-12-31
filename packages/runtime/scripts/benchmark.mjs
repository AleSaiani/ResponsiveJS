import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const bundle = await readFile(join(root, 'dist/global.js'));
const { outputFiles } = await build({
    stdin: { contents: "export { fluid } from './dist/index.js'", resolveDir: root },
    bundle: true, minify: true, format: 'esm', write: false, target: 'es2022',
});
const gzipBytes = { global: gzipSync(bundle).length, fluid: gzipSync(outputFiles[0].contents).length };
const budgets = { global: 20000, fluid: 10000 };
const failures = [];
for (const key of Object.keys(budgets)) {
    if (gzipBytes[key] > budgets[key]) failures.push(key + ' exceeds gzip budget');
}
const browser = await chromium.launch();
const rows = [];
try {
    for (const size of [100, 1000, 10000]) {
        for (const mode of ['css', 'js']) {
            const page = await browser.newPage({ viewport: { width: 640, height: 900 } });
            await page.setContent('<div></div>'.repeat(size));
            await page.addScriptTag({ content: bundle.toString() });
            const cdp = await page.context().newCDPSession(page);
            async function heap() {
                await cdp.send('HeapProfiler.collectGarbage');
                return (await cdp.send('Runtime.getHeapUsage')).usedSize;
            }
            await page.evaluate((mode) => {
                const r = window.r$;
                window.mount = () => {
                    const start = performance.now();
                    const map = { paddingLeft: r.fluid(4, 24) };
                    window.handle = mode === 'js' ? r.dynamic('div', map) : r('div', map);
                    r.flush();
                    void document.body.offsetWidth;
                    return performance.now() - start;
                };
                window.unmount = () => {
                    window.handle.dispose();
                    window.handle = null;
                    r.flush();
                };
                window.mount();
                window.unmount();
            }, mode);
            const before = await heap();
            const initMs = await page.evaluate(() => {
                const time = window.mount();
                window.writes = 0;
                window.observer = new MutationObserver((records) => { window.writes += records.length; });
                window.observer.observe(document.body, { subtree: true, attributeFilter: ['style'] });
                return time;
            });
            const times = [];
            for (const width of [720, 880, 1040, 1200, 1040, 880, 720, 640]) {
                const start = performance.now();
                await page.setViewportSize({ width, height: 900 });
                await page.evaluate(() => new Promise((resolve) => {
                    requestAnimationFrame(() => requestAnimationFrame(() => {
                        window.r$.flush();
                        resolve(document.body.offsetWidth);
                    }));
                }));
                times.push(performance.now() - start);
            }
            const { writes, remaining } = await page.evaluate(() => {
                window.observer.disconnect();
                window.unmount();
                for (let i = 0; i < 5; i++) {
                    window.mount();
                    window.unmount();
                }
                return { writes: window.writes, remaining: window.r$.manifest().length };
            });
            const resizeMedianMs = times.sort((a, b) => a - b).slice(3, 5).reduce((a, b) => a + b) / 2;
            rows.push({ size, mode, initMs, resizeMedianMs, writes, remaining, heapDeltaBytes: await heap() - before });
            if (remaining !== 0 || (mode === 'css' ? writes !== 0 : writes === 0 || writes > size * times.length)) {
                failures.push(mode + ' at ' + size + ' failed cleanup or style-write budget');
            }
            await page.close();
        }
    }
} finally {
    await browser.close();
}
console.log(JSON.stringify({ browser: browser.version(), gzipBytes, budgets, rows, failures }, null, 2));
if (failures.length) process.exitCode = 1;
