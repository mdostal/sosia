# Constraints: job card and questions

Two notes bind this drawing. Both are to be read in full:

- [accessibility-constraints.md](accessibility-constraints.md): structure, job card ticks, the block `"Which one is right?"` in three places, all six questions, states, 130-line saving in parts, timeline `?` to card, sizes, contrast, forced colours (points 1 to 52).
- [animations-constraints.md](animations-constraints.md): which entry of `motion.yaml` each movement uses, including the new `card-parts`, what never moves, and less motion (points 1 to 34).

The notes of [career-marks](../career-marks/constraints.md), [career-years](../career-years/constraints.md), and [career-page](../career-page/constraints.md) stay in force.

**Decided where they leave a choice**

| Matter | What holds |
| --- | --- |
| Undisputed lines on a card | Every undisputed line starts ticked, including one with a single source (D64). A single-source line says `"one source so far"` in soft words beside the claim |
| Disputed lines on a card | Never have a tick. The block `"Which one is right?"` (or `"Did you use it there?"` / `"Are these the same?"` / `"Which stay?"`) stands directly in place of the tick, inside the card |
| Two sides of a question | Side by side from `38rem` of the block's own width (`1440` desktop), stacked below `38rem` (`390` phone and Home's `380px` right column). Neither side is preselected |
| Source count on a side | Stated plainly (`"1 source says so"`, `"2 sources say so"`), never bolded as a winner or pre-chosen |
| Answer buttons | Every question offers its side choices (plain buttons — never mustard beforehand so neither side looks pre-picked), `"Something else"` where a custom value makes sense (a year is enough), `"Both, they were two jobs"` for one-or-two-jobs questions, `"I don't know"`, and `"Later"` |
| `"Developer"` and `"Senior software developer"` (D84) | One ticked line (`Senior software developer`), NOT a question; both wordings are shown under its sources (`Also written as: Developer`) |
| One job or two (D84) | Asked for `"Software engineer"` and `"Mechanical engineer"`, `"Team lead"` and `"Team assistant"`, `"Junior developer"` and `"Senior developer"` for the same years |
| Unticking a project | Takes along what stands under it (`"Left out, with what stands under it."`) and updates client lines to name only remaining projects; ticking a line under it brings only the project back |
| Unticked lines on Yes | Unticked lines are NOT refused (`no`): they stay waiting without a no, and the receipt names how many still wait |
| Receipt after Yes or answer | Shows the twin's joined half (`waiting-yes`), what was saved, `Undo`, and the sentence `"Undo is here until you leave this page"` |
| Max cards / questions at once | At most three cards in Waiting (and at most three questions on Home), followed by `"That is enough for now"` and `"Next three"` |
| Nothing asks | `"Nothing asks for you. 180 lines have one source so far"`, where `"180 lines have one source so far"` is a plain link (no badge, no task cue) |
| Card over 100 lines (D78) | Saved in parts, ends first (employers/roles/projects before ties). Stopped at 60 of 130: shows `"60 of 130 lines are saved. 70 are not saved yet."` and `"Go on with the remaining 70"` |
| `?` on timeline -> card | `?` bar or its panel links to `#/waiting?card=s41`; target card stands first with focus. If answered meanwhile, a polite notice says so and shows the remaining cards |
| Movement | One new entry added at the end of `motion.yaml`: `card-parts`, with its `less_motion` form. Existing entries are unchanged |
