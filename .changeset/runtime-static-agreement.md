---
'@responsivejs/runtime': patch
---

**The static and JS halves agree at every width, fractional ones included.**

- `breakpoint.below()` without a fallback and `breakpoint.between()` now compile to `(width < N)` instead of `max-width: N-1px`. Before, the gap (N-1, N) went to neither branch in CSS but to the branch in JS. The gap is real: container widths are fractional.
- Container-bound values no longer round the container's width. A 399.84px container now counts as below a 400px threshold, as `@container` sees it.
- Numbers on grid lines (`grid-column`, `grid-row-*`, `grid-area`), counts (`animation-iteration-count`, `line-clamp`), `tab-size` and SVG opacities no longer get `px`. Before, `px` made the declaration invalid.
- Custom property names are kept as written: `--gapSize` stays `--gapSize`.
- A `</` inside a value is emitted as `<\/`, so `renderStatic()` output cannot close the `<style>` a server inlines it into.
- With a single configured breakpoint, `fluid()` without `from`/`to` throws at the call site with an explanation. Before, it resolved as a step in JS and threw at emission.
