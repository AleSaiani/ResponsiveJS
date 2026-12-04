/// <reference types="chrome" />
/**
 * Persistence — chrome.storage.local. Settings are global (your widths are
 * your widths everywhere); pinned baselines are keyed BY PAGE (see
 * panel-model.ts pageKeyOf), since a contract verifies one URL. Panel and
 * sidebar stay in sync through storage.onChanged.
 *
 * Storage outlives the code that wrote it, so nothing read back is trusted:
 * settings are checked field by field (a bad field falls back to its
 * default), pins entry by entry (a malformed pin is dropped). Pins live
 * under a versioned key; a future format gets a new prefix.
 */

import type { RecordedBaseline } from './recorder.js';

export interface Settings {
    widths: string;
    extraProps: string;
    touchMin: string;
    live: boolean;
    /** Sidebar: measure automatically when the Elements selection changes. */
    autoMeasure: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
    widths: '320,768,1280',
    extraProps: '',
    touchMin: '24',
    live: false,
    autoMeasure: false,
};

const SETTINGS_VERSION = 1;

function readSettings(raw: unknown): Settings {
    const stored = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
    const text = (key: 'widths' | 'extraProps' | 'touchMin'): string =>
        typeof stored[key] === 'string' ? (stored[key] as string) : DEFAULT_SETTINGS[key];
    const flag = (key: 'live' | 'autoMeasure'): boolean =>
        typeof stored[key] === 'boolean' ? (stored[key] as boolean) : DEFAULT_SETTINGS[key];
    return {
        widths: text('widths'),
        extraProps: text('extraProps'),
        touchMin: text('touchMin'),
        live: flag('live'),
        autoMeasure: flag('autoMeasure'),
    };
}

export async function loadSettings(): Promise<Settings> {
    const got = await chrome.storage.local.get('settings');
    return readSettings(got.settings);
}

export async function saveSettings(partial: Partial<Settings>): Promise<void> {
    const current = await loadSettings();
    await chrome.storage.local.set({ settings: { v: SETTINGS_VERSION, ...current, ...partial } });
}

const pinsKey = (pageKey: string): string => `pins:v1:${pageKey}`;

const BASELINE_PROPS: ReadonlySet<string> = new Set(['fontSize', 'width', 'height', 'x', 'y']);

function isPin(x: unknown): x is RecordedBaseline {
    if (typeof x !== 'object' || x === null) return false;
    const p = x as Record<string, unknown>;
    return (
        typeof p.selector === 'string' &&
        p.selector !== '' &&
        typeof p.prop === 'string' &&
        BASELINE_PROPS.has(p.prop) &&
        Array.isArray(p.curve) &&
        p.curve.every((pt) => Array.isArray(pt) && pt.length === 2 && pt.every((n) => typeof n === 'number' && Number.isFinite(n)))
    );
}

/** The valid pins in whatever was stored. */
export function readPins(raw: unknown): RecordedBaseline[] {
    return Array.isArray(raw) ? raw.filter(isPin) : [];
}

export async function loadPins(pageKey: string): Promise<RecordedBaseline[]> {
    const key = pinsKey(pageKey);
    const got = await chrome.storage.local.get(key);
    return readPins(got[key]);
}

export async function savePins(pageKey: string, pins: RecordedBaseline[]): Promise<void> {
    await chrome.storage.local.set({ [pinsKey(pageKey)]: pins });
}

/**
 * Re-render hook: fires when ANOTHER page (panel/sidebar) writes this page's
 * pins. Returns the unsubscribe — call it when the inspected page changes,
 * or the old page's pins keep landing in the new page's recorder.
 */
export function onPinsChanged(pageKey: string, handler: (pins: RecordedBaseline[]) => void): () => void {
    const key = pinsKey(pageKey);
    const listener = (changes: Record<string, chrome.storage.StorageChange>): void => {
        const change = changes[key];
        if (change) handler(readPins(change.newValue));
    };
    chrome.storage.local.onChanged.addListener(listener);
    return () => chrome.storage.local.onChanged.removeListener(listener);
}
