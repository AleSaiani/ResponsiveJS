/** Containment: nothing leaves the viewport or its parent. */

import * as rectMath from '@responsivejs/core/rect';
import type { AssertContext } from './context.js';

export function noOverflow(ctx: AssertContext): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        // The page's own reach, first. An element whose BOX fits can still
        // push the document wider — a nowrap block, a fixed-width table, an
        // absolutely positioned decoration — and "the page scrolls sideways
        // on my phone" is the overflow users actually report. Checking rects
        // alone cannot see it.
        const reach = snapshot.pageScrollWidth;
        if (reach !== undefined) ctx.checks++;
        if (reach !== undefined && reach > snapshot.width + 1) {
            ctx.violations.push({
                rule: 'noOverflow',
                element: 'document',
                width: w,
                detail:
                    `the page scrolls horizontally: content reaches ${reach}px in a ${snapshot.width}px viewport ` +
                    `(+${reach - snapshot.width}px). Something wider than the viewport is not inside a scroll container.`,
                expected: snapshot.width,
                actual: reach,
                severity: 'error',
            });
        }

        for (const [selector, elements] of snapshot.elements) {
            for (const el of elements) {
                ctx.checks++;
                if (rectMath.inViewport(el.rect, snapshot.width)) continue;
                // Entirely off-screen and the page does not scroll to it:
                // an off-canvas drawer, parked on purpose. Without the
                // page's reach (synthetic stores) there is no telling.
                const parked =
                    reach !== undefined && reach <= snapshot.width + 1 && rectMath.outsideViewportX(el.rect, snapshot.width);
                if (parked) continue;
                const contained = el.computed.overflowContainment;
                const right = Math.round(el.rect.right);
                const left = Math.round(el.rect.x);
                const pastRight = el.rect.right > snapshot.width + 1;
                const edges = [
                    pastRight ? `right=${right} > viewport=${snapshot.width}` : null,
                    el.rect.x < -1 ? `left=${left} < 0` : null,
                ].filter(Boolean);
                ctx.violations.push({
                    rule: 'noOverflow',
                    element: `${selector}[${el.index}]`,
                    width: w,
                    detail:
                        edges.join(', ') +
                        (contained === 'scroll'
                            ? ' (inside a scrollable ancestor — scrolls, does not bleed the page)'
                            : contained === 'clip'
                              ? ' (clipped by an ancestor — content may be unreachable)'
                              : ''),
                    expected: pastRight ? snapshot.width : 0,
                    actual: pastRight ? right : left,
                    severity: contained ? 'warning' : 'error',
                });
            }
        }
    }
}

export function contains(ctx: AssertContext, parentSelector: string, childSelector: string): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const parents = snapshot.elements.get(parentSelector) || [];
        const children = snapshot.elements.get(childSelector) || [];

        for (const child of children) {
            ctx.checks++;
            // Find the parent that should contain this child
            const parent = parents.find(p => rectMath.contains(p.rect, child.rect, 5))
                || parents[0]; // fallback to first parent

            if (parent && !rectMath.contains(parent.rect, child.rect)) {
                ctx.violations.push({
                    rule: 'contains',
                    elements: [parentSelector, childSelector],
                    width: w,
                    detail: `child right=${Math.round(child.rect.right)} > parent right=${Math.round(parent.rect.right)}`,
                    severity: 'error',
                });
            }
        }
    }
}

export function childrenContained(ctx: AssertContext, containerSelector: string, tolerance: number): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const relations = snapshot.childRelations?.get(containerSelector);
        if (!relations) continue;

        for (const rel of relations) {
            for (let i = 0; i < rel.childRects.length; i++) {
                ctx.checks++;
                if (!rectMath.contains(rel.parentRect, rel.childRects[i], tolerance)) {
                    const child = rel.childRects[i];
                    const parent = rel.parentRect;
                    const overflowR = Math.max(0, Math.round(child.right - parent.right));
                    const overflowB = Math.max(0, Math.round(child.bottom - parent.bottom));
                    const overflowL = Math.max(0, Math.round(parent.x - child.x));
                    ctx.violations.push({
                        rule: 'childrenContained',
                        element: `${containerSelector} > child[${i}]`,
                        width: w,
                        detail: `child overflows parent: right+${overflowR}px bottom+${overflowB}px left+${overflowL}px`,
                        severity: 'error',
                    });
                }
            }
        }
    }
}

export function noHiddenOverflow(ctx: AssertContext, selector: string): void {
    for (const [w, snapshot] of ctx.store.snapshots) {
        const elements = snapshot.elements.get(selector) || [];
        for (const el of elements) {
            if (el.computed.overflow !== 'hidden') continue;

            const relations = snapshot.childRelations?.get(selector);
            if (!relations) continue;

            for (const rel of relations) {
                ctx.checks++;
                for (let i = 0; i < rel.childRects.length; i++) {
                    const child = rel.childRects[i];
                    if (child.right > el.rect.right + 1 || child.bottom > el.rect.bottom + 1
                        || child.x < el.rect.x - 1 || child.y < el.rect.y - 1) {
                        ctx.violations.push({
                            rule: 'noHiddenOverflow',
                            element: `${selector}[${el.index}]`,
                            width: w,
                            detail: `overflow:hidden clips child[${i}] — child extends beyond parent bounds`,
                            severity: 'warning',
                            suggestion: 'Content is clipped by overflow:hidden; consider overflow:auto or adjusting layout',
                            fix: { selector, property: 'overflow', value: 'auto', reason: 'Content is clipped by overflow:hidden', kind: 'exact' },
                        });
                    }
                }
            }
        }
    }
}
