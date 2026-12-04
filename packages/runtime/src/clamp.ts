/**
 * The CSS math r$ emits for a width-linear value: number formatting, the
 * Utopia clamp() formula, and the two preconditions it needs — a unit the
 * vw/cqi slope can be added to, and a real (non-empty, non-inverted) range.
 */

import type { Domain } from '@responsivejs/core/interpolate';
import { configState } from './config.js';

/** Four decimals, and never `-0` in emitted CSS. */
export function round4(n: number): number {
    const rounded = Math.round(n * 10000) / 10000;
    return Object.is(rounded, -0) ? 0 : rounded;
}

/** A number with its unit, as CSS text. */
export function formatQuantity(n: number, unit: string): string {
    return `${round4(n)}${unit}`;
}

/**
 * An empty or inverted width range has no slope: from === to divides by zero
 * (clamp(…-Infinitypx…)), from > to makes the clamp and the JS curve disagree.
 */
export function assertDomain(d: Domain): void {
    if (!(d.min < d.max)) {
        throw new Error(`r$: fluid() needs from < to, got from ${d.min}px and to ${d.max}px.`);
    }
}

/**
 * Units a clamp() can interpolate across widths: the vw/cqi slope is a
 * length, so the value must be one too. rem converts through rootFontSize;
 * em, %, ch depend on the element and stay JS-driven. A unit-less value
 * (opacity, line-height) cannot add a vw term at all — CSS would drop it.
 */
export function canClamp(unit: string): boolean {
    return unit === 'px' || unit === 'rem';
}

/**
 * The Utopia fluid formula: clamp(lo, calc(intercept + slope·100vw), hi).
 *
 * The slope is in `unit` per px of width, but 1vw is a px length: for rem the
 * vw coefficient is converted through the root font-size (rem bounds keep
 * honoring the user's font preference; the slope is pinned to `rootFontSize`).
 * Only units canClamp() accepts are valid here.
 */
export function fluidClamp(
    min: number,
    max: number,
    d: Domain,
    unit: string,
    container: boolean,
    rootFontSize: number = configState.get().rootFontSize,
): string {
    if (!canClamp(unit)) throw new Error(`r$: cannot compile a clamp() in '${unit}' — only px and rem are width-linear.`);
    assertDomain(d);
    const slope = (max - min) / (d.max - d.min);
    const intercept = min - slope * d.min;
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    const rel = container ? 'cqi' : 'vw';
    const pxPerUnit = unit === 'rem' ? rootFontSize : 1;
    return `clamp(${round4(lo)}${unit}, calc(${round4(intercept)}${unit} + ${round4(slope * 100 * pxPerUnit)}${rel}), ${round4(hi)}${unit})`;
}
