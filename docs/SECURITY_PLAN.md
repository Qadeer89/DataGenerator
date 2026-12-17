# SECURITY PLAN

Status: PLANNING DRAFT. Assume every input is hostile: field names, table names, values, patterns, imported files, export options.

## 1. Assets and trust boundaries

- User generated data and schemas (must stay on the device).
- The user's browser and machine (must not be harmed by our app).
- Our static site (integrity of served files).
- Third parties: ad provider, optional analytics.

There is no server side application, so most classic server risks do not exist. That is a deliberate design choice. The remaining attack surface is the browser app and the files it produces.

## 2. Threats, controls and tests

| # | Threat | Control | Test |
|---|---|---|---|
| 1 | XSS through field or table names, values, imported schemas | React escaping only, no `dangerouslySetInnerHTML`, no HTML in user visible strings, strict CSP | Payload list (`<script>`, `<img onerror>`, `javascript:`) in every input and in imported files, assert no execution |
| 2 | Code execution through custom rules | Rules are JSON data with a fixed operator set. No `eval`, `new Function`, `exec`, `df.eval`, `df.query`. Field names are never used as code identifiers; internally fields are addressed by index | Static scan of the repo for banned calls in CI. Injection strings as field names |
| 3 | Malicious JSON import, prototype pollution | Size cap, parse then validate with a strict schema (unknown keys rejected), reject `__proto__`, `constructor`, `prototype` keys, depth limit | Fuzzed and hand made malicious files |
| 4 | ReDoS | No user regex is ever executed. Patterns use our own template grammar that generates strings, bounded repeat counts, bounded output length | Pathological patterns such as nested quantifiers must be rejected at validation, never hang |
| 5 | SQL injection inside generated scripts | Identifiers: allow list charset and per dialect length limit, then quote per dialect. Values: per dialect literal escaping, NUL bytes removed. Dialect specifics handled (backslash escaping differs between engines, Oracle literal length limits, SQL Server unicode prefix) | Round trip import into real engines with hostile strings (`'; DROP TABLE x; --`) and check data is stored as text |
| 6 | CSV formula injection | Text cells starting with `=`, `+`, `-`, `@`, tab or carriage return are neutralized (default on) for text typed columns. Numeric columns are not altered. Option can be turned off with a warning | Open output in a spreadsheet, assert no formula evaluates |
| 7 | Path traversal and ZIP slip | File names and ZIP entry names sanitized: strip separators and `..`, control characters, Windows reserved names, length cap. Names come from sanitized table or partition values | Names such as `../../x`, `CON`, `a\b`, very long names |
| 8 | Resource exhaustion | Caps on fields, tables, schema size, custom string length, allowed values count, output row count per run, chunk size. Worker heartbeat and timeout, hard terminate, memory aware chunking | Oversized schema, huge allowed value lists, 1e12 rows request, infinite dependency chain |
| 9 | Zip bombs | We import only small JSON schema files. Archives are never accepted for import | Upload of archive types is rejected |
| 10 | Data exfiltration through our own bug or a dependency | CSP `connect-src 'self'`, no `fetch` of user data in code, dependency pinning and review, small dependency count | Privacy canary test in CI |
| 11 | Compromised dependency or CDN | All runtime files self hosted, versions pinned, lockfile committed, Subresource Integrity where applicable, audit in CI | `npm audit` and manual review of each new dependency |
| 12 | Third party ad scripts reading the page | Decision D2. Keep ad scripts off the generator route in v1 | Check generator page makes no third party request |
| 13 | Clickjacking and framing | `frame-ancestors 'none'` (and `X-Frame-Options`) | Header check |
| 14 | Leaky error reports | No remote error reporting of any payload. User facing errors are short and generic, details only in development mode and never include generated values | Force errors with canary data, inspect output |
| 15 | Misleading output (fake real data) | Financial and identity values come from test patterns or synthetic ranges, labelled synthetic in the UI and in file headers where the format allows | Review of each generator |

## 3. Headers and policy (to be confirmed in spike S6)

Starting point for the page CSP:

```
default-src 'self';
script-src 'self' 'wasm-unsafe-eval';
worker-src 'self' blob:;
connect-src 'self';
img-src 'self' data:;
style-src 'self';
object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
```

Plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` that disables unused features. If Pyodide needs `unsafe-eval`, the preferred outcome is to confine it to the worker script response, not the page. Ad domains are added only to the pages that carry ads.

## 4. Limits (defaults, configurable in one file)

Max fields per table 200, max tables 20, max schema file 1 MB, max name length per dialect, max allowed values 10,000, max custom string 1,000 chars, max rows per run set per sink and device, max chunk size by memory signal, worker no heartbeat timeout 30 s.

## 5. Process

Security review at the end of each phase, full test run in Phase 4, final audit in Phase 6. Findings are tracked with severity and are fixed before release.
