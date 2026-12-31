# Design review: career-marks, rendition v2

## Work Report: Design Review — 2026-12-31T123200

Target: design. Reviewed: `.pHive/design/career-marks/` (`brief.md`), rendition v2, second pass. Everybody in it is made up.

**This pass was one reviewer with three lenses** (accessibility, motion, design), not three reviewers. The reviewer neither drew it nor took part in the first pass (`.pHive/audits/design-review/2026-12-31T120308/report.md`).

**Of the 28 earlier findings, 27 are closed and 1 is not (B3). New: 2 blocking, 4 significant, 5 cosmetic. Verdict: needs_revision.**

Both blocking findings are in the shared words and bars that briefs B to F take over. No made-up piece in the drawing reaches them, so the pictures look right and the drawing's own checks pass.

How it was tried: headless Chromium with a real mouse, keys and touch, at 320, 390, 1100, 1300, 1440 and 1920 wide; text at 200 %; wide text spacing; forced colours; the accessibility tree. `explainWords` and `Bars` were also called with pieces the drawing does not have. The drawing's own checks for behaviour, widths and README were run again: all good. The three pages contain the present source files.

## Findings

New ids begin with N. Files are under `.pHive/design/career-marks/`.

### The 28 of the first pass

| Id | State | What was seen |
| --- | --- | --- |
| B1 | closed | the mark stands before each bar, after each label, and as a pill on each line of the phone; none at a skill's name; the heading counts |
| B2 | closed | SQL and Map tile service have "?" on the chart |
| B3 | **not closed** | right for the two disputes that are drawn (a start year; yes or no about a technology). Not for an end, nor for other kinds: N1, N3 |
| B4 | closed | from Press tools straight down to Orderbase, and up again: the right box, and a press opens it. The way sideways is new: N5 |
| S1 | closed | the key is under the heading at 1440, 390 and 320, in plain words, with one "?" |
| S2 | closed | a skill's name has a box and a page |
| S3 | closed | "on Print queue at Corrigan & Vale Print"; the job is outlined while its row is closed |
| S4 | closed | ink outline, 1.5 px |
| S5 | closed | "Not yet" in soft words, then the pill |
| S6 | closed | `Bars` and `explainWords` are shared, and the README examples run. Gaps in the words: N1 to N4 |
| S7 | closed | the pressed bar moves less than 0.5 px at 1440 and at 390 |
| S8 | closed | the outline stays with the open page's job |
| S9 | closed | nine steps with Tab: each box is there at once, with no fade |
| S10 | closed | 2 px against 3 px |
| C1 | closed | 3 px ring on the title |
| C2 | closed | two presses of Escape on Perl leave the page of Orderbase open and the focus on Perl |
| C3 | closed | whole parts with commas, each said once |
| C4 | closed | all 30 buttons of the list name their open page |
| C5 | closed | the line passes behind the bars, with a small gap |
| C6 | closed | opacity is in `years-from` |
| C7 | closed | school and client are in `explain` |
| C8 | closed | "Press: what you said" |
| C9 | closed | "You talked about it, not tied to any work" |
| C10 | closed | "Since 2018, from your job at Bramblewick Cycles" |
| C11 | closed | "2 sources say you used it there" |
| C12 | closed | years first, then where |
| C13 | closed | Web accessibility is marked in both pages |
| C14 | closed | the marks are in `controls.marks`. One pill is missing: N11 |

### Blocking

- **N1** [rest of B3] `source/marks.js` `sides()`, `dates()`, `sureParts()`; `source/bars.js` `range()`: a dispute about whether something is still going breaks. With the values "2018-02" and "going" the second line reads "2012 to 2018 or goin", the third says "2 say “going”", and the bar gets `left:NaNpx` and no shape. If the piece itself has `to: "going"`, the line says "Since 2012, from your job at ..." and hides the other side; with `to: null` it says "end not on file" although two ends are on file. An old resume beside a newer profile gives just this dispute. Fix: let `differ` decide before `to`, give "going" its own words ("2012 to 2018, or still going"; "1 source says Feb 2018, 2 say it is still going"), let `range()` read it as now, and add the case to the boxes and checks. [severity: blocking] [domain: design] [who: drawer]
- **N2** `source/marks.js` `whenParts()` for a skill, and `source/bars.js` `layout()`: a held use gives away its job and years. A skill with one held use says "2012 to 2014 and 2016 to 2017, at Larkspur Maps and Secret Lantern Works", in the box, the button's name and the page; its bar is drawn over its years. The README forbids any name, date or word of a held piece, yet the same function counts "1 held", so it expects such uses. Fix: leave held uses out of years, jobs and bars inside the shared functions, and keep only the count. [severity: blocking] [domain: design, accessibility] [who: drawer]

### Significant

- **N3** [rest of B3] `source/marks.js` `whenParts()`, `sureParts()`: disputes about other kinds are half told. When sources say yes and no about a role, project or certificate, the second line still states it as fact ("Earned Nov 2023, from Red Lantern Training"). A disputed job never says so in its third line: it reads "You said yes to 1" above "Press: see what each one says". Brief F asks about exactly these. Fix: "Perhaps" before the second line for every kind, and the job's own dispute first in its third line. [severity: significant] [domain: design] [who: drawer]
- **N4** `source/marks.js` `spans()`, `whenParts()` for a skill: the sentence for a whole skill can be wrong. With three or more times, a use that a source denies counts as certain ("In 3 jobs, first in 2009"). The end is taken from the use that began last, so a skill still in use at another job reads "last in 2017". A use the owner said no to is still named as a place where it was used. Fix: leave out what the owner denied, say "perhaps" for disputed ones, and take the end from the latest end. [severity: significant] [domain: design] [who: drawer]
- **N5** `source/marks.js` `place()`, `source/explain.html` `avoid()`: the box covers the next bar of the same skill. At 1440, going from Orderbase's first bar straight to its second leads into the box, which stays; a press there opens nothing. The same for Perl's two bars and TypeScript's two, both ways for TypeScript. At 1100, 90 to 100 % of the other bar is covered; at 1920, 52 to 100 %. It is not blocking, because the way round the box, the keys and the skill's name all work. Fix: hand the skill's other bars to `avoid`, as is done for its name, so that the box goes under or over the row. [severity: significant] [domain: design] [who: drawer]
- **N6** `source/explain.html`, `.opened` and `scrollIntoView({ block: "nearest" })`: when the page is taller than the window, its title goes behind the fixed row of years, and that title has the focus. Seen at 320 x 256 (a 1280 window at 400 %), at 320 with 200 % text, and at 390 and 1440 once the page was made as long as brief E's will be. The first line and the focus ring are hidden (WCAG 2.4.11). Fix: `scroll-margin-top` on `.opened`, as high as the row of years. [severity: significant] [domain: accessibility] [who: drawer]

### Cosmetic

- **N7** `source/explain.html`, the `resize` listener: a new window width, which zooming also causes, redraws the page and drops the focus to the body. Fix: put the focus back on the same bar or title after the redraw. [severity: cosmetic] [domain: accessibility] [who: drawer]
- **N8** `source/marks.js` `whenParts()`, result: without a project it reads "From at Larkspur Maps". Fix: "At Larkspur Maps" when there is no project. [severity: cosmetic] [domain: design] [who: drawer]
- **N9** `source/marks.js` `whenParts()`, certificate: two disputed months read "Earned some time in Oct 2023 or Nov 2023". Fix: "some time in" only for a bare year. [severity: cosmetic] [domain: design] [who: drawer]
- **N10** `source/bars.js` `LANE`: a lane stays 28 px while a mark grows to 32 px at 200 % text, so the "?" of Perl's two bars and of SQL touch. Fix: a lane at least as high as the mark plus 4 px, from `rem`. [severity: cosmetic] [domain: accessibility, design] [who: drawer]
- **N11** `.pHive/brand/brand-system.yaml`, `controls.marks`: it gives "Which one?" for "sources disagree" and does not know the pill "Sources disagree" that brief and pages use. Fix: name both, with when each is used. [severity: cosmetic] [domain: design] [who: plan]

## The line under the box's name

The change by hand holds. No finding.

- **No dot begins a line** at 320 px, at 320 and 1440 with 200 % text, with wide spacing, or with forced colours, also with four parts in the line. Between two parts on one line the dot stands clear of both. With wide spacing it is tight but legible.
- Nothing is cut, and nothing scrolls sideways.
- **Accessibility tree:** heading "Orderbase", then the paragraph "2009 to 2012, from your time at Corrigan & Vale Print", then "2 sources say you used it there · taken in automatically · also came up in 13 talks · 1 held source, not shown". The order is right, nothing is said twice, and the shapes are silent. A dot that is hidden from the eye is still in the tree, so some readers may say it. No real screen reader was used.

## What held up

- Light and dark pictures at 1440 and 390: marks, key, boxes and page read the same in both.
- The two lines of years for SQL are clear, and pass behind bars and words.
- Timing, rest, grace, Escape, touch and less motion are as `motion.yaml` says.
- The brief names openly where it leaves the plan's parts 1.1 and 3. The plan's D22 and D26 support the "?" for one source.

## Recommended Changes

1. N1 and N3 together: every dispute, for every kind, with both sides.
2. N2 and N4 together: what a whole skill may say and draw.
3. N6, before brief E draws a long page.
4. N5, then N7 to N11.
5. Add these pieces to `BOXES` in `source/marks.html` and to `shoot.mjs`, so that they are seen: an end in dispute with "still going", a disputed role, certificate and job, a skill with a held, a denied and a disputed use.

## Changes Made

## Remaining Issues

- Open until fixed: N1 to N11, and with N1 and N3 the earlier B3.
- Finding for the brand file: N11.
- For an app story, from the first pass: the older `mo-pin` fault.
- Not tried by anybody yet: a real screen reader, a real phone, and whether people know what the half square means.

## Summary

Version 2 answers the first review well: 27 of 28 findings are closed, and what is drawn is calm, legible and true in light and dark. The hand-made change to the third line is sound. What is not ready is what the next drawings will take over: the shared words break on a dispute about "still going", and they name a held job. Both are small changes in `marks.js` and `bars.js` and need no new design.

## Verdict

needs_revision
