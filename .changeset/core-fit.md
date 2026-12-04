---
'@responsivejs/core': patch
---

**`fit(points, domain)`** — the inverse of `sample`: given measured `[width, value]` points, the
curve kind, min and max of the `fluid(min, max, { curve })` that draws them, with its RMSE. The
candidates are the curves the runtime writes; the simplest wins a near-tie. Exported from the root
and from `@responsivejs/core/fit`.
