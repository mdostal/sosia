# How sure, and why: the marks and the explanation box

Brief A of the career plan (`.pHive/epics/real-twin/docs/career-ui-review.md`, parts 2, 3 and 5). One rendition, now `v2`. Status: version 2, **approved** by the design review in its fourth pass (`.pHive/audits/design-review/2026-12-31T124417/report.md`; the first is `2026-12-31T120308`).

It is a set of components, not a screen. The look is that of the approved drawing (`.pHive/design/real-twin/`), which is unchanged. Everybody and everything in it is made up.

**The test:** the owner points at a skill and knows, without a press, when they used it, from what Sosia knows that, and how sure it is.

**How it was made:** Frame0 is not installed, so that step did not run. The pictures are HTML rendered by headless Chromium, as in the approved drawing.

## What the review changed

| Before | Now | Finding |
| --- | --- | --- |
| the half square before a skill's name | on the work it is about: before its bar, after its label, or as a pill on its line. The heading has counts | B1, C13 |
| one source so far looked like your yes on the chart | "?" on the chart, soft words in lists | B2 |
| a dispute stated one side as fact | both sides, everywhere: "2010 or 2011 to Jul 2012" | B3 |
| the box lay over the next skills | it stands beside the bar; the way straight down is free | B4 |
| the key at the bottom, in riddles | right under "What you worked with", in plain words, one "?" | S1 |
| a skill's name did nothing | a box and a page for the whole skill | S2 |
| a project's years without a job | "on Print queue at Corrigan & Vale Print"; the job is outlined if its row is closed | S3 |
| the lone "?" was faint | an ink outline round its disc | S4 |
| Record had two pills | "Not yet" in soft words, then the pill "Taken in" | S5 |
| bars and list lived only in this page | `Bars` in `source/bars.js` | S6 |
| the pressed bar jumped, the outline wandered, the box blinked between keys | it stays; it stays with the open page; it swaps at once | S7, S8, S9 |
| two outlines of 3 px | the job's has 2, the focus ring 3 | S10 |

**The second pass** (`.pHive/audits/design-review/2026-12-31T123200/report.md`) found that 27 of the 28 were closed, and eleven new things. They are fixed in the same version:

| Before | Now | Finding |
| --- | --- | --- |
| "ended 2018" against "still going" gave broken words and a broken bar | "2012 to 2018, or still going", and a bar that is dashed from there to today | N1 |
| a whole skill gave away the job and years of a held use | a use that is held, or that you said no to, gives a skill nothing but a count | N2 |
| a role or certificate in dispute was stated as fact | "Perhaps" for every kind; a job says its own dispute first | N3 |
| the sentence for many jobs counted what a source denies, and took the wrong end | "In 3 jobs, perhaps in 1 more, first in 2009 and still in use"; the end is the latest end | N4 |
| the box lay on the next bar of the same skill | it keeps off the skill's name and its other bars while there is room | N5 |
| a long page hid its title behind the fixed years | the title stands under them | N6 |
| focus lost on a new width; "From at"; "some time in Oct"; marks that touch at 200 %; a pill missing in the brand file | mended | N7 to N11 |

**The third pass** (`.pHive/audits/design-review/2026-12-31T124057/report.md`) found N2 still open for a held use that also has a dispute, and five smaller things. Now held, and the owner's own yes or no, come before any dispute left on a piece (P1, P2). A job without an end on file is outlined too (P3), a spoken name says disputed dates once (P4), the focus is in sight after a new width (P5), and no heading stands over an empty list (P6).

**The fourth pass approved it,** with two cosmetic points about the focus after a new window width. Both were mended after it, with a check for each; no reviewer has seen those two.

## Where this differs from the plan's review

- **Parts 1.1 and 3, the place of the mark.** They put the half square before the technology's name. It stands on each use instead: one skill can have your yes in one job and wait in another.
- **Part 3, one source.** It says "no mark". That holds in lists, tables and opened pages: soft words, no pill, never a task or a badge. On the chart the line has "?", as the plan says (D22, D26), because a bar without a mark means your yes. Its box says "1 source so far · waits for your yes".

## The files

Each page is one file that opens from disk. Add `?theme=dark` or `?motion=reduce`. They are made by `source/build.mjs`; change them in `source/`.

| Page | Shows | Address |
| --- | --- | --- |
| `marks.html` | every mark large, as a pill and alone; on five grounds; in grey; in use; the key; 30 boxes | `?part=set` or `?part=box` |
| `explain.html` | part of the timeline. Everything in it can be pointed at, focused and pressed | `?at=technology&by=point` or `focus`; `?press=technology`. Also `role`, `project`, `certificate`, `school`, `talk`, `perl`, `perl-2`, `sql`, `typescript`, `skill-orderbase` |
| `edges.html` | the box near the edges and in the corners | `?text=200`, `?spacing=1` |

Pictures: `v2-<what>-<1440 or 390>-<light or dark>.png`; `v2.png` is the overview. `source/shoot.mjs` makes them and runs every check, `source/measure.mjs` the contrast. `source/README.md` says how the next drawings take the pieces.

## 1. The marks

| State | Pill | Alone, 16 px | A screen reader says | Where |
| --- | --- | --- | --- | --- |
| **taken in automatically** | half square, "Taken in" | the square, right half filled | "Taken in automatically" | alone: before a bar, after a label on the chart, on each line of a page, beside a note number in Talk. Pill: in lists |
| waits for you | "? Not yet", as approved | `?` in a disc with an ink outline | "Not yet" | the same places |
| sources give different values | "? Which one?" | the same `?` | "Which one?" | the same places |
| sources say yes and no | "? Sources disagree" | the same `?` | "Sources disagree" | the same places |
| a source says no | cross, "Says no" | cross | "Says no" | beside that source |
| your own no | cross, "You said no" | cross | "You said no" | in Waiting, with Undo |
| held | dashed pill, "Held" | a short dashed pill, lying | "Held" | beside a held source |
| your yes | none: the word "Yes" | nothing | "Yes" | the column "Your yes" |
| one source so far | none: soft words | `?`, only on the chart | the words | lists, tables, the head of a page |

- **Mark the work, not the skill.** Nothing stands before a skill's name. If the bar before is in the way of a mark, the later bar goes to a second lane (Perl).
- **The half square:** 14 px in a room of 16, sharp corners, a line of 2 px. The right half is the twin's and it is there. The left half is yours and still open. Drawn in SVG in the colour of its text, so it survives printing and forced colours.
- Alone, every "?" looks the same, and so do the two crosses. The box, the button's name and the page always say which.
- The two crosses are ink. Red-brown stays for errors.
- "Your yes" of something taken in says "Not yet" in soft words and then has the pill "Taken in": it is not your yes, and it is not a task.
- The key stands under the heading "What you worked with" at every width, with one entry for each shape on the screen. Beside the heading: "3 taken in automatically · 4 wait for you", counted from what is drawn.

## 2. The box

Four lines: **name; when and from what; how sure; what a press does.** One function, `explainWords`, writes them for the box, the button's name, its description and the first three lines of the opened page.

| Piece | Second line |
| --- | --- |
| role | "Jun 2014 to Feb 2018, at Larkspur Maps" |
| project | "Feb 2016 to Aug 2017, a project at Larkspur Maps for Tansy & Rook" |
| client | "Jun 2017 to Feb 2018, a client of your freelance work" |
| technology, years of the job | "2009 to 2012, from your time at Corrigan & Vale Print"; "Since 2018, from your job at Bramblewick Cycles" |
| technology, dates of a project | "Feb 2016 to Aug 2017, on Print orders at Larkspur Maps" |
| technology, job without dates | "Years not on file, used at Copperbeech Allotments" |
| a whole skill | "2009 to 2012 and 2016 to 2017, at Corrigan & Vale Print and Larkspur Maps"; with more than two times "In 4 jobs, first in 2009 and still in use". A use that is held or denied is only counted, in the third line |
| certificate, school | "Earned Mar 2019, ran out Mar 2024, from Guild of Small Forges"; "Some time in 2008, at Hollowbrook College" |
| moment in a talk | "Feb 2019, moment 2 of 5 in your recordings" |
| job; result | "Sep 2012 to Feb 2018, 3 roles and 2 projects"; "From Print orders at Larkspur Maps" |
| sources disagree | "2010 or 2011 to Jul 2012, on Print queue at ..."; "Perhaps at Larkspur Maps, 2012 to 2018"; "2012 to 2018, or still going, from your time at ..."; "Perhaps earned Nov 2023, from ...". A title: both names in the first line |

| How sure | Third line |
| --- | --- |
| your yes | "You said yes · 4 sources agree", or "only your own word" |
| taken in | "2 sources agree · taken in automatically"; a technology: "2 sources say you used it there · ..." |
| waits, or one source on the chart | "1 source so far · waits for your yes" |
| one source, on a page | "One source so far" |
| different values | "Which one? 1 source says 2010, 1 says 2011" |
| yes and no | "Sources disagree: 2 say you used it there, 1 says no" |
| a whole skill, a job | "You said yes to 1 · 1 taken in automatically · 1 waits for you" |
| a talk tied to no work | "You talked about it, not tied to any work" |
| a held source beside it | the line, then "1 held source, not shown" |
| held itself | "A held piece. Its name and dates are not shown. Held · kept out until you decide" |

The last line is "Press: where it is written". For a skill "where you used it", a dispute "see what each one says", a talk "where you said it", only your own word "what you said", and "Press: close" while its page is open.

A dispute is handed over as values with the number of sources for each. No screen writes these sentences itself.

**When there is a box:** on the chart, from 1100 px, with a pointer that hovers or with the keys. Elsewhere the words stand there already.

| What happens | The box |
| --- | --- |
| the pointer rests 120 ms on a bar | fades in, 160 ms. Sweeping over many bars raises nothing |
| it rests on another bar | takes its place at once, without a fade |
| it goes from the bar into the box | stays, also across another bar on the way |
| it leaves bar and box | gone after 120 ms |
| Tab | there at once. From bar to bar the boxes swap with no fade and no gap |
| Escape | gone, and stays away until pointer or focus has left and come back. A second Escape closes the page, if the focus is in it or on its bar |
| a press, Enter, a touch | gone, and the page opens. A touch never raises it |
| the focus is put back after Close | none |

**Where it stands:** right of its bar, else left, else under or over it, from 16 px beside the pointer. So the way straight up and down to the next bar stays free. 4 px away, 7 px when the bar has the focus ring. 8 px inside the window, under the years, never over its bar nor over the job it speaks of. A skill's name and its bars stay in sight too, while there is room. Only for a bar at the very end of the window can it lie across the way up. 20rem wide at most; nothing is cut and nothing scrolls.

**The job the years come from** gets a 2 px ink outline at once. It lies on top, so nothing moves. While a page is open the outline is that page's, whatever is pointed at. For a skill's name its jobs are outlined if there are one or two.

## 3. Years-from

A press on a technology lets down a thin ink line from the job to the technology, in the middle of the years they share. It runs behind the bars and words it crosses. The page opens at the same time and has the focus; it does not wait.

- Only where the years are a job's. Not for the dates of a project.
- Two jobs, two lines (SQL). Three or more, or one that cannot be drawn: none.
- None if the job stands below or is not wholly in view.
- A page that closes above does not move the pressed bar: the window scrolls by the difference.
- It stays while the page is open. It is not played again on loading or on a new window size.

## 4. The phone, and every window under 1100

No box and no line. The key and the counts stand under the heading. Every technology has its name as a button for the whole skill, its thin line of years, and one button for each work with its pill. Each open button names its page (`aria-controls`). A press opens the page under it, and its head has the same three lines. The names of the shapes stand as pills, since there is room for a word.

## 5. Keyboard and screen reader

- Every bar is a button that says open or closed. Its name begins with the words that stand in it.
- Name: "Orderbase, 2009 to 2012, from your time at Corrigan & Vale Print, taken in automatically". Description: "2 sources say you used it there". The name is built of whole parts, each said once, and has both sides of a dispute.
- Opened with the keys, the title of the page shows the focus ring.
- The floating box is hidden from a screen reader. The description is in the page at all times.
- The arrows step through the moments of a theme; name and box go with them, also where dots stand so close that they are one target.
- Nothing in the box can be pressed or focused.

## Contrast, measured

From the tokens, and read again from the drawn page: the same numbers.

| Pair | Light | Dark | Needed |
| --- | --- | --- | --- |
| Taken in: word, shape, outline (twin-text on twin-field) | 6.94 | 8.10 | 4.5 |
| half square on the page | 8.10 | 10.34 | 3 |
| half square in the box (on lift) | 8.89 | 9.11 | 3 |
| half square on what waits (you-pale) | 7.72 | 7.84 | 3 |
| half square in Talk (on-twin on twin) | 8.46 | 6.06 | 3 |
| Not yet, Which one? (ink on you-pale) | 14.36 | 11.52 | 4.5 |
| the lone "?", its outline on the page (ink on paper) | 15.08 | 15.19 | 3 |
| the lone "?" in Talk (on-twin on twin) | 8.46 | 6.06 | 3 |
| Says no, You said no (ink on lift) | 16.54 | 13.38 | 4.5 |
| their outline on the page (edge on paper) | 3.95 | 5.12 | 3 |
| their outline, at its lowest (edge on twin-field) | 3.38 | 4.01 | 3 |
| Held on the page (soft on paper) | 6.62 | 8.58 | 4.5 |
| Held on what waits, its lowest (soft on you-pale) | 6.31 | 6.51 | 4.5 |
| the box: text (ink on lift) | 16.54 | 13.38 | 4.5 |
| the box: last line (soft on lift) | 7.26 | 7.56 | 4.5 |
| the box: outline (edge on paper) | 3.95 | 5.12 | 3 |
| the line and the job's outline (ink on paper) | 15.08 | 15.19 | 3 |

## Can the half square be told from the others?

**Yes, by shape alone.** Compared pixel by pixel, without colour:

| The half square against | 16 px, grey | 16 px, forced colours | 200 %, grey |
| --- | --- | --- | --- |
| Held | 52 % of the pixels differ | 54 % | 53 to 54 % |
| `?` | 41 to 42 % | 49 % | 45 % |
| cross | 57 % | 58 % | 57 % |

- Its right half has twice the ink of its left (63 against 31 %). Held has the same on both sides, about 10 %.
- The `?` came nearer than in version 1 (52 %), because its disc now has an outline. A round disc with a hook and a half-filled square are still far apart.
- It has only two tones at 16 px, so its edges fall on whole pixels.
- A fresh reader (a model, told nothing) saw the bare marks of version 1 at 16 px, in light with colour and in dark in grey. It told all four shapes apart and found the ones that repeat. It could not say for sure which half is filled, and guessed "partly done". So the shape is told apart, but its meaning must come from the key and the words. No person has looked yet.

## Movement

`explain` and `years-from` are in `.pHive/brand/motion.yaml`, each with its reduced form. Nothing in a mark moves.

`motion.css` is unchanged. **An older fault there:** `mo-pin` has no end for its `clip-path`, so with full motion a line stays hidden for half the time and then appears whole. The line here has its own `clip-path: inset(0)` and draws well: at 100 ms it was 22 % drawn. `timeline-pick` still has the fault. The cure is that one value in `.mo-pin`.

## Checks

168 checks, all good, in about 20 seconds. The pictures; 320, 1100 and 1280 wide; text at 200 %; zoom at 200 %; wide text spacing; forced colours; grey; axe-core; the examples in `source/README.md`. In the browser, 85 of them: mouse, keys and touch, and 417 boxes in four window sizes, none outside its window, over its bar or over its job. From Press tools straight down to Orderbase comes the box of Orderbase, and a press there opens Orderbase. The same along the row, from one bar of a skill to its other bar, at 1100, 1440 and 1920. Disputes of every kind, and skills with held and denied uses, are checked in words and bars.

On a very busy computer the test's own mouse sometimes stops for longer than 120 ms on a bar, and then a box comes, as it should. So the sweep counts only runs without such a stop.

axe-core left some text undecided, where one thing lies on another. The pairs above cover it.

## What the next drawings take

| Brief | Takes |
| --- | --- |
| B years | heading, bars, rows, marks, box, key. Not the line: slice 1 does without it |
| C reading | the words and the pill |
| D automatic | the pill, the words, the key |
| E page | the head, a mark on each line, the line of years |
| F questions | "Which one?", both crosses, the head |

## What the app must change

| Where | Now | Then |
| --- | --- | --- |
| `web/src/parts/Marks.tsx`, Held | a dashed square with round corners | the short dashed pill; else it is too near to the half square |
| `Marks.tsx`, a no | the red-brown of errors | its own mark in ink, for "Says no" and "You said no" |
| `web/src/parts/SourcePanel.tsx`, Escape | closes on every Escape | leaves the key alone if `defaultPrevented` is true |
| `.pHive/brand/motion.css`, `.mo-pin` | no end value | `clip-path: inset(0)` |

## Did not run

Frame0; a real screen reader; a real phone; Windows with a real contrast theme; people.

## Open points

1. **The place of "What you worked with".** Here it stands above School and certificates, so that the line is short. The approved chart has the certificates right under the employers. *Brief B decides.*
2. **The outline of the job and of an opened bar** are both ink. The job's is 2 px; the opened bar's is 1.5 px outside its own line. *Watch it in brief E.*
3. **Marks after the labels of roles and projects** also use the half square and "?", but the key stands lower, under "What you worked with". *Brief B may want it at the top of the whole chart.*
4. **A job's name** still unfolds its row, so it has no box here. The words for a job and a result are ready (`explainWords`). *Briefs B and E place them.*
5. **The box of a skill's name** covers the ends of long names under it. The way straight down is free.
6. **The line of years** is broken where it passes behind the heading and the key. *If brief B moves the key, that goes.*
7. **Do people know what the half square means,** now that the key is in view? Only people can say.
8. **At 200 % text on a wide window** "2026" and "today" touch in the row of years. That is in the approved chart, not in the new parts.

## Gates

The owner approved the look and gave a standing yes for what the drawing lacks (D8), so the design agent chose at each gate and did not wait.

| Gate | Chosen | Why |
| --- | --- | --- |
| Where to run | in this thread, one step after another (`sequential`) | one topic, nothing to run beside it |
| Before drawing | the constraint passes for access and movement ran; both were followed | asked for with `--include-constraints`. One change: `motion.css` is left alone, and the line brings its own end value |
| 1. Which rendition | `v2`, the only one that stands; it replaces `v1` | the design review asked for changes within the same design, not for another layout |
| 1. Held alone | a short dashed pill, lying | a dashed square is too near to the half square |
| 1. "Your yes" in Record, for what was taken in | "Not yet" in soft words, then the pill "Taken in" | an automatic acceptance is not the owner's yes |
| 2. The brief | signed off, then sent to the design review, which approved it in its fourth pass | it answers parts 2, 3 and 5; what is open is listed above |
