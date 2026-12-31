# UI review of the career plan (ui-designer)

31 December 2026. It judges [career-design-discussion](career-design-discussion.md) against [career-request](career-request.md) (settled, not reopened) and the approved drawing `.pHive/design/real-twin/` (written `D:`). Names in examples are the drawing's made-up ones. Frame0 is not installed here, so layouts are text; the pictures come from the briefs in part 5. No app was run and no twin was opened.

## The draft, as the owner would judge it

The data half answers their complaint: ties between a skill and its work are what was missing. The screen half does not yet. "Build the drawing, after design draws what it lacks" leaves the two things they asked for by name, the hover and what was underneath, to a later step. Changes needed before stories are cut:

| # | What is wrong | Change |
| --- | --- | --- |
| F1 | Part 3 still says "The timeline still looks as today" and "judge after slice 2". D15 and D17 overrule both. | Rewrite "What each release lets the owner see" and questions 1 and 2. |
| F2 | After the reading, one-paper ties wait. Waiting shows one row per suggestion and no screen calls `/api/career-cards`. Slice 1 would hand the owner the thousand clicks of O10. | Put the job card (rt-18) in slice 1, or keep ties and one-source lines out of Waiting and its badge until it exists. I recommend the card. |
| F3 | `under` returns `parts` by kind and one flat list of `sources`. Then no claim can be joined to its own source, and a technology cannot stand under its project. | `parts` is a tree (job, project, its client, technologies, results). Every line carries `state`, its own source numbers (those of the tie, too) and its conflict. |
| F4 | A span has only `confirmed`. The screen must tell five states apart. | `state: yes, auto, waiting, denied, held`; `end: known, ongoing, unknown`; one span per work, never merged over a gap. |
| F5 | "Two dates that cannot both hold" and "one stay with two titles" are conflicts. March against May, and "Sr." against "Senior", would fill the list. | The narrower rule in part 4, used by automatic acceptance too: it may take the part all sources share ("2019"). Otherwise such a line is neither asked nor taken in, and stays stuck. |
| F6 | Nothing says how many skill rows are drawn. A real twin may have hundreds. | The rule in 1.1. |
| F7 | Below the chart stands a sentence with every undated name. The reading makes it longer. | rt-05 (already drawn) goes into slice 1, with one tray more (1.2). |

## 1. The parts the drawing lacks

Every part has these states unless its row says otherwise. **Error:** "Sosia could not read this just now. Nothing was changed." with Try again, in the place of the result. **Loading:** words after 240 ms, no grey blocks. **A copy of GigRadar:** all of it opens, no button that writes, one line says why. **Held:** the mark and a count, never a name or a word of the piece.

### Slice 1

**1.1 "What you worked with": years of use on today's timeline** (O1, O2, D2, D15)
- *See:* a group of its own between "What you did" and "What came up". A row per technology, one bar for each work it was used in. A platform at two early jobs is two bars with nothing between them.
- *Do:* point, focus or press a bar for the explanation (part 2). Press opens today's source panel. "All 34 technologies" opens the rest in place.
- *Which rows:* first one for each dated job that has any, the one with most sources; then the most years of use; 12 at most on a wide window, 8 on a phone. Sorted by first year, the oldest on top, so the beginning of the career is the first thing in the group.
- *One group only.* With a tie to work it stands here and its talks are counted in its explanation. Only what has no work stays under "What came up in talks", smaller and last.

| Years come from | Shape | Words |
| --- | --- | --- |
| dates of a project | thin filled bar (the drawing's project bar) | "Mar 2010 to Aug 2012, on Print orders" |
| the job's years only | the same height, outline only, not filled | "from your time at Corrigan & Vale Print, 2009 to 2012" |
| end not on file | the drawing's thick start, open after it, 44 px | "end not on file" |
| job undated, or several stays and none named | no bar; it goes to the tray in 1.2 | "used at Larkspur Maps, years not on file" |

| State | What stands there |
| --- | --- |
| empty, papers not read | "No source says yet where you used what. Read my papers" (button to 1.3) |
| empty, papers read | "Your papers name no technology together with a job. That does not mean there was none." |
| waiting | the small `?` before the bar, not a pill on each; the group's heading has "9 of 34 wait for your yes" |
| taken in automatically | the half mark (part 3) before the name, once per row |
| conflict | the years all sources share are drawn whole, the disputed part as the dashed year box, with `?` |

- *1440:* inside today's chart, on its years, names on the left in full. *390:* a section in the list, not a chart: name, thin line, then "2009 to 2012 at Corrigan & Vale Print; 2014 to 2018 at Larkspur Maps".

```
What you worked with                          9 of 34 wait for your yes
              2008  2010  2012  2014  2016  2018  2020  2022  2024  today
Press tools         [==========]                                          outline: from the job
Orderbase           [##]  ?[####]                                         filled: dates of the project
TypeScript                          [#########]  [=====================>
All 34 technologies
What came up in talks, not tied to any work
Welding                                              .   . ..
```

**1.2 Trays: what has no place in the years** (rt-05; `D:` part 2)
- The three drawn trays, and a fourth: **"Not tied to any work"**, for technologies and projects no source places. It takes over the wall of names. A project with a known job but no date is not in a tray: it is under its job.
- *Do:* search in it from 20 pieces on; open a piece; in slice 2 "Say where" ties it to a job, on an own twin.
- *States:* no tray when it would be empty; 10 rows and "Show all"; every piece says why it is there; everything drawn plus everything in trays adds up. *1440 and 390:* the drawn tray, one piece to a line, never a run of names.

**1.3 Reading my papers, and which sources are in** (O7, O16, D7)
- *Where:* on Add, under the box for files. While it runs, Home has one line that leads there. Not in Settings: it is a thing to do.
- *See:* sources by kind (resumes, LinkedIn export, your website, certificates, notes, what you said): how many are in, read, not read; kinds that are missing say "not added yet" with Add. Before starting: how many papers, and that their text goes to the owner's Claude. *Do:* start, stop, go on, leave the page. *1440:* sources left, reading right. *390:* the reading first; Stop stays above the bottom bar.

| State | What stands there |
| --- | --- |
| before | "142 papers have not been read for where things belong. Read my papers" |
| running | "Paper 38 of 142: old-resume.pdf", a bar that moves only when a paper is done, "Found so far: 6 jobs, 41 technologies", Stop. Time left only once five papers have been measured |
| stopped, closed or restarted | "Stopped after 38. What was found is kept. Go on" |
| Claude not signed in, limit reached, offline | the cause in words, what is kept, Go on. It never looks like the end |
| some could not be read | done, and "3 could not be read" opens the list with the reason of each |
| finished | one receipt: "214 lines taken in automatically · 5 questions · 180 with one source so far", each a link |
| held; nothing to read | "4 held papers were not read"; "All 142 are read." and no button |
| copy of GigRadar | the list of sources, and why reading waits |

**1.4 Automatic acceptance: switch, log, undo** (O10, O12, O13, D3, D17; rt-28)
- *Switch:* Settings, in "Your records" (today one more section, address `#automatic`, which must still land after the regrouping). On or off; `careful` or `wide`, each with one sentence, the number it would take now and three examples. "Off stops new ones. What was taken in stays; undo it in the list."
- *Log:* a second tab in Waiting: **For you | Taken in automatically** (today's Cards and Rows stay inside For you). By round, inside it by job. A closed job says "Larkspur Maps, 23 lines, at least 2 sources each". Every line opens its sources. Filter by kind. Disputed and held lines are never in it: "3 lines were left for you, because sources disagree".
- *Undo* one line, one job, one round, all. It stays in its place, struck through with "Undone. Take it in again", so undo is itself undoable. All asks once in the page, with the number. Lines the owner has since said yes to stay, and it says how many.
- *First time:* a block on Home: "214 lines were taken in automatically, because your sources agree. None of it counts as your yes. Look · Undo all · Turn off". It goes after one of the three or Close.
- *1440:* rounds and jobs left, the picked job's lines right. *390:* one column; Undo stands under its line, 44 px.

| State | What stands there |
| --- | --- |
| nothing, few, many | "Nothing taken in yet. It starts after your papers are read."; open when under 10 lines; else closed by job, 5 rounds and "Earlier rounds" |
| off | the log stays, with "Off since 3 January. Turn on" |
| undo failed | alert at that line, the line is as before, Try again |

**1.5 The job card in Waiting** (rt-18, F2). One job, its lines, one yes for what is ticked. It is the opened page of part 2 with ticks before its lines, so it is drawn with it. Lines with two sources start ticked, one source unticked, disputed ones have the question instead of a tick. At most 3 cards at a time, then "That is enough for now" and "Next three". *States:* half done (kept), a line changed meanwhile ("This line is new, look again"), saved with Undo, nothing waiting ("Nothing asks for you. 180 lines have one source so far", a plain link).

### Slice 2

| Part | See and do | States besides the common ones | 1440 | 390 |
| --- | --- | --- | --- | --- |
| **2.1 Explanation on the drawn chart** (O5) | point, focus, press: what, when, how sure, from what | waiting, auto, conflict, held: each one line | on top, beside the bar | none; the opened page begins with the same words |
| **2.2 Opened job** (O2, O4, O6) | dates, roles, clients, projects, technologies, results, certificates, sources | *no project:* "No source names a project here"; *no source:* "Only your own word"; *many:* 5 projects, then "All 14" | under its row, full width | under its block, one column |
| **2.3 Opened project, client, technology, certificate** | the same page from the other end; each name leads on, Back returns | *tied to nothing:* "Not tied to any work. Say where" | as 2.2 | as 2.2 |
| **2.4 Record: Jobs, Projects, Technologies** (O6) | columns below; search, "Only not yet", "Only taken in automatically", "One source so far" | *empty filter:* says which filter; *many:* 50 rows, Show more | list 280 px, opened page in the rest; no piece open: the whole table | list of blocks; opened under its block |
| **2.5 Certificates: version, paper, giver** (O3) | Version; "Where it is written" ends with "The certificate itself is not on file" and Add it; group by giver when one has 3 or more | *version unsure:* "Version 4 or 5: which one?"; *no source:* typed by the owner, "your own word" | the drawn table and 320 px piece, one column more | the drawn block, one line more |
| **2.6 Questions outside a job card** (O11) | part 4 | *none:* no block at all; *answered:* receipt and Undo | on Home, right column; in the opened page | Home, first after "Try a question" |
| **2.7 Say where, and "these two are one"** | tie a piece to a job; join two names, with both lists shown before | saved, not saved, undone | a form under its piece, as "Say when" | the same, one column |
| **2.8 Judging what was taken in** (O13) | right, wrong, not sure; skip; come back; "18 of 20 right" | *wrong:* offers Undo and an optional reason; *few:* under 5 lines no round | the hand of cards | the same |

Record columns. Jobs: Employer and title, Years, Projects, Technologies, Sources, Your yes. Projects: Project, For whom, Years, Technologies, Sources, Your yes. Technologies: Name, Years used, Where, Sources, Your yes. "Sources" is a number of *distinct* sources everywhere, never pieces of evidence. The tabs Roles and Employers become Jobs. Slice 3 adds a "Search" block in Settings, "This app" (on, being built, off and why), and a line on Home while the first index is made. The voice adds its file field in "Who thinks". Both fit brief H.

## 2. One idea: a page with its margin

Talk already shows a claim on the left, its numbered note in the margin, and a maroon edge that runs from one to the other (`claim-link`). **An opened job or skill is that same page.** Left: what is claimed. Right: where it is written. Between them one straight edge. Every line ends in small maroon numbers, and the same numbers stand before the sources. The owner learns it once, for chat, timeline, Record and the job card.

```
| Larkspur Maps                                                                     [Close] |
| Sep 2012 to Feb 2018 · 4 sources agree · 9 lines taken in automatically                    |
|--------------------------------------------------------|----------------------------------|
| ROLES                                                  | WHERE IT IS WRITTEN              |
| Senior software developer   Jun 2014 to Feb 2018  1 2  | 1  Your profile on LinkedIn      |
| Software developer          Sep 2012 to May 2014  1 3  |    "Senior software developer…"  |
| WHAT WAS UNDER IT                                      # 2  resume-2018.pdf, page 1       |
| Print orders   2016 to 2017, for Tansy & Rook     2 4 =#    "moved print orders to…"      |
|   used Orderbase 2, TypeScript 2 4                     | 3  old-resume.pdf, page 2        |
|   result: orders printed the same day 4                | 4  Your website, /work           |
| Map tile service   some time at Larkspur Maps     3    |                                  |
| USED THERE, PROJECT NOT NAMED   SQL 1 3 · Press tools 3 | 1 held source, not shown        |
```

(`#` is the maroon edge while "Print orders" is pointed at.) **The opened skill turns it around:** Orderbase; "used in 2 jobs, 2009 to 2012 and 2016 to 2017"; WHERE YOU USED IT, a block per work, oldest first, with its years and "from your time at …"; CERTIFICATES; "Also came up in 13 talks", closed. Same head, same edge, same numbers. A project, a client and a certificate are the same page with fewer blocks.

- The head has always three things in one order: **name; when; how sure**. A conflict comes directly under it, before everything else.
- Numbers belong to the page and start at 1. Three at most on a line, then "+4". Five sources, then "All 11".
- Pressing a number unfolds that source's words in the margin. "Open the paper" there uses today's source panel at the exact line. That ends the two panel patterns: the page opens under its row, the paper comes from the right.
- From 1100 px: text and margin side by side (720 and 392 at 1440). Below 1100, and in the 320 px piece of certificates: one column, sources at the end, and a pressed number opens its source directly under the line.
- On the chart the employer's name opens its row and its page together. A press on a bar inside changes the page to that piece. Rows stay open; there is one page at a time. A name on the page replaces its content, with Back; each page has an address.

**Hover, focus and press say the same.** One function makes the words; the explanation, the accessible description, and the head of the page all use it.

```
Orderbase
2009 to 2012, from your time at Corrigan & Vale Print
2 sources agree · taken in automatically
Press: where it is written
```

- *Pointing:* it appears on top beside the bar, above it if there is no room below. It moves nothing, never covers its own bar, and can be pointed into. The job the years come from gets the thicker outline at once.
- *Keyboard focus:* the same box and outline; Escape hides it and leaves the focus. *Press, Enter, touch:* the page opens; its first three lines are these. A phone has no box and lacks nothing.

| Movement | Here |
| --- | --- |
| `claim-link` | line, number and source belong together, on pointing, focus or tap. Unchanged; a new place |
| `row-open` | a row, a tray, a page under its row, a source's words in the margin, a job in the log |
| `source-open`; `page-change` | the paper itself, from the right (its part "on the timeline" now speaks of the page); another name on the same page |
| `waiting-yes` | the owner's own yes on a job card or a question. **Never for an automatic acceptance** |
| `note-saved`; `add-drop` (its bar) and `own-records` (its lines); the `card-` moments | undone, tied, not saved; reading papers; judging |

*An entry without a new movement:* `explain`: `mo-appear`, quick (160 ms), gone at once, 0 px; the same with less motion, 120 ms.
*One new movement:* **`years-from`**. Trigger: a press on a technology's bar. A thin ink line is let down from the job's bar to the technology's bar, along the years they share; then the page opens. It answers "why these years?" without a word. Class `mo-pin`, clip-path only, `open` (420 ms), `travel`, no settle. **With less motion** the line is there whole and fades in, 120 ms. On pointing there is no line, only the thicker outline, so hover stays at 160 ms and 0 px. Ink, not maroon: maroon says "written here", and a job is not a paper. If the job is out of view, no line; the words name it. Slice 1 does without it.

## 3. The marks

| State | Mark in a pill | Alone, on the chart | Colours |
| --- | --- | --- | --- |
| the owner's yes | none: the word "Yes" in its column. The settled case is the quiet one | nothing | ink |
| **taken in automatically** | a small square, **right half filled, left half open**, and "Taken in" | the square | `twin_text` on `twin_field` (6.9 light, 8.1 dark) |
| waits | `?` "Not yet" (as drawn) | `?` | ink on `you_pale` |
| sources disagree | `?` "Which one?" | `?` | the same: it waits for the owner too |
| a source says no | `✕` "Says no", at that source | not drawn as used | ink on `lift`, `edge` outline. Not the red-brown of errors |
| the owner's no | `✕` "You said no", only under Waiting, with Undo | not on the chart | the same |
| held | dashed pill, "Held" (as today) | count in words | soft, no fill |
| one source so far | **no mark**, plain words | nothing | soft |

- The half square is the brand's join with the owner's half missing: the twin's side is there, yours is not. When the owner says yes, `waiting-yes` puts the halves together. It is information, so the rule "never as decoration" holds.
- In full, and always for a screen reader, it says "Taken in automatically". The key explains it. It is never called confirmed, accepted, agreed or yes; never has a tick; is never mustard. "Your yes" says "Not yet" plus this mark, because it is not one.
- On a page, the head gives the number and each line has the small square, no pill on each line. In chat the square stands beside the note number.

## 4. Conflicts: a handful of questions

**Where:** one block, "Which one is right?", in three places: on the job card in Waiting (slice 1), at the top of the opened page, and on Home one at a time (slice 2). An answer in one closes it in all. No list of conflicts, no page called Conflicts. Waiting's badge counts questions and job cards, never lines.

**What becomes a question.** Only what changes what is seen, one for each stay, with start, end and title in it together:

| Sources say | Then |
| --- | --- |
| Mar 2019 and 2019 | no conflict; the finer one |
| Mar 2019 and May 2019 | not asked. Shown as what they share, "2019"; the page says "the month differs" |
| 2018 and 2019 | asked, inside its job's question |
| "Sr. Developer", "Senior software developer", same stay | names of one job: "also written as". Not asked |
| two clearly different titles, same stay | on the job card: one job or two? |
| two spellings of an employer | "Are these the same?" Asked first, because it settles others |
| a source says no | asked, if anything is drawn from it |

**How it is asked:** both sides beside each other (below each other at 390), each with its value, its distinct sources, their exact words and the paper to open. Neither is preselected; the number is said, not used as an argument. Answers: This one · That one · Something else (a year is enough) · Both, they were two jobs (only for stays) · I don't know · Later. "I don't know" keeps what they share and is not asked again until a new source speaks. Every answer is saved at once and has Undo.

**How many:** the ones that hold back most come first; 3 at a time, then stop. If more than 10 are open: "10 that matter most. The other differences stand at their jobs." They can be found with a filter in Record and never make a badge. After a reading of 100 made-up papers, over 10 questions means the rule is too loose: a test on the rich made-up career must count it.

## 5. Briefs for /plugin-hive:design

**Rules for every brief** (each points here): start from `.pHive/design/real-twin/` and its `source/` build; tokens, type and marks from `.pHive/brand/`; nothing in the approved drawing changes unless named. Add new moments to `motion.yaml` first. Draw light and dark at 390 and 1440 and check 320, 1100 and 1280. Draw every state listed in this review. Made-up names of the drawing only. HTML buttons, not SVG shapes (in B today's SVG jobs stay and the new rows are HTML on the same years); 44 px targets (24 for bars on a wide window); full use with keys; less motion shown. Then `/plugin-hive:design-review`. No second yes is awaited (D8).

```
# A. Marks and explanation (slice 1, first)
/plugin-hive:design "design the component set for how sure and why: the mark Taken in automatically (square, right half filled) beside Not yet, Which one?, Says no, You said no and Held, as pill and alone at 16 px; and the explanation box with four lines (name; when and from what; how sure; what a press does) for a role, project, technology, certificate and talk moment, on pointing and on focus, near each window edge. Add explain and years-from to motion.yaml with their reduced forms. Follow parts 2, 3 and 5 of .pHive/epics/real-twin/docs/career-ui-review.md" --topic career-marks --include-constraints
# B. Years of use on today's timeline (slice 1)
/plugin-hive:design "design the group What you worked with inside TODAY's timeline (web/src/screens/Timeline.tsx, not the drawn rows): bars per work, filled or outline, the row rule, the quieter group for talks only, and the trays of real-twin with a fourth, Not tied to any work. States: 34 technologies over 17 years with one platform at two early jobs; few; empty before and after reading; most ties waiting; disputed years; error. Show also how the same rows sit in the drawn timeline, so slice 2 keeps them. Follow 1.1, 1.2 and 5 of career-ui-review.md in .pHive/epics/real-twin/docs" --topic career-years --include-constraints
# C. Reading my papers (slice 1)
/plugin-hive:design "design the flow Read my papers on Add, with the list of which sources are in and which are not, and its line on Home. All ten states of 1.3 in .pHive/epics/real-twin/docs/career-ui-review.md: before, running, stopped, Claude not reachable, some unreadable, finished with its receipt, held, nothing to read, copy of GigRadar, missing kinds. Follow part 5 there" --topic career-reading
# D. Automatic acceptance (slice 1, PANT-4793)
/plugin-hive:design "design automatic acceptance: the switch with careful and wide in Settings, the tab Taken in automatically in Waiting by round and job, undo and take in again for a line, a job, a round and all, and the first notice on Home. On by default. States of 1.4 in .pHive/epics/real-twin/docs/career-ui-review.md, with 214 lines in 3 rounds, few, none, off, undo failed, some since confirmed by the owner. Follow parts 3 and 5 there" --topic career-automatic
# E. The page with its margin (drawn in slice 1 for F, built whole in slice 2)
/plugin-hive:design "design one opened page for a job, project, client, technology and certificate: claims left, numbered sources right, the maroon edge between a claim and its source; under its row on the drawn timeline, in one column at 390 and in 320 px. Show pointing at a line, a source unfolded, another name followed with Back, years-from after a press on a technology. States: full (14 projects, 11 sources), few, nothing under it, own word only, waiting, taken in, a source that says no, held, conflict on top, error. Follow parts 2, 3 and 5 of .pHive/epics/real-twin/docs/career-ui-review.md" --topic career-page --include-constraints
# F. Job card and questions (card in slice 1, the rest in slice 2; after E)
/plugin-hive:design "design the job card in Waiting as the page of career-page with ticks, and the block Which one is right? on that card, on an opened page and on Home. Questions: two years, one or two jobs, two spellings of an employer, a source that says no, an unsure certificate version. States: both sides with sources, something else, I don't know, later, saved with undo, not saved, half done, line changed, three done, nothing to ask. Follow 1.5, 4 and 5 of .pHive/epics/real-twin/docs/career-ui-review.md" --topic career-questions --include-constraints
# G. Record (slice 2; after E)
/plugin-hive:design "design Record for Jobs, Projects and Technologies with the columns of career-ui-review.md, the list beside the opened page of career-page from 1280, blocks below 1100, the filters Only not yet, Only taken in automatically and One source so far; and Certificates with Version, The certificate itself is not on file, and groups by giver. States: 60 jobs and projects, few, empty, empty filter, nothing found, error. Follow 2.3 to 2.5 and 5 of .pHive/epics/real-twin/docs/career-ui-review.md" --topic career-record
# H. The small forms, judging, and the rest of Settings (slice 2, layers for slice 3)
/plugin-hive:design "design Say where and These two are one as forms under a piece like Say when; judging what was taken in as a hand of cards (right, wrong, not sure, later, reason, 18 of 20 right); and the Settings groups You, Who may see it and This app with a Search block that is on, being built or off with why. Follow 2.7, 2.8 and 5 of .pHive/epics/real-twin/docs/career-ui-review.md" --topic career-forms
```

| Story or topic | Cannot start its screen before |
| --- | --- |
| links, agreement, upgrade, spans, `under`, conflicts, LinkedIn, website, rich made-up career, rt-27 | nothing. `under` and spans take F3 and F4 first |
| rt-05 tray | nothing for the three drawn trays; B for the fourth |
| slice 1: years on today's timeline; reading in the window | A, B; C |
| rt-28 (PANT-4793) switch, log, undo | A, D. Its judging: H |
| rt-18 job card on the screen | A, E, F |
| slice 2: employer rows as approved (`D:` parts 1, 3, 4); hover and opened job on them | nothing; A, E |
| slice 2, Record; rt-16's version and paper | A, E, G |
| slice 2, questions on Home; joining names; Say where | F; H |
| rt-12 own button; PANT-4635 Settings groups and slice 3 layers in Settings | nothing (drawn); H |

Order: A; then B, C, D and E at the same time; then F and G; then H. The rich made-up career is needed to judge the built screens, not to draw them.

## 6. Leave out

- A mark on every settled line, a percentage of certainty, stars, coloured proof scales. Words and the number of sources are enough.
- Skill levels, years added up ("8 years of …") or a skill's bar across a gap. Nobody said that. A label on empty years (a gap is not a finding), and a vendor row on the timeline: the giver groups certificates in Record only.
- Clients, results and technologies as extra bars in a closed row. The chart shows when; the page shows what.
- A page for conflicts, a badge for one-source lines, "accept all" on Waiting. Filters, zoom by wheel, dragging and a small overview map on the timeline. Zoom stays Years, Months, Days.
- Movement when a line is taken in automatically, and a graph drawing of a job: the Map exists, the page answers it in words.
- In slice 1: the drawn employer rows, `years-from`, judging, Record views. D15 fixed that line.

## Not checked

Whether a stranger tells the half square from Held (at 16 px, at 200 %, in grey, with forced colours), the limits of 12, 8, 3 and 10, and the time a stranger needs are proposals. The drawings and the rich made-up career must test them. Contrast numbers come from the approved brief; new pairs need measuring.

**REVIEW: ui-designer. VERDICT: flag** (F1 to F7). **SCALE_CALL: pre-exec** (`ui:major`): eight screen groups are not drawn. Four are needed for slice 1, six with the job card. Only screen stories wait; every data story can start now.
