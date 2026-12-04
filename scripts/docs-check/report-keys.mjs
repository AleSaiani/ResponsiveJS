/**
 * The JSON an agent parses and the reference it reads agree: every property
 * of the report types that `-f json` serializes is shown, quoted, in
 * docs/agents/validation-reference.md. The types are read from dist/ with
 * the TypeScript checker — they are what the JSON is.
 */

import ts from 'typescript';
import { join } from 'node:path';
import { ROOT, read } from './files.mjs';

/** type name → the file whose exports carry it, and the doc section it belongs to. */
const SHAPES = [
    { type: 'UnifiedReport', from: 'packages/design/dist/index.d.ts' },
    { type: 'Violation', from: 'packages/core/dist/types.d.ts' },
    { type: 'ContractReport', from: 'packages/design/dist/index.d.ts' },
];

function propertiesOf(checker, sourceFile, typeName) {
    const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
    const symbol = moduleSymbol && checker.getExportsOfModule(moduleSymbol).find((s) => s.name === typeName);
    if (!symbol) return null;
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    return checker.getDeclaredTypeOfSymbol(target).getProperties().map((p) => p.name);
}

export async function checkReportKeys() {
    const files = SHAPES.map((s) => join(ROOT, s.from));
    const program = ts.createProgram(files, { noEmit: true, skipLibCheck: true, types: [] });
    const checker = program.getTypeChecker();
    const doc = await read(join(ROOT, 'docs', 'agents', 'validation-reference.md'));

    const problems = [];
    for (const shape of SHAPES) {
        const source = program.getSourceFile(join(ROOT, shape.from));
        const props = source && propertiesOf(checker, source, shape.type);
        if (!props) {
            problems.push(`${shape.from}: no exported type ${shape.type} — build first, or update scripts/docs-check/report-keys.mjs`);
            continue;
        }
        for (const prop of props) {
            if (!doc.includes(`"${prop}"`)) problems.push(`validation-reference.md: ${shape.type}.${prop} is in the JSON but not in the reference`);
        }
    }
    return problems;
}
