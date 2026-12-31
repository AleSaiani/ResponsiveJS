import { expect, it } from 'vitest';
import { FakeSource, makeSnapshot } from './f3-fixtures.js';
import { analyze } from '../src/analyze/index.js';
import { sweepSource } from '../src/source/sweep.js';
import { formatConsole, formatJSON } from '../src/report/reporter.js';

const source = () => new FakeSource((width) => ({
    ...makeSnapshot(width, new Map()), pageScrollWidth: width < 333 ? 400 : width,
}));
const selectors = ['main'];

it('refines overflow boundaries and exposes sampled precision', async () => {
    const driver = source();
    const report = await analyze({ source: driver, selectors, widths: [384, 320, 320], adaptive: 16, a11y: false });
    expect(report.adaptive?.transitions).toEqual([[332, 333]]);
    expect(report.widths).toHaveLength(16);
    expect(driver.calls.filter((s) => s.startsWith('measure:'))).toHaveLength(16);
    expect(formatConsole(report)).toContain('332-333');
    expect(JSON.parse(formatJSON(report)).adaptive).toEqual(report.adaptive);
});

it('generates sorted unique samples within budget and stops at pixel resolution', async () => {
    for (let gap = 1; gap <= 40; gap++) {
        const store = await sweepSource(source(), { selectors, widths: [320, 320 + gap], adaptive: 12 });
        expect(store.widths).toEqual([...store.snapshots.keys()].sort((a, b) => a - b));
        expect(store.widths.length).toBe(Math.min(gap + 1, 12));
        if (gap < 12) expect(store.adaptive?.maxGap).toBe(1);
    }
});

it('validates budgets before navigating', async () => {
    const driver = source();
    for (const adaptive of [1, 1.5, 1025]) {
        await expect(sweepSource(driver, { selectors, widths: [320, 640], adaptive, url: 'test' })).rejects.toThrow('budget');
    }
    expect(driver.calls).toEqual([]);
});
