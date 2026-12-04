/**
 * @responsivejs/vue — the lifecycle, handled.
 *
 * Composables for setup(), plus a `v-responsive` directive for templates.
 * Both do the same three things r$ asks of a host: apply when the element
 * exists, `update()` when the declaration changes, dispose on unmount.
 */

import {
    onMounted,
    onUnmounted,
    shallowRef,
    watch,
    type Directive,
    type ObjectDirective,
    type Ref,
    type ShallowRef,
} from 'vue';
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
    type ResponsiveHandle,
    type GeometryHandle,
    type PredicateInput,
} from '@responsivejs/runtime';

type ElementSource = Ref<Element | null | undefined> | (() => Element | null | undefined);

const resolve = (source: ElementSource): Element | null =>
    (typeof source === 'function' ? source() : source.value) ?? null;

/**
 * Bind a construct to whatever element the source points at: an element that
 * appears later (`v-if`) or is replaced (a new `key`) is followed — the old
 * one released, the new one bound. `flush: 'post'` reads the ref after the
 * DOM update that set it.
 */
function followElement<H extends { dispose(): void }>(
    source: ElementSource,
    create: (el: Element) => H,
): { current(): H | null } {
    let bound: Element | null = null;
    let handle: H | null = null;
    const bind = (el: Element | null): void => {
        if (el === bound) return;
        handle?.dispose();
        bound = el;
        handle = el ? create(el) : null;
    };
    watch(() => resolve(source), bind, { flush: 'post' });
    // a getter source is not reactive: the mount is its one chance to be read
    onMounted(() => bind(resolve(source)));
    onUnmounted(() => bind(null));
    return { current: () => handle };
}

/** Apply a style map to an element ref for the lifetime of the component
 *  (and of the element: a late or swapped one is followed). A `Ref` map
 *  updates the live handle when it changes. */
export function useResponsive(source: ElementSource, map: StyleMap | Ref<StyleMap>): void {
    const read = (): StyleMap => ('value' in (map as Ref<StyleMap>) ? (map as Ref<StyleMap>).value : (map as StyleMap));
    const bound = followElement<ResponsiveHandle>(source, (el) => r$(el as HTMLElement, read()));
    if ('value' in (map as Ref<StyleMap>)) {
        watch(map as Ref<StyleMap>, (next) => bound.current()?.update(next));
    }
}

/** Keep geometry data-attributes in sync on an element ref (followed like useResponsive's). */
export function useGeometry(source: ElementSource, states: Record<string, PredicateInput>): void {
    followElement<GeometryHandle>(source, (el) => geometry(el as HTMLElement, states));
}

/** Install a token scale for the lifetime of the component. */
export function useTokens(map: Parameters<typeof tokens>[0]): void {
    let handle: ReturnType<typeof tokens> | null = null;
    onMounted(() => {
        handle = tokens(map);
    });
    onUnmounted(() => {
        handle?.dispose();
        handle = null;
    });
}

/** A scope tied to the component: add handles, they all dispose on unmount. */
export function useScope(): ReturnType<typeof scope> {
    const s = scope();
    onUnmounted(() => s.dispose());
    return s;
}

/** The reactive viewport width, SSR-safe (falls back to `config().ssrWidth`). */
export function useViewportWidth(): ShallowRef<number> {
    const width = shallowRef(typeof window === 'undefined' ? config().ssrWidth : viewportWidth().get());
    let stop: (() => void) | undefined;
    onMounted(() => {
        const signal = viewportWidth();
        width.value = signal.get();
        stop = subscribe(signal, () => (width.value = signal.get()));
    });
    onUnmounted(() => stop?.());
    return width;
}

/** Reactive `min-width` match for a named or numeric breakpoint. */
export function useBreakpoint(ref: string | number): ShallowRef<boolean> {
    const matches = shallowRef(false);
    let release: (() => void) | undefined;
    onMounted(() => {
        const { signal, dispose } = breakpointSignal(ref);
        matches.value = signal.get();
        const stop = subscribe(signal, () => (matches.value = signal.get()));
        release = () => {
            stop();
            dispose();
        };
    });
    onUnmounted(() => release?.());
    return matches;
}

/** Same declaration: the same object, or the same keys with the same values. */
function sameMap(a: StyleMap | null | undefined, b: StyleMap): boolean {
    if (a === b) return true;
    if (!a) return false;
    const keys = Object.keys(b);
    return keys.length === Object.keys(a).length && keys.every((k) => Object.is(a[k], b[k]));
}

/**
 * `v-responsive="{ fontSize: size }"` — the template form. The directive owns
 * the handle: unmount disposes, and `updated` (which fires on EVERY
 * re-render of the component) calls `update()` only when the declaration
 * changed. Values are compared by identity: create them in setup()
 * (`const size = fluid(14, 24)`); a `fluid()` call inside the template is a
 * new value each render, and each render then updates.
 */
export const vResponsive: ObjectDirective<HTMLElement, StyleMap> = {
    mounted(el, binding) {
        handles.set(el, r$(el, binding.value));
    },
    updated(el, binding) {
        if (sameMap(binding.oldValue, binding.value)) return;
        handles.get(el)?.update(binding.value);
    },
    unmounted(el) {
        handles.get(el)?.dispose();
        handles.delete(el);
    },
};

const handles = new WeakMap<HTMLElement, ResponsiveHandle>();

/** `app.use(responsivePlugin)` registers `v-responsive` globally. */
export const responsivePlugin = {
    install(app: { directive(name: string, directive: Directive<HTMLElement, StyleMap>): unknown }): void {
        app.directive('responsive', vResponsive);
    },
};

export type { StyleMap };
