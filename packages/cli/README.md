# @responsivejs/cli

> The command line of [`r$`](https://github.com/AleSaiani/ResponsiveJS): audit, verify and
> record responsive design on any URL — zero setup, machine-readable, agent-loop-ready.

```bash
npx @responsivejs/cli analyze https://example.com -w 320,768,1280
```

The binary is **`rjs`**. Exit codes: `0` pass, `1` violations, `2` usage/run error.

```
rjs analyze <url>              sweep + oracle (constraints + a11y; --score adds the heuristic)
rjs discover <url>             find sampled layout transitions
rjs diff <before> <after>      compare geometry and constraint violations
rjs audit <url>                one-shot self-contained HTML report with screenshots
                               (--crawl same-origin pages, --vs competitor)
rjs verify <contract> <url>    execute a design contract against a live page
rjs record <contract> <url>    measure and pin baseline curves into the contract
rjs init <url>                 generate a contract from the page (and its r$ constructs, if any)
rjs snippet                    emit the injectable browser bundle (--bookmarklet)
rjs doctor                     check drivers and environment readiness
```

Use console or JSON output for discovery, comparisons and CSS trials.
Regular analysis and contract verification also support SARIF.

```bash
rjs discover http://localhost:3000 -s ".grid" --max-samples 40
rjs diff http://localhost:3000 http://localhost:4173 -s "h1" --strict --tolerance 2
rjs analyze http://localhost:3000 --adaptive --suggest -f json
```

Discovery reports observed ranges. Breakpoints can fall between samples.
Diff pairs selector matches in DOM order. Use stable selectors and add `--strict`
to fail on state changes or geometry changes beyond the pixel tolerance.
CSS trials preserve the original exit code and remove each temporary stylesheet.

## Drivers

`--driver auto` (default) picks the first available:

- **playwright** — chromium via the optional `playwright` peer; the CI driver.
- **[agent-browser](https://github.com/vercel-labs/agent-browser)** — Vercel's browser CLI:
  audits any live URL with nothing installed in the target project. Oversized injections
  (axe is ~500K) are chunked through the eval seam automatically.

## The record → verify loop

`verify`/`record` derive the whole sweep (selectors, widths, height) from the contract itself:

```bash
rjs record home.contract.json https://staging.example.com   # pin today's geometry
rjs verify home.contract.json https://pr-42.example.com     # regressions exit 1
```

A rule without `severity` gates as an error; a selector that matches nothing fails as
`contract.noTargets`; `--strict` fails on warnings too.

Full reference: [docs/api/cli.md](https://github.com/AleSaiani/ResponsiveJS/blob/main/docs/api/cli.md) ·
License: MPL-2.0
