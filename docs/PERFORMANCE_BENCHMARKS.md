# PERFORMANCE BENCHMARKS (Phase 0)

Machine: i5-1135G7 4c/8t, 31.7 GB, Windows 11, loopback, Chrome 158 / Firefox 162 / WebKit 27.2 (Playwright Windows port). Single run per number unless stated; no confidence intervals. These are spike numbers on a fast laptop, not product guarantees.

## Claim policy

- Largest verified run: 6,000,000 rows, 1.03 GB CSV, Chrome persistent profile, all rows validated and byte-identical to a native regeneration.
- No 10-million-row claim. 10M is NOT measured. Extrapolating from 180k rows/s gives roughly 55 s of generation, but memory, sink and verification at that size are untested.
- No "unlimited" claim anywhere. Hard limits come from browser storage quota, memory and the Blob fallback cap.

## Startup (S1)

| | Chrome | Firefox | WebKit |
|---|---|---|---|
| Cold transfer (MB) | 25.82 | 25.82 | 25.82 |
| Cold init (s) | 7.65 | 12.8 | 13.1 |
| Warm init (s), persistent profile | 3.5 to 3.9 | n/a | n/a |
| Chrome 4x CPU + Fast 4G | 36.1 | n/a | n/a |

## Throughput (S2), rows/s, 10 columns

| Task | Chrome wasm | Native | JS Chrome |
|---|---|---|---|
| generate + CSV pyarrow (guard on) | 279,760 | 486,094 | 248,591 |
| pyarrow CSV only, guard off | 1.12M | n/a | n/a |
| pandas to_csv | 46,585 | n/a | n/a |
| generate + NDJSON (pandas) | 112k | n/a | 196k |
| Parquet none / snappy / zstd (200k rows) | 984k / 764k / 605k | comparable | n/a |
| XlsxWriter | about 4.5k | 8.2k to 12.7k | n/a |
| Faker name | 1,746/s | 8.9k/s | n/a |

Firefox: CSV py 136k vs JS 308k; NDJSON 50k vs 90k; Faker name 5,253/s. WebKit: CSV py 149k vs JS 81k; Faker name 4,436/s.

## Large run (S3)

| Run | Rows | Bytes | Time | Rows/s | Peak WS |
|---|---|---|---|---|---|
| Chrome OPFS persistent | 6,000,000 | 1,033,391,929 | 33.2 s | 180,564 | 1075 MB (baseline 994) |
| Chrome OPFS incognito-like (with sampling) | 6,000,000 | same | 41.8 s | 143k | memory grows about 1:1 with file |
| Firefox OPFS | 1,700,000 | 291,204,227 | n/a | 127k | 1273 MB (baseline 1217) |
| Chrome Blob 256 MB / 1 GB | n/a | 256 MB / 1 GB | n/a | n/a | 1509 MB / 3240 MB |

Sink write time was 0.46 s of the 33.2 s, so generation plus serialization dominates.

## Formats at 1,000,000 rows (S5, Chrome)

| Format | Rows/s | Size |
|---|---|---|
| Parquet none | 322k | 118.4 MB |
| Parquet snappy | 377k | 80.6 MB |
| Parquet zstd | 310k | 56.5 MB |
| Parquet gzip | 30k | 54.5 MB |
| Avro null codec (200k rows) | 504k (Firefox 246k) | 17.4 MB |
| XLSX 20k / 100k rows | 8.1k / 6.7k | 2.0 / 9.8 MB (heap +265 MB at 100k) |

## Not measured

Real phones, Safari, Edge, throttled disks, 10M+ rows, multi-table referential runs, preview latency, UI frame drops during generation, concurrent tabs.

## Phase 4 (2026-12-18): large runs with integrity check

Same laptop (i5-1135G7, 31.7 GB, Windows 11), one run each, persistent profile, storage path OPFS then download, default 8 fields, CSV. Engine 2.0.0, adaptive chunking. Time is click to finished download.

| Browser | Rows | Bytes | Seconds | Rows/s | Browser memory, before and peak | Identical to native |
|---|---|---|---|---|---|---|
| Chrome | 1,000,000 | 99,388,853 | 4.8 | 210k | 1045 to 1059 MB | yes |
| Chrome | 5,000,000 | 505,820,774 | 24.2 | 207k | 1052 to 1082 MB | yes |
| Chrome | 10,000,000 | 1,013,874,059 | 47.6 | 210k | 1048 to 1086 MB | yes |
| Firefox | 1,000,000 | 99,388,853 | 3.9 | 253k | not measured | yes |
| Firefox | 5,000,000 | 505,820,774 | 20.7 | 241k | not measured | yes |

Integrity: CRC32 and size equal to the native engine, row count, ids 1..n, column count, unique emails (`tests/bench/verify_large.py`).

To repeat above the product cap, raise `maxRows`, `maxTotalRows` and `maxEstimatedOutputBytes` in `src/lib/limits.json`, build, run `node tests/bench/bench.mjs <rows> [firefox]`, then restore the file.

The product cap stays at 1,000,000 rows per table. These numbers are for one machine, one narrow table and CSV only; they are not a claim for phones, Safari or other formats.
