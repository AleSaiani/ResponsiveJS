---
'@responsivejs/core': patch
'@responsivejs/runtime': patch
'@responsivejs/contract': patch
'@responsivejs/design': patch
'@responsivejs/cli': patch
'@responsivejs/react': patch
'@responsivejs/vue': patch
'@responsivejs/angular': patch
---

Honest verdicts, and both halves of a value agree.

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
