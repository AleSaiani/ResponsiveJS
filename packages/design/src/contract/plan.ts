/**
 * The sweep a contract implies, and the one function that performs it.
 * verify and record (CLI and library) all measure through sweepContract(),
 * so they can never measure different things — a component contract resizes
 * its harness for every one of them.
 */

import type { SnapshotStore } from '@responsivejs/core/types';
import { DEFAULT_WIDTHS } from '@responsivejs/core/types';
import type { DesignContract, ContractRule } from '@responsivejs/contract';
import type { MeasurementSource } from '../source/types.js';
import { sweepSource } from '../source/sweep.js';
import { HarnessSource } from '../source/harness.js';
import { normalizeContract, ruleSelectors } from './normalize.js';

/** Sweep targets for GLOBAL rules (noOverflow, breakpointSafe): rules with no
 *  selector args must still measure something — a landmark-ish default set. */
export const GLOBAL_RULE_SELECTORS = [
    'main', 'header', 'footer', 'nav', 'aside', 'section', 'article',
    'h1', 'h2', 'h3', 'p', 'ul', 'table', 'form', 'img',
    'a[href]', 'button', 'input', 'select', 'textarea',
    // the usual suspects for a page that bleeds on a phone: a wide code block,
    // an embed, a video. Leaving them out made noOverflow blind to the most
    // common real-world overflow there is.
    'pre', 'code', 'iframe', 'video',
];

function collectSelectors(rules: ContractRule[], parsed: DesignContract): string[] {
    const selectors = new Set<string>();
    let hasGlobalRule = false;
    for (const rule of rules) {
        const named = ruleSelectors(rule);
        for (const s of named) selectors.add(s);
        if (named.length === 0) hasGlobalRule = true;
    }
    for (const req of parsed.score ?? []) if (req.scope) selectors.add(req.scope);
    for (const spec of parsed.baselines ?? []) selectors.add(spec.selector);
    // A contract of only global rules must not produce an empty sweep — that
    // would "pass" while measuring nothing.
    if (hasGlobalRule || (parsed.score ?? []).length > 0) {
        for (const s of GLOBAL_RULE_SELECTORS) selectors.add(s);
    }
    return [...selectors];
}

function deriveWidths(parsed: DesignContract, rules: ContractRule[]): number[] {
    // Component mode sweeps the harness width; the spec lives under `container`.
    const vp = parsed.container ?? parsed.viewport;
    let widths: number[];
    if (vp?.widths) widths = [...vp.widths];
    else if (vp?.from !== undefined && vp?.to !== undefined) {
        // the loader guarantees step > 0 and from <= to; the guard keeps a
        // hand-built object from looping forever
        const step = vp.step ?? 50;
        if (!(step > 0)) throw new Error(`r$: sweep step must be > 0, got ${step}`);
        widths = [];
        for (let w = vp.from; w <= vp.to; w += step) {
            if (w + step === w) throw new Error('r$: sweep step too small to advance the width');
            widths.push(w);
        }
    } else widths = [...DEFAULT_WIDTHS];

    // breakpointSafe needs bp±1 samples to be meaningful.
    for (const rule of rules) {
        if (rule.assert === 'breakpointSafe' && Array.isArray(rule.args?.breakpoints)) {
            for (const bp of rule.args.breakpoints as number[]) widths.push(bp - 1, bp + 1);
        }
    }
    return [...new Set(widths)].sort((a, b) => a - b);
}

/** The sweep a contract implies: selectors from rule args, widths from viewport (+bp±1). */
export interface ContractSweepPlan {
    selectors: string[];
    widths: number[];
    height?: number;
    /** Component mode: resize THIS wrapper instead of the viewport, and
     *  measure inside it (see HarnessSource). */
    harness?: string;
}

/** Driver-neutral: feed the plan to any MeasurementSource, then verify the store. */
export function contractSweepPlan(input: DesignContract | object): ContractSweepPlan {
    const { parsed, rules } = normalizeContract(input);
    const height = parsed.container?.height ?? parsed.viewport?.height;
    return {
        selectors: collectSelectors(rules, parsed),
        widths: deriveWidths(parsed, rules),
        ...(height !== undefined ? { height } : {}),
        ...(parsed.container ? { harness: parsed.container.harness } : {}),
    };
}

export interface ContractSweepOptions {
    /** Prepare interactive state after each resize. */
    beforeMeasure?: (width: number) => Promise<void>;
    /** Navigate here first. Omit for a page that is already loaded. */
    url?: string;
    /** Override the contract's widths. */
    widths?: number[];
    /** Override the contract's height. */
    height?: number;
}

/**
 * Measure what a contract needs. Page contracts sweep the viewport;
 * component contracts (`container.harness`) resize the harness inside the
 * page and measure relative to it.
 */
export async function sweepContract(
    source: MeasurementSource,
    contract: DesignContract | object,
    opts: ContractSweepOptions = {},
): Promise<SnapshotStore> {
    const plan = contractSweepPlan(contract);
    const widths = opts.widths ?? plan.widths;
    const height = opts.height ?? plan.height;

    if (!plan.harness) {
        return sweepSource(source, { beforeMeasure: opts.beforeMeasure, url: opts.url, selectors: plan.selectors, widths, height });
    }

    if (!source.evaluate) {
        throw new Error(`r$: source '${source.kind}' cannot evaluate in the page — required for component contracts (container.harness)`);
    }
    if (opts.url) {
        if (!source.open) throw new Error(`r$: source '${source.kind}' cannot open URLs — pre-navigate and omit url`);
        await source.open(opts.url);
    }
    const evaluate = source.evaluate.bind(source);
    const harness = new HarnessSource((expression) => evaluate(expression), { harness: plan.harness, height });

    let store: SnapshotStore;
    try {
        store = await sweepSource(harness, { beforeMeasure: opts.beforeMeasure, selectors: plan.selectors, widths });
    } catch (sweepError) {
        // give the harness its size back without hiding why the sweep failed
        try {
            await harness.close();
        } catch (closeError) {
            throw new AggregateError([sweepError, closeError], `r$: harness sweep failed, and restoring '${plan.harness}' failed too`, {
                cause: closeError,
            });
        }
        throw sweepError;
    }
    await harness.close();
    return store;
}
