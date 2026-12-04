/**
 * The report and store formats name their axis and version, and a violation
 * that belongs to no single width carries no width — never a `0` that reads
 * like a measurement at 0px.
 */

import { describe, it, expect } from 'vitest';
import { analyzeStore } from '../src/analyze/core.js';
import { verifyContract } from '../src/contract/verify.js';
import { sweepContract } from '../src/contract/plan.js';
import { sweepSource } from '../src/source/sweep.js';
import { storeToJSON, storeFromJSON, toWire, type SerializedStore } from '../src/browser/wire.js';
import { formatConsole, formatCompact, formatSARIF, formatContractConsole, formatContractSARIF } from '../src/report/reporter.js';
import type { MeasurementSource } from '../src/source/types.js';
import { makeStore, makeEl, makeRect, makeSnapshot, FakeSource } from './f3-fixtures.js';

const page = () => makeStore([320, 1280], ['h1'], (w, sel) => [makeEl(sel, { rect: makeRect(0, 0, w / 2, 40) })]);

describe('UnifiedReport format', () => {
    it('carries formatVersion 1 and the viewport axis by default', () => {
        const report = analyzeStore(page(), { score: false });
        expect(report.formatVersion).toBe(1);
        expect(report.axis).toBe('viewport');
    });

    it('reports the container axis for a store swept on a harness', () => {
        const report = analyzeStore({ ...page(), axis: 'container' }, { score: false });
        expect(report.axis).toBe('container');
    });

    it('analyze.noTargets has no width, and byWidth counts only measured widths', () => {
        const report = analyzeStore(makeStore([320], ['.ghost'], () => []), { score: false });
        const v = report.violations.find((x) => x.rule === 'analyze.noTargets');
        expect(v).toBeDefined();
        expect(v).not.toHaveProperty('width');
        expect(Object.keys(report.summary.byWidth)).not.toContain('0');
        expect(Object.keys(report.summary.byWidth)).not.toContain('undefined');
    });
});

describe('ContractReport format', () => {
    it('carries formatVersion 1 and the axis', () => {
        const report = verifyContract({ version: 1, rules: [{ assert: 'visible', args: { selector: 'h1' } }] }, page());
        expect(report.formatVersion).toBe(1);
        expect(report.axis).toBe('viewport');
    });

    it('a component contract reports the container axis', () => {
        const report = verifyContract(
            { version: 1, container: { harness: '#h', widths: [320, 1280] }, rules: [{ assert: 'visible', args: { selector: 'h1' } }] },
            page(),
        );
        expect(report.axis).toBe('container');
    });

    it('whole-run violations (noTargets, noChecks, average score) carry no width', () => {
        const noTargets = verifyContract({ version: 1, rules: [{ assert: 'visible', args: { selector: '.typo' } }] }, page());
        expect(noTargets.violations.find((v) => v.rule === 'contract.noTargets')).not.toHaveProperty('width');

        const noChecks = verifyContract({ version: 1, rules: [{ assert: 'monotonic', args: { selector: 'h1', prop: 'fontSize' }, when: { min: 5000 } }] }, page());
        expect(noChecks.violations.find((v) => v.rule === 'contract.noChecks')).not.toHaveProperty('width');

        const score = verifyContract({ version: 1, rules: [], score: [{ min: 1 }] }, page());
        const avg = score.violations.find((v) => v.rule === 'score.overall');
        expect(avg).toBeDefined();
        expect(avg).not.toHaveProperty('width');
    });
});

describe('renderers of a violation without width', () => {
    it('print neither "undefined" nor "@0px"', () => {
        const analyzed = analyzeStore(makeStore([320], ['.ghost'], () => []), { score: false });
        const verified = verifyContract({ version: 1, rules: [{ assert: 'visible', args: { selector: '.typo' } }] }, page());
        const outputs = [
            formatConsole(analyzed),
            formatCompact({ pass: false, total: 1, passed: 0, failed: 1, violations: analyzed.violations }),
            formatSARIF(analyzed),
            formatContractConsole(verified),
            formatContractSARIF(verified),
        ];
        for (const text of outputs) {
            expect(text).not.toContain('undefined');
            expect(text).not.toContain('@0px');
        }
    });
});

describe('sweeps record their axis', () => {
    it('a viewport sweep leaves the store on the default axis', async () => {
        const source = new FakeSource((w) => makeSnapshot(w, new Map()));
        const store = await sweepSource(source, { url: '', selectors: [], widths: [320] });
        expect(store.axis ?? 'viewport').toBe('viewport');
    });

    it('a harness sweep marks the store as container', async () => {
        let width = 0;
        const source: MeasurementSource = {
            kind: 'eval-page',
            async setViewport() {},
            async measure() {
                throw new Error('unused');
            },
            async evaluate<T>(expression: string): Promise<T> {
                const resize = /el\.style\.width = "(\d+)px"/.exec(expression);
                if (resize) {
                    width = Number(resize[1]);
                    return true as T;
                }
                if (expression.includes('removeProperty')) return undefined as T;
                return toWire(makeSnapshot(width, new Map([['.c', [makeEl('.c')]]]))) as T;
            },
        };
        const store = await sweepContract(source, { version: 1, container: { harness: '#h', widths: [300] }, rules: [] });
        expect(store.axis).toBe('container');
    });
});

describe('SerializedStore format', () => {
    it('round-trips with formatVersion 1 and the axis', () => {
        const json = storeToJSON({ ...page(), axis: 'container' });
        expect(json.formatVersion).toBe(1);
        expect(json.axis).toBe('container');
        expect(storeFromJSON(json).axis).toBe('container');
    });

    it('rejects a format version it does not know', () => {
        const json = { ...storeToJSON(page()), formatVersion: 2 } as unknown as SerializedStore;
        expect(() => storeFromJSON(json)).toThrow(/formatVersion 2/);
    });

    it('reads a pre-1.0 store, which had no formatVersion', () => {
        const { formatVersion: _omitted, ...legacy } = storeToJSON(page());
        expect(storeFromJSON(legacy as SerializedStore).widths).toEqual([320, 1280]);
    });
});
