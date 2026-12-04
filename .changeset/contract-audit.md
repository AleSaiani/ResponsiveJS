---
'@responsivejs/contract': patch
'@responsivejs/design': patch
'@responsivejs/core': patch
---

**Contract fixes from the pre-1.0 audit.**

- **Breaking — `ContractBuilder.toJSON()` returns the contract object, not a string.** This follows the `JSON.stringify` protocol. Before, a builder nested in another object was serialized as an escaped string. To write a file, use `JSON.stringify(builder, null, 2)`.
- An authored rule whose targets exist but that ran zero checks now fails as `contract.noTargets`, and its detail says it "checked nothing". One example is `breakpointSafe` with no swept width near its breakpoint. Before, it passed without measuring anything.
- The loader is as strict as the published schema. It now rejects:
  - a non-string `name` or `description` (contract or rule);
  - `args: null`;
  - empty selector or number lists, which checked nothing.
- A derived rule id (`rule-<n>-<assert>`) never collides with an explicit one: it gets a `-2` suffix instead. The builder and verification now share one derivation, `withRuleIds`, which is exported.
- `StoreQuery.at()` picks the nearest *measured* width. If the store has none, it throws a clear error instead of a `TypeError`.
- `storeFromJSON` checks the shape of what it is given and names the field that is wrong.
