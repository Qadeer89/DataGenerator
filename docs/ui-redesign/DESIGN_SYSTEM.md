# TetraTrack design system

Source of truth: `app/src/styles/global.css` (tokens and shared classes) and `app/src/lib/ui.ts` (React control classes).

## Color
| Token | Value | Use |
|---|---|---|
| brand-600 | #155eef | primary buttons, focus ring, accents |
| brand-700 | #0e4bce | hover, links |
| brand-50 / 100 / 200 / 300 | #eff4ff / #dbe6fe / #bfd3fe / #84a9ff | selected tabs, rings, illustration |
| ink | #0b1533 | headings |
| body | #3d4a66 | running text |
| muted | #5b6780 | secondary text |
| line | #e4e9f2 | borders |
| surface | #f7f9fd | table heads, code blocks |
| success / warning | #067647 / #b54708 | status dots, always next to a word |

Page background is a light blue gradient; content sits in a white shell (max 75rem) from 768px up and is full bleed below.

## Type
DM Sans 400, 500, 600, 700, self-hosted from `@fontsource/dm-sans` (no external request). Table heads and code use the system monospace stack.
Hero heading 36 to 56px; page title 28 to 36px; section heading 18 to 20px; body 14 to 18px; smallest text 12px.

## Spacing, radius, shadow
4px spacing scale (Tailwind). Gutter 20 / 32 / 64px. Radius: control 10px, panel 14px, shell 20px. Shadows: panel, shell, cta.

## Components
| Component | Class / constant |
|---|---|
| Button, primary button | `.btn`, `.btn-primary`, `.btn-sm`; `BTN`, `BTN_PRIMARY` |
| Icon button | `.icon-btn`, `BTN_ICON` |
| Panel / card | `.panel`, `CARD` |
| Segmented tabs | `.seg` with `aria-pressed` |
| Data table | `.data-table` |
| Inputs | `INPUT`, `LABEL`, `ERR` |

## Targets and focus
Primary actions are 48px high. Form controls, icon buttons and navigation are 44px. Segmented tabs are 44px. Focus is a 2px brand outline with 2px offset.

## Constraint
The production CSP forbids inline styles and inline scripts. Do not add `style=` attributes to Astro markup or SVG; use presentation attributes or classes.
