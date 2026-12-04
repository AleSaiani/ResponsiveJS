import { describe, it, expect } from 'vitest';
import { StoreQuery } from '../src/snapshot.js';
import type { SnapshotStore, ViewportSnapshot } from '../src/types.js';

const snap = (width: number): ViewportSnapshot => ({
    width,
    height: 900,
    elements: new Map(),
    childRelations: new Map(),
    timestamp: 0,
});

const store = (widths: number[], measured: number[]): SnapshotStore => ({
    widths,
    selectors: [],
    snapshots: new Map(measured.map((w) => [w, snap(w)])),
});

describe('StoreQuery.at', () => {
    it('picks the nearest MEASURED width', () => {
        expect(new StoreQuery(store([320, 768, 1280], [320, 768, 1280])).at(700).viewport.width).toBe(768);
    });

    it('a width listed without a snapshot is skipped, not dereferenced', () => {
        // widths says 768, only 320 was measured: 700 is nearest to 768 on paper
        expect(new StoreQuery(store([320, 768], [320])).at(700).viewport.width).toBe(320);
    });

    it('an empty store says so, instead of a TypeError deep inside', () => {
        expect(() => new StoreQuery(store([], [])).at(500)).toThrow(/no measured width/);
    });
});
