/**
 * Contract normalization shared by the sweep plan and the verdict: parse,
 * resolve $aliases, give every rule a stable id, expand the design-system
 * profile — and remember which rules the author actually wrote.
 */

import {
    parseContract,
    resolveAliases,
    CONSTRAINT_REGISTRY,
    type DesignContract,
    type ContractRule,
} from '@responsivejs/contract';
import type { DesignSystemConfig, ValidationSelectors } from '../constraints/design-system.js';
import { designSystemRules } from './design-system-rules.js';

import appleHig from '../design-systems/apple-hig.json' with { type: 'json' };
import fluentUi2 from '../design-systems/fluent-ui-2.json' with { type: 'json' };
import materialDesign3 from '../design-systems/material-design-3.json' with { type: 'json' };

const BUNDLED_PROFILES: Record<string, DesignSystemConfig> = {
    'apple-hig': appleHig as unknown as DesignSystemConfig,
    'fluent-ui-2': fluentUi2 as unknown as DesignSystemConfig,
    'material-design-3': materialDesign3 as unknown as DesignSystemConfig,
};

export interface NormalizedContract {
    parsed: DesignContract;
    /** Contract rules + expanded DS rules, every rule with a stable id. */
    rules: ContractRule[];
    /** The rules the author wrote (not expanded from a design-system profile). */
    authored: Set<ContractRule>;
}

export function normalizeContract(input: DesignContract | object): NormalizedContract {
    const parsed = resolveAliases(parseContract(input));

    const rules: ContractRule[] = parsed.rules.map((r, i) => (r.id ? r : { ...r, id: `rule-${i + 1}-${r.assert}` }));
    const authored = new Set(rules);

    if (parsed.designSystem) {
        const { profile, selectors } = parsed.designSystem;
        let config: DesignSystemConfig;
        if (typeof profile === 'string') {
            // own keys only: 'constructor' or 'toString' are not profiles
            const bundled = Object.hasOwn(BUNDLED_PROFILES, profile) ? BUNDLED_PROFILES[profile] : undefined;
            if (!bundled) {
                throw new Error(
                    `r$: unknown design-system profile '${profile}'. Bundled: ${Object.keys(BUNDLED_PROFILES).join(', ')}.`,
                );
            }
            config = bundled;
        } else {
            config = profile as DesignSystemConfig;
        }
        rules.push(...designSystemRules(config, selectors as ValidationSelectors | undefined));
    }

    return { parsed, rules, authored };
}

/** The selectors a rule's args name (aliases already resolved). */
export function ruleSelectors(rule: ContractRule): string[] {
    const spec = CONSTRAINT_REGISTRY[rule.assert];
    const selectors: string[] = [];
    for (const [name, paramSpec] of Object.entries(spec.params)) {
        const value = rule.args?.[name];
        if (paramSpec.type === 'selector' && typeof value === 'string') selectors.push(value);
        if (paramSpec.type === 'selectorArray' && Array.isArray(value)) {
            for (const v of value) if (typeof v === 'string') selectors.push(v);
        }
    }
    return selectors;
}
