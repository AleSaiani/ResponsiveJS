/** Text: readable sizes and line heights, a consistent modular scale. */

import * as typoMath from '@responsivejs/core/typography';
import type { AssertContext } from './context.js';

export function textReadable(ctx: AssertContext, selector: string): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        for (const el of elements) {
            ctx.checks++;
            const fs = el.styles.fontSize;
            // The measurer stores line-height in PX (getComputedStyle resolves it), so a raw
            // `lh < 1.3` never fired. Normalize to a unitless ratio before comparing. A `normal`
            // line-height resolves to 0 px in the measurer → treat as acceptable (skip), since
            // the browser default (~1.2) is font-dependent and not a real violation.
            const lhPx = el.styles.lineHeight;
            const lh = lhPx > 0 && fs > 0 ? lhPx / fs : null;
            if (fs < 14) {
                ctx.violations.push({
                    rule: 'textReadable',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `fontSize=${fs}px < 14px`,
                    expected: 14,
                    actual: fs,
                    severity: 'warning',
                    suggestion: 'Increase font-size to at least 14px for readability',
                    fix: { selector, property: 'font-size', value: '14px', reason: 'Minimum readable font size', kind: 'exact' },
                });
            }
            if (lh !== null && lh < 1.3) {
                ctx.violations.push({
                    rule: 'textReadable',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `lineHeight=${lh.toFixed(2)} < 1.3`,
                    expected: 1.3,
                    actual: lh,
                    severity: 'warning',
                    suggestion: 'Increase line-height to at least 1.3 for readability',
                    fix: { selector, property: 'line-height', value: '1.4', reason: 'Minimum readable line height', kind: 'exact' },
                });
            }
        }
    }
}

export function typographyScale(ctx: AssertContext, selector: string): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        if (elements.length < 2) continue;

        ctx.checks++;
        const sizes = elements.map(el => el.styles.fontSize);
        const fit = typoMath.fitsScale(sizes);

        if (!fit.fits) {
            ctx.violations.push({
                rule: 'typographyScale',
                element: selector,
                width: w,
                detail: `closest scale=${fit.closest} (ratio=${fit.ratio.toFixed(3)}) deviation=${fit.deviation.toFixed(3)}`,
                severity: 'info',
                suggestion: `Font sizes deviate from ${fit.closest} scale; consider aligning to a modular type scale`,
                fix: { selector, property: 'font-size', value: '(align to modular scale)', reason: 'Typography should follow a consistent scale', kind: 'heuristic' },
            });
        }
    }
}
