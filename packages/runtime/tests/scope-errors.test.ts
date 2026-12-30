import { expect, it } from 'vitest';
import { scope } from '../src/scope.js';

it('releases all handles once in reverse order even when cleanup fails', () => {
    const group = scope();
    const order: number[] = [];
    for (const index of [1, 2, 3]) {
        group.add({ dispose() {
            order.push(index);
            if (index !== 1) throw new Error(String(index));
        } });
    }
    expect(() => group.dispose()).toThrow(AggregateError);
    group.dispose();
    expect(group.size).toBe(0);
    expect(order).toEqual([3, 2, 1]);
});
