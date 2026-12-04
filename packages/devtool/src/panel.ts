/// <reference types="chrome" />
/**
 * The r$ panel — the closed loop, visualized.
 *
 * Page report (full-width sweep, diff vs the previous one), Element
 * f(width) (mouse picker / $0 / selector → every property as a measured
 * curve, arbitrary extras included), Contract (pins → JSON). Settings and
 * pins persist in chrome.storage (pins per page); `live` re-checks the page
 * on DOM mutations. Everything measured via CDP emulation, with automatic
 * iframe-emulation fallback when the debugger is blocked. The decisions
 * live in panel-model.ts, the views in report-view.ts and inspector-view.ts;
 * this file holds the state and wires them to the DOM.
 */

import { analyzeStore, buildCollectExpression, fromWire, type UnifiedReport, type ViewportSnapshotWire } from '@responsivejs/design/browser';
import type { SnapshotStore, Violation } from '@responsivejs/core/types';
import { harnessSweep, PAGE_SELECTORS, type MeasureConfig } from './engine.js';
import { evalInPage, measure, modeNote, selectionProblem } from './devtools-io.js';
import { el } from './cards.js';
import { buildRecordedContract, contractWidths, presentSelectors, type RecordedBaseline } from './recorder.js';
import { parsePropList } from './props.js';
import { SELECTED_ELEMENT_EXPRESSION, type SelectedElement } from './select-element.js';
import { diffSweeps } from './diff.js';
import { WATCH_START_EXPRESSION, WATCH_POLL_EXPRESSION, WATCH_STOP_EXPRESSION } from './watch.js';
import { loadSettings, saveSettings, loadPins, savePins, onPinsChanged, DEFAULT_SETTINGS } from './settings.js';
import { contractName, Ops, PAGE_LOCATION_EXPRESSION, pageKeyOf, parseWidths, type PageLocation } from './panel-model.js';
import { renderReport, renderDiff } from './report-view.js';
import { renderElementProps, waitForPick } from './inspector-view.js';

// ─── state ──────────────────────────────────────────────────────────────

let pageStore: SnapshotStore | null = null;
/** A quick check measured one width; only a sweep stands for the page. */
let pageKind: 'quick' | 'sweep' | null = null;
let report: UnifiedReport | null = null;
let previous: { store: SnapshotStore; violations: Violation[] } | null = null;
let baselines: RecordedBaseline[] = [];
let pageKey = '';
let pageGeneration = 0;
let stopPins: (() => void) | null = null;
let watchTimer: ReturnType<typeof setInterval> | undefined;
let recheckTimer: ReturnType<typeof setTimeout> | undefined;
const ops = new Ops();

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** The configured widths, or null (with the reason in the status line). */
function widths(): number[] | null {
    const { widths: ws, invalid } = parseWidths($<HTMLInputElement>('widths').value || DEFAULT_SETTINGS.widths);
    if (invalid.length > 0 || ws.length === 0) {
        const what = invalid.length > 0 ? `cannot read ${invalid.map((s) => `"${s}"`).join(', ')}` : 'none given';
        status(`✗ widths: ${what} — positive numbers, comma-separated (e.g. 320,768,1280)`);
        return null;
    }
    return ws;
}

function status(text: string): void {
    $('status').textContent = text;
}

/** Turn the debugger's cryptic failures into something actionable. */
function explainCdpError(message: string): string {
    if (message.includes('different extension')) {
        return `${message} — another extension injects frames here; try disabling it on this page`;
    }
    if (message.includes('already attached')) {
        return `${message} — close other debugger sessions (or the yellow bar) and retry`;
    }
    return message;
}

/**
 * Run one measuring operation: refused while another runs, discarded if the
 * page navigates meanwhile. With live on, the mutations the operation itself
 * caused (emulated resizes, our highlight) are drained before it ends.
 */
async function exclusive<T>(name: string, work: () => Promise<T>): Promise<T | undefined> {
    const outcome = await ops.run(name, async () => {
        const value = await work();
        if ($<HTMLInputElement>('live').checked) await evalInPage(WATCH_POLL_EXPRESSION);
        return value;
    });
    if (outcome.status === 'busy') {
        status(`✗ ${outcome.running} is still running — wait for it to finish`);
        return undefined;
    }
    if (outcome.status === 'stale') {
        status('the page navigated during the measurement — its results were discarded; measure again');
        return undefined;
    }
    return outcome.value;
}

// ─── tabs ───────────────────────────────────────────────────────────────

function showTab(name: string): void {
    for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs button')) {
        b.classList.toggle('active', b.dataset.tab === name);
    }
    for (const s of document.querySelectorAll('section')) {
        s.classList.toggle('active', s.id === `tab-${name}`);
    }
}

// ─── page report ────────────────────────────────────────────────────────

async function quickCheck(auto = false): Promise<void> {
    if (auto && pageKind === 'sweep') {
        // one width must not overwrite a sweep: say it may be stale instead
        status(`the page changed (${new Date().toLocaleTimeString()}) — the sweep above may be out of date; Sweep page to refresh it`);
        return;
    }
    if (!auto) status('measuring at the live viewport…');
    const wire = await exclusive('a quick check', () =>
        evalInPage<ViewportSnapshotWire>(buildCollectExpression({ selectors: PAGE_SELECTORS })),
    );
    if (!wire) return;
    const snap = fromWire(wire);
    pageStore = {
        snapshots: new Map([[snap.width, snap]]),
        widths: [snap.width],
        selectors: PAGE_SELECTORS,
        ...(snap.manifest ? { manifest: snap.manifest } : {}),
    };
    pageKind = 'quick';
    report = analyzeStore(pageStore);
    renderReport(report, status);
    if (!auto) {
        showTab('page');
        status(`live check at ${snap.width}px — Sweep page for every width`);
    } else {
        status(`live re-check at ${snap.width}px (${new Date().toLocaleTimeString()}) — the page changed`);
    }
}

async function sweepPage(): Promise<void> {
    const ws = widths();
    if (!ws) return;
    status(`sweeping ${ws.join(', ')}px (the yellow debugger bar is expected)…`);
    try {
        const outgoing = pageStore && report && pageKind === 'sweep' ? { store: pageStore, violations: report.violations } : null;
        const measured = await exclusive('a sweep', () =>
            measure({ widths: ws, selectors: PAGE_SELECTORS }, () =>
                status('debugger blocked by another extension — iframe emulation (fresh same-origin load)…'),
            ),
        );
        if (!measured) return;
        previous = outgoing;
        pageStore = measured.store;
        pageKind = 'sweep';
        report = analyzeStore(measured.store);
        renderReport(report, status);
        renderDiff(previous ? diffSweeps(previous, { store: measured.store, violations: report.violations }) : null);
        showTab('page');
        status(`swept ${ws.length} widths — now pick an element in the Element tab${modeNote(measured.mode)}`);
    } catch (e) {
        status(`✗ ${explainCdpError(e instanceof Error ? e.message : String(e))}`);
    }
}

// ─── element f(width) — the inspector ───────────────────────────────────

async function pickOnPage(): Promise<void> {
    const selector = await exclusive('the picker', () => waitForPick(status));
    if (!selector) return;
    $<HTMLInputElement>('el-selector').value = selector;
    await inspectElement(selector);
}

async function inspectSelected(): Promise<void> {
    status('reading the selection from the Elements panel…');
    const selected = await evalInPage<SelectedElement>(SELECTED_ELEMENT_EXPRESSION);
    const problem = selectionProblem(selected);
    if (problem || !selected.selector) {
        status(`✗ ${problem}`);
        return;
    }
    $<HTMLInputElement>('el-selector').value = selected.selector;
    await inspectElement(selected.selector);
}

async function inspectElement(selector: string): Promise<void> {
    if (!selector.trim()) {
        status('✗ type a selector or use the Elements selection');
        return;
    }
    const ws = widths();
    if (!ws) return;
    const extraProps = parsePropList($<HTMLInputElement>('el-props').value);
    status(`measuring ${selector} at ${ws.join(', ')}px…`);
    try {
        const cfg: MeasureConfig = { widths: ws, selectors: [selector], extraSelector: selector, extraProps };
        // Component mode: resize THIS element instead of the window — needs
        // only the eval seam, so it works where the debugger cannot attach.
        const asComponent = $<HTMLInputElement>('el-harness').checked;
        const inspection = await exclusive(`measuring ${selector}`, async () =>
            asComponent
                ? { ...(await harnessSweep(evalInPage, selector, cfg)), mode: 'cdp' as const }
                : await measure(cfg, () => status('debugger blocked by another extension — iframe emulation (fresh same-origin load)…')),
        );
        if (!inspection) return;
        renderElementProps($('el-cards'), selector, inspection, (pin) => {
            void addPin(pin);
            status(`pinned ${pin.selector} · ${pin.prop} — see the Contract tab`);
        });
        showTab('element');
        status(
            asComponent
                ? `${selector} measured as a COMPONENT at ${ws.join(', ')}px of its own width`
                : `${selector} measured at ${ws.length} widths — pin the curves worth keeping${modeNote(inspection.mode)}`,
        );
    } catch (e) {
        status(`✗ ${explainCdpError(e instanceof Error ? e.message : String(e))}`);
    }
}

// ─── contract recorder (pins persist per page) ──────────────────────────

async function addPin(pin: RecordedBaseline): Promise<void> {
    baselines.push(pin);
    renderRecorder();
    if (pageKey) await savePins(pageKey, baselines);
}

function renderRecorder(): void {
    const pinned = $('pinned');
    pinned.innerHTML = baselines.length === 0 ? '<div class="hint">nothing pinned yet — pin curves from the Element tab</div>' : '';
    baselines.forEach((b, i) => {
        const row = el('div', 'violation', `${b.selector} · ${b.prop} (${b.curve.length} points)`);
        const del = el('a', 'del', '✕');
        del.addEventListener('click', () => {
            baselines.splice(i, 1);
            renderRecorder();
            if (pageKey) void savePins(pageKey, baselines);
        });
        row.append(del);
        pinned.append(row);
    });
}

function exportContract(): void {
    const swept = pageKind === 'sweep' && pageStore ? pageStore.widths : undefined;
    const configured = swept ? [] : widths();
    if (!configured) return;
    const contract = buildRecordedContract({
        name: contractName(pageKey),
        widths: contractWidths({ pins: baselines, ...(swept ? { swept } : {}), configured }),
        touchMin: $<HTMLInputElement>('rec-touch').checked ? Number($<HTMLInputElement>('rec-touch-min').value) || 24 : undefined,
        ...(pageStore ? { present: presentSelectors(pageStore) } : {}),
        baselines,
    });
    $('contract-out').textContent = JSON.stringify(contract, null, 2);
    status('contract ready — save it and wire `rjs verify` into CI');
}

// ─── live re-check on mutations ─────────────────────────────────────────

async function setLive(on: boolean): Promise<void> {
    clearInterval(watchTimer);
    clearTimeout(recheckTimer);
    if (!on) {
        await evalInPage(WATCH_STOP_EXPRESSION).catch(() => {});
        status('live re-check off');
        return;
    }
    await evalInPage(WATCH_START_EXPRESSION);
    watchTimer = setInterval(() => {
        void evalInPage<boolean>(WATCH_POLL_EXPRESSION)
            .then((dirty) => {
                // a change during our own measurement is our own (emulated widths, the picker)
                if (!dirty || ops.busy) return;
                clearTimeout(recheckTimer);
                recheckTimer = setTimeout(() => void quickCheck(true).catch(() => {}), 400);
            })
            .catch(() => {});
    }, 1000);
    status('live — the page re-checks itself on every DOM change (quick check, live viewport)');
}

// ─── overlay ────────────────────────────────────────────────────────────

async function mountOverlay(): Promise<void> {
    const code = await (await fetch(chrome.runtime.getURL('browser-global.js'))).text();
    await evalInPage(`${code};rjs.mountOverlay();'ok'`);
    status('overlay mounted on the page (bottom-right badge)');
}

// ─── boot ───────────────────────────────────────────────────────────────

/** Load the pins of the page now inspected; a slower, older call loses. */
async function refreshPage(): Promise<void> {
    const generation = ++pageGeneration;
    stopPins?.();
    stopPins = null;
    const loc = await evalInPage<PageLocation>(PAGE_LOCATION_EXPRESSION).catch(() => null);
    const key = loc ? pageKeyOf(loc) : '';
    const pins = key ? await loadPins(key) : [];
    if (generation !== pageGeneration) return;
    pageKey = key;
    baselines = pins;
    renderRecorder();
    if (key) {
        stopPins = onPinsChanged(key, (next) => {
            baselines = next;
            renderRecorder();
        });
    }
}

async function init(): Promise<void> {
    const settings = await loadSettings();
    $<HTMLInputElement>('widths').value = settings.widths;
    $<HTMLInputElement>('el-props').value = settings.extraProps;
    $<HTMLInputElement>('rec-touch-min').value = settings.touchMin;
    $<HTMLInputElement>('live').checked = settings.live;
    await refreshPage();
    if (settings.live) void setLive(true);

    $<HTMLInputElement>('widths').addEventListener('change', (e) => void saveSettings({ widths: (e.target as HTMLInputElement).value }));
    $<HTMLInputElement>('el-props').addEventListener('change', (e) => void saveSettings({ extraProps: (e.target as HTMLInputElement).value }));
    $<HTMLInputElement>('rec-touch-min').addEventListener('change', (e) => void saveSettings({ touchMin: (e.target as HTMLInputElement).value }));
    $<HTMLInputElement>('live').addEventListener('change', (e) => {
        const on = (e.target as HTMLInputElement).checked;
        void saveSettings({ live: on });
        void setLive(on);
    });

    status('ready — Sweep page for the report, or pick an element in the Element tab');
}

for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs button')) {
    b.addEventListener('click', () => showTab(b.dataset.tab!));
}
$('quick').addEventListener('click', () => void quickCheck().catch((e) => status(`✗ ${e.message}`)));
$('sweep').addEventListener('click', () => void sweepPage());
$('overlay').addEventListener('click', () => void mountOverlay().catch((e) => status(`✗ ${e.message}`)));
$('el-pick').addEventListener('click', () => void pickOnPage().catch((e) => status(`✗ ${e.message}`)));
$('el-use').addEventListener('click', () => void inspectSelected().catch((e) => status(`✗ ${e.message}`)));
$('el-go').addEventListener('click', () => void inspectElement($<HTMLInputElement>('el-selector').value));
$<HTMLInputElement>('el-selector').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void inspectElement($<HTMLInputElement>('el-selector').value);
});
$('export').addEventListener('click', () => {
    try {
        exportContract();
    } catch (e) {
        status(`✗ ${e instanceof Error ? e.message : String(e)}`);
    }
});
$('copy').addEventListener('click', () => {
    const text = $('contract-out').textContent ?? '';
    if (text) void navigator.clipboard.writeText(text).then(() => status('contract JSON copied'));
});

// A navigation/reload invalidates every measurement: clear the panel so it
// never shows verdicts about a page that no longer exists, and mark whatever
// is in flight stale. Pins reload for the (possibly new) page; the mutation
// watcher re-installs if live.
chrome.devtools.network.onNavigated.addListener((url) => {
    ops.navigated();
    pageStore = null;
    pageKind = null;
    report = null;
    previous = null;
    $('hud').innerHTML = '';
    $('violations').innerHTML = '';
    $('diff').innerHTML = '';
    $('el-cards').innerHTML = '';
    void refreshPage();
    if ($<HTMLInputElement>('live').checked) void setLive(true);
    status(`page navigated (${url}) — previous measurements cleared, sweep again`);
});

void init();
