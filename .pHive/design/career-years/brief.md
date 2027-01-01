# What you worked with: years of use and trays

Brief B of the career plan (`.pHive/epics/real-twin/docs/career-ui-review.md`, parts 1.1, 1.2 and 5; `career-ui-plan-review.md`, part 4). One rendition, now `v2`; `v1` went through the design review and is replaced. Status: **approved** by the second pass (`.pHive/audits/design-review/2026-12-31T134059/report.md`). It stands on brief A (`.pHive/design/career-marks/`). The approved drawing (`.pHive/design/real-twin/`) is unchanged. Everybody and everything in it is made up.

**The test:** the owner looks at their timeline and sees which years they used what in, in which job, and which of that still waits for them, without reading a wall of names.

**How it was made:** Frame0 is not installed, so that step did not run. The pictures are HTML rendered by headless Chromium. Today's timeline is drawn with the app's real style sheet.

## What the review changed

The first pass (`.pHive/audits/design-review/2026-12-31T132509/report.md`) found 4 blocking, 19 significant and 20 cosmetic things. The layout stayed.

| Before | Now | Finding |
| --- | --- | --- |
| a bar with your yes touched a bar with a mark, so the mark spoke for both | it has a line of its own; the key says "No mark: you said yes." | B1 |
| jobs without an end were drawn to 2026 | the dashes stop after 44 px; a later year has a sentence and no bar | B2 |
| the table said "Nothing on file" while nothing was read | the column is not there, the caption says why | B3 |
| the focus went behind the panel | a dialog up to 760 px; wider, the panel goes when the focus lands under it | B4 |
| the list ignored the year; Months was not sorted; five empty rows | all mended | S1, S2, S3 |
| "On file, but not on the timeline", over pieces that are drawn above | "Without a date or a job"; each such piece says "Also on your timeline." | S4 |
| the table was silent about ends not on file | it says so, at each one and in the caption | S5 |
| "9 of 34 wait · 23 · 2 held" | "Of 34: 9 wait for your yes, 23 taken in automatically, 2 with your yes. 2 more are held, not shown." | S6 |
| 2 of 4 sources; one Hold button; no undo; a dead end; an Open that did nothing | all of it is in the panel now, see section 4 | S7 to S11 |
| "waits for your yes" where nobody can answer | "not yet, you have not said yes", and why there is no answer | S12 |
| the search field jumped; messages, the status and the focus ring faded again; fades were missing | parts that say the same stay the same elements; only words fade | S13 to S17 |
| words of the chart vanished in a contrast theme; dots of 22 px | system colours; 25 px, near ones are one target | S18, S19 |
| twenty small things | done, C1 to C20. C7 is only written down, under Open points | C1 to C20 |

**The second pass** found 38 of the 43 closed and thirteen new things, none blocking. They are fixed in the same version, after the last of the two rounds, so no reviewer has seen these fixes. Each that can be tried in a browser has a check.

| Before | Now | Finding |
| --- | --- | --- |
| the list of years named a job without an end in every year to 2026 | only where it began, and a sentence says that the rest is not on file | N1 |
| a second press on a line half under the panel opened it again | it closes it: only focus moved by the keys sends the panel away | N2 |
| the focus was lost when the window got narrow with the panel open | it goes to the panel's title | N3 |
| in a contrast theme every bar looked pressed | only the pressed one has an outline | N4 |
| closed bars in one year of the list; "drawn above" where nothing is; lines read without a pause; no tray line on a phone; "paper" for a recording | mended | N5 to N9 |
| the brief was wider than the drawing in three places | said, in sections 3, 4 and 8 | N10, N11, N13 |
| "3 more did not come up in 2022 on file" | "3 more have no moment on file in 2022." | N12 |

## The files

| Page | Shows | Address |
| --- | --- | --- |
| `today.html` | the group and the trays in today's timeline. **rt-50 and rt-05 build this** | `?state=full`, `few`, `waiting`, `disputed`, `b`, `copy`, `empty`, `empty-read`, `error`, `loading`; `&all`, `&names=10`, `&tray=work,moments,repos,untied`, `&q=`, `&press=orderbase` (also `skill-typescript`, `untied:0`), `&inner=`, `&sources`, `&scale=months&year=2016`, `&view=list`, `&text=200` |
| `drawn.html` | the same rows in the drawn timeline, for slice 2. Only the rows are new: its sentence and buttons at the top stay as approved and are left out here | `?all`, `?tray=`, `?press=` |

Both take `&theme=dark` and `&motion=reduce`. Pictures: `v2-<what>-<1440 or 390>-<light or dark>.png`. How to rebuild: `source/README.md`.

| State asked for | Picture |
| --- | --- |
| 34 technologies over 17 years, one platform at two early jobs (Orderbase) | `full`, `all34`, `list`, `months`, `list-months`, `chart-phone` |
| few | `few` |
| empty before and after reading | `empty`, `empty-read` |
| most ties waiting | `waiting` |
| disputed years | `disputed`, `point-dispute`, `pressed-dispute` |
| error | `error` |
| release (b): nothing can be answered | `release-b`, `pressed-b` (the panel says why) |
| release (b): no trays, the line of undrawn ones | `release-b`, `release-b-names` |
| a copy of GigRadar | `copy`, `pressed-copy` |
| a source, a whole technology, all sources | `pressed`, `pressed-skill`, `pressed-sources` |
| four trays, the fourth "Not tied to any work" | `trays`, `tray-search`, `tray-none`, `pressed-tray` |
| the same rows in the drawn timeline | `drawn`, `drawn-pressed`, `drawn-all34` |

## 1. Where the group stands

- **From 1100 px, chart:** between "What you did" and "What came up". Today's one SVG is cut into two of the same width, with the HTML group between them, so the order on the screen is the order for the keys and a screen reader.
- One scale: names end at 150/988 of the width, the years end 20/988 before the right side. A bar and its job are less than 0.1 px apart.
- The group has its own row of years. It sticks to the top while its rows scroll. For that, `.tl-scroll` is `overflow: visible` from 1100 px.
- **List view, from 1100 px:** the list form, right under the buttons.
- **Under 1100 px:** the list form, before the Chart and List buttons, with a link over it, "Skip to your jobs, year by year". In Chart view both halves of the chart are in one slider under it.

## 2. Which rows

1. First one technology for each dated job that has any. The job that began first goes first. Of its technologies: the one most sources name there, then the most years of use.
2. The places left go to the most years of use. A year counts once, also with two jobs in it.
3. 12 rows wide, 8 in the list form. More jobs than rows: the earliest.
4. They stand by their first year, then by name.
5. "All 34 technologies" opens the others as a second list under the button. The first rows and the button do not move. "Close the list" at its end brings the focus back to the button.

The years of use only sort. The number is never shown, because no source says it.

## 3. The bars

| Shape | Means |
| --- | --- |
| outline | the years of the job it was used in |
| filled | the dates of a project it was used on |
| dashed part | sources differ there, or only the year is on file |
| thick start, dashes that stop | end not on file. It is never drawn to today |
| arrow | still going |
| `?` before it | waits for your yes, or for a choice |
| half square before it | taken in automatically |
| no mark | your yes. The key says so when such a bar is in view |

- One bar for each job. Between two bars nothing is said: not "not used".
- **A bar without a mark that follows a bar in another state within 20 px stands on its own line.** Further away it may share the line (Python). Else the mark before the first would seem to speak for both.
- Every outline is 1 px, also of what still goes on.
- Outline and filled speak for this group only. Jobs and projects above keep their approved shapes.
- **Jobs without an end get the same shape:** a thick start, dashes that stop after 44 px, the name beside it with "end not on file". Today they run to the present year.
- The key names only shapes that are in the window.
- Beside the heading, counted by technology: "Of 34: 9 wait for your yes, 23 taken in automatically, 2 with your yes. 2 more are held, not shown." A technology that waits in one job counts as waiting. A held one is only a number.

## 4. Pointing and pressing

The box, its words and its timing are brief A's. **The box carries the answer to "in which job".** The job also gets an ink outline, but it may have scrolled out of sight.

A press opens today's source panel. It lies over the timeline and the chart keeps its size, so the pressed bar stays where it is.

1. The name, when and from what, how sure: the words of the box.
2. From release (c), what can be done: "Say yes or no, with the rest of Larkspur Maps"; for a dispute "Choose, with ..."; for what was taken in "Undo it, in the list of what was taken in" (brief D's list).
3. Two sources, then Show all 4. Each has its words, with the exact ones marked, its place, and Hold this paper ("Hold this source" for what is no paper). A dispute has one part for each value.
4. Once, at the end: "Is this wrong? Hold the paper, and what was found in it goes from here." For anything that is not a paper (a recording, a repository, a LinkedIn profile, a web page) it says "Hold the source". Brief I draws what holding does.

- **A technology's name** opens "Where you used it". Each line opens that use; "Back to all of TypeScript" leads back to the line.
- **Open in a tray** opens the same panel with the reason and the source. What can be done with the piece is drawn by briefs E and F.
- **Where nobody can answer** there is no link, and a line says why: "This version cannot take your answer yet." or "You cannot answer here: this twin is a copy." A copy has no Hold.
- **Up to 760 px** the panel fills the screen and is a dialog: the rest is `inert`. **Wider,** it goes at once when the focus lands on something of which it covers more than half. The focus stays there; nothing slides. This is for the keys only: a press with the mouse or a finger closes or changes the panel itself. If the window gets narrow while it is open, the focus goes to its title.
- **The pressed bar can lie under the panel,** late ones from 1100 px and most at 800. The head of the panel has its words, and Close and Escape work.

## 5. The list form

Each technology: its name (opens the whole), a thin line of years, and a button for each work. The first line has the years, the second the job: "2009 to 2012", "From your time at Corrigan & Vale Print". A small shape before the line for `?` and taken in. A pill only for a dispute, which is rare and says more: "Which one?", "Sources disagree". The key has no bars here, since the words say it. In Months, from 1100 px, it shows only what was used in that year, as the chart does. Under 1100 px it stands above the buttons and keeps all its years.

## 6. The states and their words

| State | Words |
| --- | --- |
| release (b) | "Sosia found these in your papers. `?` means: not yet, you have not said yes. This version cannot take your answer yet." No number and no "?" in the key |
| undrawn, release (b) | "12 more belong to a job whose years are not on file, so they are not drawn." and Show their names, in place, ten at a time, each with its job |
| before reading | "No source says yet where you used what." and Read a paper, a link to Add. Later: Read my papers |
| after reading, none found | "Your papers name no technology together with a job. That does not mean there was none." |
| error | "Sosia could not read this just now. Nothing was changed." and Try again, then "Trying again" |
| loading | "Opening what you worked with…", after 240 ms |
| copy of GigRadar | "You can look and open, but not answer here: this twin is still a copy of what GigRadar holds." Over the trays: "You cannot give these a date or a job yet." |
| (b) and a copy, instead of "waits for your yes" | "not yet, you have not said yes". Key of a copy: "Not yet: you have not said yes, or your sources differ." |
| one year, in Months | "Stock sheets and Lathe began before 2016. Whether you still used them is not on file. 15 more have no use on file in 2016." Jobs: "Workshop manager began in May 2012. Whether it was still going in 2016 is not on file." Talks: "None of these has a moment on file in 2016." |

In release (b) today's sentence about undated work and its button "28 pieces have no date" stay. In (c) the trays take the place of both, and of the line of undrawn ones.

## 7. What came up in talks

The old name "What came up" becomes **"What came up in talks, not tied to any work"**. A technology with a tie to work leaves it. It is last, its rows are lower (40 instead of 60) and its names smaller. Its ribbons are stronger than today (.65 instead of .5): today's have 2.48 to 1 in light, under the 3 they need. A dot has a ring of paper, so it stands out from its ribbon. Its target is 25 px on the screen; dots nearer than that are one target: "Welding: 2 moments, Feb 2020 and May 2020".

## 8. The trays, release (c)

The heading over them is "Without a date or a job".

| Tray | Holds |
| --- | --- |
| Work without dates | roles, certificates, and technologies whose job has no years: the 12 of release (b) |
| Projects known only from a repository | as approved |
| Moments without a date | moments of talks |
| **Not tied to any work** | technologies, projects, clients and certificates that no source ties to a job. Those that also stand above say so: "Also on your timeline." The tray counts them: "9 of them are also on your timeline." |

Each piece says why it is there: "Came up in 5 talks, never with a job." All are closed at first. Ten rows, then Show all 43. From 20 pieces there is a search; it looks through all of them. Nothing found: "Nothing here by that name. That does not mean you never used it." An empty tray is not there. Only 3 of the 28 moments are drawn here; in the app that tray has its search and Show all like the fourth. Under 1100 px the line beside a tray's name stands in the opened tray. The number on the tray never changes with the search. What waits has the small `?` before its name.

**Two departures from the approved drawing,** for the owner to see: the heading was "On file, but not on the timeline"; the first tray was "Jobs and certificates without dates" and now holds technologies too. The order is the approved one, with the new tray last.

In the drawn timeline the group stands after School and certificates, then the talks, then the trays. So the approved order stays. This answers open point 1 of brief A.

## 9. Months and Days

Only what was used in that year stands there, all of it, with no limit of 12, in the order of rule 4. The line of the window says how many: "2016: 17 of 34 technologies". A bar that goes on outside the year has no end there, and its words keep the full dates. Days works the same way; it is not drawn here.

## 10. Keyboard and screen reader

- Tab goes name, then its bars, row by row. First in the group is a link seen on focus, "Skip what you worked with".
- The group's name is an `h2`, each technology an `h3` that is only its name; when and how sure are its description. The two other groups get an `h2` too.
- Focus goes to the panel's title at every press, also with the panel open. Close and Escape bring it back to the bar; if the bar is gone, to the group's heading.
- All 34, a tray, Months: the focus stays on the button. Show more, Show all: it goes to the first new one.
- Escape in a filled search empties it and does nothing else. The field and its status line stay the same elements while the list changes, or a screen reader hears them anew.
- The same holds for the error, the loading words and the line of the window: change the text, not the element.
- The table for screen readers gets one column, "What you worked with", with all 34. An end not on file is said at the use and in the caption. While nothing was read, the column is not there and the caption says why.
- Targets: 24 px or more for bars and dots, 44 px in lists.

## 11. Movement

No new moment. `row-open`, `source-open` and `timeline-zoom` in `.pHive/brand/motion.yaml` have one line more each. A bar never stretches or shrinks: on the way it would show wrong years. One fade for the jobs and one for the group, on Months, Later, Chart and List. `mo-appear` stands on words, never on a button or its parent, or the focus ring fades in too. "Trying again" comes after 240 ms.

## Contrast, measured

From the page as drawn, and the tokens.

| Pair | Light | Dark | Needed |
| --- | --- | --- | --- |
| Name of a technology | 15.08 | 15.19 | 4.5 |
| Counts, key, second line in a list | 6.62 | 8.58 | 4.5 |
| Outline of a bar | 3.95 | 5.12 | 3 |
| Filled bar | 3.95 | 5.12 | 3 |
| Dashes of a disputed part | 3.95 | 5.12 | 3 |
| Pressed bar | 15.08 | 15.19 | 3 |
| Outline of the job | 15.08 | 15.19 | 3 |
| Heading and names of the talks | 6.62 | 8.58 | 4.5 |
| Ribbon of a talk, at .65 | 3.44 | 5.05 | 3 |
| A dot of a talk on its ring of paper | 15.08 | 15.19 | 3 |
| That ring on the ribbon | 3.44 | 5.05 | 3 |
| Outline of a picked ribbon | 15.08 | 15.19 | 3 |
| Number of a tray | 15.08 | 15.19 | 4.5 |
| Outline of its search field | 3.95 | 5.12 | 3 |
| “Open” in a tray | 7.23 | 8.52 | 4.5 |
| Panel: words | 16.54 | 13.38 | 4.5 |
| Panel: soft words | 7.26 | 7.56 | 4.5 |
| Panel: link to a paper, and its edge | 7.93 | 7.51 | 4.5 |
| Panel: marked words | 12.57 | 11.96 | 4.5 |
| Warning that this is a copy | 16.54 | 13.38 | 4.5 |

## Checks

269 checks, all good, about one minute: the pictures; 320, 761, 1100, 1280 and 1440 wide; text at 200 %; forced colours; axe-core; mouse, keys and focus; and one or more for the findings of both review passes that can be tried in a browser. axe-core left some text undecided where one thing lies on another; the table above covers those pairs.

## What the app must change

For the builder of rt-50:

| Where | Now | Then |
| --- | --- | --- |
| `Timeline.tsx`, the chart | one SVG | two, with the group between them |
| `.tl-scroll` from 1100 px | slides | `overflow: visible`, or the row of years cannot stick |
| `main:has(.source)` on the timeline | the chart shrinks | it keeps its size, the panel lies over it |
| a job without an end | dashed to the present year | a thick start, dashes for 44 px; in a later year a sentence |
| the same job in the list of years and months | in every later one | only where it began, and over the list: "Workshop manager began in May 2012. Whether it was still going after that is not on file." |
| dots of talks | 21 to 23 px, some on each other | 24 px or more on the screen, near ones joined |
| words and shapes in the SVG | keep the app's colours in a contrast theme | `CanvasText`, `Canvas` |
| the bars of use, also pressed or pointed at | would keep the app's ink and paper in a contrast theme | every line `CanvasText`, every open bar `Canvas`, no shadow, the pressed one with an outline in `Highlight` |
| `.tl-chart` up to 760 px | asks for 800 px, but a later rule of 720 px wins, so the fixed names do not stand beside their rows | 800 px |
| `.frame-phone .source` | ends over the bar at the bottom | covers it, as a dialog |
| ribbons | .5 | .65; the picked one with an ink line |
| panel, title | only "Source" | the name and the lines of `explainWords` |
| panel, a second press | focus does not move | it goes to the title |
| Close after a change of scale or view | focus can be lost | to the group's heading |
| words (rt-49) | "waits for your yes" everywhere | one more choice for (b) and a copy: "not yet, you have not said yes" |
| bars of jobs on zoom | jump | fade, as `timeline-zoom` says |
| Earlier, Later, Chart, List | the last zoom plays again | only `timeline-step` |

For rt-05: the trays, and the end of the line of undrawn names.

## Did not run

Frame0 (no `.f0` file); a real screen reader; a real phone; Windows with a real contrast theme; people. Days is not drawn.

## Open points

1. **Does "Taken in automatically" read well as the key to so many half squares?** With 23 of 34 taken in, most bars have one. *Watch it in brief D.*
2. **Text in the SVG does not grow with 200 % text,** as in today's app: jobs, years and the names of talks. Zoom of the browser works. The rows of the group do grow.
3. **Jobs' names are cut in short bars,** as in today's app. Slice 2 ends that.

## Gates

The owner approved the look and gave a standing yes for what the drawing lacks (D8), so the design agent chose at each gate and did not wait.

| Gate | Chosen | Why |
| --- | --- | --- |
| Where to run | in this thread, one step after another (`sequential`) | one topic, nothing to run beside it |
| Before drawing | both constraint passes ran and were followed | asked for with `--include-constraints` |
| 1. Which rendition | `v2`, the only one that stands | the review asked for changes within the same layout |
| 1. List form up to 1099 px | yes | the box needs a wide window, and the slider has no names |
| 1. Trays drawn, not in (b) | yes | D74, D79 |
| 1. New heading over the trays | "Without a date or a job" | the review: pieces that are drawn cannot be "not on the timeline" |
| 2. The brief | signed off, then sent to the design review | it answers 1.1, 1.2, 5 and part 4 |
