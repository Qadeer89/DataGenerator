# Regression test report (final code)

| Check | Result |
|---|---|
| `astro check` | 0 errors, 0 warnings |
| ESLint | clean |
| Vitest | 62 passed |
| Python: engine, formats, security, samples | 39, 25, 8, 2 passed |
| Production build | passed |
| Playwright, Chrome and Firefox | 110 passed, 2 skipped (skips existed before), 0 failed |
| `@limit` tests (1,000,000 rows) | not run; engine and row limits unchanged |

The e2e run covers schema creation, fields, generation, preview, format export, related tables, cancel, validation errors, mobile layout, ads and consent, and the privacy canary.

## Test changes
- `content.spec.ts`: the home page may load one first party script; no content page may load the runtime, wasm or Python.
- `redesign.spec.ts` (new): home panel stays first party with GET only and no engine; script-free mobile menu; preview tabs for one and several tables; nine widths.
- `preview.test.ts`, `test_samples.py` (new): sample spec and ZIP reader; paging; sample file matches the engine.
