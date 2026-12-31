import type { Browser, BrowserContextOptions, Page } from '@playwright/test';
import type { ContractReport, DesignContract } from '@responsivejs/contract';
import { PlaywrightSource } from '../source/playwright.js';
import { sweepContract } from './plan.js';
import { verifyContract } from './verify.js';

export interface ContractScenario {
    name: string;
    context?: BrowserContextOptions;
    /** Override assertions or baselines for this scenario. */
    contract?: DesignContract;
    /** Run after each resize, including container widths. Wait for any transitions here. */
    prepare?: (page: Page, width: number) => Promise<void>;
}

/** Each scenario owns an isolated context. The caller retains the browser. */
export async function verifyScenarios(
    browser: Browser, url: string, contract: DesignContract, scenarios: ContractScenario[],
): Promise<{ pass: boolean; clean: boolean; results: { name: string; report: ContractReport }[] }> {
    const names = new Set(scenarios.map((s) => s.name.trim()));
    if (!names.size || names.has('') || names.size !== scenarios.length) {
        throw new Error('r$: supply at least one scenario with a unique, nonempty name');
    }
    const results = [];
    for (const scenario of scenarios) {
        const context = await browser.newContext(scenario.context);
        try {
            const page = await context.newPage();
            const spec = scenario.contract ?? contract;
            const store = await sweepContract(new PlaywrightSource(page), spec, {
                url,
                beforeMeasure: async (width) => scenario.prepare?.(page, width),
            });
            results.push({ name: scenario.name, report: verifyContract(spec, store) });
        } catch (cause) {
            throw new Error(`r$: scenario '${scenario.name}' failed: ${String(cause)}`, { cause });
        } finally {
            await context.close();
        }
    }
    return {
        pass: results.every(({ report }) => report.pass),
        clean: results.every(({ report }) => report.clean),
        results,
    };
}
