/**
 * The background owns the debugger, one session per tab: the panel and the
 * Elements sidebar queue for it, a closed DevTools releases it (D2, D7).
 */
import { describe, it, expect } from 'vitest';
import { DebugSessions, type DebuggerApi, type Debuggee } from '../src/debug-session.js';

function fakeDebugger(opts: { tabAttachFails?: string } = {}) {
    const log: string[] = [];
    const attached = new Set<string>();
    const id = (d: Debuggee): string => (d.targetId ? `target:${d.targetId}` : `tab:${d.tabId}`);
    const api: DebuggerApi = {
        attach: async (d) => {
            if (opts.tabAttachFails && d.tabId !== undefined) throw new Error(opts.tabAttachFails);
            if (attached.has(id(d))) throw new Error('Another debugger is already attached');
            attached.add(id(d));
            log.push(`attach ${id(d)}`);
        },
        detach: async (d) => {
            attached.delete(id(d));
            log.push(`detach ${id(d)}`);
        },
        sendCommand: async (d, method) => {
            if (!attached.has(id(d))) throw new Error('Debugger is not attached');
            log.push(`send ${id(d)} ${method}`);
            return {};
        },
        getTargets: async () => [{ id: 'T7', type: 'page', tabId: 7, url: 'https://a.com/' }],
    };
    return { api, log, attached };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('DebugSessions', () => {
    it('a second client waits for the first to finish instead of sharing (or breaking) its session', async () => {
        const { api, log } = fakeDebugger();
        const sessions = new DebugSessions(api);
        await sessions.acquire(7, 'panel');
        let sidebarIn = false;
        const sidebar = sessions.acquire(7, 'sidebar').then(() => (sidebarIn = true));
        await flush();
        expect(sidebarIn).toBe(false);

        await sessions.send(7, 'panel', 'Emulation.setDeviceMetricsOverride');
        await sessions.release(7, 'panel');
        await sidebar;
        await sessions.send(7, 'sidebar', 'DOM.getDocument');
        await sessions.release(7, 'sidebar');
        expect(log).toEqual([
            'attach tab:7',
            'send tab:7 Emulation.setDeviceMetricsOverride',
            'detach tab:7',
            'attach tab:7',
            'send tab:7 DOM.getDocument',
            'detach tab:7',
        ]);
    });

    it('only the holder may send', async () => {
        const { api } = fakeDebugger();
        const sessions = new DebugSessions(api);
        await sessions.acquire(7, 'panel');
        await expect(sessions.send(7, 'sidebar', 'DOM.getDocument')).rejects.toThrow(/no debugger session/);
    });

    it('a client that disconnects (DevTools closed) releases its session and its place in the queue', async () => {
        const { api, log, attached } = fakeDebugger();
        const sessions = new DebugSessions(api);
        await sessions.acquire(7, 'panel');
        const queued = sessions.acquire(7, 'panel-2');
        await sessions.dropClient('panel-2');
        await expect(queued).rejects.toThrow(/disconnected/);
        await sessions.dropClient('panel');
        expect(attached.size).toBe(0);
        expect(log.at(-1)).toBe('detach tab:7');
    });

    it('a client cannot queue behind itself', async () => {
        const { api } = fakeDebugger();
        const sessions = new DebugSessions(api);
        await sessions.acquire(7, 'panel');
        await expect(sessions.acquire(7, 'panel')).rejects.toThrow(/already holds/);
    });

    it('falls back to the page target when a foreign extension poisons the tab attach', async () => {
        const { api, log } = fakeDebugger({ tabAttachFails: 'Cannot access a chrome-extension:// URL of different extension' });
        const sessions = new DebugSessions(api);
        await sessions.acquire(7, 'panel');
        await sessions.send(7, 'panel', 'Page.reload');
        await sessions.release(7, 'panel');
        expect(log).toEqual(['attach target:T7', 'send target:T7 Page.reload', 'detach target:T7']);
    });

    it('a detach from outside (the user cancels the debugger bar) is reported, not retried silently', async () => {
        const { api } = fakeDebugger();
        const sessions = new DebugSessions(api);
        await sessions.acquire(7, 'panel');
        sessions.detached({ tabId: 7 });
        await expect(sessions.send(7, 'panel', 'DOM.getDocument')).rejects.toThrow(/detached/);
        await sessions.release(7, 'panel'); // still releases cleanly
        await sessions.acquire(7, 'sidebar'); // and the tab is free again
    });
});
