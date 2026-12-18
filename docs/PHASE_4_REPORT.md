# Phase 4 report: security and performance

Date: 2026-12-18.

## Changed
- Refused reserved names (`__proto__`, `constructor`, `prototype`); safe file names for Windows device names.
- Worker stall watchdog (30 s, 5 min for the final flush); the engine restarts after a stall.
- Adaptive chunking by device memory, bytes and time (output does not depend on chunk size).

## Verified
- Threat table: `SECURITY_FINDINGS.md`, Phase 4 section.
- 10,000,000 rows (Chrome) and 5,000,000 rows (Firefox) byte-identical to the native engine: `PERFORMANCE_BENCHMARKS.md`.
- 1,000,000-row CSV and JSON, and 1M customers + 1M orders with foreign keys checked, on Chrome.
- Privacy: all 15 formats make only same-origin GET requests.

## Not done or not verified
- No real phones or Safari, so no numbers for low-memory devices. The 2 GB budget path is only unit tested.
- Only one named device (this laptop). Large runs: CSV, one narrow table, one run each.
- The stall watchdog is tested with a fake worker, not with a really hung Python runtime.
- SQL dialects other than SQLite are still not run on real servers.

## Decision for you
Product cap is still 1,000,000 rows per table. Raising it is your call (see report in chat).

## Next
Phase 5 (content, SEO, monetization) needs your approval.
