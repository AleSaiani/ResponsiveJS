# Migrating to 1.0

Every breaking or behavior-changing difference between `1.0.0-alpha.0` and `1.0.0`, with what
to change. Most of them make a check stricter, so a build that passed on an alpha can fail on
1.0 for a reason that was always true. Each item names the release that introduced it. The full
reasons are in each package's `CHANGELOG.md`.

## Install

- **Node 22.12 or newer** for the tools that run in Node (`cli`, `design`) and for installs that
  enforce `engines`. Node 20 is no longer supported. *(1.0)*
- `^1.0.0` now resolves. Prereleases were excluded from caret ranges, so drop any
  `1.0.0-alpha.N` pin you added to get one.

## Verdicts: what can newly fail

- **A contract rule without `severity` is an error** and fails `rjs verify`. Two rules keep
  their graded level: `noOverflow` inside a scroll or clip container (warning) and `focusVisible`
  (info). To keep a rule out of the exit code, add `severity: 'warning'`. `--strict` (in
  `verify` and `audit`) fails on warnings too. *(alpha.1)*
- **A rule that measured nothing fails** as `contract.noTargets`. *(alpha.1, extended in 1.0)*
  - *(alpha.1)* A selector that matched no element at any width. `hidden` is excepted.
  - *(1.0)* A rule that found its targets but ran zero checks:
    - `breakpointSafe` with no swept width near its breakpoint;
    - a `minSize` whose targets are all inline, non-replaced boxes (see below).

  Fix the selector, sweep the widths the rule needs, or remove the rule.
- `rjs analyze` fails when a selector you passed with `-s` matched nothing, and, without `-s`,
  when no selector matched anything. A page that answers with an HTTP error exits `2` instead of
  being measured. *(alpha.1)*
- **Contrast is measured as the user sees it.** These now count: `opacity` on the text and its
  ancestors, translucent backgrounds, `oklch()`/`lab()`/`color()` backgrounds and
  `color-mix()` text. Text that was unreadable but passed now fails. *(1.0)* Contrast is
  checked only on elements with their own text, and reported as not determinable over images and
  gradients. *(alpha.1)*
- `visible` means on screen, not merely rendered. *(alpha.1)*
- `breakpointSafe` flags only a real collapse, and a `touchTarget` fix names the side that fails.
  *(alpha.1)*
- `minSize` skips inline non-replaced boxes, such as a link in running text, because
  `min-height` does not apply to them. Inline `img`, `input` and other replaced elements are still
  checked. A design-system profile stops flagging prose links. A rule of your own whose targets
  are all inline now fails as "checked nothing" (above). Give those elements a box
  (`display: inline-block`) or drop the rule. *(1.0)*

## Contracts

- **`viewport` and `container` together are rejected.** A contract sweeps one axis. Before,
  `container` silently won. Split it into a page contract and a component contract. *(1.0)*
- **The loader is as strict as the JSON Schema.** It rejects a non-string `name` or
  `description`, `args: null` and empty selector or number lists. The error names the path.
  *(1.0)*
- **`ContractBuilder.toJSON()` returns the contract object**, not a string. *(1.0)*

  ```typescript
  // before
  writeFileSync('home.contract.json', builder.toJSON());
  // 1.0
  writeFileSync('home.contract.json', JSON.stringify(builder, null, 2));
  ```

- If an explicit rule id equals a derived one (`rule-<n>-<assert>`), the derived id now gets a
  `-2` suffix. Before, `build()` threw "duplicate rule id". *(1.0)*
- A `designSystem.profile` *name* must be one of the bundled profiles. Keys of
  `Object.prototype`, such as `"constructor"`, are no longer looked up. Inline profile objects are
  unchanged. *(1.0)*
- `rjs record` writes back only the baseline curves, and refuses to write an empty one.
  *(alpha.1)*

## Reports and stores

If you parse report JSON:

- **`Violation.width` is optional.** A violation that belongs to no single width has no
  `width` key. Before, it had `width: 0`. This applies to `contract.noTargets`,
  `analyze.noTargets`, `contract.noChecks` and a score checked on the average. Test for
  `'width' in v`, not for `v.width === 0`. `summary.byWidth` counts only violations that have a
  width. *(1.0)*
- New keys *(1.0)*:
  - reports always carry `formatVersion: 1` and `axis: 'viewport' | 'container'`;
  - serialized stores carry `formatVersion: 1`, and `axis` only for a container sweep (absent
    means viewport).

  `storeFromJSON` reads stores written before these fields existed, and refuses a
  `formatVersion` it does not know. It also rejects a value that is not a store, naming the
  field.
- The CLI computes the aesthetic score only with `--score`. `analyze()` and `analyzeStore()` in
  code still compute it unless you pass `score: false`. *(alpha.1)*

## Runtime

- **Call-site errors replace silent wrong values.** `fluid()` now throws for:
  - `from >= to`;
  - an unparseable color;
  - an array with an `exponential` or `logarithmic` curve;
  - only one configured breakpoint and no `from`/`to` of its own *(1.0)*.

  A conditional that mixes container-bound and viewport-bound branches also throws. *(alpha.1)*
- **`fluid(…, 'rem')` emits a correct `clamp()`.** Before, it stayed at its minimum at every
  width. If you tuned around the old output, re-check those sizes. The slope uses
  `configure({ rootFontSize })` (default 16). Values in `em`, `%`, `ch` and other units a clamp
  cannot convert move to the JS path: they are written inline instead of to the stylesheet.
  *(alpha.1)*
- Container-bound arrays switch segments with `@container`, not `@media`. *(alpha.1)*
- **"Below a breakpoint" compiles to `@media (width < 768px)`**, not `max-width: 767px`. This
  covers `breakpoint.below()` without a fallback and `breakpoint.between()`. The static half now
  agrees with the JS half at fractional widths. The range syntax needs Chrome 104, Firefox 63
  and Safari 16.4 or newer. A test that snapshots the emitted CSS will see the new text.
  *(1.0)*
- Container-bound values read the container's exact width. Before, it was rounded, so a
  399.84px container took the ≥ 400 branch. *(1.0)*
- Emitted CSS changes that can show up in snapshots *(1.0)*:
  - grid lines, counts and SVG opacities lose a wrong `px`;
  - `--customProperty` keeps its case;
  - `</` inside a value is emitted as `<\/`.

## Core

- `contrastRatio()` composites a translucent background over white instead of reading it as
  opaque. Ratios for translucent backgrounds change. *(1.0)*
- `stepped(values, breakpoints)` with unsorted breakpoints keeps each value with its own
  breakpoint. Before, it sorted the breakpoints alone and paired them with the wrong values.
  *(alpha.1)*
- `StoreQuery.at()` returns the nearest *measured* width, and throws on an empty store. *(1.0)*

## Design API

- `LiveValidator.scoreAt(width)` throws for a width that was never measured: `resizeTo` it
  first. Before, it cleared the store and returned the score of an empty page. The current width
  is measured on demand. Each `attach()` starts a fresh in-page store, so measurements from an
  earlier selector set no longer mix in. *(1.0)*

## Adapters

- React: no signature change. `useResponsive` and `useGeometry` now follow the element: a late
  mount or a re-pointed ref is picked up. `useBreakpoint` survives StrictMode. A `key` you added
  to force a remount is no longer needed. *(alpha.1)*
- Vue and Angular: composables follow the element. `inject*` resolves `DestroyRef` first, so no
  construct is orphaned outside an injection context. *(alpha.1)*
