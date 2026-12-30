---
"@responsivejs/design": minor
"@responsivejs/cli": minor
"@responsivejs/runtime": patch
---

Analyze can refine sampled widths with `--adaptive` and `--max-samples`. The design package
adds `verifyScenarios` for isolated Playwright runs.

Contract verification now fails empty runs and missing score scopes. Diagnostics no longer
inflate failed check counts. Empty baseline tolerances and percentage-only comparisons
against zero use the default 2px limit.

Scopes release all handles even after cleanup errors. Bundlers can drop the callable
namespace when consumers import individual runtime functions.
