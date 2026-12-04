/**
 * rjs verify <contract> <url> — execute a design contract against a live page.
 * The sweep (selectors, widths, height) is derived from the contract itself.
 */

import {
    formatContractConsole,
    formatContractSARIF,
    sweepContract,
    verifyContract,
    parseContract,
    type ContractReport,
} from '@responsivejs/design';
import type { CliIo, SharedOptions } from '../main.js';
import { cliVersion } from '../version.js';

export async function loadContract(path: string, io: CliIo): Promise<object> {
    let text: string;
    try {
        text = await io.readFile(path);
    } catch {
        throw new Error(`cannot read contract file '${path}'`);
    }
    let json: object;
    try {
        json = JSON.parse(text) as object;
    } catch (e) {
        throw new Error(`contract '${path}' is not valid JSON — ${(e as Error).message}`, { cause: e });
    }
    return parseContract(json); // structured loader errors (with did-you-mean) surface here
}

export async function runVerify(contractPath: string, url: string, opts: SharedOptions, io: CliIo): Promise<number> {
    const contract = await loadContract(contractPath, io);

    const driver = await io.resolveDriver(opts.driver, { headed: opts.headed });
    let report: ContractReport;
    try {
        // Page or component contract alike: the contract decides what is resized.
        const store = await sweepContract(driver.source, contract, { url, widths: opts.widths, height: opts.height });
        report = verifyContract(contract, store);
    } finally {
        await driver.close();
    }

    const text =
        opts.format === 'json'
            ? JSON.stringify(report, null, 2)
            : opts.format === 'sarif'
              ? formatContractSARIF(report, { toolVersion: cliVersion(), artifactUri: contractPath.replace(/\\/g, '/') })
              : formatContractConsole(report);
    if (opts.out) {
        await io.writeFile(opts.out, text);
        io.stdout(`r$ report → ${opts.out}`);
    } else {
        io.stdout(text);
    }
    // --strict: warnings fail too (an explicit `severity: 'warning'` included)
    return (opts.strict ? report.clean : report.pass) ? 0 : 1;
}
