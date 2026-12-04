# @responsivejs/devtool

> The r$ oracle in your DevTools — the closed loop, visualized. Private package (an
> extension is shipped as a build artifact, not an npm module).

> **Experimental.** The devtool is outside the 1.0 stability promise. It is not on npm or in the
> Chrome Web Store, and its UI and storage may change in any release. Its verdicts come from the
> same `@responsivejs/design` code the CLI uses.

## What the panel does

The **r$** panel has three tabs and a toolbar.

- **Quick check** — measures the live viewport through the in-page collector
  (`inspectedWindow.eval`) and judges it, no debugger needed. The *live* toggle re-runs it when
  the page's DOM changes (the extension's own highlight, picker and overlay are ignored); a
  live re-check never replaces a sweep's result.
- **Sweep page** — attaches `chrome.debugger` (through the background) and runs the REAL
  multi-width oracle: CDP viewport emulation + the same `cdpSweep`/`analyzeStore` the CLI
  uses, over the same landmark selectors. Identical measurements, identical verdicts. A run
  that measured nothing says **NOTHING MEASURED**, never a pass.
- **Page report** — score HUD + grouped findings, provenance owners included. Click a
  finding to `inspect()` the element in the Elements panel.
- **Element f(width)** — pick an element on the page (or take `$0`) and see the *measured*
  `f(width)` of its properties plotted. *Container mode* resizes the element itself instead
  of the window — `f(containerWidth)` for a component, without the debugger. Pins hang off
  these curves.
- **Contract** — pinned curves become baselines; toggle rules and **Build contract** a
  loader-valid JSON for `rjs verify` in CI. Its widths are the pins' widths plus the sweep's
  (or the configured list) — never the single width of a quick check.
- **Overlay** — injects the `browser-global` bundle and mounts `<rjs-overlay>` on the page.

The **Elements sidebar** measures `f(width)` for the selected element, optionally on every
selection change.

Behavior worth knowing:

- **One debugger owner per tab.** Panel and sidebar queue for the tab's `chrome.debugger`
  session in the background; closing DevTools releases what that window held. A detach from
  outside (the user cancelling the banner) fails the running sweep instead of hanging it.
- **Pins are per page** (origin + path), stored versioned; a `file:` page keys on its path.
  Pins recorded by earlier builds (keyed per origin) are not migrated.
- **Navigation cancels.** A sweep or pick whose page navigated is discarded, and an armed
  picker is removed.
- Widths are validated: an empty or non-numeric list is refused, not swept.
- **Top document only.** A `$0` selection inside an iframe is refused with a message (open
  the frame's URL in its own tab); measuring across frames is a known limit.

## Develop / install

```bash
pnpm -F @responsivejs/devtool build   # → dist/ (cleaned first; manifest version from package.json)
# chrome://extensions → Developer mode → Load unpacked → packages/devtool/dist
```

Open DevTools on any page → the **r$** panel.

## Testing

Unit (happy-dom, fake `chrome.*`): the debugger session owner (`debug-session`), panel state
(`panel-model`), persistence (`settings`), eval-error and port plumbing (`devtools-io`), plus
`engine`, `recorder`, `curve-svg`, `diff`, `picker`, `watch`, `highlight`, `select-element`,
`props`. E2E against real chromium: the engine through a Playwright `CDPSession` standing in
for the `chrome.debugger` hop (the production `cdpSweep` path), and the **built** bundle —
`dist/panel.html` loaded with a fake `chrome`, so a minification or wiring break fails CI.

Not covered automatically: the extension inside real Chrome (Load unpacked). Verify the shell by
hand after changes to `background`, `devtools` or the manifest:

1. `pnpm -F "@responsivejs/devtool..." build`. The `...` builds its dependencies first; the
   bundle copies `design`'s built `browser-global.js`. Then, in `chrome://extensions`, **Load
   unpacked** `packages/devtool/dist`. The extension loads with no error badge.
2. Open any page, then DevTools: an **r$** panel is there.
3. **Quick check**: a report with an E/W count, at the current width.
4. **Sweep page**: Chrome shows the debugging banner while it runs. The sweep reports several
   widths, and the banner goes away when it ends. Closing DevTools during a sweep also releases
   it.
5. **Element f(width)**: pick an element; curves are plotted. Pin one.
6. **Contract → Build contract**: JSON that `rjs verify` accepts.
7. **Overlay**: an `r$` badge appears on the page, and clicking it toggles its panel. Pressing
   the **Overlay** button a second time adds no second badge.
8. Reload the extension: no error in `chrome://extensions` → Errors.

License: MPL-2.0
