---
'@responsivejs/design': patch
'@responsivejs/core': patch
---

**Contrast is measured as the user sees it.** Four ways the collector passed unreadable text:

- A translucent element measured first no longer leaks its background into its siblings: each node caches its own composite.
- `oklch()`, `lab()` and `color()` backgrounds are no longer read as transparent. The engine resolves every computed color to sRGB, which matters for Tailwind v4.
- `color(srgb …)` text, which is what `color-mix()` and relative colors compute to, is no longer treated as opaque black.
- `opacity` on the text and on its ancestors, up to the node that paints the background, now fades the text.

Core `contrastRatio` now composites a translucent background over the white canvas instead of reading it as opaque.
