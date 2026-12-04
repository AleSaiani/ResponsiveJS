/** Persistence over a fake chrome.storage.local (D5, D13). */
import { describe, it, expect, beforeEach } from 'vitest';
import { loadSettings, saveSettings, loadPins, savePins, onPinsChanged, DEFAULT_SETTINGS } from '../src/settings.js';

type Changes = Record<string, { newValue?: unknown; oldValue?: unknown }>;

function installFakeStorage(): { data: Record<string, unknown>; listeners: Set<(c: Changes) => void> } {
    const data: Record<string, unknown> = {};
    const listeners = new Set<(c: Changes) => void>();
    const local = {
        get: async (key: string) => (key in data ? { [key]: data[key] } : {}),
        set: async (items: Record<string, unknown>) => {
            const changes: Changes = {};
            for (const [k, v] of Object.entries(items)) {
                changes[k] = { oldValue: data[k], newValue: v };
                data[k] = v;
            }
            for (const l of listeners) l(changes);
        },
        onChanged: {
            addListener: (l: (c: Changes) => void) => listeners.add(l),
            removeListener: (l: (c: Changes) => void) => listeners.delete(l),
        },
    };
    (globalThis as { chrome?: unknown }).chrome = { storage: { local } };
    return { data, listeners };
}

let store: ReturnType<typeof installFakeStorage>;
beforeEach(() => {
    store = installFakeStorage();
});

const pin = { selector: 'h1', prop: 'fontSize' as const, curve: [[320, 28], [1280, 64]] as [number, number][] };

describe('settings', () => {
    it('a stored value of the wrong type falls back to the default for that field only', async () => {
        store.data.settings = { widths: 42, live: 'yes', touchMin: '44' };
        expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS, touchMin: '44' });
    });

    it('writes carry the schema version', async () => {
        await saveSettings({ widths: '400' });
        expect(store.data.settings).toMatchObject({ v: 1, widths: '400' });
    });
});

describe('pins', () => {
    it('are stored per page under a versioned key', async () => {
        await savePins('https://a.com/x', [pin]);
        expect(Object.keys(store.data)).toEqual(['pins:v1:https://a.com/x']);
        expect(await loadPins('https://a.com/x')).toEqual([pin]);
        expect(await loadPins('https://a.com/y')).toEqual([]);
    });

    it('malformed entries are dropped on load, not handed to the recorder', async () => {
        store.data['pins:v1:k'] = [pin, { selector: 'p' }, { selector: 'p', prop: 'color', curve: [[1, 2]] }, 'junk', { ...pin, curve: [[320, 'x']] }];
        expect(await loadPins('k')).toEqual([pin]);
        store.data['pins:v1:k'] = 'not a list';
        expect(await loadPins('k')).toEqual([]);
    });

    it('a listener can be removed: a page that left stops hearing about its pins', async () => {
        const heard: string[] = [];
        const stop = onPinsChanged('https://a.com/x', () => heard.push('a'));
        await savePins('https://a.com/x', [pin]);
        stop();
        await savePins('https://a.com/x', []);
        expect(heard).toEqual(['a']);
        expect(store.listeners.size).toBe(0);
    });
});
