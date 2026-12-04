/**
 * The centralized width hub: one resize listener, one shared ResizeObserver,
 * refcounted matchMedia registry. Every refcounted acquisition (mediaQuery,
 * containerWidth, elementSize) has a matching dispose that removes the native
 * listener at zero consumers; the viewport-width and scroll singletons keep
 * theirs until releaseViewportHub(). SSR-safe: no window access at module
 * level; deterministic fallbacks from config.ssrWidth.
 */

import { state, computed, type State, type Computed, type Disposer } from './signals.js';
import { configState, bpWidth } from './config.js';

const hasWindow = () => typeof window !== 'undefined';

// ─── viewport width (singleton) ─────────────────────────────────────────

let vwState: State<number> | null = null;
/** Non-null while the resize listener is attached (the hub is "armed"). */
let vwCleanup: Disposer | null = null;

let vwReadonly: Computed<number> | null = null;

/** Reactive viewport width. Lazy singleton; ONE passive resize listener.
 *  Read-only: the hub owns the value, so a consumer cannot desynchronize it.
 *  After releaseViewportHub() the next call re-arms the SAME signal, so
 *  consumers that outlived the release resume instead of freezing. */
export function viewportWidth(): Computed<number> {
    if (!vwState) vwState = state(hasWindow() ? window.innerWidth : configState.get().ssrWidth);
    if (!vwCleanup && hasWindow()) {
        const signal = vwState;
        signal.set(window.innerWidth); // resizes missed while released
        const onResize = () => signal.set(window.innerWidth);
        window.addEventListener('resize', onResize, { passive: true });
        vwCleanup = () => window.removeEventListener('resize', onResize);
    }
    vwReadonly ??= computed(() => vwState!.get());
    return vwReadonly;
}

// ─── matchMedia registry (refcounted) ───────────────────────────────────

interface MqEntry {
    signal: State<boolean>;
    refs: number;
    /** Non-null while the native listener is attached. */
    cleanup: Disposer | null;
}

const mqRegistry = new Map<string, MqEntry>();

/** Attach the native listener (again, after a release). SSR: never matches. */
function armMediaQuery(query: string, entry: MqEntry): void {
    if (entry.cleanup || !hasWindow() || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(query);
    const signal = entry.signal;
    signal.set(mql.matches);
    const onChange = (e: MediaQueryListEvent) => signal.set(e.matches);
    mql.addEventListener('change', onChange);
    entry.cleanup = () => mql.removeEventListener('change', onChange);
}

/** Reactive media-query match. Refcounted: dispose removes the native listener at zero. */
export function mediaQuery(query: string): { signal: Computed<boolean>; dispose: Disposer } {
    let entry = mqRegistry.get(query);
    if (!entry) {
        entry = { signal: state(false), refs: 0, cleanup: null };
        mqRegistry.set(query, entry);
    }
    armMediaQuery(query, entry);
    entry.refs++;

    const own = entry;
    let disposed = false;
    const dispose = () => {
        if (disposed) return;
        disposed = true;
        own.refs--;
        if (own.refs <= 0) {
            own.cleanup?.();
            own.cleanup = null;
            // only OUR entry: after a reset the key may belong to a newer one
            if (mqRegistry.get(query) === own) mqRegistry.delete(query);
        }
    };
    const readonly = computed(() => own.signal.get());
    return { signal: readonly, dispose };
}

/** Reactive min-width match for a named or numeric breakpoint. */
export function breakpointSignal(ref: string | number): { signal: Computed<boolean>; dispose: Disposer } {
    return mediaQuery(`(min-width: ${bpWidth(ref)}px)`);
}

// ─── container width (shared ResizeObserver) ────────────────────────────

export interface ElementSize {
    width: number;
    height: number;
}

interface ContainerEntry {
    signal: State<number>;
    /** Created on demand by elementSize(); same observer, same refcount. */
    size: State<ElementSize> | null;
    refs: number;
}

let sharedObserver: ResizeObserver | null = null;
const observedElements = new Map<Element, ContainerEntry>();

function ensureObserver(): ResizeObserver | null {
    if (sharedObserver) return sharedObserver;
    if (!hasWindow() || typeof ResizeObserver === 'undefined') return null;
    sharedObserver = new ResizeObserver((entries) => {
        for (const e of entries) {
            const tracked = observedElements.get(e.target);
            if (!tracked) continue;
            const width = e.contentBoxSize?.[0]?.inlineSize ?? e.contentRect.width;
            // unrounded: @container measures the fractional width, and a
            // threshold at 400 must see 399.84 as below it, as CSS does
            tracked.signal.set(width);
            if (tracked.size) {
                const height = e.contentBoxSize?.[0]?.blockSize ?? e.contentRect.height ?? 0;
                tracked.size.set({ width: Math.round(width), height: Math.round(height) });
            }
        }
    });
    // Re-arming after a release: every element still consumed is observed again.
    for (const el of observedElements.keys()) sharedObserver.observe(el);
    return sharedObserver;
}

/**
 * The content box — what ResizeObserver's contentBoxSize reports on every
 * later update, so the first value and the updates share one box model.
 */
function contentBox(el: Element): ElementSize {
    if (!hasWindow()) return { width: 0, height: 0 };
    const rect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const px = (v: string) => parseFloat(v) || 0;
    return {
        width: Math.max(0, rect.width - px(cs.paddingLeft) - px(cs.paddingRight) - px(cs.borderLeftWidth) - px(cs.borderRightWidth)),
        height: Math.max(0, rect.height - px(cs.paddingTop) - px(cs.paddingBottom) - px(cs.borderTopWidth) - px(cs.borderBottomWidth)),
    };
}

function acquireEntry(el: Element): ContainerEntry {
    let entry = observedElements.get(el);
    if (!entry) {
        const initial = contentBox(el);
        entry = { signal: state(initial.width), size: null, refs: 0 };
        const armed = sharedObserver !== null;
        observedElements.set(el, entry);
        const observer = ensureObserver(); // a fresh observer observes every entry, this one included
        if (armed) observer?.observe(el);
    } else {
        ensureObserver();
    }
    entry.refs++;
    return entry;
}

function releaseEntry(el: Element, entry: ContainerEntry): Disposer {
    let disposed = false;
    return () => {
        if (disposed) return;
        disposed = true;
        entry.refs--;
        // only OUR entry: after a reset the element may have a newer consumer
        if (entry.refs <= 0 && observedElements.get(el) === entry) {
            sharedObserver?.unobserve(el);
            observedElements.delete(el);
        }
    };
}

/** Reactive width of an element (container queries in JS). Refcounted dispose.
 *  The signal is read-only: the entry is SHARED, and a consumer writing to it
 *  would corrupt every other consumer of the same element. */
export function containerWidth(el: Element): { signal: Computed<number>; dispose: Disposer } {
    const entry = acquireEntry(el);
    return { signal: computed(() => entry.signal.get()), dispose: releaseEntry(el, entry) };
}

/** Reactive {width, height} of an element — same shared observer and refcount. */
export function elementSize(el: Element): { signal: Computed<ElementSize>; dispose: Disposer } {
    const entry = acquireEntry(el);
    if (!entry.size) {
        const initial = contentBox(el);
        entry.size = state({ width: Math.round(initial.width), height: Math.round(initial.height) });
    }
    const size = entry.size;
    return { signal: computed(() => size.get()), dispose: releaseEntry(el, entry) };
}

// ─── scroll tick (singleton) ────────────────────────────────────────────

let scrollState: State<number> | null = null;
let scrollCleanup: Disposer | null = null;

let scrollReadonly: Computed<number> | null = null;

/** Monotonic counter bumped on every scroll (capture: nested containers too).
 *  Scroll-sensitive geometry (sticky, collisions) re-measures off this. */
export function scrollTick(): Computed<number> {
    if (!scrollState) scrollState = state(0);
    if (!scrollCleanup && hasWindow()) {
        const signal = scrollState;
        const onScroll = () => signal.set(signal.get() + 1);
        document.addEventListener('scroll', onScroll, { capture: true, passive: true });
        scrollCleanup = () => document.removeEventListener('scroll', onScroll, { capture: true });
    }
    scrollReadonly ??= computed(() => scrollState!.get());
    return scrollReadonly;
}

// ─── teardown ───────────────────────────────────────────────────────────

/**
 * Release the whole hub: every native listener and the shared ResizeObserver.
 * For hosts that tear r$ down without tearing the page down (embedded apps,
 * SPA route teardown). Signals re-arm lazily: the next acquisition of a part
 * of the hub reattaches its listener to the SAME signal, so consumers that
 * outlived the release resume then. Until then they hold their last value.
 * A disposer from before the release only drops its own reference.
 */
export function releaseViewportHub(): void {
    vwCleanup?.();
    vwCleanup = null;
    for (const entry of mqRegistry.values()) {
        entry.cleanup?.();
        entry.cleanup = null;
    }
    sharedObserver?.disconnect();
    sharedObserver = null;
    scrollCleanup?.();
    scrollCleanup = null;
}

/** Test-only: release AND forget every signal and registry entry. */
export function __resetViewportHub(): void {
    releaseViewportHub();
    vwState = null;
    vwReadonly = null;
    mqRegistry.clear();
    observedElements.clear();
    scrollState = null;
    scrollReadonly = null;
}
