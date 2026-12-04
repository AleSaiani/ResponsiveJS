import { describe, it, expect } from 'vitest';
import { fit, FIT_KINDS, type FitKind } from '../src/fit.js';
import { linear, exponential, logarithmic, eased, sample, type Domain, type WidthFn } from '../src/interpolate.js';

const DOMAIN: Domain = { min: 320, max: 1440 };
const WIDTHS = [320, 375, 480, 640, 768, 900, 1024, 1180, 1280, 1440];

function curveOf(kind: FitKind, min: number, max: number): WidthFn {
    if (kind === 'linear') return linear(min, max, DOMAIN);
    if (kind === 'exponential') return exponential(min, max, DOMAIN);
    if (kind === 'logarithmic') return logarithmic(min, max, DOMAIN);
    return eased(min, max, kind, DOMAIN);
}

describe('fit', () => {
    it.each(FIT_KINDS)('recovers %s from its own samples', (kind) => {
        const result = fit(sample(curveOf(kind, 18, 48), WIDTHS), DOMAIN);
        expect(result.kind).toBe(kind);
        expect(result.min).toBeCloseTo(18, 5);
        expect(result.max).toBeCloseTo(48, 5);
        expect(result.rmse).toBeLessThan(1e-5);
        expect(result.domain).toEqual(DOMAIN);
    });

    it('recovers a decreasing curve', () => {
        const result = fit(sample(logarithmic(64, 24, DOMAIN), WIDTHS), DOMAIN);
        expect(result.kind).toBe('logarithmic');
        expect(result.min).toBeCloseTo(64, 5);
        expect(result.max).toBeCloseTo(24, 5);
    });

    it('calls a noisy, nearly straight measurement linear', () => {
        const noise = [0.04, -0.03, 0.05, -0.05, 0.02, -0.04, 0.03, -0.02, 0.05, -0.03];
        const points = WIDTHS.map((w, i) => [w, linear(16, 32, DOMAIN)(w) + noise[i]] as [number, number]);
        const result = fit(points, DOMAIN);
        expect(result.kind).toBe('linear');
        expect(result.min).toBeCloseTo(16, 1);
        expect(result.max).toBeCloseTo(32, 1);
    });

    it('between two kinds that fit almost equally, the simpler one wins', () => {
        // 45% exponential + 55% ease-in: ease-in fits slightly better, within the tie tolerance
        const ex = exponential(16, 32, DOMAIN);
        const easeIn = eased(16, 32, 'ease-in', DOMAIN);
        const points = WIDTHS.map((w) => [w, 0.45 * ex(w) + 0.55 * easeIn(w)] as [number, number]);
        expect(fit(points, DOMAIN, { tieTolerance: 0 }).kind).toBe('ease-in');
        expect(fit(points, DOMAIN).kind).toBe('exponential');
    });

    it('accepts a Curve map and [width, value] pairs alike', () => {
        const f = exponential(10, 40, DOMAIN);
        const asMap = fit(sample(f, WIDTHS), DOMAIN);
        const asPairs = fit(WIDTHS.map((w) => [w, f(w)] as const), DOMAIN);
        expect(asPairs).toEqual(asMap);
    });

    it('counts points outside the domain at its clamped ends, as the runtime renders them', () => {
        const f = linear(16, 32, DOMAIN);
        const result = fit([[200, f(200)], ...WIDTHS.map((w) => [w, f(w)] as [number, number]), [1920, f(1920)]], DOMAIN);
        expect(result.kind).toBe('linear');
        expect(result.min).toBeCloseTo(16, 6);
        expect(result.max).toBeCloseTo(32, 6);
    });

    it('a constant measurement is a flat linear curve', () => {
        const result = fit(WIDTHS.map((w) => [w, 20] as [number, number]), DOMAIN);
        expect(result).toMatchObject({ kind: 'linear', min: 20, max: 20, rmse: 0 });
    });

    it('restricts the candidates with kinds', () => {
        const points = sample(eased(18, 48, 'ease-in-out', DOMAIN), WIDTHS);
        const result = fit(points, DOMAIN, { kinds: ['linear', 'exponential'] });
        expect(['linear', 'exponential']).toContain(result.kind);
        expect(result.rmse).toBeGreaterThan(0.1);
    });

    it('refuses what cannot determine a curve', () => {
        expect(() => fit([[320, 16]], DOMAIN)).toThrow(/at least 2 points/);
        expect(() => fit([[320, 16], [1440, 32]], { min: 1440, max: 320 })).toThrow(/domain/);
        expect(() => fit([[100, 16], [200, 32]], DOMAIN)).toThrow(/same progress/);
        expect(() => fit([[320, 16], [1440, Number.NaN]], DOMAIN)).toThrow(/finite/);
        expect(() => fit([[320, 16], [1440, 32]], DOMAIN, { kinds: [] })).toThrow(/kinds/);
    });
});
