# Work Report: Design Review — 2026-12-31T194146

**Reviewed:** `.pHive/design/career-questions/`: `brief.md`, `constraints.md`, `accessibility-constraints.md`, `animations-constraints.md`, `waiting.html`, `page.html`, `home.html`, `timeline.html`, `source/`, the `v2` pictures (light and dark at `1440` and `390`, plus `320`, `1100`, `200%` text, and forced colours), and `.pHive/brand/motion.yaml` (`card-parts`)
**Artifact target:** design
**Request:** `rt-36-brief-f-job-card-and-questions` (`PANT-4825`), for the builders of `rt-18` and `rt-83`
**Verification:** Playwright contrast & token check (`measure.mjs`, 29 pairs in light & dark), Playwright screenshot + multi-width/200%-text/forced-colours/wide-spacing/axe-core + interactive behaviour suite (`shoot.mjs`, 302 checks, 0 failures), visual inspection of rendered PNGs across `1440` and `390` in light and dark, `scripts/check-tokens`, `scripts/check-public`, and `index.yaml` path verification. Everybody and everything named here is made up.

## Findings

No blocking, significant, or cosmetic findings remain open.

### Findings identified and resolved during review

| Finding | Severity | State | How it was resolved & verified |
| --- | --- | --- | --- |
| Dark-mode 130-line progress fill (`--twin` on `--lift`) measured `2.47:1` (< `3.0:1`) | blocking | resolved | Switched `.jc-bar-fill` and `.tl-track .seg.is-you` to `var(--twin-text)`. Re-measured via `measure.mjs`: `8.89:1` light, `9.11:1` dark (all 29/29 pairs pass). |
| `<mark>` inside Home `.qb-tie` (`"Which stay?"`) and Timeline `.tl-quotes` fell back to browser-default neon yellow `#FFFF00` | blocking | resolved | Broadened highlight rule from `.qb-q mark` to `.qb mark` and added `.tl-quotes mark` using `var(--source-pale)` + `var(--source)` underline. Verified visually in `v2-home-three-1440-light.png` and `v2-timeline-open-1440-light.png`. |
| Pressing `Undo` immediately after `"I don't know"` / `"Later"` / saving was ignored during the 350 ms double-click guard | significant | resolved | Scoped the guard in `question.js` and `card.js` to duplicate clicks on the same action (`act === lastAct`) so `Undo` always responds immediately. Verified by `shoot.mjs` `dontKnowAndLaterAreQuiet`. |
| Horizontal overflow / text clipping at `320px` with `200%` text or WCAG 1.4.12 wide spacing on 4 states (`card-130-stopped`, `home-three`, `timeline-open`, `page-open`) | significant | resolved | Enabled clean wrapping on `.pg-year .pg-all`, `.qb .lk.src`, `.ex-head p` / `.ex-parts`, and `.tl-btn` / `.tl-meta` in `questions.css` and `timeline-way.css`. Re-verified via `shoot.mjs widths` (`0` overflows, `0` clips across 130 checks). |
| Home `state=none` showed `"0 questions where sources disagree"` in `"What is missing"` | significant | resolved | Omitted the row when 0 questions are open. Verified visually in `v2-home-none-1440-light.png`. |
| 130-line card year groups placed `"Without dates"` in the middle and `2021` last | cosmetic | resolved | Sorted year groups descending (`2025`–`2018`) with `"Without dates"` last in `card.js`. Verified visually in `v2-card-130-stopped-1440-light.png`. |
| Saved card joined receipt repeated the employer title twice directly below the card heading | cosmetic | resolved | Changed owner-half heading to `"Your yes"` (`13 lines confirmed by you for Larkspur Maps.`). Verified visually in `v2-saved-1440-light.png`. |
| Half-done card header still counted answered question as open, and `"Nothing asks for you"` still showed the shell nav `6` badge | cosmetic | resolved | Counted only open unanswered questions in `summaryCountsHtml()`, and removed `.nav .count, .bar .count` on `state=nothing`. Verified visually in `v2-nothing-1440-light.png`. |

### Acceptance criteria (`rt-36-brief-f-job-card-and-questions`)

| Criterion | Result | Evidence |
| --- | --- | --- |
| Job card in Waiting built as `career-page` with ticks; every undisputed line starts ticked; single-source (`Print orders`) starts ticked and says `"one source so far"`; button counts ticked lines; at most 3 cards then `"That is enough for now"` / `"Next three"` | met | `v2-q-years-1440-light.png`, `v2-full-1440-light.png`, `v2-three-done-1440-light.png`, `shoot.mjs` `undisputedStartsTicked`, `cardSaveUndoAndThreeBatch` |
| Disputed line (`"Which one is right?"`) drawn once for job card, opened page, and Home; sides beside each other at 1440 and stacked at 390; neither preselected | met | `v2-q-years-1440-light.png`, `v2-q-years-390-light.png`, `v2-page-open-1440-light.png`, `v2-home-three-1440-light.png`, `v2-home-three-390-light.png`, `shoot.mjs` `sideBySideAndStacked`, `homePlacementAndCaps` |
| All 6 questions with `"I don't know"` and `"Later"`, including all 3 D84 one-or-two-jobs pairs (and `Developer`/`Senior software developer` as one ticked line, NOT asked) | met | `v2-q-years-*`, `v2-q-jobs-*`, `v2-q-spelling-*`, `v2-q-saysno-*`, `v2-q-version-*`, `v2-q-stay-*`, `shoot.mjs` `allSixQuestionsHaveDontKnowAndLater`, `undisputedStartsTicked` |
| All required states in light and dark at 1440 and 390 (`something-else`, `dont-know`, `later`, `saved`, `undone`, `not-saved`, `half-done`, `line-changed`, `three-done`, `nothing`, `giver-full`, `giver-few`, `no-employer-full`, `no-employer-few`, `card-130-stopped`, `copy`) | met | All 154 `v2` PNGs present and checked by `shoot.mjs` (`0` axe violations, `0` overflows) |
| Home placement (right column at 1440, after `"Try a question"` at 390), 10-question cap copy, omitted when 0 open | met | `v2-home-three-*`, `v2-home-ten-*`, `v2-home-none-*`, `shoot.mjs` `homePlacementAndCaps` |
| Way from `?` on timeline to its card (`"Answer on the card"`, never `"cannot take your answer yet"`), after Yes (`?` gone), and already answered meanwhile | met | `v2-timeline-open-*`, `v2-timeline-answered-*`, `v2-from-timeline-*`, `v2-answered-meanwhile-*`, `shoot.mjs` `timelineWayToCard` |
| `.pHive/brand/motion.yaml` additive only (`card-parts`) and `.pHive/design/index.yaml` additive only with every path verified on disk | met | `git diff origin/dev` verified strictly additive; path verification script passed with 0 missing files |
| `scripts/check-tokens`, `scripts/check-public`, strictly made-up names only | met | Both scripts pass cleanly; visual inspection confirms made-up names only |

## Remaining Issues

None blocking or significant.

**Not checked:** Frame0 (not installed), real screen readers, physical phone hardware, Safari/Firefox, real Windows contrast theme, human usability testing.

## Summary

All contrast/token checks (29/29 in light and dark), Playwright layout/accessibility/axe-core/behaviour checks (302/302), visual inspections across 1440 and 390 in light and dark, `check-tokens`, `check-public`, and `index.yaml` path checks pass with zero open findings. Ready for `rt-18` and `rt-83`.

## Verdict

approved
