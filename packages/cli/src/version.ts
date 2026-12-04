import { createRequire } from 'node:module';

/** The installed CLI's version — what `--version` prints and SARIF names. */
export function cliVersion(): string {
    return createRequire(import.meta.url)('../package.json').version as string;
}
