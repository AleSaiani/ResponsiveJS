/**
 * The value model. A ResponsiveValue is a pure description: resolve(width)
 * computes it, toStatic() emits CSS when the value can live without JS
 * (the CSS-first contract). No signals here — callers supply the width.
 */

import type { Domain, EasingName, Bezier } from '@responsivejs/core/interpolate';
import * as interp from '@responsivejs/core/interpolate';
import { domain as configDomain, configState } from './config.js';
import { colorFluid, looksLikeColor } from './interpolate-color.js';
import { stringFluid } from './interpolate-string.js';
import { assertDomain, canClamp, fluidClamp, formatQuantity } from './clamp.js';

export const RESPONSIVE_VALUE: unique symbol = Symbol.for('responsivejs.value');

export type CurveSpec = 'linear' | 'exponential' | 'logarithmic' | EasingName | Bezier;

export interface StaticContext {
    selector: string;
    property: string;
    domain: Domain;
    breakpoints: number[];
    container: boolean;
    unit: string;
}

/** CSS emitted for a value that needs no JS. */
export interface StaticEmission {
    /** Base (unscoped) declaration value, e.g. a clamp() expression. */
    declaration?: string;
    /**
     * Additional width-scoped declaration values (min/max in px). Scoped by
     * @media, or by @container when `container` is set — the query must
     * measure the same width the value resolves against.
     */
    mediaBlocks?: {
        /** inclusive: width >= min */
        min?: number;
        /** inclusive: width <= max */
        max?: number;
        /** exclusive: width < below — what `width < breakpoint` means, fractional widths included */
        below?: number;
        container?: boolean;
        declaration: string;
    }[];
}

/** Cross-element domain: the value follows ANOTHER element's width. */
export interface ElementSource {
    readonly kind: 'element';
    readonly target: string | Element;
}

export interface ResponsiveValue {
    readonly [RESPONSIVE_VALUE]: true;
    readonly kind: 'fluid' | 'stepped' | 'conditional' | 'custom' | 'combined' | 'color' | 'string';
    /** Bind to the nearest observed container instead of the viewport. */
    readonly container?: boolean;
    /** Bind to a specific element's width (fromElement) — always JS-driven. */
    readonly source?: ElementSource;
    readonly unit?: string;
    /** Serializable declaration — what the provenance manifest ships so an
     *  agent (or `rjs init`) can regenerate the construct call. Plain JSON. */
    readonly meta?: Record<string, unknown>;
    /**
     * The value at `width`. A number is unit-less: the caller formats it with
     * the value's own `unit` or, failing that, the context `unit` — the same
     * unit toStatic() receives in its StaticContext. Wrappers (conditionals,
     * transforms, combine) pass `unit` down so a nested part keeps its own.
     */
    resolve(width: number, unit?: string): string | number;
    /** null → the value must stay JS-driven. */
    toStatic(ctx: StaticContext): StaticEmission | null;
}

export type StyleValue = ResponsiveValue | ((width: number) => string | number) | string | number;
export type StyleMap = Record<string, StyleValue>;

export function isResponsiveValue(v: unknown): v is ResponsiveValue {
    return typeof v === 'object' && v !== null && RESPONSIVE_VALUE in v;
}

/**
 * Resolve a value that sits INSIDE another one (a branch, a transform
 * argument, a combine part). A part that declares its own unit comes back as
 * CSS text carrying it — `fluid(1, 2, 'rem')` behind a breakpoint is `1.5rem`,
 * never a bare 1.5 the outer layer would format as px. A part without a unit
 * comes back as a number, for the outer layer to format with `unit`.
 */
export function resolvePart(v: StyleValue | undefined, width: number, unit?: string): string | number {
    if (v === undefined) return '';
    if (isResponsiveValue(v)) {
        const resolved = v.resolve(width, v.unit ?? unit);
        return typeof resolved === 'number' && v.unit !== undefined ? formatQuantity(resolved, v.unit) : resolved;
    }
    return typeof v === 'function' ? v(width) : v;
}

/** Internal helper: brand a value description. */
export function makeValue(
    desc: Omit<ResponsiveValue, typeof RESPONSIVE_VALUE>,
): ResponsiveValue {
    return { ...desc, [RESPONSIVE_VALUE]: true } as ResponsiveValue;
}

/**
 * Same value, with an explicit unit — how the tagged template folds a literal
 * suffix (`${fluid(14, 24)}px`) into the value instead of degrading it to a
 * JS-only concatenation. Both the static and the dynamic path read `unit`.
 */
export function withUnit(value: ResponsiveValue, unit: string): ResponsiveValue {
    if (value.unit === unit) return value;
    if (value.unit !== undefined) {
        throw new Error(`r$: value already declares unit '${value.unit}' — cannot also apply '${unit}'.`);
    }
    return { ...value, unit } as ResponsiveValue;
}

export interface FluidOpts {
    curve?: CurveSpec;
    unit?: string;
    container?: boolean;
    /** Cross-element domain: fluid(14, 18, { domain: fromElement('.sidebar') }). */
    domain?: ElementSource;
    /** Domain override (defaults to the configured breakpoint range). */
    from?: number;
    to?: number;
}

/**
 * `container: true` changes WHAT is measured, not the range it is measured
 * over. Left implicit, the value interpolates across the project's *viewport*
 * breakpoints: a card that lives between 240px and 820px inside a [320, 1440]
 * project walks a fifth of its own curve, and the symptom is "the library does
 * nothing". That is a bug worth refusing to compile rather than documenting.
 */
function assertContainerDomain(opts: FluidOpts | undefined, call: string): void {
    if (!opts?.container) return;
    if (opts.from !== undefined || opts.to !== undefined || opts.domain !== undefined) return;
    throw new Error(
        `r$: ${call} is bound to its container but never says how wide that container gets, ` +
            `so it would interpolate over the viewport breakpoints instead. Declare the range: ` +
            `{ container: true, from: <narrowest px>, to: <widest px> }`,
    );
}

export function domainOf(opts?: FluidOpts): Domain {
    const d = configDomain();
    if (opts?.from === undefined && opts?.to === undefined) {
        if (!(d.min < d.max)) {
            // otherwise the JS half resolves a step and the CSS half throws at emission
            throw new Error(
                `r$: fluid() has no width range to interpolate over: only one breakpoint is configured (${d.min}px). ` +
                    `Configure at least two breakpoints, or give the value its own { from, to }.`,
            );
        }
        return d;
    }
    const out = { min: opts.from ?? d.min, max: opts.to ?? d.max };
    assertDomain(out);
    return out;
}

export function buildWidthFn(min: number, max: number, curve: CurveSpec, d: Domain): interp.WidthFn {
    if (curve === 'linear') return interp.linear(min, max, d);
    if (curve === 'exponential') return interp.exponential(min, max, d);
    if (curve === 'logarithmic') return interp.logarithmic(min, max, d);
    return interp.eased(min, max, curve, d);
}

// ─── fluid() — the polymorphic entry ────────────────────────────────────

export function fluid(min: number, max: number, unit?: string): ResponsiveValue;
export function fluid(min: number, max: number, opts: FluidOpts): ResponsiveValue;
export function fluid(values: number[], opts?: FluidOpts): ResponsiveValue;
export function fluid(from: string, to: string, opts?: FluidOpts): ResponsiveValue;
export function fluid(
    a: number | string | number[],
    b?: number | string | FluidOpts,
    c?: string | FluidOpts,
): ResponsiveValue {
    // fluid([8, 16, 24, 32], opts?)
    if (Array.isArray(a)) {
        assertContainerDomain(b as FluidOpts | undefined, 'fluid([…])');
        return arrayFluid(a, b as FluidOpts | undefined);
    }

    const opts: FluidOpts = typeof c === 'string' ? { unit: c } : (c ?? {});
    assertContainerDomain(opts, 'fluid()');

    // fluid('#f00', '#00f') — color or structural string track
    if (typeof a === 'string' || typeof b === 'string') {
        if (typeof a !== 'string' || typeof b !== 'string') {
            throw new Error(`fluid(): endpoints must both be numbers or both strings, got ${typeof a} and ${typeof b}`);
        }
        if (looksLikeColor(a) && looksLikeColor(b)) return colorFluid(a, b, opts);
        return stringFluid(a, b, opts);
    }

    return numericFluid(a, b as number, opts);
}

function numericFluid(min: number, max: number, opts: FluidOpts): ResponsiveValue {
    const curve = opts.curve ?? 'linear';
    domainOf(opts); // an explicit from/to must be a real range — fail at the call site
    return makeValue({
        kind: 'fluid',
        container: opts.container,
        source: opts.domain,
        unit: opts.unit,
        meta: {
            value: 'fluid',
            min,
            max,
            ...(curve !== 'linear' ? { curve } : {}),
            ...(opts.unit ? { unit: opts.unit } : {}),
            ...(opts.from !== undefined ? { from: opts.from } : {}),
            ...(opts.to !== undefined ? { to: opts.to } : {}),
            ...(opts.container ? { container: true } : {}),
            ...(opts.domain && typeof opts.domain.target === 'string' ? { follows: opts.domain.target } : {}),
        },
        resolve(width) {
            return buildWidthFn(min, max, curve, domainOf(opts))(width);
        },
        toStatic(ctx) {
            if (curve !== 'linear' || opts.domain) return null; // element-driven ⇒ JS
            const unit = opts.unit ?? ctx.unit;
            if (!canClamp(unit)) return null;
            const d = opts.from !== undefined || opts.to !== undefined ? domainOf(opts) : ctx.domain;
            return { declaration: fluidClamp(min, max, d, unit, opts.container ?? ctx.container) };
        },
    });
}

/**
 * Per-breakpoint values: n values over the first n configured breakpoints
 * (when counts match) or distributed evenly across the full domain otherwise.
 */
function arrayFluid(values: number[], opts?: FluidOpts): ResponsiveValue {
    if (values.length === 0) throw new Error('fluid(): values array must not be empty');
    if (values.some((v) => typeof v !== 'number')) {
        throw new Error('fluid(): per-breakpoint arrays support numbers only');
    }

    if (opts?.curve === 'exponential' || opts?.curve === 'logarithmic') {
        throw new Error(
            `fluid([…]): curve '${opts.curve}' needs two endpoints — use fluid(min, max, { curve }) or an easing between the points.`,
        );
    }
    // An explicit range (always present for container values) is the domain the
    // points are spread over; only without one do they sit on the viewport breakpoints.
    const explicitRange = opts?.from !== undefined || opts?.to !== undefined;
    // two or more points need a real range to spread over — refuse here, not at emission
    if (explicitRange || values.length > 1) domainOf(opts);

    const points = (): [number, number][] => {
        const bps = configState.get().breakpoints;
        if (!explicitRange) {
            if (values.length === 1) return [[bps[0], values[0]]];
            if (values.length <= bps.length) return values.map((v, i) => [bps[i], v]);
        }
        const d = domainOf(opts);
        if (values.length === 1) return [[d.min, values[0]]];
        const step = (d.max - d.min) / (values.length - 1);
        return values.map((v, i) => [d.min + step * i, v]);
    };

    const easing = opts?.curve && opts.curve !== 'linear' ? opts.curve : undefined;

    return makeValue({
        kind: 'fluid',
        container: opts?.container,
        source: opts?.domain,
        unit: opts?.unit,
        meta: {
            value: 'fluid',
            values,
            ...(opts?.curve && opts.curve !== 'linear' ? { curve: opts.curve } : {}),
            ...(opts?.unit ? { unit: opts.unit } : {}),
            ...(opts?.from !== undefined ? { from: opts.from } : {}),
            ...(opts?.to !== undefined ? { to: opts.to } : {}),
            ...(opts?.container ? { container: true } : {}),
            ...(opts?.domain && typeof opts.domain.target === 'string' ? { follows: opts.domain.target } : {}),
        },
        resolve(width) {
            return interp.piecewise(points(), easing)(width);
        },
        toStatic(ctx) {
            if (easing || opts?.domain) return null; // eased or element-driven ⇒ JS
            const pts = points();
            const unit = opts?.unit ?? ctx.unit;
            const container = opts?.container ?? ctx.container;
            if (pts.length === 1) return { declaration: formatQuantity(pts[0][1], unit) };
            if (!canClamp(unit)) return null;
            const blocks: { min?: number; declaration: string }[] = [];
            for (let i = 1; i < pts.length; i++) {
                const [w0, v0] = pts[i - 1];
                const [w1, v1] = pts[i];
                const decl = v0 === v1 ? formatQuantity(v0, unit) : fluidClamp(v0, v1, { min: w0, max: w1 }, unit, container);
                if (i === 1) blocks.push({ declaration: decl });
                else blocks.push({ min: w0, declaration: decl });
            }
            const [base, ...media] = blocks;
            // The segments switch on the width the value measures: a container
            // value's segments are @container blocks, never viewport @media.
            return {
                declaration: base.declaration,
                mediaBlocks: media.map((b) => ({ ...b, ...(container ? { container: true } : {}) })),
            };
        },
    });
}

/** Wrap a custom (width) => value function. Always JS-driven. */
export function custom(
    fn: (width: number) => string | number,
    opts?: Pick<FluidOpts, 'container' | 'unit' | 'domain'>,
): ResponsiveValue {
    return makeValue({
        kind: 'custom',
        container: opts?.container,
        source: opts?.domain,
        unit: opts?.unit,
        meta: { value: 'custom' },
        resolve: (width) => fn(width),
        toStatic: () => null,
    });
}

/** Space-join multiple responsive values (e.g. transform parts). */
export function combine(parts: (ResponsiveValue | string | number)[]): ResponsiveValue {
    // One driving width per value: parts bound to DIFFERENT elements cannot be
    // resolved together, so say so instead of silently honouring one of them.
    const sourced = parts.filter(isResponsiveValue).filter((p) => p.source);
    const targets = new Set(sourced.map((p) => p.source!.target));
    if (targets.size > 1) {
        throw new Error('r$: combine() parts follow different elements — a combined value has one driving width.');
    }
    const sources = sourced.map((p) => p.source!);
    return makeValue({
        kind: 'combined',
        container: parts.some((p) => isResponsiveValue(p) && p.container),
        source: sources[0],
        meta: { value: 'combined', parts: parts.map((p) => (isResponsiveValue(p) ? (p.meta ?? { value: p.kind }) : p)) },
        resolve(width, unit) {
            // Every part is formatted HERE: a joined list has no later chance to
            // add units, and `8 16` is not a padding. Same units as toStatic.
            const fallback = unit ?? configState.get().defaultUnit;
            return parts
                .map((p) => {
                    const resolved = resolvePart(p, width, fallback);
                    return typeof resolved === 'number' ? formatQuantity(resolved, fallback) : resolved;
                })
                .join(' ');
        },
        toStatic(ctx) {
            // A space-joined list is static when every part is: `transform:
            // translateX(clamp(…)) scale(clamp(…))` is ordinary CSS.
            const out: string[] = [];
            for (const p of parts) {
                if (!isResponsiveValue(p)) {
                    out.push(typeof p === 'number' ? `${p}${ctx.unit}` : String(p));
                    continue;
                }
                const emission = p.toStatic({ ...ctx, unit: p.unit ?? ctx.unit });
                if (!emission?.declaration || emission.mediaBlocks?.length) return null;
                out.push(emission.declaration);
            }
            return { declaration: out.join(' ') };
        },
    });
}
