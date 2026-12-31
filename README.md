# ResponsiveJS (`r$`)

[![CI](https://github.com/AleSaiani/ResponsiveJS/actions/workflows/ci.yml/badge.svg)](https://github.com/AleSaiani/ResponsiveJS/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@responsivejs/runtime?color=cb3837&label=npm)](https://www.npmjs.com/package/@responsivejs/runtime)
[![License: MPL-2.0](https://img.shields.io/badge/License-MPL--2.0-blue.svg)](LICENSE)

**Your layout is a function of width. Treat it like one — then measure whether the browser
agreed.**

Two halves of one model, `value = f(width)`: *author* the responsive behavior CSS cannot
express, and *verify* the rendered result at every width with an exit code your CI can fail on.

📖 **[responsivejs.com](https://responsivejs.com)** — docs, live demos and the API reference.
Everything is also in [`docs/`](docs/README.md), which is where the site reads it from.

> **1.0 — stable.** Semver covers the API, the contract format and the report JSON. See
> [Stability](#stability) for what it does not cover. Coming from an alpha? Read
> [Migrating to 1.0](docs/guides/migrating-to-1.0.md).

---

## 30 seconds, nothing installed

Point it at a site you already have. No import, no config, no decision:

```bash
npx @responsivejs/cli analyze https://your-site.com -w 320,375,768,1024,1280,1920
```

Real output, on a small page with three ordinary mistakes:

```
r$ ✗ fail — 13 errors, 0 warnings, 0 info (74 checks)

  noOverflow (3 across 1 element)
    document @320,375,768px — the page scrolls horizontally: content reaches 789px
    in a 320px viewport (+469px). Something wider than the viewport is not inside
    a scroll container.
  contrastRatio (4 across 1 element)
    p[1] @320,375,768,1280px — contrast=2.32:1 < 4.5:1 (AA)
  touchTarget (6 across 2 elements)
    a[href][0] @320,375,768px — 55x16px < 24x24px
    button[0] @320,375,768px — 72x16px < 24x24px

  fixes available: 2
```

Exit `0` pass, `1` violations. Every finding carries the element, the width, the measured
numbers and — where an honest one exists — a fix labelled `exact`, `heuristic` or
`runtime-patch`. `-f json` or `-f sarif` for machines.

Liked what it found? [Pin it as a contract](docs/adopting.md) and gate it in CI — still without
writing a line of r$.

## What it does that CSS cannot

**A breakpoint that cannot rot.** The number in `@media (max-width: 843px)` is a guess about
content: add a link, translate to German, change the font, and it is wrong. Measure instead:

```typescript
r$.geometry('.site-nav', { wrapped: r$.whenWraps });
```
```css
.site-nav[data-wrapped]           { visibility: hidden; height: 0; overflow: hidden; }
.site-nav[data-wrapped] ~ .burger { display: block; }
```

**JS states the fact, CSS decides what it means.** Same shape for the things CSS has no selector
for: `whenTruncated` (text really got clipped), `whenStuck` (a sticky element is pinned right
now), `whenOverflows`, `whenCollides`, `linesOf`.

**A value that scales, compiled to CSS.** Linear fluid values ship as a static `clamp()` — zero
JavaScript at runtime — and the JS half runs only for what CSS can't do: curves, colour ramps in
OKLab, cross-element relations.

```typescript
r$('.card', { padding: r$.fluid(12, 36) });   // → clamp(12px, calc(…vw), 36px)
```

**A layout rule your CI can fail on.** What the page promises about itself, as reviewable JSON:

```bash
npx @responsivejs/cli init   https://your-site.com -o site.contract.json   # works on ANY page
npx @responsivejs/cli record site.contract.json https://your-site.com      # pin today's curves
npx @responsivejs/cli verify site.contract.json http://localhost:4173/     # the gate
```

## It found real bugs in the site you are reading about

This documentation site is built with r$ and verified by r$ in CI, against its own contract.
Doing that caught, in our own code: a semi-transparent code chip failing AA once composited
over what was actually painted behind it; a nav title measuring 17×64 against the WCAG 24px
floor; `grid-template-columns: 1fr` silently meaning `minmax(auto, 1fr)` and pushing a code
block past the viewport — twice, in two different components.

None of those are visible in a screenshot review. All of them are one exit code away.

## Find layout changes and try fixes

These commands are in the current source tree. Run `pnpm install` and `pnpm build` first,
then use the built CLI with a running site and a [browser driver](docs/api/cli.md#drivers).

```bash
node packages/cli/dist/bin.js discover http://localhost:3000 -s ".grid" --max-samples 40
node packages/cli/dist/bin.js diff http://localhost:3000 http://localhost:4173 -s "h1" --tolerance 2
node packages/cli/dist/bin.js analyze http://localhost:3000 --adaptive --suggest -f json
```

`discover` estimates where layout states change. `diff` reports geometry changes and
fails on new or worsened errors. Add `--strict` to gate on geometry changes too.
`--suggest` tests temporary CSS, removes it and keeps the original exit code.
Check [sampling limits and trial results](docs/agents/validation-reference.md#layout-tools)
before applying a change.

## Packages

| Package | What it is |
| --- | --- |
| [`@responsivejs/cli`](packages/cli) | Start here for `analyze`, `discover`, `diff`, `audit`, `init`, `record`, `verify`, `snippet` and `doctor`. |
| [`@responsivejs/mcp`](packages/mcp) | Seven tools for MCP clients over stdio. Requires Chromium and explicit allowed origins. |
| [`@responsivejs/runtime`](packages/runtime) | Authoring: `value = f(width)`, viewport and container, CSS-first. ~17 kB gzip standalone. |
| [`@responsivejs/design`](packages/design) | The oracle: constraints, WCAG checks, provenance, reports with fixes. Driver-pluggable. |
| [`@responsivejs/contract`](packages/contract) | The contract DSL: declarative, serializable, JSON-Schema'd. |
| [`@responsivejs/core`](packages/core) | The shared math: geometry, curves, stats, colour, typography. Pure, zero-dep. |
| [`@responsivejs/react`](packages/react) · [`/vue`](packages/vue) · [`/angular`](packages/angular) | Lifecycle bindings. The declaration is identical in all three. |
| [`devtool`](packages/devtool) | **Experimental.** Chrome extension: width sweep, per-property `f(width)` inspector, element picker, contract recorder. Loaded unpacked, not on npm. |

ESM-only · Node ≥ 22.12. Playwright and axe-core are optional peers of `design`.
The MCP server uses Playwright directly.

## Stability

From 1.0, semver covers:

- **The documented API of the eight npm packages** above (devtool excluded). That includes the
  `rjs` commands, flags and exit codes.
- **The contract format**, `"version": 1`, and its
  [JSON Schema](packages/contract/schema/design-contract.v1.json).
- **The report and store JSON**, `"formatVersion": 1`. A new optional field or a new constraint is
  additive and keeps the version. Read reports tolerantly.

Outside semver, free to change in any release:

- the **aesthetic score values** and `calibrate()`. The score is a heuristic: the CLI computes
  it only with `--score`. A contract's `score` section keeps its stable format, but the numbers
  it compares against can move in any release, so gate on them knowingly;
- the **devtool** extension. It is experimental and not published to npm.

One more thing to know when you pin a version: a release may make the oracle *more accurate*,
and an accurate measurement can fail a page that passed before. For example, contrast is now
measured through `opacity` and modern color spaces. Such fixes ship as **minor** releases, each
in the changelog with its reason; a patch never makes a passing page fail. Use `~1.x.y` in CI
and the verdict only moves when you upgrade on purpose.

## Documentation

| | |
| --- | --- |
| [Getting started](docs/getting-started.md) | one command, nothing installed |
| [Adopting r$ in an existing site](docs/adopting.md) | measure → contract → CI gate → *then* constructs |
| [The tutorial](docs/tutorial.md) | the other direction: empty page → verified landing, ~30 min |
| [Why r$ (and when not to)](docs/why.md) | "I can write `clamp()` myself", Percy, axe, container queries |
| [Troubleshooting](docs/troubleshooting.md) | by symptom |
| [The pattern catalog](docs/guides/case-studies.md) | every construct on a real problem |
| [API reference](docs/README.md) | runtime · design · contract · cli · core · adapters |

## For AI agents

For MCP clients, follow the [server setup guide](packages/mcp/README.md).
Set `RJS_MCP_ORIGINS` to the trusted page and asset origins. The server rejects all
tool URLs until you configure it.

Use `pass` or `clean` to gate on the JSON report. Inspect `violations` for findings,
`fixes` for exact CSS suggestions and `trials` for the results of `--suggest`.
When provenance is available, a violation can identify the owning construct and its source.

The docs site publishes source markdown rather than HTML to scrape:
[`llms.txt`](https://responsivejs.com/llms.txt) as the index,
[`llms-full.txt`](https://responsivejs.com/llms-full.txt) for a single fetch, and a `.md` twin of
every page. In Claude Code, [`plugins/responsivejs`](plugins/responsivejs/README.md) adds two
skills and an `/rjs-audit` command:

```
/plugin marketplace add AleSaiani/ResponsiveJS
/plugin install responsivejs@responsivejs
```

## Roadmap

**Shipped**: the math (`core`), the authoring runtime with geometry predicates, fluid tokens,
container-aware values and typed breakpoints; the oracle with WCAG checks, provenance and
contracts; the `rjs` CLI; React / Vue / Angular bindings; the DevTools extension.

**Next**, in order:

- **The library talks while you code** — an oscillation detector for the measure-what-you-restyle
  trap, an in-page dev overlay, and `rjs dev` watching your dev server and printing only the
  delta since your last save.
- **Source edits** — a future `rjs fix` could write approved changes to source.
  Today `analyze --suggest` tests CSS in the browser only.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Node ^22.22.3, ^24.15 or ≥ 26 and pnpm. `pnpm test` runs
the unit suites; `pnpm test:e2e` runs against real Chromium. In CI, the runtime's `css-js` and
`container` e2e suites also run in Firefox and WebKit (locally: `RJS_E2E_BROWSER`, see
[AGENTS.md](AGENTS.md)).

## License

[MPL-2.0](LICENSE). **Every file in this repository is subject to the Mozilla Public License,
v. 2.0** unless that file says otherwise — the notice lives here rather than at the top of each
file, which is the placement the license itself contemplates (Exhibit A). A copy ships inside
every published package.

What that means in practice: MPL is copyleft **per file**, not per project. You can use these
packages in a closed-source product with no obligation on your own code. If you modify a file
that came from here and distribute it, that file's source has to stay available under the same
license. Linking, importing and bundling are not modifications.
