/**
 * Reporter: formats constraint violations for humans, CI logs, and LLMs.
 * Plain Report formats are byte-compatible with F0; UnifiedReport adds
 * severity summaries, scores, fixes, and SARIF.
 */

import type { Report, Violation } from '@responsivejs/core/types';
import type { AestheticScore } from '@responsivejs/core/aesthetics';
import type { UnifiedReport } from '../analyze/core.js';

function isUnified(report: Report): report is UnifiedReport {
    return 'summary' in report && 'sources' in report;
}

/**
 * " @320,768px", sorted — or nothing: a violation without a width belongs to the
 * whole run (nothing matched at ANY width), so it carries no "@px".
 */
export function atWidths(widths: (number | undefined)[]): string {
    const real = widths.filter((w): w is number => w !== undefined).sort((a, b) => a - b);
    return real.length > 0 ? ` @${real.join(',')}px` : '';
}

function violationLine(v: Violation): string[] {
    const el = v.element || v.elements?.join(' + ') || '?';
    return [`  [${v.rule}]${atWidths([v.width])} ${el}`, `    ${v.detail}`];
}

/** Format report as a human-readable string */
export function formatConsole(report: Report): string {
    const lines: string[] = [];

    if (!isUnified(report)) {
        if (report.pass) {
            lines.push(`r$ ✓ ${report.passed}/${report.total} constraints passed`);
        } else {
            lines.push(`r$ ✗ ${report.failed}/${report.total} constraints failed`);
            lines.push('');
            for (const v of report.violations) lines.push(...violationLine(v));
        }
        return lines.join('\n');
    }

    for (const trial of report.trials ?? []) {
        lines.push(`  ${trial.verified ? 'verified' : 'rejected'}: ${trial.selector} ${JSON.stringify(trial.styles)} (${trial.resolved.length} resolved, ${trial.introduced.length} introduced)`);
    }
    if (report.adaptive) {
        const { budget, maxGap, transitions } = report.adaptive;
        lines.push(`Adaptive sweep: ${report.widths.length}/${budget} widths, largest gap ${maxGap}px`);
        if (transitions.length) lines.push(`  Layout transitions (px): ${transitions.map((pair) => pair.join('-')).join(', ')}`);
    }
    const { summary } = report;
    lines.push(
        report.pass
            ? `r$ ✓ pass — ${report.passed}/${report.total} checks (${summary.warnings} warnings, ${summary.info} info)`
            : `r$ ✗ fail — ${summary.errors} errors, ${summary.warnings} warnings, ${summary.info} info (${report.total} checks)`,
    );

    if (report.violations.length > 0) {
        lines.push('');
        const byRule = new Map<string, Violation[]>();
        for (const v of report.violations) {
            (byRule.get(v.rule) ?? byRule.set(v.rule, []).get(v.rule)!).push(v);
        }
        for (const [rule, violations] of byRule) {
            // Same element failing at several widths is ONE problem: one line,
            // widths aggregated — real-world pages stay readable.
            const byElement = new Map<string, Violation[]>();
            for (const v of violations) {
                const el = v.element || v.elements?.join(' + ') || '?';
                (byElement.get(el) ?? byElement.set(el, []).get(el)!).push(v);
            }
            lines.push(`  ${rule} (${violations.length} across ${byElement.size} element${byElement.size === 1 ? '' : 's'})`);
            for (const [el, vs] of [...byElement].slice(0, 5)) {
                lines.push(`    ${el}${atWidths([...new Set(vs.map((v) => v.width))])} — ${vs[0].detail}`);
            }
            if (byElement.size > 5) lines.push(`    … and ${byElement.size - 5} more elements`);
        }
    }

    if (report.scores) {
        const s = report.scores.average;
        lines.push('');
        lines.push(`  score: overall ${fmt(s.overall)} (birkhoff ${fmt(s.birkhoff)})`);
        for (const sug of report.scores.suggestions.slice(0, 3)) lines.push(`    ${sug}`);
    }
    if (report.fixes.length > 0) {
        lines.push('');
        lines.push(`  fixes available: ${report.fixes.length}`);
    }

    return lines.join('\n');
}

function fmt(n: number): string {
    return (Math.round(n * 100) / 100).toFixed(2);
}

/** JSON-safe view of a report: Maps become plain records. */
export function toSerializable(report: Report): unknown {
    if (!isUnified(report) || !report.scores) return report;
    const perWidth: Record<string, AestheticScore> = {};
    for (const [w, score] of report.scores.perWidth) perWidth[String(w)] = score;
    return { ...report, scores: { ...report.scores, perWidth } };
}

/** Format report as structured JSON (for LLM consumption) */
export function formatJSON(report: Report): string {
    return JSON.stringify(toSerializable(report), null, 2);
}

/** Format report as a compact summary (for CI logs) */
export function formatCompact(report: Report): string {
    if (isUnified(report)) {
        const { summary } = report;
        const status = report.pass ? 'PASS' : 'FAIL';
        return `r$ ${status} E${summary.errors}/W${summary.warnings}/I${summary.info} (${report.total} checks, ${report.widths.length} widths)`;
    }
    if (report.pass) return `r$ PASS (${report.total} checks)`;
    const uniqueRules = [...new Set(report.violations.map(v => v.rule))];
    const uniqueWidths = [...new Set(report.violations.map(v => v.width))].filter((w) => w !== undefined);
    return `r$ FAIL ${report.failed}/${report.total} — rules: ${uniqueRules.join(',')} — widths: ${uniqueWidths.join(',')}`;
}

// ─── contract reports ───────────────────────────────────────────────────

import type { ContractReport } from '@responsivejs/contract';

/** Human-readable contract report, grouped by rule id with authored intent. */
export function formatContractConsole(report: ContractReport): string {
    const lines: string[] = [];
    const name = report.contract.name ? ` '${report.contract.name}'` : '';
    // Say WHY passed < total when it passes: those checks produced warnings,
    // not errors. A bare "559/568" reads like nine failures.
    const warnings = report.violations.filter((v) => (v.severity ?? 'error') === 'warning').length;
    const infos = report.violations.filter((v) => v.severity === 'info').length;
    const notes = [warnings > 0 ? `${warnings} warnings` : null, infos > 0 ? `${infos} info` : null].filter(Boolean);
    lines.push(
        report.pass
            ? `r$ contract${name} ✓ ${report.passed}/${report.total} checks${notes.length > 0 ? ` (${notes.join(', ')} — no errors)` : ''}`
            : `r$ contract${name} ✗ ${report.violations.length} violations (${report.total} checks)`,
    );

    for (const rule of report.rules) {
        if (rule.skipped) {
            lines.push(`  ~ ${rule.ruleId} (${rule.assert}) — skipped, no widths in range`);
            continue;
        }
        if (rule.pass) continue;
        // A rule that only produced warnings did not fail the gate — saying
        // ✗ for it reads as a failure the exit code does not agree with.
        const hasError = rule.violations.some((v) => (v.severity ?? 'error') === 'error');
        lines.push(`  ${hasError ? '✗' : '~'} ${rule.ruleId} (${rule.assert})${hasError ? '' : ' — warnings only'}`);
        const description = rule.violations[0]?.ruleDescription;
        if (description) lines.push(`    intent: ${description}`);
        for (const v of rule.violations.slice(0, 5)) {
            lines.push(`   ${atWidths([v.width])} ${v.element ?? v.elements?.join(' + ') ?? '?'} — ${v.detail}`);
        }
        if (rule.violations.length > 5) lines.push(`    … and ${rule.violations.length - 5} more`);
    }

    const attributed = new Set(report.rules.map((rule) => rule.ruleId));
    for (const v of report.violations) {
        if (v.rule.startsWith('contract.') && !attributed.has(v.ruleId ?? '')) lines.push(`  \u2717 ${v.rule}: ${v.detail}`);
    }
    for (const s of report.score ?? []) {
        if (!s.pass) {
            lines.push(`  ✗ score.${s.metric}${s.scope ? ` (${s.scope})` : ''}: ${s.actual.toFixed(3)} < ${s.min}`);
        }
    }
    for (const b of report.baselines ?? []) {
        if (b.unrecorded) lines.push(`  ~ baseline ${b.selector}.${b.prop} — not recorded yet`);
        else if (!b.pass) lines.push(`  ✗ baseline ${b.selector}.${b.prop} — ${b.deviations.length} deviations`);
    }

    return lines.join('\n');
}

/** One-line contract summary for CI logs. */
export function formatContractCompact(report: ContractReport): string {
    const name = report.contract.name ?? 'contract';
    if (report.pass) return `r$ ${name} PASS (${report.total} checks)`;
    const failedRules = report.rules.filter((r) => !r.pass && !r.skipped).map((r) => r.ruleId);
    if (!failedRules.length) failedRules.push(...new Set(report.violations.map((v) => v.rule)));
    return `r$ ${name} FAIL ${report.failed}/${report.total} — rules: ${failedRules.join(',')}`;
}

// ─── SARIF 2.1.0 ────────────────────────────────────────────────────────

const SARIF_LEVEL: Record<string, string> = { error: 'error', warning: 'warning', info: 'note' };

interface SarifRule {
    id: string;
    shortDescription?: { text: string };
}

function sarifDoc(rules: SarifRule[], results: unknown[], toolVersion: string): string {
    const sarif = {
        $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
        version: '2.1.0',
        runs: [
            {
                tool: {
                    driver: {
                        name: 'responsivejs-design',
                        informationUri: 'https://github.com/AleSaiani/ResponsiveJS',
                        version: toolVersion,
                        rules,
                    },
                },
                results,
            },
        ],
    };
    return JSON.stringify(sarif, null, 2);
}

export interface SarifOptions {
    /** The version of the tool that ran (the CLI passes its own). */
    toolVersion?: string;
    /**
     * Repository-relative path of the file a result belongs to — the contract,
     * for `verify`. GitHub code scanning marks `physicalLocation` required and
     * annotates that file; without one (a bare `analyze` of a URL, which has
     * no file) results carry only their logical location, the selector.
     */
    artifactUri?: string;
}

function sarifResult(ruleId: string, v: Violation, opts: SarifOptions, messagePrefix = ''): unknown {
    const at = v.width !== undefined ? `@${v.width}px: ` : '';
    return {
        ruleId,
        level: SARIF_LEVEL[v.severity ?? 'error'],
        message: {
            text: `${messagePrefix}${at}${v.detail}${v.suggestion ? ` — ${v.suggestion}` : ''}`,
        },
        locations: [
            {
                ...(opts.artifactUri ? { physicalLocation: { artifactLocation: { uri: opts.artifactUri } } } : {}),
                logicalLocations: [
                    {
                        fullyQualifiedName: v.element ?? v.elements?.join(' + ') ?? 'page',
                    },
                ],
            },
        ],
    };
}

/** Format a unified report as SARIF 2.1.0 (CI/code-scanning ecosystems). */
export function formatSARIF(report: UnifiedReport, opts: SarifOptions = {}): string {
    const ruleIds = [...new Set(report.violations.map((v) => v.rule))];
    return sarifDoc(
        ruleIds.map((id) => ({ id })),
        report.violations.map((v) => sarifResult(v.rule, v, opts)),
        opts.toolVersion ?? '0.0.0',
    );
}

/** Format a contract report as SARIF 2.1.0. Rule ids are the contract's own
 *  rule ids; the authored intent (description) rides as the rule's
 *  shortDescription — code-scanning UIs show WHY the rule exists. */
export function formatContractSARIF(report: ContractReport, opts: SarifOptions = {}): string {
    const rules = new Map<string, SarifRule>();
    for (const v of report.violations) {
        const id = v.ruleId ?? v.rule;
        if (!rules.has(id)) {
            rules.set(id, { id, ...(v.ruleDescription ? { shortDescription: { text: v.ruleDescription } } : {}) });
        }
    }
    const results = report.violations.map((v) =>
        sarifResult(v.ruleId ?? v.rule, v, opts, report.contract.name ? `[${report.contract.name}] ` : ''),
    );
    return sarifDoc([...rules.values()], results, opts.toolVersion ?? '0.0.0');
}
