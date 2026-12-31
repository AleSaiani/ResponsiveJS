import type { ViewportSnapshot } from '@responsivejs/core/types';

export interface AdaptiveCoverage {
    budget: number;
    maxGap: number;
    /** Adjacent measured widths with a detected layout transition. */
    transitions: [number, number][];
}

/** Count visible direct children aligned with the first row. */
export function columns(snapshot: ViewportSnapshot, selector: string, index: number): number {
    const el = snapshot.elements.get(selector)?.[index];
    if (!el || !['grid', 'inline-grid', 'flex', 'inline-flex'].includes(el.computed.display)) return 0;
    const relations = snapshot.childRelations.get(selector);
    if (!relations) return 0;
    // The collector omits parents without children, so indices may differ.
    const relation = relations.length === snapshot.elements.get(selector)?.length ? relations[index]
        : relations.find(({ parentRect: p }) => p.x === el.rect.x && p.y === el.rect.y &&
            p.width === el.rect.width && p.height === el.rect.height);
    const rects = relation?.childRects.filter((r) => r.area > 0);
    if (!rects?.length) return 0;
    const top = rects.reduce((y, r) => Math.min(r.y, y), Infinity);
    return rects.filter((r) => r.y - top < 1).length;
}

function changed(a: ViewportSnapshot, b: ViewportSnapshot): boolean {
    const overflows = (s: ViewportSnapshot) => (s.pageScrollWidth ?? 0) > s.width;
    if (overflows(a) !== overflows(b)) return true;
    const gap = b.width - a.width;
    if (a.elements.size !== b.elements.size) return true;
    for (const [selector, left] of a.elements) {
        const right = b.elements.get(selector);
        if (!right || left.length !== right.length) return true;
        for (const [i, el] of left.entries()) {
            const other = right[i];
            if (columns(a, selector, i) !== columns(b, selector, i) ||
                el.computed.display !== other.computed.display || el.computed.visibility !== other.computed.visibility ||
                Math.abs(el.rect.height - other.rect.height) > 2 ||
                Math.abs(el.rect.width - other.rect.width) > gap + 2 ||
                (el.rect.right > a.width) !== (other.rect.right > b.width)) return true;
        }
    }
    return false;
}

// Split the widest gap every other turn, so one busy region cannot starve the rest.
export async function refine(
    widths: number[], snapshots: Map<number, ViewportSnapshot>, budget: number,
    measure: (width: number) => Promise<void>,
): Promise<AdaptiveCoverage> {
    const interval = (from: number, to: number) => ({
        from, to, gap: to - from, transition: changed(snapshots.get(from)!, snapshots.get(to)!),
    });
    const intervals = widths.slice(1).map((w, i) => interval(widths[i], w));
    for (let i = 0; widths.length < budget; i++) {
        const candidates = intervals.filter((s) => s.gap > 1);
        if (!candidates.length) break;
        const priority = (s: typeof candidates[number]) => i % 2 === 0 && s.transition ? 1 : 0;
        const best = candidates.reduce((a, b) => (priority(b) - priority(a) || b.gap - a.gap) > 0 ? b : a);
        const mid = best.from + Math.floor(best.gap / 2);
        await measure(mid);
        const index = intervals.indexOf(best);
        widths.splice(index + 1, 0, mid);
        intervals.splice(index, 1, interval(best.from, mid), interval(mid, best.to));
    }
    return {
        budget,
        maxGap: Math.max(...intervals.map((s) => s.gap)),
        transitions: intervals.filter((s) => s.transition).map((s) => [s.from, s.to]),
    };
}
