import { describe, it, expect, vi } from 'vitest';
import type { ElementSnapshot } from '@responsivejs/core/types';
import { main, type CliIo } from '../src/main.js';
import { FakeSource, makeEl, makeRect, makeSnapshot } from '../../design/tests/f3-fixtures.js';

/** A page where h1 tracks the viewport (capped at 400) and .card is fixed 480px wide. */
function fakeSource(): FakeSource {
    return new FakeSource((width, selectors) => {
        const elements = new Map<string, ElementSnapshot[]>();
        for (const sel of selectors) {
            if (sel === 'h1') {
                elements.set(sel, [makeEl(sel, { rect: makeRect(16, 16, Math.min(width, 400), 40) })]);
            } else if (sel === '.card') {
                elements.set(sel, [makeEl(sel, { rect: makeRect(0, 100, 480, 120) })]);
            }
        }
        return makeSnapshot(width, elements);
    });
}

function makeIo(files: Record<string, string> = {}) {
    const out: string[] = [];
    const err: string[] = [];
    const written: Record<string, string> = {};
    const writtenBytes: Record<string, Uint8Array> = {};
    const close = vi.fn(async () => {});
    const io: CliIo = {
        stdout: (t) => out.push(t),
        stderr: (t) => err.push(t),
        readFile: async (p) => {
            if (p in files) return files[p];
            throw new Error('ENOENT');
        },
        writeFile: async (p, t) => void (written[p] = t),
        writeFileBytes: async (p, b) => void (writtenBytes[p] = b),
        resolveDriver: vi.fn(async () => ({ kind: 'fake', source: fakeSource(), close })),
    };
    return { io, out, err, written, writtenBytes, close };
}

it('uses the requested adaptive budget and emits coverage with the report', async () => {
    const { io, out } = makeIo();
    await main(['analyze', 'http://x', '-s', '.card', '-w', '320,640', '--adaptive', '--max-samples', '8', '--no-a11y', '-f', 'json'], io);
    const report = JSON.parse(out[0]);
    expect(report.adaptive.budget).toBe(8);
    expect(report.widths).toHaveLength(8);
});

it('discovers sampled ranges, compares matching pages and releases each driver', async () => {
    const { io, out, close } = makeIo();
    const flags = ['-s', '.card', '-w', '320,640', '-f', 'json'];
    expect(await main(['discover', 'http://x', ...flags, '--max-samples', '9'], io)).toBe(0);
    expect(JSON.parse(out[0]).widths).toHaveLength(9);
    expect(await main(['diff', 'http://x', 'http://y', ...flags, '--tolerance', '0'], io)).toBe(0);
    expect(JSON.parse(out[1])).toMatchObject({ changes: [], regressions: [], improvements: [] });
    expect(close).toHaveBeenCalledTimes(3);
    expect(await main(['diff', 'http://x', 'http://y', '--tolerance', '-1'], io)).toBe(2);
    expect(await main(['analyze', 'http://x', '--suggest', '-f', 'sarif'], io)).toBe(2);
});

const CONTRACT = JSON.stringify({
    name: 'home',
    version: 1,
    viewport: { widths: [320, 1280] },
    rules: [{ assert: 'noOverflow', args: {} }],
    baselines: [{ selector: 'h1', prop: 'width' }],
});

describe('rjs main', () => {
    it('--help prints usage and exits 0; no command exits 2', async () => {
        const help = makeIo();
        expect(await main(['--help'], help.io)).toBe(0);
        expect(help.out.join('\n')).toContain('rjs <command>');

        const none = makeIo();
        expect(await main([], none.io)).toBe(2);
    });

    it('--version prints the package version', async () => {
        const { io, out } = makeIo();
        expect(await main(['--version'], io)).toBe(0);
        expect(out[0]).toMatch(/^\d+\.\d+\.\d+/);
    });

    it('rejects unknown driver/format/command with exit 2', async () => {
        const a = makeIo();
        expect(await main(['analyze', 'http://x', '-d', 'selenium'], a.io)).toBe(2);
        expect(a.err.join('\n')).toContain("unknown driver 'selenium'");

        const b = makeIo();
        expect(await main(['analyze', 'http://x', '-f', 'xml'], b.io)).toBe(2);

        const c = makeIo();
        expect(await main(['paint', 'http://x'], c.io)).toBe(2);
        expect(c.err.join('\n')).toContain("unknown command 'paint'");
    });

    it('analyze finds the overflow, exits 1, closes the driver', async () => {
        const { io, out, close } = makeIo();
        const code = await main(['analyze', 'http://x', '-w', '320,1280', '-s', 'h1,.card', '-f', 'json', '--no-a11y'], io);
        expect(code).toBe(1); // 480px card overflows the 320px viewport
        const report = JSON.parse(out.join('\n'));
        expect(report.pass).toBe(false);
        expect(report.violations.some((v: { rule: string }) => v.rule === 'noOverflow')).toBe(true);
        expect(close).toHaveBeenCalledOnce();
    });

    it('analyze: a typed selector that matches nothing fails (a typo is not a pass)', async () => {
        const { io, out } = makeIo();
        const code = await main(['analyze', 'http://x', '-w', '1280', '-s', 'h1,.crad', '-f', 'json', '--no-a11y'], io);
        expect(code).toBe(1);
        const report = JSON.parse(out.join('\n'));
        const v = report.violations.find((x: { rule: string }) => x.rule === 'analyze.noTargets');
        expect(v.detail).toContain('.crad');
        expect(report.passed).toBeGreaterThanOrEqual(0);
    });

    it('analyze: a page where no default selector matched is never a pass', async () => {
        const { io } = makeIo();
        const empty = new FakeSource((width) => makeSnapshot(width, new Map()));
        (io.resolveDriver as ReturnType<typeof vi.fn>).mockResolvedValue({ kind: 'fake', source: empty, close: async () => {} });
        expect(await main(['analyze', 'http://x', '-w', '1280', '--no-a11y'], io)).toBe(1);
    });

    it('analyze --out writes the report to a file', async () => {
        const { io, written, out } = makeIo();
        await main(['analyze', 'http://x', '-w', '1280', '-s', 'h1', '-f', 'sarif', '-o', 'report.sarif', '--no-a11y'], io);
        expect(written['report.sarif']).toContain('"2.1.0"');
        expect(out.join('\n')).toContain('report.sarif');
    });

    it('verify derives the sweep from the contract and reports violations', async () => {
        const { io, out } = makeIo({ 'home.json': CONTRACT });
        const code = await main(['verify', 'home.json', 'http://x', '-f', 'json'], io);
        expect(code).toBe(1); // noOverflow fails at 320
        const report = JSON.parse(out.join('\n'));
        expect(report.contract.name).toBe('home');
        expect(report.rules.some((r: { assert: string }) => r.assert === 'noOverflow')).toBe(true);
    });

    it('verify -f sarif emits SARIF with the contract rule ids', async () => {
        const { io, out } = makeIo({ 'home.json': CONTRACT });
        expect(await main(['verify', 'home.json', 'http://x', '-f', 'sarif'], io)).toBe(1);
        const sarif = JSON.parse(out.join('\n'));
        expect(sarif.version).toBe('2.1.0');
        const results = sarif.runs[0].results as { ruleId: string; message: { text: string } }[];
        expect(results.length).toBeGreaterThan(0);
        expect(results[0].ruleId).toContain('noOverflow'); // auto id rule-1-noOverflow
        expect(results[0].message.text).toContain('[home]');
    });

    it('verify surfaces loader errors (did-you-mean) with exit 2', async () => {
        const bad = JSON.stringify({ name: 'x', version: 1, rules: [{ assert: 'noOverfow', args: {} }] });
        const { io, err } = makeIo({ 'bad.json': bad });
        expect(await main(['verify', 'bad.json', 'http://x'], io)).toBe(2);
        expect(err.join('\n')).toContain('noOverflow'); // suggestion
    });

    it('init generates a contract from the page manifest and writes it', async () => {
        const { io, out, written } = makeIo();
        const manifest = [
            { id: 1, construct: 'style', target: 'h1', behavior: ['fontSize: fluid'], config: { fontSize: { value: 'fluid', min: 16, max: 32 } } },
            { id: 2, construct: 'breakpoints', target: ':root', behavior: [], config: { m: 320, d: 1280 } },
        ];
        const source = new FakeSource((width, selectors) => ({ ...makeSnapshot(width, new Map(selectors.map((s) => [s, [makeEl(s)]]))), manifest }));
        (io.resolveDriver as ReturnType<typeof vi.fn>).mockResolvedValue({ kind: 'fake', source, close: async () => {} });

        expect(await main(['init', 'http://x', '-o', 'gen.json'], io)).toBe(0);
        const contract = JSON.parse(written['gen.json']);
        expect(contract.viewport.widths).toEqual([320, 1280]);
        // the page-wide rules first, then what the constructs declare
        const asserts = contract.rules.map((r: { assert: string }) => r.assert);
        expect(asserts[0]).toBe('noOverflow');
        expect(asserts.filter((a: string) => a === 'noOverflow')).toHaveLength(1); // not duplicated from the manifest
        expect(asserts).toContain('monotonic');
        expect(asserts).toContain('continuous');
        expect(contract.baselines).toContainEqual({ selector: 'h1', prop: 'fontSize' });
        expect(out.join('\n')).toContain('rjs record gen.json'); // points to the next step
        expect(out.join('\n')).toContain('r$ constructs read from the page');
    });

    it('init works on a page that has never heard of r$ — the on-ramp', async () => {
        const { io, written, out } = makeIo();
        // no manifest anywhere: a plain page with a heading, prose and a link
        const source = new FakeSource((width, selectors) =>
            makeSnapshot(width, new Map(selectors.map((s) => [s, [makeEl(s)]]))),
        );
        (io.resolveDriver as ReturnType<typeof vi.fn>).mockResolvedValue({ kind: 'fake', source, close: async () => {} });

        expect(await main(['init', 'http://x', '-o', 'gen.json'], io)).toBe(0);
        const contract = JSON.parse(written['gen.json']);
        const ids = contract.rules.map((r: { id: string }) => r.id);
        // the rules that need neither a construct nor an invented selector
        expect(ids).toContain('no-bleed');
        expect(ids).toContain('tappable-links');
        expect(ids).toContain('readable-prose');
        expect(contract.baselines.length).toBeGreaterThan(0);
        expect(out.join('\n')).toContain('does not run @responsivejs/runtime');
    });

    it('record measures baselines and writes the contract back', async () => {
        const { io, written, out } = makeIo({ 'home.json': CONTRACT });
        const code = await main(['record', 'home.json', 'http://x'], io);
        expect(code).toBe(0);
        const recorded = JSON.parse(written['home.json']);
        const curve = recorded.baselines[0].curve as [number, number][];
        expect(curve.map(([w]) => w)).toEqual([320, 1280]);
        expect(curve[0][1]).toBe(320); // h1 width = min(viewport, 400)
        expect(curve[1][1]).toBe(400);
        expect(out.join('\n')).toContain('r$ ✓ recorded 1 baseline');
    });

    it('verify: a violated rule the author wrote fails, whatever its native severity', async () => {
        // sameHeight emits warnings natively; an authored rule without severity gates
        const c = JSON.stringify({ version: 1, viewport: { widths: [1280] }, rules: [{ assert: 'sameHeight', args: { a: 'h1', b: '.card' } }] });
        const { io } = makeIo({ 'c.json': c });
        expect(await main(['verify', 'c.json', 'http://x'], io)).toBe(1);
    });

    it('verify: severity warning passes, --strict fails it', async () => {
        const c = JSON.stringify({
            version: 1,
            viewport: { widths: [1280] },
            rules: [{ assert: 'sameHeight', args: { a: 'h1', b: '.card' }, severity: 'warning' }],
        });
        const lenient = makeIo({ 'c.json': c });
        expect(await main(['verify', 'c.json', 'http://x'], lenient.io)).toBe(0);
        const strict = makeIo({ 'c.json': c });
        expect(await main(['verify', 'c.json', 'http://x', '--strict'], strict.io)).toBe(1);
    });

    it('verify: a selector that matches nothing fails with contract.noTargets', async () => {
        const c = JSON.stringify({ version: 1, viewport: { widths: [320] }, rules: [{ assert: 'touchTarget', args: { selector: '.btn-primry' } }] });
        const { io, out } = makeIo({ 'c.json': c });
        expect(await main(['verify', 'c.json', 'http://x', '-f', 'json'], io)).toBe(1);
        const report = JSON.parse(out.join('\n'));
        expect(report.violations.map((v: { rule: string }) => v.rule)).toContain('contract.noTargets');
    });

    it('record keeps $aliases and refuses to write an empty baseline', async () => {
        const c = JSON.stringify({
            version: 1,
            viewport: { widths: [320, 1280] },
            selectors: { title: 'h1' },
            rules: [{ assert: 'visible', args: { selector: '$title' } }],
            baselines: [{ selector: '$title', prop: 'width' }],
        });
        const ok = makeIo({ 'c.json': c });
        expect(await main(['record', 'c.json', 'http://x'], ok.io)).toBe(0);
        const recorded = JSON.parse(ok.written['c.json']);
        expect(recorded.rules[0].args.selector).toBe('$title');
        expect(recorded.baselines[0].selector).toBe('$title');
        expect(recorded.baselines[0].curve).toEqual([[320, 320], [1280, 400]]);

        const withMissing = JSON.stringify({ ...JSON.parse(c), baselines: [{ selector: '.nope', prop: 'width' }] });
        const bad = makeIo({ 'm.json': withMissing });
        expect(await main(['record', 'm.json', 'http://x'], bad.io)).toBe(1);
        expect(bad.written['m.json']).toBeUndefined();
        expect(bad.err.join('\n')).toContain('.nope');
    });

    it('record without baselines[] fails with guidance', async () => {
        const noBaselines = JSON.stringify({ name: 'x', version: 1, rules: [{ assert: 'noOverflow', args: {} }] });
        const { io, err } = makeIo({ 'x.json': noBaselines });
        expect(await main(['record', 'x.json', 'http://x'], io)).toBe(2);
        expect(err.join('\n')).toContain('no baselines');
    });

    it('a library error is printed once, without a second r$ prefix', async () => {
        const { io, err } = makeIo();
        io.resolveDriver = vi.fn(async () => {
            throw new Error('r$: http://x answered HTTP 404 — refusing to measure an error page');
        });
        expect(await main(['analyze', 'http://x'], io)).toBe(2);
        expect(err[0]).toBe('r$ ✗ http://x answered HTTP 404 — refusing to measure an error page');
    });

    it('SARIF names the CLI version, and verify points at the contract file', async () => {
        const version = makeIo();
        await main(['--version'], version.io);

        const a = makeIo();
        await main(['analyze', 'http://x', '-w', '320', '-s', '.card', '-f', 'sarif', '--no-a11y'], a.io);
        expect(JSON.parse(a.out.join('\n')).runs[0].tool.driver.version).toBe(version.out[0]);

        const v = makeIo({ 'c.json': CONTRACT });
        await main(['verify', 'c.json', 'http://x', '-f', 'sarif'], v.io);
        const result = JSON.parse(v.out.join('\n')).runs[0].results[0];
        expect(result.locations[0].physicalLocation.artifactLocation.uri).toBe('c.json');
    });
});
