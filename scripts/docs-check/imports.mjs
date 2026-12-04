/**
 * Every `@responsivejs/*` import a doc snippet shows, and every `r$.member`
 * it calls, must exist in the PUBLISHED surface: the package's `exports` map
 * resolved to the built .d.ts in dist/. A snippet is not compiled whole —
 * most are fragments — but what it tells the reader to import is checked
 * exactly, types included, by the TypeScript checker.
 */

import ts from 'typescript';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, docFiles, read, rel, codeBlocks } from './files.mjs';

const CODE_LANGS = new Set(['ts', 'typescript', 'tsx', 'js', 'javascript', 'jsx', 'mjs']);
const IMPORT = /import\s+(?:type\s+)?(?:[\w$]+\s*,\s*)?(?:\{[^}]*\}|\*\s+as\s+[\w$]+|[\w$]+)\s+from\s+['"](@responsivejs\/[^'"]+)['"]/g;
const NS_MEMBER = /(?<![\w$.])r\$\.([A-Za-z_]\w*)/g;
/**
 * "no exported member", "cannot find module", "property does not exist",
 * "declared locally but not exported / exported under another name", and
 * their did-you-mean twins.
 */
const SURFACE_ERRORS = new Set([2305, 2307, 2339, 2459, 2460, 2551, 2614, 2724]);

/** '@responsivejs/runtime/provenance' → its .d.ts in dist, from each package's exports map. */
function publishedTypes() {
    const paths = {};
    for (const dir of readdirSync(join(ROOT, 'packages'))) {
        const pkgPath = join(ROOT, 'packages', dir, 'package.json');
        if (!existsSync(pkgPath)) continue;
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
        if (pkg.private || !pkg.exports) continue;
        for (const [key, target] of Object.entries(pkg.exports)) {
            if (typeof target === 'string' && target.endsWith('.json')) {
                // JSON assets (wildcards included) resolve as JSON modules
                paths[`${pkg.name}/${key.slice(2)}`] = [join(ROOT, 'packages', dir, target)];
                continue;
            }
            const types = typeof target === 'string' ? target.replace(/\.js$/, '.d.ts') : (target.types ?? target.import?.replace?.(/\.js$/, '.d.ts'));
            if (!types || !types.endsWith('.d.ts')) continue;
            paths[key === '.' ? pkg.name : `${pkg.name}/${key.slice(2)}`] = [join(ROOT, 'packages', dir, types)];
        }
    }
    return paths;
}

export async function checkImports() {
    const snippets = [];
    const add = (key, where, lines) => snippets.push({ key, where, lines });
    for (const file of await docFiles()) {
        const text = await read(file);
        const blocks = codeBlocks(text).filter((b) => CODE_LANGS.has(b.lang));
        blocks.forEach((block, i) => {
            const lines = [...block.code.matchAll(IMPORT)].map((m) => `${m[0].replace(/\s+/g, ' ')};`);
            if (lines.length > 0) add(`${rel(file)}_${i}`, `${rel(file)}:${block.line}`, lines);
        });
        // `r$.member` anywhere — code, tables, prose — names a namespace member
        text.split(/\r?\n/).forEach((line, i) => {
            const members = [...new Set([...line.matchAll(NS_MEMBER)].map((m) => m[1]))];
            if (members.length === 0) return;
            add(`${rel(file)}_L${i + 1}`, `${rel(file)}:${i + 1}`, [
                `import { r$ as __rjs } from '@responsivejs/runtime';`,
                ...members.map((member) => `__rjs.${member};`),
            ]);
        });
    }
    return checkSnippets(snippets);
}

/** Type-check import/member lines against the published surface: [{ key, where, lines }] → problems. */
export function checkSnippets(snippets, codes = SURFACE_ERRORS) {
    const virtual = new Map();
    const origin = new Map();
    for (const { key, where, lines } of snippets) {
        // TypeScript names files with forward slashes; a backslash key would never be asked for
        const name = join(ROOT, '__docs_check__', `${key.replace(/[^\w]/g, '_')}.ts`).replaceAll('\\', '/');
        virtual.set(name, `export {};\n${lines.join('\n')}\n`);
        origin.set(name, where);
    }

    const options = {
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        target: ts.ScriptTarget.ES2022,
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
        jsx: ts.JsxEmit.Preserve,
        resolveJsonModule: true,
        noEmit: true,
        skipLibCheck: true,
        types: [],
        baseUrl: ROOT,
        paths: publishedTypes(),
    };
    const host = ts.createCompilerHost(options);
    const getSourceFile = host.getSourceFile.bind(host);
    host.getSourceFile = (fileName, version) =>
        virtual.has(fileName) ? ts.createSourceFile(fileName, virtual.get(fileName), version) : getSourceFile(fileName, version);
    const fileExists = host.fileExists.bind(host);
    host.fileExists = (fileName) => virtual.has(fileName) || fileExists(fileName);
    const readFile = host.readFile.bind(host);
    host.readFile = (fileName) => virtual.get(fileName) ?? readFile(fileName);

    const program = ts.createProgram([...virtual.keys()], options, host);
    const problems = [];
    for (const name of virtual.keys()) {
        const source = program.getSourceFile(name);
        if (!source) throw new Error(`docs:check imports: ${name} did not reach the program — the check would pass vacuously`);
        for (const d of program.getSemanticDiagnostics(source)) {
            if (codes && !codes.has(d.code)) continue;
            const message = ts.flattenDiagnosticMessageText(d.messageText, ' ');
            problems.push(`${origin.get(name)}: ${message.replace(/'__rjs'/g, 'r$')}`);
        }
    }
    return problems;
}
