# Phase 3 report: Export Center

Date: 2026-12-18. Engine 2.x, 15 output formats, each with an automated check. Nothing is claimed beyond what the tests do.

## Delivered
- Text: CSV, TSV, JSON, NDJSON, XML.
- SQL scripts for 9 dialects (PostgreSQL, MySQL, MariaDB, SQLite, SQL Server, Oracle, Snowflake, Redshift, BigQuery): CREATE TABLE with keys and foreign keys, multi-row INSERT batches (1 to 1000, Oracle limited to 999 values per INSERT ALL), optional DROP TABLE (off by default), numbered files in dependency order inside a ZIP for several tables, identifier length limits per dialect.
- Binary: Parquet (4 codecs, streaming, fixed row groups), Excel .xlsx (own streaming OOXML writer, 100,000 rows per table), Avro (own container writer).
- NoSQL: MongoDB JSON lines, Elasticsearch bulk, CouchDB bulk docs, DynamoDB JSON lines, Firebase JSON, Redis RESP.
- Every writer is independent of the chunk size (same bytes for any chunking), checked by tests.
- UI: format select, SQL dialect/batch/drop options, Parquet codec, a note under the format that says exactly what was verified and what was not.

## Verification (all green)
- Python: 32 engine tests + 25 format tests.
- Vitest 35, tsc, eslint, astro build clean.
- Playwright (Chrome and Firefox): each format generated in the browser with 60,000 rows, compared with the native engine (bytes where deterministic, content for Parquet and XLSX) and read by an independent reader; SQL and Parquet ZIPs with customers + orders keep valid foreign keys.

## Honest limits
- SQL for every dialect except SQLite is syntax-parsed only. A real PostgreSQL/MySQL/MariaDB/SQL Server/Oracle load was not possible here (no Docker or server binaries). To reach L1 for PostgreSQL, MariaDB and MySQL I would need your permission to download their portable binaries (hundreds of MB, deleted afterwards).
- NoSQL formats are L2 (parsed, not loaded into the real services).
- XLSX not opened in desktop Excel. Large Excel files are refused above 100,000 rows.
- Not done: TXT/fixed width, ORC, gzip wrapper, partitioned output, folder output. These were in the Phase 3 list; I left them out rather than ship them unverified.
- The 1,000,000-row `@limit` tests were not rerun for the new formats.

## Next
Phase 4 is not started and needs your approval.
