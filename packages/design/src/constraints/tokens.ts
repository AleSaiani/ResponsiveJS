/** Design-system tokens: spacing values and grid alignment. */

import * as typoMath from '@responsivejs/core/typography';
import type { AssertContext } from './context.js';

export function spacingTokens(ctx: AssertContext, selector: string, tokens: number[]): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        for (const el of elements) {
            ctx.checks++;
            const spacingValues = [
                el.styles.gap,
                el.styles.paddingTop,
                el.styles.paddingRight,
                el.styles.paddingBottom,
                el.styles.paddingLeft,
            ];
            const result = typoMath.usesTokens(spacingValues, tokens);

            if (!result.valid) {
                ctx.violations.push({
                    rule: 'spacingTokens',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `off-token values=[${result.outliers.map(v => Math.round(v)).join(',')}] tokens=[${tokens.join(',')}]`,
                    severity: 'info',
                    suggestion: 'Align spacing values to your design tokens for visual consistency',
                    fix: { selector, property: '(gap or padding)', value: '(nearest token)', reason: 'Use design system spacing tokens', kind: 'heuristic' },
                });
            }
        }
    }
}

export function alignedToGrid(ctx: AssertContext, selector: string, gridSize: number): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        for (const el of elements) {
            ctx.checks++;
            const xOff = Math.abs(el.rect.x % gridSize);
            const yOff = Math.abs(el.rect.y % gridSize);
            // Within 1px tolerance: offset is near 0 or near gridSize
            const xAligned = xOff <= 1 || xOff >= gridSize - 1;
            const yAligned = yOff <= 1 || yOff >= gridSize - 1;

            if (!xAligned || !yAligned) {
                ctx.violations.push({
                    rule: 'alignedToGrid',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `position (${Math.round(el.rect.x)},${Math.round(el.rect.y)}) not aligned to ${gridSize}px grid (offsets: x=${xOff.toFixed(1)} y=${yOff.toFixed(1)})`,
                    severity: 'info',
                    suggestion: `Snap element positions to the ${gridSize}px grid`,
                    fix: { selector, property: 'margin-left', value: '(align to grid)', reason: 'Position should align to grid', kind: 'heuristic' },
                });
            }
        }
    }
}
