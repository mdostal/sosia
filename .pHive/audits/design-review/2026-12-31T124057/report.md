# Design review: career-marks, rendition v2, third pass

## Work Report: Design Review — 2026-12-31T124057

Target: design. Reviewed: `.pHive/design/career-marks/`, rendition v2 after the work on N1 to N11. Everybody in it is made up.

**This pass was one reviewer with three lenses** (accessibility, motion, design), the same one as in the second pass (`.pHive/audits/design-review/2026-12-31T123200/report.md`).

**Of N1 to N11, 10 are closed and 1 is not (N2). New: 1 blocking (the rest of N2), 1 significant, 4 cosmetic. Verdict: needs_revision.**

How it was tried: about 70 made-up pieces given to `explainWords` and `Bars`; seven extra skills put into `explain.html` at 1440 and 390; headless Chromium with a real mouse and keys, at windows from 320 x 256 to 1920 x 1080; text at 150 and 200 %. The drawing's own checks for behaviour, widths and README were run again: all good. The built pages contain the present source files. `brief.md` was being changed during this pass and was not judged.

## Findings

### N1 to N11

| Id | State | What was seen |
| --- | --- | --- |
| N1 | closed | "2012 to 2018, or still going", whatever `to` says, also with three ends and for a role or a project; "2 say it is still going". The bar and the phone's line are whole up to the first end, then dashed to today. No NaN |
| N2 | **not closed** | right for a use that is only held: no job, year, bar, line, outline or row, only the count. A use that is held and also has a dispute still gives everything away: P1 |
| N3 | closed | "Perhaps" for role, project, client, job, result, certificate and school, also without dates. A job says its own dispute first. The spoken name says dates twice: P4 |
| N4 | closed | what a source denies is "perhaps", "still in use" comes from the latest end, what the owner denied is only counted. The case with a dispute left on it: P2 |
| N5 | closed | 11 ways between bars, along a row and down, at 1100, 1280, 1440 and 1920: each time the right box, and a press opens the right page. 519 boxes in five windows: none on a bar or name of the same skill, on the job, or outside |
| N6 | closed | the title stands under the row of years at 320 x 256, at 320 with 200 % text, and with a very long page at 390, 1100 and 1440 |
| N7 | closed | title, Close, bar, skill, job row and project keep the focus at 1280 and 700 and back. Tab goes on from there. It can end up out of sight: P5 |
| N8 | closed | "At Larkspur Maps" |
| N9 | closed | "Earned Oct 2023 or Nov 2023"; bare years keep "some time in" |
| N10 | closed | at least 10 px between marks at 150 and 200 % |
| N11 | closed | both pills are named, with when each is used |

### Blocking

- **P1** [rest of N2] `source/marks.js` `stateOf()`: a dispute hides that a piece is held. With `state: "held"` and `differ` together, `stateOf` gives "disagree" or "conflict", so `shown()` lets the piece through. The box then says "Perhaps 2013 to 2014, perhaps at Secret Lantern Works", the skill has a row and a bar, and the heading counts it as waiting. `markFor` gives "Sources disagree" instead of "Held". The plan gives every line both a state and a conflict (D45), so the two will come together. Fix: in `stateOf`, let "held" win over `differ`, and add this piece to the checks. [severity: blocking] [domain: design, accessibility] [who: drawer]

### Significant

- **P2** `source/marks.js` `stateOf()`, `perhaps()`, `sides()`, `pressLine()`: the owner's answer loses to an old dispute. A use with `state: "youno"` and `differ` is still drawn, still says "Perhaps at Bramblewick Cycles" and still counts as waiting. With `state: "yes"` it still reads "Sources disagree". So the question would stay after the owner has answered it, unless each screen removes `differ` itself, and the README does not ask for that. Fix: let "yes" and "youno" win too, in the state and in the words. Or say in the README that an answered piece comes without `differ`, and throw an error otherwise. [severity: significant] [domain: design] [who: drawer]

### Cosmetic

- **P3** `source/bars.js` `covering()`: a job whose end is not on file is never found for a technology with the same years, because both spans have no length. A skill from Thistledown Tools gets no outline, no line, and nothing keeps the box off that job. This is older than the present changes. Fix: count two spans that begin at the same time as sharing years. [severity: cosmetic] [domain: design] [who: drawer]
- **P4** `source/marks.js` `explainWords()`, `has()`: for a disputed role or certificate whose dates stand on the chart, the spoken name says them twice: "Software developer, Sep 2012 to May 2014, perhaps Sep 2012 to May 2014, at Larkspur Maps". Fix: say "perhaps" once and leave the repeated dates out. [severity: cosmetic] [domain: accessibility] [who: drawer]
- **P5** `source/explain.html` `draw()`: after a new window width the focus is kept, but it can be far out of sight. From 1280 to 700 the open page's title was at 1507 px in a window of 900. Fix: after the redraw, scroll what has the focus into view if it was in view before. [severity: cosmetic] [domain: accessibility] [who: drawer]
- **P6** `source/bars.js` `heading()`, `group()`: when every use is held or denied, the heading stands over nothing, with an empty list named "What the bars mean". Fix: no empty list, and no group when there is neither a row nor a count. [severity: cosmetic] [domain: accessibility, design] [who: drawer]

## What held up

- The box under or over its row, instead of on the skill's other bar, is calm and easy to follow (seen in light).
- An end in dispute reads at once: whole, then dashed to today, on the chart and on the phone.
- The six new boxes in `marks.html` are right and legible at 1440 (seen in dark).
- Nothing the changes touched broke: timing, Escape, touch, years-from, wide spacing and forced colours pass as before.

## Recommended Changes

1. P1 and P2 together, in `stateOf()` and the words that read `differ`: held first, then the owner's yes or no, then the dispute.
2. Add three pieces to `shoot.mjs`: held, yes and "you said no", each with a dispute left on it.
3. P3 to P6 when convenient.

## Changes Made

## Remaining Issues

- Open: P1 to P6, and with P1 the earlier N2.
- A moment in a talk loses the focus when the window goes under 1100, because its button is not in the phone's list as it opens. That is not counted.
- Not tried by anybody yet: a real screen reader, a real phone, and whether people know what the half square means.

## Summary

The work on N1 to N11 is good, and ten of the eleven hold against pieces the drawer did not try. One gap is left where it matters most: a held piece that also has a dispute is shown with its job and years. The cause is the order in one function, and the same order lets an old dispute outlive the owner's answer. No new design is needed.

## Verdict

needs_revision
