/**
 * E2E: an error page is still a page. open() must refuse it, or the oracle
 * grades the 404 instead of the site (and `rjs verify` exits 1, not 2).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page } from '@playwright/test';
import { PlaywrightSource } from '../src/source/playwright.js';

let browser: Browser;
let page: Page;

beforeAll(async () => {
    browser = await chromium.launch();
    page = await browser.newPage();
    await page.route('http://rjs.test/**', (route) =>
        route.request().url().endsWith('/missing')
            ? route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' })
            : route.fulfill({ status: 200, contentType: 'text/html', body: '<main><h1>Home</h1></main>' }),
    );
});

afterAll(async () => {
    await browser.close();
});

describe('PlaywrightSource.open (chromium)', () => {
    it('throws on a 404 page', async () => {
        await expect(new PlaywrightSource(page).open('http://rjs.test/missing')).rejects.toThrow(/HTTP 404/);
    });

    it('opens a 200 page', async () => {
        await expect(new PlaywrightSource(page).open('http://rjs.test/')).resolves.toBeUndefined();
    });
});
