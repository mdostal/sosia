# Design review: real-twin, rendition v1

## Work Report: Design Review — 2026-12-30T222141

Target: design. Reviewed: `.pHive/design/real-twin/` at `6a6f5d5`, `.pHive/brand/brand-system.yaml`, `.pHive/brand/motion.yaml`. Story: rt-04. Everybody in it is made up.

| Step | Who | Ran |
| --- | --- | --- |
| 1 | accessibility-specialist | yes, 20 findings before merging |
| 2 | animations-specialist | yes, 9 groups of findings before merging |
| 3 | ui-designer, critique | yes, 2 blocking and 7 significant before merging, plus cosmetic ones |
| 4 | ui-designer, synthesis | yes |

Steps 1 to 3 ran at the same time, so step 2 did not have step 1's result. After the synthesis the reviewer who ran this changed three things: how a source opens (B6), the weight of the 320 px fault (now S15), and the fix for long names (C6).

**7 blocking, 15 significant, 8 cosmetic. Verdict: needs_revision.**

In the findings, `TL` is `.pHive/design/real-twin/source/timeline.html`, picture names leave out `v1-` and the theme, and M1 to M7 were measured in a browser.

## Findings

Places are pictures `v1-*.png` or files under `.pHive/design/real-twin/`. `TL` is `source/timeline.html`. "M1" to "M7" are the browser measurements.

### Blocking

- **B1** `timeline-days-1440`, `timeline-months-1440`, `TL words()`: The freelance bar names clients who were not clients then. February 2017 names all three, but only Tansy & Rook applies. Fix: in Months and Days, name only the clients whose dates overlap the window, and none if none do. [severity: blocking] [domain: design] [who: drawer]
- **B2** `timeline-months-1440`, `timeline-days-1440`, `TL lay()`: A role that runs past the window is drawn with a closed end, which the key reads as "It ended". A still-going role in a past year also loses its "still going" words. Fix: leave that side of the bar open wherever it continues, and add "continues" to the key. [severity: blocking] [domain: design] [who: drawer]
- **B3** `TL lay()`, Months or Days before May 2012 (M1): It says "Workshop manager began in May 2012. If it was still going in 2011 is not on file." The job had not begun. Fix: show the note only for windows after the start, worded "Whether it was still going in 2017 is not on file". [severity: blocking] [domain: design] [who: drawer]
- **B4** `timeline-1440` against `record-1440`: Record says Wheel truing is "Your yes: Not yet", but the timeline draws it like a confirmed piece on wide and phone. Lathe safety is the same in the tray, and the brief has no "not yet" look at all. Fix: add the brand's question-mark mark, "? not yet", beside the name on the chart, phone list, tray and source panel. [severity: blocking] [domain: design] [who: drawer]
- **B5** `timeline-1440`, the sentence on top; `tray-open-1440`: It says "5 employers", but the open tray names four more. Fix: "5 employers with dates since 2009, and freelance." [severity: blocking] [domain: design] [who: drawer]
- **B6** brief part 1 "Press a bar", `timeline-picked-1440`, `TL` panel: Opening a source does not work as drawn.
  - At 1440 the chart is redrawn and the pressed bar moves (M3), against `source-open` in `motion.yaml`. That breaks the story's rule that every movement is in that file.
  - At 1100 to 1279 the panel opens below the screen, so nothing seems to happen (M2). Below 1100 a role opens nothing.
  - The bar says "pressed" instead of "opens".

  Fix: open the source directly under the pressed row at every width, as `row-open` does: only the rows below move, at once, and the chart keeps its size. (The other way, the app's panel over the right side, is 440 px wide and would cover the bars of both present jobs.) Extend `source-open` in `motion.yaml` to bars, certificate points, tray pieces and phone roles. Use `aria-expanded`, move focus into the panel, and return it on Close or Escape. [severity: blocking] [domain: motion, accessibility] [who: drawer; the owner sees it, as it replaces the panel beside the chart]
- **B7** brief "Keyboard" and part 5: W and F are one-letter shortcuts with no off switch, and today's card keys listen on the whole window (`web/src/screens/HowYouSound.tsx:368`). Built the same way, this fails WCAG 2.1.4. Arrow keys can also answer a card by accident. Fix: W, F and the arrows work only while focus is inside the card. [severity: blocking] [domain: accessibility] [who: drawer]

### Significant

- **S1** `timeline-1440`, ribbons: A flat line from 2008 to about 2015 reads as "never came up", while 28 moments have no date. Fix: draw a ribbon only around dated moments, with no baseline. [severity: significant] [domain: design] [who: drawer]
- **S2** sentence, trays, brief part 2: "5 more pieces have no date" sits beside 28 moments and 5 repositories that also have none. The brief's claim that the numbers add up to everything on file is not true. Fix:
  - Write "5 jobs and certificates have no date".
  - Name the tray to match, and make the link open it.
  - Drop "Nothing is left out without a word" and the adding-up claim. [severity: significant] [domain: design] [who: drawer]
- **S3** `timeline-1440`: Larkspur's three role dates are written nowhere, and certificate years must be read from faint lines labelled every other year. Fix: add dates after the name where an employer has more than one role, and after each certificate. The year lines can then stay faint. [severity: significant] [domain: accessibility, design] [who: drawer]
- **S4** `timeline-390`, Thistledown: The "end not on file" strip looks like a pause sign or a glitch, and the phone has no key. Fix: draw it as on the chart, a thick start and a dashed outline. [severity: significant] [domain: design] [who: drawer]
- **S5** `timeline-months`, `timeline-days` (M4): The scale buttons jump from the top right to the left, and the chart moves down. Fix: give the controls one fixed row under the sentence at every scale, with room kept for Earlier, Later and the date. [severity: significant] [domain: motion, design] [who: drawer]
- **S6** `TL` project bars, key: A project or client is told apart from a role only by a thinner bar. The key does not explain it, and the promised school square is never shown. Fix: say "project" or "client" in the spoken label, and add both shapes to the key when on screen. [severity: significant] [domain: accessibility] [who: drawer]
- **S7** `TL draw()`: With certificates but no dated job, the empty state hides the certificates. Fix: keep "School and certificates" below the empty box, and draw that case. [severity: significant] [domain: design] [who: drawer]
- **S8** `tray-open-1440`, `orders-sync-api-v2`: "from 2020" reads as still going. Fix: "began 2020, end not on file". [severity: significant] [domain: design] [who: drawer]
- **S9** `cards-*-390`, and 761 to 1099: "No mark means you have not said" is hidden with the side column. The fresh reader asked whether no tick means "bad for work". Fix: put "No tick means you have not said" in the card, and check that answers stay above the bar at 360. [severity: significant] [domain: design] [who: drawer]
- **S10** `source/cards.html`, brief part 5: "Saved" and "Not saved" have no fixed place, and may not be read aloud. Fix: keep one line free beside Undo, with one message area that is always on the page. "Saved" fades in there. "Not saved" is an alert that names the version and card. [severity: significant] [domain: accessibility, motion] [who: drawer]
- **S11** `cards-hand` against `cards-both` and `cards-one`, `motion.yaml card-later`: Up means "this is me" on the hand but Later in the other two. Later also does not move as `card-later` says. Fix: Down means Later in all three ways, with the same small laid-aside movement. [severity: significant] [domain: motion, design] [who: owner]
- **S12** `.pHive/brand/motion.yaml`: There is no entry for Earlier and Later, Chart to List, "Saved", "Show all", or "Make it my own" while it runs. Fix: add them before rt-07 and rt-12.
  - Earlier, Later and List fade in.
  - "Show all" is instant and scrolls inside the card, so the buttons stay put.
  - The own-records run adds one line per finished check, with no spinner. [severity: significant] [domain: motion] [who: drawer]
- **S13** brief "Targets", `timeline-1440`: The brand asks for 44 px targets on timeline words and dots, and the brief allows 24 and 30 on wide windows. TypeScript dots also overlap as targets by about a quarter. Fix: keep 24 and 30 on wide windows with the owner's yes, and join dots closer than 24 px into one target that the arrows step through. [severity: significant] [domain: accessibility, design] [who: owner]
- **S14** `TL` at 1440 with wider text spacing (M7): The page scrolls sideways. Fix: measure label widths from the real text style, and let labels move left or under when they no longer fit. [severity: significant] [domain: accessibility] [who: drawer]
- **S15** `cards`, all three ways at 320 px: the page scrolls sideways by 9 px (WCAG 1.4.10). Only "Card 3 of 5" with its dots is too wide. Fix: leave the dots out below 360 px. [severity: significant] [domain: accessibility] [who: drawer]

### Cosmetic

- **C1** `timeline-1440`: Thistledown stands above Corrigan, against the "newest first" rule. Fix: swap them. [severity: cosmetic] [domain: design] [who: drawer]
- **C2** `timeline-1440` against `record-1440`: Two certificate givers have different names on the two screens. Fix: use Record's full names. [severity: cosmetic] [domain: design] [who: drawer]
- **C3** `record-1440`: "Ran out" has no shape before the word, as brand marks should. Fix: add one. [severity: cosmetic] [domain: design] [who: drawer]
- **C4** `cards`, marks that are on: The pale mustard ground is the brand's "not known yet" look. Fix: neutral ground, keeping the tick, bold word and thicker outline. [severity: cosmetic] [domain: design] [who: drawer]
- **C5** `TL`, sticky year line (M6): It can fully cover a bar reached with Shift+Tab. Fix: `scroll-margin-top: 40px` on bars and names. [severity: cosmetic] [domain: accessibility] [who: drawer]
- **C6** `timeline-1440`: Long names run far right of short bars and can look like part of later years. A name on the left has the same fault for earlier years (`timeline-picked-1440`). Fix: put a name that does not fit under its bar, starting at the bar's left edge, always the same way. [severity: cosmetic] [domain: design] [who: drawer]
- **C7** `timeline-*`, "Not in your twin yet": It seems to clash with "A resume names it". Fix: "Some documents and resumes that GigRadar holds are not in your twin yet." [severity: cosmetic] [domain: design] [who: drawer]
- **C8** `motion.yaml`: Some wording does not match the drawing (easing, the zoom's two speeds, the `row-open` triggers on phone and Record). Fix: correct the entries, and say that only the thing just opened fades. [severity: cosmetic] [domain: motion] [who: drawer]

## Changes Made

None. This is a review; no drawing, brief or brand file was changed.

## For the builders

Faults of the prototype that must not be copied. Each promised behaviour needs its own acceptance check.

- Give every piece its own id. Pressing Corrigan's "Software developer" opens Larkspur's source (M5).
- The panel's "Yes" and "Your profile on LinkedIn" are typed in by hand. Read them from the record.
- Sort rows by the brief's rule in code, and test it.
- Escape, W and F, the card arrows, ribbon arrows and Ctrl Z are not wired.
- Keep focus after Close and after swapping versions.
- A one-month job would read "2017-03, month not on file".
- On the phone, a year-only start must not be drawn as a solid bar.
- With forced colours, the still-going point and phone strips vanish. Draw them with borders or SVG.
- Picked diamonds, year-only boxes and project bars need a clearer picked state.
- Fades must not replay on every click or resize, or run on load.
- The buttons under each version's marks lack the 0.97 press, and the back card stays turned with reduced motion.
- Mark groups in Earlier answers need the recipient in their names. The phone's certificates and themes must be lists.
- Bar heights and label widths are fixed pixels. Test with a larger default font.
- `web/e2e/audit-motion.ts` cannot read these drawings. At build, add the new movements and a test that pressed buttons and bars stay put.
- Not drawn yet: the List view, "Show all", Home, three Settings groups and "Say when".

## Is anything here more than the timeline needs?

Yes, mostly around the chart, not in it. "Still going" stands three times for the same job, two headings say the same, and the heaviest block below the chart is a note about GigRadar.

| Element | Decision | Why |
| --- | --- | --- |
| Sentence with "Still going: ..." | Keep, with B5 and S2 wording | It is the ten-second answer, and both readers used it |
| "still going" under the employer name | Keep | Both readers used it |
| "still going" after "today" | Drop | Third copy on the same screen. The arrow, "today", the row line and the sentence stay. This changes the brief |
| Key | Keep all, add project, school and "continues" | The wide reader depended on it |
| Years, Months, Days | Keep, in a fixed row | The shipped app has Days, and moments and certificates can be dated to the day |
| Chart / List | Shrink to one plain button, "Show as list" | Rarely used, and it competes with the scale |
| "Where you worked" | Drop on screen, keep for screen readers | The first section needs no label |
| "What you learned" and "School and certificates" | Keep one, "School and certificates" | They say the same thing |
| "5 pieces with a date" | Drop | No help, and wrong when zoomed |
| Employer dates and role names | Keep | This is the content |
| "3 projects", "3 clients" | Shrink onto the date line | Saves a line on each row |
| Ribbons | Shrink to about 30 px, no baseline | S1 |
| "13 moments" on the wide chart | Drop on screen | The dots show it. Keep it on the phone |
| "What came up in your recordings and files" | Keep | A reader used it to understand the ribbons |
| Note about an unknown end | Keep, reworded (B3) | It is honest |
| "Nothing on file for ..." | Shrink to "3 employers not in this view" | The list of names adds little |
| "On file, but not on the timeline" | Keep | It separates the two areas |
| "Nothing is left out without a word" | Drop | Not true as counted |
| GigRadar copy warning | Move inside the open tray | Heaviest block on the page, and only matters when acting |
| Three trays | Keep, closed | They hold the unknown honestly |
| Tray descriptions | Drop the one for Work without dates, shorten the repository one | The names already say it |
| "Not in your twin yet" | Keep, shorter (C7) | It is what the counts leave out |

## The stranger test

Three fresh readers (models, not people) got one picture each and nothing else. No person with a stopwatch has tried it, so "in ten seconds" is **not** shown.

**Wide, `v1-timeline-1440-light`.** Named all six rows, the roles and the employers' dates correctly, and what is still going. Read both dashed shapes and the open diamond correctly, but only because of the key: "Without the legend I would have guessed 'tentative' or 'unconfirmed' for the dashes and 'not yet earned' for the open diamond."
- Wrong: put First aid at "about 2024"; it is Nov 2023 (S3).
- Could not say when each of the three Larkspur roles was: "not written anywhere" (S3).
- "A box for 'only the year' is a year wide, so it looks like a course that lasted a whole year."
- Long names: "At a glance they look like part of the timeline for those years" (C6).
- The flat line "could mean 'nothing happened' or 'no recordings from then'" (S1).
- "I can't tell at first why only 5 are mentioned at the top, or what a 'piece' is" (S2).

**Phone, `v1-timeline-390-light`.** All jobs, clients and dates right, and what is still going.
- Dashed boxes and open diamonds: "I see neither in this picture." Right: the phone says it in words and has no key.
- Thistledown's line "could easily be read as 'ended soon after 2012'" and "could be taken for a rendering glitch or a pause icon" (S4). So here unknown can read as an end.
- "It reads as if only 5 things lack dates" (S2).
- The interim job inside the senior job is invisible on the line: "only two segments for three roles".

**Cards, `v1-cards-hand-work-390-light`.** Right on For work, For friends, Version 1 is me, Later, Neither, Fix it and the back card.
- "If I untick 'For work', am I saying it is bad for work?" No: it goes back to not said (S9).
- "Saved": "I also don't know what was saved, since I haven't answered this card" (S10: say "Mark saved").
- "It reads like a fragment. 'Extra' could mean optional, bonus, or an additional version" (question 5).
- Undo: "It might only undo the last tick." The brief does not say whether Undo takes back a mark. Decide it with S10.
- "The large yellow button invites me to accept version 1 unseen." The hand hides version 2; this comes from the accepted cards.

## Facts checked against each other

| Fact | Result |
| --- | --- |
| "5 employers" and the rows with dates | agree |
| "5 employers" and all employers on file | **disagree**, the tray names four more (B5) |
| "since 2009" and the first job | agree; the years begin in 2008 for the diploma |
| Still going: sentence, rows, arrows, phone | agree |
| Employer, role, project and client dates: closed, open, phone | agree |
| Freelance's clients in Months and Days | **disagree** (B1) |
| Jobs that go on past the window | **shown as ended** (B2) |
| A year before Thistledown began | **wrong sentence** (B3) |
| "3 projects", "2", "1", "3 clients" and the open rows | agree |
| Tray numbers 5, 12, 28 and what is in them | agree; "Work without dates" also holds a certificate (S2) |
| "5 more pieces have no date" | true for the first tray only (S2) |
| Certificates: dates and ran out, on the timeline, phone and Record | agree |
| Names of two givers | **differ** (C2) |
| Your yes: Record and the timeline | **disagree** for Wheel truing (B4) |
| Five on the timeline, five in Record | two different fives, both right: one has the diploma, the other the undated Lathe safety |
| Many: 13 employers since 1997. Few: one since 2018 | agree |
| Newest first | **Thistledown and Corrigan are the wrong way round** (C1) |
| Settings: 14 days, 30 December to 13 January | agree |

Unknown never reads as "no" in words. It reads as "never" in the ribbons (S1), as "still going" in "from 2020" (S8), and can read as an end on the phone's line (S4).

## Contrast

| Measured by | What | Light | Dark |
| --- | --- | --- | --- |
| Ariadne | all 21 states, at 1440 and 390 | 0 failures | 0 failures |
| axe-core, by the drawing's own `shoot.mjs` | the same states at 1440, 1280, 1100, 390, 360 and 320, 240 pictures | 0 failures | 0 failures |

Ariadne could not decide 14 pieces of text in each theme, all on the wide cards. axe names them as the arrow signs in the line of keys. They are ink on paper, 15.1 and 15.2, so they pass.

Shapes and drawn text, from the colours the browser really used:

| Pair | Light | Dark | Needed |
| --- | --- | --- | --- |
| names on the chart | 15.1 | 15.2 | 4.5 |
| names in a bar (ink on lift) | 16.5 | 13.4 | 4.5 |
| dates, years, key | 6.6 | 8.6 | 4.5 |
| a mark that is on, text | 14.3 | 11.3 | 4.5 |
| role bars, project bars, dashed shapes, today | 3.95 | 5.13 | 3 |
| diamonds, full and open | 15.1 | 15.2 | 3 |
| ribbon outline (SVG) on paper / on its fill | 8.1 / 6.95 | 10.4 / 8.1 | 3 |
| moments on the ribbon | 12.9 | 11.9 | 3 |
| lines of the years | **1.46** | **1.72** | 3 if a date must be read from them (S3) |

No text is in SVG in these drawings; only the ribbon is. The table in the brief is right in every row.

## Measured behaviour

| | |
| --- | --- |
| Opening a source at 1440 | the pressed bar goes from x 732 to 606 and from 168 to 95 px wide |
| Opening a source at 1100 and 1279, window 800 high | it opens at y 1222, out of sight, and nothing scrolls |
| Pressing a role at 390 and 1000 | nothing opens |
| Pressing Months | that button goes from (1082, 129) to (587, 185) |
| Mean complexity, 1440 / 390 | 18.9 / 15.6, no heavy screen. Before: 25.6 / 24.5, on other states, so not a fair comparison |
| Names cut off | none, at six widths |

Ariadne's only firm findings on the drawings were about Settings: its groups count as a second menu, and on a phone the menu is half the first view. Both are meant so.

## Motion

Graded by the animations persona against `motion.yaml`, by reading. The story's rule, every movement in that file, is **not met yet**: see B6, S11, S12 and C8. `row-open` and `card-mark` agree with the drawing apart from the easing's name. Less motion is right wherever the drawings move.

## What did not run

- **Ariadne on motion:** this version has no such command.
- **`web/e2e/audit-motion.ts`:** not run. It starts the real app and takes only a path for its results, so it cannot read these drawings.
- **Ariadne's 30 judges**, and a crawl deeper than one step: each state was opened by its own address. A small local page served the drawings, and Ariadne's findings about that page itself are left out.
- **A real screen reader, a real phone, forced colours, a larger default font, a person as the stranger.**
- **The project's test suites**, as asked.

## Recommended Changes

1. Fix the false statements: B1, B2, B3, B5.
2. Add the "not yet" look (B4).
3. Settle how a source opens at every width, and correct the brief (B6).
4. Let the card keys work only inside the card (B7).
5. Make unknown look unknown and counts honest: S1, S2, S4, S7, S8.
6. Apply the clutter table with S3, S5 and S6.
7. Finish the marks and movement: S9, S10, S12, S15, then S11 and S13 once the owner answers.
8. Redraw the pictures, rerun the measurements including 320 px and text spacing, then show the owner.

## Remaining Issues

Decisions for the owner:

1. **Should Down mean Later on every card?** The hand stays as accepted; Both on one card and One card change, where Up is Later today. Recommended: yes.
2. **May wide windows use 24 and 30 px targets, below the brand's 44?** Recommended: yes for mouse widths, with 44 kept on phones, and write it into the brand file.
3. **Keep the title "Your life, and what keeps coming back"?** One reader only understood it at the bottom. Recommended: keep, since the sentence under it says "employers".
4. **Freelance as one row?** Recommended: yes, as drawn.
5. **Keep "Extra. This version is good:"?** The fresh reader found it read like a fragment. Recommended: "Optional. This version is good:".
6. **May a source open under its row instead of beside the chart?** (B6) Recommended: yes. It works the same at every width and nothing already read moves sideways.

Not drawn, so not reviewed: the List view, Show all on long messages, Home, three of the five Settings groups, Say when, a piece without a yes on the timeline.

## Summary

The structure works. Both fresh readers listed the jobs, the employers and what is still going, names are never cut, and contrast passes in light and dark with no failures. It is not ready because the chart says some things that are false or unconfirmed: clients in the wrong month, cut-off roles shown as ended, a job questioned before it began, a short employer count and a missing "not yet". Opening a source also needs one settled behaviour. All of these can be fixed within the present design.

## Verdict

needs_revision
