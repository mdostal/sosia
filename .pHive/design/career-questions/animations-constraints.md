# Animation constraints: job card and questions

Builds on [accessibility-constraints.md](accessibility-constraints.md) and `../career-page/animations-constraints.md`.

**Motion registry decision:** One new entry, `card-parts`, is added at the end of `.pHive/brand/motion.yaml` (with its `less_motion` form) for saving a card over 100 lines in sequential parts. All other movements reuse existing entries of `motion.yaml` without changing any existing entry or `motion.css`.

| Moment | Entry in `motion.yaml` | What is seen |
| --- | --- | --- |
| Owner presses Yes on a job card or picks a factual answer to a question | `waiting-yes` | Twin's half (`mo-meet`) joins owner's half (`mo-still`), 520 ms with 4 px settle once; then tick (`mo-tick`) draws 286 ms later |
| Card over 100 lines saving in parts (ends first) | `card-parts` (new) | Progress bar (`mo-progress`) steps only when a part commits; counts change at once; `waiting-yes` plays only when the final part finishes |
| I don't know, Later, Undo, half-done saved notice, line changed notice | `note-saved` | Words fade in place (`mo-appear`, 160 ms); no join, no tick, nothing slides |
| Not saved, or a part fails at 60 of 130 | `error` | Alert fades in (`mo-appear`, 160 ms) where the receipt stood; no shaking; any joining half is absent |
| Opening `"Something else"` input, unfolding a source, All 14 / All 11 / year groups | `row-open` | Only the newly revealed block fades in (`mo-appear`, 160 ms); button stays still |
| Opening a paper from a question or source | `source-open` | Paper panel enters 28 px from the right (`mo-source`, 420 ms), then exact words highlight (`mo-exact`, 180 ms later) |
| Next three cards/questions, following a name, Back | `page-change` | New cards/content fade in (`mo-appear`, 160 ms); page frame and menu stay |
| Pointing/focusing a line, number, or source | `claim-link` | Tint, 3 px bottom line, maroon edge (160 ms), identical to `career-page` |
| Pressing any button or checkbox | `controls` | Button presses to `0.97` (`mo-press`, 80 ms); checkbox toggles in 1 frame with no animation |

## Rules for job cards and questions
1. **Ticks never animate.** Checking or unchecking a line (and cascading project unticks) updates immediately in 1 frame. No `mo-tick` on individual checkboxes; counts on `"Yes to N lines"` update immediately without rolling numbers.
2. **Cards never collapse out of the list on Yes.** When the owner presses Yes, the card stays in place as a joined receipt with `Undo` and `"Undo is here until you leave this page"` until the page is left or `"Next three"` is pressed. Cards below move 0 px if height is preserved, or adjust once without sliding.
3. **Only factual acceptance uses `waiting-yes`.** Saying Yes on a card or choosing a factual side (`2018`, `Both, they were two jobs`, `Version 5`, etc.) joins the twin's half (`mo-meet` + `mo-tick`). `"I don't know"` and `"Later"` are NOT acceptance: they use `note-saved` (`mo-appear`, 160 ms) with NO twin half and NO tick.
4. **Undo is quiet (`note-saved`).** Restoring the card or question fades the restored body in 160 ms (`mo-appear`) and shows the polite undone note; no reverse-slide animation.
5. **Focus rings never fade.** `mo-appear` goes on text/body wrappers, never on a focused heading, button, or input.
6. **130-line card parts (`card-parts`):** The progress bar uses `--mo-done` (`clip-path: inset(0 calc(100% - var(--mo-done)) 0 0)`) transitioning over `var(--mo-quick)` linear ONLY when a batch completes. It never creeps or pulses between batches.
7. **Stopped at 60 of 130:** On failure at batch 2 (`60 of 130`), the bar freezes at `46%` (`60/130`), the alert fades in once (`error`, 160 ms), and `"Go on with the remaining 70"` appears without sliding.
8. **`"Something else"` inline form:** Opens directly below the answer buttons (`row-open`, 160 ms fade on inner fields, input focus ring at full opacity). Closing via Cancel or Escape is instant (no exit animation).
9. **Line changed (`"This line is new, look again"`):** Appears via `note-saved` (`mo-appear`, 160 ms) with a steady `edge` / `you_line` indicator — never blinks or pulses.
10. **Not saved (`error`):** Appears in place in 160 ms; ticks and inputs remain undisturbed. Pressing `Try again` shows `"Trying again"` only after `240ms` (`--mo-patience`), keeping button width constant.
11. **Timeline `?` to card:** Standard `page-change` (`160ms` fade). No scroll animation (`behavior: "instant"`).
12. **Input is never blocked by animation.** Clicking Undo, Next three, or Tab during a `520ms` `waiting-yes` settle works immediately.

## What MUST NOT move
13. Unselected question sides (never lift, glow, or tilt on hover).
14. Checkbox ticks and count numbers.
15. The navigation sidebar, phone bottom bar, page heading, and waiting badge.
16. The owner's half (`mo-still`) during `waiting-yes`.
17. Focus rings (instant on/off).
18. Disputed or `"Says no"` marks (never pulse or bounce for attention).
19. Cards when opened already in a static state (only live actions play `mo-meet` or `mo-appear`).

## Less motion (`prefers-reduced-motion: reduce` or `data-motion="reduce"`)
20. `waiting-yes`: joined receipt fades in already joined (`120ms`, `0px` travel, `0px` settle, tick whole).
21. `card-parts`: bar jumps immediately to each saved fraction (`0ms`/`120ms`), status fades `120ms`.
22. `row-open`, `note-saved`, `error`, `page-change`: fade `120ms`.
23. `source-open`: paper fades in place (`120ms`, `0px` slide) with exact words already marked.
24. `controls`: press scale is `1` (no shrink); hover border feedback stays.
25. The final visual state is identical under full motion and less motion.

## To test
26. Press Yes on a card: `mo-meet` plays once for the card, never per checkbox; focus lands on the receipt with opacity 1.
27. Press `"I don't know"` or `"Later"`: no `.mo-meet` or `.mo-tick` in the DOM.
28. Toggle checkboxes: 0 animations triggered, count updates synchronously.
29. Trigger 130-line save stopping at 60: progress sits at `60/130`, alert appears without `.mo-meet`, `"Go on with the remaining 70"` finishes and only then triggers `.mo-meet`.
30. Switch `reducedMotion: "reduce"`: `--mo-gap` is `0px`, `--mo-settle` is `0px`, `--mo-quick` is `120ms`, and every action reaches the identical end state.
31. Hover/focus across lines and sources on a card: `claim-link` behaves identically to `career-page`.
32. Open `"Something else"`, press Escape: closes instantly, focus returns to `"Something else"`.
33. Open a paper from inside a question: `mo-source` plays without shifting the question or card width.
34. Resize across `38rem` (`1440` <-> `390`): question sides reflow cleanly between 2 columns and 1 column with 0 replayed fades.
