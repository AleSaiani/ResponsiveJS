---
'@responsivejs/core': patch
'@responsivejs/contract': patch
'@responsivejs/design': patch
---

The JSON formats say what they are, before 1.0 freezes them.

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
