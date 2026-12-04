/**
 * Test-only: a tiny evaluator for the CSS r$ emits — enough to compare the
 * static half (clamp/calc in a stylesheet) with the JS half (inline values)
 * NUMERICALLY, at a given viewport and container width.
 *
 * It understands clamp/calc/min/max, px/rem/vw/cqi lengths, deg angles and
 * plain numbers, and it type-checks like a browser does: `calc(1 + 1vw)`
 * mixes a number with a length and is rejected — the browser would drop the
 * whole declaration.
 */

export interface CssEnv {
    /** viewport width in px (vw, @media) */
    vw: number;
    /** container width in px (cqi, @container) */
    cqi: number;
    /** root font-size in px (rem) */
    root: number;
}

export type Dim = 'length' | 'angle' | 'number' | `raw:${string}`;
export interface Quantity {
    v: number;
    dim: Dim;
}

const NUMBER = String.raw`-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?`;
const TOKEN_RE = new RegExp(String.raw`\s*(clamp\(|calc\(|min\(|max\(|\(|\)|,|\+|\*|\/|-(?=\s)|${NUMBER}[a-z%]*)`, 'iy');

function quantity(token: string, env: CssEnv): Quantity {
    const m = token.match(new RegExp(`^(${NUMBER})([a-z%]*)$`, 'i'));
    if (!m) throw new Error(`css-eval: not a quantity '${token}'`);
    const n = parseFloat(m[1]);
    const unit = m[2].toLowerCase();
    switch (unit) {
        case '':
            return { v: n, dim: 'number' };
        case 'px':
            return { v: n, dim: 'length' };
        case 'rem':
            return { v: n * env.root, dim: 'length' };
        case 'vw':
            return { v: (n * env.vw) / 100, dim: 'length' };
        case 'cqi':
            return { v: (n * env.cqi) / 100, dim: 'length' };
        case 'deg':
            return { v: n, dim: 'angle' };
        default:
            return { v: n, dim: `raw:${unit}` };
    }
}

/** Evaluate one math expression (`clamp(…)`, `calc(…)`, `12px`) to a typed quantity. */
export function evalMath(src: string, env: CssEnv): Quantity {
    const tokens: string[] = [];
    TOKEN_RE.lastIndex = 0;
    let pos = 0;
    while (pos < src.length) {
        if (src.slice(pos).trim() === '') break;
        TOKEN_RE.lastIndex = pos;
        const m = TOKEN_RE.exec(src);
        if (!m) throw new Error(`css-eval: cannot tokenize '${src.slice(pos)}' in '${src}'`);
        tokens.push(m[1].toLowerCase());
        pos = TOKEN_RE.lastIndex;
    }
    let i = 0;
    const peek = () => tokens[i];
    const take = (expected?: string) => {
        const t = tokens[i++];
        if (expected !== undefined && t !== expected) throw new Error(`css-eval: expected '${expected}', got '${t}' in '${src}'`);
        return t;
    };
    const same = (a: Quantity, b: Quantity, op: string): void => {
        if (a.dim !== b.dim) throw new Error(`css-eval: type mismatch ${a.dim} ${op} ${b.dim} in '${src}'`);
    };

    const args = (): Quantity[] => {
        const out = [expr()];
        while (peek() === ',') {
            take(',');
            out.push(expr());
        }
        take(')');
        return out;
    };
    const factor = (): Quantity => {
        const t = take();
        if (t === 'calc(' || t === '(') {
            const q = expr();
            take(')');
            return q;
        }
        if (t === 'clamp(') {
            const [lo, val, hi] = args();
            same(lo, val, 'clamp');
            same(val, hi, 'clamp');
            return { v: Math.max(lo.v, Math.min(val.v, hi.v)), dim: val.dim };
        }
        if (t === 'min(' || t === 'max(') {
            const all = args();
            for (const q of all) same(all[0], q, t);
            const pick = t === 'min(' ? Math.min : Math.max;
            return { v: pick(...all.map((q) => q.v)), dim: all[0].dim };
        }
        return quantity(t, env);
    };
    const term = (): Quantity => {
        let left = factor();
        while (peek() === '*' || peek() === '/') {
            const op = take();
            const right = factor();
            if (op === '*') {
                if (left.dim !== 'number' && right.dim !== 'number') throw new Error(`css-eval: ${left.dim} * ${right.dim}`);
                left = { v: left.v * right.v, dim: left.dim === 'number' ? right.dim : left.dim };
            } else {
                if (right.dim !== 'number') throw new Error(`css-eval: division by ${right.dim}`);
                left = { v: left.v / right.v, dim: left.dim };
            }
        }
        return left;
    };
    const expr = (): Quantity => {
        let left = term();
        while (peek() === '+' || peek() === '-') {
            const op = take();
            const right = term();
            same(left, right, op);
            left = { v: op === '+' ? left.v + right.v : left.v - right.v, dim: left.dim };
        }
        return left;
    };

    const q = expr();
    if (i !== tokens.length) throw new Error(`css-eval: trailing '${tokens.slice(i).join(' ')}' in '${src}'`);
    return q;
}

export interface Normalized {
    /** the declaration with every quantity replaced by '#' */
    skeleton: string;
    values: Quantity[];
}

/**
 * Normalize a whole declaration value (`translateX(clamp(…)) rotate(4deg)`):
 * every math function and every bare quantity is evaluated to a typed number,
 * the rest (function names, keywords, commas) is kept as the skeleton.
 */
export function normalizeDeclaration(decl: string, env: CssEnv): Normalized {
    const values: Quantity[] = [];
    let skeleton = '';
    let i = 0;
    const startRe = /^(clamp|calc|min|max)\(/i;
    const numRe = new RegExp(`^${NUMBER}[a-z%]*`, 'i');
    while (i < decl.length) {
        const rest = decl.slice(i);
        const fn = rest.match(startRe);
        const prev = decl[i - 1] ?? ' ';
        if (fn && !/[\w-]/.test(prev)) {
            let depth = 0;
            let j = i;
            for (; j < decl.length; j++) {
                if (decl[j] === '(') depth++;
                else if (decl[j] === ')' && --depth === 0) break;
            }
            values.push(evalMath(decl.slice(i, j + 1), env));
            skeleton += '#';
            i = j + 1;
            continue;
        }
        const num = rest.match(numRe);
        if (num && !/[\w.]/.test(prev)) {
            values.push(quantity(num[0], env));
            skeleton += '#';
            i += num[0].length;
            continue;
        }
        skeleton += decl[i];
        i++;
    }
    return { skeleton: skeleton.replace(/\s+/g, ' ').trim(), values };
}

interface CssBlock {
    query: 'none' | 'media' | 'container';
    min?: number;
    /** inclusive upper bound: `(max-width: Npx)` */
    max?: number;
    /** exclusive upper bound: `(width < Npx)` */
    below?: number;
    decls: Map<string, string>;
}

/** Parse the stylesheet emitCSS() produces for ONE selector. */
export function parseEmitted(css: string, selector: string): CssBlock[] {
    const blocks: CssBlock[] = [];
    const esc = selector.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&');
    const declsOf = (body: string): Map<string, string> => {
        const out = new Map<string, string>();
        for (const line of body.split(';')) {
            const t = line.trim();
            if (!t) continue;
            const c = t.indexOf(':', t.startsWith('--') ? 2 : 0);
            out.set(t.slice(0, c).trim(), t.slice(c + 1).trim());
        }
        return out;
    };
    const atRe = new RegExp(String.raw`@(media|container)\s+([^{]+)\{\s*${esc}\s*\{([^}]*)\}\s*\}`, 'g');
    const bare = css.replace(atRe, (_, kind: string, cond: string, body: string) => {
        const min = cond.match(/min-width:\s*([\d.]+)px/);
        const max = cond.match(/max-width:\s*([\d.]+)px/);
        const below = cond.match(/width\s*<\s*([\d.]+)px/);
        blocks.push({
            query: kind as 'media' | 'container',
            min: min ? parseFloat(min[1]) : undefined,
            max: max ? parseFloat(max[1]) : undefined,
            below: below ? parseFloat(below[1]) : undefined,
            decls: declsOf(body),
        });
        return '';
    });
    const base = bare.match(new RegExp(String.raw`${esc}\s*\{([^}]*)\}`));
    if (base) blocks.unshift({ query: 'none', decls: declsOf(base[1]) });
    if (bare.replace(new RegExp(String.raw`${esc}\s*\{[^}]*\}`), '').trim() !== '') {
        throw new Error(`css-eval: unparsed css:\n${css}`);
    }
    return blocks;
}

/** The cascaded value of `prop` at the given widths (later matching blocks win). */
export function cascade(blocks: CssBlock[], prop: string, env: CssEnv): string | undefined {
    let value: string | undefined;
    for (const b of blocks) {
        const w = b.query === 'container' ? env.cqi : env.vw;
        if (
            b.query !== 'none' &&
            ((b.min !== undefined && w < b.min) || (b.max !== undefined && w > b.max) || (b.below !== undefined && w >= b.below))
        )
            continue;
        const v = b.decls.get(prop);
        if (v !== undefined) value = v;
    }
    return value;
}

/** Compare two normalized declarations; returns a reason when they differ. */
export function differs(a: Normalized, b: Normalized, tolerance = 0.02): string | null {
    if (a.skeleton !== b.skeleton) return `shape '${a.skeleton}' ≠ '${b.skeleton}'`;
    for (let k = 0; k < a.values.length; k++) {
        const x = a.values[k];
        const y = b.values[k];
        const zero = (q: Quantity) => q.v === 0 && q.dim === 'number';
        if (x.dim !== y.dim && !zero(x) && !zero(y)) return `#${k}: ${x.dim} ≠ ${y.dim}`;
        if (Math.abs(x.v - y.v) > tolerance) return `#${k}: ${x.v} ≠ ${y.v}`;
    }
    return null;
}
