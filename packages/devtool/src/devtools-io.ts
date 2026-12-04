/// <reference types="chrome" />
/**
 * Shared devtools plumbing for the panel AND the Elements sidebar: eval in
 * the inspected page, the background messenger, and measure-with-fallback
 * (CDP emulation → iframe emulation when a foreign extension blocks the
 * debugger).
 */

import { makeCdpClient, cdpSweep, iframeSweep, type TabCdp, type MeasureConfig, type ElementInspection } from './engine.js';
import { CLIENT_PORT_PREFIX } from './debug-session.js';

/**
 * What a failed inspectedWindow.eval says. A page exception carries what
 * the page threw in `value`; a DevTools-side error carries a description
 * with `%s` placeholders filled from `details`.
 */
export function evalErrorMessage(err: chrome.devtools.inspectedWindow.EvaluationExceptionInfo): string {
    if (err.isException) return err.value || 'the inspected page threw an exception';
    const details = [...(err.details ?? [])];
    const description = (err.description ?? '').replace(/%s/g, () => String(details.shift() ?? ''));
    return description || 'eval failed';
}

export function evalInPage<T>(expression: string): Promise<T> {
    return new Promise((resolve, reject) => {
        chrome.devtools.inspectedWindow.eval(expression, (result, err) => {
            if (err) reject(new Error(evalErrorMessage(err)));
            else resolve(result as T);
        });
    });
}

const messenger = {
    send: (msg: Record<string, unknown>) =>
        chrome.runtime.sendMessage(msg) as Promise<{ ok?: boolean; result?: unknown; error?: string }>,
};

/** This devtools page, as the background knows it. */
const clientId = crypto.randomUUID();
let port: chrome.runtime.Port | null = null;

/**
 * Hold a port to the background while measuring: if DevTools closes
 * mid-sweep, the port drops and the background releases the debugger this
 * page held. Re-opened after the service worker restarts.
 */
function ensurePort(): void {
    if (port) return;
    port = chrome.runtime.connect({ name: `${CLIENT_PORT_PREFIX}${clientId}` });
    port.onDisconnect.addListener(() => {
        port = null;
    });
}

let cdp: TabCdp | null = null;

async function withCdp<T>(work: (client: TabCdp) => Promise<T>): Promise<T> {
    ensurePort();
    cdp ??= makeCdpClient(messenger, chrome.devtools.inspectedWindow.tabId, clientId);
    const pageUrl = await evalInPage<string>('location.href').catch(() => undefined);
    await cdp.attach(pageUrl);
    try {
        return await work(cdp);
    } finally {
        await cdp.detach().catch(() => {});
    }
}

export type MeasureOutcome = ElementInspection & { mode: 'cdp' | 'iframe' };

/**
 * Measure through the debugger; when Chrome refuses the attach because a
 * FOREIGN extension has frames in the page (its check covers the whole
 * tab), fall back to iframe emulation — a fresh same-origin load.
 */
export async function measure(cfg: MeasureConfig, onFallback?: () => void): Promise<MeasureOutcome> {
    try {
        const inspection = await withCdp((client) => cdpSweep(client, cfg));
        return { ...inspection, mode: 'cdp' };
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (!message.includes('different extension')) throw e;
        onFallback?.();
        const inspection = await iframeSweep(evalInPage, cfg);
        return { ...inspection, mode: 'iframe' };
    }
}

export const modeNote = (mode: 'cdp' | 'iframe'): string =>
    mode === 'iframe' ? ' · measured via iframe emulation (fresh load — another extension blocks the debugger here)' : '';

/** Why a selection cannot be measured, or null when it can. */
export function selectionProblem(selected: { selector: string | null; inFrame: boolean }): string | null {
    if (!selected.selector) return 'nothing selected — click an element in the Elements panel first';
    if (selected.inFrame) {
        return 'the selection is inside a frame — r$ measures the top document only; open the frame’s URL in its own tab';
    }
    return null;
}
