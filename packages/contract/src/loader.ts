/**
 * Zero-dependency, registry-driven contract validator. Errors carry a JSON
 * path, a message, and — where possible — a did-you-mean suggestion, because
 * "helpful errors" is a tested requirement, not a hope.
 */

import { CONSTRAINT_REGISTRY, CONSTRAINT_NAMES, AESTHETIC_METRIC_NAMES, isConstraintName, type ParamSpec } from './registry.js';
import type { DesignContract } from './types.js';

export interface ContractIssue {
    path: string;
    message: string;
    suggestion?: string;
}

const TOP_LEVEL_FIELDS = new Set([
    '$schema',
    'version',
    'name',
    'description',
    'viewport',
    'container',
    'selectors',
    'designSystem',
    'rules',
    'score',
    'baselines',
]);

const RULE_FIELDS = new Set(['id', 'assert', 'args', 'when', 'severity', 'description']);
const SEVERITIES = new Set(['error', 'warning', 'info']);
const BASELINE_PROPS = new Set(['width', 'height', 'x', 'y', 'fontSize']);

// ─── did-you-mean ───────────────────────────────────────────────────────

function levenshtein(a: string, b: string): number {
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
    for (let j = 0; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            dp[i][j] = Math.min(
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
                dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
            );
        }
    }
    return dp[a.length][b.length];
}

function didYouMean(input: string, candidates: readonly string[]): string | undefined {
    let best: string | undefined;
    let bestDist = Infinity;
    for (const c of candidates) {
        const d = levenshtein(input.toLowerCase(), c.toLowerCase());
        if (d < bestDist) {
            bestDist = d;
            best = c;
        }
    }
    return bestDist <= Math.max(2, Math.floor(input.length / 3)) ? `did you mean '${best}'?` : undefined;
}

// ─── validation ─────────────────────────────────────────────────────────

function checkRange(range: unknown, path: string, issues: ContractIssue[]): void {
    if (typeof range !== 'object' || range === null) {
        issues.push({ path, message: 'when must be an object { min?, max? }' });
        return;
    }
    const r = range as { min?: unknown; max?: unknown };
    for (const key of Object.keys(r)) {
        if (key !== 'min' && key !== 'max') issues.push({ path: `${path}.${key}`, message: `unknown field '${key}'` });
    }
    if (r.min !== undefined && typeof r.min !== 'number') issues.push({ path: `${path}.min`, message: 'min must be a number' });
    if (r.max !== undefined && typeof r.max !== 'number') issues.push({ path: `${path}.max`, message: 'max must be a number' });
    if (typeof r.min === 'number' && typeof r.max === 'number' && r.min > r.max) {
        issues.push({ path, message: `min (${r.min}) > max (${r.max})` });
    }
}

function unknownKeys(obj: Record<string, unknown>, known: readonly string[], path: string, issues: ContractIssue[]): void {
    for (const key of Object.keys(obj)) {
        if (!known.includes(key)) {
            issues.push({ path: `${path}.${key}`, message: `unknown field '${key}'`, suggestion: didYouMean(key, known) });
        }
    }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const SWEEP_FIELDS = ['widths', 'from', 'to', 'step', 'height'];

const isUnit = (n: unknown): boolean => typeof n === 'number' && n >= 0 && n <= 1;

/** A selector field outside rule args (score scope, baseline selector): aliases must resolve. */
function checkSelectorRef(value: unknown, path: string, aliases: Set<string>, issues: ContractIssue[]): void {
    if (typeof value !== 'string' || value === '') {
        issues.push({ path, message: 'expected a non-empty selector string' });
    } else if (value.startsWith('$') && !aliases.has(value.slice(1))) {
        issues.push({ path, message: `unresolved alias '${value}'` });
    }
}

/** viewport / container: the sweep spec. A bad one loops forever or sweeps nothing. */
function checkSweep(value: unknown, path: 'viewport' | 'container', issues: ContractIssue[]): void {
    if (!isPlainObject(value)) {
        issues.push({ path, message: `${path} must be an object` });
        return;
    }
    unknownKeys(value, path === 'container' ? ['harness', ...SWEEP_FIELDS] : SWEEP_FIELDS, path, issues);
    if (path === 'container' && (typeof value.harness !== 'string' || value.harness === '')) {
        issues.push({ path: `${path}.harness`, message: 'harness is required: the selector of the wrapper to resize' });
    }
    if (value.widths !== undefined) {
        const w = value.widths;
        if (!Array.isArray(w) || w.length === 0 || w.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n <= 0)) {
            issues.push({ path: `${path}.widths`, message: 'widths must be a non-empty array of positive numbers' });
        }
    }
    for (const key of ['from', 'to', 'height'] as const) {
        const n = value[key];
        if (n !== undefined && (typeof n !== 'number' || !Number.isFinite(n) || n <= 0)) {
            issues.push({ path: `${path}.${key}`, message: `${key} must be a positive number` });
        }
    }
    if (value.step !== undefined && (typeof value.step !== 'number' || !Number.isFinite(value.step) || value.step <= 0)) {
        issues.push({ path: `${path}.step`, message: 'step must be a number > 0' });
    }
    if ((value.from === undefined) !== (value.to === undefined)) {
        issues.push({ path, message: 'from and to go together' });
    }
    if (typeof value.from === 'number' && typeof value.to === 'number' && value.from > value.to) {
        issues.push({ path, message: `from (${value.from}) > to (${value.to})` });
    }
}

function checkParam(
    value: unknown,
    spec: ParamSpec,
    path: string,
    aliases: Set<string>,
    issues: ContractIssue[],
): void {
    switch (spec.type) {
        case 'selector':
        case 'string':
            if (typeof value !== 'string') {
                issues.push({ path, message: `expected a string, got ${typeof value}` });
            } else if (spec.type === 'selector' && value.startsWith('$') && !aliases.has(value.slice(1))) {
                issues.push({
                    path,
                    message: `unresolved alias '${value}'`,
                    suggestion:
                        aliases.size > 0
                            ? `known aliases: ${[...aliases].map((a) => '$' + a).join(', ')}`
                            : 'define it under top-level `selectors`',
                });
            }
            break;
        case 'number':
            if (typeof value !== 'number' || !Number.isFinite(value)) {
                issues.push({ path, message: `expected a finite number, got ${JSON.stringify(value)}` });
            }
            break;
        case 'enum':
            if (typeof value !== 'string' || !spec.enum!.includes(value)) {
                issues.push({
                    path,
                    message: `expected one of ${spec.enum!.join(' | ')}, got ${JSON.stringify(value)}`,
                    suggestion: typeof value === 'string' ? didYouMean(value, spec.enum!) : undefined,
                });
            }
            break;
        case 'selectorArray':
            if (!Array.isArray(value) || value.length === 0 || value.some((v) => typeof v !== 'string')) {
                issues.push({ path, message: 'expected a non-empty array of selectors' });
            } else {
                value.forEach((v: string, i: number) => {
                    if (v.startsWith('$') && !aliases.has(v.slice(1))) {
                        issues.push({ path: `${path}[${i}]`, message: `unresolved alias '${v}'` });
                    }
                });
            }
            break;
        case 'numberArray':
            if (!Array.isArray(value) || value.length === 0 || value.some((v) => typeof v !== 'number')) {
                issues.push({ path, message: 'expected a non-empty array of numbers' });
            }
            break;
        case 'object': {
            if (typeof value !== 'object' || value === null) {
                issues.push({ path, message: 'expected an object' });
                break;
            }
            const obj = value as Record<string, unknown>;
            for (const [field, fieldSpec] of Object.entries(spec.shape ?? {})) {
                if (fieldSpec.required && obj[field] === undefined) {
                    issues.push({ path: `${path}.${field}`, message: 'required field missing' });
                } else if (obj[field] !== undefined && typeof obj[field] !== 'number') {
                    issues.push({ path: `${path}.${field}`, message: 'must be a number' });
                }
            }
            for (const field of Object.keys(obj)) {
                if (!(field in (spec.shape ?? {}))) {
                    issues.push({
                        path: `${path}.${field}`,
                        message: `unknown field '${field}'`,
                        suggestion: didYouMean(field, Object.keys(spec.shape ?? {})),
                    });
                }
            }
            break;
        }
    }
}

function checkRule(rule: unknown, index: number, aliases: Set<string>, seenIds: Set<string>, issues: ContractIssue[]): void {
    const path = `rules[${index}]`;
    if (typeof rule !== 'object' || rule === null) {
        issues.push({ path, message: 'rule must be an object' });
        return;
    }
    const r = rule as Record<string, unknown>;

    for (const key of Object.keys(r)) {
        if (!RULE_FIELDS.has(key)) {
            issues.push({ path: `${path}.${key}`, message: `unknown field '${key}'`, suggestion: didYouMean(key, [...RULE_FIELDS]) });
        }
    }

    if (typeof r.assert !== 'string') {
        issues.push({ path: `${path}.assert`, message: 'assert is required and must be a constraint name' });
        return;
    }
    if (!isConstraintName(r.assert)) {
        issues.push({
            path: `${path}.assert`,
            message: `unknown constraint '${r.assert}'`,
            suggestion: didYouMean(r.assert, CONSTRAINT_NAMES),
        });
        return;
    }

    if (r.id !== undefined) {
        if (typeof r.id !== 'string' || r.id === '') {
            issues.push({ path: `${path}.id`, message: 'id must be a non-empty string' });
        } else if (seenIds.has(r.id)) {
            issues.push({ path: `${path}.id`, message: `duplicate rule id '${r.id}'` });
        } else {
            seenIds.add(r.id);
        }
    }

    if (r.severity !== undefined && !SEVERITIES.has(r.severity as string)) {
        issues.push({ path: `${path}.severity`, message: `severity must be error | warning | info` });
    }
    if (r.when !== undefined) checkRange(r.when, `${path}.when`, issues);
    if (r.description !== undefined && typeof r.description !== 'string') {
        issues.push({ path: `${path}.description`, message: 'description must be a string' });
    }

    const spec = CONSTRAINT_REGISTRY[r.assert];
    const args = (r.args === undefined ? {} : r.args) as Record<string, unknown>;
    if (!isPlainObject(args)) {
        issues.push({ path: `${path}.args`, message: 'args must be a named object { param: value } (not an array, not null)' });
        return;
    }
    for (const [name, paramSpec] of Object.entries(spec.params)) {
        if (paramSpec.required && args[name] === undefined) {
            issues.push({ path: `${path}.args.${name}`, message: `required arg missing (${paramSpec.doc ?? paramSpec.type})` });
        } else if (args[name] !== undefined) {
            checkParam(args[name], paramSpec, `${path}.args.${name}`, aliases, issues);
        }
    }
    for (const name of Object.keys(args)) {
        if (!(name in spec.params)) {
            issues.push({
                path: `${path}.args.${name}`,
                message: `unknown arg '${name}' for ${r.assert}`,
                suggestion: didYouMean(name, Object.keys(spec.params)),
            });
        }
    }
}

export function validateContract(
    input: unknown,
): { contract: DesignContract; issues: [] } | { contract: null; issues: ContractIssue[] } {
    const issues: ContractIssue[] = [];

    if (typeof input !== 'object' || input === null) {
        return { contract: null, issues: [{ path: '', message: 'contract must be an object' }] };
    }
    const c = input as Record<string, unknown>;

    for (const key of Object.keys(c)) {
        if (!TOP_LEVEL_FIELDS.has(key)) {
            issues.push({ path: key, message: `unknown field '${key}'`, suggestion: didYouMean(key, [...TOP_LEVEL_FIELDS]) });
        }
    }

    if (c.version !== 1) {
        issues.push({
            path: 'version',
            message: `unsupported version ${JSON.stringify(c.version)} — this loader understands version 1`,
            suggestion: 'upgrade @responsivejs/contract if the contract is newer',
        });
    }

    for (const key of ['name', 'description'] as const) {
        if (c[key] !== undefined && typeof c[key] !== 'string') {
            issues.push({ path: key, message: `${key} must be a string` });
        }
    }

    if (c.viewport !== undefined) checkSweep(c.viewport, 'viewport', issues);
    if (c.container !== undefined) checkSweep(c.container, 'container', issues);
    if (c.viewport !== undefined && c.container !== undefined) {
        issues.push({
            path: 'container',
            message: 'a contract sweeps one axis: `viewport` (the page) or `container` (a component harness), not both',
            suggestion: 'split it into a page contract and a component contract',
        });
    }

    if (c.selectors !== undefined) {
        if (!isPlainObject(c.selectors)) {
            issues.push({ path: 'selectors', message: 'selectors must be an object { alias: "css selector" }' });
        } else {
            for (const [alias, sel] of Object.entries(c.selectors)) {
                if (typeof sel !== 'string' || sel === '') {
                    issues.push({ path: `selectors.${alias}`, message: 'an alias must map to a non-empty selector string' });
                }
            }
        }
    }

    if (c.designSystem !== undefined) {
        if (!isPlainObject(c.designSystem)) {
            issues.push({ path: 'designSystem', message: 'designSystem must be an object { profile, selectors? }' });
        } else {
            unknownKeys(c.designSystem, ['profile', 'selectors'], 'designSystem', issues);
            const p = c.designSystem.profile;
            if (typeof p !== 'string' && !isPlainObject(p)) {
                issues.push({ path: 'designSystem.profile', message: 'profile is required: a bundled profile name or a config object' });
            }
            if (c.designSystem.selectors !== undefined && !isPlainObject(c.designSystem.selectors)) {
                issues.push({ path: 'designSystem.selectors', message: 'selectors must be an object' });
            }
        }
    }

    const aliases = new Set<string>(isPlainObject(c.selectors) ? Object.keys(c.selectors) : []);

    if (!Array.isArray(c.rules)) {
        issues.push({ path: 'rules', message: 'rules must be an array' });
    } else {
        const seenIds = new Set<string>();
        c.rules.forEach((rule, i) => checkRule(rule, i, aliases, seenIds, issues));
    }

    if (c.score !== undefined && !Array.isArray(c.score)) {
        issues.push({ path: 'score', message: 'score must be an array of requirements' });
    }
    if (Array.isArray(c.score)) {
        c.score.forEach((req, i) => {
            const path = `score[${i}]`;
            if (!isPlainObject(req)) {
                issues.push({ path, message: 'a score requirement must be an object' });
                return;
            }
            unknownKeys(req, ['scope', 'min', 'metrics', 'when'], path, issues);
            if (req.when !== undefined) checkRange(req.when, `${path}.when`, issues);
            if (req.scope !== undefined) checkSelectorRef(req.scope, `${path}.scope`, aliases, issues);
            if (req.min !== undefined && !isUnit(req.min)) {
                issues.push({ path: `${path}.min`, message: 'min must be a number 0..1' });
            }
            if (req.metrics !== undefined) {
                if (!isPlainObject(req.metrics)) {
                    issues.push({ path: `${path}.metrics`, message: 'metrics must be an object { metric: min }' });
                } else {
                    for (const [metric, min] of Object.entries(req.metrics)) {
                        if (!(AESTHETIC_METRIC_NAMES as readonly string[]).includes(metric)) {
                            issues.push({
                                path: `${path}.metrics.${metric}`,
                                message: `unknown metric '${metric}'`,
                                suggestion: didYouMean(metric, AESTHETIC_METRIC_NAMES),
                            });
                        } else if (!isUnit(min)) {
                            issues.push({ path: `${path}.metrics.${metric}`, message: 'a metric minimum must be a number 0..1' });
                        }
                    }
                }
            }
        });
    }

    if (c.baselines !== undefined && !Array.isArray(c.baselines)) {
        issues.push({ path: 'baselines', message: 'baselines must be an array' });
    }
    if (Array.isArray(c.baselines)) {
        c.baselines.forEach((b, i) => {
            if (!isPlainObject(b)) {
                issues.push({ path: `baselines[${i}]`, message: 'a baseline must be an object { selector, prop }' });
                return;
            }
            const bl = b;
            unknownKeys(bl, ['selector', 'prop', 'curve', 'tolerance'], `baselines[${i}]`, issues);
            if (typeof bl.selector !== 'string') issues.push({ path: `baselines[${i}].selector`, message: 'selector required' });
            else checkSelectorRef(bl.selector, `baselines[${i}].selector`, aliases, issues);
            if (bl.curve !== undefined) {
                const ok =
                    Array.isArray(bl.curve) &&
                    bl.curve.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n)));
                if (!ok) issues.push({ path: `baselines[${i}].curve`, message: 'curve must be an array of [width, value] number pairs' });
            }
            if (bl.tolerance !== undefined) {
                if (!isPlainObject(bl.tolerance)) {
                    issues.push({ path: `baselines[${i}].tolerance`, message: 'tolerance must be an object { px?, percent? }' });
                } else {
                    unknownKeys(bl.tolerance, ['px', 'percent'], `baselines[${i}].tolerance`, issues);
                    for (const key of ['px', 'percent'] as const) {
                        const t = bl.tolerance[key];
                        if (t !== undefined && (typeof t !== 'number' || !Number.isFinite(t) || t < 0)) {
                            issues.push({ path: `baselines[${i}].tolerance.${key}`, message: `${key} must be a number >= 0` });
                        }
                    }
                }
            }
            if (!BASELINE_PROPS.has(bl.prop as string)) {
                issues.push({
                    path: `baselines[${i}].prop`,
                    message: `prop must be one of ${[...BASELINE_PROPS].join(' | ')}`,
                    suggestion: typeof bl.prop === 'string' ? didYouMean(bl.prop, [...BASELINE_PROPS]) : undefined,
                });
            }
        });
    }

    if (issues.length > 0) return { contract: null, issues };
    return { contract: c as unknown as DesignContract, issues: [] };
}

export class ContractValidationError extends Error {
    constructor(readonly issues: ContractIssue[]) {
        super(
            'Invalid design contract:\n' +
                issues.map((i) => `  ${i.path || '<root>'}: ${i.message}${i.suggestion ? ` (${i.suggestion})` : ''}`).join('\n'),
        );
        this.name = 'ContractValidationError';
    }
}

/** Parse and validate; throws ContractValidationError with formatted issues. */
export function parseContract(json: string | object): DesignContract {
    const input = typeof json === 'string' ? (JSON.parse(json) as object) : json;
    const result = validateContract(input);
    if (result.contract === null) throw new ContractValidationError(result.issues);
    return result.contract;
}

/** Resolve "$alias" strings in rule args against the contract's selector map. */
export function resolveAliases(contract: DesignContract): DesignContract {
    const map = contract.selectors ?? {};
    const resolve = (v: unknown): unknown => {
        if (typeof v === 'string' && v.startsWith('$')) return map[v.slice(1)] ?? v;
        if (Array.isArray(v)) return v.map(resolve);
        return v;
    };
    return {
        ...contract,
        rules: contract.rules.map((r) => ({
            ...r,
            args: r.args
                ? Object.fromEntries(Object.entries(r.args).map(([k, v]) => [k, resolve(v)]))
                : r.args,
        })),
        score: contract.score?.map((s) => ({ ...s, scope: resolve(s.scope) as string | undefined })),
        baselines: contract.baselines?.map((b) => ({ ...b, selector: resolve(b.selector) as string })),
    };
}
