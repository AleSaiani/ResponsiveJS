/** Layout geometry: sizes, rows, gaps, ratios and stacking between elements. */

import * as rectMath from '@responsivejs/core/rect';
import * as statsMath from '@responsivejs/core/stats';
import type { AssertContext } from './context.js';

export function sameHeight(ctx: AssertContext, selectorA: string, selectorB: string, tolerance: number): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const a = snapshot.elements.get(selectorA)?.[0];
        const b = snapshot.elements.get(selectorB)?.[0];
        if (!a || !b) continue;

        ctx.checks++;
        if (!rectMath.sameHeight(a.rect, b.rect, tolerance)) {
            ctx.violations.push({
                rule: 'sameHeight',
                elements: [selectorA, selectorB],
                width: w,
                detail: `${selectorA}=${Math.round(a.rect.height)}px ${selectorB}=${Math.round(b.rect.height)}px`,
                expected: Math.round(a.rect.height),
                actual: Math.round(b.rect.height),
                severity: 'warning',
            });
        }
    }
}

export function sameLine(ctx: AssertContext, selectorA: string, selectorB: string): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const a = snapshot.elements.get(selectorA)?.[0];
        const b = snapshot.elements.get(selectorB)?.[0];
        if (!a || !b) continue;

        ctx.checks++;
        if (!rectMath.overlapsVertically(a.rect, b.rect)) {
            ctx.violations.push({
                rule: 'sameLine',
                elements: [selectorA, selectorB],
                width: w,
                detail: `${selectorA} y=${Math.round(a.rect.y)}-${Math.round(a.rect.bottom)} ${selectorB} y=${Math.round(b.rect.y)}-${Math.round(b.rect.bottom)}`,
                severity: 'warning',
            });
        }
    }
}

/** Replaced elements: min-width/min-height apply to them even when inline. */
const REPLACED = new Set(['img', 'video', 'canvas', 'iframe', 'embed', 'object', 'input', 'select', 'textarea', 'button']);

export function minSize(ctx: AssertContext, selector: string, min: { width?: number; height?: number }): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        for (const el of elements) {
            // min-width/min-height do not apply to inline non-replaced boxes (a
            // link in prose): a violation there could never be fixed by its fix
            if (el.computed.display === 'inline' && !REPLACED.has(el.computed.tagName ?? '')) continue;
            ctx.checks++;
            if (min.height && el.rect.height < min.height - 1) {
                ctx.violations.push({
                    rule: 'minSize',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `height=${Math.round(el.rect.height)}px < min=${min.height}px`,
                    expected: min.height,
                    actual: Math.round(el.rect.height),
                    severity: 'error',
                });
            }
            if (min.width && el.rect.width < min.width - 1) {
                ctx.violations.push({
                    rule: 'minSize',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `width=${Math.round(el.rect.width)}px < min=${min.width}px`,
                    expected: min.width,
                    actual: Math.round(el.rect.width),
                    severity: 'error',
                });
            }
        }
    }
}

export function gapUniform(ctx: AssertContext, containerSelector: string, threshold: number): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const relations = snapshot.childRelations?.get(containerSelector);
        if (!relations) continue;

        for (const rel of relations) {
            if (rel.childRects.length < 2) continue;
            ctx.checks++;

            // Detect axis: if children share similar Y -> horizontal row, else vertical stack
            const yVariance = statsMath.cv(rel.childRects.map(r => r.y));
            const isHorizontal = yVariance < 0.1;

            let gapValues: number[];
            if (isHorizontal) {
                // Horizontal: gaps between right edge of one and left edge of next
                const sorted = [...rel.childRects].sort((a, b) => a.x - b.x);
                gapValues = [];
                for (let i = 1; i < sorted.length; i++) {
                    gapValues.push(sorted[i].x - sorted[i - 1].right);
                }
            } else {
                // Vertical: gaps between bottom of one and top of next
                const sorted = [...rel.childRects].sort((a, b) => a.y - b.y);
                gapValues = [];
                for (let i = 1; i < sorted.length; i++) {
                    gapValues.push(sorted[i].y - sorted[i - 1].bottom);
                }
            }

            // Filter out negative gaps (overlapping elements)
            const positiveGaps = gapValues.filter(g => g > 0);
            if (positiveGaps.length < 2) continue;

            if (!statsMath.isUniform(positiveGaps, threshold)) {
                ctx.violations.push({
                    rule: 'gapUniform',
                    element: containerSelector,
                    width: w,
                    detail: `cv=${statsMath.cv(positiveGaps).toFixed(3)} > ${threshold} gaps=[${positiveGaps.map(g => Math.round(g)).join(',')}]`,
                    severity: 'warning',
                });
            }
        }
    }
}

export function proportion(ctx: AssertContext, selectorA: string, selectorB: string, bounds: { min: number; max: number }): void {
    const curveA = ctx.query.rectCurve(selectorA, 'width');
    const curveB = ctx.query.rectCurve(selectorB, 'width');

    for (const [w, va] of curveA) {
        const vb = curveB.get(w);
        if (!vb || vb === 0) continue;

        ctx.checks++;
        const ratio = va / vb;
        if (ratio < bounds.min || ratio > bounds.max) {
            ctx.violations.push({
                rule: 'proportion',
                elements: [selectorA, selectorB],
                width: w,
                detail: `ratio=${ratio.toFixed(3)} outside [${bounds.min}, ${bounds.max}]`,
                expected: (bounds.min + bounds.max) / 2,
                actual: ratio,
                severity: 'warning',
            });
        }
    }
}

export function childrenEqualWidth(ctx: AssertContext, containerSelector: string, tolerance: number): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const relations = snapshot.childRelations?.get(containerSelector);
        if (!relations) continue;

        for (const rel of relations) {
            if (rel.childRects.length < 2) continue;
            ctx.checks++;

            const widths = rel.childRects.map(r => r.width);
            if (!statsMath.isUniform(widths, tolerance)) {
                ctx.violations.push({
                    rule: 'childrenEqualWidth',
                    element: containerSelector,
                    width: w,
                    detail: `cv=${statsMath.cv(widths).toFixed(3)} > ${tolerance} widths=[${widths.map(w => Math.round(w)).join(',')}]`,
                    severity: 'warning',
                });
            }
        }
    }
}

export function noZeroHeight(ctx: AssertContext, selector: string): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        for (const el of elements) {
            ctx.checks++;
            if (el.rect.height === 0 && el.rect.width > 0) {
                ctx.violations.push({
                    rule: 'noZeroHeight',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `height=0 width=${Math.round(el.rect.width)} display=${el.computed.display}`,
                    severity: 'warning',
                });
            }
        }
    }
}

export function aspectRatio(ctx: AssertContext, selector: string, ratio: number, tolerance: number): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        for (const el of elements) {
            if (el.rect.height === 0) continue;
            ctx.checks++;
            const actual = el.rect.width / el.rect.height;

            if (Math.abs(actual - ratio) > tolerance) {
                ctx.violations.push({
                    rule: 'aspectRatio',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `aspect=${actual.toFixed(3)} expected=${ratio.toFixed(3)} (tolerance=${tolerance})`,
                    expected: ratio,
                    actual,
                    severity: 'warning',
                    suggestion: `Adjust dimensions to maintain ${ratio.toFixed(2)}:1 aspect ratio`,
                    fix: { selector, property: 'aspect-ratio', value: String(ratio), reason: 'Maintain target aspect ratio', kind: 'exact' },
                });
            }
        }
    }
}

export function zStackOrder(ctx: AssertContext, selectors: string[]): void {
    if (selectors.length < 2) return;

    for (const [w, snapshot] of ctx.store.snapshots) {
        for (let i = 0; i < selectors.length - 1; i++) {
            const elA = snapshot.elements.get(selectors[i])?.[0];
            const elB = snapshot.elements.get(selectors[i + 1])?.[0];
            if (!elA || !elB) continue;

            ctx.checks++;
            if (elA.styles.zIndex > elB.styles.zIndex) {
                const expected = elA.styles.zIndex + 1;
                ctx.violations.push({
                    rule: 'zStackOrder',
                    elements: [selectors[i], selectors[i + 1]],
                    width: w,
                    detail: `${selectors[i]} z-index=${elA.styles.zIndex} > ${selectors[i + 1]} z-index=${elB.styles.zIndex}`,
                    expected: elB.styles.zIndex,
                    actual: elA.styles.zIndex,
                    severity: 'warning',
                    suggestion: 'Adjust z-index values so stacking order matches visual intent',
                    fix: { selector: selectors[i + 1], property: 'z-index', value: String(expected), reason: 'Must be above previous in stack', kind: 'exact' },
                });
            }
        }
    }
}

export function borderRadiusValid(ctx: AssertContext, selector: string): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        for (const el of elements) {
            ctx.checks++;
            const { borderRadiusTL, borderRadiusTR, borderRadiusBR, borderRadiusBL } = el.styles;
            // Skip pill shapes (9999px = border-radius: full) — intentional design pattern
            if (borderRadiusTL >= 9999 || borderRadiusTR >= 9999 || borderRadiusBR >= 9999 || borderRadiusBL >= 9999) continue;
            // Skip zero-size elements (hidden/collapsed)
            if (el.rect.width <= 0 || el.rect.height <= 0) continue;
            const topSum = borderRadiusTL + borderRadiusTR;
            const leftSum = borderRadiusTL + borderRadiusBL;
            const elW = el.rect.width;
            const elH = el.rect.height;

            if (topSum > elW) {
                ctx.violations.push({
                    rule: 'borderRadiusValid',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `top radii sum=${topSum}px > width=${Math.round(elW)}px`,
                    expected: Math.round(elW),
                    actual: topSum,
                    severity: 'warning',
                    suggestion: 'Reduce border-radius so top-left + top-right does not exceed element width',
                    fix: { selector, property: 'border-radius', value: '(reduce to fit element)', reason: 'Sum of radii exceeds element dimension', kind: 'heuristic' },
                });
            }
            if (leftSum > elH) {
                ctx.violations.push({
                    rule: 'borderRadiusValid',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `left radii sum=${leftSum}px > height=${Math.round(elH)}px`,
                    expected: Math.round(elH),
                    actual: leftSum,
                    severity: 'warning',
                    suggestion: 'Reduce border-radius so top-left + bottom-left does not exceed element height',
                    fix: { selector, property: 'border-radius', value: '(reduce to fit element)', reason: 'Sum of radii exceeds element dimension', kind: 'heuristic' },
                });
            }
        }
    }
}
