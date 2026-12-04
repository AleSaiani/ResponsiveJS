/** Color contrast: WCAG ratios against the measured effective background. */

import * as colorMath from '@responsivejs/core/color';
import type { AssertContext } from './context.js';

export function contrastRatio(ctx: AssertContext, selector: string, level: 'AA' | 'AAA'): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        for (const el of elements) {
            // Nothing visible, nothing to contrast: a 0×0 element (a control
            // the theme hides at this width) or sr-only text is not a finding.
            if (el.rect.width === 0 && el.rect.height === 0) continue;
            if (el.computed.visuallyHidden) continue;
            // A wrapper whose text lives in its children: those children
            // are measured with their own color, the wrapper has none.
            if (el.computed.hasText === false) continue;
            ctx.checks++;
            if (el.computed.backgroundImage) {
                ctx.violations.push({
                    rule: 'contrastRatio',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `contrast not determinable: the text sits on a background image or gradient — check it by eye (${level})`,
                    severity: 'warning',
                });
                continue;
            }
            const ratio = colorMath.contrastRatio(el.computed.color, el.computed.backgroundColor);
            const fs = el.styles.fontSize;
            // WCAG large text: >= 24px, OR >= 18.66px AND bold (fontWeight >= 700).
            // The previous `fs >= 24 || fs >= 18.66` ignored the bold requirement, wrongly
            // relaxing the contrast threshold for any 18.66px+ text (even regular weight).
            const isBold = el.styles.fontWeight >= 700;
            const isLargeText = fs >= 24 || (fs >= 18.66 && isBold);
            const passes = level === 'AAA'
                ? colorMath.meetsAAA(ratio, isLargeText)
                : colorMath.meetsAA(ratio, isLargeText);

            if (!passes) {
                const required = level === 'AAA'
                    ? (isLargeText ? 4.5 : 7)
                    : (isLargeText ? 3 : 4.5);
                ctx.violations.push({
                    rule: 'contrastRatio',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `contrast=${ratio.toFixed(2)}:1 < ${required}:1 (${level}${isLargeText ? ' large' : ''})`,
                    expected: required,
                    actual: ratio,
                    severity: 'error',
                    suggestion: `Increase contrast ratio to at least ${required}:1 for WCAG ${level} compliance`,
                    fix: { selector, property: 'color', value: '(increase contrast)', reason: `WCAG ${level} minimum ratio`, kind: 'heuristic' },
                });
            }
        }
    }
}
