# Accessibility constraints: "What you worked with" and the trays

Target: WCAG 2.1 AA, plus 2.2 AA where named. Marks, box, bar names, targets and Escape order are in `../career-marks/accessibility-constraints.md` and stay in force. Only what is new is here. **Decide** marks a choice for the designer. Ratios are computed from the brand colours, light / dark.

## Rows on today's chart
1. Reading order is the order on the screen: What you did, What you worked with, What came up (1.3.2, 2.4.3). One SVG with HTML laid over a gap breaks this. Cut the chart into two SVGs of the same width with the HTML group between them. No `foreignObject`: it shrinks text and targets with the chart.
2. Bars and year lines share one scale: names end at 150/988 of the width, years at 968/988. A bar's edge is within 1 px of its year at 1100, 1280 and 1440, also at 200% text.
3. Only sideways places scale. Text stays in `rem`, bar targets stay 24 px high, name buttons 28 or more.
4. The name column is about 140 px at 1440. Names wrap, are never cut, and the row grows. At 200% text one long word no longer fits: the name then takes its own line above its bars (1.4.4). Test "TypeScript" and a name of 30 letters.
5. With 34 rows the years scroll away. Keep the year row in sight (sticky) or repeat it under the group. If sticky, a focused bar is never under it: set `scroll-padding-top` (2.4.11).
6. **Decide, 761 to 1099 px:** the chart is still there, but the box is not, and below about 936 px it slides sideways with no pinned names. Use the phone's list form for this group up to 1099 px. Same in the List view at any width, and under the Chart view on a phone, outside the sliding part.
7. "What you worked with" is a real `h2`; each technology an `h3` in a list. The other two group names are SVG text today, so heading keys would find only this one: give both an `h2` as well.

## 12 rows, then "All 34 technologies"
8. Tab goes name, then its bars, row by row, no arrow keys. A name with nothing to open is plain text, not a button; that saves up to 34 stops.
9. 34 rows can be 80 stops. First in the group stands a link, seen on focus: "Skip what you worked with". It moves focus to "What came up" (2.4.1). Test: past the group in two keys.
10. The button is `aria-expanded` with `aria-controls`. Its words stay "All 34 technologies" in both states; an arrow shows open or closed.
11. **Decide, where the other 22 go.** Best: under the button, as a second list, oldest first. The first 12, the button and the focus stay put. If they are mixed in by year instead, rows appear above the button: then focus goes to the first new name.
12. Closing it with focus or an open source inside: the source closes, focus goes to the button.

## The phone list (and every list form)
13. A section of its own with an `h2`, not repeated in each year. It stands before the years, so nobody passes 17 years to reach it. The years run newest first and this group oldest first: say "oldest first" in words.
14. 8 rows, then "All 34 technologies" as above. Each work is its own button, 44 px high, 8 px from the next or with a dividing line.
15. The thin line is `aria-hidden`; all it shows is in the words: years, job, "end not on file", "sources do not agree". At 320 px and 200% text nothing scrolls sideways (1.4.10).

## Bars
16. **Clash:** in today's chart a dashed job means "end not on file". In this group dashed means "sources do not agree". Never use one sign for both: the key names each, and "end not on file" here is the thick start, never dashes. Better, give the jobs above the thick start too.
17. Filled (a project's dates) and outline (the job's years) differ by fill alone. Keep them apart at 9 px high in grey, at 200%, and in forced colours, where backgrounds vanish: fill with SVG or `CanvasText`. The words "from your time at" are always in the name.
18. The thick start does not fade below 3:1 in its first 24 px. No colour fade as the only sign of "open".
19. Two bars of one platform are two buttons; both names begin with the technology, then differ by years and job. The empty years between say nothing, not "not used".

## Years, Months, Days
20. A bar cut off by the window keeps its full dates in its name and looks cut (no rounded end). It must not look as if it began in January.
21. Focus stays on the pressed scale, Earlier or Later. The window's label becomes a polite status, one line: "2016: 5 of 34 technologies". Nothing else is announced.
22. Rows with nothing in this window: hide them and say it: "29 have no use on file in 2016." Never an empty group without words.
23. If a source is open and its bar goes, Close has no button to return to: today focus then falls to the page's start. It goes to the group's `h2` (`tabindex="-1"`). Same after a change of width or view.

## The table for screen readers
24. One new column, "What you worked with". No second table: the rows are already a list with names. All 34 always count, also when 12 are drawn.
25. Its cells do not claim more than the bars: "Orderbase (not yet)", "Press tools (years of the job)", "Orderbase (sources do not agree)". An empty cell says "Nothing on file". The caption names the new column.
26. Nothing in the table can be focused; it is out of sight.

## States
27. The words of a state stand in the group, under its `h2`, in the reading order. An error here leaves the rest of the chart working.
28. **Waiting:** "9 of 34 wait for your yes" is text. **Release b:** its sentence comes right after the heading, before the first bar, always visible, never only in a box. No number of waiting ones, no disabled Yes. `?` is not a control and does not look like one.
29. **Empty:** "Read a paper" goes to another page, so it is a link (it may look like a button). Its text says no source names this yet, never "none". After reading, no button.
30. **Copy of GigRadar:** bars and trays open. What cannot be done is absent, not greyed out; one line says why.
31. **Loading:** the status element exists from the start; words after 240 ms. When rows arrive above a focused theme or dot, it stays where it is on the screen.
32. **Error:** `role="alert"`, once. On Try again the button keeps focus, is `aria-disabled` and says "Trying again". Worked: focus to the group's `h2`. Failed: focus stays, the alert is said again.

## The line of undrawn names
33. The sentence is text; beside it a button "Show their names" with `aria-expanded`. It opens in place, as a list, each with its job. Held ones are not named.
34. Ten at a time: the button says what is next ("Show 2 more"). Focus goes to the first new name, and a status says "12 of 12 shown". When the last ones are in, the button goes, and focus is already elsewhere.

## The four trays
35. An `h2` for the block, each tray an `h3` holding its button (`aria-expanded`); name and number are its words: "Not tied to any work, 43". Each opens alone; opening one does not close another. Focus stays on the button.
36. Each piece is a list item: name, reason, Open. The button's name includes the piece: "Open Larkspur atlas". Never ten times "Open" (2.4.6).
37. "Show all 43" follows point 34: focus to the first new piece.
38. Search, from 20 pieces: a visible label with the tray's name, `type="search"`, 44 px, outline in `edge`. It looks through all pieces, not only the ten shown. It stays while used, even if fewer than 20 are left.
39. Focus stays in the field while typing. One polite line, after 500 ms of rest: "6 of 43". Nothing found: "Nothing here by that name. That does not mean you never used it." The number on the tray does not change.
40. Escape in a filled field empties it and stops there; it closes neither tray nor source.
41. The link to a tray from another place opens it and puts focus on its button.

## Where focus goes
| Action | Focus |
| --- | --- |
| open a bar or a piece; Close or Escape | the source's title; back to that button, or point 23 |
| All 34, open and closed | stays on the button (or point 11) |
| Show more, Show all | first new item |
| Try again | point 32 |
| scale, Earlier, Later, Chart or List | stays on the pressed control |

The source panel's title is only "Source" today: it should name the piece ("Orderbase at Corrigan & Vale Print"). It lies over the right side, so a bar that gets focus under it must be brought into view or the panel closed (2.4.11).

## Contrast (new pairs)
| Pair | Light | Dark | Needs |
| --- | --- | --- | --- |
| bar, `edge` on `paper` | 3.95 | 5.12 | 3 |
| fill against outline, `edge` on `lift` | 4.33 | 4.51 | 3 |
| pressed outline `ink` against bar `edge` | 3.81 | **2.96** | so leave a gap of `paper`, or tell it by width |
| talks group: `soft` text on `paper` | 6.62 | 8.58 | 4.5 |
| ribbon, `twin_text` at 50% on `paper` (today) | **2.48** | 3.51 | 3; at 65%: 3.45 / 5.05 |
| year lines, `line` on `paper` | 1.45 | 1.72 | decoration only |

42. "Quieter" for talks means smaller and last: at least 13 px, `soft`, no lowered opacity on text. Its dots stay in `ink`.
43. Rows, names and trays appear with `row-open` (opacity only), 120 ms with less motion. Bars do not slide or stretch when the scale changes. Focus never waits for a fade.
