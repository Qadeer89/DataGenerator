# Phase 5 test report (2026-12-18)

Final results, after the last source change.

| Suite | Result |
|---|---|
| E2E Chrome (incl. large run limits) | 55 passed |
| E2E Firefox (incl. large run limits) | 53 passed, 2 skipped (save picker, lab vitals are Chromium only) |
| Unit (Vitest) | 54 passed |
| Python: engine, formats, security | 32, 25, 8 passed |
| Type check (astro check) | 0 errors, 0 warnings |
| Lint | clean |
| Deploy and rollback rehearsal (`deploy/test-deploy.sh`) | 12 of 12 |

## What the new tests cover
- Content pages at desktop and 375 px: one h1, no horizontal overflow, no scripts or runtime loaded, unique title and description, canonical URL, valid JSON-LD, internal links, sitemap, robots, 404, readable without JavaScript.
- Ads and consent (separate test build with a dummy publisher id, all outside requests intercepted): nothing before consent, reject and Global Privacy Control, withdrawal, no ads on generator or legal pages, no ads while an export file is in browser storage, generator works with ads blocked.
- nginx files match the header source.

Lab vitals (local server, Chrome): LCP under 200 ms, CLS 0.000, about 26 KB per content page. Not field data.

## Defects found and fixed
1. On narrow screens the preview table could widen the whole generator page (grid column without a minimum of zero). Seen intermittently in Firefox; reproduced reliably by waiting for the preview.
2. The global link style hid the text of the home page button.
3. Two guides were under the word minimum.
4. The guide list and guide layout imported each other and broke the build.

## Test reliability
An earlier combined run was cut off by its time limit and showed load related failures that did not recur. One consent test needed a longer wait under load.

## Not tested
`nginx -t` and a real deployment, Safari, iOS, Android, low memory devices, a truly hung worker, Google's consent message with a real account.

## Re-run on 2026-12-19
After removing the ad loader from ad-free builds (the release gate had rejected it as unused output in `dist/`): Chrome 55 passed; Firefox 52 passed, 2 skipped, 1 failed while closing the browser (headless graphics error, context close hung), then passed 2 of 2 alone. Unit 54, type check, lint and deploy rehearsal passed.
