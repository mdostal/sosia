# Design review: career-years, rendition v2, second pass

Target: design. Reviewed: `.pHive/design/career-years/` (`brief.md`, `today.html`, `drawn.html`, the pictures) and the three career-years lines in `.pHive/brand/motion.yaml`. First pass: `.pHive/audits/design-review/2026-12-31T132509/report.md`. Everybody in the drawing is made up.

**Who did it:** one reviewer, alone, with three lenses one after another: accessibility-specialist, animations-specialist, ui-designer (critique, then synthesis). It is not three separate opinions. The reviewer did not draw the design.

**How:** the pages were tried in headless Chromium with the reviewer's own scripts, not with the drawing's checks. Pictures of the states were looked at in light or dark at 1440 and 390, some as smaller sheets side by side. Also tried: 320, 700, 800, 900, 1000, 1100, 1200 and 1280 px, text at 200 %, forced colours in both directions, full and less motion.

**Result:** of 43 old findings, 38 are closed, 4 are partly closed and 1 is open as announced (C7). There are 13 new findings: 0 blocking, 4 significant, 9 cosmetic. **Verdict: approved**, with the four significant ones to be settled before rt-50 builds those parts.

## The old findings

| Id | State | What was seen |
| --- | --- | --- |
| B1 | closed | SQL and TypeScript have a second line; the key and the spoken name say "you said yes". The brief's rule is wider than the drawing, see N10 |
| B2 | **partly closed** | Closed on the chart, in Months and in the table. The list of years still names Workshop manager under every year to 2026, see N1 |
| B3 | closed | Error, loading and empty: no column, and the caption says why |
| B4 | closed | 390: a dialog, the rest is inert, Escape gives all back. Wider: the panel goes when the focus lands under it. New faults around it: N2, N3 |
| S1 | closed | The list in Months shows 17 technologies of 2016 and the same closing sentence as the chart |
| S2 | closed | Sorted by first year, then name; the brief says there is no limit in one year |
| S3 | closed | No empty rows; "None of these came up in 2016 on file." |
| S4 | closed | New heading, "Also drawn above", the count, clients named, the departure listed. Limits: N6, N8 |
| S5 | closed | Ends not on file stand at the job, at the use and in the caption; (b) names the 12 |
| S6 | closed | "Of 34: 9 wait for your yes, 23 taken in automatically, 2 with your yes. 2 more are held, not shown." |
| S7 | closed | Two sources, then Show all 4; focus goes to the third |
| S8 | **partly closed** | One button for each source, with its name. The sentence at the end still says "paper" for a recording or a repository, see N9 |
| S9 | closed | Link to Undo in the list of what was taken in |
| S10 | closed | Each line opens its use; the way back leads to that line; Escape leads to the name |
| S11 | closed | A piece from each of the four trays opens in the panel; Escape goes back to Open |
| S12 | closed | (b) and copy: no word that something waits, and the panel says why |
| S13 | closed | The field moved 0 px at 320, 390 and 1440, while typing and on Escape |
| S14 | closed | Message and status do not play again; "Trying again" comes after the wait; "2016: 17 of 34 technologies" |
| S15 | closed | 22 new rows and 33 new pieces fade |
| S16 | closed | The ring is whole at once on All 34, Show all 43 and Show all 4 |
| S17 | closed | Jobs and group fade together on Months, Later, Years and Chart; buttons moved 0 px |
| S18 | closed | Words and shapes of the SVG are readable in both directions; the dashed part has system colours. A new fault beside it: N4 |
| S19 | closed | 25 x 25 px or more in Years and in Months; near dots are one target in Years |
| C1 | closed | "Question mark" is its name in the sentence |
| C2 | closed | The brief says the box carries the answer; job and bar are both in the picture |
| C3 | closed | Arrow in the key; the brief limits outline and filled to this group |
| C4 | closed | One width for both |
| C5 | closed | Names are underlined |
| C6 | closed | A heading is read as the name only |
| C7 | **open, as announced** | Text in the SVG still does not grow at 200 %. The brief names the limit |
| C8 | closed | The names of the talks stay at the left at 390, beside their rows |
| C9 | **partly closed** | The panel uses one wording. In the list a screen reader still hears "Not yet" where chart and panel say "waits for your yes", see N7 |
| C10 | closed | Dots have a ring of paper |
| C11 | closed | Back to Years plays `mo-further` |
| C12 | closed | The exact words are marked again, also for a second bar |
| C13 | closed | The loading words wait 240 ms |
| C14 | closed | Bordered buttons use `mo-press`; wide rows get a thicker line |
| C15 | **partly closed** | Small signs and a line for each tray, but those lines are hidden up to 760 px, see N8 |
| C16 | closed | Both departures are listed |
| C17 | closed | "Skip to your jobs, year by year" |
| C18 | closed | "Also came up in 13 talks" |
| C19 | closed | Sentence and button stand on one line |
| C20 | closed | The brief says the top of the drawn timeline is left out |

## New findings

### Significant

- **N1** `today.html, list of years; brief.md, Open point 4` - the rest of B2. The list, which a phone shows first, puts Workshop manager under "2026, What you did" and every year since 2012. The words "end not on file" stand beside it, but the heading says it was done that year. The chart and the table of the same page no longer say so. In the list of the months of 2012 it stands in May only, and nothing is said about June to December. [severity: significant] [domain: design, accessibility]
  Change: name such a job only in the year or month it began; put one sentence over the list, "Workshop manager began in May 2012. Whether it was still going after that is not on file."; replace open point 4 and add the list to "What the app must change".
- **N2** `today.html, panel from 761 px` - pressing the open line again does not close the panel, it opens it anew. The focus closes it first, then the click opens it. Seen at 900 and 1000 px, and in List at 1100 and 1200; it happens wherever the panel covers more than half of the pressed line. For the same reason a second line there makes the panel come in from the right again, which `motion.yaml` rules out. [severity: significant] [domain: accessibility, motion]
  Change: let only focus moved by keys close the panel; a press by mouse or finger is left to the click. Write that into section 4.
- **N3** `today.html, a window made narrower with the panel open` - when the focus is on the page beside the panel and the window goes to 760 px or less, the panel becomes a dialog, the page becomes inert, and the focus is lost to the body. Turning a tablet or zooming in can do this. Tab and Escape still work. [severity: significant] [domain: accessibility]
  Change: when the panel becomes a dialog and the focus is outside it, move the focus to its title. Add one line to section 4.
- **N4** `today.html, forced colours; group.css` - a pressed outline or open bar looks like all others (Lathe), while unpressed bars that are filled, dashed or still going get a thick edge and so look pressed. The gap around a bar keeps the app's own colour, because these parts opt out of forced colours. It shows when the app's theme and the system's contrast theme differ; the missing sign for the pressed bar shows in both directions. [severity: significant] [domain: accessibility]
  Change: under `forced-colors: active` take the shadow away or make it `Canvas`, also behind the arrow, and give the pressed bar a 2 px outline in `Highlight`.

### Cosmetic

- **N5** `today.html?view=list&scale=months` - the thin line of years closes a bar at January and December though it goes on ("2012 to 2018"). The chart leaves that side open, as section 9 says. [severity: cosmetic] [domain: design]
  Change: leave the cut side open in the list too.
- **N6** `today.html?scale=months&year=2016, fourth tray` - "9 of them are also drawn above" and "Also drawn above, at 2019" stay, though nothing of it is drawn in 2016. [severity: cosmetic] [domain: design]
  Change: say "also on your timeline" instead of "also drawn above", which holds in every window.
- **N7** `today.html, list form, spoken names` - a line is read as "2009 to 2012From your time at", without a pause, and ends with "Not yet" where the chart says "waits for your yes" (rest of C9). In (b) and a copy it says "Not yet" without "you have not said yes". [severity: cosmetic] [domain: accessibility]
  Change: give the button the same name as the bar on the chart.
- **N8** `today.html, trays up to 760 px` - the line of each tray is hidden, so "No source gives their years." and "9 of them are also drawn above." are missing on a phone, for the eye and for a screen reader (rest of C15). [severity: cosmetic] [domain: design, accessibility]
  Change: show the line at the top of a tray once it is open.
- **N9** `today.html, end of the panel` - "Hold the paper" stands under a recording, a repository and a profile, where the button says "Hold this source" (rest of S8). [severity: cosmetic] [domain: design]
  Change: "Is this wrong? Hold the source, and what was found in it goes from here."
- **N10** `brief.md, section 3` - the rule says that a bar without a mark after a bar in another state stands on its own line. Python's does not: the drawing does it only when less than 20 px lie between them. [severity: cosmetic] [domain: design]
  Change: write "that follows within 20 px".
- **N11** `today.html?tray=moments; brief.md, section 8` - the brief promises a search from 20 pieces, but the tray with 28 has none, and its "Show all 28" does nothing, because only three moments are made up. The brief does not say so. [severity: cosmetic] [domain: design]
  Change: say under "Did not run" that this tray is drawn with three of its 28, and that it gets the search and Show all as the fourth tray does.
- **N12** `today.html?scale=months&year=2022, talks` - "3 more did not come up in 2022 on file" begins like a "no". 28 moments have no date, so some may belong there. [severity: cosmetic] [domain: design]
  Change: "3 more have no moment on file in 2022", and for none "None of these has a moment on file in 2016."
- **N13** `brief.md, section 4` - "the pressed bar stays where it is" does not mean that it is seen. At 800 px the panel covers the whole pressed line, and at 1100 a bar that begins in 2018. [severity: cosmetic] [domain: design]
  Change: add "It may lie under the panel; the title of the panel names it."

## Unknown as a fact, or as "no"

Looked for in every state, the panel, the trays, the table and the spoken names. Left are N1 (a job without an end listed in later years) and, in weaker form, N12 (wording). N5 shows ends that are not there, but the full dates stand beside it. The states empty, error, loading and nothing found, Months with technologies whose end is not on file, and disputes are right.

## Is the brief enough for rt-50?

Yes for the rows, the bars, the states, the words and most of the behaviour. It is true to the drawing except in N10, N11 and N13. The builder needs N1 to N4 written in, since the drawing's code has these faults and would be copied. The three lines in `motion.yaml` match what plays, except for N2.

## What held up

- Focus stays on the button through Months, Later, List, Years and Chart with a panel open; if the bar is gone, Close leads to the group's heading.
- Closing All 34 with a panel open from one of its rows closes both and keeps the focus on the button.
- Nothing slides sideways at 320, 1100 or 1280, or with text at 200 %.
- Contrast from the tokens, light and dark: names 15.1 and 15.2, soft words 6.6 and 8.6, edges 3.9 and 5.1, ribbon 3.4 and 5.0. This agrees with the brief.
- With less motion only fades of 120 ms are left.

## Changes made

None. This is a review.

## Not checked

- A real screen reader, a real phone, Safari, Firefox, Windows with a real contrast theme, people. Forced colours were only emulated.
- Days, which is not drawn.
- The drawing's own 259 checks were not run, so that number is not confirmed.
- The drawn timeline was looked at in pictures and tried only for width at 320, for the still search field and for the fade of its Show all; its keys and its opened page were not tried again.
- C14 was judged from the style sheet, not by watching a press.
- The contrast of words inside the panel and on marks was not computed again.
- Known and not counted: the ring on the panel's title fades in with the panel at its first opening (the approved `source-open`), and "Timeline" breaks in the app's own navigation with text at 200 %.

## Summary

The four blocking faults are gone where they were found, and the layout is calm and honest. What is left is one place where the old length of a job lives on in words, three faults in how the panel and contrast themes behave at the edges, and small wording. None of them asks for another layout.

## Verdict

approved
