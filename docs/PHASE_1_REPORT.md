# PHASE 1 REPORT: Foundation

Date: 2026-12-17. Code: `app/`. Scope: IMPLEMENTATION_PLAN.md Phase 1 only. Approved caps applied: Blob/memory fallback 256 MB, XLSX 100k rows (XLSX is not built yet, Phase 3).

## What was built

- Astro 7.5.2 + React 19.3.1 + TypeScript 6.0.3 + Tailwind 4.3.5, all exact-pinned; zod 4.6.7 for validation; Vitest, Playwright, ESLint, `astro check`.
- Static pages: landing, generator, how privacy works. Responsive, keyboard accessible, skip link, labelled controls, aria-live status.
- Self-hosted Pyodide 314.0.8 runtime vendored by `npm run vendor` (sha256 checked against `pyodide-lock.json`, 31.8 MB, no CDN at runtime). Faker and XlsxWriter are not needed in Phase 1 and are not loaded.
- Worker protocol (typed messages), real boot progress (6 steps), engine in `public/py/tdg_engine.py` (runs unchanged in CPython and Pyodide).
- Schema builder: add, edit, delete, duplicate, reorder; name, type, nullable plus probability, unique (integer, email), min/max, allowed values, phone format, per-field guard flag in the schema.
- Types: sequence, integer, decimal, boolean, date, UUID v4, enum, first/last/full name, email, phone, street address, city, country, postal code.
- Live preview (first 10 rows, debounced), chunked generation, CSV and JSON output, progress, cancel, CRC32 and byte count shown after each run.
- Sinks: file picker (Chromium), OPFS staging with Web Locks and download, memory fallback capped at 256 MB, plus a "Memory only" option. Orphan cleanup on load.
- Limits from day one (`src/lib/limits.json`, shared by TypeScript and the Python engine): 1,000,000 rows, 50 fields, 63-char identifier names, 200 enum values of 100 chars, 1 GiB estimated output, unique integer range at most 2^32, seed 0 to 2^32-1.
- Security: strict CSP from `scripts/security-headers.mjs` (`script-src 'self' 'wasm-unsafe-eval'`, `connect-src 'self'`, no inline script or style, no `unsafe-eval`). Python engine validates the spec again and never evaluates user text.

## Verification (all run on this machine)

| Check | Result |
|---|---|
| `astro check` | 0 errors, 0 warnings |
| ESLint | clean |
| Vitest unit (schema limits, sink choice) | 14 / 14 |
| Python engine tests (native CPython) | 15 / 15: chunk-size independence, seed, field-order invariance, CSV/JSON validity, uuid v4, unique permutation, null token, formula guard, JSON escaping, distributions, extremes, golden digest, 20 invalid specs rejected, preview equals export prefix |
| E2E Chrome 158 and Firefox 162 | 21 passed, 1 skipped on Firefox (picker test is Chromium-only) |
| 100k rows CSV and JSON | byte-identical (CRC32 and size) to the native reference of the same engine module, in both browsers |
| 1,000,000 rows CSV and JSON (`@limit` tests) | byte-identical to native reference in Chrome (14.5 s, 16.8 s) and Firefox (20.5 s, 18.2 s) |
| Privacy canary | only same-origin GET requests, no request body, a canary value in every row never appears in any request or URL |
| Console errors | none (zod JIT probe was triggering a CSP violation in Firefox; fixed with `z.config({ jitless: true })`) |
| Cancel | stops, leaves no staging file |
| Orphan recovery | dead run's file removed on load, live tab's file kept |
| File picker path | exercised with a faked picker that returns an OPFS handle (same writable-stream code path). The native dialog itself is NOT automated |

Run everything: `npm run check`, `npm run test:e2e`, `npm run test:e2e:limit`. Native reference uses `TDG_PYTHON` (defaults to the Phase 0 venv).

## Decisions and deviations to know about

1. **No Astro island script.** Astro's island hydration emits an inline script, which needs `unsafe-inline` or hashes under CSP. The generator is mounted by a bundled external module instead (`mount-generator.tsx`). It is still a React component on an Astro page.
2. **TypeScript pinned to 6.0.3**, because typescript-eslint 8.76.0 does not support TypeScript 7.
3. **No Faker and no pandas serialization in the engine.** Names and places come from built-in pools and all text is vectorized with pyarrow (Phase 0 D4 outcome). Dates and numbers come from the counter RNG. pandas is still loaded because pyarrow depends on it in Pyodide.
4. **CSV output quotes every text value** (pyarrow behaviour). It is valid CSV and was parsed by Python's csv module in tests.
5. **Fictional data by design:** emails use RFC 2606 domains, phones use 555-01xx.
6. The advertised 1,000,000 rows is verified for the default 8-field schema only. Wider schemas are bounded by the 1 GiB estimate limit; they were not individually benchmarked.

## Not done / not claimed

- Real Safari and phones are still untested. Firefox and Chrome only.
- Chromium native save dialog needs a manual check by a person.
- Runtime caching: relies on the HTTP cache (`max-age=3600` locally). A service worker or Cache API layer and production compression headers are Phase 6.
- No CI service is configured (no repository host decided); `npm run check` is the CI entry point.
- No tests yet for Parquet, XLSX, Avro, SQL (Phase 3), multiple tables (Phase 2), ad blocking (Phase 5).
- No git repository exists in `D:\test-data-generator` yet.

## Phase 1 exit criteria

"100,000 rows to CSV on Chromium and Firefox, privacy canary test passing, no console errors": MET (automated).

Phase 2 is not started and needs your approval.
