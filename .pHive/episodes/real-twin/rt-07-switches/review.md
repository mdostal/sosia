# Review and validation

Self-review and visual QA complete. No `src/` files or forbidden screen files (`Timeline.tsx`, `YearsOfUse.tsx`, `timeline-rows.ts`, `Record.tsx`, `Page.tsx`, `Settings.tsx`) were touched. The late-arrival focus guard (`moved` ref in `web/src/screens/HowYouSound.tsx`) and both of its tests remain intact. Tone levels (`PANT-4918`) were left out as requested.

| Acceptance criterion | Evidence |
| --- | --- |
| Two ticks (`For work`, `For friends`) under each shown version; both on allowed; never finishes a card; survives reload | `web/src/__tests__/how-you-sound.test.tsx` ("ticks For work and For friends at once..."), `web/src/__tests__/voice-ways.test.tsx` (both & one), `web/e2e/how-you-sound.spec.ts` ("ticks save across reload..."), `web/e2e/how-you-sound-ways.spec.ts` (both & one) |
| Undo never removes a tick; Earlier answers shows and changes ticks | `web/src/__tests__/how-you-sound.test.tsx` ("keeps a tick when an answer is undone, and lets Earlier answers change ticks"), `web/e2e/how-you-sound.spec.ts` ("ticks save across reload...") |
| Screen-reader state (`aria-pressed`), optional description, and "No tick means you have not said." | `web/src/__tests__/how-you-sound.test.tsx` ("ticks For work and For friends at once...") and axe-core checks in `how-you-sound.spec.ts` & `how-you-sound-ways.spec.ts` |
| Failed tick save reverts tick, alerts with mark/version/card + "Your tick is as it was.", and Try again saves it | `web/src/__tests__/how-you-sound.test.tsx` ("reverts a tick when saving fails..."), `web/e2e/how-you-sound.spec.ts` ("ticks save across reload...") |
| Card-scoped keys (WCAG 2.1.4): arrows, `W`, `F` act only while focus is inside `#vc-card`; never in menu, Fix it, or open scroll box; `↓`/throw down is Later in all 3 ways; `↑` does nothing in `both`/`one`; `W`/`F` do nothing in `both` | `web/src/__tests__/how-you-sound.test.tsx` ("ArrowDown is Later, and W and F tick only when focus is inside the card"), `web/src/__tests__/voice-ways.test.tsx` (both & one), `web/e2e/how-you-sound.spec.ts`, `web/e2e/how-you-sound-ways.spec.ts` |
| `both` shows both versions side by side (from 761 px; stacked on phone), `←` version 1, `→` version 2, `↓` Later | `web/src/__tests__/voice-ways.test.tsx`, `web/e2e/how-you-sound-ways.spec.ts` (mouse, touch, keyboard, reduced motion), visual QA screenshots at 1440 & 390 light/dark |
| Long message `Show all` / `Show less` scrolls inside card without shifting answer buttons; arrow keys scroll inside message | `web/e2e/how-you-sound.spec.ts` ("long message opens Show all inside the card without shifting buttons, and scrolls with arrows"), visual QA at 1440 light |
| Visual QA at 1440 & 390, light & dark, zero overflow at 320 px, axe-core clean | Playwright screenshot inspection of `hand`, `both`, `one`, `long`, `notsaved` at 1440 & 390 light/dark + 320 px check (`wide320: false`, `dotsHidden320: true`) + 8 axe-core E2E passes |
| Full suite / `scripts/verify` | Not run per task instructions (focused suites only; full gate pending reviewer / CI) |

## Validation commands run

- `./scripts/check-public` — OK (1431 files)
- `./scripts/check-tokens` — OK
- `npm run typecheck` & `npm run typecheck -w web` — 0 errors
- `LD_PRELOAD=/pantheon/scratch/sosia/quicksync/quicksync.so npx vitest run --testTimeout=30000 src/__tests__/voice-fits.test.ts` — 24 passed
- `LD_PRELOAD=/pantheon/scratch/sosia/quicksync/quicksync.so npx vitest run --testTimeout=30000 src/__tests__/how-you-sound.test.tsx src/__tests__/voice-ways.test.tsx` — 23 passed
- `npm run build:web` — OK
- `LD_PRELOAD=/pantheon/scratch/sosia/quicksync/quicksync.so npx playwright test e2e/how-you-sound.spec.ts e2e/how-you-sound-ways.spec.ts --workers=2` — 37 passed

## Visual QA fixes made

1. Desktop `.vc-foot .vc-more` stayed visible because `.vc-foot .lk` had higher specificity than `.vc-more`; raised specificity to `.vc-foot .vc-more` inside `@media (min-width: 1061px)`.
2. `.vc-fit-err` wrapped icon, message and `Try again` onto three stacked lines on desktop and did not span `.vc-foot` on 390 px; switched to inline flow on desktop and dedicated row 2 on mobile.
3. On 390 px `one` view, `"Sounds like me"` wrapped; matched `1fr 1.35fr` column ratio on `<= 760px`.
4. Reserved `.vc-foot .vc-news` as row 2 (`min-height: 24px`) on `<= 760px`, switched `.vc-saved` to plain green bold inline text with `.mo-appear` (`note-saved`), and tightened mobile `both`/`hand`/`one` spacing + phone `backPose` (`-44px`, `2deg`, media-query reactive) so zero controls/messages sit behind the fixed bottom bar at `390x844` (saved, not saved, undo) and saving a tick causes 0 px foot height jump across `390x844`, `375x667`, and `320x568`.
5. Aligned `.vc-all-btn` (`Show all` / `Show less`) flush left, added `e.detail > 1` guards on `Later`/`Neither`, and removed unused `.vc-sides` CSS.
6. Strengthened `ArrowDown`/`f` leak tests in `how-you-sound.spec.ts` and `how-you-sound-ways.spec.ts` (asserting 0 requests, unchanged card text, `laterCount === 0`, `For friends` unchanged, `scrollTop > 0`, and verified intentional failures when `[data-deck-scroll]` or card-focus scoping is broken).
