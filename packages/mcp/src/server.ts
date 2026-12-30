import { createRequire } from 'node:module';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { chromium, type Browser } from '@playwright/test';
import { z } from 'zod';
import {
    analyze, compareLayouts, contractSweepPlan, discoverBreakpoints, inspectLayout, LANDMARK_SELECTORS,
    parseContract, PlaywrightSource, suggestFixes, sweepContract, sweepSource, toSerializable, verifyContract,
} from '@responsivejs/design';

const selector = z.string().trim().min(1).max(1024);
const widths = z.array(z.number().int().min(1).max(16384)).min(1).max(128).optional();
const options = (args: { url: string; widths?: number[]; selectors?: string[] }) => ({
    ...args, selectors: args.selectors ?? LANDMARK_SELECTORS, requireEverySelector: !!args.selectors,
    score: false as const,
});

type NewSource = () => Promise<PlaywrightSource>;

export function createServer(config = process.env.RJS_MCP_ORIGINS ?? '') {
    const origins = new Set(config.split(',').map((s) => s.trim()).filter(Boolean).map((entry) => {
        const parsed = new URL(entry);
        if (!['http:', 'https:'].includes(parsed.protocol) || parsed.href !== parsed.origin + '/') {
            throw new Error('RJS_MCP_ORIGINS expects comma-separated HTTP(S) origins without paths or credentials');
        }
        return parsed.origin;
    }));
    function allowed(input: string) {
        const parsed = URL.parse(input);
        return !!parsed && ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password &&
            origins.has(parsed.origin);
    }
    const url = z.string().refine(allowed, 'URL must belong to a configured RJS_MCP_ORIGINS origin');
    const page = { url, widths, selectors: z.array(selector).min(1).max(100).optional() };
    let active = 0;
    async function run(task: (source: PlaywrightSource, open: NewSource) => Promise<unknown>) {
        if (active >= 2) throw new Error('Two browser tasks already running');
        active++;
        let browser: Browser | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const launched = await chromium.launch();
            browser = launched;
            timer = setTimeout(() => { void launched.close().catch(() => {}); }, 120_000);
            const open = async () => {
                const context = await launched.newContext({ serviceWorkers: 'block', acceptDownloads: false });
                await context.routeWebSocket('**/*', (socket) => socket.close());
                await context.route('**/*', async (route) => {
                    const request = route.request();
                    if (!allowed(request.url()) || !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
                        return route.abort('blockedbyclient');
                    }
                    // Check each redirect before the browser follows it.
                    try {
                        const response = await route.fetch({ maxRedirects: 0 });
                        const location = response.headers().location;
                        if (response.status() >= 300 && response.status() < 400 && location &&
                            !allowed(new URL(location, request.url()).href)) return route.abort('blockedbyclient');
                        await route.fulfill({ response });
                    } catch {
                        await route.abort().catch(() => {});
                    }
                });
                return new PlaywrightSource(await context.newPage());
            };
            const result = await task(await open(), open);
            return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
        } finally {
            clearTimeout(timer);
            active--;
            await browser?.close();
        }
    }

    const server = new McpServer({ name: 'responsivejs', version: createRequire(import.meta.url)('../package.json').version });
    server.registerTool('analyze_page', {
        description: 'Measure responsive constraints and report violations at sampled widths.',
        inputSchema: page,
    }, (args) => run(async (source) => toSerializable(await analyze({ source, ...options(args) }))));

    server.registerTool('verify_contract', {
        description: 'Verify an inline ResponsiveJS v1 contract on a page.',
        inputSchema: { url, contract: z.record(z.string(), z.unknown()) },
    }, ({ url, contract }) => {
        const spec = parseContract(contract);
        const sweep = spec.container ?? spec.viewport;
        if ((sweep?.widths?.length ?? 0) > 128 ||
            (sweep?.from !== undefined && sweep.to !== undefined &&
             ((sweep.to - sweep.from) / (sweep.step ?? 50) >= 128 || sweep.to > 16384))) {
            throw new Error('Contract sweep exceeds the MCP sample limit');
        }
        const plan = contractSweepPlan(spec);
        widths.parse(plan.widths);
        if (plan.selectors.length > 100 || (plan.height ?? 900) > 16384) throw new Error('Contract exceeds MCP limits');
        plan.selectors.forEach((s) => selector.parse(s));
        return run(async (source) => verifyContract(spec, await sweepContract(source, spec, { url })));
    });

    server.registerTool('discover_breakpoints', {
        description: 'Find sampled visibility, display and grid or flex column transitions.',
        inputSchema: { ...page, budget: z.number().int().min(2).max(128).optional() },
    }, (args) => run(async (source) => {
        const store = await sweepSource(source, { ...options(args), adaptive: args.budget ?? 32 });
        return { ...discoverBreakpoints(store), adaptive: store.adaptive };
    }));

    server.registerTool('compare_layouts', {
        description: 'Compare the baseline URL with another URL at matching widths.',
        inputSchema: { ...page, after: url, tolerance: z.number().nonnegative().optional() },
    }, (args) => run(async (source, open) => {
        const before = await sweepSource(source, options(args));
        const after = await sweepSource(await open(), { ...options(args), url: args.after });
        return compareLayouts(before, after, args.tolerance, !!args.selectors);
    }));

    server.registerTool('inspect_element', {
        description: 'Inspect rectangles, font sizes and visibility of each selector match.',
        inputSchema: { url, selector, widths },
    }, (args) => run(async (source) => inspectLayout(
        await sweepSource(source, { ...args, selectors: [args.selector] }), args.selector,
    )));

    server.registerTool('suggest_fix', {
        description: 'Generate and trial temporary layout fixes. Returns the original verdict plus trials.',
        inputSchema: page,
    }, (args) => run(async (source) => toSerializable(await suggestFixes({ source, ...options(args) }))));

    server.registerTool('validate_fix', {
        description: 'Trial numeric CSS sizing, padding, margin or gap on a selector. No persistent edits.',
        inputSchema: { ...page, selector, styles: z.record(z.string(), z.string()) },
    }, (args) => run(async (source) => {
        const opts = options(args);
        const selectors = [...new Set([...opts.selectors, args.selector])];
        const report = await suggestFixes({ ...opts, source, selectors }, { selector: args.selector, styles: args.styles });
        return { widths: report.widths, trial: report.trials?.[0] };
    }));
    return server;
}
