import { expect, it } from 'vitest';
import { compareLayouts, discoverBreakpoints } from '../src/layout-analysis.js';
import { makeStore, makeEl, makeRect } from './f3-fixtures.js';

const page = (width: number) => makeStore([320, 640], ['main'], () => [makeEl('main', { rect: makeRect(0, 0, width) })]);

it('separates drift, new violations and improvements with inclusive tolerance', () => {
    expect(compareLayouts(page(300), page(302)).changes).toHaveLength(0);
    expect(compareLayouts(page(300), page(302), 1).changes).toHaveLength(2);
    const diff = compareLayouts(page(300), page(400));
    expect(diff.pass).toBe(false);
    expect(diff.regressions[0].width).toBe(320);
    expect(compareLayouts(page(400), page(300)).improvements).toEqual(diff.regressions);
    expect(compareLayouts(page(400), page(450)).pass).toBe(false);
    expect(compareLayouts(page(400), page(400)).pass).toBe(true);
});

it('keeps absent and hidden states separate and rejects incomparable runs', () => {
    const after = makeStore([320, 640], ['main'], (w) => w === 320 ? [] : [makeEl('main', { computed: { display: 'none' } })]);
    expect(discoverBreakpoints(after).elements[0].ranges.map((r) => r.state)).toEqual(['absent', 'hidden']);
    expect(() => compareLayouts(page(300), { ...after, axis: 'container' })).toThrow();
    expect(() => compareLayouts(page(300), after, -1)).toThrow();
    expect(() => compareLayouts(makeStore([320], ['main'], () => []), makeStore([320], ['main']))).toThrow();
});
