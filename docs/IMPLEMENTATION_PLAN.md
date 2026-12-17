# IMPLEMENTATION PLAN

Status: PLANNING DRAFT. Nothing below starts until the architecture is approved.
Sizes are relative (S, M, L, XL), not dates. This is a large product, so the plan is built around early proof and an early shippable slice.

## Phase 0: Spikes (before any feature work)

Goal: replace assumptions with measurements. Each spike is a throwaway page plus a short written result.

| Spike | Question | Pass criteria |
|---|---|---|
| S1 | How big and how slow is the runtime load? (Pyodide + numpy + pandas + pyarrow + Faker wheel) | Total transfer and cold init time recorded on a mid range laptop and a low end phone. Decide lazy loading and caching strategy |
| S2 | How many rows per second for: NumPy columns, pooled Faker columns, direct Faker columns, string building for CSV and SQL? | Numbers per column type. Decides D4 and the honest "rows per minute" guidance in the UI |
| S3 | Streaming sinks: File System Access, OPFS with `createSyncAccessHandle`, Blob | A 1 GB output written without memory growth on Chromium. OPFS download works on Firefox and Safari. Blob cap measured |
| S4 | OPFS cleanup and quota behaviour | Orphan files removed on next load. Behaviour when quota is exceeded is a clean error |
| S5 | Parquet from pandas + pyarrow in Pyodide, written in row groups as chunks | File opens in an independent reader (DuckDB or pyarrow outside the browser) with correct row count and types |
| S6 | Minimal CSP that Pyodide accepts | Documented header set. If `unsafe-eval` turns out to be needed, test whether it can be confined to the worker script only |
| S7 | Counter based RNG reproducibility | Same seed gives byte identical output for different write chunk sizes |
| S8 | Faker and xlsxwriter wheels loaded from our own origin with micropip | Works with `connect-src 'self'` |

Exit: a written spike report, updated EXPORT_COMPATIBILITY_MATRIX, and a go/no-go on Pyodide as the only engine.

## Phase 1: Foundation (L)

- Project setup (Astro + React + TypeScript + Tailwind), lint, test runner, CI.
- Static pages skeleton, responsive landing page, generator shell.
- Worker protocol, Pyodide boot with real progress, lazy loading.
- Schema builder v1: add, edit, delete, duplicate, reorder; field name, type, nullable, unique, min/max, allowed values.
- Core types: personal, address basics, UUID, integer, float, boolean, date, enum.
- Preview (first N rows), chunked generation for one table, CSV and JSON export through the File System Access sink and the Blob fallback.
- Strict validation and limits from day one (not added later).
- Exit: 100,000 rows to CSV on Chromium and Firefox, privacy canary test passing, no console errors.

## Phase 2: Advanced generation (L)

- Full data type library with per-type validation.
- Counter based engine, keys as functions, uniqueness without sets, seeds.
- Distributions, weighted choice, null probability, conditional rules, pattern grammar.
- Multiple tables, relationship builder, one-to-many and many-to-many, cardinality, topological order.
- Schema save, load, import with strict validation.
- Exit: 100k customers + 500k orders with 100 percent valid foreign keys, verified by an independent script.

## Phase 3: Export Center (XL)

Done adapter by adapter. An adapter ships only with its automated check (see matrix).
1. TSV, NDJSON, TXT, XML.
2. SQL: PostgreSQL, MySQL, MariaDB, SQLite, SQL Server, Oracle first (they can be executed in CI). Then Snowflake, Redshift, BigQuery with their documented verification level.
3. XLSX with the 1,048,576 row limit enforced.
4. Parquet. Avro if spike shows a safe path.
5. NoSQL: MongoDB, Elasticsearch bulk, CouchDB, DynamoDB, Firebase, Redis.
6. Partitioned outputs, folder and streaming ZIP, compression.
- Exit: every adapter listed as supported has a passing round trip test.

## Phase 4: Security and performance (L)

- Run the whole test plan in SECURITY_PLAN.md, fix findings.
- Worker timeouts, memory aware adaptive chunking, 1M, 5M and 10M row runs with output integrity checks, recorded on named devices.
- Final privacy verification.

## Phase 5: SEO, content and monetization (L, mostly writing)

- Documentation, template pages, original educational articles (real content, not generated filler), About, Contact, Privacy Policy, Terms, sitemap, robots, structured data.
- Consent tool, ad placeholders following decision D2, tool works with ads blocked.
- AdSense application only when there is substantial original content live. Lesson from a recent rejection of another site for "low value content": 15 to 20 genuinely useful pages should exist first, and approval is never guaranteed.

## Phase 6: Production readiness (M)

- Cross browser and responsive tests, accessibility audit, deployment, headers, caching, final audits, production docs.

## Suggested first shippable slice

Phase 0 + Phase 1 + a small set of real docs pages. It is already a useful tool and gives something to show while the advanced phases continue.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Runtime too heavy for low end phones | High bounce rate | Lazy load, service worker cache, S1 numbers decide targets |
| Pyodide too slow for 10M rows | Claim cannot be met | S2 first, D4 fast path, publish real throughput guidance |
| Firefox and Safari lack direct file writing | Large exports limited | OPFS tier, clear messages |
| Ads conflict with privacy wording | Trust and policy risk | D2 |
| Scope too large | Never finishes | Strict phases, spikes first, ship slices |

## Open decisions

D1 to D6 in ARCHITECTURE.md section 13.
