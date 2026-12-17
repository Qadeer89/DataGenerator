# PHASE 0 SPIKE REPORT

Date: 2026-12-17. Scope: spikes S1 to S8 only. No production code. All code lives in `phase0/` (experimental, throw-away). Raw results: `phase0/results/*.json`.

## Test environment (honest limits first)

| Item | Value |
|---|---|
| Machine | Intel i5-1135G7 (4c/8t), 31.7 GB RAM, Windows 11 Pro 10.0.26300, local loopback server |
| Browsers | Chrome 158 (real, channel chrome), Firefox 162 (Playwright build), WebKit 27.2 (Playwright WINDOWS port, NOT Safari) |
| Runtime | Pyodide 314.0.8 (Python 3.14.2, wasm32), numpy 2.4.6, pandas 3.0.2, pyarrow 22.0.0, Faker 40.69.0, XlsxWriter 3.3.6 |
| Native reference | Python 3.14.6, numpy 2.5.5, pandas 3.1.2, pyarrow 26.0.1, DuckDB, fastavro 1.14.0, openpyxl 3.1.5 |

Not measured: real low-end phones, real Safari/iOS, real network latency (CPU and network were only emulated), Edge, Brave. `showSaveFilePicker` cannot be automated headless, so the File System Access path was not exercised end to end. Anything touching these is marked UNVERIFIED.

## Summary table

| Spike | Question | Result |
|---|---|---|
| S1 | Runtime size and init time | PASS with caveat: about 26 MB cold transfer, 7.7 s (Chrome) to 13 s (Firefox/WebKit) cold init on a fast laptop. Needs a loading UX. |
| S2 | Pyodide throughput vs native vs JS (D4) | PASS: no consistent Pyodide bottleneck once serialization is vectorized with pyarrow. D4 outcome: no TypeScript fast path. |
| S3 | Browser sinks, memory, 1 GB output | PASS on Chrome and Firefox for OPFS. WebKit OPFS write FAILED in the test build (UNVERIFIED for real Safari). |
| S4 | OPFS lifecycle | PASS in Chrome and Firefox: orphan recovery with Web Locks, writer collision, quota error, download-then-delete. |
| S5 | Parquet, XLSX, Avro | PASS for Parquet (4 codecs, verified by 2 independent readers), XLSX (verified up to 100k rows, memory heavy), Avro (JS side, 200k rows, verified by fastavro). |
| S6 | Minimal CSP | PASS: `script-src 'self' 'wasm-unsafe-eval'` is enough. No `unsafe-eval` needed. |
| S7 | Determinism | PASS: identical bytes across native + Chrome + Firefox + WebKit, any chunk size, random access. |
| S8 | Self-hosted wheels, privacy canary | PASS: Faker and XlsxWriter load from own origin under `connect-src 'self'`; zero off-origin requests; detector proven by negative control. Faker date providers FAILED determinism (see findings). |

## S1: runtime size and initialization

Cold load, loopback, brotli q9, loaded files only (lxml excluded since not imported):

| Metric | Chrome | Firefox | WebKit |
|---|---|---|---|
| Cold transfer | 25.82 MB / 19 requests | same | same |
| Cold init (core + numpy + pandas + pyarrow + tzdata + micropip + Faker + XlsxWriter) | 7.65 s | 12.8 s | 13.1 s |
| Warm init | 8.8 to 9.8 s in the first harness (HTTP cache incomplete in an incognito-like context); 3.5 to 3.9 s with a persistent profile where 0 bytes were re-fetched | n/a | n/a |

Breakdown (Chrome): core `loadPyodide` about 2.75 s, pandas import 1.2 s, pyarrow 2.0 s, micropip wheels 0.8 s. WASM heap after boot about 103 MB.
Emulated Chrome: 4x CPU slowdown 9.3 s, 6x 8.3 s, 4x CPU + Fast 4G (9 Mbps, 170 ms) 36.1 s. This is emulation, not a phone.

Conclusions: init is compile/import dominated, not download dominated, once cached. Persistent-profile HTTP cache works (0 requests warm) but Playwright's incognito-like contexts re-download big wheels, so Phase 1 should add an explicit Cache API or service worker layer for reliability, and a progress UI. Do not claim "instant" anywhere. Mobile cold start is unmeasured.

## S2: throughput and the D4 decision

Rows per second, 10 columns, Chrome:

| Pipeline | Pyodide | Native CPython | JS (optimistic, non-Philox) |
|---|---|---|---|
| generate + CSV (pyarrow, formula guard on) | 279,760 | 486,094 | 248,591 |
| generate + SQL INSERT | about 270k | n/a | 245k |
| generate + NDJSON (pandas to_json) | 112k | n/a | 196k |

Firefox: Pyodide CSV 136k vs JS 308k; NDJSON 50k vs 90k. WebKit: Pyodide CSV 149k vs JS 81k.

Other measurements: pandas `to_csv` 46.6k rows/s vs pyarrow CSV 1.12M (guard off) / 410k (guard on), so pandas is 3.8 to 4.4x slower than pyarrow in wasm. Faker direct in wasm 1.4k to 2k values/s (Firefox/WebKit 4k to 5k), native 8.9k/s: use sampling from pooled Faker values, not per-row Faker calls. numpy vectorized wasm is 3.4 to 6.4x slower than native.

D4 outcome: there is no meaningful, consistent Pyodide bottleneck once hot paths use pyarrow vectorization. JS reached 3x only in no browser. Recommendation: NO TypeScript fast path in Phase 1. Replace pandas serialization hot paths with pyarrow (still Python). Keep pandas for preview, validation, and convenience. Revisit only if a later benchmark shows otherwise. JS numbers use mulberry32 and are an upper bound; a bit-exact JS Philox would be slower.

## S3: sinks and large output

Chrome, persistent profile: 6,000,000 rows, 1,033,391,929 bytes CSV, 120 chunks of 50k, 33.2 s (180,564 rows/s), wasm heap 178 MB, process working set peak 1075 MB vs 994 MB baseline (flat). Streamed to OPFS, downloaded to disk. Independent verification: size, CRC32 and 6,000,001 newlines match; native regeneration produced identical bytes; streaming validation of all 6M rows (ids sequential, emails match pattern, statuses valid, amounts in range, 6,000,000 unique uuids).

Findings:
- In an incognito/private window Chrome's OPFS is RAM backed (first run: memory grew about 1:1 with bytes written). Persistent profile stays flat. Phase 1 must detect private mode where possible and warn or prefer a different sink.
- Blob fallback: 256 MB peak working set 1509 MB; 1 GB Blob peaked at 3240 MB (about 3x file size). Integrity OK but risky. Cap the Blob sink (proposal: 256 MB).
- Firefox: OPFS 1.7M rows / 291 MB verified at 127k rows/s; Blob 256 MB OK.
- WebKit (Playwright Windows build): OPFS `createWritable` and `createSyncAccessHandle` fail with a transient `UnknownError`; Blob 256 MB OK. Not representative of Safari; needs a real Safari test.
- Capability notes: Chrome has showSaveFilePicker/showDirectoryPicker; Firefox and WebKit have neither. OPFS quota reported 10240 MB (Chrome, Firefox), 1000 MB (WebKit test build).
- Memory sampling with PowerShell perturbs timing (about 143k vs 180k rows/s).

## S4: OPFS lifecycle

Chrome and Firefox both pass:
- Orphan recovery: tab A writes 25 MB then is closed mid-write. Tab B's cleanup while A was alive removed nothing (file kept, lock held). After A closed, cleanup removed the orphan. Lock name `tdg-run-<runId>` via `navigator.locks`.
- Writer collision: second `createSyncAccessHandle` on the same file throws `NoModificationAllowedError`; use unique run ids.
- Quota (Chrome, CDP quota override to 50 MB): clean `QuotaExceededError` surfaced to the pipeline, partial file removed, staging empty. Firefox quota override not testable here.
- Download then immediate delete: the saved download (170,384,779 bytes) matched size and CRC even though the OPFS entry was removed right after the download started. Still, cleanup should be delayed or run at next load, since there is no download-complete signal and other browsers may behave differently (UNVERIFIED on Safari).

## S5: Parquet, XLSX, Avro

Parquet in Pyodide (pyarrow 22.0.0, row groups of 50k, written through a file-like object into the OPFS sink), 1,000,000 rows x 10 columns, Chrome:

| Codec | Rows/s | Bytes | Verified |
|---|---|---|---|
| none | 322,227 | 118,407,499 | yes |
| snappy | 377,458 | 80,554,645 | yes |
| zstd | 310,116 | 56,498,461 | yes |
| gzip | 29,839 | 54,543,323 | yes (10x slower, not recommended) |

Verification: downloaded file size and CRC32 equal the in-browser value; read back with native pyarrow 26.0.1 and independently with DuckDB (count, distinct uuid, min/max id, sum of amount, null counts, min/max timestamps); row groups equal the natively generated data. One difference: `timestamp[s]` is written as `timestamp[ms]` (value identical; declare ms explicitly). Codecs available in wasm pyarrow: snappy, gzip, brotli, zstd, lz4, lz4_raw; bz2 not. Firefox: 300k rows snappy 333k rows/s verified. ORC: unsupported.

XLSX (XlsxWriter in Pyodide, verified by reading back with openpyxl, header, row count, first/last values): 20,000 rows 2.46 s (2.0 MB); 100,000 rows 15 s (9.8 MB) with WASM heap growing 178 to 443 MB. About 4.5k to 6.7k rows/s and memory heavy. Excel limit 1,048,576 rows. Not tested in real Excel. Constant-memory mode not evaluated. Proposal: limit XLSX to a low row cap until re-benchmarked.

Avro (JS `avsc` 5.7.9 bundled with esbuild and node polyfills, about 500 KB unminified, outside Pyodide): 200,000 rows, 17.4 MB, Chrome 504k rows/s, Firefox 246k rows/s. Read back by native fastavro 1.14.0: 200,000 rows, ids sequential, values equal. Null codec only. Fixed schema in the spike, not yet driven by the real generator.

## S6: minimal CSP

Page and worker headers varied independently. Tested in Chrome, Firefox, WebKit.

| Worker policy | Result |
|---|---|
| strict + `'wasm-unsafe-eval'` | boots and runs the pipeline in all 3 browsers |
| strict + `'wasm-unsafe-eval'` + `'unsafe-eval'` | boots (not needed) |
| strict without `'wasm-unsafe-eval'` | FAILS (WebAssembly compile blocked) |
| no CSP header on the worker | boots; `eval` allowed (a worker is governed by its own response header, not the page's) |

Under the strict policy `eval` and `new Function` are blocked in the worker, `fetch` to another origin and WebSocket are blocked (violations reported), and `blob:` workers are blocked by `worker-src 'self'`. Required: send the CSP header on the worker script response too. Pyodide itself does not need `unsafe-eval`.

## S8: self-hosted wheels, privacy canary, Faker determinism

- Faker 40.69.0 and XlsxWriter 3.3.6 wheels (sha256 pinned) install via micropip (deps=False) from own origin under `connect-src 'self'`; boot 6.9 s Chrome, 5.8 s Firefox.
- Canary test: generated and exported CSV (OPFS), Parquet (OPFS) and in-memory chunks, plus two downloads; 24 requests per browser, 0 to other origins, 0 to PyPI/CDN, 0 requests or bodies containing generated canary values, 0 worker CSP violations. Negative control: a deliberate POST of a canary to our own server was caught by the same detector. Python-side `pyfetch` and `js.fetch` to external hosts are blocked by CSP.
- Faker determinism: `name`, `address`, `email`, `company` identical native vs Pyodide (same Faker version, seeded). Date providers are NOT stable: `date_between` with a fixed range gave different hashes under UTC, Asia/Karachi and America/Los_Angeles; `date_of_birth` depends on today's date. Rule: never use Faker for dates or anything time based; derive them from the counter RNG.
- Default integer dtype is int32 in Pyodide (`intp` 4 bytes), so `np.array([2**31-1]) + 1` wraps to -2147483648 and a sum of 100000 x 30000 wraps to -1294967296 (int64 gives 3,000,000,000). All generator arrays must set `dtype` explicitly.

## S7: determinism

Same seed with chunk sizes 10k, 50k, 7k, 33,333, 100k gives identical bytes and CRC in native, Chrome, Firefox and WebKit. Different seed differs. Random access (rows 73,421; 99,995; 9,999) equals the sequential run. Raw Philox words and own transforms are identical across numpy 2.5.5 (native) and 2.4.6 (Pyodide). Feistel bijection with cycle walking yields unique ids with no set for N = 1,000,000, 1,234,567, 5,000,000 (5M in 2.25 s wasm), identical digests everywhere. The first S7 mismatch was only the dtype width issue above. Rule: use raw words plus own transforms, not `Generator` method streams (not guaranteed stable across numpy versions).
