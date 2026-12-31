/**
 * Driver-neutral sweeper: drives any MeasurementSource across viewport widths.
 * The Playwright sweep()/resweep() delegate here.
 */

import type { SnapshotStore, SweepOptions, ViewportSnapshot } from '@responsivejs/core/types';
import { DEFAULT_WIDTHS } from '@responsivejs/core/types';
import { refine, type AdaptiveCoverage } from './adaptive.js';
import type { MeasurementSource } from './types.js';

/** Source-level sweeps may omit `url` (pre-navigated / attached sources). */
export type SourceSweepOptions = Omit<SweepOptions, 'url'> & { url?: string; adaptive?: boolean | number; beforeMeasure?: (width: number) => Promise<void> };

/** Resolve sweep options to a concrete sorted list of widths. */
export function resolveWidths(opts: Pick<SweepOptions, 'widths' | 'from' | 'to' | 'step'>): number[] {
    if (opts.widths) return [...opts.widths].sort((a, b) => a - b);
    if (opts.from !== undefined && opts.to !== undefined) {
        const step = opts.step ?? 50;
        // a step <= 0 (or NaN) would never reach `to`: an endless sweep
        if (!(step > 0)) throw new Error(`r$: sweep step must be > 0, got ${step}`);
        const widths: number[] = [];
        for (let w = opts.from; w <= opts.to; w += step) {
            if (w + step === w) throw new Error('r$: sweep step too small to advance the width');
            widths.push(w);
        }
        return widths;
    }
    return [...DEFAULT_WIDTHS];
}

async function measureWithScroll(
    source: MeasurementSource,
    selectors: string[],
    height: number,
    scrollSteps: number,
): Promise<ViewportSnapshot> {
    const snapshot = await source.measure(selectors);
    if (!source.evaluate) {
        throw new Error(`r$: scroll sweeping needs an evaluate-capable source ('${source.kind}' has none)`);
    }

    const pageHeight = await source.evaluate<number>('document.documentElement.scrollHeight');

    for (let step = 1; step <= scrollSteps; step++) {
        const scrollY = Math.min(step * height, pageHeight - height);
        if (scrollY <= 0) break;

        await source.evaluate(`window.scrollTo(0, ${scrollY})`);
        const scrollSnapshot = await source.measure(selectors);
        scrollSnapshot.scrollY = scrollY;

        // Merge newly-visible elements (never overwrite what was already seen).
        for (const [sel, elements] of scrollSnapshot.elements) {
            const existing = snapshot.elements.get(sel);
            if (!existing) {
                snapshot.elements.set(sel, elements);
            } else {
                const seen = new Set(existing.map((e) => e.index));
                for (const el of elements) {
                    if (!seen.has(el.index)) existing.push(el);
                }
            }
        }
        for (const [sel, relations] of scrollSnapshot.childRelations) {
            if (!snapshot.childRelations.has(sel)) snapshot.childRelations.set(sel, relations);
        }
    }

    await source.evaluate('window.scrollTo(0, 0)');
    return snapshot;
}

/** Sweep a source across widths, producing a SnapshotStore. */
export async function sweepSource(source: MeasurementSource, opts: SourceSweepOptions): Promise<SnapshotStore & { adaptive?: AdaptiveCoverage }> {
    const seeds = resolveWidths(opts);
    const budget = opts.adaptive === true ? 32 : opts.adaptive ?? false;
    const widths = budget === false ? seeds : [...new Set(seeds)];
    if (budget !== false && (!Number.isSafeInteger(budget) || budget < widths.length || budget > 1024 ||
        widths.length < 2 || widths.some((w) => !Number.isSafeInteger(w) || w < 1))) {
        throw new Error('r$: adaptive sweep needs at least two distinct positive integer widths and a total integer budget covering them (maximum 1024)');
    }
    const height = opts.height || 900;
    const snapshots = new Map<number, ViewportSnapshot>();

    if (opts.url) {
        if (!source.open) throw new Error(`r$: source '${source.kind}' cannot open URLs — pre-navigate and omit url`);
        await source.open(opts.url);
    }

    if (opts.screenshots && !source.screenshot) {
        // Fail loud, not silent: a report claiming "with screenshots" that has
        // none would misrepresent what ran.
        throw new Error(`r$: source '${source.kind}' cannot take screenshots — drop the screenshots option or use a capable driver`);
    }

    let manifest: SnapshotStore['manifest'];
    const screenshots = opts.screenshots ? new Map<number, Uint8Array>() : undefined;
    const measure = async (w: number) => {
        await source.setViewport(w, height);
        await opts.beforeMeasure?.(w);
        const snapshot = opts.scroll
            ? await measureWithScroll(source, opts.selectors, height, opts.scrollSteps ?? 3)
            : await source.measure(opts.selectors);
        snapshots.set(w, snapshot);
        if (snapshot.manifest) manifest = snapshot.manifest;
        if (screenshots) screenshots.set(w, await source.screenshot!());
    };
    for (const w of widths) await measure(w);
    const adaptive = budget === false ? undefined : await refine(widths, snapshots, budget, measure);

    return {
        ...(adaptive && { adaptive }),
        snapshots,
        widths,
        selectors: opts.selectors,
        ...(source.axis && source.axis !== 'viewport' ? { axis: source.axis } : {}),
        ...(manifest ? { manifest } : {}),
        ...(screenshots ? { screenshots } : {}),
    };
}

/** Incremental re-sweep: re-measure specific widths/selectors into an existing store. */
export async function resweepSource(
    source: MeasurementSource,
    existing: SnapshotStore,
    opts: { widths?: number[]; selectors?: string[]; height?: number },
): Promise<SnapshotStore> {
    const widths = opts.widths ?? [...existing.widths];
    const selectors = opts.selectors ?? existing.selectors;
    const height = opts.height ?? 900;

    const snapshots = new Map(existing.snapshots);
    for (const w of widths) {
        await source.setViewport(w, height);
        snapshots.set(w, await source.measure(selectors));
    }

    return {
        snapshots,
        widths: [...new Set([...existing.widths, ...widths])].sort((a, b) => a - b),
        selectors: [...new Set([...existing.selectors, ...selectors])],
        ...(existing.axis ? { axis: existing.axis } : {}),
    };
}
