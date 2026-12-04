/**
 * Where the documentation lives, and how to read it. Every check reads the
 * same set: the docs tree, the root and package READMEs, AGENTS.md and the
 * agent plugin — everything a reader (or an agent) takes as the contract.
 */

import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

async function* walk(dir, accept) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) yield* walk(path, accept);
        else if (accept(entry.name)) yield path;
    }
}

const isMarkdown = (name) => name.endsWith('.md') && name !== 'CHANGELOG.md';

/** The documentation set, as absolute paths. */
export async function docFiles() {
    const files = [join(ROOT, 'README.md'), join(ROOT, 'AGENTS.md')];
    for await (const f of walk(join(ROOT, 'docs'), isMarkdown)) files.push(f);
    for await (const f of walk(join(ROOT, 'plugins'), isMarkdown)) files.push(f);
    for (const pkg of await readdir(join(ROOT, 'packages'))) {
        const readme = join(ROOT, 'packages', pkg, 'README.md');
        if (existsSync(readme)) files.push(readme);
    }
    return files.filter((f) => existsSync(f));
}

export const rel = (path) => relative(ROOT, path).replaceAll('\\', '/');

export const read = (path) => readFile(path, 'utf8');

/** Fenced code blocks: { lang, code, line } (line = 1-based line of the opening fence). */
export function codeBlocks(markdown) {
    const blocks = [];
    const lines = markdown.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const open = /^\s*(`{3,}|~{3,})\s*([\w+-]*)/.exec(lines[i]);
        if (!open) continue;
        const fence = open[1];
        const body = [];
        let j = i + 1;
        while (j < lines.length && !lines[j].trim().startsWith(fence)) body.push(lines[j++]);
        blocks.push({ lang: open[2].toLowerCase(), code: body.join('\n'), line: i + 1 });
        i = j;
    }
    return blocks;
}
