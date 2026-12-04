/** The panel's decisions, without the panel: pure functions over its state. */
import { describe, it, expect } from 'vitest';
import { LANDMARK_SELECTORS } from '@responsivejs/design';
import { parseWidths, verdictLabel, pageKeyOf, contractName, Ops } from '../src/panel-model.js';
import { contractWidths } from '../src/recorder.js';
import { PAGE_SELECTORS } from '../src/engine.js';

describe('parseWidths (D9)', () => {
    it('reads, dedupes and sorts valid widths', () => {
        expect(parseWidths('1280, 320,768,320')).toEqual({ widths: [320, 768, 1280], invalid: [] });
    });

    it('reports every entry it could not read instead of dropping it', () => {
        expect(parseWidths('320, abc, -5, 0')).toEqual({ widths: [320], invalid: ['abc', '-5', '0'] });
        expect(parseWidths('abc')).toEqual({ widths: [], invalid: ['abc'] });
    });
});

describe('verdictLabel (D9)', () => {
    it('a report that checked nothing is not a PASS', () => {
        expect(verdictLabel({ pass: true, total: 0 })).toEqual({ text: 'NOTHING MEASURED', cls: 'fail' });
        expect(verdictLabel({ pass: true, total: 12 })).toEqual({ text: 'PASS', cls: 'pass' });
        expect(verdictLabel({ pass: false, total: 12 })).toEqual({ text: 'FAIL', cls: 'fail' });
    });
});

describe('page identity (D8)', () => {
    it('keys pins by page, and a file:// page still has one', () => {
        expect(pageKeyOf({ protocol: 'https:', origin: 'https://a.com', pathname: '/docs/x' })).toBe('https://a.com/docs/x');
        expect(pageKeyOf({ protocol: 'file:', origin: 'null', pathname: '/C:/site/index.html' })).toBe('file:///C:/site/index.html');
    });

    it('an opaque origin that is not a file has no key: nothing is persisted', () => {
        expect(pageKeyOf({ protocol: 'data:', origin: 'null', pathname: 'text/html,hi' })).toBe('');
        expect(pageKeyOf({ protocol: 'about:', origin: 'null', pathname: 'blank' })).toBe('');
    });

    it('names a contract after the page, never throwing', () => {
        expect(contractName('https://a.com/')).toBe('a.com');
        expect(contractName('https://a.com/docs/x')).toBe('a.com/docs/x');
        expect(contractName('file:///C:/site/index.html')).toBe('index.html');
        expect(contractName('')).toBe('recorded');
    });
});

describe('contractWidths (D1)', () => {
    const pin = (widths: number[]) => ({ selector: 'h1', prop: 'fontSize' as const, curve: widths.map((w): [number, number] => [w, 16]) });

    it('every pinned width is in the contract, or its baseline cannot pass', () => {
        expect(contractWidths({ pins: [pin([320, 768, 1280])], configured: [400] })).toEqual([320, 400, 768, 1280]);
    });

    it('never the single width of a quick check: the sweep widths or the configured ones', () => {
        expect(contractWidths({ pins: [], swept: [320, 1280], configured: [400] })).toEqual([320, 1280]);
        expect(contractWidths({ pins: [], configured: [320, 768] })).toEqual([320, 768]);
    });
});

describe('PAGE_SELECTORS (D10)', () => {
    it('the panel measures the same landmarks the CLI does', () => {
        expect(PAGE_SELECTORS).toEqual(LANDMARK_SELECTORS);
    });
});

describe('Ops — one operation at a time, none outliving a navigation (D4, D6)', () => {
    it('refuses a second operation while one runs', async () => {
        const ops = new Ops();
        let finish!: () => void;
        const first = ops.run('sweep', () => new Promise<number>((r) => (finish = () => r(1))));
        expect(ops.busy).toBe('sweep');
        expect(await ops.run('pick', async () => 2)).toEqual({ status: 'busy', running: 'sweep' });
        finish();
        expect(await first).toEqual({ status: 'done', value: 1 });
        expect(ops.busy).toBeNull();
    });

    it('discards the result of an operation the page navigated away from', async () => {
        const ops = new Ops();
        const outcome = await ops.run('sweep', async () => {
            ops.navigated();
            return 'measurements of the old page';
        });
        expect(outcome).toEqual({ status: 'stale' });
    });

    it('frees the slot when the operation throws, and rethrows', async () => {
        const ops = new Ops();
        await expect(ops.run('sweep', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
        expect(ops.busy).toBeNull();
    });
});
