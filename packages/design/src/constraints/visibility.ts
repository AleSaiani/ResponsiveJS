/** Visibility: present and seen, or absent and unseen. */

import type { ElementSnapshot } from '@responsivejs/core/types';
import * as rectMath from '@responsivejs/core/rect';
import type { AssertContext } from './context.js';

/** Why a measured element is not seen at this width, or null when it is. */
export function unseenBecause(el: ElementSnapshot, viewportWidth: number): string | null {
    if (el.computed.display === 'none') return 'display=none';
    if (el.computed.visibility === 'hidden') return 'visibility=hidden';
    if (el.rect.area <= 0) return `zero area (${Math.round(el.rect.width)}×${Math.round(el.rect.height)})`;
    if (el.computed.visuallyHidden) return 'visually hidden (opacity 0, clipped, or a 1×1 box)';
    if (rectMath.outsideViewportX(el.rect, viewportWidth)) {
        return `outside the viewport (x=${Math.round(el.rect.x)}, right=${Math.round(el.rect.right)}, viewport=${viewportWidth})`;
    }
    return null;
}

export function visible(ctx: AssertContext, selector: string): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        ctx.checks++;
        const elements = snapshot.elements.get(selector) || [];
        const rendered = elements.some((el) => unseenBecause(el, snapshot.width) === null);
        if (!rendered) {
            ctx.violations.push({
                rule: 'visible',
                element: selector,
                width: w,
                detail:
                    elements.length === 0
                        ? 'element not found'
                        : `present but not seen: ${unseenBecause(elements[0], snapshot.width)}`,
                severity: 'error',
            });
        }
    }
}

export function hidden(ctx: AssertContext, selector: string): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        ctx.checks++;
        const elements = snapshot.elements.get(selector) || [];
        const rendered = elements.filter((el) => unseenBecause(el, snapshot.width) === null);
        if (rendered.length > 0) {
            ctx.violations.push({
                rule: 'hidden',
                element: `${selector}[${rendered[0].index}]`,
                width: w,
                detail: `expected hidden but rendered (${Math.round(rendered[0].rect.width)}×${Math.round(rendered[0].rect.height)})`,
                severity: 'error',
                fix: { selector, property: 'display', value: 'none', reason: 'contract requires this element hidden at this width', kind: 'exact' },
            });
        }
    }
}
