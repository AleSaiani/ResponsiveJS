/**
 * Driver resolution: turn a --driver choice into a live MeasurementSource.
 *
 * playwright     → dynamic import (optional peer), chromium headless
 * agent-browser  → the native CLI binary over EvalSource + chunkedEval
 * auto           → playwright if installed, else agent-browser, else guidance
 */

import { spawn } from 'node:child_process';
import { delimiter, join } from 'node:path';
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { EvalSource, PlaywrightSource, chunkedEval, type MeasurementSource } from '@responsivejs/design';

export type DriverChoice = 'auto' | 'playwright' | 'agent-browser';

export interface ResolvedDriver {
    kind: string;
    source: MeasurementSource;
    close(): Promise<void>;
}

export async function resolveDriver(choice: DriverChoice, opts: { headed?: boolean } = {}): Promise<ResolvedDriver> {
    if (choice === 'playwright') {
        const driver = await tryPlaywright(opts);
        if (!driver) throw new Error("driver 'playwright' needs Playwright installed: npm i -D playwright && npx playwright install chromium");
        return driver;
    }
    if (choice === 'agent-browser') {
        const driver = tryAgentBrowser();
        if (!driver) throw new Error("driver 'agent-browser' not found: npm i -g agent-browser && agent-browser install (or set AGENT_BROWSER_BIN)");
        return driver;
    }
    // auto: an installed Playwright whose browser cannot launch (no chromium
    // downloaded, a missing system library) must not hide a working agent-browser.
    let launchError: unknown;
    try {
        const playwright = await tryPlaywright(opts);
        if (playwright) return playwright;
    } catch (e) {
        launchError = e;
    }
    const agentBrowser = tryAgentBrowser();
    if (agentBrowser) return agentBrowser;
    if (launchError) {
        throw new Error(
            `Playwright is installed but could not launch chromium, and agent-browser was not found: ${(launchError as Error).message}\n` +
                "(run 'npx playwright install chromium', or 'rjs doctor' to check your environment)",
        );
    }
    throw new Error(
        'no driver available. Install one of:\n' +
            '  npm i -D playwright && npx playwright install chromium\n' +
            '  npm i -g agent-browser && agent-browser install\n' +
            "(run 'rjs doctor' to check your environment)",
    );
}

// ─── playwright ─────────────────────────────────────────────────────────

async function tryPlaywright(opts: { headed?: boolean }): Promise<ResolvedDriver | null> {
    let chromium;
    for (const name of ['playwright', '@playwright/test']) {
        try {
            ({ chromium } = await import(name));
            break;
        } catch {
            // try the next package
        }
    }
    if (!chromium) return null;

    const browser = await chromium.launch({ headless: !opts.headed });
    const page = await browser.newPage();
    return {
        kind: 'playwright',
        source: new PlaywrightSource(page),
        close: () => browser.close() as Promise<void>,
    };
}

// ─── agent-browser ──────────────────────────────────────────────────────

/**
 * execFile would wait for the stdio streams to CLOSE — but the very first CLI
 * command spawns the agent-browser daemon, which inherits those pipes and
 * holds them open forever. Resolve on exit instead, with a short grace for
 * trailing stdout chunks.
 */
/** One agent-browser command never blocks the run forever (a hung daemon, a dialog). */
export const AGENT_BROWSER_COMMAND_TIMEOUT_MS = 120_000;

export function run(bin: string, args: string[], timeoutMs = AGENT_BROWSER_COMMAND_TIMEOUT_MS): Promise<string> {
    return new Promise((res, rej) => {
        const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        let out = '';
        let err = '';
        const timer = setTimeout(() => {
            child.kill();
            rej(new Error(`agent-browser did not answer within ${timeoutMs / 1000}s: ${args.join(' ').slice(0, 80)}`));
        }, timeoutMs);
        child.stdout.on('data', (d: Buffer) => (out += d));
        child.stderr.on('data', (d: Buffer) => (err += d));
        child.on('error', (e) => {
            clearTimeout(timer);
            rej(e);
        });
        child.on('exit', (code) => {
            clearTimeout(timer);
            setTimeout(() => {
                if (code === 0) res(out.trim());
                else rej(new Error(err.trim() || out.trim() || `agent-browser exited with code ${code}`));
            }, 30);
        });
    });
}

/** Native binary (npm layout: <bindir>/node_modules/agent-browser/bin/agent-browser-<plat>-<arch>). */
export function findAgentBrowser(): string | null {
    if (process.env.AGENT_BROWSER_BIN) return process.env.AGENT_BROWSER_BIN;
    const native = `agent-browser-${process.platform}-${process.arch}${process.platform === 'win32' ? '.exe' : ''}`;
    for (const dir of (process.env.PATH ?? '').split(delimiter)) {
        if (!dir) continue;
        const candidate = join(dir, 'node_modules', 'agent-browser', 'bin', native);
        if (existsSync(candidate)) return candidate;
        // POSIX shims are directly executable; Windows .cmd shims are not (spawn EINVAL).
        if (process.platform !== 'win32') {
            const shim = join(dir, 'agent-browser');
            if (existsSync(shim)) return shim;
        }
    }
    return null;
}

function tryAgentBrowser(): ResolvedDriver | null {
    const bin = findAgentBrowser();
    if (!bin) return null;

    const session = `rjs-${process.pid}`;
    const ab = (...args: string[]): Promise<string> => run(bin, ['--session', session, ...args]);
    const abEval = async (expression: string): Promise<unknown> => {
        const out = await ab('--json', 'eval', expression);
        const parsed = JSON.parse(out) as { success: boolean; data?: { result?: unknown }; error?: string };
        if (!parsed.success) throw new Error(parsed.error ?? 'agent-browser eval failed');
        return parsed.data?.result;
    };

    // agent-browser writes screenshots to a path; round-trip through a temp file.
    const screenshot = async (): Promise<Uint8Array> => {
        const path = join(tmpdir(), `rjs-shot-${process.pid}-${Date.now()}.png`);
        try {
            await ab('screenshot', path);
            return new Uint8Array(await readFile(path));
        } finally {
            await rm(path, { force: true }).catch(() => {});
        }
    };

    // Ctrl-C mid-sweep must not leave the session's browser running: close it,
    // then exit with the conventional signal code.
    const onSignal = (signal: NodeJS.Signals): void => {
        void ab('close').finally(() => process.exit(signal === 'SIGINT' ? 130 : 143));
    };
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
    const releaseSignals = (): void => {
        process.off('SIGINT', onSignal);
        process.off('SIGTERM', onSignal);
    };

    return {
        kind: 'agent-browser',
        source: new EvalSource(chunkedEval(abEval), {
            kind: 'agent-browser',
            setViewport: async (w, h) => void (await ab('set', 'viewport', String(w), String(h))),
            open: async (url) => {
                await ab('open', url);
                // agent-browser does not report the HTTP status; the navigation
                // timing entry does (0 when unknown: file://, older engines).
                const status = Number(await abEval('performance.getEntriesByType("navigation")[0]?.responseStatus ?? 0'));
                if (status >= 400) throw new Error(`r$: ${url} answered HTTP ${status} — refusing to measure an error page`);
            },
            screenshot,
        }),
        close: async () => {
            releaseSignals();
            await ab('close').catch(() => {});
        },
    };
}
