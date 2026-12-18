# EXPORT COMPATIBILITY MATRIX

Status: PLANNING DRAFT.

## Claim policy

A format is shown as "Supported" in the product only when its automated verification passes. Until then it is "Planned" or "Experimental", and a format that cannot be done safely in the browser is "Not supported" with the reason. The UI reads these states from the format registry, not from marketing text.

Verification levels used below:
- **L1 Executed**: output is loaded by the real engine or an independent reader in CI and row counts and values are compared.
- **L2 Syntax reviewed**: no free local engine exists, so output is checked against vendor documentation and a parser only. The UI says so.

Package facts marked **[verified]** come from the Pyodide package list. Status column: P = planned, S = needs spike, N = not supported.

## 1. File formats

| Format | Method | Streaming | Limits and notes | Verification | Status |
|---|---|---|---|---|---|
| CSV | pandas `to_csv` per chunk, header once | yes | Delimiter, quoting, encoding, null text configurable. Formula injection guard | L1 parse with independent CSV reader | P |
| TSV | same as CSV with tab | yes | Tabs inside values must be escaped or quoted | L1 | P |
| JSON | Array written incrementally (`[`, comma separated chunks, `]`) | yes | Warn: some tools load the whole array into memory. Recommend NDJSON for large data | L1 `JSON.parse` on small, stream parser on large | P |
| NDJSON / JSON Lines | one object per line | yes | Preferred large format | L1 | P |
| XML | own writer, escaped text, valid element names derived from field names | yes | Field names must be valid XML names, sanitized | L1 well formedness check | P |
| TXT | delimited or fixed width | yes | Fixed width needs declared widths | L1 | P |
| XLSX | xlsxwriter (pure Python wheel, **not** in Pyodide, self hosted) | partly | Excel limit 1,048,576 rows per sheet, enforced. Workbook is built in memory, so a lower practical cap applies **[S]** | L1 open and read back | S |
| Parquet | pandas + pyarrow **[verified in Pyodide]**, one row group per chunk | yes | Snappy and other codecs per pyarrow build. Types mapped explicitly | L1 read by an independent reader, schema and counts compared | S (S5) |
| Avro | fastavro is **[verified absent]** from Pyodide. Candidates: pure Python wheel if it runs, or a JS Avro writer | yes if library allows | Needs schema generation from field types | L1 read by independent reader | S |
| ORC | no mature browser writer known | n/a | Not offered in v1 | n/a | N |

## 2. SQL scripts (generation of files only, never a live connection)

All dialects: `CREATE TABLE`, multi-row `INSERT` with configurable batch size, primary and foreign keys, NULL handling, type mapping, dialect specific identifier quoting, optional `DROP TABLE` (off by default). The script says in its header that it is synthetic test data.

| Dialect | Quoting | Batching notes | Verification | Status |
|---|---|---|---|---|
| PostgreSQL | `"x"` | Multi-row `VALUES`. Identifier limit 63 | L1 (Docker) | P |
| MySQL | backticks | Multi-row `VALUES`, mind `max_allowed_packet`, backslash escaping in literals | L1 (Docker) | P |
| MariaDB | backticks | Same family as MySQL, verify separately | L1 (Docker) | P |
| SQLite | `"x"` | Multi-row `VALUES`, mind per statement limits | L1 (local) | P |
| SQL Server | `[x]` | At most 1,000 rows per `VALUES` list, `N'...'` for Unicode | L1 (Docker developer image) | P |
| Oracle | `"X"` | Older versions have no multi-row `VALUES`, use `INSERT ALL ... SELECT 1 FROM DUAL` or version gated syntax. Literals over 4,000 bytes need special handling | L1 (free Oracle container) | P |
| Snowflake | `"x"` | Multi-row `VALUES` works. For big data the recommended path is the staged CSV below | L2 unless a trial account is used | P |
| Amazon Redshift | `"x"` | Multi-row `INSERT` is slow at scale. Recommend CSV and `COPY` | L2 | P |
| Google BigQuery | backticks | DML inserts are for small data. Recommend JSONL or CSV load jobs | L2 | P |

For large volumes, the UI recommends the bulk path for each engine (psql `\copy`, `LOAD DATA`, `COPY`, `bq load`, Snowflake staged load) instead of millions of `INSERT` lines.

## 3. NoSQL and document formats

| Target | Output | Notes | Verification | Status |
|---|---|---|---|---|
| MongoDB | JSONL for `mongoimport`, optional Extended JSON for dates and numbers | Extended JSON types must be correct or dates import as strings | L1 import in Docker | P |
| Elasticsearch | Bulk NDJSON: action line then document line, final newline required | Respect bulk request size when the user uploads | L1 against a container | P |
| CouchDB | `_bulk_docs` shape `{"docs":[...]}` written incrementally | Large files split into parts | L1 | P |
| DynamoDB | Typed attribute JSON (`{"S":..}`, `{"N":..}`), batches of 25 items per `BatchWriteItem` | Part files of 25 | L2 (no free local match guaranteed, local emulator may be used) | S |
| Firebase | JSON keyed object for import | Single object, so large sizes need splitting by key | L2 | S |
| Redis | RESP protocol file for `redis-cli --pipe`, or plain commands for small data | RESP is the reliable large option | L1 against a container | P |
| Generic documents | JSON or JSONL with nested objects | Nested generation comes from the JSON object and array types | L1 | P |

## 4. Big data and partitioned outputs

| Output | Method | Notes | Status |
|---|---|---|---|
| Partitioned CSV and JSONL | Folder with `key=value/part-0001.ext` | Directory picker where available, else streaming ZIP | P |
| Spark compatible Parquet | Same folder layout with Parquet parts | Hive style partitions | S |
| Hadoop text formats | CSV, TSV, JSONL parts | | P |
| Snowflake staged CSV | CSV parts with header settings documented, optional gzip | | P |
| BigQuery files | JSONL or CSV parts | Schema file offered alongside | P |

Partitioning is done by generating per partition (the engine produces the rows of one partition at a time), not by splitting a finished dataset, so the number of simultaneously open files stays small. High cardinality partition keys are warned about because they create many tiny files.

## 5. Export options (all adapters)

File name (sanitized), encoding (UTF-8 default, BOM option), delimiter, date format, decimal precision, null representation, compression (gzip through the browser's `CompressionStream` where available, Parquet codecs inside the file), chunk and batch size, dialect, schema and table name, column mapping.

## 6. Browser sink support (re-check in spike S3)

| Capability | Chromium desktop | Firefox | Safari |
|---|---|---|---|
| Save file picker, direct disk write | yes | no | no |
| Directory picker | yes | no | no |
| OPFS in worker with sync access handle | yes | yes | yes |
| In-memory Blob download | yes | yes | yes |
| Streaming ZIP to a download | via sink tiers | via sink tiers | via sink tiers |

Support must be confirmed against current browser versions before publishing any statement in the docs.

## 7. Phase 0 verification results (2026-12-17)

A format counts as supported only after the Phase 1 automated verification passes. These are spike results only.

| Format | Spike result | Verified by | Notes / limits |
|---|---|---|---|
| CSV | PASS (6M rows, 1.03 GB) | CRC32, native regeneration, full streaming validation | Formula guard alters `+` phones; null token configurable |
| Parquet | PASS (1M rows; none, snappy, zstd, gzip) | native pyarrow 26.0.1 and DuckDB, row-group equality | ms timestamps; gzip 10x slower; codecs: snappy, gzip, brotli, zstd, lz4 available |
| XLSX | PASS up to 100k rows | openpyxl read-back | 6.7k rows/s, heap +265 MB at 100k, Excel limit 1,048,576 rows; not opened in real Excel |
| Avro | PASS (200k rows, null codec) | fastavro 1.14.0 | JS library (avsc bundle about 500 KB unminified), fixed schema in the spike |
| SQL INSERT | Generation measured (about 270k rows/s) | not yet run against real engines | Dialect escaping unverified; do not claim support yet |
| NDJSON | Measured (112k rows/s via pandas) | not independently verified | Consider pyarrow path |
| ORC | Unsupported in Pyodide pyarrow | n/a | Do not offer |

## 8. Phase 3 results (2026-12-18)

L1 = loaded by an independent reader or a real engine in our automated tests, values compared. L2 = structure or syntax checked only, never loaded into the real target system. The UI shows these labels.

| Format | Level | What was actually checked |
|---|---|---|
| CSV, TSV | L1 | Python csv module, all rows, chunk-size independence, bytes equal to native engine |
| JSON, NDJSON | L1 | json parser; NDJSON equals JSON export row by row |
| XML | L1 | ElementTree, equal to the JSON export, nil elements |
| SQL SQLite | L1 | Script executed in SQLite: counts, values, PK/UNIQUE, `PRAGMA foreign_key_check`, many-to-many unique pair, drop script |
| SQL PostgreSQL, MySQL, MariaDB, SQL Server, Oracle, Snowflake, Redshift, BigQuery | L2 | Parsed by sqlglot in the matching dialect (CREATE + INSERT present). Not run on a real server (no server available locally; no Docker). |
| Parquet | L1 | Native pyarrow and DuckDB read back; schema, row groups (50,000 grid), values, FK join; codecs none, snappy, gzip, zstd. Browser (pyarrow 22) and native (26) bytes differ, so content is compared. |
| XLSX | L1 | openpyxl read back (header, values, dates, booleans, nulls); capped at 100,000 rows per table. Not opened in desktop Excel. |
| Avro | L1 | fastavro read back, every value compared with the JSON export; large and negative integers; fixed 10,000-row block grid |
| MongoDB JSON lines | L2 | Parsed, Extended JSON dates; not imported into mongod |
| Elasticsearch bulk, CouchDB _bulk_docs, DynamoDB JSON lines, Firebase JSON | L2 | Parsed and compared with JSON export; not loaded into the real services |
| Redis RESP | L2 | Independent RESP parser, HSET fields equal JSON export; not piped into a real Redis |

Not implemented in Phase 3: TXT / fixed width, ORC, gzip compression wrapper, partitioned output, folder output. They are listed as planned, not supported.
