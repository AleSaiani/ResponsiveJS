import { chromium } from '@playwright/test';
import { expect, it } from 'vitest';
import { verifyScenarios } from '../src/contract/scenarios.js';
import { analyze } from '../src/analyze/index.js';
import { PlaywrightSource } from '../src/source/playwright.js';

it('isolates color schemes, applies hover after resize and closes contexts on errors', async () => {
    const browser = await chromium.launch();
    try {
        const url = 'data:text/html,' + encodeURIComponent(`<style>
            span {display:none} @media(prefers-color-scheme:dark){button:hover span {display:block}}
            </style><button>Open<span>Content</span></button>`);
        const contract = { version: 1 as const, viewport: { widths: [320, 768] },
            rules: [{ assert: 'visible' as const, args: { selector: 'span' } }] };
        const result = await verifyScenarios(browser, url, contract, [
            { name: 'dark', context: { colorScheme: 'dark' }, prepare: (page) => page.locator('button').hover() },
            { name: 'light', context: { colorScheme: 'light' } },
        ]);
        expect(result.results.map((r) => r.report.pass)).toEqual([true, false]);
        expect(result.pass).toBe(false);
        await expect(verifyScenarios(browser, url, contract, [
            { name: 'invalid', prepare: async () => { throw new Error('setup'); } },
        ])).rejects.toThrow('invalid');
        expect(browser.contexts()).toHaveLength(0);
    } finally {
        await browser.close();
    }
});

it('discovers overflow missed by the two seed widths', async () => {
    const browser = await chromium.launch();
    try {
        const source = new PlaywrightSource(await browser.newPage(), { settleMs: 0 });
        const url = 'data:text/html,' + encodeURIComponent(
            '<style>@media(min-width:350px) and (max-width:370px){main{width:500px}}</style><main>Content</main>',
        );
        const report = await analyze({ source, url, selectors: ['main'], widths: [320, 400], adaptive: 10, a11y: false });
        expect(report.violations.some((v) => v.rule === 'noOverflow' && v.width === 360)).toBe(true);
        expect(report.widths).toHaveLength(10);
    } finally {
        await browser.close();
    }
});
