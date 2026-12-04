/**
 * The single owner of chrome.debugger, one session per tab.
 *
 * The panel and the Elements sidebar both sweep through the debugger, and an
 * emulated viewport is tab-wide: two sweeps at once would measure each
 * other's widths, and the first to finish would detach the other. So a
 * client ACQUIRES the tab (waiting in line if it is taken), sends while it
 * holds it, and RELEASES it — which detaches and hands the tab to the next
 * in line. A client that disappears (DevTools closed mid-sweep, so its
 * `finally` never ran) is dropped through its port, releasing what it held.
 *
 * Pure of chrome.*: background.ts passes the real API in.
 *
 * Attach quirk: when ANY frame in the tab belongs to a different extension
 * (password managers inject chrome-extension:// iframes), attach({tabId})
 * fails with "Cannot access a chrome-extension:// URL of different
 * extension". Fallback: attach to the tab's PAGE TARGET directly — same
 * protocol, foreign frames skipped.
 */

export interface Debuggee {
    tabId?: number;
    targetId?: string;
}

export interface TargetInfo {
    id: string;
    type: string;
    tabId?: number;
    url: string;
}

export interface DebuggerApi {
    attach(debuggee: Debuggee, version: string): Promise<void>;
    detach(debuggee: Debuggee): Promise<void>;
    sendCommand(debuggee: Debuggee, method: string, params?: Record<string, unknown>): Promise<unknown>;
    getTargets(): Promise<TargetInfo[]>;
}

/** Port name prefix a devtools page connects with; the rest is its client id. */
export const CLIENT_PORT_PREFIX = 'rjs-client:';

interface Waiter {
    client: string;
    pageUrl?: string;
    resolve: () => void;
    reject: (e: Error) => void;
}

interface TabSession {
    holder: string | null;
    /** null while attaching, or after an outside detach. */
    debuggee: Debuggee | null;
    detachedBy?: string;
    queue: Waiter[];
}

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class DebugSessions {
    private readonly tabs = new Map<number, TabSession>();

    constructor(private readonly api: DebuggerApi) {}

    private tab(tabId: number): TabSession {
        let t = this.tabs.get(tabId);
        if (!t) this.tabs.set(tabId, (t = { holder: null, debuggee: null, queue: [] }));
        return t;
    }

    /** Wait for the tab, then attach. Resolves once this client holds it. */
    acquire(tabId: number, client: string, pageUrl?: string): Promise<void> {
        const t = this.tab(tabId);
        if (t.holder === client) return Promise.reject(new Error(`${client} already holds the debugger for tab ${tabId}`));
        return new Promise<void>((resolve, reject) => {
            t.queue.push({ client, ...(pageUrl ? { pageUrl } : {}), resolve, reject });
            void this.next(tabId);
        });
    }

    /** Hand a free tab to the first in line. */
    private async next(tabId: number): Promise<void> {
        const t = this.tab(tabId);
        if (t.holder !== null) return;
        const waiter = t.queue.shift();
        if (!waiter) return;
        t.holder = waiter.client;
        t.detachedBy = undefined;
        try {
            t.debuggee = await this.attach(tabId, waiter.pageUrl);
            waiter.resolve();
        } catch (e) {
            t.holder = null;
            t.debuggee = null;
            waiter.reject(e instanceof Error ? e : new Error(String(e)));
            void this.next(tabId);
        }
    }

    private async attach(tabId: number, pageUrl?: string): Promise<Debuggee> {
        const direct: Debuggee = { tabId };
        try {
            await this.api.attach(direct, '1.3');
            return direct;
        } catch (tabError) {
            // Foreign-extension frames poison tab-level attach; go for the page
            // TARGET. NOTE: DevTools being open marks the target `attached` —
            // that is not ours to filter on.
            const targets = await this.api.getTargets();
            const page =
                targets.find((t) => t.type === 'page' && t.tabId === tabId) ??
                (pageUrl ? targets.find((t) => t.type === 'page' && t.url === pageUrl) : undefined);
            if (!page) {
                throw new Error(`${errMsg(tabError)} (no page target found for the tab either)`, { cause: tabError });
            }
            const byTarget: Debuggee = { targetId: page.id };
            try {
                await this.api.attach(byTarget, '1.3');
                return byTarget;
            } catch (targetError) {
                throw new Error(`tab attach: ${errMsg(tabError)}; page-target attach: ${errMsg(targetError)}`, {
                    cause: targetError,
                });
            }
        }
    }

    send(tabId: number, client: string, method: string, params?: Record<string, unknown>): Promise<unknown> {
        const t = this.tabs.get(tabId);
        if (!t || t.holder !== client) {
            return Promise.reject(new Error(`no debugger session for ${client} on tab ${tabId} — attach first`));
        }
        if (!t.debuggee) {
            return Promise.reject(new Error(`the debugger was detached (${t.detachedBy ?? 'from outside'}) — measure again`));
        }
        return this.api.sendCommand(t.debuggee, method, params);
    }

    /**
     * Detach and hand the tab on — the next in line gets it even when the
     * detach fails, and the failure still reaches the caller. Releasing what
     * one does not hold is a no-op; so is a tab detached from outside.
     */
    async release(tabId: number, client: string): Promise<void> {
        const t = this.tabs.get(tabId);
        if (!t || t.holder !== client) return;
        const debuggee = t.debuggee;
        t.holder = null;
        t.debuggee = null;
        try {
            if (debuggee) await this.api.detach(debuggee);
        } finally {
            void this.next(tabId);
        }
    }

    /** The client is gone: release every tab it holds, leave every line it is in. */
    async dropClient(client: string): Promise<void> {
        const failures: unknown[] = [];
        for (const [tabId, t] of this.tabs) {
            const mine = t.queue.filter((w) => w.client === client);
            t.queue = t.queue.filter((w) => w.client !== client);
            for (const w of mine) w.reject(new Error(`${client} disconnected`));
            if (t.holder === client) await this.release(tabId, client).catch((e: unknown) => failures.push(e));
        }
        if (failures.length > 0) throw new AggregateError(failures, `releasing ${client}'s debugger sessions failed`);
    }

    /** chrome.debugger.onDetach: the user cancelled the bar, or the tab closed. */
    detached(source: Debuggee, reason?: string): void {
        for (const t of this.tabs.values()) {
            const d = t.debuggee;
            if (!d) continue;
            const same = (source.tabId !== undefined && d.tabId === source.tabId) || (source.targetId !== undefined && d.targetId === source.targetId);
            if (same) {
                t.debuggee = null;
                t.detachedBy = reason ?? 'from outside';
            }
        }
    }
}
