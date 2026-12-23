# Component mapping

| Design area | Code | Change |
|---|---|---|
| Tokens, font | `styles/global.css`, `lib/ui.ts` | new blue system, DM Sans |
| Header, mobile menu | new `components/site/Header.astro`, `Logo.astro` | `<details>` menu, no script |
| Page frame, footer | `layouts/Base.astro` | shell and footer; SEO head unchanged |
| Hero | `pages/index.astro` | two columns, stacked below 1024px |
| Data cube | new `components/site/DataCube.astro` | inline SVG built at build time |
| Sample data panel | new `SampleData.astro`, `lib/sample-panel.ts`, `lib/sample-view.ts` | static rows, small first party script |
| Sample rows | new `scripts/gen-samples.py`, `data/samples.json` | produced by the real engine; a test fails if stale |
| Generator preview | new `components/DataPreview.tsx`, `lib/preview-sample.ts` | Table, JSON, SQL, CSV tabs |
| Generator form | `Generator.tsx`, `FieldCard.tsx`, `TableConfig.tsx`, `RulesEditor.tsx` | layout and classes |
| Guides index, 404 | `pages/guides/index.astro`, `404.astro` | titles and cards |
| Guides, formats, legal | unchanged markup | pick up shared tokens |

Unchanged: `public/py/*`, `worker/*`, `lib/engine-client.ts`, `protocol.ts`, `schema*.ts`, `zip.ts`, `output.ts`, `storage.ts`, `sink-choice.ts`, `formats.ts`, limits, security headers, nginx config.
