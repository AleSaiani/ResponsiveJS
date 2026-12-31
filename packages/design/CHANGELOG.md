# @responsivejs/design

## 1.1.0

### Minor Changes

- [#53](https://github.com/AleSaiani/ResponsiveJS/pull/53) [`9e477da`](https://github.com/AleSaiani/ResponsiveJS/commit/9e477da7525df0f9c280b13e1ac268e72a5acfc0) Thanks [@AleSaiani](https://github.com/AleSaiani)! - Analyze can refine sampled widths with `--adaptive` and `--max-samples`. The design package
  adds `verifyScenarios` for isolated Playwright runs.
  
  Contract verification now fails empty runs and missing score scopes. Diagnostics no longer
  inflate failed check counts. Empty baseline tolerances and percentage-only comparisons
  against zero use the default 2px limit.
  
  Scopes release all handles even after cleanup errors. Bundlers can drop the callable
  namespace when consumers import individual runtime functions.

- [#53](https://github.com/AleSaiani/ResponsiveJS/pull/53) [`9e477da`](https://github.com/AleSaiani/ResponsiveJS/commit/9e477da7525df0f9c280b13e1ac268e72a5acfc0) Thanks [@AleSaiani](https://github.com/AleSaiani)! - Discover sampled layout transitions, compare releases at matching widths and trial
  temporary CSS with `rjs discover`, `rjs diff` and `rjs analyze --suggest`.
  The new stdio MCP server exposes seven tools for measurement and validation.

## 1.0.0

### Patch Changes

- [#46](https://github.com/AleSaiani/ResponsiveJS/pull/46) [`35d604e`](https://github.com/AleSaiani/ResponsiveJS/commit/35d604e935de009954ecee0c6edf615e8dbdc952) Thanks [@AleSaiani](https://github.com/AleSaiani)! - **Contract fixes from the pre-1.0 audit.**
  
  - **Breaking — `ContractBuilder.toJSON()` returns the contract object, not a string.** This follows the `JSON.stringify` protocol. Before, a builder nested in another object was serialized as an escaped string. To write a file, use `JSON.stringify(builder, null, 2)`.
  - An authored rule whose targets exist but that ran zero checks now fails as `contract.noTargets`, and its detail says it "checked nothing". One example is `breakpointSafe` with no swept width near its breakpoint. Before, it passed without measuring anything.
  - The loader is as strict as the published schema. It now rejects:
    - a non-string `name` or `description` (contract or rule);
    - `args: null`;
    - empty selector or number lists, which checked nothing.
  - A derived rule id (`rule-<n>-<assert>`) never collides with an explicit one: it gets a `-2` suffix instead. The builder and verification now share one derivation, `withRuleIds`, which is exported.
  - `StoreQuery.at()` picks the nearest *measured* width. If the store has none, it throws a clear error instead of a `TypeError`.
  - `storeFromJSON` checks the shape of what it is given and names the field that is wrong.

- [#43](https://github.com/AleSaiani/ResponsiveJS/pull/43) [`91f8e24`](https://github.com/AleSaiani/ResponsiveJS/commit/91f8e248a3f160a618993b5a52b1afca3f8657e9) Thanks [@AleSaiani](https://github.com/AleSaiani)! - **Contrast is measured as the user sees it.** Four ways the collector passed unreadable text:
  
  - A translucent element measured first no longer leaks its background into its siblings: each node caches its own composite.
  - `oklch()`, `lab()` and `color()` backgrounds are no longer read as transparent. The engine resolves every computed color to sRGB, which matters for Tailwind v4.
  - `color(srgb …)` text, which is what `color-mix()` and relative colors compute to, is no longer treated as opaque black.
  - `opacity` on the text and on its ancestors, up to the node that paints the background, now fades the text.
  
  Core `contrastRatio` now composites a translucent background over the white canvas instead of reading it as opaque.

- [#37](https://github.com/AleSaiani/ResponsiveJS/pull/37) [`1abe294`](https://github.com/AleSaiani/ResponsiveJS/commit/1abe294f0a39c2aaaad6c3914df3e7faec44dd0b) Thanks [@AleSaiani](https://github.com/AleSaiani)! - **Breaking — Node 20 is no longer supported.** Every package now declares `engines.node >=22.12`,
  and `rjs doctor` flags anything older. Node 20 reached end of life in April 2026; CI no longer
  tests it. Browser code is unaffected: the floor applies to the tools that run in Node
  (`cli`, `design`) and to installs that enforce `engines`.

- [#45](https://github.com/AleSaiani/ResponsiveJS/pull/45) [`5cce33e`](https://github.com/AleSaiani/ResponsiveJS/commit/5cce33e92a7253a2bdd13c7a4924f8ed9b85e02c) Thanks [@AleSaiani](https://github.com/AleSaiani)! - **Oracle fixes from the pre-1.0 audit.**
  
  - `minSize` no longer checks inline non-replaced boxes. `min-height` does not apply to a link in prose, so a design-system profile flagged every `a[href]` in running text with a violation no fix could satisfy. Inline replaced elements (`img`, `input`, …) are still checked.
  - `LiveValidator.scoreAt(width)` no longer wipes every collected width and returns the score of an empty layout when `width` was never measured. Now it measures the current width on demand and throws for any other unmeasured width. Each `attach()` starts a fresh in-page store.
  - `designSystem.profile` only accepts bundled profile names. `"constructor"` and other `Object.prototype` keys are no longer looked up.
  - `storeToJSON`/`storeFromJSON` keep the runtime provenance manifest, per snapshot and per store. Before, a store that crossed a process boundary lost its ownership data.
  - `calibrate()`: when every human score is the same, R² is undefined. It now reports 1 for an exact prediction and 0 otherwise. Before, float noise in the mean gave values like -6e32.
  - `<rjs-overlay>`: clicking the bookmarklet twice, moving the element, or running the snippet from `<head>` no longer throws. A second `mountOverlay()` reuses the overlay already on the page.

- [#48](https://github.com/AleSaiani/ResponsiveJS/pull/48) [`a257bd4`](https://github.com/AleSaiani/ResponsiveJS/commit/a257bd49ea9b98243900fe0ca6aeb13e03a4d92f) Thanks [@AleSaiani](https://github.com/AleSaiani)! - **1.0.0 — stable.** Semver now covers the documented API of the eight packages, including the `rjs` commands, flags and exit codes. It also covers the contract format (`"version": 1`) and the report and store JSON (`"formatVersion": 1`). The aesthetic score values, `calibrate()` and the devtool extension stay experimental. Coming from `1.0.0-alpha.0` or `alpha.1`? Every breaking change is listed, with what to change, in [Migrating to 1.0](https://responsivejs.com/docs/guides/migrating-to-1.0).

- [#39](https://github.com/AleSaiani/ResponsiveJS/pull/39) [`ba9f356`](https://github.com/AleSaiani/ResponsiveJS/commit/ba9f35602a90a17305d53c2961d1c3187b38d8f3) Thanks [@AleSaiani](https://github.com/AleSaiani)! - The JSON formats say what they are, before 1.0 freezes them.
  
  **Breaking:**
  
  - **`Violation.width` is optional.** A violation that belongs to no single width — `contract.noTargets`,
    `analyze.noTargets`, `contract.noChecks`, a score checked on the average — has no `width` key,
    instead of `width: 0`. `summary.byWidth` counts only violations that have one.
  - **A contract sweeps one axis.** `viewport` and `container` together are rejected by the loader and
    the JSON Schema; before, `container` silently won.
  
  **Added:**
  
  - `formatVersion: 1` on `UnifiedReport`, `ContractReport` and serialized stores. `storeFromJSON`
    refuses a version it does not know and still reads stores written before this field existed.
  - `axis: 'viewport' | 'container'` on both reports, on `SnapshotStore` (absent: viewport) and on
    serialized stores. A harness sweep marks its store `container`; `MeasurementSource.axis` says
    what a source's `setViewport` resizes.
- Updated dependencies [[`35d604e`](https://github.com/AleSaiani/ResponsiveJS/commit/35d604e935de009954ecee0c6edf615e8dbdc952), [`91f8e24`](https://github.com/AleSaiani/ResponsiveJS/commit/91f8e248a3f160a618993b5a52b1afca3f8657e9), [`8821604`](https://github.com/AleSaiani/ResponsiveJS/commit/88216047b9a9a8107e162112424c59a104106ebd), [`1abe294`](https://github.com/AleSaiani/ResponsiveJS/commit/1abe294f0a39c2aaaad6c3914df3e7faec44dd0b), [`a257bd4`](https://github.com/AleSaiani/ResponsiveJS/commit/a257bd49ea9b98243900fe0ca6aeb13e03a4d92f), [`ba9f356`](https://github.com/AleSaiani/ResponsiveJS/commit/ba9f35602a90a17305d53c2961d1c3187b38d8f3)]:
  - @responsivejs/contract@1.0.0
  - @responsivejs/core@1.0.0

## 1.0.0-alpha.1

### Patch Changes

- [#30](https://github.com/AleSaiani/ResponsiveJS/pull/30) [`24c3875`](https://github.com/AleSaiani/ResponsiveJS/commit/24c3875ed720aff3282c22d9a5904bb41d08660c) Thanks [@AleSaiani](https://github.com/AleSaiani)! - Honest verdicts, and both halves of a value agree.

  **Breaking — the gate is stricter, on purpose:**

  - **Contract rules without `severity` are errors.** An authored rule gates; `noOverflow` inside a
    scroll/clip container (warning) and `focusVisible` (info) keep their graded level. Set
    `severity: 'warning'` to opt a rule out of the exit code. `rjs verify --strict` (and `audit`)
    now honor the flag: warnings fail too.
  - **A rule that measured nothing fails.** A selector that matched no element at any width
    reports `contract.noTargets` (`hidden` excepted); `analyze` fails when no selector found
    anything; a page that answered an HTTP error exits 2 instead of being measured.
  - **`fluid(…, 'rem')` emits the right `clamp()`.** The slope is converted through the root
    font size (`configure({ rootFontSize })`, default 16). Before, a rem value stayed at its
    minimum at every width. `em`, `%`, `ch` and other units take the JS path.
  - **Call-site errors instead of silent wrong values:** `fluid()` with `from >= to`, with an
    unparseable color, an array with an `exponential`/`logarithmic` curve, or a conditional mixing
    container- and viewport-bound branches now throws.
  - **React:** `useResponsive`/`useGeometry`/`useTokens` take `deps` defaulting to `[]` and follow
    the element (late mount, ref re-pointed); `useBreakpoint` survives StrictMode.
  - **CLI:** `--score` is opt-in (the aesthetic score is a heuristic, never a gate).

  **Fixes:**

  - runtime: the unit travels with the value through breakpoints, transforms, `combine` and
    tokens; inline values are restored correctly whatever the dispose order; signals rethrow
    effect errors without stopping the flush; `releaseViewportHub()` re-arms live handles;
    container-bound arrays use `@container`.
  - design: contrast only on elements with their own text, "not determinable" over images and
    gradients; `breakpointSafe` flags only a real collapse; `touchTarget` fixes the failing side;
    `visible` means on screen; reports always carry `element`, `sources.measurement` names the
    driver; SARIF carries the tool version, and a `physicalLocation` when given the contract
    path; the Playwright, CDP and Eval sources wait for web fonts after a resize.
  - contract: the loader validates every section, with did-you-mean.
  - cli: one sweep pipeline for verify, record and init; `record` writes back only the curves and
    refuses an empty one; `init` works on any page, not only pages running the runtime.
  - core: `tryParseColor` returns `null` for what it cannot parse; more CSS color syntaxes.
  - vue/angular: composables follow the element; `inject*` resolves `DestroyRef` first (no
    orphaned construct outside an injection context).

- Updated dependencies [[`24c3875`](https://github.com/AleSaiani/ResponsiveJS/commit/24c3875ed720aff3282c22d9a5904bb41d08660c)]:
  - @responsivejs/core@1.0.0-alpha.1
  - @responsivejs/contract@1.0.0-alpha.1

## 1.0.0-alpha.0

### Major Changes

- [`3eec62f`](https://github.com/AleSaiani/ResponsiveJS/commit/3eec62feddde18723b12b6473cd0d4812ddac881) Thanks [@AleSaiani](https://github.com/AleSaiani)! - First public alpha of ResponsiveJS (`r$`).

  One model — **`value = f(width)`**, viewport _and_ container — with two halves that close a
  loop: **author** responsive behavior CSS cannot express, then **verify** the rendered result
  by measurement.

  **Authoring (`runtime`)** — `r$` is one callable namespace. Fluid values compile to static
  `clamp()`/`@media` wherever CSS suffices (the CSS-first contract) and fall back to a single
  shared reactive graph only for what CSS cannot express: non-linear curves, colors,
  **geometry state** (`whenWraps`, `whenStuck`, `whenTruncated`, `whenOverflows`, `linesOf`,
  `whenCollides` → data-attributes your stylesheet reacts to), and **cross-element relations**
  (`fromElement`, `sync`, `ratio`). Typed breakpoints turn a typo into a compile error; the
  token bridge exports the scale as `clamp()` on `:root` and as DTCG JSON. Every construct
  returns a handle that restores exactly what it changed — including inline values that
  pre-existed it. `observe()` keeps a selector bound in SPAs, `scope()` disposes a component's
  constructs together, `renderStatic()` gives a server the whole stylesheet, and
  `@responsivejs/runtime/global` is the same API as a plain `<script>` (~15.5 kB gzip).

  **Verification (`design` + `contract` + `cli`)** — measure a page (or a **component**, by
  resizing its harness) across widths, then judge it: 27 constraints, WCAG contrast against
  _effective_ backgrounds, touch targets with DOM semantics, continuity checks on the measured
  curve, an experimental aesthetic score. Reports are machine-readable and exit-code gated;
  fixes declare whether they are `exact` (apply verbatim), `heuristic` (a direction), or a
  `runtime-patch` (edit the construct, not the CSS). Contracts make the intent executable and
  travel with the repo. `rjs` runs all of it on any URL — Playwright or agent-browser, zero
  setup — plus `audit` (self-contained HTML report with screenshots), `init` (a contract
  generated from your constructs) and `doctor`.

  **The loop** — constructs publish a provenance manifest, so a violation names the construct
  that owns the element and where it was declared. The agent patches the cause, not the symptom.

  **Adapters** — `@responsivejs/react`, `@responsivejs/vue` and `@responsivejs/angular` own the
  lifecycle: apply on mount, update in place, dispose on unmount. The Angular package is
  decorator-free on purpose, so it needs no Angular compilation step.

  Alpha: the API may still move. Everything documented is measured, and every example in the
  docs is verified against the built code.

### Patch Changes

- Updated dependencies [[`3eec62f`](https://github.com/AleSaiani/ResponsiveJS/commit/3eec62feddde18723b12b6473cd0d4812ddac881)]:
  - @responsivejs/core@1.0.0-alpha.0
  - @responsivejs/contract@1.0.0-alpha.0
