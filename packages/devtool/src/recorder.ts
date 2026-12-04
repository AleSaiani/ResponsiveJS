/**
 * Contract recorder — what you inspected becomes a reviewable, executable
 * spec. Pure: state in, loader-valid DesignContract out.
 */

import type { DesignContract, ContractRule, BaselineSpec } from '@responsivejs/contract';
import type { SnapshotStore } from '@responsivejs/core/types';

export interface RecordedBaseline {
    selector: string;
    prop: BaselineSpec['prop'];
    curve: [width: number, value: number][];
}

export interface RecorderState {
    name?: string;
    widths: number[];
    /** noOverflow global rule (default true). */
    noOverflow?: boolean;
    /** Touch-target rules on the interactive set; undefined = none. */
    touchMin?: number;
    /** Extra touchTarget selectors (default: the interactive landmark set). */
    touchSelectors?: string[];
    /**
     * The selectors the sweep found on this page (see presentSelectors). When
     * given, touch rules are written only for these: a rule about an element
     * the page does not have fails `rjs verify` with contract.noTargets.
     */
    present?: string[];
    baselines: RecordedBaseline[];
}

/** The selectors that matched at least one element at some swept width. */
export function presentSelectors(store: SnapshotStore): string[] {
    return store.selectors.filter((selector) =>
        [...store.snapshots.values()].some((snapshot) => (snapshot.elements.get(selector)?.length ?? 0) > 0),
    );
}

/**
 * The contract's widths. `rjs verify` checks a baseline only at widths it
 * measures, so every pinned width must be there; the rest comes from a
 * multi-width sweep, else from the configured widths — never from a quick
 * check, which measured one width only.
 */
export function contractWidths(input: { pins: RecordedBaseline[]; swept?: number[]; configured: number[] }): number[] {
    const widths = new Set(input.swept && input.swept.length > 1 ? input.swept : input.configured);
    for (const pin of input.pins) for (const [w] of pin.curve) widths.add(w);
    return [...widths].sort((a, b) => a - b);
}

const INTERACTIVE = ['button', 'a[href]', 'input', 'select'];

/** Devtool state → contract JSON, ready for `rjs verify` in CI. */
export function buildRecordedContract(state: RecorderState): DesignContract {
    const rules: ContractRule[] = [];
    if (state.noOverflow !== false) {
        rules.push({ assert: 'noOverflow', args: {}, description: 'nothing bleeds out of the viewport (recorded in devtool)' });
    }
    if (state.touchMin !== undefined) {
        const candidates = state.touchSelectors ?? INTERACTIVE;
        const onPage = state.present ? candidates.filter((s) => state.present!.includes(s)) : candidates;
        for (const selector of onPage) {
            rules.push({
                assert: 'touchTarget',
                args: { selector, min: state.touchMin },
                description: `touch targets ≥ ${state.touchMin}px (recorded in devtool)`,
            });
        }
    }

    return {
        ...(state.name ? { name: state.name } : {}),
        version: 1,
        viewport: { widths: [...state.widths].sort((a, b) => a - b) },
        rules,
        ...(state.baselines.length > 0
            ? {
                  baselines: state.baselines.map((b) => ({
                      selector: b.selector,
                      prop: b.prop,
                      curve: [...b.curve].sort((x, y) => x[0] - y[0]),
                  })),
              }
            : {}),
    };
}
