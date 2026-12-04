/**
 * Core types for r$ — ResponsiveJS
 */

import type { Rect } from './rect.js';

/** Measured state of one element at one viewport width */
export interface ElementSnapshot {
    selector: string;
    index: number;
    rect: Rect;
    styles: {
        fontSize: number;
        lineHeight: number;
        /** Numeric font-weight (normal=400, bold=700). Used for WCAG large-text bold rule. */
        fontWeight: number;
        gap: number;
        paddingTop: number;
        paddingRight: number;
        paddingBottom: number;
        paddingLeft: number;
        marginTop: number;
        marginRight: number;
        marginBottom: number;
        marginLeft: number;
        borderRadiusTL: number;
        borderRadiusTR: number;
        borderRadiusBR: number;
        borderRadiusBL: number;
        minWidth: number;
        maxWidth: number;
        minHeight: number;
        maxHeight: number;
        zIndex: number;
        opacity: number;
        outlineWidth: number;
        outlineOffset: number;
    };
    computed: {
        display: string;
        overflow: string;
        position: string;
        visibility: string;
        pointerEvents: string;
        backgroundColor: string;
        color: string;
        boxSizing: string;
        textAlign: string;
        whiteSpace: string;
        cursor: string;
        /** Lowercase tag name (collector-provided; absent in synthetic stores). */
        tagName?: string;
        /** DOM-semantic interactivity: native controls (button/a[href]/input/…),
         *  interactive roles, or tabindex >= 0 — and not disabled. */
        interactive?: boolean;
        /** Present but invisible in the resting state (sr-only clip, opacity 0,
         *  1×1 absolute): not a touch target, not a contrast finding. */
        visuallyHidden?: boolean;
        /** Nearest ancestor (html/body excluded) that contains horizontal
         *  overflow: 'scroll' (overflow-x auto/scroll — a scroll region by
         *  design) or 'clip' (hidden/clip). Absent = overflow would bleed
         *  the page (naked). Collector-provided. */
        overflowContainment?: 'scroll' | 'clip';
        /** The element has a non-blank text node of its own (not only in
         *  its children): a container without one is not a contrast finding.
         *  Collector-provided; absent in synthetic stores = assume text. */
        hasText?: boolean;
        /** A background image or gradient paints behind the text (on the
         *  element, or on an ancestor before the first opaque color): the
         *  contrast ratio cannot be computed from colors alone. */
        backgroundImage?: boolean;
    };
}

/**
 * Provenance — the bridge between the authoring and verification planes.
 * A runtime construct registers what it controls; the collector ships the
 * manifest with the measurements; the oracle traces violations back to the
 * construct that owns the element.
 */
export interface ProvenanceEntry {
    id: number;
    /** Which construct: 'style' (r$ apply), 'geometry', 'tokens', 'sync', 'ratio', 'breakpoints'. */
    construct: string;
    /** The selector (or element description) the construct controls. */
    target: string;
    /** What it does there — property/state names with their value kinds. */
    behavior: string[];
    /** Best-effort call site (file:line from the creation stack). */
    source?: string;
    /** Serializable declaration, keyed by what the construct controls
     *  (property, token, attribute): enough to regenerate the construct call.
     *  Shapes per construct — style/tokens: {prop: {value:'fluid', min, max, …}
     *  | {value:'literal', literal} | {value:'custom'}}; geometry:
     *  {attr: predicateName}; sync: {property}; ratio: {of, min, max};
     *  breakpoints: {name: px}. */
    config?: Record<string, unknown>;
}

/** Parent with its direct children rects */
export interface ChildRelation {
    parentSelector: string;
    parentRect: Rect;
    childRects: Rect[];
}

/** All measurements at one viewport width */
export interface ViewportSnapshot {
    width: number;
    height: number;
    elements: Map<string, ElementSnapshot[]>;
    childRelations: Map<string, ChildRelation[]>;
    timestamp: number;
    scrollY?: number;
    /** documentElement.scrollWidth — the page's horizontal reach, which an
     *  element-rect check cannot see (content can overflow inside a box). */
    pageScrollWidth?: number;
    /** Runtime provenance manifest, when the page runs @responsivejs/runtime. */
    manifest?: ProvenanceEntry[];
}

/**
 * Which width a sweep varies: the browser viewport, or a container (a component
 * harness resized inside the page). Future axes arrive as new values, never by
 * changing the meaning of these.
 */
export type SweepAxis = 'viewport' | 'container';

/** All measurements across all swept widths */
export interface SnapshotStore {
    snapshots: Map<number, ViewportSnapshot>;
    widths: number[];
    /** The axis `widths` lie on. Absent: 'viewport'. */
    axis?: SweepAxis;
    selectors: string[];
    /** Runtime provenance manifest, lifted from the measured page. */
    manifest?: ProvenanceEntry[];
    /** Per-width viewport screenshots (PNG bytes), when the sweep captured them. */
    screenshots?: Map<number, Uint8Array>;
}

/** Machine-readable fix suggestion for agentic consumers.
 *  kind is the apply-contract: 'exact' fixes are safe to apply verbatim as
 *  `selector { property: value }`; 'heuristic' fixes point in a direction
 *  (value may be a placeholder) and need judgment before applying;
 *  'runtime-patch' fixes say the property is CONTROLLED BY A RUNTIME
 *  CONSTRUCT — patch the construct declaration at `source`, not the CSS
 *  (a CSS patch would be overwritten). */
export interface FixSuggestion {
    selector: string;
    property: string;
    value: string;
    reason: string;
    kind: 'exact' | 'heuristic' | 'runtime-patch';
    /** runtime-patch only: the owning construct ('style', 'tokens', …). */
    construct?: string;
    /** runtime-patch only: best-effort call site of the construct. */
    source?: string;
    /** runtime-patch only: { property, current, suggested? } — the current
     *  serialized declaration plus the CSS-level value that would satisfy
     *  the constraint, for recomputing the construct's parameters. */
    change?: { property: string; current: unknown; suggested?: string };
}

/** A constraint violation */
export interface Violation {
    rule: string;
    element?: string;
    elements?: string[];
    /** The width (px, on the report's `axis`) where it was measured. Absent when the
     *  violation belongs to no single width — e.g. a rule that matched nothing at any. */
    width?: number;
    detail: string;
    expected?: number;
    actual?: number;
    severity?: 'error' | 'warning' | 'info';
    suggestion?: string;
    fix?: FixSuggestion;
    /** The runtime construct that owns this element (from the provenance manifest). */
    owner?: {
        construct: string;
        behavior: string[];
        source?: string;
        /** The manifest target that matched, when it differs from the element's
         *  own selector (e.g. the construct owns an ancestor: '.site-nav' for a
         *  violation on '.site-nav a'). */
        via?: string;
    };
    /** All matching constructs when more than one owns the element (owner = the most specific). */
    owners?: NonNullable<Violation['owner']>[];
}

/** Report from constraint validation */
export interface Report {
    pass: boolean;
    /** Number of checks performed. */
    total: number;
    /** Checks with no violation: total − failed. Never negative. */
    passed: number;
    /** Number of FAILED CHECKS (one check can carry several violations —
     *  e.g. minSize failing width AND height — so this can be < violations.length). */
    failed: number;
    violations: Violation[];
}

/** Sweep configuration */
export interface SweepOptions {
    url: string;
    widths?: number[];
    from?: number;
    to?: number;
    step?: number;
    selectors: string[];
    height?: number;
    scroll?: boolean;
    scrollSteps?: number;
    /** Capture a viewport screenshot per width (needs a source with the seam). */
    screenshots?: boolean;
}

/** Measured element in normal, hover, and focus states */
export interface InteractionSnapshot {
    selector: string;
    normal: ElementSnapshot;
    hover?: ElementSnapshot;
    focus?: ElementSnapshot;
}

/** Default viewport widths for sweeping */
export const DEFAULT_WIDTHS = [
    320,   // iPhone SE
    375,   // iPhone 12/13
    390,   // iPhone 14/15
    768,   // iPad portrait
    1024,  // iPad landscape
    1280,  // laptop
    1440,  // desktop
    1920,  // full HD
    2560,  // QHD
];
