# Design review: career-marks, rendition v1

## Work Report: Design Review — 2026-12-31T120308

Target: design. Reviewed: `.pHive/design/career-marks/` (`brief.md`), rendition v1. Everybody in it is made up.

| Step | Who | Ran | Came back with |
| --- | --- | --- | --- |
| 1 | accessibility-specialist | yes | needs_revision: 3 significant, 8 cosmetic (S1 to S3, C1 to C8) |
| 2 | animations-specialist | yes | needs_revision: 4 significant, 2 cosmetic (M1 to M6) |
| 3 | ui-designer, critique | yes | 9 significant, 7 cosmetic (D1 to D16) |
| 4 | ui-designer, synthesis | yes | this report |

Step 2 ran without step 1's text, because the scratch file was missing. The overlap between the two was removed here.

**4 blocking, 10 significant, 14 cosmetic. Verdict: needs_revision.** One older fault outside this drawing is listed apart and not counted.

No step called anything blocking. The synthesis raised four findings, because each makes the drawing say something surer than what is on file, or stops the main action.

## Findings

Ids in brackets are from steps 1 to 3. Files are under `.pHive/design/career-marks/`. "Who" is the drawer, an app story, or the plan.

### Blocking

- **B1** [S2, S3] `source/explain.html` `know()` and `small()`: the taken-in mark is on the wrong thing. Taken-in roles, projects and certificates show nothing on the chart or phone, so they read as the owner's yes, while a screen reader hears "taken in". A technology row puts the half square before the name even when one of its uses has the owner's yes or waits. Fix: mark the use, not the row or the name. For a technology, the half square alone directly before its bar, where "?" stands (about 20 px; if the bar before ends closer, a second lane). For a role, project or certificate, after its label, where "? Not yet" stands. On the phone, the pill after the words of each work line. The row heading gets counts. [severity: blocking] [domain: accessibility, design] [who: drawer]
- **B2** [D5] the chart, "One source so far": it has no mark, so it looks like the owner's yes. Plan D26 says it is drawn with "?". Fix: draw it with "?". [severity: blocking] [domain: design] [who: drawer]
- **B3** [D4] the box and page of a disputed piece: the second line states one side as fact, and "Which one?" does not fit a yes-or-no dispute. Fix: give both sides in the second line ("2010 or 2011 to Jul 2012 ..."), word a yes-or-no dispute as "Sources disagree: 2 say you used it there, 1 says no", and end with "Press: see what each one says". [severity: blocking] [domain: design] [who: drawer]
- **B4** [D1, C3] `source/marks.js` `place()`: the box blocks the way to the next skill. It opens over the next four rows, so moving down keeps the old box and a press there opens nothing. It can also cover the job it has just outlined. Fix: for thin bars, place it right of the bar, then left, else below starting 16 px right of the pointer, and never over the outlined job. [severity: blocking] [domain: design] [who: drawer]

### Significant

- **S1** [S1, D7, C6] the key, and the list under 1100: the key is out of sight and speaks in riddles ("Your half is still open"), shows two "?" discs with two meanings, and on the phone the half square stands alone before anything explains it. Fix: put the key under the "What you worked with" heading at every width, in plain words, with one "?" entry. [severity: significant] [domain: accessibility, design] [who: drawer]
- **S2** [D2] `source/explain.html` `know()`: pointing at a skill's name does nothing, although the test is to point at a skill and know. Fix: give the name a box for the whole skill (jobs, spans, counts by state, "Press: where you used it"). [severity: significant] [domain: design] [who: drawer]
- **S3** [D3] `whenLine()`: a project's years do not say which job, and nothing is outlined when the job's row is closed. Fix: name both ("on Print queue at Corrigan & Vale Print") and outline the job's bar. [severity: significant] [domain: design] [who: drawer]
- **S4** [D6] marks alone: the lone "?" is fainter than the half square, so what is waiting looks less important than what was taken in. Fix: give its disc the pill's 1.5 px ink outline. [severity: significant] [domain: design] [who: drawer]
- **S5** [D8] Record: the mustard "Not yet" pill beside "Taken in" makes finished lines look like tasks. Fix: plain soft words "Not yet", then the "Taken in" pill. [severity: significant] [domain: design] [who: drawer]
- **S6** [D9] the pieces for the next drawings: the bar and the line of years live only in `explain.html`, there are no words for a job, a result, a whole skill or counts, and the conflict sentence is passed in ready made. Fix: move them into the shared files and let `explainWords` write every sentence. [severity: significant] [domain: design] [who: drawer]
- **S7** [M3] `source/explain.html` click handler: the pressed bar jumps when another page was open above it (158 px at 1440, 224 px at 390), though `source-open` says the pressed row stays. Fix: scroll by the difference. [severity: significant] [domain: motion] [who: drawer]
- **S8** [M2] `source/marks.js` `light()` and `pointerover`, `explain.html` `drawYears`: with a page open, pointing at another bar moves the job outline away while the line still hangs from the first job. Fix: while a page is open, its job keeps the outline. [severity: significant] [domain: motion] [who: drawer]
- **S9** [M1] `source/marks.js` `focusout` and `focusin`: by keyboard, each step from bar to bar fades the box in again, because `focusout` hides it first. `explain` in `motion.yaml` says a replacing box is there at once. Fix: do not hide on `focusout` when the focus is going to another bar. [severity: significant] [domain: motion] [who: drawer]
- **S10** [C2] `source/marks.css:34`: the outline of the job looks the same as the focus ring, two ink rectangles of 3 px. Step 1 had this as cosmetic; step 3 raised it, and that is kept. Fix: make the job's outline 2 px. [severity: significant] [domain: accessibility, design] [who: drawer]

### Cosmetic

- **C1** [C1] `source/marks.css:31`, `.ex-head` heading: `outline: none` leaves no visible focus after a press. Fix: show the focus ring on it. [severity: cosmetic] [domain: accessibility] [who: drawer]
- **C2** [C4] `source/explain.html:150`: a second Escape closes the page and pulls the focus back even when it had moved to another bar. Fix: close on Escape only while the focus is in the page or on the bar that opened it. [severity: cosmetic] [domain: accessibility] [who: drawer]
- **C3** [C5] `source/marks.js` `added()`: names read badly ("Workshop manager end not on file, May 2012, at ..."). Fix: build the name from whole parts with commas, saying each fact once. [severity: cosmetic] [domain: accessibility] [who: drawer]
- **C4** [C7] the phone list: the buttons have no `aria-controls`. Fix: point each at the page it opens. [severity: cosmetic] [domain: accessibility] [who: app story]
- **C5** [C8] the years-from line runs through the Press tools bar on its way to Orderbase. Fix: draw the line behind the bars it crosses. [severity: cosmetic] [domain: design] [who: drawer]
- **C6** [M5] years-from with less motion: opacity is missing from its properties. Fix: add it. [severity: cosmetic] [domain: motion] [who: drawer]
- **C7** [M6] the `explain` entry in `motion.yaml`: its triggers leave out school and client. Fix: add both. [severity: cosmetic] [domain: motion] [who: drawer]
- **C8** [D10] a skill that rests on the owner's own word: the last line is wrong for it. Fix: "Press: what you said". [severity: cosmetic] [domain: design] [who: drawer]
- **C9** [D11] a talk moment tied to no work: the words do not say so. Fix: "You talked about it, not tied to any work". [severity: cosmetic] [domain: design] [who: drawer]
- **C10** [D12] a skill from the current job: its years do not read as still going. Fix: "Since 2018, from your job at ...". [severity: cosmetic] [domain: design] [who: drawer]
- **C11** [D13] technologies: the count of sources does not say what they agree on. Fix: "2 sources say you used it there". [severity: cosmetic] [domain: design] [who: drawer]
- **C12** [D14] school and gaps: the words come in an odd order. Fix: use the same order as the other pieces, years first, then where. [severity: cosmetic] [domain: design] [who: drawer]
- **C13** [D15] Web accessibility is marked in one page and not the other. Fix: mark it the same in both (follows B1). [severity: cosmetic] [domain: design] [who: drawer]
- **C14** [D16] `.pHive/brand/brand-system.yaml`, `controls.marks`: the new marks are missing. Fix: add them. [severity: cosmetic] [domain: design] [who: plan]

### Outside this drawing

- **mo-pin** [M4] `.pHive/brand/motion.css`: `.mo-pin` has no end for its `clip-path`, so the line of `timeline-pick` does not draw. This is an older fault; the line in this drawing brings its own end value. Fix: `clip-path: inset(0)`. [who: app story]

## Where the critics differed

| Question | Chosen | Not chosen |
| --- | --- | --- |
| Where the half square stands (B1) | on each use (step 3) | step 1's fallback, on the row only when every use is automatic. It would hide which use was taken in. Step 3 mocked 34 rows both ways and the marks on bars read better |
| The two outlines (S10) | significant (step 3) | cosmetic (step 1) |
| The box over the job (B4) | folded into step 3's placing fault, which mostly solves it | a separate cosmetic finding (step 1) |

This also answers the brief's open point 2: the half square should not speak for the whole row.

## What held up

- Contrast was recomputed and holds in light and dark.
- Reflow, 200 %, targets, the order of Escape, tab order and forced colours passed.
- Timing passed: the 120 ms rest, the swap and grace, 160 and 420 ms, the reduced 120 ms and the full overrides, interruption, no layout change and no replay.
- Step 3 found 8 of 18 boxes right as they stand; 10 need other words.
- A fresh reader of the bare marks at 16 px (light in colour, dark in grey) told all four shapes apart and matched the repeats. They were not sure which half is filled or what the half square means, and guessed something like "partly done". The key and the words must carry the meaning (S1).

## Recommended Changes

1. Make certainty true on every bar and line: B1, B2, C13.
2. State both sides of a dispute: B3.
3. Move the box out of the way: B4.
4. Put a plain key where it is seen, and finish the words: S1, S2, S3, C8 to C12.
5. Settle the marks and outlines: S4, S5, S10.
6. Fix the movement: S7, S8, S9, C6, C7.
7. Share the pieces before the next drawings take them: S6.
8. Redraw the pictures and run the checks again.

## Changes Made

## Remaining Issues

- Findings for an app story: C4 and the older `mo-pin` fault.
- Finding for the plan or brand file: C14.
- To check after the redraw: whether the second lane in B1 keeps the chart calm, and whether a person, not only a model, knows what the half square means once the key is in view.
- Still open in the brief: where "What you worked with" stands (brief B decides).

## Summary

The set of marks is sound: the four shapes can be told apart at 16 px, contrast holds in light and dark, and the timing is as written. It is not ready to build because it can say more than is known: taken-in pieces and single-source pieces look like the owner's yes, and a disputed piece states one side as fact. The box also gets in the way of the next skill. All of this can be fixed within the present design.

## Verdict

needs_revision
