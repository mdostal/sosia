# Constraints — Career automatic acceptance (Brief D)

*Topic:* `career-automatic` (`rt-34-brief-d-automatic`, feeding `rt-28a`, `rt-28b`, and `rt-67`).

## Surfaces & navigation
- Live in **three places only**:
  1. Settings → `Your records` → `#automatic` (`settings.html`).
  2. Waiting → second tab in `"For you | Taken in automatically"` (`waiting.html`).
  3. Home → one first-time notice (`home.html`).
- Never add a new top-level navigation item.
- `Taken in automatically` tab MUST NOT carry a count badge and MUST NOT read as a to-do list.
- `For you` tab keeps its existing yellow count badge and `Cards | Rows` toggle unchanged.

## Language & naming
- Always say **"pass"** / **"passes"** everywhere in UI copy, labels, headings, and documentation (never substitute any synonym for pass).
- Use plain owner words throughout; never expose internal schema terms, confidence scores, or thresholds.
- Never call an automatically taken line *"confirmed"*, *"verified"*, or *"yes"*.
- Closed job summary format: `"<Name>, <N> lines, at least 2 sources each"` (visual sub-line `<N> lines · at least 2 sources each`).
- Empty state exact wording: `"Nothing taken in yet. It starts after your papers are read."`
- Switch off explanation exact wording: `"Off stops new ones. What was taken in stays; undo it in the list."`
- Home first-time notice exact wording: `"214 lines were taken in automatically, because your sources agree. None of it counts as your yes."` with actions `Look`, `Undo all`, `Turn off`, and `Close`.
- Lines that later lose a source state `"rests on one source now"` in plain words; do not invent a new mark.

## Visual tokens & marks
- Every colour, spacing, radius, and type size MUST come from `web/src/tokens.css` (zero invented hex values or extra tokens).
- Automatically taken lines wear the half-square mark of Brief A (`Marks.mark("auto")`, using `--twin-text` and `--twin-field`). Never wear a tick or mustard.
- Keep `Undo` as a plain button (`.btn`), never filled with mustard or green.
- Use `--twin-text` (never `--twin`) for graphical fills and borders on `--lift` (`auto-bar-fill`, active switch track/thumb) so dark-mode contrast stays `>= 3:1` (measured `9.11:1`).

## Layout & responsive breakpoints
- At `>= 1100 px` (`1440 px` target): passes and jobs on the left (`360 px`), picked job's lines on the right (`minmax(0, 1fr)`), sticky detail panel.
- At `<= 1099 px` (`390 px` / `320 px` targets): single column; opening a job expands its lines inline underneath the job row; `Undo` and `Take it in again` sit underneath their line at `>= 44 px` height.
- Whenever a flex container switches to `flex-direction: column` at `<= 760 px`, reset child `flex-basis` (`flex: 0 0 auto; width: 100%`) so no blank vertical gaps occur.
- Under 10 lines (`few` state): open jobs by default so lines are immediately visible.
- Over 5 passes (`many` state): show the 5 most recent passes and put older ones behind `"Earlier passes"`.

## Behaviour & safety
- On by default at **Careful**. Switching to **Wide** shows how many more lines it would take (`+47`) and asks before running a pass (`"Nothing has been taken in at wide yet"`).
- `Undo` is undoable (`Take it in again`). `Take it in again` re-checks each line and lists anything left out with its reason (`forgotten`, `refused`, `one source`, or unnamed `held`).
- Lines confirmed or edited by the owner since the pass stay untouched on pass/all undo, and the receipt reports how many stayed and why.
- Long undo runs in steps of 50 with `Stop`; stopping half way leaves completed steps undone and the rest untouched, offering `Go on` and `Take the <N> in again`.
- Failed undo or failed settings save shows an inline `role="alert"` at the control (`"Nothing was changed"`) with `Try again`.
- Held papers never leak item names in examples, undone rows (`"A line from a held source"`), or left-out receipts (`"Held"`).
- Copy of GigRadar (`state=copy`): state once in the top banner why nothing can be changed with a `"Make it my own"` link (`href="#/own"`), hide all write controls, and never repeat the copy notice inside rows, cards, or subsections.
