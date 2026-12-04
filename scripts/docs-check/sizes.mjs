/**
 * Bundle sizes quoted in the docs match the build. Two bundles are quoted:
 * the runtime's IIFE (`@responsivejs/runtime/global`, quoted gzipped) and the
 * design package's injectable `window.rjs` bundle (quoted raw). kB = 1024
 * bytes, as the build prints them. A quote may round: it passes within
 * TOLERANCE_KB of the measured size.
 */

import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { ROOT, docFiles, read, rel } from './files.mjs';

const TOLERANCE_KB = 1;
const kB = (bytes) => bytes / 1024;

export async function checkSizes() {
    const runtime = readFileSync(join(ROOT, 'packages', 'runtime', 'dist', 'global.js'));
    const design = readFileSync(join(ROOT, 'packages', 'design', 'dist', 'browser-global.js'));
    const measured = {
        runtimeGzip: kB(gzipSync(runtime, { level: 9 }).length),
        designRaw: kB(design.length),
    };

    const problems = [];
    for (const file of await docFiles()) {
        const lines = (await read(file)).split(/\r?\n/);
        lines.forEach((line, i) => {
            for (const m of line.matchAll(/~?(\d+(?:\.\d+)?)\s?kB(\s+gzip(?:ped)?)?/g)) {
                const quoted = Number(m[1]);
                const which = /window\.rjs|browser-global|snippet/.test(line) ? 'designRaw' : m[2] ? 'runtimeGzip' : null;
                const where = `${rel(file)}:${i + 1}`;
                if (!which) {
                    problems.push(`${where}: "${m[0]}" — cannot tell which bundle this size is about`);
                    continue;
                }
                if (Math.abs(quoted - measured[which]) > TOLERANCE_KB) {
                    const label = which === 'runtimeGzip' ? 'runtime global, gzip' : 'window.rjs bundle, raw';
                    problems.push(`${where}: quotes ${m[0].trim()}, the build measures ${measured[which].toFixed(1)} kB (${label})`);
                }
            }
        });
    }
    return problems;
}
