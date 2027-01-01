# Source of Brief G — Record (`career-record`)

| File | What it is |
| --- | --- |
| `data.js` | Made-up career rows for Jobs (6 core + 60-row stress), Projects (14 core + 60-row stress), Technologies (34 from `Life.FULL`), and Certificates (9 certificates with 4 under `Guild of Small Forges` grouped, version, `"Version 4 or 5: which one?"`, `"The certificate itself is not on file"`, and `"Your own word"`). |
| `record.css` | Record layout: full table when no piece is open, `1100–1279 px` secondary column folding, `>= 1280 px` `280 px` list beside the Brief E opened page, `< 1100 px` and `<= 50 rem` (`200%` text) stacked blocks, forced-colours support, and mobile flex resets. |
| `record.js` | Interactive Record screen: search, `Jobs | Projects | Technologies | Certificates` (plus existing Record tabs), filters (`Only not yet`, `Only taken in automatically`, `One source so far`), 50-row pagination (`Show more`), certificate giver grouping (3+), and live Brief E `Page.open()` integration. |
| `build.mjs` | Compiles standalone `../record.html` using `career-marks/source/shell.mjs`, `career-years/source/life.js`, and `career-page/source/{graph.js,page.js,page.css}`. |
| `measure.mjs` | Measures WCAG 2.2 AA contrast of every colour pair from the live rendered DOM in light and dark themes and verifies 100% token coverage against `web/src/tokens.css`. |
| `shoot.mjs` | Renders all `v2-<state>-<width>-<theme>.png` captures (`1440`, `390`, plus `320`, `1100`, `1280`, `200%` text, `forced-colors`) and runs `axe-core` WCAG 2.1/2.2 AA, reflow, target size, word-rule, and interactive behaviour checks. |

## Rebuild & verify

```bash
export PATH="$HOME/.nvm/versions/node/v24.18.1/bin:$PATH"
node .pHive/design/career-record/source/build.mjs
node .pHive/design/career-record/source/measure.mjs
node .pHive/design/career-record/source/shoot.mjs
```
