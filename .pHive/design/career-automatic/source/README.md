# Source for `career-automatic` (Brief D)

Makes standalone HTML drawings (`waiting.html`, `settings.html`, `home.html`), verifies contrast against `web/src/tokens.css`, renders `v2` PNGs at `1440`, `390`, `320`, and `1100` in light, dark, `200%` text, and forced colours, and runs `axe-core` WCAG 2.1/2.2 AA + interactive behaviour checks.

## Rebuild and check

```bash
export PATH="$HOME/.nvm/versions/node/v24.18.1/bin:$PATH"
node .pHive/design/career-automatic/source/build.mjs
node .pHive/design/career-automatic/source/measure.mjs
node .pHive/design/career-automatic/source/shoot.mjs
```

## Files

- `data.js` — strictly made-up career dataset (214 lines in 3 passes, few <10, 5+ passes with Earlier passes, left-out reasons, kept-yes, one-source-now, careful/wide examples)
- `auto.css` — layout, marks, switches, log, notice, forced-colors, and mobile `<=760px` rules using tokens from `web/src/tokens.css` only
- `waiting.js` — Waiting screen with `"For you | Taken in automatically"` tabs, passes & jobs, inline/drawer sources, Undo & Take it in again, stopped 1,000-line undo
- `settings.js` — Settings -> `"Your records"` -> `#automatic` switch (`on`/`off`, `careful`/`wide`, counts, 3 examples each)
- `home.js` — Home screen with first-time notice (`Look · Undo all · Turn off`, Close, inline Undo all ask)
- `build.mjs` — bundles standalone HTML files using `../career-marks/source/shell.mjs`
- `measure.mjs` — computes exact rendered WCAG 2.2 AA contrast ratios across light & dark and validates every colour against `web/src/tokens.css`
- `shoot.mjs` — renders all `v2-*.png` snapshots and verifies layout, targets, `axe-core`, word rule, and interactive flows
