/// <reference types="chrome" />
/**
 * The page report's view: the HUD verdict, the violations grouped by rule
 * (click → flash the element on the page, ⧉ → open it in Elements), and the
 * diff against the previous sweep.
 */

import type { UnifiedReport } from '@responsivejs/design/browser';
import type { Violation } from '@responsivejs/core/types';
import { evalInPage } from './devtools-io.js';
import { el, fmt } from './cards.js';
import { buildHighlightExpression } from './highlight.js';
import type { SweepDiff } from './diff.js';
import { verdictLabel } from './panel-model.js';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const SEV: Record<string, string> = { error: '#e5484d', warning: '#d9822b', info: '#3b82f6' };

export function renderReport(report: UnifiedReport, status: (text: string) => void): void {
    const s = report.summary;
    $('hud').innerHTML = '';
    const verdict = verdictLabel(report);
    const badge = el('span', verdict.cls, verdict.text);
    const counts = el('span', 'counts', ` ${s.errors}E · ${s.warnings}W · ${s.info}I · ${report.total} checks @ [${report.widths.join(', ')}]px`);
    $('hud').append(badge, counts);
    if (report.scores) {
        const score = el('span', 'score', ` · score ${report.scores.average.overall.toFixed(2)}`);
        score.title = Object.entries(report.scores.average)
            .filter(([k]) => k !== 'overall')
            .map(([k, v]) => `${k}: ${(v as number).toFixed(2)}`)
            .join('\n');
        $('hud').append(score);
    }

    const list = $('violations');
    list.innerHTML = '';
    const byRule = new Map<string, Violation[]>();
    for (const v of report.violations) (byRule.get(v.rule) ?? byRule.set(v.rule, []).get(v.rule)!).push(v);
    for (const [rule, violations] of byRule) {
        const details = document.createElement('details');
        details.open = true;
        const summary = document.createElement('summary');
        summary.textContent = `${rule} (${violations.length})`;
        details.append(summary);
        for (const v of violations.slice(0, 50)) {
            const row = el('div', 'violation');
            row.title = 'click: flash the element on the page';
            const dot = el('span', 'dot', '');
            dot.style.background = SEV[v.severity ?? 'error'];
            const target = el('code', '', v.element ?? v.elements?.join(' + ') ?? '?');
            const toElements = el('a', 'jump', '⧉');
            toElements.title = 'open in the Elements panel';
            toElements.addEventListener('click', (e) => {
                e.stopPropagation();
                openInElements(v.element);
            });
            row.append(dot, target, document.createTextNode(`${v.width !== undefined ? ` @${v.width}px` : ''} — ${v.detail} `), toElements);
            if (v.owner) row.append(el('div', 'owner', `↳ ${v.owner.construct}${v.owner.source ? ` at ${v.owner.source}` : ''}`));
            row.addEventListener('click', () => flashOnPage(v.element, v.rule, status));
            details.append(row);
        }
        list.append(details);
    }
    if (report.total === 0) list.append(el('div', 'hint', 'Nothing measured — none of the page selectors matched an element.'));
    else if (report.violations.length === 0) list.append(el('div', 'clean', 'No violations.'));
}

export function renderDiff(diff: SweepDiff | null): void {
    const box = $('diff');
    box.innerHTML = '';
    if (!diff) return;
    if (diff.changes.length === 0 && diff.appeared.length === 0 && diff.resolved.length === 0) {
        box.append(el('div', 'hint', 'diff vs previous sweep: nothing changed'));
        return;
    }
    box.append(el('h2', '', 'Changed since the previous sweep'));
    for (const key of diff.resolved) box.append(el('div', 'diff-resolved', `✓ resolved: ${key.replaceAll('|', ' · ')}`));
    for (const key of diff.appeared) box.append(el('div', 'diff-appeared', `✗ appeared: ${key.replaceAll('|', ' · ')}`));
    for (const c of diff.changes.slice(0, 40)) {
        const elName = c.index > 0 ? `${c.selector}[${c.index}]` : c.selector;
        box.append(el('div', 'diff-change', `${elName} · ${c.prop} @${c.width}px: ${fmt(c.before)} → ${fmt(c.after)}`));
    }
    if (diff.changes.length > 40) box.append(el('div', 'hint', `… and ${diff.changes.length - 40} more value changes`));
}

function openInElements(element: string | undefined): void {
    if (!element) return;
    const selector = element.replace(/\[\d+\]$/, '');
    const index = Number(/\[(\d+)\]$/.exec(element)?.[1] ?? 0);
    void evalInPage(`inspect(document.querySelectorAll(${JSON.stringify(selector)})[${index}])`).catch(() => {});
}

function flashOnPage(element: string | undefined, rule: string, status: (text: string) => void): void {
    if (!element) return;
    const selector = element.replace(/\[\d+\]$/, '');
    const index = Number(/\[(\d+)\]$/.exec(element)?.[1] ?? 0);
    void evalInPage<boolean>(buildHighlightExpression(selector, index, `${rule} · ${element}`))
        .then((found) => {
            if (!found) status(`✗ ${element} not found on the CURRENT page (measured on a previous state?)`);
        })
        .catch(() => {});
}
