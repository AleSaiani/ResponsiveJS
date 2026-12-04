---
'@responsivejs/core': patch
'@responsivejs/runtime': patch
'@responsivejs/contract': patch
'@responsivejs/design': patch
'@responsivejs/cli': patch
'@responsivejs/react': patch
'@responsivejs/vue': patch
'@responsivejs/angular': patch
---

**Breaking — Node 20 is no longer supported.** Every package now declares `engines.node >=22.12`,
and `rjs doctor` flags anything older. Node 20 reached end of life in April 2026; CI no longer
tests it. Browser code is unaffected: the floor applies to the tools that run in Node
(`cli`, `design`) and to installs that enforce `engines`.
