/**
 * @responsivejs/react — the lifecycle, handled.
 *
 * r$ constructs bind to elements and return a handle you must dispose. In
 * React the element arrives after render and leaves on unmount, so these
 * hooks do exactly that: apply on mount, `update()` when your declaration
 * changes, dispose on unmount. Nothing else is wrapped — `r$.fluid(…)` and
 * friends are the same values you already know.
 */

import { useCallback, useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import {
    r$,
    geometry,
    tokens,
    scope,
    subscribe,
    viewportWidth,
    breakpointSignal,
    config,
    type StyleMap,
    type GeometryHandle,
    type TokensHandle,
    type PredicateInput,
    type Scope,
    type Target,
} from '@responsivejs/runtime';

type ElementRef = RefObject<Element | null>;

interface Bound<H> {
    el: Element | null;
    handle: H | null;
}

/**
 * Bind a construct to whatever element the ref points at, commit after
 * commit. A ref object never changes, so an effect keyed on it runs once:
 * an element that mounts later (conditional rendering) or is replaced (a new
 * `key`) would never be bound. Comparing one pointer per commit is the cost
 * of following it. The element must be rendered by THIS component — a child
 * that re-renders alone does not run these effects.
 */
function useFollowElement<H extends { dispose(): void }>(ref: ElementRef, create: (el: Element) => H): RefObject<Bound<H>> {
    const bound = useRef<Bound<H>>({ el: null, handle: null });
    useEffect(() => {
        const el = ref.current;
        if (el === bound.current.el) return;
        bound.current.handle?.dispose();
        bound.current = { el, handle: el ? create(el) : null };
    });
    // StrictMode's simulated unmount lands here too; the effect above then
    // finds nothing bound and creates again.
    useEffect(
        () => () => {
            bound.current.handle?.dispose();
            bound.current = { el: null, handle: null };
        },
        [],
    );
    return bound;
}

/**
 * Apply a style map to a ref'd element for the lifetime of the component —
 * and of the element: one that mounts later or is swapped is followed.
 *
 * `deps` decides when the map is re-read. The default `[]` reads it once, at
 * bind time: a map written inline is a new object every render, and updating
 * on every render would redo the static/dynamic split each time. Pass the
 * values the map is built from (`[size]`) and a change updates the live
 * handle in place (dropped properties are restored).
 */
export function useResponsive(ref: ElementRef, map: StyleMap, deps: unknown[] = []): void {
    const latest = useRef(map);
    latest.current = map;
    const applied = useRef<StyleMap | null>(null);
    const bound = useFollowElement(ref, (el) => {
        applied.current = latest.current;
        return r$(el as HTMLElement, latest.current);
    });

    useEffect(() => {
        const { handle } = bound.current;
        if (!handle || applied.current === latest.current) return;
        handle.update(latest.current);
        applied.current = latest.current;
        // deps are the caller's contract, deliberately not inferred
    }, deps);
}

/** Keep geometry data-attributes in sync on a ref'd element (followed like
 *  useResponsive's). A `deps` change re-creates the construct: geometry
 *  states have no in-place update. */
export function useGeometry(ref: ElementRef, states: Record<string, PredicateInput>, deps: unknown[] = []): void {
    const latest = useRef(states);
    latest.current = states;
    const applied = useRef<Record<string, PredicateInput> | null>(null);
    const create = (el: Element): GeometryHandle => {
        applied.current = latest.current;
        return geometry(el as HTMLElement, latest.current);
    };
    const bound = useFollowElement(ref, create);

    useEffect(() => {
        const { el, handle } = bound.current;
        if (!el || !handle || applied.current === latest.current) return;
        handle.dispose();
        bound.current = { el, handle: create(el) };
        // deps are the caller's contract, deliberately not inferred
    }, deps);
}

/** Install a token scale for the lifetime of the component. */
export function useTokens(map: Parameters<typeof tokens>[0], deps: unknown[] = []): void {
    const latest = useRef(map);
    latest.current = map;
    useEffect(() => {
        const handle: TokensHandle = tokens(latest.current);
        return () => handle.dispose();
        // deps are the caller's contract, deliberately not inferred
    }, deps);
}

/**
 * A scope tied to the component: add handles (in effects), they all dispose
 * on unmount. The returned object is stable; the scope behind it is not —
 * StrictMode's simulated unmount disposes one, and the remount gets a fresh
 * one instead of a disposed scope that throws on `add()`.
 */
export function useScope(): Scope {
    const live = useRef<Scope | null>(null);
    const facade = useRef<Scope | null>(null);
    facade.current ??= {
        add<T extends { dispose(): void }>(handle: T): T {
            // a child's effect runs before this component's: create on demand
            live.current ??= scope();
            return live.current.add(handle);
        },
        get size() {
            return live.current?.size ?? 0;
        },
        dispose() {
            live.current?.dispose();
        },
    };
    useEffect(() => {
        live.current ??= scope();
        const current = live.current;
        return () => {
            current.dispose();
            if (live.current === current) live.current = null;
        };
    }, []);
    return facade.current;
}

/** The reactive viewport width, SSR-safe (falls back to `config().ssrWidth`). */
export function useViewportWidth(): number {
    return useSyncExternalStore(
        (onChange) => subscribe(viewportWidth(), onChange),
        () => viewportWidth().get(),
        () => config().ssrWidth,
    );
}

/** The current match, read without holding a listener past the call. */
function readBreakpoint(ref: string | number): boolean {
    const bp = breakpointSignal(ref);
    try {
        return bp.signal.get();
    } finally {
        bp.dispose();
    }
}

/**
 * Reactive `min-width` match for a named or numeric breakpoint. The media
 * query listener is acquired and released inside the same subscription, so
 * StrictMode's subscribe → unsubscribe → subscribe leaves exactly one.
 */
export function useBreakpoint(ref: string | number): boolean {
    const subscribeTo = useCallback(
        (onChange: () => void) => {
            const bp = breakpointSignal(ref);
            const stop = subscribe(bp.signal, onChange);
            return () => {
                stop();
                bp.dispose();
            };
        },
        [ref],
    );
    return useSyncExternalStore(subscribeTo, () => readBreakpoint(ref), () => false);
}

export type { StyleMap, Target };
