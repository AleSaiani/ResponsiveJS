# @responsivejs/runtime

## 1.0.1

### Patch Changes

- [#53](https://github.com/AleSaiani/ResponsiveJS/pull/53) [`9e477da`](https://github.com/AleSaiani/ResponsiveJS/commit/9e477da7525df0f9c280b13e1ac268e72a5acfc0) Thanks [@AleSaiani](https://github.com/AleSaiani)! - Analyze can refine sampled widths with `--adaptive` and `--max-samples`. The design package
  adds `verifyScenarios` for isolated Playwright runs.
  
  Contract verification now fails empty runs and missing score scopes. Diagnostics no longer
  inflate failed check counts. Empty baseline tolerances and percentage-only comparisons
  against zero use the default 2px limit.
  
  Scopes release all handles even after cleanup errors. Bundlers can drop the callable
  namespace when consumers import individual runtime functions.

## 1.0.0

### Patch Changes

- [#37](https://github.com/AleSaiani/ResponsiveJS/pull/37) [`1abe294`](https://github.com/AleSaiani/ResponsiveJS/commit/1abe294f0a39c2aaaad6c3914df3e7faec44dd0b) Thanks [@AleSaiani](https://github.com/AleSaiani)! - **Breaking — Node 20 is no longer supported.** Every package now declares `engines.node >=22.12`,
  and `rjs doctor` flags anything older. Node 20 reached end of life in April 2026; CI no longer
  tests it. Browser code is unaffected: the floor applies to the tools that run in Node
  (`cli`, `design`) and to installs that enforce `engines`.

- [#48](https://github.com/AleSaiani/ResponsiveJS/pull/48) [`a257bd4`](https://github.com/AleSaiani/ResponsiveJS/commit/a257bd49ea9b98243900fe0ca6aeb13e03a4d92f) Thanks [@AleSaiani](https://github.com/AleSaiani)! - **1.0.0 — stable.** Semver now covers the documented API of the eight packages, including the `rjs` commands, flags and exit codes. It also covers the contract format (`"version": 1`) and the report and store JSON (`"formatVersion": 1`). The aesthetic score values, `calibrate()` and the devtool extension stay experimental. Coming from `1.0.0-alpha.0` or `alpha.1`? Every breaking change is listed, with what to change, in [Migrating to 1.0](https://responsivejs.com/docs/guides/migrating-to-1.0).

- [#44](https://github.com/AleSaiani/ResponsiveJS/pull/44) [`e0bfe05`](https://github.com/AleSaiani/ResponsiveJS/commit/e0bfe055e104b24c089aefb08519b22667558342) Thanks [@AleSaiani](https://github.com/AleSaiani)! - **The static and JS halves agree at every width, fractional ones included.**
  
  - `breakpoint.below()` without a fallback and `breakpoint.between()` now compile to `(width < N)` instead of `max-width: N-1px`. Before, the gap (N-1, N) went to neither branch in CSS but to the branch in JS. The gap is real: container widths are fractional.
  - Container-bound values no longer round the container's width. A 399.84px container now counts as below a 400px threshold, as `@container` sees it.
  - Numbers on grid lines (`grid-column`, `grid-row-*`, `grid-area`), counts (`animation-iteration-count`, `line-clamp`), `tab-size` and SVG opacities no longer get `px`. Before, `px` made the declaration invalid.
  - Custom property names are kept as written: `--gapSize` stays `--gapSize`.
  - A `</` inside a value is emitted as `<\/`, so `renderStatic()` output cannot close the `<style>` a server inlines it into.
  - With a single configured breakpoint, `fluid()` without `from`/`to` throws at the call site with an explanation. Before, it resolved as a step in JS and threw at emission.
- Updated dependencies [[`35d604e`](https://github.com/AleSaiani/ResponsiveJS/commit/35d604e935de009954ecee0c6edf615e8dbdc952), [`91f8e24`](https://github.com/AleSaiani/ResponsiveJS/commit/91f8e248a3f160a618993b5a52b1afca3f8657e9), [`8821604`](https://github.com/AleSaiani/ResponsiveJS/commit/88216047b9a9a8107e162112424c59a104106ebd), [`1abe294`](https://github.com/AleSaiani/ResponsiveJS/commit/1abe294f0a39c2aaaad6c3914df3e7faec44dd0b), [`a257bd4`](https://github.com/AleSaiani/ResponsiveJS/commit/a257bd49ea9b98243900fe0ca6aeb13e03a4d92f), [`ba9f356`](https://github.com/AleSaiani/ResponsiveJS/commit/ba9f35602a90a17305d53c2961d1c3187b38d8f3)]:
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
