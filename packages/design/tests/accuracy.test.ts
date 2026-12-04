/**
 * Measurement accuracy (2026-12-02 review, PR3): false positives the default
 * run raised on correct pages, fixes that could never converge, and output
 * fields that did not say what they claim.
 */

import { describe, it, expect } from 'vitest';
import type { ElementSnapshot, SnapshotStore } from '@responsivejs/core/types';
import { Asserter } from '../src/constraints/index.js';
import { analyzeStore } from '../src/analyze/core.js';
import { renderAuditHTML } from '../src/report/html.js';
import { formatConsole, formatSARIF, formatContractSARIF } from '../src/report/reporter.js';
import { contractFromPage } from '../src/contract/init.js';
import { verifyContract } from '../src/contract/verify.js';
import { fromWire, toWire } from '../src/browser/wire.js';
import { EvalSource } from '../src/source/eval.js';
import { CdpSource, type CdpClient } from '../src/source/cdp.js';
import { makeStore, makeEl, makeRect, makeSnapshot } from './f3-fixtures.js';

function storeOf(width: number, elements: Record<string, ElementSnapshot[]>, pageScrollWidth?: number): SnapshotStore {
    const snapshot = makeSnapshot(width, new Map(Object.entries(elements)));
    if (pageScrollWidth !== undefined) snapshot.pageScrollWidth = pageScrollWidth;
    return { snapshots: new Map([[width, snapshot]]), widths: [width], selectors: Object.keys(elements) };
}

describe('B6 — contrast is measured where there is text, on a background that can be known', () => {
    it('a container without its own text is not a contrast finding', () => {
        // dark footer, default black color inherited, the text lives in its <p>
        const store = storeOf(1280, {
            footer: [makeEl('footer', { computed: { backgroundColor: 'rgb(20, 20, 20)', color: 'rgb(0, 0, 0)', hasText: false } })],
        });
        const report = new Asserter(store).contrastRatio('footer').report();
        expect(report.violations).toEqual([]);
    });

    it('text on a gradient or image is "not determinable", a warning — never a confident error', () => {
        const store = storeOf(1280, {
            h1: [makeEl('h1', { computed: { backgroundColor: 'rgb(255, 255, 255)', color: 'rgb(255, 255, 255)', hasText: true, backgroundImage: true } })],
        });
        const [v] = new Asserter(store).contrastRatio('h1').report().violations;
        expect(v.severity).toBe('warning');
        expect(v.detail).toMatch(/not determinable/);
        expect(v.fix).toBeUndefined();
    });

    it('a plain background keeps the error', () => {
        const store = storeOf(1280, {
            p: [makeEl('p', { computed: { backgroundColor: 'rgb(255, 255, 255)', color: 'rgb(250, 250, 250)', hasText: true } })],
        });
        const [v] = new Asserter(store).contrastRatio('p').report().violations;
        expect(v.severity).toBe('error');
    });
});

describe('B6 — noOverflow tells an off-canvas drawer from a bleed', () => {
    it('an element entirely outside the viewport that does not widen the page is not an overflow', () => {
        const store = storeOf(
            375,
            { nav: [makeEl('nav', { rect: makeRect(-300, 0, 300, 800), computed: { position: 'fixed' } })] },
            375,
        );
        expect(new Asserter(store).noOverflow().report().violations).toEqual([]);
    });

    it('the same element widening the page still is', () => {
        const store = storeOf(375, { aside: [makeEl('aside', { rect: makeRect(400, 0, 300, 800) })] }, 700);
        expect(new Asserter(store).noOverflow().report().violations.length).toBeGreaterThan(0);
    });

    it('a left overflow says left, with the left edge as the measured value', () => {
        const store = storeOf(375, { '.hero': [makeEl('.hero', { rect: makeRect(-40, 0, 300, 200) })] });
        const [v] = new Asserter(store).noOverflow().report().violations;
        expect(v.detail).toMatch(/left=-40 < 0/);
        expect(v.detail).not.toMatch(/right=/);
        expect(v.expected).toBe(0);
        expect(v.actual).toBe(-40);
    });
});

describe('B7 — breakpointSafe flags a collapse, not everything that has no height', () => {
    const at = (w: number, height: number, display = 'block') =>
        makeEl('.x', { rect: makeRect(0, 0, 100, height), computed: { display } });

    function store(build: (w: number) => ElementSnapshot[]): SnapshotStore {
        return makeStore([767, 768, 769], ['.x'], (w) => build(w));
    }

    it('display:none and an always-empty element are not collapses', () => {
        expect(new Asserter(store(() => [at(0, 0, 'none')])).breakpointSafe([768]).report().violations).toEqual([]);
        expect(new Asserter(store(() => [at(0, 0)])).breakpointSafe([768]).report().violations).toEqual([]);
    });

    it('an element that has height on one side and none on the other is', () => {
        const report = new Asserter(store((w) => [at(w, w < 768 ? 40 : 0)])).breakpointSafe([768]).report();
        expect(report.violations.map((v) => v.width)).toEqual([768, 769]);
    });
});

describe('B8 — touchTarget fixes the side that fails', () => {
    const tap = (w: number, h: number) =>
        storeOf(375, { button: [makeEl('button', { rect: makeRect(0, 0, w, h), computed: { interactive: true, display: 'inline-block' } })] });

    it('too narrow → min-width', () => {
        const [v] = new Asserter(tap(16, 40)).touchTarget('button').report().violations;
        expect(v.fix?.property).toBe('min-width');
    });

    it('too short → min-height', () => {
        const [v] = new Asserter(tap(40, 16)).touchTarget('button').report().violations;
        expect(v.fix?.property).toBe('min-height');
    });
});

describe('B13 — visible means seen', () => {
    it('an element pushed out of the viewport is not visible', () => {
        const store = storeOf(1280, { '.cta': [makeEl('.cta', { rect: makeRect(-5000, 0, 200, 40) })] });
        const [v] = new Asserter(store).visible('.cta').report().violations;
        expect(v?.detail).toMatch(/outside the viewport/);
    });

    it('a visually hidden element is not visible', () => {
        const store = storeOf(1280, { '.cta': [makeEl('.cta', { computed: { visuallyHidden: true } })] });
        expect(new Asserter(store).visible('.cta').report().violations).toHaveLength(1);
    });

    it('hidden() is its exact inverse', () => {
        const store = storeOf(1280, { '.cta': [makeEl('.cta', { rect: makeRect(-5000, 0, 200, 40) })] });
        expect(new Asserter(store).hidden('.cta').report().violations).toEqual([]);
    });
});

describe('B11 — every violation names an element', () => {
    it('pair constraints carry element too (and count as separate checks)', () => {
        const store = storeOf(1280, {
            '.a': [makeEl('.a', { rect: makeRect(0, 0, 100, 40) })],
            '.b': [makeEl('.b', { rect: makeRect(0, 0, 100, 90) })],
        });
        const report = new Asserter(store).sameHeight('.a', '.b').report();
        expect(report.violations[0].element).toBe('.a + .b');
    });

    it('sources.measurement names the driver an EvalSource stands for', () => {
        expect(new EvalSource(async () => 0, { kind: 'agent-browser' }).kind).toBe('agent-browser');
        expect(new EvalSource(async () => 0).kind).toBe('eval');
    });
});

describe('B14 — report boxes stay inside the screenshot', () => {
    it('a box wider than the frame is clipped to it, and one outside it is dropped', () => {
        const store = storeOf(320, {
            '.wide': [makeEl('.wide', { rect: makeRect(0, 100, 480, 120) })],
            '.below': [makeEl('.below', { rect: makeRect(0, 2000, 480, 100) })],
        });
        store.screenshots = new Map([[320, new Uint8Array([0x89, 0x50, 0x4e, 0x47])]]);
        const report = analyzeStore(store, { score: false, constraints: { contrast: false, touchTarget: false } });
        const html = renderAuditHTML([{ url: 'http://x.test/', report, store }]);
        expect(html).toContain('width:100.00%');
        expect(html).not.toContain('width:150.00%');
        expect(html).not.toMatch(/top:2\d\d\.\d\d%/);
        expect(html).toContain('1 outside the frame');
    });
});

describe('minor output fixes', () => {
    it('a whole-run violation (width 0) is not printed as @0px', () => {
        const store = storeOf(1280, { '.nope': [] });
        const report = analyzeStore(store, { score: false });
        expect(formatConsole(report)).not.toContain('@0px');
        expect(formatSARIF(report)).not.toContain('@0px');
    });

    it('SARIF carries the tool version, and a physical location when there is a file', () => {
        const store = storeOf(320, { '.wide': [makeEl('.wide', { rect: makeRect(0, 0, 480, 40) })] });
        const sarif = JSON.parse(formatSARIF(analyzeStore(store, { score: false }), { toolVersion: '9.9.9' }));
        expect(sarif.runs[0].tool.driver.version).toBe('9.9.9');

        const contract = { name: 'x', version: 1, rules: [{ assert: 'noOverflow', args: {} }] };
        const contractSarif = JSON.parse(
            formatContractSARIF(verifyContract(contract, store), { toolVersion: '9.9.9', artifactUri: 'home.contract.json' }),
        );
        expect(contractSarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri).toBe('home.contract.json');
    });

    it('an unbounded max-width survives a JSON transport as Infinity', () => {
        const store = storeOf(320, { p: [makeEl('p')] });
        const wire = JSON.parse(JSON.stringify(toWire(store.snapshots.get(320)!)));
        const back = fromWire(wire).elements.get('p')![0];
        expect(back.styles.maxWidth).toBe(Infinity);
        expect(back.styles.maxHeight).toBe(Infinity);
    });

    it('init does not write the page-wide noOverflow twice when the page runs the runtime', () => {
        const store = {
            ...storeOf(1280, { main: [makeEl('main')] }),
            manifest: [{ id: 1, construct: 'style', target: '.hero', behavior: [], config: { fontSize: { value: 'fluid', min: 16, max: 32 } } }],
        };
        const rules = contractFromPage(store).contract.rules.filter((r) => r.assert === 'noOverflow');
        expect(rules).toHaveLength(1);
    });
});

describe('web fonts are loaded before a width is measured', () => {
    it('EvalSource waits for document.fonts after a resize', async () => {
        const seen: string[] = [];
        const source = new EvalSource(
            async (expr) => {
                seen.push(expr);
                return expr === 'window.innerWidth' ? 640 : true;
            },
            { setViewport: async () => {}, settleMs: 0 },
        );
        await source.setViewport(640, 900);
        expect(seen.some((e) => e.includes('document.fonts'))).toBe(true);
    });

    it('CdpSource waits for document.fonts after a resize', async () => {
        const calls: string[] = [];
        const client: CdpClient = {
            async send(method, params) {
                if (method === 'Runtime.evaluate') calls.push(String(params?.expression));
                return { result: { value: true } };
            },
        };
        await new CdpSource(client, { settleMs: 0 }).setViewport(640, 900);
        expect(calls.some((e) => e.includes('document.fonts'))).toBe(true);
    });
});
