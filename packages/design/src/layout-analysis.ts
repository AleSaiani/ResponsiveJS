import type { SnapshotStore, Violation, ViewportSnapshot } from '@responsivejs/core/types';
import { analyzeStore, selectorsWithoutElements } from './analyze/core.js';
import { unseenBecause } from './constraints/visibility.js';
import { columns } from './source/adaptive.js';

function state(snapshot: ViewportSnapshot, selector: string, index: number) {
    const el = snapshot.elements.get(selector)?.[index];
    if (!el) return 'absent';
    if (unseenBecause(el, snapshot.width)) return 'hidden';
    const count = columns(snapshot, selector, index);
    return el.computed.display + (count ? ' (' + count + ' columns)' : '');
}

export function inspectLayout(store: SnapshotStore, selector: string) {
    return store.widths.map((width) => {
        const snap = store.snapshots.get(width)!;
        return { width, matches: (snap.elements.get(selector) ?? []).map(({ rect, styles }, index) => ({
            index, state: state(snap, selector, index), rect, fontSize: styles.fontSize,
        })) };
    });
}

/** Ranges span observed samples only. Adjacent endpoints bound the transition. */
export function discoverBreakpoints(store: SnapshotStore) {
    const elements = [];
    const missing = [];
    for (const selector of store.selectors) {
        const count = Math.max(0, ...store.widths.map((w) => store.snapshots.get(w)!.elements.get(selector)?.length ?? 0));
        if (!count) missing.push(selector);
        for (let index = 0; index < count; index++) {
            const ranges: { from: number; to: number; state: string }[] = [];
            for (const width of store.widths) {
                const value = state(store.snapshots.get(width)!, selector, index);
                const last = ranges.at(-1);
                if (last?.state === value) last.to = width;
                else ranges.push({ from: width, to: width, state: value });
            }
            elements.push({ selector, index, ranges });
        }
    }
    return { widths: store.widths, elements, missing };
}

const identity = (v: Violation) => JSON.stringify([v.rule, v.element, v.width, v.severity ?? 'error']);

/** A persistent defect can get worse without changing its identity. */
export function worsened(before: Violation[], after: Violation[]) {
    const distance = (v: Violation) => Math.abs((v.actual ?? NaN) - (v.expected ?? NaN));
    const previous = new Map(before.map((v) => [identity(v), distance(v)]));
    return after.filter((v) => ['touchTarget', 'noOverflow', 'contrastRatio'].includes(v.rule) &&
        distance(v) > (previous.get(identity(v)) ?? Infinity));
}

/** Multiset subtraction keeps repeated findings and treats severity changes separately. */
export function difference(left: Violation[], right: Violation[]) {
    const counts = new Map<string, number>();
    for (const v of right) counts.set(identity(v), (counts.get(identity(v)) ?? 0) + 1);
    return left.filter((v) => {
        const n = counts.get(identity(v)) ?? 0;
        if (!n) return true;
        counts.set(identity(v), n - 1);
        return false;
    });
}

export function compareLayouts(before: SnapshotStore, after: SnapshotStore, tolerance = 2, requireEverySelector = false) {
    if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error('Expected nonnegative pixel tolerance');
    if (!before.widths.length || (before.axis ?? 'viewport') !== (after.axis ?? 'viewport') ||
        JSON.stringify(before.widths) !== JSON.stringify(after.widths) ||
        JSON.stringify(before.selectors) !== JSON.stringify(after.selectors)) {
        throw new Error('Compare the same axis, widths and selectors');
    }
    const missing = selectorsWithoutElements(before, before.selectors);
    if (missing.length === before.selectors.length || (requireEverySelector && missing.length)) {
        throw new Error('No baseline targets for ' + missing.join(', '));
    }
    const changes = [];
    for (const width of before.widths) {
        const a = before.snapshots.get(width)!;
        const b = after.snapshots.get(width)!;
        if (a.height !== b.height) throw new Error('Compare the same viewport height');
        for (const selector of before.selectors) {
            const left = a.elements.get(selector) ?? [];
            const right = b.elements.get(selector) ?? [];
            for (let index = 0; index < Math.max(left.length, right.length); index++) {
                const from = state(a, selector, index);
                const to = state(b, selector, index);
                const target = { width, selector, index };
                if (from !== to) changes.push({ ...target, property: 'state', from, to });
                if (!left[index] || !right[index]) continue;
                for (const property of ['width', 'height', 'x', 'y'] as const) {
                    const oldValue = left[index].rect[property];
                    const newValue = right[index].rect[property];
                    const delta = newValue - oldValue;
                    if (Math.abs(delta) > tolerance) changes.push({ ...target, property, from: oldValue, to: newValue, delta });
                }
            }
        }
    }
    const findings = (store: SnapshotStore) => analyzeStore(store, { score: false, requireEverySelector }).violations;
    const a = findings(before);
    const b = findings(after);
    const regressions = [...difference(b, a), ...worsened(a, b)];
    const improvements = [...difference(a, b), ...worsened(b, a)];
    const pass = !regressions.some((v) => (v.severity ?? 'error') === 'error');
    return { widths: before.widths, tolerance, pass, changes, regressions, improvements };
}
