/**
 * E2E: a corpus of CORRECT pages. Each one is a pattern real sites ship on
 * purpose — text on a gradient, an off-canvas drawer, a hidden form field, a
 * skip link, a dark footer whose text lives in its children. The default
 * analyze run must not fail any of them: a gate that cries wolf gets disabled.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page } from '@playwright/test';
import { analyze } from '../src/analyze/index.js';
import { LANDMARK_SELECTORS } from '../src/analyze/core.js';
import { PlaywrightSource } from '../src/source/playwright.js';

const PAGES: Record<string, string> = {
    gradient: `<main><section style="background: linear-gradient(135deg, #123456, #345678); padding: 48px">
        <h1 style="color: #fff; margin: 0">Ship it</h1></section></main>`,
    drawer: `<nav style="position: fixed; top: 0; left: 0; width: 280px; height: 100vh; background: #fff; transform: translateX(-100%)">
        <a href="/">Home</a></nav><main><p>Content</p></main>`,
    hiddenInput: `<main><form><input type="hidden" name="token" value="x">
        <input aria-label="search" style="height: 32px; width: 200px"></form></main>`,
    skipLink: `<a href="#main" style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%)">Skip</a>
        <main id="main"><p>Content</p></main>`,
    darkFooter: `<main><p>Content</p></main><footer style="background: #111; padding: 24px"><p style="color: #eee; margin: 0">© 2026</p></footer>`,
};

let browser: Browser;
let page: Page;

beforeAll(async () => {
    browser = await chromium.launch();
    page = await browser.newPage();
});

afterAll(async () => {
    await browser?.close();
});

async function run(body: string) {
    await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body style="margin: 0">${body}</body></html>`);
    return analyze({
        source: new PlaywrightSource(page, { settleMs: 20 }),
        selectors: LANDMARK_SELECTORS,
        widths: [375, 1280],
        a11y: false,
        score: false,
    });
}

describe('correct pages pass the default analyze run (chromium)', () => {
    for (const [name, body] of Object.entries(PAGES)) {
        it(name, async () => {
            const report = await run(body);
            const errors = report.violations.filter((v) => (v.severity ?? 'error') === 'error');
            expect(errors.map((v) => `${v.rule} ${v.element} @${v.width}: ${v.detail}`)).toEqual([]);
            expect(report.pass).toBe(true);
        }, 60_000);
    }

    it('text on a gradient is reported as not determinable, not as a failure', async () => {
        const report = await run(PAGES.gradient);
        const h1 = report.violations.filter((v) => v.rule === 'contrastRatio' && v.element?.startsWith('h1'));
        expect(h1.length).toBeGreaterThan(0);
        expect(h1.every((v) => v.severity === 'warning' && /not determinable/.test(v.detail))).toBe(true);
    }, 60_000);
});
