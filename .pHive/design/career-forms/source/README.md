# Brief H Source — `career-forms` (`rt-38`)

Standalone HTML drawings built from `web/src/tokens.css`, real fonts, Sosia logo, and Brief A's shared shell (`../career-marks/source/shell.mjs`).

## Files

- `forms.css` — Shared styles for all four drawings (`100%` `web/src/tokens.css` tokens, container queries, mobile flex resets, `forced-colors: active`).
- `settings.js` — Settings five groups (`Who thinks`, `You`, `Who may see it`, `Your records`, `This app`), Voice + base model states, Search block states, all 12 old-address anchors, Copy of GigRadar, Paired device.
- `home.js` — Home screen with quiet Search-building strip (`?search=building`) and clean absence once built (`?search=on`).
- `forms.js` — Small forms under a piece: `Say where` (`?form=say-where`), `These two are one` (`?form=join`), and `Type a certificate` (`?form=cert`).
- `judge.js` — Judging what was taken in (`judge.html`) from Waiting → `Taken in automatically`.
- `build.mjs` — Compiles standalone `../settings.html`, `../home.html`, `../forms.html`, `../judge.html`.
- `measure.mjs` — Verifies zero bespoke hexes and measures computed DOM contrast across 26 pairs in light and dark mode (52 checks), auto-resolving exact token names from `web/src/tokens.css`.
- `shoot.mjs` — Renders all `v2-*.png` screenshots (`1440` and `390`, light and dark) and runs `320`/`1100`/`1280`/`200%` text/WCAG 1.4.12 spacing/`forced-colors: active`, `axe-core` WCAG 2.1/2.2 AA, target size, mobile flex-gap, word-rule, and interactive behaviour checks.

## Commands

Run from the repository root (with Node 24 on `PATH` and an isolated `TMPDIR`):

```bash
node .pHive/design/career-forms/source/build.mjs
node .pHive/design/career-forms/source/measure.mjs
node .pHive/design/career-forms/source/shoot.mjs
```
