# r$ for agents

r$ is the **judgment** in your loop: you (or your browser tool) are the arm; r$ measures,
validates, and tells you exactly what to fix. Every output is machine-readable.

## The loop

```
render → rjs analyze <url> → violations + fixes → apply fix → re-run → converge
```

Zero-setup, works on any URL:

```bash
npx @responsivejs/cli analyze https://localhost:3000 -w 320,768,1280 -f json
```

- Exit `0` = pass, `1` = violations, `2` = usage/run error. Gate on the exit code.
- `-f json` gives `{ pass, clean, violations, fixes, summary }` (`scores` only with `--score`). Each violation has `rule`,
  `element` (selector), `width`, `detail`, `severity`; many carry a structured `fix`
  (`{ selector, property, value, reason }`) — apply those first, then re-run.
- Drivers resolve automatically: Playwright if installed, else
  [agent-browser](https://github.com/vercel-labs/agent-browser). Force with
  `-d agent-browser` to audit live URLs with nothing installed in the project.
- `-f sarif` for code-scanning pipelines. `--strict` to chase warnings too.
- A contract rule without `severity` is an error; a selector that matches nothing fails as
  `contract.noTargets` — a green run always measured something.

## Contracts: your task description

A design contract is an executable spec — authored intent (`description`) plus
machine-checkable rules. Treat it as the acceptance criteria:

```bash
rjs verify home.contract.json http://localhost:3000 -f json   # what breaks, and WHY it matters
rjs record home.contract.json http://localhost:3000           # after an approved visual change
```

Fix what has a `fix`; for the rest, reason from `detail` + `expected/actual` + the rule's
`description`. Stop when `pass` is true. After an approved visual change, `record` re-pins the
baseline curves so the next verify has a fresh reference.

## Exact I/O and deeper control

- [docs/agents/validation-reference.md](docs/agents/validation-reference.md) — the compact
  contract: commands, exit codes, exact report JSON shapes, all 27 constraint names/args,
  contract skeleton. **Read this before parsing any report.**
- [docs/agents/authoring-reference.md](docs/agents/authoring-reference.md) — writing runtime
  code: invariants (e.g. never `display:none` what a predicate measures), signatures, and a
  construct chooser table.
- [docs/guides/agents.md](docs/guides/agents.md) — narrative guide: custom loops with
  `EvalSource` over any eval primitive, CDP drivers, contracts as instructions.

## Working on this repo

Node ^22.22.3, ^24.15 or ≥ 26, pnpm. `pnpm typecheck && pnpm lint && pnpm test && pnpm build` must stay green;
e2e via `pnpm test:e2e` (needs Playwright chromium; agent-browser tests skip when absent). The
runtime's `css-js` and `container` suites also run in Firefox and WebKit: set
`RJS_E2E_BROWSER=firefox|webkit` (after `playwright install firefox webkit`).
See [CONTRIBUTING.md](CONTRIBUTING.md).
