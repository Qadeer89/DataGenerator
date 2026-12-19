# ARCHITECTURE

Status: PLANNING DRAFT, awaiting approval. No application code has been written for this architecture yet.
Facts marked **[verified]** were checked against Pyodide's package list. Everything marked **[spike]** is an assumption that must be measured before it is relied on.

## 1. Inspection of the existing project

`D:\test-data-generator` currently contains one file, `index.html`: a vanilla JS prototype (about 12 fields, edge cases, CSV/JSON/SQL, no dependencies, no build step). It already runs fully in the browser. It is not React, has no Pyodide, no schema builder, no relationships.

Recommendation: leave it untouched as `legacy/index.html` and build the real product in `app/`. Nothing in it needs to be reused except the edge case value lists.

## 2. Non-negotiable invariants

| ID | Invariant | How it is enforced |
|---|---|---|
| I1 | Generated data never leaves the device | Page CSP `connect-src 'self'`; no backend endpoint accepts data; automated canary test (section 10) |
| I2 | No arbitrary code execution | User input is data only. Rules are declarative JSON validated by a strict schema. No `eval`, `new Function`, `exec`, `df.eval`, `df.query` with user text |
| I3 | Full dataset is never in memory | Chunked pipeline, each chunk is written to the sink and released |
| I4 | A format is listed as supported only after its automated check passes | Format registry has a `verified` flag set by tests, not by hand |
| I5 | The UI never freezes | All generation in a Web Worker, cooperative cancel plus hard terminate fallback |
| I6 | Honest claims | Copy says "processed locally and never uploaded to our servers". No "zero memory", no "unlimited" |

## 3. High level components

```
 Browser tab
 +-------------------------------------------------------------+
 | Main thread (React UI)                                      |
 |  Schema Builder | Templates | Preview | Export Center       |
 |  Zod validation of every schema/config before it is sent    |
 +------------------------+------------------------------------+
                          | postMessage (JSON config, progress,
                          | transferable ArrayBuffers)
 +------------------------v------------------------------------+
 | Generation Worker                                           |
 |  Pyodide (wasm)  numpy  pandas  pyarrow  Faker(pools)       |
 |  Engine: plan -> blocks -> columns -> chunk                 |
 |  Format adapters: chunk -> bytes                            |
 +------------------------+------------------------------------+
                          | bytes (transfer, no copy where possible)
 +------------------------v------------------------------------+
 | Sink                                                        |
 |  1 File System Access file/dir (Chromium desktop)           |
 |  2 OPFS staging file, then download from disk (proposal D3) |
 |  3 In-memory Blob, hard size cap                            |
 |  Multi-file output: directory picker, else streaming ZIP    |
 +-------------------------------------------------------------+

 VPS: static files only (HTML, JS, wasm, Python wheels, docs).
```

## 4. Runtime facts

- Pyodide package list **[verified]**: numpy, pandas, pyarrow, lxml, pytz, python-dateutil, micropip, regex, orjson are included. **Faker, openpyxl, xlsxwriter and fastavro are not** in the distribution. Faker and xlsxwriter are pure Python wheels, so they must be self-hosted next to our static files and loaded with micropip. Avro and ORC are handled in the export matrix.
- Pin one Pyodide version and self-host every file (no CDN). Reasons: CSP, privacy (no third party sees page loads of the tool), reproducibility, offline caching.
- The heavy downloads are pandas and pyarrow. First load size and init time must be measured **[spike S1]** before any marketing claim. Packages load lazily only when the user opens the Generator, never on landing or docs pages.
- Memory: WebAssembly 32 bit limits the Pyodide heap to a few GB at most, and Pyodide's virtual file system lives in RAM. Therefore the engine never stages large files in Pyodide's FS. Bytes are handed to JS and out to the sink immediately.
- No SharedArrayBuffer and no cross-origin isolation (COOP/COEP). Reason: `COEP: require-corp` breaks third party ad embeds. Transferable ArrayBuffers are enough.

## 5. Generation engine design

The goal is correctness at millions of rows without holding state.

**5.1 Counter based randomness.** Every value is a pure function of `(masterSeed, tableId, fieldId, rowIndex)`, using NumPy's counter based `Philox` bit generator. Consequences:
- Same seed gives same data.
- Any row can be recomputed without generating the rows before it.
- Reproducibility is independent of the adaptive write chunk size. RNG work is split into fixed logical blocks (for example 10,000 rows) while the write chunk size can vary.
- The schema file records `engineVersion`, Pyodide and Faker versions. Faker output is only reproducible for the same Faker version and locale, and this is stated in the UI.

**5.2 Keys as functions of the row index.** Primary keys are never looked up in a stored set.
- Sequential integer key: `start + rowIndex * step`.
- UUID key: derived deterministically from `(seed, table, rowIndex)`.
- Random looking unique integers: a bijective permutation of the index (Feistel style), so uniqueness holds without a hash set.
- Unique strings (email, username): constructed from a base value plus an index derived suffix, never by "generate and retry against a set". A set of 10 million strings would not fit.

**5.3 Referential integrity by construction.** A child table's foreign key is computed with the parent's key function:
- Parent has `N` rows, child FK = `keyFn(parent, randomIndexIn[0, N))`. No parent data is loaded.
- Parent attributes that a child depends on (for example `order_date >= customer.registration_date`) are recomputed from the parent's row index with the same pure function.
- One-to-many: parent driven generation. For each parent block, a cardinality distribution (fixed, uniform range, Poisson, weighted) gives child counts, children are emitted for that block.
- Many-to-many: a junction table samples pairs `(indexA, indexB)`, with optional uniqueness of the pair via the same Feistel trick over the pair space.
- Generation order is a topological sort of the relationship graph. Cycles are rejected at validation time.

**5.4 Field generation.** Each data type is a generator class with `validate(config)` and `generate(blockContext) -> (values, nullMask)`.
- Numeric, date, boolean, enum, weighted choice, distributions: vectorized NumPy.
- Faker backed types (names, addresses, companies): Faker is slow per value. Plan: build a seeded pool per locale on first use (for example a few thousand names), then sample from it with NumPy. Honest trade off: realism stays, but uniqueness comes from suffix construction, not from Faker. Exact speed **[spike S2]**.
- Pattern fields: our own restricted template grammar, for example `ORD-{0000}-{A-Z}{3}`. It generates strings, it never matches input against a user regex, so ReDoS does not apply. No backreferences, no lookaround, bounded repeats.
- Conditional and dependent fields: declarative rules (`when field op value then rule`) with a small fixed operator set and a step budget. No expression language that can call code.
- Nulls: independent Bernoulli mask per field, applied after generation.
- Safety types: payment-like values only from published test patterns; IBAN-like, national ID-like and passport-like values are marked synthetic and use invalid check digits or reserved ranges where one exists.

## 6. Chunk pipeline and control

```
plan = topoSort(tables)
for table in plan:
  for block in logicalBlocks(table):
     chunk   = engine.generate(block)
     report  = validate(chunk)          # types, constraints, null rate, uniqueness spot check
     bytes   = adapter.encode(chunk)
     await sink.write(bytes)            # backpressure: wait before next chunk
     checkpoint(table, block)
     adapt chunk size from measured ms/row and memory signal
```

- Adaptive chunk size: start small, grow while per chunk time stays under a target and memory signals are healthy, shrink on pressure. Signals used where the browser exposes them: `performance.memory` and `navigator.deviceMemory` (Chromium only), `navigator.storage.estimate()` for disk quota. Where unavailable, a conservative default is used and the UI says memory is not measurable.
- Progress and ETA come from real rows written, not timers. No fake progress bars.
- Pause and resume: pause stops between chunks and keeps the checkpoint. Resume works inside the same session when the sink supports append (file handle or OPFS). The Blob sink can also resume since chunks are kept in its list until the cap.
- Cancel: cooperative flag checked between chunks, hard `worker.terminate()` if no heartbeat arrives within a timeout. The partial output is closed and labeled incomplete.
- Worker crash: UI shows a plain message, offers to restart the runtime and resume from the last checkpoint when the sink is append capable.
- Preview uses the same engine with `limit = previewSize` for block 0 only. It can never trigger full generation.
- Integrity: each adapter records row counts and a running checksum per file. After export the UI compares rows written against rows requested, and re-reads the finished file where the sink allows it.

## 7. Sinks and browser support

| Sink | Where | Large files | Notes |
|---|---|---|---|
| File System Access API (`showSaveFilePicker`, `showDirectoryPicker`) | Chromium desktop browsers | Yes, direct to disk | Not in Firefox or Safari. Re-verify support at build time |
| OPFS staging, download from disk (proposal D3) | Worker with `createSyncAccessHandle`, supported by the major engines | Yes, bounded by storage quota | Not LocalStorage and not IndexedDB. The file is deleted after download, on cancel, and orphans are cleaned at next page load **[spike S4]** |
| In-memory Blob | Everywhere | No | Hard cap, size chosen from device memory. Message explains the limit and points to Chromium or smaller exports |

Partitioned and multi-table exports write a folder (directory picker) or a streaming ZIP. ZIP entry names are sanitized (section 6 of SECURITY_PLAN.md). Compression uses the native `CompressionStream('gzip')` where present.

## 8. Frontend architecture

- Requested stack: React + TypeScript + Tailwind. Proposal D1: **Astro with React islands**. Content pages (home, docs, templates, about, privacy, terms, contact, articles) become plain static HTML, which is what search engines and AdSense review need. Only `/generator` ships React and the worker. Output is a static folder, no Node process on the VPS. If D1 is declined, the fallback is Vite with a static pre-render plugin.
- Schema state: reducer based store. Validation with a strict Zod style schema (unknown keys rejected, size and count caps).
- Persistence: only schemas, as JSON in `localStorage`, capped at 1 MB. Never datasets.
- Accessibility: semantic HTML, keyboard reorder of fields, visible focus, labelled controls, reduced motion respected.

## 9. Network surface

| Request | Allowed | Contains user data |
|---|---|---|
| Static HTML, JS, wasm, wheels, fonts | yes | no |
| Privacy preserving analytics (page views only) | optional | never schema or data |
| AdSense | only where decided in D2 | third party, see below |
| Anything else | blocked by CSP | n/a |

Decision D2 (ads versus privacy claim): AdSense scripts run inside the page. A script on the same page can in principle read the DOM, including the preview table. Options: (A) ads on the generator page with honest copy ("never uploaded to our servers; advertising partners may set cookies on this page"), (B) no ad script on the `/generator` route, ads only on docs and articles. Recommendation: B for the first release, A can be reconsidered later. Either way a certified consent tool is needed for EEA, UK and Switzerland visitors, and the tool must work with ads blocked.

## 10. Privacy verification

Automated browser test: generate data containing unique canary strings, run a full export, record every network request, and assert that no URL, header or body contains a canary. Run in CI on every build. Same test with the service worker active, and with the ad script disabled.

## 11. VPS requirements

- Static files only. CPU and RAM needs are negligible, and the existing pm2 apps are unaffected.
- Disk: the Pyodide runtime plus pandas, pyarrow and wheels, precompressed with Brotli. Expected tens of MB **[spike S1]**.
- Bandwidth is the real cost: every first visit downloads the runtime. Put Cloudflare (already used on another site) in front for caching, send long `immutable` cache headers on versioned files, and use a service worker to cache runtime files for repeat visits and offline use.
- Required server settings: correct `application/wasm` type, Brotli, cache headers, the CSP and security headers. Whether the current web server is nginx or another proxy must be checked before deployment.

## 12. Proposed directory structure

```
test-data-generator/
  legacy/index.html
  app/
    src/
      pages/            home, generator, templates, docs, about, privacy-policy, terms, contact
      components/       schema-builder, field-editor, relationship-view, preview-grid, export-center
      state/            schema store, run store
      validation/       zod schemas, identifier rules, limits
      worker/           worker entry, message protocol, sink writers
      engine-py/        generators, distributions, patterns, keys, planner, adapters
      export/           adapter registry, dialect tables, verified flags
      templates/        20 template JSON files
    public/
      runtime/          pyodide files, wheels (self hosted)
      sitemap.xml  robots.txt
    tests/
      unit/  e2e/  security/  perf/  privacy/
  docs/                 README, ARCHITECTURE, SECURITY, PRIVACY_ARCHITECTURE, EXPORT_FORMATS,
                        PERFORMANCE, TEST_PLAN, DEPLOYMENT, ROADMAP, IMPLEMENTATION_PLAN,
                        SECURITY_PLAN, EXPORT_COMPATIBILITY_MATRIX
```

## 13. Decisions needing approval

| ID | Decision | Recommendation |
|---|---|---|
| D1 | Astro + React islands instead of a pure SPA | Yes, for SEO and AdSense content pages |
| D2 | Ads on `/generator` or not | No ads on the generator route in v1 |
| D3 | OPFS staging as the large file fallback | Yes, with cleanup rules |
| D4 | Fast path: keep Pyodide as engine, but allow a TypeScript fast path for hot columns if spike S2 shows Pyodide is too slow | Decide after S2 |
| D5 | Fate of the old `index.html` | Keep as `legacy/` |
| D6 | Hosting on its own domain, not a subpath of another site | Own domain: independent CSP, independent AdSense review, no clash with other site headers |

## 14. Phase 0 updates (2026-12-17, measured; see PHASE_0_SPIKE_REPORT.md)

- Runtime pinned: Pyodide 314.0.8 (Python 3.14.2, numpy 2.4.6, pandas 3.0.2, pyarrow 22.0.0). Faker 40.69.0 and XlsxWriter 3.3.6 are NOT in Pyodide; vendored pure wheels with sha256, installed by micropip with deps=False from our own origin. Cold transfer about 26 MB, cold init 7.7 to 13 s (fast laptop).
- Caching: use an explicit Cache API or service worker for runtime files; do not rely on the HTTP cache.
- D4 outcome: no TypeScript fast path. Serialization hot paths use pyarrow, not pandas (3.8x to 4.4x faster in wasm). Pandas stays for preview and validation.
- RNG rule: counter-based Philox, raw 64-bit words, own transforms; do not use `Generator` method streams; no Faker for dates; explicit dtype on every array (wasm intp is 32-bit).
- Sinks: OPFS via `createSyncAccessHandle` in the worker with Web Locks (`tdg-run-<runId>`) for orphan cleanup; Chromium picker as a preferred sink; Blob fallback capped (proposal 256 MB). Private windows on Chrome make OPFS RAM backed. WebKit OPFS writes failed in the test build (UNVERIFIED on Safari).
- CSP: `script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'`, delivered on the HTML and on the worker/wasm responses. No `unsafe-eval`, no COOP/COEP.
- Parquet is written in Pyodide through a file-like object into the sink with 50k row groups. Avro is produced in JS (avsc bundle). XLSX is limited by speed and memory.

## 15. Production delivery (as built in Phase 5)

Supersedes section 11 where they differ. Local build, then a release archive with checksums, copied to the VPS; releases live in `releases/<timestamp>-<commit>` behind a `current` symlink; nginx serves them directly. No Node, Python, PM2 process or database on the server. gzip is used (Brotli optional); there is no service worker and no precompression.
Engine libraries: NumPy and PyArrow. pandas is vendored and loaded by the worker (PyArrow tooling), though the engine does not import it. Faker is not used in the browser; names come from built-in lists.
See deployment/VPS_DEPLOYMENT.md.
