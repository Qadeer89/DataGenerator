# Responsive and accessibility QA

Run with `node scripts/qa-ui.mjs` (from `app/`, after a build), in Chrome.

| Width | Home and generator overflow | Controls under 44px | Controls without a name | Text under 11.5px |
|---|---|---|---|---|
| 360, 375, 390, 430 | none | 0 | 0 | 0 |
| 768, 1024 | none | 0 | 0 | 0 |
| 1280, 1440, 1920 | none | 0 | 0 | 0 |

Checkboxes and inline text links are not counted; checkboxes have 44px label rows in the field cards.
The e2e suite also checks sideways scrolling on five content pages and the generator at all nine widths, in Chrome and Firefox.

## Contrast
| Pair | Ratio |
|---|---|
| body text on white | 8.86 |
| muted text on white | 5.68 |
| muted text on table head | 5.39 |
| link on white | 7.20 |
| white on primary button | 5.41 |

## Also in place
Skip link, visible focus ring, `aria-pressed` tabs, labelled icon buttons, script-free mobile menu, status words next to coloured dots, live region for the sample range. No new animation.

## Screenshots
`screenshots/before/` (1440, 390) and `screenshots/after/` (1440, 768, 390).

## Not tested
Safari, iOS and Android devices, screen readers, and an automated axe audit.
