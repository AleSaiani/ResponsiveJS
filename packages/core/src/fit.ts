/**
 * fit — the direction design needs: measured samples → the construct that
 * draws them. `sample()` turns a function into points; `fit()` turns points
 * back into a function r$ can write: a kind, a min and a max over a domain.
 *
 * Over a fixed domain every candidate kind is `min + (max − min)·g(t)` with
 * `t` the clamped progress through the domain, so each fit is an ordinary
 * least-squares line of the values on g(t) — closed form, no iteration.
 * The candidates are exactly what `fluid(min, max, { curve })` can express:
 * linear, exponential and logarithmic (base 4, as the runtime uses) and the
 * four named CSS easings. Pure math, no DOM.
 */

import type { Curve } from './curve.js';
import { cubicBezier, EASINGS, progress, type Domain } from './interpolate.js';

/** A curve kind `fit()` can return — each one a `fluid(min, max, { curve })` the runtime writes. */
export type FitKind = 'linear' | 'exponential' | 'logarithmic' | 'ease' | 'ease-in' | 'ease-out' | 'ease-in-out';

/** Simplest first: when two kinds fit equally well, the earlier one wins. */
export const FIT_KINDS: readonly FitKind[] = ['linear', 'exponential', 'logarithmic', 'ease', 'ease-in', 'ease-out', 'ease-in-out'];

export interface FitResult {
    kind: FitKind;
    /** Value at domain.min. */
    min: number;
    /** Value at domain.max. */
    max: number;
    domain: Domain;
    /** Root-mean-square error of the fitted curve against the points, in the values' unit. */
    rmse: number;
}

export interface FitOptions {
    /** Candidate kinds. Default: all of FIT_KINDS. */
    kinds?: readonly FitKind[];
    /**
     * How much worse (as a fraction of the values' range) a simpler kind may fit
     * and still win. Default 0.005: a near-straight measurement is called linear,
     * not an easing that tracks its noise.
     */
    tieTolerance?: number;
}

const LN4 = Math.log(4);

function shapeOf(kind: FitKind): (t: number) => number {
    switch (kind) {
        case 'linear':
            return (t) => t;
        case 'exponential':
            return (t) => (Math.pow(4, t) - 1) / 3;
        case 'logarithmic':
            return (t) => Math.log(1 + 3 * t) / LN4;
        default:
            return cubicBezier(EASINGS[kind]);
    }
}

function toPairs(points: Curve | readonly (readonly [number, number])[]): [number, number][] {
    const pairs = points instanceof Map ? [...points] : points.map(([w, v]) => [w, v] as [number, number]);
    for (const [w, v] of pairs) {
        if (!Number.isFinite(w) || !Number.isFinite(v)) {
            throw new Error(`fit(): every point must be a finite [width, value] pair, got [${w}, ${v}]`);
        }
    }
    return pairs;
}

/**
 * The curve kind, min and max that best reproduce `points` over `domain`.
 * Points outside the domain count at its clamped ends, as the runtime does.
 * Throws when the points cannot determine a curve: fewer than two, a domain
 * with min ≥ max, or no two points at different progress through the domain.
 */
export function fit(points: Curve | readonly (readonly [number, number])[], domain: Domain, opts: FitOptions = {}): FitResult {
    if (!(domain.max > domain.min)) throw new Error(`fit(): domain.min must be < domain.max, got [${domain.min}, ${domain.max}]`);
    const pairs = toPairs(points);
    if (pairs.length < 2) throw new Error(`fit(): needs at least 2 points, got ${pairs.length}`);

    const ts = pairs.map(([w]) => progress(w, domain));
    if (ts.every((t) => t === ts[0])) {
        throw new Error('fit(): every point sits at the same progress through the domain — nothing to fit a curve to');
    }
    const values = pairs.map(([, v]) => v);
    const n = values.length;
    const meanY = values.reduce((s, v) => s + v, 0) / n;
    const range = Math.max(...values) - Math.min(...values);

    const kinds = opts.kinds ?? FIT_KINDS;
    if (kinds.length === 0) throw new Error('fit(): kinds must not be empty');
    const candidates: FitResult[] = [];
    for (const kind of FIT_KINDS.filter((k) => kinds.includes(k))) {
        const shape = shapeOf(kind);
        const g = ts.map(shape);
        const meanG = g.reduce((s, x) => s + x, 0) / n;
        let sxx = 0;
        let sxy = 0;
        for (let i = 0; i < n; i++) {
            sxx += (g[i] - meanG) ** 2;
            sxy += (g[i] - meanG) * (values[i] - meanY);
        }
        const slope = sxx === 0 ? 0 : sxy / sxx;
        const min = meanY - slope * meanG;
        let sse = 0;
        for (let i = 0; i < n; i++) sse += (values[i] - (min + slope * g[i])) ** 2;
        candidates.push({ kind, min, max: min + slope, domain: { min: domain.min, max: domain.max }, rmse: Math.sqrt(sse / n) });
    }

    const best = Math.min(...candidates.map((c) => c.rmse));
    const slack = (opts.tieTolerance ?? 0.005) * range;
    // candidates are in FIT_KINDS order, simplest first
    return candidates.find((c) => c.rmse <= best + slack)!;
}
