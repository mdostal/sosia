# Design review: career-marks, rendition v2, closing look

## Work Report: Design Review — 2026-12-31T124417

Target: design. Reviewed: the changes to `.pHive/design/career-marks/` since commit bfbc553, made after the third pass (`.pHive/audits/design-review/2026-12-31T124057/report.md`). Everybody in it is made up.

**This pass was one reviewer with three lenses** (accessibility, motion, design), the same one as in the second and third pass.

**Of P1 to P6, 5 are closed. P5 is closed on wide windows and not under 1100 px. New: 1 cosmetic. Nothing blocking, nothing significant. Verdict: approved.**

How it was tried: own pieces given to `explainWords`, `markFor`, `yourYes` and `Bars`; four extra skills put into `explain.html`; headless Chromium at 320 to 1440 wide. The drawing's own checks for behaviour and README were run again: all good. No pictures were made and none were judged again, since the changes do not alter what is drawn in them. The built pages contain the present `marks.js` and `bars.js`.

## Findings

### P1 to P6

| Id | State | What was seen |
| --- | --- | --- |
| P1 | closed | a held piece says the same with and without a dispute, for 8 kinds and 5 sorts of dispute, on chart and page; no name, date or job comes through. In the page: no row, no bar, only "1 held". With this the earlier **N2 is closed** |
| P2 | closed | the same comparison for the owner's yes and no: 240 cases with the held ones, no difference. A whole skill, its bars, phone line and heading are the same too. The README says so, and how to ask again |
| P3 | closed | a technology with the same years as a job without an end gets the job's outline and its line |
| P4 | closed | "Software developer, Sep 2012 to May 2014, perhaps, at Larkspur Maps, sources disagree"; the same for a certificate and a school |
| P5 | **partly closed** | at 1280 and 1440 everything with the focus is in sight and clear. Under 1100 it goes behind the menu at the bottom: see below |
| P6 | closed | only held: heading and "1 held", no lists. Only denied: no group. No empty list in any case tried |

### Cosmetic

- **P5, what is left** `source/explain.html`, the `resize` listener and `.opened h3`: going from 1280 to 700 or 390, the title, Close, a skill, a bar's line and a certificate come to stand at the lower edge, behind the fixed menu. `scrollIntoView({ block: "nearest" })` does not know that menu, and only `.opened` has a margin for it. Zooming a wide window to 200 % does the same. The focus itself is right. Fix: under 1100 px, `scroll-margin-bottom: 74px` and the margin at the top for every button and title in the list, or `scroll-padding` on `html`. [severity: cosmetic] [domain: accessibility] [who: drawer]
- **Q1, new** `source/explain.html`, the `resize` listener: the page also scrolls when the owner had already scrolled away from what has the focus. With the focus on a role and the page scrolled to its end, a new width jumped back from 385 px to the top. Turning a phone after a press would do this. Fix: scroll only if it was in sight before the redraw. [severity: cosmetic] [domain: motion, accessibility] [who: drawer]

## What held up

- The title of a long page is still clear of the row of years at 320 x 256, at 320 with 200 % text, and at 390 and 1440 with a very long page.
- Without a focus, a new width moves nothing by itself.
- Mouse, keys, touch, Escape, years-from and the way between bars pass as before.

## Recommended Changes

1. P5's rest and Q1 in one small change, when `explain.html` is next open, or in the app story that builds this screen.

## Changes Made

## Remaining Issues

- P5's rest and Q1, both cosmetic.
- For briefs B and E: a use with an end, inside a job without one, still finds no job ("2013 to 2014" in a job from May 2012). Nothing false is shown; the outline is missing.
- For brief F: a yes settles the whole piece. If only the use is settled and a year is still open, the piece must not have the state "yes" yet, or the question is gone. And a year the owner chose must be written into the piece: with the dates only in the old dispute it reads "Years not on file".
- Not tried by anybody yet: a real screen reader, a real phone, and whether people know what the half square means.

## Summary

The order is now right: held first, then the owner's own answer, then what the sources dispute. It holds in words, marks, bars, lists and counts. What is left is where the page comes to stand after a new window width, which hurts no fact and no main action. Briefs B to F can take the pieces over.

## Verdict

approved
