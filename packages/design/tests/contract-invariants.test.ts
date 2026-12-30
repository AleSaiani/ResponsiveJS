import { expect, it } from 'vitest';
import { verifyContract } from '../src/contract/verify.js';
import { formatContractConsole } from '../src/report/reporter.js';
import { makeStore, makeEl, makeRect } from './f3-fixtures.js';

const page = (x = 0) => makeStore([320], ['main'], () => [makeEl('main', { rect: makeRect(x) })]);
const visible = (selector: string) => ({ assert: 'visible', args: { selector } });

it('rejects empty and pending-only runs without counting diagnostics as checks', () => {
    for (const spec of [{}, { baselines: [{ selector: 'main', prop: 'width' }] }, { rules: [visible('aside')] }]) {
        const report = verifyContract({ version: 1, rules: [], ...spec }, page());
        expect(report).toMatchObject({ pass: false, clean: false, total: 0, passed: 0, failed: 0 });
        expect(formatContractConsole(report)).toContain('contract.noChecks');
    }
});

it('does not silently skip a missing score scope beside a successful check', () => {
    for (const when of [undefined, { max: 400 }]) {
        const score = [{ scope: 'aside', min: 0.9, ...(when && { when }) }];
        const report = verifyContract({ version: 1, rules: [visible('main')], score }, page());
        expect(report).toMatchObject({ pass: false, total: 1, passed: 1, failed: 0 });
        expect(report.violations[0].rule).toBe('contract.noTargets');
    }
});

it('counts score metrics independently even at the same width', () => {
    const score = [{ min: 1, metrics: { density: 1 }, when: { max: 400 } }];
    const report = verifyContract({ version: 1, rules: [], score }, page());
    expect(report.failed).toBe(2);
    expect(report.total).toBe(report.passed + report.failed);
});

it('checks signed coordinates, inclusive boundaries and accounting over generated cases', () => {
    for (let x = -100; x <= 100; x += 20) {
        for (const tolerance of [{}, { percent: 5 }, { px: 0 }, { px: 3, percent: 5 }]) {
            const limit = Math.min(tolerance.px ?? Infinity, tolerance.percent && x ? Math.abs(x) / 20 : tolerance.px ?? 2);
            for (const delta of [-150, -limit, 0, limit, limit + 1]) {
                const baselines = [{ selector: 'main', prop: 'x', curve: [[320, x]], tolerance }];
                const report = verifyContract({ version: 1, rules: [visible('aside')], baselines }, page(x + delta));
                expect(report.failed).toBe(Number(Math.abs(delta) > limit));
                expect(report.passed + report.failed).toBe(report.total);
            }
        }
    }
});
