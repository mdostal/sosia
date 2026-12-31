# One drawing for the real twin

Story rt-04. One rendition, `v1`. Status: proposed; it waits for `/plugin-hive:design-review` and then for the owner.

It starts from the accepted drawings (`app-look/3-timeline`, `7-record`, `9-settings`, `voice-cards/`) and from the app as it is now. The look is not new. Everybody and everything in it is made up.

**The test:** a stranger sees in ten seconds what this person did, for whom and when. Nobody outside has tried it yet.

## The files

Each drawing is one file that opens from disk, with the real tokens, fonts and logo inside. Add `?theme=dark` or `?motion=reduce`. They are made by `source/build.mjs`; change them in `source/`.

| Drawing | Shows | Address |
| --- | --- | --- |
| `timeline.html` | the timeline, its trays and its states | `?scale=months` or `days`, `?row=0,2,3` (rows open), `?tray=work,repos,moments`, `?own` (the twin holds its records), `?state=empty`, `few` or `many`, `?pick=Senior software developer` |
| `cards.html` | the marks in all three ways | `?way=hand`, `both`, `one` or `marks` (every state of the marks), `?on=1w,1f,2w,2f`, `?earlier` |
| `record.html` | certificates in Record, one open | |
| `settings.html` | Settings in groups, and the button of rt-12 | `?group=records`, `?own=stopped` or `after` |

Pictures: `v1-<what>-<1440 or 390>-<light or dark>.png`. `source/shoot.mjs` makes them and looks for names cut off or covered, small targets, sideways scrolling and faint text.

## 1. The timeline on a wide window

**On top, one sentence that tells the life:** how many employers, since when, and what is still going. It uses only what is on file. "Still going" needs a source that says so. A link after it says how many pieces have no date.

**One row for each employer, newest first.**

- Order: what is still going, then by the last date on file. A job whose end is not on file counts by its start.
- The name stands left, 236 px wide, with its years and what is inside ("3 projects").
- Its roles are bars on the row. Roles that overlap, or whose names need the room, go on lanes below each other.
- One title at two employers is two bars on two rows ("Software developer" in the drawing).
- Freelance is one row. Its bar names the clients: "Web developer, for Dovecote Ferries, Tansy & Rook and Hobnail Bakery". Open the row and each client has its own dates.
- Open a row and its projects stand inside, as thin filled bars.

**A name is never cut.** It goes in its bar if it fits; else to the right; else to the left; else on a line of its own under the bar. A job still going has "still going" on its right, so its name goes in, left or under.

**How dates look**

| On file | Shape | Words |
| --- | --- | --- |
| start and end | a bar with a whole outline | the title |
| still going | a bar that ends in a point at today | "still going" |
| the end is not on file | a thick start, dashed and open after it, always 44 px long | "end not on file" |
| only the year | a dashed box over that whole year | in Months and Days: "some time in 2017, month not on file" |
| a certificate | a filled diamond; school is a square | name and giver |
| a certificate that ran out | an open diamond, on the day it was earned | "ran out Mar 2024" |

The length of an open bar says nothing, so it has the same length at every scale. The key under the chart explains the shapes that are on the screen, and only those.

**Years, Months, Days** work as today, with Earlier and Later. Months and Days show only employers with something in that time; one line names the others. A job whose end is not on file says "began in May 2012. If it was still going in 2017 is not on file."

**What came up** stays as it is, under the work. The ribbons are pale with a line around them, as the half-clear teal of today is under 3 to 1 on paper. A theme without any dated moment is not a row; it is under Moments without a date (finding 11). Adding a theme stays, in the heading's row; it is not drawn.

**Press a bar** and its source opens beside the chart, 340 px, as today. The chart takes the room that is left, at once. Below 1280 px it opens under the chart.

## 2. On file, but not on the timeline

One block under the chart, always there when it has something in it. Three trays, closed at first, each with its number:

1. **Work without dates.** Each piece says why: "Nothing on file says when", "It belongs to two employers, and its dates may mix two jobs. So Sosia uses none of them", or for a certificate "A resume names it without a date". Open shows its source.
2. **Projects known only from a repository.** Not shown on the chart, listed here.
3. **Moments without a date.** The list the timeline has today, under its new name.

On a copy of GigRadar it says once: "You can open every piece here, but not give it a date yet. Your twin is still a copy of what GigRadar holds, and the next copy would undo your change." There is no greyed-out button. Under the trays: "Not in your twin yet: the documents and resumes that GigRadar holds."

When the twin holds its own records, both lines go and each piece gets **Say when**.

Drawn pieces and the three numbers add up to everything on file.

## 3. The timeline on a phone

A list, not a chart. It is also what a window under 1100 px gets.

- Each employer is one block: name, a thin line that shows where in the years it was, its roles with dates in words. An open job is there once.
- The line is only a picture. The dates beside it say the same.
- "3 projects" opens beside the name.
- No zoom and no Chart or List on a phone. A theme opens its own moments by date.
- 2,476 px for the whole page in the drawing. Before, the years alone took 4,975.

## 4. Empty, few, many

- **Empty:** says that nothing has a date yet and that this does not mean nothing happened, offers Add a file and Tell your twin about it, and opens Work without dates by itself.
- **Few:** one employer. The years begin with its first year, so the bar is long and its name is in it.
- **Many:** 14 rows and 40 projects. Rows stay closed; the years stay at the top while the page scrolls. The year labels thin out when they get closer than 46 px.

## 5. The marks on the voice cards

**For work** and **For friends** stand under each version, in the card, after the words "Extra. This version is good:".

| State | Looks like |
| --- | --- |
| not marked | an empty box and the word |
| marked | a tick in the box, a bold word, a thicker outline, a pale ground |
| not saved | the mark goes back, "Not saved. Try again" |

- Saved at once. A second press takes it back to "not said". Both may be on.
- A mark never finishes a card and never moves it.
- No mark means the owner has not said. No text calls it "no".
- Earlier answers has the marks for the version that was picked. Change opens the card with both versions.
- Whom the message is for is now ink and bold (finding 8).

**Hand of cards:** the marks belong to the version in front and go with it.

**Both on one card** (finding 9): both versions are on it, side by side from 761 px, below each other on a phone. The question is "Which one is you?" and the buttons say "Version 1 is me" and "Version 2 is me". This turns two things around, so rt-07 must change them together: a throw to the left now means version 1, and the left and right keys now answer. Nothing has to be shown first any more.

**One card yes or no:** Not me on the left, Sounds like me on the right, Later between them or below.

**On a phone** all of it, marks, answers, Undo and Earlier answers, is above the bar at 390 by 844, and also at 360 wide. Long messages: at most four lines each on Both on one card and seven on the others, then Show all. That state is not drawn.

**The margin on a wide window** says what the marks do, then Earlier answers. So it is never one lonely sentence (finding 4).

## 6. Wide windows: the rule

The page fills the window up to 40 px from the menu and from the right edge. `main` loses its 980 px. Only text to read keeps a measure: 68 characters, about 660 px.

| Window | What happens |
| --- | --- |
| up to 760 | the phone: one column, 16 px at the sides, the bar at the bottom |
| 761 to 1099 | the menu on the left, one column beside it, 40 px margins. The timeline is the list. What stands beside goes under |
| 1100 and more | two columns, or the chart |
| 1280 and more | an opened piece stands beside the list, 340 px; below that it goes under it |

| Screen | From 1100 |
| --- | --- |
| Timeline | names 236 px, the chart takes all the rest, 104 px at its right for "still going" |
| Record | search and tabs over the whole width, tabs on one line; the table takes the rest, the opened piece 340 px beside it from 1280 |
| Settings | groups 220 px on the left, one group at a time, its parts in two columns of at least 400 px |
| Cards | 300 px margin on the right with a 56 px gap; the card is 620 px in the middle of what is left, or all of it for Both on one card |
| Home | two columns with 40 px between. Left, all that is left: Try a question, First steps, How you sound, In it. Right, 380 px: What is missing, Waiting for your yes. Not drawn |

**Settings** (finding 15) has five groups instead of one list of 4 screens: Who thinks; You; Who may see it; Your records; This app. On a phone the groups are the first page and each opens its own. Old addresses to a part must still land on it.

## 7. A certificate in Record

A tab of its own. Columns: Certificate, Given by, Earned, Runs out, Proof, Your yes.

- **Runs out** has four answers: a date, "Ran out" as a mark with its date, "Does not run out" (only when the source says so), "Not on file".
- Ran out is not an error, so it is not red. It is outlined in the plain colour.
- Opened: earned, ran out with "It still counts as earned", number, the skill it shows, its source, and "How fresh Brazing is comes from when you last did it, not from this date".
- Only the year on file: "2017", never a month.

## Words

| Say | Not |
| --- | --- |
| end not on file | now, ongoing, unknown |
| still going | current, present (only with a source) |
| Work without dates, Moments without a date | undated |
| ran out | expired, invalid |
| Extra. This version is good: For work, For friends | professional, casual, tone |
| a copy of what GigRadar holds | mirror, sync |

## Keyboard and screen reader

- **Bars and points are HTML buttons, not drawings in SVG.** Their text can grow, be selected and be checked for contrast.
- The chart is lists: Where you worked is a heading and a list; each employer is a heading with a button that says open or closed.
- A bar reads as one sentence: "Senior software developer, Larkspur Maps, Jun 2014 to Feb 2018". Or "Workshop manager, Thistledown Tools, May 2012, end not on file". A point: "Brazing level 2, Guild of Small Forges, certificate, Mar 2019, ran out Mar 2024, still earned".
- Tab goes row by row: name, roles, then what is inside. Enter opens. Escape closes the source and goes back to the bar. In a ribbon the arrows go from moment to moment, as today.
- Years, grid, key and the phone's thin lines are hidden from screen readers. List shows the same as a table, as today.
- A mark is a button that is pressed or not (`aria-pressed`), not a switch: a switch reads "off", which sounds like no. Its group is named "Version 1 is good: extra, not your answer". On the hand and on One card, W and F mark the version shown. "Saved" is said politely.
- Targets: 44 px on a phone. On a wide window at least 24: moments 24, bars 30, all else 44.
- With forced colours the shapes keep their outlines and the words stand beside them.

## Contrast, worked out from the tokens

| Pair | Light | Dark | Needed |
| --- | --- | --- | --- |
| names in bars (ink on lift) | 16.5 | 13.4 | 4.5 |
| names beside bars (ink on paper) | 15.1 | 15.2 | 4.5 |
| dates (soft on paper) | 6.6 | 8.6 | 4.5 |
| a mark that is on (on-you-field on you-pale) | 14.3 | 11.3 | 4.5 |
| answer buttons (on-you on you) | 9.4 | 9.0 | 4.5 |
| source links (source on paper) | 7.2 | 8.5 | 4.5 |
| not saved (stopped on paper) | 6.9 | 9.7 | 4.5 |
| bar outline (edge on paper) | 4.0 | 5.1 | 3 |
| the box of a mark (edge on lift) | 4.3 | 4.5 | 3 |
| the outline of a mark that is on (ink on you-pale) | 14.4 | 11.5 | 3 |
| ribbon outline (twin-text on twin-field) | 6.9 | 8.1 | 3 |

Lines between rows and years (`line`) are decoration and are fainter. axe-core found no faint text in any of the pictures. It could not decide a few pieces of text on some cards and in Months and Days, where one thing lies on another; the pairs above cover them.

## Movement

In `.pHive/brand/motion.yaml`: two entries are new, `row-open` (what is inside a row or tray fades in, nothing slides) and `card-mark` (the button goes down, nothing else). `timeline-zoom` now says that bars fade in at their new place and are never stretched. `card-swap` says that Both on one card no longer swaps. The settle and the join are not used here.

## What each story takes

| Story | Takes |
| --- | --- |
| rt-05 tray | part 2, closed and open, on a copy. The chart above it may stay as it is until the rows are built |
| rt-06 marks | the four states in part 5; "not said" |
| rt-07 switches | part 5, all three ways, Earlier answers, W and F, and the turned-around throw and keys |
| the timeline of release B | parts 1, 3 and 4 |
| the wide windows of release B | part 6 |
| rt-12 own button | `settings.html?group=records`: before, stopped, after. The lines while it runs look like the list in "stopped", each with a tick when done |
| rt-16 certificates | part 7, the points on the chart, and the undated one in the tray |
| rt-18 career cards | only the words, the date shapes and the opened piece. The card itself is not drawn |

## Open points

1. **The title.** "Your life, and what keeps coming back" does not say "work". *I would keep it: the sentence under it now does that.*
2. **Italic or upright titles.** The accepted drawings have italic ones; the app has upright ones except on the cards. I drew the app. *I would leave it out of these stories.*
3. **Is Freelance one row, or one for each client?** *One row, as drawn. A client with several roles of its own can become a row later.*
4. **Say when** has no form yet. *Draw it with the story that builds it: a year is enough, month and day are extra.*
5. **The card of rt-18** needs its own small drawing before it is built.
6. **Home** has a rule but no picture. *Enough to build from; check it with visual-qa.*
7. **Not tried:** a real screen reader, a real phone, and a stranger with a stopwatch.
