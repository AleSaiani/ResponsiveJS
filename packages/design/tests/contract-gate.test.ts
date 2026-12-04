/**
 * The contract gate: what makes `verify` fail. Three invariants —
 *   1. a rule the author wrote and the page violates fails the run;
 *   2. a rule whose targets were never measured fails the run;
 *   3. a recorded contract stays the author's contract (aliases intact).
 */

import { describe, it, expect } from 'vitest';
import { verifyContract, recordBaseline } from '../src/contract/verify.js';
import { makeStore, makeEl, makeRect } from './f3-fixtures.js';

// Two columns of different heights; a heading whose size regresses.
const store = () =>
    makeStore([320, 768, 1280], ['.col-a', '.col-b', 'h1', 'p'], (w, sel) => {
        if (sel === '.col-a') return [makeEl(sel, { rect: makeRect(0, 0, 100, 100) })];
        if (sel === '.col-b') return [makeEl(sel, { rect: makeRect(100, 0, 100, 200) })];
        if (sel === 'h1') return [makeEl(sel, { styles: { fontSize: w === 1280 ? 16 : 32 } })];
        return [makeEl(sel, { styles: { fontSize: 12 } })];
    });

describe('author rules fail the run when violated', () => {
    it('a violated rule without severity is an error, whatever the constraint emits natively', () => {
        const report = verifyContract({ version: 1, rules: [{ assert: 'sameHeight', args: { a: '.col-a', b: '.col-b' } }] }, store());
        expect(report.violations.length).toBeGreaterThan(0);
        expect(report.violations.every((v) => v.severity === 'error')).toBe(true);
        expect(report.pass).toBe(false);
    });

    it('generated-style rules (monotonic) fail too', () => {
        const report = verifyContract(
            { version: 1, rules: [{ assert: 'monotonic', args: { selector: 'h1', prop: 'fontSize', direction: 'up' } }] },
            store(),
        );
        expect(report.pass).toBe(false);
    });

    it('an explicit severity: warning is honoured — pass, but not clean', () => {
        const report = verifyContract(
            { version: 1, rules: [{ assert: 'sameHeight', args: { a: '.col-a', b: '.col-b' }, severity: 'warning' }] },
            store(),
        );
        expect(report.pass).toBe(true);
        expect(report.clean).toBe(false);
    });

    it('a satisfied contract is clean', () => {
        const report = verifyContract({ version: 1, rules: [{ assert: 'visible', args: { selector: 'h1' } }] }, store());
        expect(report.pass).toBe(true);
        expect(report.clean).toBe(true);
    });

    it('graded severities stay graded: overflow inside a scroll container is a warning', () => {
        const scroller = makeStore([320], ['.track'], (_w, sel) => [
            makeEl(sel, { rect: makeRect(0, 0, 900, 100), computed: { overflowContainment: 'scroll' } as never }),
        ]);
        const report = verifyContract({ version: 1, rules: [{ assert: 'noOverflow' }] }, scroller);
        const v = report.violations.find((x) => x.rule === 'noOverflow' && x.element === '.track[0]');
        expect(v?.severity).toBe('warning');
        expect(report.pass).toBe(true);
    });

    it('design-system profile rules keep the constraint severity (the author did not write them)', () => {
        const report = verifyContract({ version: 1, designSystem: { profile: 'apple-hig' }, rules: [] }, store());
        const readable = report.violations.find((v) => v.rule === 'textReadable');
        expect(readable?.severity).toBe('warning');
    });
});

describe('a rule whose targets were never measured fails', () => {
    it('a typo in a selector is contract.noTargets, not a silent pass', () => {
        const report = verifyContract(
            { version: 1, rules: [{ id: 'cta', assert: 'touchTarget', args: { selector: '.btn-primry' } }] },
            store(),
        );
        const v = report.violations.find((x) => x.rule === 'contract.noTargets');
        expect(v).toBeDefined();
        expect(v!.ruleId).toBe('cta');
        expect(v!.detail).toContain('.btn-primry');
        expect(report.rules[0].pass).toBe(false);
        expect(report.pass).toBe(false);
    });

    it('curve constraints on a missing selector are noTargets and count no check', () => {
        const report = verifyContract(
            {
                version: 1,
                rules: [
                    { assert: 'visible', args: { selector: 'h1' } },
                    { assert: 'monotonic', args: { selector: '.does-not-exist', prop: 'fontSize' } },
                ],
            },
            store(),
        );
        expect(report.rules[1].checks).toBe(0);
        expect(report.violations.some((v) => v.rule === 'contract.noTargets')).toBe(true);
        expect(report.pass).toBe(false);
    });

    it('every selector of a multi-selector rule must be found', () => {
        const report = verifyContract({ version: 1, rules: [{ assert: 'sameLine', args: { a: '.col-a', b: '.col-x' } }] }, store());
        const v = report.violations.find((x) => x.rule === 'contract.noTargets');
        expect(v?.detail).toContain('.col-x');
        expect(v?.detail).not.toContain('.col-a');
    });

    it('hidden is satisfied by absence — no noTargets', () => {
        const report = verifyContract({ version: 1, rules: [{ assert: 'hidden', args: { selector: '.modal' } }] }, store());
        expect(report.violations.some((v) => v.rule === 'contract.noTargets')).toBe(false);
        expect(report.pass).toBe(true);
    });

    it('design-system rules over default selectors the page lacks are not noTargets', () => {
        const report = verifyContract({ version: 1, designSystem: { profile: 'apple-hig' }, rules: [] }, store());
        expect(report.violations.some((v) => v.rule === 'contract.noTargets')).toBe(false);
    });

    it('a rule whose targets exist but that checked nothing is not a pass', () => {
        // breakpointSafe at 1024 needs widths around 1024: the sweep has none
        const report = verifyContract({ version: 1, rules: [{ id: 'bp', assert: 'breakpointSafe', args: { breakpoints: [1024] } }] }, store());
        const rule = report.rules.find((r) => r.ruleId === 'bp')!;
        expect(rule.checks).toBe(0);
        expect(rule.pass).toBe(false);
        const v = report.violations.find((x) => x.ruleId === 'bp')!;
        expect(v.rule).toBe('contract.noTargets');
        expect(v.detail).toMatch(/checked nothing/);
        expect(report.pass).toBe(false);
    });

    it('a profile name is a bundled profile, not anything the object prototype answers to', () => {
        for (const profile of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
            expect(() => verifyContract({ version: 1, designSystem: { profile }, rules: [] }, store()), profile).toThrow(
                /unknown design-system profile/,
            );
        }
    });

    it('a width-scoped rule only needs its targets inside its range', () => {
        const scoped = makeStore([320, 1280], ['.sidebar'], (w, sel) => (w < 768 ? [] : [makeEl(sel)]));
        const report = verifyContract(
            { version: 1, rules: [{ assert: 'visible', args: { selector: '.sidebar' }, when: { min: 768 } }] },
            scoped,
        );
        expect(report.pass).toBe(true);
    });
});

describe('recordBaseline keeps the author’s contract', () => {
    const authored = {
        version: 1 as const,
        selectors: { title: 'h1' },
        rules: [{ assert: 'visible' as const, args: { selector: '$title' } }],
        baselines: [
            { selector: '$title', prop: 'fontSize' as const },
            { selector: '.nope', prop: 'width' as const },
        ],
    };

    it('aliases survive in rules and baselines', () => {
        const recorded = recordBaseline(authored, store());
        expect(recorded.rules[0].args).toEqual({ selector: '$title' });
        expect(recorded.baselines![0].selector).toBe('$title');
        expect(recorded.baselines![0].curve).toEqual([
            [320, 32],
            [768, 32],
            [1280, 16],
        ]);
    });

    it('a baseline with no measurements stays empty — the caller decides it is a failure', () => {
        const recorded = recordBaseline(authored, store());
        expect(recorded.baselines![1].curve).toEqual([]);
    });
});
