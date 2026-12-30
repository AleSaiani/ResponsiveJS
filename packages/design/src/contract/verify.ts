/**
 * verifyContract — execute a design contract against measurements.
 *
 * Pipeline: parse/resolve → expand design-system profile → scope each rule to
 * its width range (memoized sub-stores) → one Asserter per rule (trivial
 * violation→rule attribution, clean severity override) → score checks →
 * baseline comparisons → ContractReport.
 */

import type { Page } from '@playwright/test';
import type { SnapshotStore, Violation } from '@responsivejs/core/types';
import { StoreQuery } from '@responsivejs/core/snapshot';
import {
    parseContract,
    resolveAliases,
    inRange,
    type DesignContract,
    type ContractRule,
    type ContractReport,
    type ContractViolation,
    type RuleResult,
    type ScoreCheckResult,
    type BaselineResult,
    type AestheticMetricName,
    type ConstraintName,
    type Severity,
} from '@responsivejs/contract';
import { Asserter } from '../constraints/index.js';
import { scoreFromStore, scoreSubtree } from '../score/index.js';
import { compileRule } from './dispatch.js';
import { attachOwnership, selectorsWithoutElements } from '../analyze/core.js';
import { PlaywrightSource } from '../source/playwright.js';
import { normalizeContract, ruleSelectors } from './normalize.js';
import { sweepContract } from './plan.js';

// ─── severity and targets of authored rules ─────────────────────────────

/**
 * Grades a constraint assigns on purpose, kept even when the author wrote
 * the rule without a severity. Every other violation of an authored rule is
 * an error: the author wrote the rule to gate on it.
 */
const GRADED_SEVERITIES: Partial<Record<ConstraintName, ReadonlySet<Severity>>> = {
    // overflow inside a scroll or clip container scrolls; it does not bleed the page
    noOverflow: new Set<Severity>(['warning']),
    // only the resting state is measurable; :focus-visible needs interaction
    focusVisible: new Set<Severity>(['info']),
};

function effectiveSeverity(rule: ContractRule, violation: Violation, authored: boolean): Severity {
    if (rule.severity) return rule.severity;
    const native = violation.severity ?? 'error';
    if (!authored) return native;
    return GRADED_SEVERITIES[rule.assert]?.has(native) ? native : 'error';
}

/** Constraints satisfied by the absence of their target. */
const ABSENCE_IS_PASS: ReadonlySet<ConstraintName> = new Set<ConstraintName>(['hidden']);

// ─── range-scoped sub-stores ────────────────────────────────────────────

function subStore(store: SnapshotStore, range: ContractRule['when'], cache: Map<string, SnapshotStore>): SnapshotStore {
    if (!range) return store;
    const key = `${range.min ?? ''}|${range.max ?? ''}`;
    let scoped = cache.get(key);
    if (!scoped) {
        const widths = store.widths.filter((w) => inRange(w, range));
        scoped = {
            widths,
            selectors: store.selectors,
            snapshots: new Map(widths.map((w) => [w, store.snapshots.get(w)!])),
        };
        cache.set(key, scoped);
    }
    return scoped;
}

// ─── verify ─────────────────────────────────────────────────────────────

export function verifyContract(contract: DesignContract | object, store: SnapshotStore): ContractReport;
export function verifyContract(
    contract: DesignContract | object,
    page: Page,
    opts?: { height?: number },
): Promise<ContractReport>;
export function verifyContract(
    contract: DesignContract | object,
    target: SnapshotStore | Page,
    opts: { height?: number } = {},
): ContractReport | Promise<ContractReport> {
    if (isStore(target)) return verifyStore(contract, target);
    return sweepAndVerify(contract, target, opts);
}

function isStore(target: SnapshotStore | Page): target is SnapshotStore {
    return typeof target === 'object' && target !== null && 'snapshots' in target && 'widths' in target;
}

function verifyStore(input: DesignContract | object, store: SnapshotStore): ContractReport {
    const { parsed, rules, authored } = normalizeContract(input);
    const cache = new Map<string, SnapshotStore>();

    const ruleResults: RuleResult[] = [];
    const allViolations: ContractViolation[] = [];
    let totalChecks = 0;
    // Diagnostics about missing measurements are violations, not executed checks.
    let failedChecks = 0;

    for (const rule of rules) {
        const scoped = subStore(store, rule.when, cache);
        if (scoped.widths.length === 0) {
            ruleResults.push({ ruleId: rule.id!, assert: rule.assert, when: rule.when, pass: true, skipped: true, checks: 0, violations: [] });
            continue;
        }

        const isAuthored = authored.has(rule);
        // A rule the author wrote about an element the sweep never found
        // validated nothing — usually a typo in the selector. Never a pass.
        if (isAuthored && !ABSENCE_IS_PASS.has(rule.assert)) {
            const missing = selectorsWithoutElements(scoped, ruleSelectors(rule));
            if (missing.length > 0) {
                const violation: ContractViolation = {
                    rule: 'contract.noTargets',
                    element: missing.join(', '),
                    detail:
                        `${rule.assert}: no element matched ${missing.map((s) => `'${s}'`).join(', ')} at any measured width` +
                        `${rule.when ? ' in range' : ''} — the rule validated nothing (a typo in the selector, or the element is not on this page).`,
                    severity: rule.severity ?? 'error',
                    ruleId: rule.id!,
                    ...(rule.description ? { ruleDescription: rule.description } : {}),
                };
                allViolations.push(violation);
                ruleResults.push({ ruleId: rule.id!, assert: rule.assert, when: rule.when, pass: false, checks: 0, violations: [violation] });
                continue;
            }
        }

        const asserter = new Asserter(scoped);
        compileRule(asserter, rule);
        const report = asserter.report();
        totalChecks += report.total;
        failedChecks += report.failed;

        // Its targets exist, yet the rule had nothing to measure (breakpointSafe
        // with no swept width around its breakpoint, a minSize on inline boxes):
        // the same "validated nothing" as a selector that matched nothing.
        if (isAuthored && !ABSENCE_IS_PASS.has(rule.assert) && report.total === 0) {
            const violation: ContractViolation = {
                rule: 'contract.noTargets',
                element: ruleSelectors(rule).join(', ') || 'page',
                detail:
                    `${rule.assert}: the rule checked nothing at the measured widths${rule.when ? ' in range' : ''} ` +
                    `(${scoped.widths.join(', ')}px) — sweep the widths it needs, or drop the rule.`,
                severity: rule.severity ?? 'error',
                ruleId: rule.id!,
                ...(rule.description ? { ruleDescription: rule.description } : {}),
            };
            allViolations.push(violation);
            ruleResults.push({ ruleId: rule.id!, assert: rule.assert, when: rule.when, pass: false, checks: 0, violations: [violation] });
            continue;
        }

        const violations: ContractViolation[] = report.violations.map((v) => ({
            ...v,
            severity: effectiveSeverity(rule, v, isAuthored),
            ruleId: rule.id!,
            ...(rule.description ? { ruleDescription: rule.description } : {}),
        }));
        allViolations.push(...violations);
        ruleResults.push({
            ruleId: rule.id!,
            assert: rule.assert,
            when: rule.when,
            pass: violations.length === 0,
            checks: report.total,
            violations,
        });
    }

    // ─── score requirements ─────────────────────────────────────────────
    const scoreResults: ScoreCheckResult[] = [];
    (parsed.score ?? []).forEach((req, n) => {
        const scoped = subStore(store, req.when, cache);
        if (scoped.widths.length === 0) return;
        const result = req.scope ? scoreSubtree(scoped, req.scope) : scoreFromStore(scoped);

        if (req.scope && !result.perWidth.size) {
            allViolations.push({
                rule: 'contract.noTargets',
                ruleId: `score-${n + 1}`,
                element: req.scope,
                severity: 'error',
                detail: `No score could be measured for '${req.scope}' at ${scoped.widths.join(', ')}px. Check the scope selector.`,
            });
            return;
        }

        const checks: [AestheticMetricName, number][] = [];
        if (req.min !== undefined) checks.push(['overall', req.min]);
        for (const [metric, min] of Object.entries(req.metrics ?? {})) {
            checks.push([metric as AestheticMetricName, min!]);
        }

        for (const [metric, min] of checks) {
            const evaluate = (actual: number, width?: number): void => {
                totalChecks++;
                const pass = actual >= min;
                scoreResults.push({ scope: req.scope, metric, width, min, actual, pass });
                if (!pass) {
                    failedChecks++;
                    allViolations.push({
                        rule: `score.${metric}`,
                        element: req.scope ?? 'page',
                        ...(width !== undefined ? { width } : {}),
                        detail: `${metric} ${actual.toFixed(3)} < required ${min}${width === undefined ? ' (average)' : ''}`,
                        severity: 'error',
                        ruleId: `score-${n + 1}`,
                    });
                }
            };
            if (req.when) {
                for (const [w, score] of result.perWidth) evaluate(score[metric], w);
            } else {
                evaluate(result.average[metric]);
            }
        }
    });

    // ─── baselines ──────────────────────────────────────────────────────
    const baselineResults: BaselineResult[] = [];
    for (const spec of parsed.baselines ?? []) {
        if (!spec.curve || spec.curve.length === 0) {
            baselineResults.push({ selector: spec.selector, prop: spec.prop, pass: true, unrecorded: true, deviations: [] });
            continue;
        }
        const measured = measureCurve(store, spec.selector, spec.prop);
        const { px, percent } = spec.tolerance ?? {};
        const deviations: BaselineResult['deviations'] = [];

        for (const [width, expected] of spec.curve) {
            totalChecks++;
            const actual = measured.get(width);
            if (actual === undefined) {
                deviations.push({ width, expected, actual: NaN, delta: NaN });
                continue;
            }
            const delta = Math.abs(actual - expected);
            // An empty tolerance or undefined relative error uses the default 2px.
            const limit = px ?? (percent === undefined || expected === 0 ? 2 : undefined);
            const pxFail = limit !== undefined && delta > limit;
            const pctFail = percent !== undefined && expected !== 0 && (delta / Math.abs(expected)) * 100 > percent;
            if (pxFail || pctFail) deviations.push({ width, expected, actual, delta });
        }

        failedChecks += deviations.length;
        const pass = deviations.length === 0;
        baselineResults.push({ selector: spec.selector, prop: spec.prop, pass, deviations });
        if (!pass) {
            for (const d of deviations) {
                allViolations.push({
                    rule: 'baseline',
                    element: spec.selector,
                    width: d.width,
                    detail: Number.isNaN(d.actual)
                        ? `${spec.prop}: no measurement at recorded width ${d.width}`
                        : `${spec.prop}: expected ${d.expected}, measured ${d.actual} (Δ${Math.round(d.delta * 100) / 100})`,
                    severity: 'error',
                    ruleId: `baseline-${spec.selector}-${spec.prop}`,
                });
            }
        }
    }

    // A contract that performed ZERO checks validated nothing — never a
    // silent pass (a store without the rules' targets, or a fully-skipped
    // rule set, must surface loudly).
    if (totalChecks === 0) {
        allViolations.push({
            rule: 'contract.noChecks',
            element: 'contract',
            detail:
                'no rule performed any check — nothing was validated. ' +
                'Check selectors and width ranges, add a rule or record the pending baselines.',
            severity: 'error',
            ruleId: 'contract-no-checks',
        });
    }

    attachOwnership(allViolations, store.manifest);
    return {
        formatVersion: 1,
        contract: { name: parsed.name, version: parsed.version },
        // The store knows how it was swept; a hand-built one falls back on the contract.
        axis: store.axis ?? (parsed.container ? 'container' : 'viewport'),
        pass: allViolations.every((v) => (v.severity ?? 'error') !== 'error'),
        clean: allViolations.every((v) => v.severity === 'info'),
        total: totalChecks,
        passed: totalChecks - failedChecks,
        failed: failedChecks,
        rules: ruleResults,
        violations: allViolations,
        ...(scoreResults.length > 0 ? { score: scoreResults } : {}),
        ...(baselineResults.length > 0 ? { baselines: baselineResults } : {}),
    };
}

function measureCurve(store: SnapshotStore, selector: string, prop: 'width' | 'height' | 'x' | 'y' | 'fontSize'): Map<number, number> {
    return new StoreQuery(store).curve(selector, prop);
}

// ─── record ─────────────────────────────────────────────────────────────

/**
 * Fill baselines[].curve from measurements — the "record then assert" flow.
 * Only the curves change: the rest is the author's contract as written
 * ($aliases included). A baseline whose selector matched nothing gets an
 * empty curve; the caller decides that is a failure (rjs record exits 1).
 */
export function recordBaseline(contract: DesignContract | object, store: SnapshotStore): DesignContract {
    const parsed = parseContract(contract);
    const resolved = resolveAliases(parsed).baselines ?? [];
    return {
        ...parsed,
        baselines: (parsed.baselines ?? []).map((spec, i) => ({
            ...spec,
            curve: [...measureCurve(store, resolved[i].selector, spec.prop)].sort((a, b) => a[0] - b[0]),
        })),
    };
}

// ─── page overload: derive the sweep from the contract itself ───────────

async function sweepAndVerify(input: DesignContract | object, page: Page, opts: { height?: number }): Promise<ContractReport> {
    const store = await sweepContract(new PlaywrightSource(page), input, { height: opts.height });
    return verifyStore(input, store);
}
