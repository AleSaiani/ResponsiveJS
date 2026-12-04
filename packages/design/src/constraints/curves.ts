/** Behavior across widths: how a property moves as the width grows, and what happens at breakpoints. */

import * as curveMath from '@responsivejs/core/curve';
import type { AssertContext } from './context.js';

export function monotonic(ctx: AssertContext, selector: string, prop: 'fontSize' | 'width' | 'height', direction: 'up' | 'down'): void {
    const curve = prop === 'width' || prop === 'height'
        ? ctx.query.rectCurve(selector, prop)
        : ctx.query.curve(selector, prop);

    // An empty curve measured nothing: no check performed (counting one
    // would let a missing selector pass as "1 check, 0 failed").
    if (curve.size === 0) return;
    ctx.checks++;
    const check = direction === 'up'
        ? curveMath.isMonotonicUp(curve)
        : curveMath.isMonotonicDown(curve);

    if (!check) {
        const jump = curveMath.maxJump(curve);
        ctx.violations.push({
            rule: 'monotonic',
            element: selector,
            width: jump.toWidth,
            detail: `${prop} not monotonic ${direction}: jump=${Math.round(jump.jump)}px at ${jump.fromWidth}->${jump.toWidth}`,
            severity: 'warning',
        });
    }
}

export function continuous(ctx: AssertContext, selector: string, prop: 'width' | 'height' | 'fontSize', maxAllowed: number): void {
    const curve = prop === 'fontSize'
        ? ctx.query.curve(selector, prop)
        : ctx.query.rectCurve(selector, prop);

    if (curve.size === 0) return; // nothing measured, nothing checked
    ctx.checks++;
    if (!curveMath.isContinuous(curve, maxAllowed)) {
        const jump = curveMath.maxJump(curve);
        ctx.violations.push({
            rule: 'continuous',
            element: selector,
            width: jump.toWidth,
            detail: `${prop} jump=${Math.round(jump.jump)}px > max=${maxAllowed}px at ${jump.fromWidth}->${jump.toWidth}`,
            severity: 'warning',
        });
    }
}

export function breakpointSafe(ctx: AssertContext, breakpoints: number[]): void {
    const hadHeight = (selector: string, index: number, display: string): boolean => {
        for (const snapshot of ctx.store.snapshots.values()) {
            const same = snapshot.elements.get(selector)?.find((e) => e.index === index);
            if (same && same.rect.height > 0 && same.computed.display === display) return true;
        }
        return false;
    };
    for (const bp of breakpoints) {
        const checkWidths = [bp - 1, bp, bp + 1];
        for (const w of checkWidths) {
            const snapshot = ctx.store.snapshots.get(w);
            if (!snapshot) continue;

            for (const [selector, elements] of snapshot.elements) {
                for (const el of elements) {
                    ctx.checks++;
                    const collapsed =
                        el.rect.height === 0 &&
                        el.computed.display !== 'none' &&
                        hadHeight(selector, el.index, el.computed.display);
                    if (collapsed) {
                        ctx.violations.push({
                            rule: 'breakpointSafe',
                            element: `${selector}[${el.index}]`,
                            width: w,
                            detail: `zero height at breakpoint boundary ${bp}px (measured at ${w}px)`,
                            severity: 'error',
                            suggestion: `Element collapses near the ${bp}px breakpoint; check media query transitions`,
                            fix: { selector, property: 'min-height', value: '1px', reason: 'Element collapses at breakpoint — find the media query that zeroes it', kind: 'heuristic' },
                        });
                    }
                    if (el.rect.width < 0) {
                        ctx.violations.push({
                            rule: 'breakpointSafe',
                            element: `${selector}[${el.index}]`,
                            width: w,
                            detail: `negative width=${Math.round(el.rect.width)}px at breakpoint boundary ${bp}px (measured at ${w}px)`,
                            severity: 'error',
                            suggestion: `Element has negative width near the ${bp}px breakpoint; check sizing constraints`,
                            fix: { selector, property: 'min-width', value: '0', reason: 'Element collapses at breakpoint — find the sizing rule that goes negative', kind: 'heuristic' },
                        });
                    }
                }
            }
        }
    }
}
