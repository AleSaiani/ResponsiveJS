import type { Violation } from '@responsivejs/core/types';
import { sweepSource } from '../source/sweep.js';
import { unseenBecause } from '../constraints/visibility.js';
import { difference, worsened } from '../layout-analysis.js';
import { analyze, type AnalyzeOptions } from './index.js';
import type { UnifiedReport } from './core.js';

export interface StyleCandidate {
    selector: string;
    styles: Record<string, string>;
}

export interface FixTrial extends StyleCandidate {
    verified: boolean;
    resolved: Violation[];
    introduced: Violation[];
    lostVisibility: { selector: string; index: number; width: number }[];
    before: number;
    after: number;
}

function candidates(report: UnifiedReport): StyleCandidate[] {
    const proposals = new Map<string, StyleCandidate>();
    for (const v of report.violations) {
        const fix = v.fix;
        if (fix?.kind === 'exact') {
            const styles = v.rule === 'touchTarget'
                ? { 'min-height': fix.value, 'min-width': fix.value }
                : { [fix.property]: fix.value };
            proposals.set(JSON.stringify([fix.selector, styles]), { selector: fix.selector, styles });
        } else if (v.rule === 'noOverflow' && v.element?.endsWith(']') && !v.owner) {
            const selector = v.element.replace(/\[\d+\]$/, '');
            proposals.set(selector, { selector, styles: { 'max-width': '100%', 'box-sizing': 'border-box' } });
        }
    }
    return [...proposals.values()].slice(0, 8);
}

// Serialized into the page. Insert only one CSSOM rule and never interpolate CSS into HTML.
function install(id: string, candidate: StyleCandidate) {
    document.querySelectorAll(candidate.selector);
    const style = document.createElement('style');
    style.id = id;
    document.head.append(style);
    try {
        if (!style.sheet) throw new Error('Temporary stylesheet blocked');
        const index = style.sheet.insertRule('body {}');
        const rule = style.sheet.cssRules[index] as CSSStyleRule;
        rule.selectorText = candidate.selector;
        for (const [property, value] of Object.entries(candidate.styles)) {
            if (!CSS.supports(property, value)) throw new Error('Invalid declaration: ' + property);
            rule.style.setProperty(property, value);
        }
        return true;
    } catch (error) {
        style.remove();
        throw error;
    }
}

/** Trial candidates independently against the already loaded page, preserving the original verdict. */
export async function suggestFixes(opts: AnalyzeOptions, candidate?: StyleCandidate): Promise<UnifiedReport> {
    const { source } = opts;
    if (!source?.evaluate || opts.store) throw new Error('Fix trials need a live source with evaluate');
    if (!opts.selectors?.length) throw new Error('Fix trials need selectors');
    const selectors = opts.selectors;
    const store = await sweepSource(source, { ...opts, selectors });
    const baseline = await analyze({ ...opts, store, adaptive: false });
    if (store.adaptive) baseline.adaptive = store.adaptive;
    baseline.trials = [];
    for (const proposal of candidate ? [candidate] : candidates(baseline)) {
        const entries = Object.entries(proposal.styles);
        if (!opts.selectors?.includes(proposal.selector) || !entries.length || entries.some(([property, value]) =>
            !/^(?:min-|max-)?(?:width|height)$|^(?:box-sizing|padding|margin|font-size|line-height|overflow-wrap|gap)$/.test(property) ||
            !/^(?:\d+(?:\.\d+)?(?:px|%|rem|em|vw|vh)?|auto|border-box|anywhere)$/.test(value))) {
            throw new Error('Expected a measured selector and supported layout declarations');
        }
        const id = 'rjs-trial-' + crypto.randomUUID();
        try {
            await source.evaluate(`(${install.toString()})(${JSON.stringify(id)},${JSON.stringify(proposal)})`);
            const measured = await sweepSource(source, { ...opts, selectors, url: undefined, adaptive: false, widths: baseline.widths });
            const after = await analyze({ ...opts, store: measured, adaptive: false });
            const lostVisibility = [];
            for (const width of store.widths) {
                for (const [selector, elements] of store.snapshots.get(width)!.elements) {
                    const next = measured.snapshots.get(width)!.elements.get(selector);
                    for (const [index, el] of elements.entries()) {
                        if (!unseenBecause(el, width) && (!next?.[index] || unseenBecause(next[index], width))) {
                            lostVisibility.push({ selector, index, width });
                        }
                    }
                }
            }
            const resolved = difference(baseline.violations, after.violations);
            const introduced = [
                ...difference(after.violations, baseline.violations),
                ...worsened(baseline.violations, after.violations),
            ];
            const verified = resolved.length > 0 && !lostVisibility.length && !introduced.length && after.total >= baseline.total &&
                after.sources.a11y === baseline.sources.a11y;
            baseline.trials.push({ ...proposal, verified, resolved, introduced, lostVisibility,
                before: baseline.violations.length, after: after.violations.length });
        } finally {
            await source.evaluate(`document.getElementById(${JSON.stringify(id)})?.remove(); true`);
        }
    }
    return baseline;
}
