import { chromium } from '@playwright/test';
import { expect, it } from 'vitest';
import { PlaywrightSource, suggestFixes } from '../src/index.js';

it('tests CSS independently, rejects hidden targets and removes styles on failure', async () => {
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        await page.setContent('<style>main{width:600px;height:20px}button{width:12px;height:12px;padding:0}</style><main></main><button></button>');
        const source = new PlaywrightSource(page, { settleMs: 0 });
        const opts = { source, selectors: ['main', 'button'], widths: [320, 700], a11y: false as const };
        const report = await suggestFixes(opts);
        expect(report.trials?.map((t) => t.verified)).toEqual([true, true]);
        expect(report.trials?.every((t) => t.after > 0)).toBe(true);
        expect(report.pass).toBe(false);
        const hidden = await suggestFixes(opts, { selector: 'main', styles: { width: '0' } });
        expect(hidden.trials?.[0].verified).toBe(false);
        expect(hidden.trials?.[0].lostVisibility.length).toBeGreaterThan(0);
        const measure = source.measure.bind(source);
        source.measure = async (selectors) => {
            if (await page.locator('style[id^="rjs-trial"]').count()) throw new Error('test failure');
            return measure(selectors);
        };
        await expect(suggestFixes(opts)).rejects.toThrow('test failure');
        expect(await page.locator('style[id^="rjs-trial"]').count()).toBe(0);
        expect(await page.locator('main').evaluate((el) => el.offsetWidth)).toBe(600);
    } finally {
        await browser.close();
    }
});
