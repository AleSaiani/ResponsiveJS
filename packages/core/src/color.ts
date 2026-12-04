/**
 * Color math — parse CSS colors, compute WCAG contrast ratios.
 * Pure math, no DOM dependency.
 */

export interface RGBA {
    r: number; // 0-1
    g: number; // 0-1
    b: number; // 0-1
    a: number; // 0-1
}

/**
 * Parse a CSS color string to normalized RGBA, or null when the format is not
 * recognized. Covers hex (#rgb, #rgba, #rrggbb, #rrggbbaa), rgb()/rgba() with
 * numbers or percentages, hsl()/hsla() with any angle unit, oklch(), oklab(),
 * legacy comma and modern space syntax, `/ alpha` as number or percentage.
 */
export function tryParseColor(input: string): RGBA | null {
    const css = input.trim().toLowerCase();
    if (css === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };

    const hex = css.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/);
    if (hex) {
        const h = hex[1];
        const short = h.length <= 4;
        const channel = (i: number) =>
            parseInt(short ? h[i] + h[i] : h.slice(i * 2, i * 2 + 2), 16) / 255;
        const hasAlpha = h.length === 4 || h.length === 8;
        return { r: channel(0), g: channel(1), b: channel(2), a: hasAlpha ? channel(3) : 1 };
    }

    const fn = css.match(/^(rgba?|hsla?|oklch|oklab)\(\s*(.*?)\s*\)$/);
    if (!fn) return null;
    const args = splitColorArgs(fn[2]);
    if (!args) return null;
    const [c1, c2, c3] = args.channels;
    const alpha = args.alpha === undefined ? 1 : alphaOf(args.alpha);
    if (alpha === null) return null;

    switch (fn[1]) {
        case 'rgb':
        case 'rgba': {
            const ch = (t: ColorNum) => (t.unit === '%' ? t.v / 100 : t.unit === '' ? t.v / 255 : null);
            const r = ch(c1);
            const g = ch(c2);
            const b = ch(c3);
            if (r === null || g === null || b === null) return null;
            return { r: clamp01(r), g: clamp01(g), b: clamp01(b), a: alpha };
        }
        case 'hsl':
        case 'hsla': {
            const h = angleOf(c1);
            // CSS Color 4: saturation/lightness are percentages (bare numbers mean the same)
            const pct = (t: ColorNum) => (t.unit === '%' || t.unit === '' ? t.v / 100 : null);
            const s = pct(c2);
            const l = pct(c3);
            if (h === null || s === null || l === null) return null;
            return hslToRgba(h, clamp01(s), clamp01(l), alpha);
        }
        case 'oklch': {
            const L = lightnessOf(c1);
            const C = c2.unit === '%' ? (c2.v / 100) * 0.4 : c2.unit === '' ? c2.v : null;
            const H = angleOf(c3);
            if (L === null || C === null || H === null) return null;
            return oklchToRgba(L, Math.max(0, C), H, alpha);
        }
        case 'oklab': {
            const L = lightnessOf(c1);
            const ab = (t: ColorNum) => (t.unit === '%' ? (t.v / 100) * 0.4 : t.unit === '' ? t.v : null);
            const a = ab(c2);
            const b = ab(c3);
            if (L === null || a === null || b === null) return null;
            return oklabToRgba({ L, a, b, alpha });
        }
    }
    return null;
}

/**
 * Parse a CSS color string to normalized RGBA. An unrecognized string reads as
 * opaque black — use tryParseColor() where a wrong guess must not pass silently.
 */
export function parseColor(css: string): RGBA {
    if (!css) return { r: 0, g: 0, b: 0, a: 0 };
    return tryParseColor(css) ?? { r: 0, g: 0, b: 0, a: 1 };
}

interface ColorNum {
    v: number;
    unit: string;
}

const COLOR_NUM_RE = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(%|deg|rad|grad|turn)?$/;

function colorNum(token: string): ColorNum | null {
    const m = token.match(COLOR_NUM_RE);
    return m ? { v: parseFloat(m[1]), unit: m[2] ?? '' } : null;
}

/** `r g b / a`, `r, g, b`, `r, g, b, a` → three channels and an optional alpha. */
function splitColorArgs(body: string): { channels: [ColorNum, ColorNum, ColorNum]; alpha?: ColorNum } | null {
    let main = body;
    let alphaToken: string | undefined;
    const slash = body.split('/');
    if (slash.length > 2) return null;
    if (slash.length === 2) {
        main = slash[0];
        alphaToken = slash[1].trim();
    }
    const tokens = main.includes(',') ? main.split(',').map((t) => t.trim()) : main.trim().split(/\s+/);
    if (slash.length === 1 && main.includes(',') && tokens.length === 4) alphaToken = tokens.pop();
    if (tokens.length !== 3) return null;
    const channels = tokens.map(colorNum);
    if (channels.some((c) => c === null)) return null;
    const alpha = alphaToken === undefined ? undefined : colorNum(alphaToken);
    if (alpha === null) return null;
    return { channels: channels as [ColorNum, ColorNum, ColorNum], alpha };
}

function alphaOf(t: ColorNum): number | null {
    if (t.unit === '%') return clamp01(t.v / 100);
    return t.unit === '' ? clamp01(t.v) : null;
}

function angleOf(t: ColorNum): number | null {
    switch (t.unit) {
        case '':
        case 'deg':
            return t.v;
        case 'rad':
            return (t.v * 180) / Math.PI;
        case 'grad':
            return t.v * 0.9;
        case 'turn':
            return t.v * 360;
        default:
            return null;
    }
}

function lightnessOf(t: ColorNum): number | null {
    if (t.unit === '%') return t.v / 100;
    return t.unit === '' ? t.v : null;
}

/** WCAG 2.1 relative luminance (0-1). */
export function relativeLuminance(color: RGBA): number {
    const linearize = (c: number) =>
        c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);

    const R = linearize(color.r);
    const G = linearize(color.g);
    const B = linearize(color.b);

    return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

/** WCAG contrast ratio between two colors (1:1 to 21:1). */
export function contrastRatio(fg: string, bg: string): number {
    const fgColor = parseColor(fg);
    const bgColor = parseColor(bg);

    // Blend foreground alpha onto background
    const blended = blendAlpha(fgColor, bgColor);

    const L1 = relativeLuminance(blended.fg);
    const L2 = relativeLuminance(blended.bg);

    const lighter = Math.max(L1, L2);
    const darker = Math.min(L1, L2);

    return (lighter + 0.05) / (darker + 0.05);
}

/** WCAG AA: 4.5:1 normal, 3:1 large text (>=18pt or >=14pt bold). */
export function meetsAA(ratio: number, largeText = false): boolean {
    return ratio >= (largeText ? 3 : 4.5);
}

/** WCAG AAA: 7:1 normal, 4.5:1 large text. */
export function meetsAAA(ratio: number, largeText = false): boolean {
    return ratio >= (largeText ? 4.5 : 7);
}

// ─── HSL → RGB ──────────────────────────────────────────────────────────

function hslToRgba(h: number, s: number, l: number, a: number): RGBA {
    h = ((h % 360) + 360) % 360; // normalize hue to 0-360
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;

    let r: number, g: number, b: number;
    if (h < 60)       { r = c; g = x; b = 0; }
    else if (h < 120) { r = x; g = c; b = 0; }
    else if (h < 180) { r = 0; g = c; b = x; }
    else if (h < 240) { r = 0; g = x; b = c; }
    else if (h < 300) { r = x; g = 0; b = c; }
    else              { r = c; g = 0; b = x; }

    return { r: r + m, g: g + m, b: b + m, a };
}

// ─── OKLab ↔ sRGB (Björn Ottosson's matrices) ──────────────────────────

/** A color in OKLab space (perceptually uniform, hue-path-unambiguous). */
export interface OKLab {
    L: number;
    a: number;
    b: number;
    alpha: number;
}

/** sRGB → OKLab. */
export function rgbaToOklab(c: RGBA): OKLab {
    const linearize = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    const lr = linearize(c.r);
    const lg = linearize(c.g);
    const lb = linearize(c.b);

    const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
    const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
    const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;

    const l_ = Math.cbrt(l);
    const m_ = Math.cbrt(m);
    const s_ = Math.cbrt(s);

    return {
        L: 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
        a: 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
        b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
        alpha: c.a,
    };
}

/** OKLab → sRGB. Out-of-gamut channels are clamped per-channel. */
export function oklabToRgba(c: OKLab): RGBA {
    // OKLab → linear sRGB (via LMS intermediate)
    const l_ = c.L + 0.3963377774 * c.a + 0.2158037573 * c.b;
    const m_ = c.L - 0.1055613458 * c.a - 0.0638541728 * c.b;
    const s_ = c.L - 0.0894841775 * c.a - 1.291485548 * c.b;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

    // Linear sRGB → sRGB (gamma compression)
    const gammaCompress = (v: number) =>
        v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;

    return {
        r: clamp01(gammaCompress(lr)),
        g: clamp01(gammaCompress(lg)),
        b: clamp01(gammaCompress(lb)),
        a: c.alpha,
    };
}

/** Perceptual mix of two colors in OKLab space (t: 0 → a, 1 → b). */
export function mixOklab(a: RGBA, b: RGBA, t: number): RGBA {
    const la = rgbaToOklab(a);
    const lb = rgbaToOklab(b);
    return oklabToRgba({
        L: la.L + (lb.L - la.L) * t,
        a: la.a + (lb.a - la.a) * t,
        b: la.b + (lb.b - la.b) * t,
        alpha: la.alpha + (lb.alpha - la.alpha) * t,
    });
}

/** Emit a CSS color string in modern `rgb(r g b / a)` syntax. */
export function formatRgb(c: RGBA): string {
    const to255 = (v: number) => Math.round(clamp01(v) * 255);
    const rgb = `${to255(c.r)} ${to255(c.g)} ${to255(c.b)}`;
    return c.a >= 1 ? `rgb(${rgb})` : `rgb(${rgb} / ${Math.round(c.a * 1000) / 1000})`;
}

function oklchToRgba(L: number, C: number, H: number, a: number): RGBA {
    const hRad = (H * Math.PI) / 180;
    return oklabToRgba({ L, a: C * Math.cos(hRad), b: C * Math.sin(hRad), alpha: a });
}

function clamp01(v: number): number {
    return Math.max(0, Math.min(1, v));
}

function blendAlpha(fg: RGBA, rawBg: RGBA): { fg: RGBA; bg: RGBA } {
    // A translucent background is seen over the page's white canvas.
    const bg: RGBA =
        rawBg.a >= 1
            ? rawBg
            : {
                  r: rawBg.r * rawBg.a + (1 - rawBg.a),
                  g: rawBg.g * rawBg.a + (1 - rawBg.a),
                  b: rawBg.b * rawBg.a + (1 - rawBg.a),
                  a: 1,
              };
    if (fg.a >= 1) return { fg, bg };

    // Blend fg over bg
    const a = fg.a;
    return {
        fg: {
            r: fg.r * a + bg.r * (1 - a),
            g: fg.g * a + bg.g * (1 - a),
            b: fg.b * a + bg.b * (1 - a),
            a: 1,
        },
        bg,
    };
}
