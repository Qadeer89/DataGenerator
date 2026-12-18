# Phase 2 report: data types, relationships, schemas

Status: complete, verified in Chrome and Firefox. Engine 2.0.0 (`philox4x64-10/raw-words/own-transforms/v2`).

## What was built
- **Engine v2** (`app/public/py/tdg_engine.py`): 26 field types (new: datetime, company, job_title, username, url, ipv4, sentence, pattern, reference, lookup), distributions (uniform, bell, skew low/high), weighted enums, null probability, conditional rules (max 5 per field, earlier fields only), pattern grammar (own parser, never regex or code evaluation), date "after another date" links.
- **Relationships**: foreign keys (`reference`), copied columns (`lookup`), one-to-many (rows per parent: fixed, range, weighted), many-to-many (`uniquePair`, unique pairs via a Feistel bijection, no set in memory), topological table order, cycles and self references rejected, per-table (1,000,000) and total (3,000,000) row limits.
- **Row i of any table depends only on (seed, table id, field id, i)**, so chunk size never changes the output and a child row can recompute its parent's values without storing them.
- **Schema v2** (zod, strict) with cross-table checks mirrored in TypeScript; v1 specs migrate and produce byte-identical output (golden digest unchanged). Schema save/load as JSON (`tdg-schema`, stores engine version and stream id, 1 MB cap, unknown keys rejected).
- **Output**: one table is the plain file; several tables are one streaming ZIP (stored, data descriptors, CRCs from the engine, no ZIP64, so the 4 GB limit is enforced).
- **UI**: table tabs, per-table rows or rows-per-parent, field cards for every new type, rule editor, reference/lookup selectors, per-table preview, example (customers + orders), save/load schema.

## Exit criterion
100,000 customers + 500,000 orders (5 per customer), CSV in a ZIP, in Chrome and Firefox:
- independent script `app/tests/verify_fk.py` (standard library only: csv, json, zipfile, sets) reports 0 missing foreign keys, 0 lookup mismatches, 0 dates before signup, unique order ids, every customer has exactly 5 orders, ZIP integrity OK;
- per-table CRC32 shown by the app equals the native CPython run of the same engine module.

A second run with 1 to 9 orders per customer (JSON, 20,000 customers) passes the same checks.

## Test counts
Python engine 32, Vitest 31, Playwright 17 passed + 1 skipped (Chromium-only picker test) in each browser. The `@limit` 1,000,000-row tests were not rerun in Phase 2 (single-table path unchanged, golden digest identical).

## Honest limits and caveats
- Distributions avoid log/exp/cos on purpose (byte-identical across NumPy builds), so "bell" is an Irwin-Hall sum of 12 uniforms: bell-shaped, not an exact normal.
- The type library is useful but not "complete": built-in word lists are small; no IBAN-like or national-ID-like types (deliberately deferred for safety).
- Child row counts are exact only inside the engine; the UI shows an estimate (mean count).
- ZIP has no compression and no ZIP64. Real Safari, phones, and the native Chromium save dialog are still untested.
- Format support is unchanged: CSV and JSON only (SQL, Parquet, XLSX, Avro are Phase 3 and need their own verification before being offered).
