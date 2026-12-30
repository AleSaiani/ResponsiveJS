# @responsivejs/mcp

A local MCP server over standard input and output. It launches a fresh headless
Chromium browser for each call and closes it even on errors. Use trusted HTTP(S)
URLs. Set `RJS_MCP_ORIGINS` to a comma-separated list of exact origins including
scheme and port. With no configured origins all tool URLs are rejected. Include
asset origins for fonts and stylesheets. The server filters HTTP requests and
redirects, allows GET, HEAD and OPTIONS, and disables service workers and WebSockets.
Pages requiring other methods or blocked resources may render differently. Only use
trusted sites. Browser request filtering does not provide OS network isolation.

Two browser tasks can run at once. Each browser has a two-minute lifetime.
Contract sweeps are checked after expanding breakpoint samples (128 widths,
100 selectors, maximum dimension 16384px).

## Run from the repository

Run `pnpm install`, `pnpm --filter @responsivejs/mcp exec playwright install chromium`
and `pnpm build`. Configure your MCP client with the absolute path to the built entry point.

```json
{
  "mcpServers": {
    "responsivejs": {
      "command": "node",
      "env": { "RJS_MCP_ORIGINS": "http://localhost:3000,http://localhost:4173" },
      "args": ["C:/RIA/ResponsiveJS/packages/mcp/dist/bin.js"]
    }
  }
}
```

The packaged binary is `rjs-mcp`. The client sends MCP requests over stdio.
Results are JSON in text content. A failed layout verdict is a successful tool
call with `pass: false`. Driver and input errors are tool errors.

## Tools

All tools take `url`. Except for contract verification, supply optional `widths`
(1 to 128 positive whole pixels per list, each at most 16384). Use `selectors`
to override the built-in landmarks, except where a single selector is required.

| Name | Additional input and output |
| --- | --- |
| `analyze_page` | Responsive constraints and available accessibility checks |
| `verify_contract` | Inline v1 `contract` object with its own selectors and widths |
| `discover_breakpoints` | Optional total `budget` (32 by default, 128 maximum), at least two seed widths. Returns measured ranges |
| `compare_layouts` | Candidate URL `after` and optional pixel `tolerance` (default 2). Returns changes, regressions and improvements |
| `inspect_element` | One `selector`. Returns each match's rect, state and font size at each width |
| `suggest_fix` | Original analysis with up to eight independent temporary CSS trials |
| `validate_fix` | One `selector` and a `styles` object, for example `{"min-width":"24px","min-height":"24px"}`. Returns the trial and widths |

Trials use a restricted set of layout properties and simple CSS values. For example,
use numeric dimensions, gap, padding or margin, and `box-sizing: border-box`.
A verified candidate resolved a finding with no observed regressions or newly hidden
measured targets. Review changes in your application before applying them.
No tool writes source files or stores a baseline.
