/**
 * E2E: the contrast the collector measures is the contrast a user sees.
 * Only a real engine resolves the colors that break a naive reader —
 * oklch()/color() backgrounds, color-mix() text, opacity, translucent layers
 * — so the guarantee lives here, in Chromium, through the same collectPage
 * the CLI, the CDP path and live mode use.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { chromium, type Browser, type Page } from '@playwright/test';

const BUNDLE = join(import.meta.dirname, '..', 'dist', 'browser-global.js');

let browser: Browser;
let page: Page;

beforeAll(async () => {
    if (!existsSync(BUNDLE)) throw new Error(`contrast e2e: bundle missing at ${BUNDLE} — run pnpm build first`);
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 800, height: 600 } });
}, 120_000);

afterAll(async () => {
    await browser?.close();
});

/** contrastRatio violations on `#b` and the background the collector resolved for it. */
async function contrastOf(body: string): Promise<{ failed: boolean; bg: string; detail: string }> {
    await page.setContent(`<!doctype html><body style="margin:0;background:#fff">${body}</body>`);
    await page.addScriptTag({ path: BUNDLE });
    return page.evaluate(() => {
        interface Measured {
            violations: { rule: string; element?: string; detail: string }[];
        }
        interface Snap {
            elements: Map<string, { computed: { backgroundColor: string } }[]>;
        }
        const g = (
            window as unknown as {
                rjs: { analyzeDOM(s: string[], o: { score: boolean }): Measured; collectViewport(s: string[]): Snap };
            }
        ).rjs;
        // #a first: a sibling measured earlier must not leak into #b
        const report = g.analyzeDOM(['#a', '#b'], { score: false });
        const snap = g.collectViewport(['#a', '#b']);
        const b = snap.elements.get('#b')![0];
        const v = report.violations.find((x) => x.rule === 'contrastRatio' && x.element?.startsWith('#b'));
        return { failed: v !== undefined, bg: b.computed.backgroundColor, detail: v?.detail ?? '' };
    });
}

describe('measured contrast', () => {
    it('a translucent chip measured first does not paint its siblings (cache per node)', async () => {
        const r = await contrastOf(
            `<div><p id="a" style="background:rgba(0,0,0,.9);color:#fff">dark chip</p><p id="b" style="color:#eee">light grey on white</p></div>`,
        );
        expect(r.bg).toBe('rgb(255, 255, 255)');
        expect(r.failed).toBe(true);
    });

    it('reads an oklch() background (Tailwind v4)', async () => {
        const r = await contrastOf(`<div style="background:oklch(0.25 0 0)"><p id="b" style="color:#222">dark on dark</p></div>`);
        expect(r.failed).toBe(true);
        expect(r.bg).not.toBe('rgb(255, 255, 255)');
    });

    it('reads a color(srgb …) / color-mix() text color instead of treating it as black', async () => {
        expect((await contrastOf(`<p id="b" style="color:color(srgb 1 1 1)">white on white</p>`)).failed).toBe(true);
        expect((await contrastOf(`<p id="b" style="color:color-mix(in srgb, white 95%, black)">near-white</p>`)).failed).toBe(true);
    });

    it('counts opacity on the text and on its ancestors', async () => {
        expect((await contrastOf(`<p id="b" style="color:#000;opacity:.15">faded</p>`)).failed).toBe(true);
        expect((await contrastOf(`<div style="opacity:.15"><p id="b" style="color:#000">faded</p></div>`)).failed).toBe(true);
    });

    it('still passes what is readable (no new false positives)', async () => {
        const cases = [
            `<p id="b" style="color:#111">plain</p>`,
            `<div style="background:oklch(0.97 0 0)"><p id="b" style="color:#111">light oklch</p></div>`,
            `<p id="b" style="color:color(srgb 0 0 0)">black via color()</p>`,
            `<div style="background:#000;opacity:.9"><p id="b" style="color:#fff">whole card faded</p></div>`,
            `<div><p id="a" style="background:rgba(0,0,0,.9);color:#fff">chip</p><p id="b" style="color:#222">dark on white</p></div>`,
        ];
        for (const body of cases) {
            const r = await contrastOf(body);
            expect(r.failed, `${body} → ${r.detail}`).toBe(false);
        }
    });
});
