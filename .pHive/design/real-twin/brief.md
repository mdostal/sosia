# One drawing for the real twin

Story rt-04. One rendition, `v2`: version 1 with everything fixed that the design review of 2026-12-30 found (`.pHive/audits/design-review/2026-12-30T222141/report.md`). Status: proposed; it waits for the owner.

It starts from the accepted drawings (`app-look/3-timeline`, `7-record`, `9-settings`, `voice-cards/`) and from the app as it is now. The look is not new. Everybody and everything in it is made up.

**The test:** a stranger sees in ten seconds what this person did, for whom and when. Three fresh readers (models) read version 1 rightly. No person with a stopwatch has tried it, so ten seconds is not shown.

## The files

Each drawing is one file that opens from disk, with the real tokens, fonts and logo inside. Add `?theme=dark` or `?motion=reduce`. Everything drawn can be pressed. They are made by `source/build.mjs`; change them in `source/`.

| Drawing | Shows | Address |
| --- | --- | --- |
| `timeline.html` | the timeline, its list, its trays and its states | `?scale=months` or `days` with `&year=2022`, `?show=list` (with `&row=t0` a theme open), `?row=Bramble,Lark` (rows open), `?pick=j3r1` (a source open), `?tray=work,repos,moments`, `?own` (the twin holds its records), `?own&tray=work&say=u1` (Say when), `?state=empty`, `school`, `few` or `many` |
| `cards.html` | the ticks in all three ways | `?way=hand`, `both`, `one` or `marks` (every state), `?on=1w,1f,2w,2f`, `?news=bad` (not saved), `?long` and `&all=1` (a long message, opened), `?earlier` |
| `record.html` | certificates in Record, one open | |
| `settings.html` | Settings in groups, and the button of rt-12 | `?group=records`, `&own=running`, `stopped` or `after` |
| `home.html` | Home by the rule of part 6 | `?own` for a twin that holds its own records, without it a copy |

Pictures: `v2-<what>-<1440 or 390, Record also 1000>-<light or dark>.png`. `source/shoot.mjs` makes them and looks for names cut off or covered, small targets, sideways scrolling, answers under the phone's bar and faint text. `WIDTHS=320,1100` takes other widths, `SPACING=1` the wider text spacing of WCAG 1.4.12.

## 1. The timeline on a wide window

**On top, one sentence that tells the life:** "5 employers with dates since 2009, and freelance. Still going: ..." It uses only what is on file. "Still going" needs a source that says so. Its link, "5 jobs and certificates have no date", opens that tray and goes there.

**Under it, one row of buttons that never moves:** Chart or List, then Years, Months, Days, and at the right Earlier, the year, Later. In Years the last two leave their room empty. The bold word keeps its width, so no button shifts.

**One row for each employer.**

- **The order: what is still going comes first, then the newest start.** The app sorts this way. A row starts with the first role there. Sort in code, and test it. Here: Hollowbrook, Bramblewick, Freelance, Larkspur, Thistledown, Corrigan & Vale. (Hollowbrook, since 2021, stands above Bramblewick, since 2018, by the second half of the rule.)
- The name stands left, 264 px wide. Under it one line: its years and what is inside ("Mar 2018, still going · 3 projects").
- Its roles are bars on the row, the newest start first. They go on lanes below each other when the bars or their names would meet.
- Where an employer has more than one role, each role has its dates after its name. Otherwise the dates are on the left already.
- One title at two employers is two bars on two rows, each with its own id and its own source.
- Freelance is one row, and is not counted as an employer. Its bar names the clients. In Months and Days it names only those of that time, and none if there were none.
- Open a row and its projects or clients stand inside, as thin bars.

**A name is never cut.** It goes in its bar if it fits. If not, it goes under the bar, always from the bar's left edge, on two lines if it must. The name of a certificate stands beside its point; if there is no room, under it, and moved to the left as far as needed. Measure names in their real style, so larger type and wider spacing are counted.

**How dates look**

| On file | Shape | Words |
| --- | --- | --- |
| start and end | a bar with a whole outline | the title |
| still going | a bar that ends in a point at today | "still going" under the employer; in an earlier year also after the title |
| it goes on outside this view | that side of the bar has no edge and runs over the line of the view | in the key |
| the end is not on file | a thick start, dashed and open after it, always 44 px long | "end not on file" |
| only the year | a dashed box over that whole year | in Months and Days: "some time in 2017, month not on file" |
| a project or a client | a thin filled bar | the name; spoken with "project" or "client" |
| a certificate; school | a filled diamond; a square | name, giver and date |
| a certificate that ran out | an open diamond, on the day it was earned | "ran out Mar 2024" |
| **it waits for your yes** | the brand's mark **? Not yet** beside the name | on the chart, the list, the phone, the tray, the source and Record |

The length of an open bar says nothing, so it is the same at every scale. The key explains the shapes that are on the screen, and only those.

**Months and Days** show only what falls in that time. One line counts the rest: "3 employers not in this view", or "2 employers and freelance not in this view". A job whose end is not on file, in a time after its start: "Workshop manager began in May 2012. Whether it was still going in 2017 is not on file." Before its start it is not there.

**What came up:** ribbons of 30 px, only around moments that have a date. No line where nothing has a date: that would read as "never". Dots closer than 24 px are one target, and the arrows step through every moment. A theme without any dated moment is not a row; it is under Moments without a date (finding 11).

**Press a bar, a point or a dot** and its source opens directly under its row, at every width. The pressed row and all above it stay, and the chart keeps its size. The focus goes to its title; Close and Escape take it back. What it says is read from the record: when, where it is written, your yes.

**List** shows the same as tables: Where you worked, School and certificates, What came up. Same order, same sources under their rows. A theme opens its dated moments, the newest first, as on the phone. "Not on file" stands wherever nothing is on file. A list has no scale, so those buttons are away and their room is kept.

## 2. On file, but not on the timeline

One block under the chart, there when it has something in it. Three trays, closed at first, each with its number:

1. **Jobs and certificates without dates.** The name fits what is in it ("Jobs without dates"). Each piece says why. Open shows its source.
2. **Projects known only from a repository.** Not shown above. One with only a start says "began 2020, end not on file".
3. **Moments without a date.**

On a copy of GigRadar the first tray says, once it is open: "You can open these, but not give them a date yet. Your twin is still a copy of what GigRadar holds, and the next copy would undo it." No greyed-out button. Under the trays: "Some documents and resumes that GigRadar holds are not in your twin yet."

**Say when** stands beside each piece once the twin holds its own records; both lines above are then gone. It opens under its piece:

- It began: a year, and the month if you know it.
- It ended: in a year I know, It is still going, or I don't know when it ended.
- A certificate asks only when you earned it.
- Put it on the timeline; I don't know when it was; Cancel.

A year is enough. What is left open stays "not on file" and is never filled in. "I don't know when it was" changes nothing: the piece stays in the tray. "It is still going" is the owner's own word, and so it is a source.

## 3. The timeline on a phone

A list, not a chart. It is also what a window under 1100 px gets.

- Each employer is one block: name, a thin line that shows where in the years it was, its roles with dates in words.
- The line uses the chart's shapes: whole, a point at today, a thick start with a dashed box when the end is not on file, a dashed box for a year only. Roles at the same time are on two lines. It is only a picture; the words beside it say the same.
- Press a role, a project, a certificate or a moment: its source opens under it.
- "3 projects" opens beside the name. A theme opens its dated moments.
- No zoom and no Chart or List on a phone.

| Page height | Version 1 | Version 2 |
| --- | --- | --- |
| at 1440 | 1,505 | 1,334 |
| at 390 | 2,476 | 2,115 |

## 4. Empty, few, many

- **No job with a date:** says so, says that it does not mean nothing happened, offers Add a file and Tell your twin about it, and opens the tray by itself. Certificates with a date stay below it, with their years; the box then leaves out "so there are no years to draw".
- **Few:** one employer. The years begin with its first year.
- **Many:** 14 rows and 40 projects. Rows stay closed; the years stay at the top while the page scrolls. The year labels thin out when they get closer than 46 px.

## 5. The ticks on the voice cards

**For work** and **For friends** stand under each version, in the card, after "Optional. This version is good:". In the card, at every width: **"No tick means you have not said."**

| State | Looks like |
| --- | --- |
| not ticked | an empty box and the word |
| ticked | a tick in the box, a bold word, a thicker outline. The ground stays plain: pale mustard is the look of "not yet" |
| saved | "Mark saved" beside Undo |
| not saved | the tick goes back. An alert: "Not saved: For work, version 1, card 3. Try again" |

- A tick is saved at once. It never finishes a card and never moves anything.
- **Undo takes back the last answer, never a tick.** A tick is taken back by pressing it again, to "not said".
- One place for messages is always on the page, beside Undo. On a phone an alert takes the line below, where there is nothing it could push.
- On a phone Earlier answers is a page of its own: the answers first, then what the ticks do.
- Earlier answers has the ticks for the version that was picked; each group is named with whom the message was for. Change opens the card with both versions.

**The keys and throws**

| | Hand of cards | Both on one card | One card |
| --- | --- | --- | --- |
| left | the other version | version 1 is me | not me |
| right | the other version | version 2 is me | sounds like me |
| up | this one is me | nothing | nothing |
| **down** | **Later** | **Later** | **Later** |

Later moves the same way in all three (`card-later`). **The arrows, W and F work only while the focus is in the card** (WCAG 2.1.4); today the app listens on the whole window. On Both on one card W and F do nothing, as two versions are shown.

**A long message** gets as many lines as the window has room for while the answers, Undo and the line of keys stay in sight. At least 6 on a wide window and 5 on a phone; on Both on one card at least 4 and 3. If more is left, Show all stands beside or under it.

- Show all is instant. The message keeps its number of lines and scrolls inside the card, so the answers stay in their place.
- While it scrolls, a thin bar beside it shows how much there is and where you are. While more lies below, the last line fades. At the end the fade is gone.

**Hand of cards:** the ticks belong to the version in front and go with it. With less motion the back card lies straight.

**Both on one card** (finding 9): both versions are on it, side by side from 761 px, below each other on a phone. The question is "Which one is you?" and the buttons say "Version 1 is me" and "Version 2 is me". This turns two things around, so rt-07 must change them together: a throw to the left now means version 1, and the left and right keys now answer. Nothing has to be shown first any more.

**One card yes or no:** Not me on the left, Sounds like me on the right, Later between them or below.

**On a phone** all of it, ticks, answers, Undo and Earlier answers, is above the bar at 390 by 844, and also at 360 wide.

**The margin on a wide window** says what the ticks do, then Earlier answers. So it is never one lonely sentence (finding 4).

## 6. Wide windows: the rule

The page fills the window up to 40 px from the menu and from the right edge. `main` loses its 980 px. Only text to read keeps a measure: 68 characters, about 660 px.

| Window | What happens |
| --- | --- |
| up to 760 | the phone: one column, 16 px at the sides, the bar at the bottom |
| 761 to 1099 | the menu on the left, one column beside it, 40 px margins. The timeline is the list. Record is stacked, each certificate a block as on the phone. What stands beside goes under |
| 1100 and more | two columns, or the chart |
| 1280 and more | in Record an opened piece stands beside the table, 320 px; below that it goes under it. On the timeline a source is always under its row |

| Screen | From 1100 |
| --- | --- |
| Timeline | names 264 px, the chart takes all the rest, 56 px at its right for "today" and the ends of names |
| Record | search and tabs over the whole width, tabs on one line; the table takes the rest, the opened piece 320 px beside it from 1280 |
| Settings | groups 220 px on the left, one group at a time, its parts in two columns of at least 400 px |
| Cards | 300 px margin on the right with a 56 px gap; the card is 620 px in the middle of what is left, or all of it for Both on one card |
| Home | two columns with 40 px between. Left, all that is left: Try a question, First steps, How you sound, In it. Right, 380 px: What is missing, Waiting for your yes. On a phone the same parts below each other, in this order. On a copy there is no Yes or No |

**Settings** (finding 15) has five groups instead of one list of 4 screens: Who thinks; You; Who may see it; Your records; This app. On a phone the groups are the first page and each opens its own. Old addresses to a part must still land on it.

## 7. A certificate in Record

A tab of its own. Columns: Certificate, Given by, Earned, Runs out, Proof, Your yes.

- **Runs out** has four answers: a date, "Ran out" as a mark, with the open diamond of the timeline before the word, and its date, "Does not run out" (only when the source says so), "Not on file".
- Ran out is not an error, so it is not red. It is outlined in the plain colour.
- Opened: earned, ran out with "It still counts as earned", number, the skill it shows, its source, and "How fresh Brazing is comes from when you last did it, not from this date".
- Only the year on file: "2017", never a month.
- Your yes: "Yes", or the mark **? Not yet**, the same as on the timeline.

## Words

| Say | Not |
| --- | --- |
| end not on file | now, ongoing, unknown |
| still going | current, present (only with a source) |
| Jobs and certificates without dates, Moments without a date | undated, pieces |
| not yet | unconfirmed, no |
| ran out | expired, invalid |
| Optional. This version is good: For work, For friends | professional, casual, tone |
| a copy of what GigRadar holds | mirror, sync |

## Keyboard and screen reader

- **Bars and points are HTML buttons, not drawings in SVG.** Their text can grow, be selected and be checked for contrast.
- The chart is lists: Where you worked is a heading and a list; each employer is a heading, with a button that says open or closed if there is something inside.
- A bar reads as one sentence: "Senior software developer, Larkspur Maps, Jun 2014 to Feb 2018". Or "Workshop manager, Thistledown Tools, May 2012, end not on file". A point: "Brazing level 2, Guild of Small Forges, certificate, Mar 2019, ran out Mar 2024, still earned".
- Tab goes row by row: name, roles, then what is inside. Enter opens. Escape closes the source and goes back to the bar. Every bar, point and dot says open or closed (`aria-expanded`). In a ribbon the arrows go from moment to moment, and the focus stays on the ribbon.
- Years, grid, key and the phone's thin lines are hidden from screen readers. List shows the same as a table, as today.
- A mark is a button that is pressed or not (`aria-pressed`), not a switch: a switch reads "off", which sounds like no. Its group is named "Version 1 is good: optional, not your answer". "Mark saved" is said politely, "Not saved" at once.
- Targets: 44 px on a phone. On a wide window the bars, points, moments and links in tables may be smaller, never under 24 (the owner's yes, 30 December 2026). Buttons are 44 everywhere.
- No sideways scrolling at 320 px, nor with wider text spacing. At 320 the five dots beside "Card 3 of 5" are away.
- A name reached with Tab is never under the years at the top (`scroll-margin-top`).
- With forced colours the shapes keep their outlines and the words stand beside them.

## Contrast, worked out from the tokens

| Pair | Light | Dark | Needed |
| --- | --- | --- | --- |
| names in bars (ink on lift) | 16.5 | 13.4 | 4.5 |
| names beside bars (ink on paper) | 15.1 | 15.2 | 4.5 |
| dates (soft on paper) | 6.6 | 8.6 | 4.5 |
| Not yet (ink on you-pale) | 14.4 | 11.5 | 4.5 |
| a tick that is on (ink on lift) | 16.5 | 13.4 | 4.5 |
| answer buttons (on-you on you) | 9.4 | 9.0 | 4.5 |
| source links (source on paper) | 7.2 | 8.5 | 4.5 |
| not saved (stopped on paper) | 6.9 | 9.7 | 4.5 |
| bar outline (edge on paper) | 4.0 | 5.1 | 3 |
| the box of a mark (edge on lift) | 4.3 | 4.5 | 3 |
| ribbon outline (twin-text on twin-field) | 6.9 | 8.1 | 3 |

Lines between rows and years (`line`) are fainter. No date must be read from them: every date is written. axe-core found no faint text in any of the pictures. It could not decide a few pieces of text on some cards and in Months and Days, where one thing lies on another; the pairs above cover them.

## Movement

All of it is in `.pHive/brand/motion.yaml`, each with its reduced form. New: `row-open`, `timeline-step` (Earlier, Later, Chart, List), `card-mark`, `note-saved`, `show-all` (none), `own-records` (one line for each check, no spinner). Changed: `source-open` (on the timeline it opens under its row), `timeline-zoom` (ribbons slow, bars quick), `card-later` (down in all three ways), `card-swap`. Only the thing just opened fades; nothing plays again on a redraw, a new window size or on loading. The settle and the join are not used here.

## What each story takes

| Story | Takes |
| --- | --- |
| rt-05 tray | part 2, closed and open, on a copy. The chart above it may stay as it is until the rows are built |
| rt-06 marks | the states in part 5; "not said" |
| rt-07 switches | part 5, all three ways, Earlier answers, the table of keys and throws, keys only inside the card |
| the timeline of release B | parts 1, 3 and 4 |
| the wide windows of release B | part 6, with `home.html` |
| Say when | the form in part 2 |
| rt-12 own button | `settings.html?group=records`: before, running, stopped, after |
| rt-16 certificates | part 7, the points on the chart, and the undated one in the tray |
| rt-18 career cards | only the words, the date shapes and the opened piece. The card itself is not drawn |

## Decided on 30 December 2026

The title stays. Freelance is one row. Down means Later everywhere. 24 px is enough on wide windows for what stands in the chart. A source opens under its row. "Optional", not "Extra". Chart and List stay a choice of two.

## Open points

1. **Italic or upright titles.** The accepted drawings have italic ones; the app has upright ones except on the cards. I drew the app. *I would leave it out of these stories.*
2. **The card of rt-18** needs its own small drawing before it is built.
3. **Three groups of Settings** (You, Who may see it, This app) are named but not drawn. *They hold what is there today.*
4. **Adding a theme** stays as it is today; it is not drawn.
5. **Not tried:** a real screen reader, a real phone, and a stranger with a stopwatch.
