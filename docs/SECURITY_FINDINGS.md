# SECURITY FINDINGS (Phase 0)

Severity is for the product design, not for a live system (nothing is deployed).

| # | Finding | Evidence | Severity | Required action in Phase 1 |
|---|---|---|---|---|
| 1 | CSV formula-injection guard prefixes `'` to any text starting with `+`, so phone numbers like `+92 300...` change | S3 native validation `phones_ok=false` | Medium (data fidelity) | Make the guard per-column and per-type configurable; default on for free text, explicit opt-out for phone/number-like columns, with UI warning |
| 2 | Null vs empty string in CSV: pyarrow writes null as empty | `city_null_rate 0`, empty-string rate 2.07 percent | Low | Configurable null token; document it |
| 3 | pandas `to_csv` does not neutralize `=cmd|...` | S2 | Medium | Serialize through the guarded pyarrow path only |
| 4 | `df.query` / `df.eval` with user-controlled field names is an injection risk | design review | Medium | Never build expressions from user text; use positional indexes and column objects |
| 5 | Pyodide exposes the `js` module and JS globals to Python | S9: `js.navigator.storage` reachable | High if user code ever runs | Never execute user-supplied Python or expressions. Schema is data only. No plugin/custom-code feature |
| 6 | Without a CSP header on the worker response, the worker allows `eval` | S6 W0 | Medium | Send the strict CSP on every worker and wasm response, not only the HTML |
| 7 | Network exfiltration blocked by `connect-src 'self'` | S6 and S9: fetch, WebSocket, `pyfetch`, `js.fetch` blocked and reported | Positive | Keep as a test in CI: canary test must fail the build on any off-origin request |
| 8 | Privacy canary shows 0 leaks across CSV/Parquet/chunk paths, detector validated with negative control | S8 | Positive | Keep the test, extend to every new format and to ad-enabled pages (separately) |
| 9 | Private/incognito OPFS is RAM backed (Chrome) | S3 | Medium (OOM crash, not leak) | Detect, warn, prefer picker/small caps |
| 10 | OPFS leftovers: orphan `.part` files after crashes | S4 | Low | Lock-based cleanup on load (proven); never delete a file whose lock is held |
| 11 | Third-party ad scripts can read the DOM and could read generated preview data | design (D2) | High if ads on generator | Keep ads off the generator route (approved D2); no preview data on ad pages; CSP split per route |
| 12 | Default int32 in wasm wraps silently | S9 | Medium (silent data corruption) | Explicit dtypes everywhere; unit test with values over 2^31 |
| 13 | Faker date output depends on timezone and today's date | S8 | Medium (reproducibility) | No Faker dates; counter-RNG dates |
| 14 | SQL escaping differs per dialect (quotes, backslashes, identifiers) | not yet tested | Medium | Phase 3 verification against real engines before claiming SQL support |
| 15 | Supply chain: runtime wheels from PyPI/jsdelivr | S8 | Medium | All runtime files vendored with sha256 and a manifest; build fails on mismatch; no CDN at runtime |
| 16 | COOP/COEP not needed (no SharedArrayBuffer) | S6 | Info | Do not enable COEP: it breaks ad embeds |

## Phase 4 (2026-12-18): SECURITY_PLAN.md threat by threat

| # | Threat | Result | Evidence |
|---|---|---|---|
| 1 | XSS | Pass | `security.spec.ts`: payloads from an imported schema stay text in preview and all 15 formats, no dialog, no injected element |
| 2 | Code execution | Pass | `security.test.ts` static scan of `src` and `public/py` for eval, exec, Function, query/eval, innerHTML, pickle |
| 3 | Malicious import, prototype pollution | Fixed, pass | `__proto__`, `constructor`, `prototype` were accepted as table and field names; now refused in UI and engine |
| 4 | ReDoS | Pass | No user regex is executed; pathological patterns finish or are refused in under 2 s |
| 5 | SQL injection in scripts | Pass for SQLite only | Hostile values stored as text in real SQLite. Other dialects are still syntax-parsed only |
| 6 | CSV/TSV formula injection | Pass | No cell starts with `= + - @`; XLSX has no formula cells. Not opened in a desktop spreadsheet |
| 7 | Path traversal, ZIP slip | Fixed, pass | Names are an allow list; Windows device names (`CON`, `NUL`, `COM1`...) now get a `-table` suffix |
| 8 | Resource exhaustion | Fixed, pass | Caps enforced; added 30 s worker stall watchdog (terminate and restart) and adaptive chunking |
| 9 | Zip bombs | Pass | Archives are not accepted |
| 10 | Exfiltration | Pass | All 15 formats: only same-origin GET, no bodies, no canary in URLs; CSP blocks off-origin fetch |
| 11 | Dependencies | Accepted risk | Runtime files match the sha256 manifest. `npm audit`: 4 moderate in `css-what` via `svgo` via `astro`, build time only, no user input reaches it |
| 12 | Ad scripts | Pass (no ads exist) | Re-test in Phase 5 |
| 13 | Framing | Pass on local server | `frame-ancestors 'none'`, `X-Frame-Options: DENY`. Production server config is Phase 6 |
| 14 | Leaky error reports | Pass | No remote error reporting exists |
| 15 | Misleading output | Unchanged | Synthetic ranges and UI note |

Open: Chrome may hold back the 11th automatic download of one page when the anchor fallback is used (seen in automated Chrome; the normal Chrome path is the save dialog, and Firefox was not affected). The app still says "Done" in that case.
