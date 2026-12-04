// LiveValidator.scoreAt() when no snapshot exists for the width.
// L-94: it once recursed forever. Its first fix cleared EVERY collected width
// and returned the score of an empty layout — a number about no page (O6).
// Now: bounded, never destructive, and honest — measure the current width on
// demand, refuse a width nobody measured.

import { describe, it, expect } from 'vitest';
import { LiveValidator } from '../src/realtime/live.js';

function stubPage(innerWidth: number) {
    const calls = { get: 0, cleared: 0, measuredNow: 0 };
    // Functions are inspected by source (they reference `window`, which does
    // not exist in Node), never executed. The store never holds a snapshot.
    const page = {
        evaluate: async (fn: unknown) => {
            const src = typeof fn === 'function' ? fn.toString() : String(fn);
            if (src.includes('.clear(')) calls.cleared++;
            if (src.includes('__rjs_live_measure?.()')) { calls.measuredNow++; return undefined; }
            if (src.includes('.get(')) { calls.get++; return null; }
            if (src === 'window.innerHeight') return 800;
            if (src === 'window.innerWidth') return innerWidth;
            return undefined; // observer script
        },
        waitForTimeout: async () => {},
        setViewportSize: async () => {},
    };
    return { page, calls };
}

describe('LiveValidator.scoreAt — no snapshot for the width', () => {
    it('a width that was never measured is refused, not scored as an empty page', async () => {
        const { page, calls } = stubPage(1280);
        const v = new LiveValidator();
        await v.attach(page as never, ['.t']);
        await expect(v.scoreAt(320)).rejects.toThrow(/nothing measured at 320px .* resizeTo\(320\)/);
        expect(calls.cleared).toBe(0); // the collected widths survive
        expect(calls.measuredNow).toBe(0); // 320 is not the current width: cannot be measured now
    });

    it('the current width is measured on demand, and the probe stays bounded', async () => {
        const { page, calls } = stubPage(1280);
        const v = new LiveValidator();
        await v.attach(page as never, ['.t']);
        calls.get = 0; // the attach script embeds the collector, whose source has its own .get(
        await expect(v.scoreAt()).rejects.toThrow(/nothing measured at 1280px/);
        expect(calls.measuredNow).toBe(1);
        expect(calls.get).toBe(2);
        expect(calls.cleared).toBe(0);
    });
});
