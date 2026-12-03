/**
 * rjs record <contract> <url> — measure the page and pin baseline curves into
 * the contract (the "record then assert" flow). Writes back to the contract
 * file unless --out points elsewhere. Only the curves change: aliases and
 * everything else stay as the author wrote them.
 */

import { recordBaseline, sweepContract } from '@responsivejs/design';
import type { DesignContract } from '@responsivejs/contract';
import type { CliIo, SharedOptions } from '../main.js';
import { loadContract } from './verify.js';

export async function runRecord(contractPath: string, url: string, opts: SharedOptions, io: CliIo): Promise<number> {
    const contract = (await loadContract(contractPath, io)) as DesignContract;
    if ((contract.baselines ?? []).length === 0) {
        io.stderr(`r$ ✗ contract has no baselines[] to record — add { selector, prop } entries first`);
        return 2;
    }

    const driver = await io.resolveDriver(opts.driver, { headed: opts.headed });
    let recorded: DesignContract;
    try {
        // The same sweep verify performs — a component contract resizes its harness.
        const store = await sweepContract(driver.source, contract, { url, widths: opts.widths, height: opts.height });
        recorded = recordBaseline(contract, store);
    } finally {
        await driver.close();
    }

    const baselines = recorded.baselines ?? [];
    const empty = baselines.filter((b) => !b.curve || b.curve.length === 0);
    if (empty.length > 0) {
        // A baseline with no curve would verify as "not recorded yet" forever.
        io.stderr(
            `r$ ✗ nothing measured for ${empty.map((b) => `${b.selector} ${b.prop}`).join(', ')} — ` +
                `no element matched on this page. Contract not written.`,
        );
        return 1;
    }

    const target = opts.out ?? contractPath;
    await io.writeFile(target, JSON.stringify(recorded, null, 2) + '\n');
    io.stdout(`r$ ✓ recorded ${baselines.length} baseline${baselines.length === 1 ? '' : 's'} → ${target}`);
    return 0;
}
