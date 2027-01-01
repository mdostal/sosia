# Design review — Career automatic acceptance (Brief D)

*Date:* 2026-12-31T20:29:28-06:00
*Topic:* `career-automatic` (`rt-34-brief-d-automatic`, `PANT-4823`)
*Drawings reviewed:* `.pHive/design/career-automatic/{waiting.html,settings.html,home.html}` (`v2`, 117 rendered PNGs)
*Verdict:* `approved` (`0` open findings)

## Scope & automated checks

- **Token & contrast verification (`source/measure.mjs`):** `33/33` pairs pass WCAG 2.2 AA in both light and dark themes; every colour maps directly to `web/src/tokens.css`.
- **Playwright render, width, `axe-core`, and behaviour suite (`source/shoot.mjs`):** `245 good, 0 bad` across:
  - 26 states × `1440 px` and `390 px` × light & dark themes, plus `320 px`, `1100 px`, `1280 px`, `200%` text, WCAG 1.4.12 wide text spacing, and `forced-colors: active`.
  - Zero `axe-core` WCAG 2.1/2.2 AA violations.
  - Zero sideways scroll, zero clipped text, zero duplicate IDs, `>= 44 px` touch targets on `< 1100 px`, `>= 24 px` desktop targets.
  - Interactive checks covering 214 lines across 3 passes, two-column `1440` vs single-column `390` (with zero vertical flex gaps), keyboard tab navigation (`ArrowLeft`/`ArrowRight`) and `Escape` focus restoration, undo + `Take it in again` + left-out reasons (with unnamed held line), 1,000-line undo stopped at 400/600, `"rests on one source now"`, `few`/`none`/`off`/`many` + `Open the paper`, Settings `#automatic` switch & `Wide` `+47` preview, Home first-time notice flow, Copy-of-GigRadar consistency, zero `.mo-meet`/`.mo-tick` elements, and word rule verification.

## Visual inspection & findings resolved before approval

Visual review of rendered desktop (`1440 px`) and mobile (`390 px`) PNGs in both light and dark themes (`v2-log-full`, `v2-log-again-left-out`, `v2-log-undo-stopped`, `v2-log-undone`, `v2-log-undo-failed`, `v2-log-few`, `v2-log-copy`, `v2-settings-careful`, `v2-settings-wide`, `v2-settings-off`, `v2-settings-copy`, `v2-home-notice`, `v2-home-copy`, `v2-log-full-forced`) caught and resolved 6 items between v1 and v2:

1. **Touch target on Settings mobile link (`v1` → fixed in `v2`):** An inline `min-height: 24px` override on `"See what was taken in"` shrunk the link below `44 px` on `390 px`/`320 px`. Removed the inline style and scoped `24 px` to `@media (min-width: 1100px)` only (`44 px` below `1100 px`).
2. **Duplicate half-square mark per log line (`v1` → fixed in `v2`):** Each active line rendered both a standalone 16 px half-square beside the title and the `Marks.mark("auto")` pill below. Removed the duplicate standalone glyph so each line displays the Brief A half-square pill cleanly once.
3. **Settings `Wide` preview and `Off` badge accuracy (`v1` → fixed in `v2`):** On `state=wide` before confirmation, `Careful` now remains `In use` while `Wide` shows `Previewing`; on `state=off`, neither level wears `In use` and the off explanation sentence appears once without duplication.
4. **Mobile section spacing in Settings (`v1` → fixed in `v2`):** Added `@media (max-width: 760px) { .cols .stack { margin-top: 28px } }` so `"Your twin holds its own records"` clears `"See what was taken in"` cleanly.
5. **Mobile open-line captures (`v1` → fixed in `v2`):** Pre-opened the first job on `undone`, `undo-failed`, `one-source`, and `kept-yes` so `390 px` captures directly show inline `Undo` / `Take it in again` buttons standing underneath each line with zero vertical flex gap.
6. **Home notice action rhythm & word-rule check (`v1` → fixed in `v2`):** Tightened `.auto-notice-acts` spacing and centered action links; replaced `Math.round` in `waiting.js` with `Math.floor` and checked all authored source and markdown files for the word rule.

## Acceptance checklist (`rt-34-brief-d-automatic`)

- [x] Three places only (`Settings #automatic`, `Waiting` second tab `"For you | Taken in automatically"`, `Home` first-time notice); no new top-level navigation item.
- [x] Word rule enforced everywhere: `"pass"` / `"passes"` only.
- [x] Half-square mark of Brief A (`--twin-text` / `--twin-field`); never called confirmed or yes; never has a tick or mustard.
- [x] Zero movement on automatic acceptance; `waiting-yes` never used in Brief D; strictly additive `auto-undo-steps` added to `.pHive/brand/motion.yaml`.
- [x] Log does not read as a to-do list (no badge, asks for nothing); `For you` keeps its badge and `Cards | Rows`.
- [x] Undo is itself undoable (`Take it in again`), names left-out items and reasons (while keeping held items unnamed), keeps owner-confirmed lines, shows 1,000-line undo stopped at 400, inline error at line, and `"rests on one source now"` in words.
- [x] Copy of GigRadar states once in the top banner why nothing can be changed with a `"Make it my own"` link and hides all write controls.
- [x] Strictly made-up people, firms, and products only; `./scripts/check-tokens` and `./scripts/check-public` verified.
