/**
 * E2E smoke: the BUILT extension (minified dist/), loaded the way Chrome
 * loads it, over a fake `chrome.*`. The inspected page is the panel's own
 * document — inspectedWindow.eval evaluates there — which is also a real
 * file:// page, the case D8 is about. Proves the bundles boot, the manifest
 * carries the package version, and the panel's decisions hold end to end.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

/** A fake chrome.*: storage in memory, eval in this document, listeners recorded. */
const FAKE_CHROME = `(() => {
    const data = {};
    const storageListeners = new Set();
    const registered = [];
    const event = (name) => ({ addListener: () => registered.push(name), removeListener: () => {} });
    window.__registered = registered;
    window.chrome = {
        storage: { local: {
            get: async (key) => (key in data ? { [key]: data[key] } : {}),
            set: async (items) => {
                const changes = {};
                for (const [k, v] of Object.entries(items)) { changes[k] = { newValue: v }; data[k] = v; }
                for (const l of storageListeners) l(changes);
            },
            onChanged: { addListener: (l) => storageListeners.add(l), removeListener: (l) => storageListeners.delete(l) },
        } },
        devtools: {
            inspectedWindow: {
                tabId: 1,
                eval: (expression, cb) => {
                    let result;
                    try { result = (0, eval)(expression); }
                    catch (e) { cb(undefined, { isException: true, value: String(e) }); return; }
                    cb(result === undefined ? undefined : JSON.parse(JSON.stringify(result)));
                },
            },
            network: { onNavigated: event('devtools.network.onNavigated') },
            panels: {
                create: () => registered.push('panels.create'),
                elements: {
                    onSelectionChanged: event('panels.elements.onSelectionChanged'),
                    createSidebarPane: () => registered.push('panels.elements.createSidebarPane'),
                },
            },
        },
        runtime: {
            onMessage: event('runtime.onMessage'),
            onConnect: event('runtime.onConnect'),
            sendMessage: async () => ({ error: 'no background in this smoke test' }),
            connect: () => ({ onDisconnect: event('port.onDisconnect') }),
            getURL: (p) => p,
        },
        debugger: { onDetach: event('debugger.onDetach') },
    };
})();`;

let browser: Browser;

async function open(file: string): Promise<Page> {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(FAKE_CHROME);
    await page.goto(pathToFileURL(join(dist, file)).href);
    (page as Page & { errors: string[] }).errors = errors;
    return page;
}

const errorsOf = (page: Page): string[] => (page as Page & { errors: string[] }).errors;

beforeAll(async () => {
    browser = await chromium.launch();
}, 120_000);

afterAll(async () => {
    await browser?.close();
});

describe('the built extension', () => {
    it('the manifest carries the package version (D13)', async () => {
        const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { version: string };
        const manifest = JSON.parse(await readFile(join(dist, 'manifest.json'), 'utf8')) as { version: string; version_name: string };
        expect(manifest.version_name).toBe(pkg.version);
        expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
        expect(pkg.version.startsWith(manifest.version)).toBe(true);
    });

    it('the panel boots, and its quick check measures the inspected page', async () => {
        const page = await open('panel.html');
        await expect.poll(() => page.textContent('#status')).toMatch(/^ready/);
        await page.click('#quick');
        await expect.poll(() => page.textContent('#hud')).toMatch(/checks @ \[\d+\]px/);
        expect(errorsOf(page)).toEqual([]);
        await page.close();
    }, 60_000);

    it('a contract built after a quick check, on a file:// page, is named and covers the configured widths (D1, D8)', async () => {
        const page = await open('panel.html');
        await expect.poll(() => page.textContent('#status')).toMatch(/^ready/);
        await page.click('#quick');
        await expect.poll(() => page.textContent('#hud')).toMatch(/checks/);
        await page.click('.tabs button[data-tab="contract"]');
        await page.click('#export');
        const contract = JSON.parse((await page.textContent('#contract-out')) ?? '{}') as { name?: string; viewport?: { widths?: number[] } };
        expect(contract.name).toBe('panel.html');
        expect(contract.viewport?.widths).toEqual([320, 768, 1280]);
        expect(errorsOf(page)).toEqual([]);
        await page.close();
    }, 60_000);

    it('unreadable widths are refused, not swept as "PASS · 0 checks" (D9)', async () => {
        const page = await open('panel.html');
        await expect.poll(() => page.textContent('#status')).toMatch(/^ready/);
        await page.fill('#widths', 'abc');
        await page.click('#sweep');
        await expect.poll(() => page.textContent('#status')).toMatch(/✗ widths: cannot read "abc"/);
        expect(await page.textContent('#hud')).toBe('');
        await page.close();
    }, 60_000);

    it('the sidebar, the devtools page and the background boot without errors', async () => {
        const sidebar = await open('sidebar.html');
        await expect.poll(() => sidebar.evaluate(() => (window as unknown as { __registered: string[] }).__registered)).toContain(
            'panels.elements.onSelectionChanged',
        );
        expect(await sidebar.textContent('#selector')).toBe('(nothing selected)');
        expect(errorsOf(sidebar)).toEqual([]);

        const host = await open('devtools.html');
        await host.addScriptTag({ path: join(dist, 'background.js') });
        const registered = await host.evaluate(() => (window as unknown as { __registered: string[] }).__registered);
        expect(registered).toEqual(
            expect.arrayContaining(['panels.create', 'panels.elements.createSidebarPane', 'runtime.onMessage', 'runtime.onConnect', 'debugger.onDetach']),
        );
        expect(errorsOf(host)).toEqual([]);
        await sidebar.close();
        await host.close();
    }, 60_000);
});
