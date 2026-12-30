/**
 * Asserter: validates mathematical constraints across all viewport widths.
 * Every assert method checks the constraint at ALL measured widths.
 *
 * The class is the public surface (one chainable method per constraint, the
 * names the contract registry dispatches to); each constraint lives in the
 * module of its responsibility as a function of the shared AssertContext.
 */

import type { SnapshotStore, Report } from '@responsivejs/core/types';
import { StoreQuery } from '@responsivejs/core/snapshot';
import type { AssertContext } from './context.js';
import { noOverflow, contains, childrenContained, noHiddenOverflow } from './containment.js';
import { sameHeight, sameLine, minSize, gapUniform, proportion, childrenEqualWidth, noZeroHeight, aspectRatio, zStackOrder, borderRadiusValid } from './layout.js';
import { monotonic, continuous, breakpointSafe } from './curves.js';
import { touchTarget, focusVisible, interactiveSpacing } from './a11y.js';
import { textReadable, typographyScale } from './typography.js';
import { contrastRatio } from './contrast.js';
import { spacingTokens, alignedToGrid } from './tokens.js';
import { visible, hidden } from './visibility.js';

export class Asserter {
    private readonly ctx: AssertContext;

    constructor(store: SnapshotStore) {
        this.ctx = { store, query: new StoreQuery(store), violations: [], checks: 0 };
    }

    /** No element exceeds viewport width at any measured width.
     *  Naked overflow (would bleed the page) = error. Overflow inside a
     *  scroll region (overflow-x auto/scroll ancestor — a carousel, a data
     *  table wrapper) or a clipping ancestor = warning: by design or at
     *  least not breaking the page, but worth a look. */
    noOverflow(): this {
        noOverflow(this.ctx);
        return this;
    }

    /** Child element is fully contained within parent at all widths */
    contains(parentSelector: string, childSelector: string): this {
        contains(this.ctx, parentSelector, childSelector);
        return this;
    }

    /** Two elements have the same height at all widths */
    sameHeight(selectorA: string, selectorB: string, tolerance = 2): this {
        sameHeight(this.ctx, selectorA, selectorB, tolerance);
        return this;
    }

    /** Two elements are on the same visual line at all widths */
    sameLine(selectorA: string, selectorB: string): this {
        sameLine(this.ctx, selectorA, selectorB);
        return this;
    }

    /** Element has minimum size at all widths */
    minSize(selector: string, min: { width?: number; height?: number }): this {
        minSize(this.ctx, selector, min);
        return this;
    }

    /** Gap between direct children of a container is uniform at each width.
     *  Detects the axis automatically: vertical if children are stacked, horizontal if in a row. */
    gapUniform(containerSelector: string, threshold = 0.15): this {
        gapUniform(this.ctx, containerSelector, threshold);
        return this;
    }

    /** A numeric property is monotonically non-decreasing across viewport widths */
    monotonic(selector: string, prop: 'fontSize' | 'width' | 'height', direction: 'up' | 'down' = 'up'): this {
        monotonic(this.ctx, selector, prop, direction);
        return this;
    }

    /** A property curve has no discontinuities (jumps) larger than maxJump */
    continuous(selector: string, prop: 'width' | 'height' | 'fontSize', maxAllowed: number): this {
        continuous(this.ctx, selector, prop, maxAllowed);
        return this;
    }

    /** Width ratio between two elements stays within bounds */
    proportion(selectorA: string, selectorB: string, bounds: { min: number; max: number }): this {
        proportion(this.ctx, selectorA, selectorB, bounds);
        return this;
    }

    /** All direct children of a container are fully contained within the parent at all widths */
    childrenContained(containerSelector: string, tolerance = 1): this {
        childrenContained(this.ctx, containerSelector, tolerance);
        return this;
    }

    /** Children of a container have similar widths (for grids) */
    childrenEqualWidth(containerSelector: string, tolerance = 0.2): this {
        childrenEqualWidth(this.ctx, containerSelector, tolerance);
        return this;
    }

    /** No element has zero height (detects display:inline bug on custom elements) */
    noZeroHeight(selector: string): this {
        noZeroHeight(this.ctx, selector);
        return this;
    }

    /** At mobile widths (<=768), interactive elements meet a minimum size.
     *  Default 24px — the WCAG 2.5.8 (AA) floor, low-false-positive by design.
     *  Raise to platform guidance via `min` (Apple/Fluent 44, Material 48). */
    touchTarget(selector: string, min = 24): this {
        touchTarget(this.ctx, selector, min);
        return this;
    }

    /** Text must be readable: fontSize >= 14 and lineHeight >= 1.3 at all widths */
    textReadable(selector: string): this {
        textReadable(this.ctx, selector);
        return this;
    }

    /** WCAG contrast ratio between text color and background color */
    contrastRatio(selector: string, level: 'AA' | 'AAA' = 'AA'): this {
        contrastRatio(this.ctx, selector, level);
        return this;
    }

    /** Border radius must not exceed element dimensions (avoids visual clipping) */
    borderRadiusValid(selector: string): this {
        borderRadiusValid(this.ctx, selector);
        return this;
    }

    /** Z-index order: selectors[i] must have z-index <= selectors[i+1] at every width */
    zStackOrder(selectors: string[]): this {
        zStackOrder(this.ctx, selectors);
        return this;
    }

    /** Font sizes for matching elements follow a known typographic scale */
    typographyScale(selector: string): this {
        typographyScale(this.ctx, selector);
        return this;
    }

    /** Spacing values (gap, padding) use only allowed design tokens */
    spacingTokens(selector: string, tokens: number[]): this {
        spacingTokens(this.ctx, selector, tokens);
        return this;
    }

    /** Element width/height ratio stays within expected bounds at all widths */
    aspectRatio(selector: string, ratio: number, tolerance = 0.1): this {
        aspectRatio(this.ctx, selector, ratio, tolerance);
        return this;
    }

    /** Focusable elements should have a visible focus indicator.
     *  Note: checks resting state only. Elements using box-shadow focus rings
     *  will show as 'info' not 'error' since we can't measure :focus-visible
     *  state without interaction. Use measureInteraction() for definitive
     *  focus ring validation. */
    focusVisible(selector: string): this {
        focusVisible(this.ctx, selector);
        return this;
    }

    /** Detect hidden overflow clipping children that extend beyond the parent rect */
    noHiddenOverflow(selector: string): this {
        noHiddenOverflow(this.ctx, selector);
        return this;
    }

    /** Element positions align to a grid (x and y are multiples of gridSize within 1px) */
    alignedToGrid(selector: string, gridSize: number): this {
        alignedToGrid(this.ctx, selector, gridSize);
        return this;
    }

    /**
     * At breakpoint boundaries, no element collapses or goes negative.
     * A collapse is an element that HAS height at another measured width and
     * loses it here with the same display — not something hidden on purpose
     * (display:none, a hidden input) or empty at every width.
     */
    breakpointSafe(breakpoints: number[]): this {
        breakpointSafe(this.ctx, breakpoints);
        return this;
    }

    /** Interactive elements (cursor:pointer) must be spaced at least minGap px apart */
    interactiveSpacing(selector: string, minGap = 8): this {
        interactiveSpacing(this.ctx, selector, minGap);
        return this;
    }

    /** The element is present AND seen at every width: rendered (display,
     *  visibility, area), not visually hidden, and on screen horizontally. */
    visible(selector: string): this {
        visible(this.ctx, selector);
        return this;
    }

    /** The element is absent OR not seen at every width (the exact inverse of visible). */
    hidden(selector: string): this {
        hidden(this.ctx, selector);
        return this;
    }

    /** Generate the validation report */
    report(): Report {
        // Pair constraints name two elements; `element` is what every consumer
        // (and the check count below) keys on, so it is always filled.
        const violations = this.ctx.violations.map((v) =>
            v.element === undefined && v.elements ? { ...v, element: v.elements.join(' + ') } : v,
        );
        // One check can emit several violations (minSize can fail width AND
        // height): failed counts CHECKS, so passed can never go negative.
        const distinct = new Set(violations.map((v) => `${v.rule}|${v.element ?? ''}|${v.width}`));
        const failedChecks = Math.min(this.ctx.checks, distinct.size);
        return {
            pass: violations.length === 0,
            total: this.ctx.checks,
            passed: Math.max(0, this.ctx.checks - failedChecks),
            failed: failedChecks,
            violations,
        };
    }

    /** Reset violations for a new run */
    reset(): this {
        this.ctx.violations = [];
        this.ctx.checks = 0;
        return this;
    }
}
