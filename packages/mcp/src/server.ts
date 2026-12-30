import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { chromium, type Browser } from '@playwright/test';
import { z } from 'zod';
import {
    analyze, compareLayouts, discoverBreakpoints, inspectLayout, LANDMARK_SELECTORS,
    parseContract, PlaywrightSource, suggestFixes, sweepContract, sweepSource, toSerializable, verifyContract,
} from '@responsivejs/design';

const url = z.url({ protocol: /^https?$/ });
const selector = z.string().trim().min(1).max(1024);
const widths = z.array(z.number().int().min(1).max(16384)).min(1).max(128).optional();
const page = { url, widths, selectors: z.array(selector).min(1).max(100).optional() };
const options = (args: { url: string; widths?: number[]; selectors?: string[] }) => ({
    ...args, selectors: args.selectors ?? LANDMARK_SELECTORS, requireEverySelector: !!args.selectors,
    score: false as const,
});

async function run(task: (source: PlaywrightSource, browser: Browser) => Promise<unknown>) {
    const browser = await chromium.launch();
    try {
        const source = new PlaywrightSource(await browser.newPage());
        const result = await task(source, browser);
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
    } finally {
        await browser.close();
    }
}

export function createServer() {
    const server = new McpServer({ name: 'responsivejs', version: '1.0.0-alpha.1' });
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
    }, (args) => run(async (source, browser) => {
        const before = await sweepSource(source, options(args));
        const after = await sweepSource(new PlaywrightSource(await browser.newPage()), { ...options(args), url: args.after });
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
