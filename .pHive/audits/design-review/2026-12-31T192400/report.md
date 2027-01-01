# Work Report: Design Review — 2026-12-31T192400

**Reviewed:** `.pHive/design/career-page/`: `brief.md`, `constraints.md`, `accessibility-constraints.md`, `animations-constraints.md`, `page.html`, `record.html`, `card.html`, `source/`, the `v2` pictures (light and dark, at 1440, 390, 320, 1100, 200 % text, forced colours)
**Artifact target:** design
**Round:** second and last. The first report is `.pHive/audits/design-review/2026-12-31T143900/report.md`.
**Request:** `rt-35-brief-e-page-with-margin` (`PANT-4824`), for the builders of rt-36, rt-18, rt-79, rt-80, rt-81 and rt-82
**Verification:** Playwright behaviour suite (`shoot.mjs behaviour`, 95 checks), multi-width / 200 % text / forced-colours / wide-spacing / axe-core suite (`shoot.mjs widths`, 125 checks), measured token & contrast script (`measure.mjs`, 18 pairs in light and dark), visual inspection of `v2` PNGs across 1440, 390 and 320 in light and dark, `scripts/check-tokens`, `scripts/check-public`, and `index.yaml` path verification. Everybody and everything named here is made up.

## Findings

No blocking, significant, or cosmetic findings remain open.

### Findings of the first round (`2026-12-31T143900`)

| Finding | State | How it was checked |
| --- | --- | --- |
| B1 [A1] focus behind fixed bottom bar at 390 / 320 | resolved | `shoot.mjs` `a1`: 0 of 148 stops hidden on `page` (390×844), 0 of 70 on `card` (390×844), 0 of 106 on `page` (320×256) |
| B2 [D1] quotes did not prove their line | resolved | `shoot.mjs` `words`: all 545 number quotes across all pages match what their line claims |
| B3 [A3] card yes button counted followed page ticks | resolved | `shoot.mjs` `a3`: followed page has 0 ticks; Escape keeps `37 of 37 ticked … Yes to 37 lines`; rule written in `brief.md` section 10 |
| S1 [D2] role and certificate quotes | resolved | `shoot.mjs` `words` (545/545 pass) and visual check of `v2-record-1440-light.png` |
| S2 [D3] client counts across multiple projects | resolved | `shoot.mjs` `sure` and visual check of `v2-client-1440-light.png` (Tansy & Rook shows `2 taken in automatically` and `and 1 project without dates`) |
| S3 [D4] waiting line with one source | resolved | `shoot.mjs` `sure` and visual check of `v2-full-1440-light.png` (`Orderbase`, `Barcode readers`, `React` show `One source so far`) |
| S4 [D5] Perl dispute quotes | resolved | visual check of `v2-conflict-1440-dark.png` and `v2-says-no-1440-light.png`: quotes are about Perl only |
| S5 [D9] Web accessibility table vs page | resolved | verified consistent (`yes` in `graph.js` and approved table) |
| S6 [D10] talk-only tech called "your own word" | resolved | `shoot.mjs` `sure`: Welding does not say "own word", says "Not tied to any work" once |
| S7 [D6] unticking a project left its technologies ticked | resolved | `shoot.mjs` `d6`: unticking `Print orders` unticks `Orderbase` and `Labelforge`, updates `Tansy & Rook` to `for Proof viewer`, re-ticking restores them; rule recorded in `brief.md` section 10 |
| S8 [A8, D8] 130-line card in one closed list | resolved | `shoot.mjs` `a8` and visual check of `v2-card-130-1440-light.png`: 9 year groups (`2025`..`2018` + `Without dates`), each with ticked count, `aria-describedby` on button, `All 43` opens all |
| S9 [A7] source opened from list showed only one line | resolved | `shoot.mjs` `a7`: source lists all 16 lines and updates quote per line |
| S10 [D7, D12] client missing job link, roles not links | resolved | `shoot.mjs` `sure` and visual check of `v2-client-1440-light.png` (`Where 2` first with `Larkspur Maps` and `Freelance work`; all 3 roles linked) |
| S11 [A2] "All 11" jumped focus and toggled technologies | resolved | `shoot.mjs` `a2`: focus stays on `src`/`projects` buttons, `state.all` unchanged |
| S12 [A4] unfolded words behind phone bar | resolved | `shoot.mjs` `a4`: from 700 px and 600 px, words end at 770 px above the 783 px bar |
| S13 [A5] Escape/Close returned focus off-screen | resolved | `shoot.mjs` `a5`: Escape and Close land in view at 390 and 1440, not under years; after `To the line`, Escape stays at line |
| S14 [A6] all 11 open scrolled line out of view at 1440 | resolved | `shoot.mjs` `a6`: words open under the line when margin is taller than window, line stays still |
| S15 [M6] pressed technology bar jumped and mismeasured years line | resolved | `shoot.mjs` `m6`: from 450, 600, 700 px, bar moves 0 / 0 / 83 px, title in sight, years line begins at job |
| S16 [M1] maroon edge drifted on scroll | resolved | `shoot.mjs` `m1`: after 0, 60, 120, 240 px scroll, edge stays within 2 px on both `page` and `card` |
| S17 [M2] hover and focus lit two lines | resolved | `shoot.mjs` `m2`: only one line shines when pointer and focus disagree |
| S18 [M3] moving into open words lit 13 lines | resolved | `shoot.mjs` `m3`: open words keep only their one line lit |
| S19 [M4] pressing another number while paper open | resolved | `shoot.mjs` `m3`: paper updates in place without re-entering |
| S20 [M5] resize replayed fade and lost scroll | resolved | `shoot.mjs` `m5`: 0 faded elements on resize, line stays in view |
| S21 [M7] double click went two pages deep | resolved | `shoot.mjs` `m7`: double click goes one page deep |
| C1–C14 cosmetic items | resolved | `shoot.mjs` `names`, `a13`, `m9`, `m10`, `d13`, `words` and visual check of `v2-full-390-*`, `v2-says-no-1440-light.png` |

### Acceptance criteria (`rt-35-brief-e-page-with-margin`)

| Criterion | Result | Evidence |
| --- | --- | --- |
| 14 projects, 11 sources at 1440; head order name, when, how sure; All 14 & All 11 | met | `v2-full-1440-light.png`, `v2-full-1440-dark.png`, `shoot.mjs` `more`, `a2` |
| One column at 390 and 320, sources at end, pressed number opens under line | met | `v2-full-390-*`, `v2-unfolded-390-light.png`, `v2-unfolded-320-light.png`, `shoot.mjs` `one`, `a1`, `a4` |
| All ten states in light and dark at 390 and 1440 | met | all 40 PNGs present and verified (`full`, `few`, `nothing`, `own`, `waiting`, `taken-in`, `says-no`, `held`, `conflict`, `error`) |
| Followed name shows Back naming where it leads | met | `v2-followed-1440-light.png` (`Back to Larkspur Maps`), `shoot.mjs` `follow` |
| Maroon edge joins line to source on point | met | `v2-point-1440-light.png`, `shoot.mjs` `edge`, `m1`, `m2`, `m9` |
| `career-page` in `.pHive/design/index.yaml`, every path exists | met | verified after merging `origin/dev`; 0 missing paths; purely additive diff |
| `.pHive/brand/motion.yaml` additive only vs `dev` | met | 0 lines removed or altered against `origin/dev` |
| Design review file beside drawing, no blocking finding open | met | this report (`approved`, 0 blocking), linked in `index.yaml` |
| Strictly made-up names only | met | visually inspected PNGs and `scripts/check-public` OK |

## Changes Made

- Updated the `Open the paper` contrast row in `.pHive/design/career-page/brief.md` (`6.03 | 7.51`, matching `measure.mjs` on v2) and marked the brief approved by this second pass.
- Pointed `career-page`'s `review:` entry in `.pHive/design/index.yaml` and `.pHive/audits/design-review/latest.yaml` to this report.

## Remaining Issues

None blocking or significant. Open points already recorded in `brief.md` remain for downstream stories (`rt-36` / brief F for card saving and left-out confirmation, `rt-82` for the approved Record table at 200 % text and 1100 px, `rt-79` for updating `source-open` wording when building).

**Not checked:** a real screen reader, a real phone, Safari/Firefox, Windows with a real contrast theme, human testing.

## Summary

All 3 blocking, 21 significant, and 14 cosmetic findings from the first review pass are verified resolved in rendition `v2`. Automated behaviour (95/95), multi-width/accessibility (125/125), contrast/token (18/18), `check-tokens`, and `check-public` checks all pass cleanly, and visual inspection across desktop and phone viewports in light and dark themes confirms high legibility, brand compliance, and strictly made-up names. Ready for `rt-36`, `rt-18`, and `rt-79`–`rt-82`.

## Verdict

approved
