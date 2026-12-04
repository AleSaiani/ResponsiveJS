/** Interaction accessibility: target size, focus affordance, spacing between targets. */

import type { AssertContext } from './context.js';

export function touchTarget(ctx: AssertContext, selector: string, min: number): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        if (w > 768) continue;
        const elements = snapshot.elements.get(selector) || [];
        for (const el of elements) {
            // Interactive = DOM semantics when the collector provided them
            // (native controls, roles, tabindex) OR cursor:pointer as the
            // behavioral signal / fallback for synthetic stores.
            const interactive = el.computed.interactive === true || el.computed.cursor === 'pointer';
            if (!interactive) continue;
            if (el.rect.width === 0 && el.rect.height === 0) continue; // not rendered
            // Invisible in the resting state (skip links, hover-only anchors):
            // it becomes a target when it appears, not before.
            if (el.computed.visuallyHidden) continue;
            // WCAG 2.5.8 inline exception: targets that flow inside a line
            // of text (links in prose) are exempt from the size minimum.
            if (el.computed.display === 'inline') continue;
            ctx.checks++;
            if (el.rect.width < min || el.rect.height < min) {
                // the side that fails: a min-height fix for a too-narrow
                // target would be applied, re-checked and re-suggested forever
                const short = el.rect.height < min ? 'min-height' : 'min-width';
                ctx.violations.push({
                    rule: 'touchTarget',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `${Math.round(el.rect.width)}x${Math.round(el.rect.height)}px < ${min}x${min}px`,
                    expected: min,
                    actual: Math.min(Math.round(el.rect.width), Math.round(el.rect.height)),
                    severity: 'error',
                    suggestion: `Add min-height: ${min}px and min-width: ${min}px, or increase padding`,
                    fix: { selector, property: short, value: `${min}px`, reason: 'touch target minimum', kind: 'exact' },
                });
            }
        }
    }
}

export function focusVisible(ctx: AssertContext, selector: string): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        for (const el of elements) {
            ctx.checks++;
            // Skip elements that aren't interactive (no cursor:pointer)
            if (el.computed.cursor !== 'pointer' && el.computed.cursor !== 'text') continue;
            // Skip hidden/zero-size elements
            if (el.rect.width <= 0 || el.rect.height <= 0) continue;

            if (el.styles.outlineWidth <= 0) {
                ctx.violations.push({
                    rule: 'focusVisible',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail: `outlineWidth=${el.styles.outlineWidth}px at rest — verify :focus-visible state has visible indicator`,
                    severity: 'info',
                    suggestion: 'Verify focus ring via outline or box-shadow on :focus-visible (WCAG 2.4.7)',
                    // heuristic: the honest fix targets :focus-visible, a state
                    // this flat selector/property model cannot express.
                    fix: { selector, property: 'outline', value: '2px solid currentColor', reason: 'Focus must be visible for keyboard users (apply on :focus-visible)', kind: 'heuristic' },
                });
            }
        }
    }
}

export function interactiveSpacing(ctx: AssertContext, selector: string, minGap: number): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        const interactive = elements.filter(el => el.computed.cursor === 'pointer');
        if (interactive.length < 2) continue;

        for (let i = 0; i < interactive.length; i++) {
            for (let j = i + 1; j < interactive.length; j++) {
                ctx.checks++;
                const a = interactive[i].rect;
                const b = interactive[j].rect;

                // Minimum edge-to-edge gap: max of horizontal and vertical gaps,
                // treating overlapping axis as 0 gap
                const hGap = Math.max(0, Math.max(b.x - a.right, a.x - b.right));
                const vGap = Math.max(0, Math.max(b.y - a.bottom, a.y - b.bottom));
                // If rects overlap on one axis, gap is the other axis distance;
                // if they overlap on both, gap is 0
                const edgeGap = Math.max(hGap, vGap);

                if (edgeGap < minGap) {
                    ctx.violations.push({
                        rule: 'interactiveSpacing',
                        elements: [`${selector}[${interactive[i].index}]`, `${selector}[${interactive[j].index}]`],
                        width: w,
                        detail: `gap=${Math.round(edgeGap)}px < min=${minGap}px between interactive elements`,
                        expected: minGap,
                        actual: Math.round(edgeGap),
                        severity: 'warning',
                        suggestion: `Increase spacing between interactive elements to at least ${minGap}px to prevent mis-taps`,
                        // heuristic: margin on the shared selector separates the
                        // pair but touches every match — gap on the container is
                        // the real fix, and we cannot name the container.
                        fix: { selector, property: 'margin', value: `${minGap}px`, reason: 'Interactive elements need spacing for usability', kind: 'heuristic' },
                    });
                }
            }
        }
    }
}
