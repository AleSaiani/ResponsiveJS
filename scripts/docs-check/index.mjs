/**
 * docs:check — the documentation, held to the code it describes.
 *
 *   links      every link and #anchor of the BUILT site resolves
 *   imports    every @responsivejs import / r$ member a snippet shows exists
 *   cli        `rjs --help` and docs/api/cli.md list the same commands and flags
 *   report     every key of the JSON reports is in validation-reference.md
 *   sizes      quoted bundle sizes match the build
 *
 * Needs `pnpm build` and the site build. Exit 1 on any problem.
 */

import { checkLinks } from './links.mjs';
import { checkImports } from './imports.mjs';
import { checkCliHelp } from './cli-help.mjs';
import { checkReportKeys } from './report-keys.mjs';
import { checkSizes } from './sizes.mjs';

const checks = [
    ['links', checkLinks],
    ['imports', checkImports],
    ['cli', checkCliHelp],
    ['report', checkReportKeys],
    ['sizes', checkSizes],
];

let failed = 0;
for (const [name, check] of checks) {
    const problems = await check();
    failed += problems.length;
    console.log(`docs:check ${name}: ${problems.length === 0 ? 'ok' : `${problems.length} problem(s)`}`);
    for (const p of problems) console.log(`  ✗ ${p}`);
}
process.exitCode = failed > 0 ? 1 : 0;
