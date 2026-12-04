/**
 * Stable rule ids: `rule-<n>-<assert>` for rules the author left unnamed.
 * One definition, shared by the builder and by verification, so the id a
 * report carries is the id the contract would get when built.
 */

import type { ContractRule } from './types.js';

/**
 * Give every rule an id. Explicit ids are kept as written, and the rule
 * object is returned unchanged. A derived id that an explicit one already
 * uses gets a `-2`, `-3`, … suffix: two rules never share an id.
 */
export function withRuleIds(rules: readonly ContractRule[]): ContractRule[] {
    const taken = new Set(rules.flatMap((r) => (r.id ? [r.id] : [])));
    return rules.map((r, i) => {
        if (r.id) return r;
        const base = `rule-${i + 1}-${r.assert}`;
        let id = base;
        for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
        taken.add(id);
        return { ...r, id };
    });
}
