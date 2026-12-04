/**
 * E2E: the devtool ENGINE against real chromium — the same path the panel
 * runs, with the chrome.debugger hop replaced by a Playwright CDPSession
 * behind the same Messenger seam. Proves the full devtool loop: sweep via
 * CDP emulation → curve inspection → record a contract → the oracle
 * verifies it.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page, type CDPSession } from '@playwright/test';
import { analyzeStore, verifyContract } from '@responsivejs/design';
import { makeCdpClient, curveOf, cdpSweep, iframeSweep, PAGE_SELECTORS, type Messenger } from '../src/engine.js';
import { toTrack } from '../src/props.js';
import { curveToSvg } from '../src/curve-svg.js';
import { buildRecordedContract, contractWidths, presentSelectors } from '../src/recorder.js';
import { buildLandingFixture, type LandingFixture } from '../../runtime/e2e/fixture.js';

let fixture: LandingFixture;
let browser: Browser;
let page: Page;
let cdp: CDPSession;

beforeAll(async () => {
    fixture = await buildLandingFixture();
    browser = await chromium.launch();
    page = await browser.newPage();
    await page.goto(fixture.url, { waitUntil: 'networkidle' });
    cdp = await page.context().newCDPSession(page);
}, 120_000);

afterAll(async () => {
    await browser?.close();
    await fixture?.close();
});

/** The panel's background hop, played by a real CDPSession. */
function cdpMessenger(): Messenger {
    return {
        send: async (msg) => {
            if (msg.type === 'cdp.send') {
                try {
                    // Playwright types cdp.send by protocol name — the devtool speaks strings.
                    const result = await (cdp as unknown as { send(m: string, p?: unknown): Promise<unknown> }).send(
                        msg.method as string,
                        msg.params,
                    );
                    return { ok: true, result };
                } catch (e) {
                    return { error: e instanceof Error ? e.message : String(e) };
                }
            }
            return { ok: true }; // attach/detach are no-ops over an existing session
        },
    };
}

describe('the devtool engine over real CDP', () => {
    it('page sweep → element curve → recorded contract → verify: the loop closes', async () => {
        const client = makeCdpClient(cdpMessenger(), 1);
        await client.attach();

        // the panel's page report: the landmark set, judged like `rjs analyze`
        const pageSweep = await cdpSweep(client, { widths: [400, 900, 1400], selectors: PAGE_SELECTORS });
        expect(pageSweep.store.widths).toEqual([400, 900, 1400]);
        const report = analyzeStore(pageSweep.store);
        expect(report.total).toBeGreaterThan(0);

        // the element inspector: the hero headline is fluid — measured f(width) grows
        const element = await cdpSweep(client, { widths: [400, 900, 1400], selectors: ['.hero h1'] });
        const curve = curveOf(element.store, '.hero h1', 'fontSize');
        expect(curve.size).toBe(3);
        const values = [...curve.values()];
        expect(values[2]).toBeGreaterThan(values[0]);

        // it plots
        const svg = curveToSvg(curve);
        expect(svg.points).toHaveLength(3);
        expect(svg.path).toContain('M ');

        // recorder: pin the curve, build the contract the panel would export
        const pins = [{ selector: '.hero h1', prop: 'fontSize' as const, curve: [...curve.entries()] }];
        const contract = buildRecordedContract({
            name: 'devtool-recorded',
            widths: contractWidths({ pins, swept: pageSweep.store.widths, configured: [] }),
            touchMin: 24,
            // only what the sweep found: a touch rule on an absent element is contract.noTargets
            present: presentSelectors(pageSweep.store),
            baselines: pins,
        });

        // …and verify it the way `rjs verify` does: measure what the contract names, at its widths
        const named = [...new Set([...contract.rules.flatMap((r) => (r.args?.selector ? [String(r.args.selector)] : [])), '.hero h1'])];
        const verifyStore = (await cdpSweep(client, { widths: contract.viewport!.widths!, selectors: [...PAGE_SELECTORS, ...named] })).store;
        const verdict = verifyContract(contract, verifyStore);
        expect(verdict.pass).toBe(true);
        expect(verdict.baselines?.[0].pass).toBe(true);

        await client.detach();
    }, 120_000);

    it('the element inspector measures arbitrary extra properties per width', async () => {
        const client = makeCdpClient(cdpMessenger(), 1);
        const { store, extra } = await cdpSweep(client, {
            widths: [400, 1400],
            selectors: ['.cards'],
            extraSelector: '.cards',
            extraProps: ['grid-template-columns', 'padding-left'],
        });
        expect(store.widths).toEqual([400, 1400]);

        // adaptive: 1 column below tablet, 3 above → a DISCRETE track
        const grid = toTrack(extra.get('grid-template-columns')!);
        expect(grid.kind).toBe('discrete');
        if (grid.kind === 'discrete') {
            expect(new Set(grid.values.values()).size).toBe(2); // the regime switch, measured
        }

        // numeric extra property → a plottable curve
        expect(toTrack(extra.get('padding-left')!).kind).toBe('curve');
    }, 120_000);

    it('iframe emulation measures widths with NO debugger at all', async () => {
        // The fallback when a foreign extension blocks chrome.debugger — run
        // through the SAME start+poll handshake the panel uses, since
        // inspectedWindow.eval never awaits promises.
        const evalFn = <T>(expression: string): Promise<T> => page.evaluate(expression) as Promise<T>;
        const { store, extra } = await iframeSweep(evalFn, {
            widths: [400, 1400],
            selectors: ['.hero h1', '.cards'],
            extraSelector: '.cards',
            extraProps: ['grid-template-columns'],
        });

        expect(store.widths).toEqual([400, 1400]);

        // the hero's fluid type responds to the IFRAME's width, not the window's
        const curve = curveOf(store, '.hero h1', 'fontSize');
        expect(curve.get(1400)!).toBeGreaterThan(curve.get(400)!);

        // the adaptive grid switches regime between the two iframe widths
        const grid = extra.get('grid-template-columns')!;
        expect(grid.get(400)).not.toBe(grid.get(1400));

        // the iframe is gone
        expect(await page.evaluate(`document.querySelectorAll('iframe').length`)).toBe(0);
    }, 120_000);
});
