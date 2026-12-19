# Security

Details: SECURITY_PLAN.md (threats) and SECURITY_FINDINGS.md (tests and results). Headers come from `app/scripts/security-headers.mjs`; the nginx files are generated from it.

`script-src` allows `'wasm-unsafe-eval'` because WebAssembly compilation needs it. `'unsafe-eval'` and `'unsafe-inline'` are not allowed on any page in a production build.

## npm audit (reviewed for Phase 5): 4 moderate, 0 high, 0 critical

One chain: `astro 7.5.2 -> svgo -> css-select -> css-what`.

| Package | Issue class | Actual impact here |
|---|---|---|
| svgo, css-select, css-what, astro | parser stack exhaustion and unsafe CSS re-serialisation in SVG optimisation | Build time only, processes SVG that Astro is asked to optimise. The project imports no SVG into pages (only a static favicon copied as is), takes no user input at build time and ships none of these packages. |

The offered fix is a major downgrade of Astro to 5.15.9, so it was not applied. Review again at each release with `npm audit`.
