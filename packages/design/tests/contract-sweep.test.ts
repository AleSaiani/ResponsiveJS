/**
 * sweepContract — the one sweep verify and record share. A component
 * contract must resize its harness for both; a page contract the viewport.
 */

import { describe, it, expect } from 'vitest';
import type { MeasurementSource } from '../src/source/types.js';
import { sweepContract } from '../src/contract/plan.js';
import { toWire } from '../src/browser/wire.js';
import { makeEl, makeRect, makeSnapshot } from './f3-fixtures.js';

/** A page reachable only through eval: resizing the window is a recorded call. */
function evalPage() {
    const calls: string[] = [];
    let harnessWidth = 0;
    const source: MeasurementSource = {
        kind: 'eval-page',
        async setViewport(width) {
            calls.push(`window:${width}`);
        },
        async measure() {
            throw new Error('page contracts only in this fake');
        },
        async evaluate<T>(expression: string): Promise<T> {
            const resize = /el\.style\.width = "(\d+)px"/.exec(expression);
            if (resize) {
                harnessWidth = Number(resize[1]);
                calls.push(`harness:${harnessWidth}`);
                return true as T;
            }
            if (expression.includes('removeProperty')) {
                calls.push('harness:restored');
                return undefined as T;
            }
            // the collect expression: a child at 50% of the harness
            const snapshot = makeSnapshot(harnessWidth, new Map([['.c', [makeEl('.c', { rect: makeRect(0, 0, harnessWidth / 2, 20) })]]]));
            return toWire(snapshot) as T;
        },
    };
    return { source, calls };
}

describe('sweepContract', () => {
    const component = { version: 1, container: { harness: '#h', widths: [300, 500] }, rules: [], baselines: [{ selector: '.c', prop: 'width' }] };

    it('a component contract resizes the harness, never the window, and restores it', async () => {
        const { source, calls } = evalPage();
        const store = await sweepContract(source, component);
        expect(calls).toEqual(['harness:300', 'harness:500', 'harness:restored']);
        expect(store.widths).toEqual([300, 500]);
        expect(store.snapshots.get(500)!.elements.get('.c')![0].rect.width).toBe(250);
    });

    it('a source that cannot evaluate is told why, for a component contract', async () => {
        const { source } = evalPage();
        await expect(sweepContract({ ...source, evaluate: undefined }, component)).rejects.toThrow(/container\.harness/);
    });
});
