/**
 * Token bridge — fluid values as CSS custom properties on :root.
 *
 *     responsive.tokens({ '--space-md': fluid(8, 16), '--font-hero': fluid(24, 48) });
 *
 * One write point instead of N styled elements: linear values compile to a
 * static clamp() stylesheet (zero JS at runtime), everything else updates its
 * variable from ONE viewport effect. The page consumes var(--space-md)
 * anywhere — themable, inspectable in devtools, SSR-friendly (ship `css`).
 */

import { effect, type Disposer } from './signals.js';
import { viewportWidth } from './viewport.js';
import { configState } from './config.js';
import { emitCSS, injectStyle, removeStyle, resolveDeclaration } from './static.js';
import { isResponsiveValue, type StyleMap, type StyleValue } from './value.js';
import { registerProvenance, describeMap } from './provenance.js';
import { inlineOwner, writeInline, releaseInline } from './inline.js';

export type TokenName = `--${string}`;
export type TokensMap = Record<TokenName, StyleValue>;

export interface TokensHandle {
    /** The static stylesheet (clamp/@media on :root) — also what SSR should ship. */
    readonly css: string;
    /** Token names that stay JS-driven (non-linear curves, conditionals, colors). */
    readonly dynamic: readonly TokenName[];
    /** Design Tokens Community Group export (static values verbatim, dynamic sampled). */
    toDTCG(): Record<string, DTCGToken>;
    /** Remove the stylesheet, the JS-driven variables, and the effect. */
    dispose(): void;
}

export interface DTCGToken {
    $type: 'dimension' | 'color' | 'number' | 'string';
    $value: string | number;
    $extensions?: {
        'design.responsivejs': { curve: [number, string | number][] };
    };
}

let tokenCounter = 0;

export function tokens(map: TokensMap): TokensHandle {
    for (const name of Object.keys(map)) {
        if (!name.startsWith('--')) {
            throw new Error(`responsive.tokens(): '${name}' is not a custom property — token names start with '--'`);
        }
    }

    const styleKey = `r$:tokens:#${++tokenCounter}`;
    /** This handle's identity in the shared inline registry (inline.ts). */
    const owner = inlineOwner(styleKey);
    /** The :root variables this handle has written inline. */
    const written = new Set<TokenName>();
    const disposers: Disposer[] = [];

    /** Hand back every variable the JS half no longer drives. */
    const releaseAllExcept = (keep: readonly TokenName[]): void => {
        if (typeof document === 'undefined') return;
        for (const name of [...written]) {
            if (keep.includes(name)) continue;
            releaseInline(document.documentElement, name, owner);
            written.delete(name);
        }
    };

    let css = '';
    let dynamicNames: TokenName[] = [];
    let dynamicDisposer: Disposer | undefined;

    /** Split the map into static CSS + JS-driven rest, and (re)wire the JS half.
     *  Re-runs when the config changes: new breakpoints mean new clamps. */
    const applySplit = (): void => {
        dynamicDisposer?.();
        dynamicDisposer = undefined;

        const emitted = emitCSS(':root', map as StyleMap);
        css = emitted.css;
        if (css.length > 0) injectStyle(css, styleKey);
        else removeStyle(styleKey);
        dynamicNames = Object.keys(emitted.dynamicRest) as TokenName[];
        // a variable that turned static is served by the stylesheet now: an
        // inline value on :root would beat it
        releaseAllExcept(dynamicNames);

        if (dynamicNames.length > 0 && typeof document !== 'undefined') {
            const root = document.documentElement;
            const vw = viewportWidth();
            dynamicDisposer = effect(() => {
                const width = vw.get();
                for (const name of dynamicNames) {
                    written.add(name);
                    writeInline(root, name, owner, resolveToken(emitted.dynamicRest[name], name, width), true);
                }
            });
        }
    };

    applySplit();

    disposers.push(
        registerProvenance({
            construct: 'tokens',
            target: ':root',
            behavior: (Object.keys(map) as TokenName[]).map(
                (n) => `${n}: ${dynamicNames.includes(n) ? 'dynamic' : 'static clamp'}`,
            ),
            config: describeMap(map as StyleMap),
        }),
    );

    let configSettled = false;
    disposers.push(
        effect(() => {
            configState.get();
            if (!configSettled) {
                configSettled = true;
                return;
            }
            applySplit();
        }),
    );

    return {
        get css() {
            return css;
        },
        get dynamic() {
            return dynamicNames;
        },
        toDTCG() {
            const out: Record<string, DTCGToken> = {};
            const cfg = configState.get();
            const sampleWidths = cfg.breakpoints;
            const currentWidth = typeof window !== 'undefined' ? window.innerWidth : cfg.ssrWidth;

            for (const [name, value] of Object.entries(map) as [TokenName, StyleValue][]) {
                const resolved = resolveToken(value, name, currentWidth);
                const token: DTCGToken = { $type: dtcgType(resolved), $value: resolved };
                if (dynamicNames.includes(name) || isResponsiveValue(value)) {
                    token.$extensions = {
                        'design.responsivejs': {
                            curve: sampleWidths.map((w) => [w, resolveToken(value, name, w)]),
                        },
                    };
                }
                out[name.slice(2)] = token;
            }
            return out;
        },
        dispose() {
            dynamicDisposer?.();
            for (const d of disposers) d();
            if (css.length > 0) removeStyle(styleKey);
            releaseAllExcept([]);
        },
    };
}

/** A token's value at `width` — the same formatting as an element style
 *  (the value's own unit, also behind wrappers; else the default unit). */
function resolveToken(value: StyleValue, name: string, width: number): string {
    return resolveDeclaration(value, name, width);
}

function dtcgType(resolved: string | number): DTCGToken['$type'] {
    if (typeof resolved === 'number') return 'number';
    if (/^(rgb|hsl|oklab|oklch|#)/.test(resolved)) return 'color';
    if (/^-?[\d.]+(px|rem|em|vw|vh|cqi|%)$/.test(resolved) || /^clamp\(/.test(resolved)) return 'dimension';
    return 'string';
}
