# Work Report: Design Review — 2026-12-31T192500

**Reviewed:** `.pHive/design/career-reading/`: `brief.md`, `add.html`, `home.html`, `source/`, the `v2` pictures (light and dark, at 1440 and 390); `papers-read` in `.pHive/brand/motion.yaml`
**Artifact target:** design
**Round:** second and last. The first report is `.pHive/audits/design-review/2026-12-31T143333/report.md`.
**Request:** `rt-33-brief-c-read-my-papers`, for the builders of rt-74, rt-70 and rt-73
**Verification:** Playwright behaviour suite (`shoot.mjs behaviour`, 327 checks), multi-width / 200 % text / 200 % zoom / forced-colours / axe-core suite (`shoot.mjs widths`, 518 checks), visual inspection of `v2` PNGs across 1440 and 390 in light and dark, `scripts/check-tokens`, `scripts/check-public`, `motion.yaml` diff against `origin/dev`, and `index.yaml` path verification. Everybody and everything named here is made up.

## Findings

No blocking, significant, or cosmetic findings remain open.

### Findings of the first round (`2026-12-31T143333`)

| Finding | State | How it was checked |
| --- | --- | --- |
| B1 double press on Hold undid itself | resolved | `shoot.mjs behaviour`: two presses 120 ms apart count once for Hold, Let it go, Read this one too, and Leave it out |
| B2 reading stops by itself: silent, focus lost, phone bar vanished | resolved | `shoot.mjs behaviour`: all 6 live causes (`limit`, `signed_out`, `offline`, `model_down`, `other`, `no_model`) at 1440 and 390 announce cause + kept work, keep focus off `body`, keep phone bar visible without moving what is in view; failed Stop also visible in phone bar |
| B3 no way to read new papers after the end | resolved | `shoot.mjs behaviour` and visual check of `v2-fresh-1440-light.png`: from both `done` and `nothing`, taking website pages or letting a held paper go shows `N more papers have not been read…`, keeps the last receipt line, and starts a new reading (`Paper 1 of 2`) |
| S1 website background progress & rt-69 contract | resolved | `shoot.mjs behaviour`: closing while looking or taking updates the `Your website` line (`Looking…`, `12 pages found…`, `9 taken, 1 not.`) and `Open` returns to the state; rt-69 gap documented in `brief.md` section 8 |
| S2 missing stop causes (`model_not_running`, other `ModelError` codes) | resolved | visual check of `v2-model-down-1440-dark.png`, `shoot.mjs behaviour` (`model-down`, `other`), and full code table in `brief.md` section 8 |
| S3 numbers and held certificates disagreed | resolved | `shoot.mjs behaviour`: every state's card, source kinds, filters, and Held papers counts agree; `lathe-safety-card.pdf` is in Held papers and counted under Certificates |
| S4 receipt omitted what was found and shut-pass guidance | resolved | visual check of `v2-done-1440-light.png` and `v2-done-shut-1440-light.png`: `Found: 9 jobs, 63 technologies.` and shut-pass guidance present |
| S5 whole parts redrawn, losing focus and re-fading | resolved | `shoot.mjs behaviour`: focus stays on source links, `#find` input (keeping typed value), and `Close` while papers finish and at the end; switching filters does not blink heading/controls; `papers-read` updated in `motion.yaml` |
| S6 holding first paper shifted button | resolved | `shoot.mjs behaviour`: button stays within 1 px at 1440 and 390 across `few`, `stopped`, `done`; second press on same spot lets the same paper go |
| S7 website stole focus and double Enter re-submitted | resolved | `shoot.mjs behaviour`: background list arrival keeps focus on `Read my papers`; second Enter does not send empty address or restart after `Stop looking` |
| S8 phone Stop bar covered Take button at 200 % text | resolved | `shoot.mjs behaviour`: at 390 with 200 % text in `running`, `stop-failed`, and `comes=limit`, `Take` button stays completely above `.stopbar` |
| S9 no-model list named "your Claude" and omitted counts | resolved | `shoot.mjs behaviour` and visual check of `v2-no-model-1440-light.png`: card shows counts + `would go to the one you choose`, list names nobody |
| S10 progress announcements | resolved | `shoot.mjs behaviour`: announces at each tenth of the way; `brief.md` section 7 updated |
| S11 progress bar animated on total change | resolved | `shoot.mjs behaviour`: 0 `clip-path` transitions on hold or added page, 1 transition when a paper finishes; `motion.yaml` updated |
| S12 Home link used 27 px Alegreya | resolved | `shoot.mjs behaviour` and visual check of `v2-home-limit-1440-light.png`: link font size matches sentence in all states |
| S13 placeholder contrast in dark theme | resolved | `shoot.mjs widths` (axe-core contrast passes across light/dark and all widths) |
| C1–C9 cosmetic items | resolved | verified in `shoot.mjs behaviour`, `brief.md`, and `v2` screenshots |

### Acceptance criteria (`rt-33-brief-c-read-my-papers`)

| # | Criterion | Result | Evidence |
| --- | --- | --- | --- |
| 1 | `before`: how many go, how many held, list with Hold / Let it go | met | `v2-before-1440-light.png`, `v2-before-390-dark.png`, `shoot.mjs behaviour` |
| 2 | running: count (`Paper 38 of 131`, upheld in round 1), bar moves only when paper done, Found so far, Stop, time after five | met | `v2-running-1440-light.png`, `v2-running-390-light.png`, `shoot.mjs behaviour` |
| 3 | limit, no model, offline: cause, what is kept, what to do; none looks like the end | met | `v2-limit-1440-dark.png`, `v2-no-model-1440-light.png`, `v2-offline-1440-light.png`, `v2-model-down-1440-dark.png`, `shoot.mjs behaviour` |
| 4 | close versions: longest read, others "offered, not read" with a way to read one | met | `v2-list-close-1440-light.png`, `shoot.mjs behaviour` |
| 5 | website: list, 60, one page, no text without scripts, some failed, another host refused, taken | met | all 7 states drawn in light & dark at 390 & 1440 (`site-list`, `site-sixty`, `site-one`, `site-notext`, `site-some`, `site-away`, `site-taken`) and verified in `shoot.mjs` |
| 6 | 390 px: reading first, Stop above bottom bar | met | `v2-before-390-dark.png`, `v2-running-390-light.png`, `shoot.mjs behaviour` (including 200 % text) |
| 7 | `career-reading` in `.pHive/design/index.yaml`, every path exists | met | verified after merging `origin/dev`; 0 missing paths; purely additive diff |
| 8 | `.pHive/brand/motion.yaml` additive only vs `dev`, with less-motion form | met | only `papers-read` added (`less_motion: "The same, 120 ms"`), 0 existing lines altered or removed |
| 9 | Design review file beside drawing, no blocking finding open | met | this report (`approved`, 0 blocking), linked in `index.yaml` |
| 10 | Strictly made-up names only | met | visually inspected PNGs and `scripts/check-public` OK |

## Changes Made

- Linked this second-pass review report in `.pHive/design/index.yaml` (`career-reading`), `.pHive/design/career-reading/brief.md`, and `.pHive/audits/design-review/latest.yaml`.

## Remaining Issues

No issues remain for the drawing. Planner/builder contract notes carried forward from round 1 stay documented in `brief.md` section 8 (`rt-74` paper-naming parameter on `POST /api/reading/start`, `rt-73` error code and failed-paper counting, `rt-69` queryable website-fetch state, and updating the example count wording in story text from `38 of 142` to `38 of 131`).

**Not checked:** a real phone, real screen readers, Safari/Firefox, human testing.

## Summary

All 3 blocking, 13 significant, and 9 cosmetic findings from the first review pass are verified resolved in rendition `v2`. Automated behaviour (327/327), multi-width/accessibility (518/518), `check-tokens`, and `check-public` checks all pass cleanly, `motion.yaml` adds only `papers-read` with its less-motion form, and visual inspection across desktop and phone viewports in light and dark themes confirms clarity, contrast, brand tokens, and strictly made-up names. Ready for `rt-74`, `rt-70`, and `rt-73`.

## Verdict

approved
