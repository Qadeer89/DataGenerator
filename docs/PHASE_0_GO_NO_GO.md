# PHASE 0 GO / NO-GO

Recommendation: **GO to Phase 1, with the conditions below. Phase 1 does NOT start until you approve.**

## Why GO

- The privacy-first design works as specified: generation and export ran entirely in the browser; 0 off-origin requests; the leak detector is validated.
- Pyodide is fast enough (D4: no TypeScript fast path needed) and deterministic across native, Chrome, Firefox, WebKit.
- A 1 GB, 6M-row file was written to OPFS, downloaded and verified byte-for-byte against an independent native run, with flat memory in a normal browser profile.
- Parquet, XLSX and Avro outputs were read back by independent readers. CSV and SQL were exercised in S2/S3 (SQL dialect verification is still pending).
- A strict CSP without `unsafe-eval` is enough.

## Conditions and open risks

1. Safari/iOS is UNVERIFIED and the test WebKit build failed OPFS writes. Phase 1 must test real Safari and have a working fallback (Blob with a small cap, clear message). Do not list Safari as supported until tested.
2. showSaveFilePicker path (Chromium) needs a manual test; it was not automated.
3. Mobile and low-end devices are unmeasured. Emulated cold start was 8 to 36 s. Ship a loading UX and do not promise mobile support yet.
4. Incognito/private windows on Chrome use RAM-backed OPFS. Needs detection and a warning.
5. XLSX is slow and memory heavy; cap rows until re-measured. Avro uses a separate JS library path and a 500 KB bundle (unminified). ORC unsupported. Gzip Parquet is 10x slower than zstd; hide or warn.
6. Faker dates and `Generator` method streams are not reproducible; use counter RNG and own transforms. Faker content is only reproducible with the pinned Faker version recorded in the schema.
7. CSV formula guard and null handling need per-column options.
8. All integer arrays need explicit dtype (wasm int32 default).
9. Worker responses need the CSP header; add canary and CSP tests to CI.
10. 10M rows remains unproven; the claim stays off until a benchmark plus integrity test passes.

## Requirements checklist from your approval message

| Requirement | Status after Phase 0 |
|---|---|
| No unlimited claims | Honored: limits documented |
| No 10M claim | Honored: only 6M measured |
| Data never to VPS or third-party analytics | Verified for tested flows (S8); keep as CI test |
| Runtime self-hosted and pinned | Verified (sha256 manifest, npm and wheel pins) |
| Works when ads blocked | Design only (ads not on generator route); to test in Phase 1 |
| Formats supported only after automated verification | Parquet, XLSX, Avro, CSV verified in spikes; SQL and others pending |
| Privacy-first architecture maintained | Yes |

## Decisions I need from you

- Approve Phase 1 start (scope per IMPLEMENTATION_PLAN.md), or request more Phase 0 work (for example real Safari and phone testing).
- Confirm the Blob fallback cap (proposal 256 MB) and XLSX row cap (proposal 100k until re-measured).
