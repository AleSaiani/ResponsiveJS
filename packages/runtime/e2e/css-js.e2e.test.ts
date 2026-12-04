/**
 * E2E: the CSS-first invariant in a real browser. The same value applied
 * through a SELECTOR (static half: the stylesheet) and through an ELEMENT
 * (JS half: inline writes) must compute to the same thing at every width —
 * and a rem-valued fluid must actually move (A1: it used to stay at 1rem).
 *
 * The unit test (tests/css-js-invariant.test.ts) checks the numbers with an
 * evaluator; this one lets a real engine do the cascade, calc() and @container
 * (Chromium by default, Firefox and WebKit in CI — see engine.ts).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import { engine, engineName } from './engine.js';

const BUNDLE = join(import.meta.dirname, '..', 'dist', 'global.js');

interface Case {
    id: string;
    /** the r$ style-map key */
    prop: string;
    /** the same property, as getComputedStyle().getPropertyValue() reads it */
    css: string;
    /** the value, as an expression over the r$ global */
    expr: string;
    container?: boolean;
}

const CASES: Case[] = [
    { id: 'rem', prop: 'fontSize', css: 'font-size', expr: `r$.fluid(1, 2, 'rem')` },
    { id: 'below', prop: 'fontSize', css: 'font-size', expr: `r$.breakpoint.below(768, r$.fluid(1, 2, 'rem'), 40)` },
    { id: 'array', prop: 'paddingLeft', css: 'padding-left', expr: `r$.fluid([0.5, 1, 2], { unit: 'rem' })` },
    { id: 'translate', prop: 'transform', css: 'transform', expr: `r$.translateX(r$.fluid(0, 2, 'rem'))` },
    {
        id: 'cq',
        prop: 'fontSize',
        css: 'font-size',
        expr: `r$.fluid(10, 20, { container: true, from: 200, to: 800 })`,
        container: true,
    },
    {
        id: 'cqbelow',
        prop: 'fontSize',
        css: 'font-size',
        expr: `r$.breakpoint.below(400, r$.fluid(10, 20, { container: true, from: 200, to: 800 }), 30)`,
        container: true,
    },
    {
        // no fallback: just under the threshold (a fractional container width)
        // both halves must apply the branch, not CSS nothing and JS the value
        id: 'cqbelownf',
        prop: 'fontSize',
        css: 'font-size',
        expr: `r$.breakpoint.below(400, r$.fluid(10, 20, { container: true, from: 200, to: 800 }))`,
        container: true,
    },
];

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
  html { font-size: 16px; }
  body { margin: 0; }
  .wrap { width: 55vw; }
  .t { display: block; }
</style></head><body>
${CASES.map((c) =>
    c.container
        ? `<div class="wrap"><div class="t css-${c.id}">x</div></div><div class="wrap"><div class="t" id="js-${c.id}">x</div></div>`
        : `<div class="t css-${c.id}">x</div><div class="t" id="js-${c.id}">x</div>`,
).join('\n')}
</body></html>`;

let browser: Browser;
let page: Page;

beforeAll(async () => {
    if (!existsSync(BUNDLE)) throw new Error(`css-js e2e: bundle missing at ${BUNDLE} — run pnpm build first`);
    browser = await engine().launch();
    page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    await page.setContent(PAGE);
    await page.addScriptTag({ path: BUNDLE });
    for (const c of CASES) {
        // selector target → the static half; Element target → the JS half
        await page.evaluate(`r$('.css-${c.id}', { ${c.prop}: ${c.expr} })`);
        await page.evaluate(`r$.dynamic(document.getElementById('js-${c.id}'), { ${c.prop}: ${c.expr} })`);
    }
}, 120_000);

afterAll(async () => {
    await browser?.close();
});

async function computedAt(width: number): Promise<Record<string, { css: string; js: string; inline: string }>> {
    await page.setViewportSize({ width, height: 700 });
    return page.evaluate(async (cases) => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        await new Promise((r) => setTimeout(r, 60));
        const out: Record<string, { css: string; js: string; inline: string }> = {};
        for (const c of cases) {
            const css = document.querySelector<HTMLElement>(`.css-${c.id}`)!;
            const js = document.getElementById(`js-${c.id}`)!;
            out[c.id] = {
                css: getComputedStyle(css).getPropertyValue(c.css),
                js: getComputedStyle(js).getPropertyValue(c.css),
                inline: css.style.getPropertyValue(c.css),
            };
        }
        return out;
    }, CASES);
}

// 727 → a 399.85px container (.wrap is 55vw): inside (399, 400), where
// max-width: 399px and width < 400 disagree
const WIDTHS = [320, 500, 727, 767, 768, 1000, 1440, 1920];

describe(`CSS↔JS invariant in ${engineName}`, () => {
    it('a selector and an element compute the same value at every width', async () => {
        const failures: string[] = [];
        for (const w of WIDTHS) {
            const at = await computedAt(w);
            for (const [id, { css, js, inline }] of Object.entries(at)) {
                if (inline !== '') failures.push(`@${w} ${id}: the selector path wrote inline '${inline}' (expected static CSS)`);
                const nums = (s: string) => (s.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
                const a = nums(css);
                const b = nums(js);
                if (a.length !== b.length || a.some((x, i) => Math.abs(x - b[i]) > 0.1)) {
                    failures.push(`@${w} ${id}: css ${css} ≠ js ${js}`);
                }
            }
        }
        expect(failures).toEqual([]);
    }, 120_000);

    it('fluid(1, 2, "rem") really grows from 16px to 32px (A1)', async () => {
        const narrow = await computedAt(320);
        const wide = await computedAt(1920);
        expect(parseFloat(narrow.rem.css)).toBeCloseTo(16, 1);
        expect(parseFloat(wide.rem.css)).toBeCloseTo(32, 1);
        expect(parseFloat((await computedAt(1120)).rem.css)).toBeCloseTo(24, 1);
    }, 120_000);
});
