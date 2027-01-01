# Career — taken in automatically (Brief D)

*Linked story:* `rt-34-brief-d-automatic` (feeds `rt-28a` log and undo, `rt-28b` settings switch, passes, and first-time Home notice, and `rt-67` undo that holds).
*Rendition:* `v2` (selected in `selected.txt`).
*Drawings (open from disk in any browser):* [waiting.html](waiting.html), [settings.html](settings.html), [home.html](home.html).

## What this brief covers

When two or more of the owner's sources agree on a line and none disagrees, Sosia can take that line in automatically without asking. Nothing taken in automatically counts as the owner's own yes, nothing here wears a tick or mustard, and every action in the log is reversible.

This brief lives in **three places** — no new top-level navigation item:

1. **Settings → Your records → `#automatic`** ([settings.html](settings.html)) — on by default at **Careful**; can be turned off (`"Off stops new ones. What was taken in stays; undo it in the list."`). Shows **Careful** and **Wide**, each with one plain sentence, the number of lines it would take now (`214` vs `261`, `+47 more lines than careful`), and three real non-held examples from the owner's papers. Picking **Wide** previews the extra 47 lines and asks before running a pass (`"Nothing has been taken in at wide yet"`).
2. **Waiting → two tabs: `For you | Taken in automatically`** ([waiting.html](waiting.html)) — `For you` keeps its yellow count badge and its `Cards | Rows` toggle untouched. `Taken in automatically` has **no badge** and asks for nothing: a quiet record by **pass** and **job** (never the word *"pass"* swapped out; always *"pass"* / *"passes"*). At `1440 px` passes and jobs sit on the left and the picked job's lines sit on the right; at `390 px` one column puts `Undo` straight underneath its line at `>= 44 px`. Closed jobs read `"<Name>, <N> lines, at least 2 sources each"`.
3. **Home → first-time notice** ([home.html](home.html)) — shown once after the first automatic pass: `"214 lines were taken in automatically, because your sources agree. None of it counts as your yes."` with `Look · Undo all · Turn off` and `Close`. Once dismissed or answered, the notice disappears and the right column resumes its normal layout.

## Key rules shown in the drawings

- **Half-square mark of Brief A (`--twin-text` / `--twin-field`):** Every automatically taken line wears `Marks.mark("auto")` (half-filled square + `Taken in`, with visually hidden `" automatically"`). Never called confirmed or yes, never has a tick, never mustard.
- **No movement on automatic acceptance:** Taking a line in automatically produces zero motion. `waiting-yes` (`.mo-meet` / `.mo-tick`) is reserved exclusively for the owner's own yes and never appears in Brief D.
- **Undo is itself undoable (`Take it in again`):**
  - Undoing a line strikes through its title and dates, keeps the line in place as `"Undone."`, and moves focus to `Take it in again`.
  - Undoing a line whose paper is now held hides the item name (`"A line from a held source"`).
  - `Take it in again` re-checks every line before restoring it and lists what was left out with its plain reason (`forgotten`, `refused`, `one source`, or unnamed with reason `held`).
  - Lines confirmed or edited by the owner since the pass stay untouched (`"206 lines undone. 8 lines stayed because you confirmed them since."`).
  - Long undo (1,000 lines in steps of 50) uses the new `auto-undo-steps` motion entry; if stopped at 400 it reports `"400 lines are undone. The other 600 are as before. Nothing was left half undone."` with `Go on` and `Take the 400 in again`.
  - Failed undo displays an inline alert at the line (`"Nothing was changed. The line is as before."`) with `Try again`.
  - Lines that lost a source later say `"rests on one source now"` in words — no new mark is invented.
  - `Undo all` asks once inline with the exact count (`214`).
- **Copy of GigRadar (`state=copy`):** States once in the top banner why nothing can be changed with a `"Make it my own"` link (`href="#/own"`), hides all write controls (`Undo`, `Undo all`, switch, level radio buttons, Home notice actions), and never repeats the copy notice inside rows, cards, or subsections.

## States drawn and captured

Every state below is captured at `1440 px` and `390 px` in both light and dark themes (`v2-<state>-<width>-<theme>.png`), plus `320 px`, `1100 px`, `200%` text, and `forced-colors` pictures.

| State | File & query | What it proves |
| --- | --- | --- |
| `log-full` | `waiting.html?state=full` | 214 lines across 3 passes; two-column at 1440, one column at 390; unfolded inline sources + `Open the paper`; no badge on tab |
| `log-few` | `waiting.html?state=few` | Fewer than 10 lines (7 lines in 1 pass, 2 jobs) — jobs open by default |
| `log-many` | `waiting.html?state=many` | 5 recent passes visible with `Earlier passes (2 more)` button |
| `log-none` | `waiting.html?state=none` | Exact empty copy: `"Nothing taken in yet. It starts after your papers are read."` |
| `log-off` | `waiting.html?state=off` | Switch off banner with date (`Off since 3 January 2027`), `Turn on`, and `Settings` link |
| `log-undone` | `waiting.html?state=undone` | Struck-through undone line + `Take it in again`, plus unnamed held-paper undone line |
| `log-again-left-out` | `waiting.html?state=again-left-out` | `Take it in again` receipt naming left-out lines (`forgotten`, `refused`, `one source`) and unnamed `held` |
| `log-kept-yes` | `waiting.html?state=kept-yes` | Pass/all undo receipt keeping 8 lines confirmed by owner since |
| `log-undo-running` | `waiting.html?state=undo-running` | 1,000-line undo in steps of 50 (`400 of 1,000`), `auto-undo-steps` bar, `Stop` |
| `log-undo-stopped` | `waiting.html?state=undo-stopped` | Undo stopped half way at 400: 400 undone, 600 as before, `Go on` + `Take the 400 in again` |
| `log-undo-failed` | `waiting.html?state=undo-failed` | Inline failure alert at the line: `"Nothing was changed."` + `Try again` |
| `log-one-source` | `waiting.html?state=one-source` | Lines that now rest on one source show `"rests on one source now"` in words |
| `log-undo-all-ask` | `waiting.html?state=undo-all-ask` | Inline confirmation asking once with the exact count (`214`) |
| `log-copy` | `waiting.html?state=copy` | Read-only copy of GigRadar: one top banner with `Make it my own`, zero write controls |
| `log-for-you` | `waiting.html?state=for-you` | `For you` tab intact with yellow count badge and `Cards \| Rows` toggle |
| `settings-careful` | `settings.html?state=careful` | `#automatic` on by default at `Careful`, 3 examples per level, `214` vs `261` (`+47`) |
| `settings-wide` | `settings.html?state=wide` | `Wide` previewing `+47` more lines with `Previewing` pill while `Careful` stays `In use` |
| `settings-off` | `settings.html?state=off` | Switch off since `3 January 2027`, off note once, link to `Taken in automatically` |
| `settings-failed` | `settings.html?state=failed` | Inline save error (`"Nothing was changed"`) with `Try again` |
| `settings-copy` | `settings.html?state=copy` | Read-only copy banner with `Make it my own`, zero toggle/write controls |
| `home-notice` | `home.html?state=notice` | First-time notice with exact copy and `Look · Undo all · Turn off` + `Close` |
| `home-undo-ask` | `home.html?state=undo-ask` | Inline `Undo all 214 lines?` confirmation inside the Home notice |
| `home-undo-done` | `home.html?state=undo-done` | Receipt inside the Home notice reporting `206` undone and `8` kept |
| `home-turned-off` | `home.html?state=turned-off` | Confirmation inside the Home notice after `Turn off` |
| `home-answered` | `home.html?state=answered` | Home after notice is closed/answered — notice gone, right column shifts up |
| `home-copy` | `home.html?state=copy` | Copy-of-GigRadar Home — one top banner with `Make it my own`, no notice |

## Measured contrast (`source/measure.mjs`)

Every colour comes from `web/src/tokens.css`. All 33 pairs pass WCAG 2.2 AA in both light and dark themes.

| Pair | Light | Dark | Needed |
| --- | --- | --- | --- |
| Active tab text | 16.54 | 13.38 | 4.5 |
| Inactive tab text | 6.62 | 8.58 | 4.5 |
| For you count badge | 9.44 | 9.00 | 4.5 |
| Taken in pill text | 6.94 | 8.10 | 4.5 |
| Taken in half-square outline | 6.94 | 8.10 | 3 |
| Line claim title | 16.54 | 13.38 | 4.5 |
| Line dates & metadata | 7.26 | 7.56 | 4.5 |
| Source opener link | 7.93 | 7.51 | 4.5 |
| Unfolded source quote | 15.08 | 15.19 | 4.5 |
| Highlighted exact words | 12.57 | 11.96 | 4.5 |
| Open the paper link | 7.23 | 8.52 | 4.5 |
| Rests on one source now text | 7.26 | 7.56 | 4.5 |
| Plain Undo button text | 16.54 | 13.38 | 4.5 |
| Plain Undo button outline | 4.33 | 4.51 | 3 |
| Undone struck-through title | 7.26 | 7.56 | 4.5 |
| Held undone line note | 7.26 | 7.56 | 4.5 |
| Left-out reason pill | 15.08 | 15.19 | 4.5 |
| Left-out reason outline | 4.33 | 4.51 | 3 |
| Kept confirmed label | 7.18 | 9.19 | 4.5 |
| Stopped undo title | 6.11 | 7.86 | 4.5 |
| Undo progress bar fill | 8.89 | 9.11 | 3 |
| Undo failed alert title | 6.11 | 7.86 | 4.5 |
| Undo failed alert border | 7.52 | 8.55 | 3 |
| Switch button on text | 6.94 | 8.10 | 4.5 |
| Switch thumb on track | 8.89 | 9.11 | 3 |
| Switch button off text | 16.54 | 13.38 | 4.5 |
| Level card outline | 4.33 | 4.51 | 3 |
| Level number text | 8.89 | 9.11 | 4.5 |
| Wide more-lines pill | 6.94 | 8.10 | 4.5 |
| Wide apply twin button | 8.46 | 6.06 | 4.5 |
| Home notice action link | 8.89 | 9.11 | 4.5 |
| Home notice Turn off link | 16.54 | 13.38 | 4.5 |
| Home notice Close button | 16.54 | 13.38 | 4.5 |

## Builder notes (`rt-28a` and `rt-28b`)

- **Dark-mode twin token:** Use `--twin-text` (not `--twin`) for the progress bar fill (`.auto-bar-fill`) and active switch thumb/border on `--lift`, because `--twin` on `--lift` is only `2.47:1` in dark mode while `--twin-text` reaches `8.89:1` light and `9.11:1` dark.
- **Mobile flex reset:** Whenever a flex row switches to `flex-direction: column` at `<= 760 px` (`.auto-line-row`, `.auto-top`, `.auto-list li`, `.fy-rows li`, `.sw-row`), reset the child `flex-basis` to `flex: 0 0 auto; width: 100%` so flex basis is never interpreted as vertical height.
- **Held papers:** Never render the title or employer of a held line in the undone list or in the `Take it in again` left-out receipt; use `"A line from a held source"` / `"Held"`.
- **Pagination:** Read lines inside large jobs in pages of 50; show the recent 5 passes first and put older passes behind `"Earlier passes"`.
- **What did not run:** Frame0 was not installed in this environment, so visual verification used Playwright Chromium renders (`shoot.mjs`, `245 good, 0 bad`) and direct image inspection across desktop and mobile in both themes.
