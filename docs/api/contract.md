# API — @responsivejs/contract

The design-contract DSL: the **spec** lives here (types, registry, builder, loader, JSON
Schema); **execution** (`verifyContract`, `recordBaseline`) lives in `@responsivejs/design` and
is re-exported from it.

## The format (version 1)

```jsonc
{
    "version": 1,
    "name": "home",
    "viewport": { "widths": [320, 768, 1280], "height": 900 },     // or from/to/step
    "selectors": { "sidebar": ".app-sidebar" },                     // "$sidebar" aliases
    "designSystem": { "profile": "material-design-3" },             // or inline config
    "rules": [
        {
            "id": "sidebar-mobile",              // stable id (derived if omitted)
            "assert": "hidden",                  // one of the 27 registry constraints
            "args": { "selector": "$sidebar" },  // named args, validated per constraint
            "when": { "max": 767 },              // inclusive width range
            "severity": "warning",               // optional; omitted = error (error | warning | info)
            "description": "sidebar collapses on mobile"   // authored intent, shown to agents
        }
    ],
    "score": [{ "min": 0.6, "metrics": { "balance": 0.5 }, "scope": "main", "when": { "min": 768 } }],
    "baselines": [{ "selector": "$sidebar", "prop": "width", "tolerance": { "px": 4 } }]
}
```

JSON Schema: [`schema/design-contract.v1.json`](../../packages/contract/schema/design-contract.v1.json)
— generated from the registry, drift-tested. Versioning: additive optional fields don't bump
`version`; changed semantics do. Unknown fields and newer versions are rejected with an upgrade
hint.

## Component contracts

A contract sweeps either the **viewport** or a **container**:

```jsonc
{
    "name": "card", "version": 1,
    "container": { "harness": ".story-harness", "widths": [240, 360, 480] },
    "rules": [{ "assert": "noOverflow", "description": "the card never bleeds out of its container" }]
}
```

In container mode the harness element is resized instead of the window, and everything is
measured **inside it, relative to it** — so `noOverflow` compares against the component's
width, not the page's. Container queries respond, because the harness is given
`container-type: inline-size`. `contractSweepPlan()` reports `harness`, and `rjs verify`
switches to a `HarnessSource` automatically: one component, one contract, verifiable in CI
without a page around it.

The two sections exclude each other: the loader and the JSON Schema reject a contract that has
both. Reports carry the axis they measured (`"axis": "container"`), and every `width` in them
is the container's. How the formats are versioned and how a future axis will be added:
[formats and versions](../agents/validation-reference.md#formats-and-versions).

## The registry

`CONSTRAINT_REGISTRY` — 27 entries, one per Asserter constraint (see
[design](design.md#the-asserter--27-chainable-constraints)), each declaring named params, types,
and the positional mapping. It is the single source of truth for the TS types
(`ConstraintName`), the runtime validator, the generated schema, and design's dispatch — a sync
test against the real `Asserter` class prevents drift. Also: `CONSTRAINT_NAMES`,
`isConstraintName`.

## Builder

```typescript
contract(name?)                       // → ContractBuilder
    .viewport({ widths: [...] })
    .select('alias', '.selector')     // registers "$alias"
    .use('material-design-3', selectors?)     // embed a DS profile (or inline config)
    .at('*' | { min?, max? })         // scope subsequent asserts (describe-block style)
    .below(768) / .upTo(1024) / .from(768) / .between(a, b)
    .assert(name, args?, { id?, severity?, description? })
    .score({ min?, metrics?, scope?, when? })
    .baseline(selector, prop, tolerance?)
    .build()                          // validated DesignContract (throws ContractValidationError)
    .toJSON()                         // the same object, so JSON.stringify(builder, null, 2) is the file
```

Round-trip guarantee: `parseContract(JSON.stringify(builder))` is the identity. Rules without an
`id` get `rule-<n>-<assert>`. If an explicit id already uses that name, the derived one gets a `-2`
suffix. `withRuleIds(rules)` is the same derivation, exported for tools that build contracts
another way.

Ranges are inclusive at both ends and apply to the widths the contract sweeps. `.below(768)` is
`{ max: 767 }`, so it assumes whole-pixel widths: a swept width of `767.5` is in neither
`.below(768)` nor `.from(768)`. List whole pixels in `widths`.

## Loader

- `parseContract(json | object): DesignContract` — throws `ContractValidationError` with all
  issues formatted.
- `validateContract(input)` — `{ contract, issues: [] }` or `{ contract: null, issues }`;
  each `ContractIssue` is `{ path, message, suggestion? }` with did-you-mean suggestions for
  misspelled constraints, args, and fields.
- `resolveAliases(contract)` — expand `"$alias"` strings (whole-string matches only).

Zero dependencies — the validator is hand-rolled from the registry, not ajv.

## Execution (from `@responsivejs/design`)

```typescript
verifyContract(contract, store): ContractReport               // sync, driver-free
verifyContract(contract, page, { height? }): Promise<...>     // sweeps first
sweepContract(source, contract, { url?, widths?, height? }): Promise<SnapshotStore>
                                                // any MeasurementSource; container mode resizes the harness
recordBaseline(contract, store): DesignContract               // fills baselines[].curve
contractFromManifest(manifest, { name? }): { contract, skipped }  // constructs → contract
```

`contractFromPage(store, { name? })` is what `rjs init` runs: page-level rules for the elements the
sweep found (see [cli](cli.md)), plus everything `contractFromManifest` derives when the page
has a manifest. `contractFromManifest` is the pure construct half: a provenance manifest in, a
loader-valid contract out (fluid → `monotonic` + `continuous` + baseline, ratio →
`proportion`, breakpoints → `viewport.widths`, plus the `noOverflow` default). `skipped`
lists every construct/prop that could not become a rule — report it, never swallow it.

Semantics:

- **Scoping** — each rule runs on a sub-store filtered to its `when` range; an empty range makes
  the rule `skipped: true` (reported, never failing).
- **Attribution** — one `Asserter` per rule: every violation carries `ruleId` and
  `ruleDescription`; `severity` overrides apply per rule.
- **Severity** — a rule without `severity` reports its violations as **errors**: the author
  wrote it to gate. Two graded exceptions keep their native level: `noOverflow` inside a
  scroll/clip container (warning) and `focusVisible` (info — only the resting state is
  measurable). An explicit `severity` always wins.
- **No targets** — a rule whose selector matched no element at any width in its range fails
  as `contract.noTargets` (`hidden` excepted: absence is its pass), and so does an authored rule
  that ran zero checks in its range (nothing there to measure). A run with zero checks
  fails as `contract.noChecks`.
- **Scores** — thresholds check the average, or every in-range width when `when` is set;
  failures surface both as `ScoreCheckResult` and as synthetic `score.<metric>` violations.
- **Baselines** — recorded curves compared at their exact widths against `{ px?, percent? }`
  tolerance. Both limits apply when supplied. An empty tolerance defaults to 2px.
  At a recorded value of zero, the pixel limit applies and defaults to 2px.
  An unrecorded baseline contributes no checks. A contract containing only pending
  baselines fails with `contract.noChecks`.
- **Page overload** — selectors and widths are derived from the contract itself (union of all
  selector args + DS selectors + score scopes + baseline selectors; `bp±1` added for
  `breakpointSafe` rules).
- **`pass`** — no `error`-severity violations. **`clean`** — no errors and no warnings (info
  allowed): what `rjs verify --strict` gates on.

`ContractReport`: `{ contract, pass, clean, total, passed, failed, rules: RuleResult[], violations:
ContractViolation[], score?, baselines? }` — the flat `violations` list is the single agent
surface. Missing targets and zero-check diagnostics can fail the contract even when
`failed` is zero. Use `pass` or `clean` for the verdict. The counts cover executed checks.

## The agent loop

1. `verifyContract` → report.
2. For each violation: `ruleId` → look up the rule → read `description` (intent) and the
   violation's `fix` (`{ selector, property, value, reason, kind }` — `kind: 'exact'` is
   apply-verbatim; `'heuristic'` is a direction that needs judgment).
3. Patch, re-verify. `recordBaseline` after an approved visual change re-pins the curves.

## Also exported

| | |
| --- | --- |
| `buildJsonSchema()` | the JSON Schema generated from the registry — the same file committed under `schema/`, so tooling can regenerate instead of vendoring |
| `inRange(width, when)` / `describeRange(when)` | the `when: { min, max }` scoping logic and its human-readable form, for tools that report which rules applied where |
