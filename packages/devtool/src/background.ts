/// <reference types="chrome" />
/**
 * Background service worker — the chrome.debugger proxy. The devtools panel
 * cannot use chrome.debugger directly, so CDP commands hop through here:
 * panel → runtime message → DebugSessions → debugger.sendCommand → response.
 * Who holds a tab, and when it is released, is DebugSessions' job (see
 * debug-session.ts); this file only wires Chrome's events to it.
 */

import { DebugSessions, CLIENT_PORT_PREFIX, type DebuggerApi } from './debug-session.js';

interface CdpMessage {
    type: 'cdp.attach' | 'cdp.send' | 'cdp.detach';
    tabId: number;
    /** Which devtools page is asking (panel, sidebar — one per DevTools window). */
    clientId?: string;
    /** attach only: the inspected page's location.href, for target matching. */
    pageUrl?: string;
    method?: string;
    params?: Record<string, unknown>;
}

const api: DebuggerApi = {
    attach: (debuggee, version) => chrome.debugger.attach(debuggee, version),
    detach: (debuggee) => chrome.debugger.detach(debuggee),
    sendCommand: (debuggee, method, params) => chrome.debugger.sendCommand(debuggee, method, params),
    getTargets: () => chrome.debugger.getTargets(),
};

const sessions = new DebugSessions(api);

chrome.runtime.onMessage.addListener((msg: CdpMessage, _sender, sendResponse) => {
    const done = (result?: unknown): void => sendResponse({ ok: true, result });
    const fail = (e: unknown): void => sendResponse({ error: e instanceof Error ? e.message : String(e) });
    const client = msg.clientId ?? 'anonymous';

    if (msg.type === 'cdp.attach') {
        sessions.acquire(msg.tabId, client, msg.pageUrl).then(() => done(), fail);
    } else if (msg.type === 'cdp.send') {
        sessions.send(msg.tabId, client, msg.method!, msg.params).then(done, fail);
    } else if (msg.type === 'cdp.detach') {
        sessions.release(msg.tabId, client).then(() => done(), fail);
    } else {
        return false;
    }
    return true; // keep sendResponse alive for the async reply
});

// A devtools page holds a port for its lifetime: when DevTools closes (even
// mid-sweep, before its own detach could run) the port drops, and so does
// everything that page held.
chrome.runtime.onConnect.addListener((port) => {
    if (!port.name.startsWith(CLIENT_PORT_PREFIX)) return;
    const client = port.name.slice(CLIENT_PORT_PREFIX.length);
    port.onDisconnect.addListener(() => {
        sessions.dropClient(client).catch((e: unknown) => console.warn('r$ devtool: releasing the debugger failed', e));
    });
});

// The user clicked Chrome's "Cancel" on the debugger bar, or the tab closed:
// the holder's next command reports it instead of failing obscurely.
chrome.debugger.onDetach.addListener((source, reason) => sessions.detached(source, String(reason)));
