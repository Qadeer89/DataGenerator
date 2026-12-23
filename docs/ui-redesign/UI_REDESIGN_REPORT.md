# UI redesign report (2026-12-23)

Status: complete and approved for commit. Deployment is run manually by the owner. Screenshots are kept locally, not in the repository.

## Changed
See `COMPONENT_MAPPING.md`. New home page (hero, SVG data cube, sample data panel), new header, footer and design tokens, restyled generator, and Table, JSON, SQL and CSV preview tabs.

## Reused without change
Python engine, worker, export adapters, ZIP writer, OPFS storage, validation, limits, security headers, nginx config, guides content, SEO head and canonical origin `https://tetratrack.top`.

## New dependency
`@fontsource/dm-sans` 5.3.1 (pinned, self-hosted, no dependencies of its own).

`npm audit` reports moderate advisories in the existing `astro` to `svgo` to `css-what` chain. They do not come from the new package. The offered fix is a breaking downgrade, so it was not applied.

## Performance
- Home page: 183 KB transferred in the local lab, LCP 232 ms, CLS 0.002.
- The sample panel script is 51 KB before compression (mostly the sample rows). DM Sans adds about 72 KB of woff2.
- No page other than the generator loads the engine. Content pages other than the home page load no script.
- The preview tabs run a 10 row export only when a CSV, JSON or SQL tab is selected. Generate is disabled for that short time.

## Behaviour to know about
- The home H1 is now "Generate test data in your browser." The title and meta description are unchanged, so watch Search Console.
- "Refresh" on the home panel cycles through three pre-generated seeds. "Download" saves those 25 rows.
- The "tetratrack.top" canonical was kept; `data.tetratrack.top` redirects to it.

## Intentionally unavailable
- Pagination in the generator preview: the engine preview returns the first 10 rows only.
- Expandable mobile rows from the reference: small screens scroll the table sideways instead.

## Differences from the reference image
The cube is a hand built SVG, close in composition but not identical. Table headers have no type icons. The dataset selector is a native select. On mobile the table shows more columns and scrolls.

## Deployment note (when approved)
The new package means `npm ci` must run in `app/` on the server before `npm run release`.
