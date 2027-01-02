## Work Report: Visual QA — slice 2 (timeline, record, pages, marks, questions, judging, reading, hold)

Checked at commit `b0c398ab` on 2027-01-02, made-up twins only, at 1440 and 390 in light and dark, with looks at 320, 1100 and text at 200 %. Home's layout and Settings were left out as asked. Differences the pull requests name on purpose are not counted.

**Verdict: fidelity-needs-revision.** 2 blocking, 13 significant, 11 cosmetic. Contrast and motion measure clean; the faults are in what the screens say and how often they say it.

Paths are from the repo root. Drawings are under `.pHive/design/`, each with `v2-` in front and the width and theme behind. Findings are in the order the owner would notice them, inside each severity.

## Findings

### Blocking

1. `web/src/parts/Page.tsx:1424` (also 1186, 1261), `web/src/parts/head-words.ts:563` — After "Say where", the owner's own word is listed as a source called "Paper", with "Open the paper", and the head says "2 sources agree". It is still so after a reload. Sosia must not count the owner as a paper. Drawing: `career-questions/page-saved`, `career-page/own`, and `career-page/brief.md:112` ("Only your own word"; no number). [blocking]
   - Proposal: name this source "Your own word", drop "Open the paper", and leave it out of the count of sources that agree.
   - Picture: ![Own word shown as Paper](where-paper.png)
2. `web/src/screens/Record.tsx:542`, `web/src/route.ts:52`, `web/src/parts/SourcePanel.tsx:354` — One thing has two different pages. Pressing a row opens the drawn page. A link from Waiting, Home, Map, Who may see or Public (`#/record?open=`) opens the old "Source" panel: "document: sosia:document/1#line=2", dates like "2014-03", no "Where you used it". Drawing: `career-page/technology`, `career-page/source`. [blocking]
   - Proposal: let `#/record?open=` open the drawn page, and retire the old panel for facts.
   - Picture: ![The old Source panel](old-panel.png)

### Significant

3. `web/src/screens/Timeline.tsx:2260` and `:2550` — At rest the Timeline names no project. The wide row says only "14 projects"; the phone row drops even that number. The owner asked for each job with its projects, technologies and sources at once. That wide rows do not unfold is named in #297; the missing number on the phone is not. Drawing: `career-years/full` (390: "14 projects"). [significant]
   - Proposal: put the number back on the phone, and name the first two or three projects under each job at both widths.
4. `web/src/screens/Record.tsx:166` — Jobs has one row per role, so the same employer stands there twice, and pressing "Larkspur Maps" opens a page titled "Senior software developer". Drawing: `career-record/jobs-full` (one row per employer, "3 roles"). [significant]
   - Proposal: one row per employer with its number of roles, opening the employer's page.
5. `web/src/screens/Record.tsx` (technology row, years cell) — The row says years "Not on file" while the page beside it says "Used in 1 job, Sep 2012 to Feb 2018". It stays so after a reload. Visible in the picture under finding 1. Drawing: `career-record/tech-open`. [significant]
   - Proposal: take the row's years from the same place as the page's head.
6. `web/src/parts/Page.tsx:1287` with `web/src/app.css:6129-6264`; `web/src/parts/YearsOfUse.tsx:773` — Technologies of one job make a wall. In an opened job each takes a full-width line; on the Timeline twelve bars are identical, and on the phone "2014 to 2018, From your time at Larkspur Maps" comes 8 times. An opened job makes the phone page 5,804 px. Drawing: `career-page/full` (names set in a line, two lines in all). [significant]
   - Proposal: set the technologies in a line as drawn, and group those with the same job and years into one bar.
   - Picture: ![One line per technology](job-tech-wall.png)
7. `web/src/parts/ReadPapers.tsx:734` and `:742`, `:1471` — With a model on this computer the card says "Nothing is sent off this computer", then "4 papers will be sent", "not sent" and "Will be sent". For the one thing the owner must trust, the words contradict. Drawing: `career-reading/before`, `career-reading/list-goes`. [significant]
   - Proposal: when the model is here, say "4 papers will be read" and "held, not read".
   - Picture: ![Will be sent](reading-sent.png)
8. `web/src/App.tsx:94-113`, `web/src/parts/Frame.tsx:87` — The count of what waits is missing. The wide side menu never shows one (the drawings do). On the phone "More" shows none while 10 or 130 card lines wait, because card lines are not counted. Drawing: side menu in `career-years/full`. [significant]
   - Proposal: count card lines too, and show the same number in both menus.
9. `web/src/screens/Timeline.tsx:2073`, `:2687`, `:2772`, `:2848` — "What came up" shows five empty rows, then "Pick a moment… Pick a theme…" and "Add a theme" with nothing to pick. Drawing: `career-years/full`, `career-years/few`. [significant]
   - Proposal: leave out themes without a dated moment, and the whole part when none is left.
   - Picture: ![Empty theme rows](timeline-empty-rows.png)
10. `web/src/screens/Record.tsx:1712`, `src/evidence-held.ts:11` — The Held tab has more than 30 identical boxes, "Held · Held: its paper is held. document · 2026-07-01". Drawing: none for this tab; the rule is the owner's "nothing like a wall". [significant]
    - Proposal: one line per held paper with the number of passages it holds back.
    - Picture: ![Held tab](held-wall.png)
11. `web/src/screens/Waiting.tsx:979` and its cards — A card's list counts lines, not papers: "3 sources" above "Sources (6)", and "2 sources" above "Sources (260)" with one file repeated. Cards also lack the drawn head with years, roles and counts. The 130-line card is 11,767 px on the phone (8,592 at 1440), all in one project, not folded. The website link form, with its token field, stands under every Waiting list. The employer twice and the length were known. Drawing: `career-page/card`, `career-page/card-130`. [significant]
    - Proposal: list each paper once, fold after the first ten lines, and move the website form to Settings.
12. `web/src/parts/AutoLog.tsx:977` and `:1300`, `web/src/app.css:7783` — In the Automatic log, filters and job names are in Arial, and dates read "2027-01-02" (`:805`, `:946`, `:1096`). On the phone Undo takes its own line, about 152 px per line, so 56 lines make 9,038 px. Drawing: `career-automatic/log-full` ("3 January 2027"). [significant]
    - Proposal: `font: inherit` on both buttons, written-out dates, and Undo at the end of the line.
    - Picture: ![Arial and raw dates](log-arial.png)
13. `web/src/screens/Timeline.tsx:933`, `web/src/parts/states.ts:154` — In a copy of GigRadar the Timeline still has the old box "GigRadar owns this" plus two more notices. Record has the one calm banner with "Make it my own". Drawing: `career-years/copy`. [significant]
    - Proposal: use Record's banner on the Timeline and drop the other notices.
14. `web/src/app.css:6555` and `.pg-line` at 6129 — On the phone an opened page breaks dates in the middle ("Jun 2014 to / Feb 2018") and puts the state and source number on a row of their own, about 105 px per line. Drawing: `career-page/full` at 390. [significant]
    - Proposal: keep a date range whole, and set state and number right of the name.
15. `web/src/app.css:181-183` — Hint text in empty fields has no colour of its own, so the browser's grey (`rgb(117,117,117)`) is used: about 3.4:1 on the dark field, below 4.5:1. In light it is about 4.6:1. Automatic checks do not test this. [significant]
    - Proposal: a general `::placeholder { color: var(--soft); opacity: 1 }`, as `app.css:8333` already does for one form.

### Cosmetic

16. `web/src/parts/ReadPapers.tsx:782-793` — The end shows "0 lines taken in automatically" and "0 open questions waiting for you"; the brief says never "0 lines". Drawing: `career-reading/done`. Proposal: leave out what is zero. [cosmetic]
17. `web/src/screens/Timeline.tsx:2550-2600` — In the phone list each job says its dates and employer twice, has no arrow for a job still going, and draws overlapping roles on one line. Drawing: `career-years/full` at 390. Proposal: drop the repeat, add the arrow and a second lane. [cosmetic]
18. `web/src/screens/Record.tsx:1341-1442`, `web/src/app.css:10101` — An open row on the phone is four frames deep with about 250 px left for words, and repeats the row's values. That the rows are long was known, and the drawing is as long. Drawing: `career-record/jobs-open` at 390. Proposal: one frame, and hide the row's values while its page is open. [cosmetic]
19. `web/src/parts/YearsOfUse.tsx:783` — The key explains "?" even when nothing waits, and the second axis has no "today". Drawing: `career-years/full`. Proposal: show the key only when a "?" is on screen; add "today". [cosmetic]
20. `web/src/screens/Timeline.tsx:2057-2260` — With text at 200 % job names lie over the lower edge of their bars, and the side menu breaks "Timelin/e". At 1440 the dashed end of a year-only job cuts its name ("Order d|esk"). Proposal: let bar height follow the text, and set the name beside a bar too short for it. [cosmetic]
21. `web/src/parts/states.ts:610` — "The certificate itself is not on file." stands in nearly every certificate row. Drawing: `career-record/certs-full`. Proposal: say it once above the list, with a short "no paper" in the row. [cosmetic]
22. `web/src/app.css:11123-11136`, `web/src/parts/TypeCertificate.tsx:78` — "Type one in" on the phone stacks year, month and day as six full-width fields. The drawing does the same. Drawing: `career-forms/cert-empty` at 390. Proposal: three in a row. [cosmetic]
23. `web/src/screens/Public.tsx:117-142`, `:212`, `:72` — The public copy shows a list of zeros and still offers "Yes, write the copy" when nothing would go. "Back to settings" is 17 px high on the phone. Proposal: one sentence and no button when nothing would go; 44 px for the link. [cosmetic]
24. `web/src/screens/Add.tsx` — On a wide window "Sound and video" is squeezed into a quarter of the width and the ways to add wrap four and one. File names on the phone are 41 px high, and so are short of 44. Proposal: give that list the full width, and 44 px to the names. [cosmetic]
25. `web/src/parts/Question.tsx` — Three questions make a narrow column of about 2,500 px on a wide window, and about 750 px each on the phone. "Different firms" says the same in title and button. Only the block was judged, not Home's layout. Drawing: `career-questions/home-three`. Proposal: one open question, the others folded to a line. [cosmetic]
26. `web/src/app.css:2561` — In the old panel the round choices stand above their words (see the picture under finding 2). Proposal: gone with finding 2; otherwise use `.tick`. [cosmetic]

### Looked at again: the known faults

- "Nothing ticked" with poor contrast in dark: **not seen at rest**. It measures 7.27:1 in light and 7.57:1 in dark. About 6.9:1 was read in the middle of its fade.
- The same employer twice on Waiting, and its length: confirmed (finding 11).
- Long phone rows in Record: confirmed (finding 18). Record at 390: Jobs 2,907 px, Technologies 3,528, Certificates 4,317.

### What matches well

The judging hand, the forms for "Say where" and "These two are one", the held-paper panel, the questions on a page, and the opened technology and certificate pages in Record. The faults above are in what some of them show after saving.

### Measured: contrast

| Check | What | Result |
|---|---|---|
| Ariadne `audit-contrast.ts` | 60 screens, light and dark, 1440 and 390 | 0 failures |
| axe (WCAG 2 A and AA, 2.1, 2.2) on slice 2 states | 216 pictures | 0 contrast failures, 0 other faults |
| Text axe left undecided, worked out again from the real colours | 1,195 texts on 92 of those screens | 0 below the limit |
| Disabled "Save" and "Join" | light / dark | 6.62:1 / 8.59:1 |
| Hint text in empty fields | light / dark | about 4.6:1 / **about 3.4:1, fails** (finding 15) |

The second look takes the nearest solid colour behind each text, so it cannot see a shape drawn over the text. Undecided texts on the other screens were judged by eye.

No screen scrolled sideways at 320, 390, 1100, 1440 or at 200 % text, and no page reported an error.

### Measured: motion

Ariadne `audit-motion.ts`, 1440 and 390, with full motion, with the computer asking for less, with the switch on "reduce", and with "full" over the computer: **136 animation checks and 56 token checks, 0 failing** against `.pHive/brand/motion.yaml`.

## Changes Made

None. This pass changed no product code. Added: this folder.

## Remaining Issues

Not checked:

- Frame0 (not installed; the drawn PNGs were used instead), a real screen reader, a real phone, a real Windows contrast theme, and real people.
- Ariadne's crawl and its persona judges. Only its contrast and motion scripts were run.
- States not photographed: reading at a limit, offline or signed out; the website list while looking and taking; 130 lines saving in parts; "These two are one" saved or refused; "not saved" errors; the Days scale; the tally after a hand; the explanation box on pointing; the list of forty held papers; the way back.
- The owner's real twin was not opened, so lengths and repeats there may be worse.

## Summary

Verdict: fidelity-needs-revision

The pieces are well built and measure clean. Two things must be mended before the owner looks: the owner's own word counted as a paper, and the old panel behind most links. After that the biggest gain is fewer repeats, and projects named on the Timeline at rest.
