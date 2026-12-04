/// <reference types="chrome" />
/**
 * The Elements sidebar — f(width) next to Styles. Follows the Elements
 * panel selection: shows the unique selector, and on Measure (or
 * automatically, when auto is on) plots every measurable property of the
 * SELECTED element across the configured widths. Pins land in the same
 * per-page store the panel reads.
 */

import { curveOf } from './engine.js';
import { evalInPage, measure, modeNote, selectionProblem } from './devtools-io.js';
import { curveCard, discreteCard, el } from './cards.js';
import { toTrack, parsePropList } from './props.js';
import { SELECTED_ELEMENT_EXPRESSION, type SelectedElement } from './select-element.js';
import { loadSettings, saveSettings, loadPins, savePins, DEFAULT_SETTINGS } from './settings.js';
import { PAGE_LOCATION_EXPRESSION, pageKeyOf, parseWidths, type PageLocation } from './panel-model.js';

const MEASURABLE = ['fontSize', 'width', 'height', 'x', 'y'] as const;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

let currentSelector: string | null = null;
let measuring = false;

function status(text: string): void {
    $('status').textContent = text;
}

async function refreshSelection(): Promise<void> {
    const selected = await evalInPage<SelectedElement>(SELECTED_ELEMENT_EXPRESSION).catch(() => null);
    const problem = selected ? selectionProblem(selected) : 'the selection could not be read';
    currentSelector = problem ? null : (selected?.selector ?? null);
    $('selector').textContent = selected?.selector ?? '(nothing selected)';
    if (problem) {
        if (selected?.selector) status(`✗ ${problem}`);
    } else if ($<HTMLInputElement>('auto').checked) {
        void measureSelected();
    } else {
        status('press Measure to plot f(width)');
    }
}

async function measureSelected(): Promise<void> {
    if (!currentSelector || measuring) return;
    measuring = true;
    const selector = currentSelector;
    try {
        const settings = await loadSettings();
        const { widths, invalid } = parseWidths(settings.widths || DEFAULT_SETTINGS.widths);
        if (invalid.length > 0 || widths.length === 0) {
            status(`✗ widths "${settings.widths}" — set positive numbers in the r$ panel (e.g. 320,768,1280)`);
            return;
        }
        status(`measuring at ${widths.join(', ')}px…`);
        const inspection = await measure(
            {
                widths,
                selectors: [selector],
                extraSelector: selector,
                extraProps: parsePropList(settings.extraProps),
            },
            () => status('debugger blocked — iframe emulation…'),
        );

        const grid = $('cards');
        grid.innerHTML = '';
        for (const prop of MEASURABLE) {
            const curve = curveOf(inspection.store, selector, prop);
            if (curve.size === 0) continue;
            grid.append(
                curveCard(prop, curve, () => {
                    void (async () => {
                        const key = pageKeyOf(await evalInPage<PageLocation>(PAGE_LOCATION_EXPRESSION));
                        if (!key) {
                            status('✗ this page has no stable address to keep pins under (data:, about:)');
                            return;
                        }
                        const pins = await loadPins(key);
                        pins.push({ selector, prop, curve: [...curve.entries()] });
                        await savePins(key, pins);
                        status(`pinned ${selector} · ${prop} — see the r$ panel's Contract tab`);
                    })().catch((e: unknown) => status(`✗ ${e instanceof Error ? e.message : String(e)}`));
                }),
            );
        }
        for (const [prop, values] of inspection.extra) {
            if (values.size === 0) continue;
            const track = toTrack(values);
            grid.append(track.kind === 'curve' ? curveCard(prop, track.curve) : discreteCard(prop, track.values));
        }
        if (grid.children.length === 0) grid.append(el('div', 'hint', 'nothing measurable for this element'));
        status(`${selector}${modeNote(inspection.mode)}`);
    } catch (e) {
        status(`✗ ${e instanceof Error ? e.message : String(e)}`);
    } finally {
        measuring = false;
    }
}

async function init(): Promise<void> {
    const settings = await loadSettings();
    $<HTMLInputElement>('auto').checked = settings.autoMeasure;
    $<HTMLInputElement>('auto').addEventListener('change', (e) => {
        void saveSettings({ autoMeasure: (e.target as HTMLInputElement).checked });
    });
    $('go').addEventListener('click', () => void measureSelected());
    chrome.devtools.panels.elements.onSelectionChanged.addListener(() => void refreshSelection());
    await refreshSelection();
}

void init();
