// @vitest-environment happy-dom
/**
 * The CSS-first invariant: for every value constructor, the static half (the
 * stylesheet emitCSS() compiles) and the JS half (the inline value the
 * runtime writes) must agree NUMERICALLY at every viewport × container width.
 *
 * Both halves run through the real code paths — emitCSS() and
 * applyDynamic()/tokens() — and are evaluated by tests/css-eval.ts, which
 * also rejects CSS a browser would drop (e.g. a number added to a length).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import {
    fluid,
    breakpoint,
    whenInRange,
    combine,
    translateX,
    translate,
    rotate,
    scale,
    tokens,
    type ResponsiveValue,
} from '../src/index.js';
import { applyDynamic, flush } from '../src/apply.js';
import { emitCSS, toKebab } from '../src/static.js';
import { __resetViewportHub } from '../src/viewport.js';
import { __resetConfig } from '../src/config.js';
import { installResizeObserverStub, tick } from './helpers.js';
import { normalizeDeclaration, parseEmitted, cascade, differs, type CssEnv } from './css-eval.js';

interface Case {
    name: string;
    prop: string;
    make: () => ResponsiveValue;
    /** must compile to static CSS (false: must stay JS-driven) */
    static: boolean;
}

const CASES: Case[] = [
    { name: 'fluid px', prop: 'fontSize', make: () => fluid(16, 32), static: true },
    { name: 'fluid rem', prop: 'fontSize', make: () => fluid(1, 2, 'rem'), static: true },
    { name: 'fluid rem from/to', prop: 'fontSize', make: () => fluid(1, 2, { unit: 'rem', from: 400, to: 1200 }), static: true },
    { name: 'fluid container px', prop: 'fontSize', make: () => fluid(16, 32, { container: true, from: 200, to: 800 }), static: true },
    {
        name: 'fluid container rem',
        prop: 'fontSize',
        make: () => fluid(1, 2, { unit: 'rem', container: true, from: 200, to: 800 }),
        static: true,
    },
    { name: 'fluid em (not statically convertible)', prop: 'fontSize', make: () => fluid(1, 2, 'em'), static: false },
    { name: 'array px', prop: 'padding', make: () => fluid([8, 16, 24]), static: true },
    { name: 'array rem', prop: 'padding', make: () => fluid([0.5, 1, 2], { unit: 'rem' }), static: true },
    { name: 'array from/to', prop: 'padding', make: () => fluid([8, 16, 24], { from: 400, to: 1200 }), static: true },
    {
        name: 'array container',
        prop: 'padding',
        make: () => fluid([8, 16, 24], { container: true, from: 200, to: 800 }),
        static: true,
    },
    { name: 'below: rem branch', prop: 'fontSize', make: () => breakpoint.below(768, fluid(1, 2, 'rem'), 40), static: true },
    {
        name: 'above: rem vs px branches',
        prop: 'fontSize',
        make: () => breakpoint.above(1024, fluid(1, 2, 'rem'), fluid(16, 32)),
        static: true,
    },
    {
        name: 'below: container branch',
        prop: 'fontSize',
        make: () => breakpoint.below(768, fluid(10, 20, { container: true, from: 200, to: 800 }), 30),
        static: true,
    },
    {
        name: 'between: rem branch',
        prop: 'fontSize',
        make: () => breakpoint.between(500, 1000, fluid(1, 2, 'rem'), 12),
        static: true,
    },
    { name: 'below: no fallback', prop: 'fontSize', make: () => breakpoint.below(768, fluid(1, 2, 'rem')), static: true },
    { name: 'between: no fallback', prop: 'fontSize', make: () => breakpoint.between(500, 1000, 20), static: true },
    { name: 'whenInRange: rem branch', prop: 'fontSize', make: () => whenInRange(400, 900, fluid(1, 2, 'rem'), 10), static: true },
    { name: 'translateX rem', prop: 'transform', make: () => translateX(fluid(0, 2, 'rem')), static: true },
    { name: 'translate px', prop: 'transform', make: () => translate(fluid(0, 100), 10), static: true },
    { name: 'rotate (angle: JS)', prop: 'transform', make: () => rotate(fluid(0, 45)), static: false },
    { name: 'scale (number: JS)', prop: 'transform', make: () => scale(fluid(0.8, 1.2)), static: false },
    {
        name: 'combine transforms',
        prop: 'transform',
        make: () => combine([translateX(fluid(0, 100)), rotate(45)]),
        static: true,
    },
    { name: 'combine mixed units', prop: 'padding', make: () => combine([fluid(8, 16), fluid(1, 2, 'rem')]), static: true },
    { name: 'opacity (unitless: JS)', prop: 'opacity', make: () => fluid(0.5, 1), static: false },
    { name: 'lineHeight (unitless: JS)', prop: 'lineHeight', make: () => fluid(1.2, 1.5), static: false },
];

const TOKEN_CASES: Omit<Case, 'prop'>[] = [
    { name: 'token rem', make: () => fluid(1, 2, 'rem'), static: true },
    { name: 'token below rem', make: () => breakpoint.below(768, fluid(1, 2, 'rem'), 3), static: true },
    { name: 'token exponential rem (JS)', make: () => fluid(1, 2, { unit: 'rem', curve: 'exponential' }), static: false },
];

// fractional widths just below a threshold: container boxes are not integers
const WIDTHS = [320, 500, 767, 767.5, 768, 999.5, 1000, 1023.5, 1024, 1300, 1440, 1920, 2400];
const containerOf = (vw: number) => Math.round(vw * 0.55);

let ro: ReturnType<typeof installResizeObserverStub>;
beforeAll(() => {
    ro = installResizeObserverStub();
});
afterAll(() => ro.uninstall());
afterEach(() => {
    __resetViewportHub();
    __resetConfig();
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('style');
});

function setViewport(w: number): void {
    (window as { innerWidth: number }).innerWidth = w;
    window.dispatchEvent(new Event('resize'));
}

/** The JS half: what the runtime writes inline at this viewport/container width. */
async function jsDeclaration(c: Case, env: CssEnv): Promise<string> {
    setViewport(env.vw);
    const parent = document.createElement('div');
    const child = document.createElement('div');
    parent.appendChild(child);
    document.body.appendChild(parent);
    const handle = applyDynamic(child, { [c.prop]: c.make() });
    ro.resize(parent, env.cqi);
    await tick();
    flush();
    const value = child.style.getPropertyValue(toKebab(c.prop));
    handle.dispose();
    parent.remove();
    return value;
}

/** The static half: the cascaded stylesheet value ('' when no rule applies), or null if the value stays JS-driven. */
function cssDeclaration(c: Case, env: CssEnv): string | null {
    const { css, dynamicRest } = emitCSS('.x', { [c.prop]: c.make() });
    if (c.prop in dynamicRest) return null;
    return cascade(parseEmitted(css, '.x'), toKebab(c.prop), env) ?? '';
}

describe('CSS↔JS invariant — element styles', () => {
    for (const c of CASES) {
        it(c.name, async () => {
            expect(cssDeclaration(c, { vw: 1000, cqi: 550, root: 16 }) !== null).toBe(c.static);
            const failures: string[] = [];
            for (const vw of WIDTHS) {
                const env: CssEnv = { vw, cqi: containerOf(vw), root: 16 };
                const js = await jsDeclaration(c, env);
                // a branch without fallback: outside it NEITHER half may set the property
                const unset = cssDeclaration(c, env);
                if (unset === '' || (js === '' && unset !== null)) {
                    if (unset !== js) failures.push(`@${vw}/${env.cqi}: css '${unset}' vs js '${js}': one half sets the property, the other does not`);
                    continue;
                }
                let jsNorm;
                try {
                    jsNorm = normalizeDeclaration(js, env);
                } catch (e) {
                    failures.push(`@${vw}: JS wrote invalid CSS '${js}': ${(e as Error).message}`);
                    continue;
                }
                const css = cssDeclaration(c, env);
                if (css === null) continue;
                try {
                    const reason = differs(normalizeDeclaration(css, env), jsNorm);
                    if (reason) failures.push(`@${vw}/${env.cqi}: css '${css}' vs js '${js}': ${reason}`);
                } catch (e) {
                    failures.push(`@${vw}: CSS '${css}' would be dropped by the browser: ${(e as Error).message}`);
                }
            }
            expect(failures).toEqual([]);
        });
    }
});

describe('CSS↔JS invariant — tokens', () => {
    for (const c of TOKEN_CASES) {
        it(c.name, async () => {
            const failures: string[] = [];
            for (const vw of WIDTHS) {
                const env: CssEnv = { vw, cqi: containerOf(vw), root: 16 };
                setViewport(vw);
                const handle = tokens({ '--t': c.make() });
                await tick();
                const dynamic = handle.dynamic.includes('--t');
                expect(!dynamic).toBe(c.static);
                const js = dynamic ? document.documentElement.style.getPropertyValue('--t') : null;
                const css = dynamic ? null : cascade(parseEmitted(handle.css, ':root'), '--t', env);
                handle.dispose();
                const written = js ?? css;
                if (written === null || written === undefined || written === '') {
                    failures.push(`@${vw}: nothing written`);
                    continue;
                }
                // the JS-written token must equal the element-style JS path
                const reference = await jsDeclaration({ name: c.name, prop: 'fontSize', make: c.make, static: c.static }, env);
                try {
                    const reason = differs(normalizeDeclaration(written, env), normalizeDeclaration(reference, env));
                    if (reason) failures.push(`@${vw}: token '${written}' vs style '${reference}': ${reason}`);
                } catch (e) {
                    failures.push(`@${vw}: '${written}' is invalid CSS: ${(e as Error).message}`);
                }
            }
            expect(failures).toEqual([]);
        });
    }
});
