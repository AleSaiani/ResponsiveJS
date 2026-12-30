# Contributing to ResponsiveJS

Thanks for your interest! This document covers the practical side of contributing.

## Setup

Requirements: **Node ^22.22.3, ^24.15 or ≥ 26** (what Angular 22, a dev dependency, supports) and **pnpm** (`corepack enable` gives you the pinned version).

```bash
git clone https://github.com/AleSaiani/ResponsiveJS.git
cd ResponsiveJS
pnpm install
```

## Everyday commands

| Command          | What it does                                              |
| ---------------- | --------------------------------------------------------- |
| `pnpm test`      | Run the unit suite (vitest, plain Node — no browsers).    |
| `pnpm typecheck` | Typecheck the whole workspace without building.           |
| `pnpm lint`      | ESLint over sources and tests.                            |
| `pnpm build`     | Build all packages (`tsc`, topological order).            |
| `pnpm format`    | Prettier over sources, tests and docs.                    |

Tests and typecheck resolve `@responsivejs/core` straight from source — no build needed during
development.

### Runtime performance

After building and installing Playwright Chromium, run `pnpm bench:runtime`. It compares
selector CSS and forced JS with 100, 1,000 and 10,000 elements. The resize median includes
Playwright transport, two animation frames and a layout read. Heap changes after forced GC
and repeated mounting are noisy. Compare these numbers on the same host. The command gates
on gzip bytes (20,000 global and 10,000 for a bundled fluid export), zero remaining manifest
entries and inline style mutations on resize (zero for CSS, at most one per element per
resize for JS, with activity required across the run).

## Making a change

1. Fork and branch from `main`.
2. Make your change; add or update tests. CI runs lint + typecheck + tests on Linux and Windows.
3. If the change affects published packages, add a changeset:

   ```bash
   pnpm changeset
   ```

   Pick the packages and semver bump; write a short, user-facing description. Docs/CI-only changes
   don't need one. A fix that can fail a page that passed before (a constraint that measures more
   accurately) is a **minor**, not a patch: see [Stability](README.md#stability).

4. Open a pull request. Keep it focused — one concern per PR.

## Design constraints (non-negotiable)

- **Framework-agnostic**: never depend on a specific framework's reactivity or components.
- **`@responsivejs/core` stays pure**: zero dependencies, no DOM access, browser-safe math only.
- **The browser entry (`design/browser`) stays driver-free**: it must run injected in any page.
- **Machine-readable reports**: violations carry structured `fix` suggestions.

## Releases

Releases are automated with [changesets](https://github.com/changesets/changesets): merging the
"chore: version packages" PR on `main` publishes to npm with provenance.
