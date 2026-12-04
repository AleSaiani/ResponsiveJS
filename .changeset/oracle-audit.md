---
'@responsivejs/design': patch
---

**Oracle fixes from the pre-1.0 audit.**

- `minSize` no longer checks inline non-replaced boxes. `min-height` does not apply to a link in prose, so a design-system profile flagged every `a[href]` in running text with a violation no fix could satisfy. Inline replaced elements (`img`, `input`, …) are still checked.
- `LiveValidator.scoreAt(width)` no longer wipes every collected width and returns the score of an empty layout when `width` was never measured. Now it measures the current width on demand and throws for any other unmeasured width. Each `attach()` starts a fresh in-page store.
- `designSystem.profile` only accepts bundled profile names. `"constructor"` and other `Object.prototype` keys are no longer looked up.
- `storeToJSON`/`storeFromJSON` keep the runtime provenance manifest, per snapshot and per store. Before, a store that crossed a process boundary lost its ownership data.
- `calibrate()`: when every human score is the same, R² is undefined. It now reports 1 for an exact prediction and 0 otherwise. Before, float noise in the mean gave values like -6e32.
- `<rjs-overlay>`: clicking the bookmarklet twice, moving the element, or running the snippet from `<head>` no longer throws. A second `mountOverlay()` reuses the overlay already on the page.
