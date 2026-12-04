/**
 * The CLI reference and the CLI agree: every command and long flag that
 * `rjs --help` prints is documented in docs/api/cli.md, and every flag
 * cli.md shows on an `rjs` command line exists.
 */

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, read } from './files.mjs';

export async function checkCliHelp() {
    const help = execFileSync(process.execPath, [join(ROOT, 'packages', 'cli', 'dist', 'bin.js'), '--help'], { encoding: 'utf8' });
    const commandsSection = help.split(/\nCommands:\n/)[1]?.split(/\n\n/)[0] ?? '';
    const commands = [...commandsSection.matchAll(/^ {2}([a-z]+)\b/gm)].map((m) => m[1]);
    const flags = new Set([...help.matchAll(/(?<![\w-])--[a-z][a-z-]*/g)].map((m) => m[0]));

    const doc = await read(join(ROOT, 'docs', 'api', 'cli.md'));
    const problems = [];
    if (commands.length === 0) problems.push('rjs --help: no commands parsed — has the help format changed?');
    for (const command of commands) {
        if (!new RegExp(`\\brjs ${command}\\b`).test(doc)) problems.push(`docs/api/cli.md: command \`rjs ${command}\` is not documented`);
    }
    for (const flag of flags) {
        if (!doc.includes(flag)) problems.push(`docs/api/cli.md: flag \`${flag}\` (in rjs --help) is not documented`);
    }
    for (const line of doc.split(/\r?\n/).filter((l) => /\brjs [a-z]/.test(l))) {
        for (const [flag] of line.matchAll(/(?<![\w-])--[a-z][a-z-]*/g)) {
            if (!flags.has(flag)) problems.push(`docs/api/cli.md: \`${flag}\` is shown on an rjs command line but rjs --help has no such flag`);
        }
    }
    return problems;
}
