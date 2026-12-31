import { compareLayouts, discoverBreakpoints, sweepSource, LANDMARK_SELECTORS } from '@responsivejs/design';
import type { CliIo, SharedOptions } from '../main.js';

export async function runLayout(url: string, other: string | undefined, opts: SharedOptions, io: CliIo) {
    if (opts.format === 'sarif') throw new Error('Use json or console for layout reports');
    const selectors = opts.selectors ?? LANDMARK_SELECTORS;
    if (!selectors.length) throw new Error('Expected selectors');
    async function measure(target: string) {
        const driver = await io.resolveDriver(opts.driver, { headed: opts.headed });
        try {
            return await sweepSource(driver.source, {
                url: target, selectors, widths: opts.widths, height: opts.height, scroll: opts.scroll,
                adaptive: other ? false : opts.adaptive || true,
            });
        } finally {
            await driver.close();
        }
    }

    const store = await measure(url);
    const lines: string[] = [];
    let result;
    if (other) {
        const next = await measure(other);
        const diff = compareLayouts(store, next, opts.tolerance, !!opts.selectors);
        const pass = diff.pass && !(opts.strict && (diff.changes.length || diff.regressions.length));
        result = { ...diff, pass, before: url, after: other };
        lines.push(`r$ diff ${pass ? 'PASS' : 'FAIL'}: ${diff.changes.length} layout changes`);
        for (const v of diff.regressions) lines.push(`REGRESSION ${v.rule} ${v.element} @${v.width ?? 'all'}: ${v.detail}`);
        for (const v of diff.improvements) lines.push(`IMPROVEMENT ${v.rule} ${v.element} @${v.width ?? 'all'}`);
        for (const c of diff.changes) lines.push(`${c.selector}[${c.index}] @${c.width}px ${c.property}: ${c.from} -> ${c.to}`);
    } else {
        const found = discoverBreakpoints(store);
        const pass = found.elements.length > 0 && (!opts.selectors || !found.missing.length);
        result = { ...found, pass, url, adaptive: store.adaptive };
        lines.push(`r$ discover: ${store.widths.length} samples, largest gap ${store.adaptive?.maxGap}px`);
        for (const el of found.elements) {
            lines.push(`${el.selector}[${el.index}] ` + el.ranges.map((r) => `${r.from}-${r.to}px ${r.state}`).join(', '));
        }
        if (!pass) lines.push('No targets: ' + found.missing.join(', '));
    }
    const text = opts.format === 'json' ? JSON.stringify(result, null, 2) : lines.join('\n');
    if (opts.out) await io.writeFile(opts.out, text);
    else io.stdout(text);
    return result.pass ? 0 : 1;
}
