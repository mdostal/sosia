# Design review: career-years, rendition v1

## Work Report: Design Review, 2026-12-31T132509

Target: design. Reviewed: `.pHive/design/career-years/` (`brief.md`, `today.html`, `drawn.html`, the pictures), rendition v1. Everybody in it is made up.

| Step | Who | Ran | Came back with |
| --- | --- | --- | --- |
| 1 | accessibility-specialist | yes | 2 blocking, 10 significant, 6 cosmetic (A1 to A18) |
| 2 | animations-specialist | yes | 5 significant, 5 cosmetic (M1 to M10) |
| 3 | ui-designer, critique | yes | 1 blocking, 11 significant, 9 cosmetic (D1 to D21) |
| 4 | ui-designer, synthesis | yes | this report |

**4 blocking, 19 significant, 20 cosmetic. Verdict: needs_revision.** The layout stays. No finding asks for a new one.

## Findings

Ids in brackets are from steps 1 to 3. Files are under `.pHive/design/career-years/`. "Who" says whose it is:

- **drawing**: a fault of the drawing or its brief text, to be fixed there.
- **brief**: a decision to write down. The change named here is the advice.
- **today's app**: already so in the app. The drawing need not be redrawn for it; the builder must know.

### Blocking

- **B1** [D1, A6] `today.html, drawn.html:rows SQL and TypeScript; brief.md:3` - a bar with the owner's yes touches a bar with a mark, so the mark seems to cover both. SQL reads as waiting from 2012 to today. The key does not say what no mark means, and the brief's rule "one mark for both" would make it worse; the drawing does not follow it. [severity: blocking] [domain: design, accessibility] [who: drawing]
  Change: strike that rule; put a bar on its own line when it touches one in another state; add "No mark: you said yes" to the key when such a bar is in view; end its spoken name with "you said yes".
- **B2** [A3, A4] `today.html:What you did, Years and Months; brief.md:3` - Workshop manager and Jig planner have no end on file and are drawn to 2026, though the brief says "never drawn to today". Lathe, from the same job, stops after 44 px. In Months the job is a closed dashed box over all of 2016, which the key explains as "Your sources differ". [severity: blocking] [domain: design, accessibility] [who: drawing; the length is today's app, so add it to "What the app must change"]
  Change: draw these jobs as the approved timeline does, a thick start and dashes that stop after 44 px, with the name beside them. In a later window draw no bar and say "Workshop manager began in May 2012. Whether it was still going in 2016 is not on file."
- **B3** [A1] `today.html?state=error, loading, empty:table for screen readers` - it says "Nothing on file" when Sosia could not read, is still reading, or has not read yet. That turns unknown into no. [severity: blocking] [domain: accessibility] [who: drawing]
  Change: leave the column "What you worked with" out in these three states and let the caption say why, in the words of the state. Keep "Nothing on file" for a finished reading.
- **B4** [A2, D on open point 3] `today.html?press=:panel over the timeline; brief.md:Open points 3` - keyboard focus goes behind the open panel. Wholly covered: 60 of 60 stops at 390, 43 of 120 at 1100, 13 of 120 at 1440. The brief speaks only of the pressed bar. [severity: blocking] [domain: accessibility, design] [who: drawing]
  Change: up to 760 px, where it fills the screen, make the panel a dialog with the rest `inert`. Wider, close it at once when focus lands on something it covers, and leave the focus there. Nothing slides. Write both into the brief in place of open point 3.

### Significant

**What is said**

- **S1** [D2] `today.html?view=list&scale=months&year=2016; brief.md:9` - the list ignores the chosen year and still shows 2008 to today. [severity: significant] [domain: design] [who: drawing]
  Change: from 1100 px filter the list like the chart, with the same closing sentence. Under 1100 px it stands above the buttons and keeps all years; say so in the brief.
- **S2** [D3] `v1-months-1440:order of rows; brief.md:2` - Months is not sorted by first year, then name, and shows 17 rows without the brief saying that the limit of 12 ends here. [severity: significant] [domain: design] [who: drawing]
  Change: sort it by the rule, and write that a single year has no limit.
- **S3** [D4] `v1-months-1440:What came up in talks; brief.md:Open points 2` - five empty rows without a word, against constraint 22. [severity: significant] [domain: design] [who: brief; the empty rows are today's app]
  Change: hide the rows and say "None of these came up in 2016 on file." Close open point 2.
- **S4** [D5] `v1-trays, tray-search:fourth tray; brief.md:8` - under "On file, but not on the timeline" stand five technologies drawn in the talks just above, and four certificates that "also stand in the years". The tray also holds clients, which section 8 does not name. [severity: significant] [domain: design] [who: brief]
  Change: keep all 43 in the tray, rename the block "Without a date or a job", mark each such piece "also drawn above", and say how many beside the number ("9 of them also drawn above"). Name clients in section 8. The new heading departs from the approved one; list it as such.
- **S5** [A5] `today.html:table for screen readers` - Workshop manager stands in every year without a word about its end, while Lathe and Stock sheets from that job vanish after 2012. In release (b) the 12 undrawn technologies are missing. [severity: significant] [domain: accessibility] [who: drawing; the job column is today's app]
  Change: write "(end not on file)" at the job. Add to the caption "Lathe and Stock sheets: from 2012, end not on file" and, in (b), the sentence about the 12.
- **S6** [D10] `v1-full:counts beside the heading` - "9 of 34 wait · 23 taken in · 2 held" adds up to 34, but the held ones are outside the 34. [severity: significant] [domain: design] [who: drawing]
  Change: "Of 34: 9 wait for your yes, 23 taken in automatically, 2 with your yes. 2 more are held, not shown."

**The panel and the trays**

- **S7** [D6] `v1-pressed-1440, 390:panel` - "4 sources say you used it there", but two are shown. [severity: significant] [domain: design] [who: drawing]
  Change: show two and a button "Show all 4".
- **S8** [D7] `v1-pressed, pressed-dispute:Hold this paper; brief.md:4` - one button for several sources, so "this paper" has no meaning. [severity: significant] [domain: design] [who: drawing]
  Change: put the button under each source, with that source in its spoken name. Say "source" where it is not a paper. Keep the explaining sentence once.
- **S9** [D8] `v1-pressed:a taken-in use, release (c); brief.md:4` - holding a whole paper is the only way out, although 23 of 34 were taken in automatically. [severity: significant] [domain: design] [who: brief]
  Change: from (c) on, add a link to Undo for that line in brief D's list.
- **S10** [D9] `v1-pressed-skill-1440, 390:Where you used it` - its lines are plain text, so from a technology's name nobody reaches a source. [severity: significant] [domain: design] [who: drawing]
  Change: make each line a button that opens that use, with a way back; focus goes to the title each time. Say so in section 4.
- **S11** [A11] `today.html:trays, Open` - the button does nothing, so what opens and where focus goes is not drawn. [severity: significant] [domain: accessibility] [who: drawing]
  Change: draw one opened piece in the same panel, with the same focus rules.
- **S12** [A10, D12] `today.html?state=b&press=, state=copy&press=; v1-copy:key and notices` - where nothing can be answered, the panel and the key of the copy still say "waits for your yes" and give no reason. The page of a copy explains itself three times. [severity: significant] [domain: accessibility, design] [who: drawing]
  Change: in (b) and in a copy say "not yet, you have not said yes" in the box, the spoken name and the panel; the copy's key says "Not yet: you have not said yes, or your sources differ". Add one line to the panel: "This version cannot take your answer yet." or "You cannot answer here: this twin is a copy." Cut the copy's tray notice to "You cannot give these a date or a job yet."

**Movement and redrawing**

- **S13** [M1, A12] `today.html, drawn.html:tray search` - while typing, the field jumps (y 450 to 765 at 1440, 385 to 640 at 390) and is made anew at each letter. [severity: significant] [domain: motion, accessibility] [who: drawing]
  Change: keep the field and its status line in the page, redraw only the list, and hold its height before it gets shorter. Add a check for 0 px at 390 and 1440.
- **S14** [M4, A12] `today.html?state=error, loading; line of the window` - the message is replaced and fades again at every redraw, so it can be read out again; "Trying again" comes with no wait; after Later the window's line is a new element and says only "2016". [severity: significant] [domain: motion, accessibility] [who: drawing; the window's line is no status in today's app]
  Change: keep these elements and change only their text. Fade a message once. On Try again set `aria-disabled` at once and the words after 240 ms. The line says "2016: 17 of 34 technologies". Put this into "What the app must change".
- **S15** [M2, M10] `today.html:All 34 technologies; drawn.html:Show all 43` - the 22 new rows, and in the drawn timeline the 33 new pieces, pop in without the fade that `row-open` names. [severity: significant] [domain: motion] [who: drawing]
  Change: put `mo-appear` on the contents of each new row or piece, never on the element that takes focus.
- **S16** [M3] `today.html:Show all 43, Try again` - the focus ring fades in over about 180 ms, though it must never fade. [severity: significant] [domain: motion, accessibility] [who: drawing]
  Change: put `mo-appear` on the text parts, not on what holds the focused button.
- **S17** [M5] `today.html:Months, Later, Chart, List` - in Months the new group fades and the job bars above jump; after Later, Chart and List nothing fades. [severity: significant] [domain: motion] [who: drawing; the jump of the job bars is also today's app and in the brief's table]
  Change: one `mo-appear` on the job bars and one on the new group, for zoom and step. Grid, year row and buttons stay still.

**Seeing and hitting**

- **S18** [A7] `today.html:forced colours` - text and shapes in both SVG halves keep the app's colours, so they nearly vanish when the app's theme and the system's contrast theme differ. The dashed part of a disputed bar does too. [severity: significant] [domain: accessibility] [who: drawing for the dashed part; today's app for the SVG]
  Change: under `forced-colors: active`, SVG text is `CanvasText`, job fill `Canvas`, and edges, ribbons and dots `CanvasText`. Take `.fuzzy` out of the exception for filled bars.
- **S19** [A8] `today.html:dots of the talks; brief.md:10` - targets are 21.5 to 22.6 px, and the two dots of Welding in 2020 lie about 10 px apart. [severity: significant] [domain: accessibility] [who: today's app, which has smaller ones; the brief must give the size]
  Change: size the target in screen pixels, 24 or more, and join dots nearer than 24 px into one ("2 moments, Feb and May 2020"). Add dots to the line about targets.

### Cosmetic

- **C1** [A9] `today.html?state=b:sentence` - a screen reader hears "Not yet means: not yet". [severity: cosmetic] [domain: accessibility] [who: drawing]
  Change: name the sign "Question mark" in this sentence only. The words on the screen stay.
- **C2** [D11] `v1-point-1440:outline of the job; brief.md:4` - the outlined job is out of sight in its own picture. [severity: cosmetic] [domain: design] [who: brief; the cut names of jobs are today's app]
  Change: say that the box carries the answer and the outline only helps. Take the picture with the job in view, and watch it with the owner.
- **C3** [D13, D15, part of A3] `today.html:key; brief.md:3` - the arrow "still going" is missing from the key, and filled means a project only in this group, not for the jobs above. [severity: cosmetic] [domain: design] [who: drawing]
  Change: add the arrow. Say in the brief that outline and filled speak for this group only, and that "End not on file" also counts the jobs above.
- **C4** [D14] `today.html, drawn.html:bars still going` - their outline is 1.5 px, that of ended bars 1 px, so they look more certain. [severity: cosmetic] [domain: design] [who: drawing]
  Change: one width for both.
- **C5** [A13, D agrees] `today.html:names on the chart` - they are buttons but look like plain text; in the list they are underlined. [severity: cosmetic] [domain: accessibility, design] [who: drawing]
  Change: use the list's thin underline.
- **C6** [A14] `today.html:headings on the chart` - each `h3` is read as a whole sentence, and its bars repeat it. [severity: cosmetic] [domain: accessibility] [who: drawing]
  Change: the heading is only the name; the rest is its description.
- **C7** [A15] `today.html?text=200:SVG text` - jobs, years and names of talks do not grow with larger text. [severity: cosmetic] [domain: accessibility] [who: today's app]
  Change: state the limit in the brief; make the names of the talks HTML if the builder touches them.
- **C8** [A16] `today.html?view=chart at 390` - the fixed column of names in today's app is missing, and the brief does not say so. [severity: cosmetic] [domain: accessibility] [who: drawing]
  Change: keep the fixed names for the talks.
- **C9** [A17] `today.html?press=lathe` - three wordings for one state: "waits for your yes", "Not yet", "One source so far". [severity: cosmetic] [domain: accessibility] [who: drawing]
  Change: the panel says "1 source so far · waits for your yes", as Orderbase's second bar does. In (b) and a copy the words of S12 take the place of the second half.
- **C10** [A18] `brief.md:Contrast, dots of the talks` - 3.00 to 1 in dark passes with no margin. [severity: cosmetic] [domain: accessibility] [who: drawing]
  Change: give the dot a thin ring of `paper`.
- **C11** [M6] `today.html:Months back to Years` - the ribbons move the wrong way, and from the middle of the drawing instead of the years. Today's app has the direction right. [severity: cosmetic] [domain: motion] [who: drawing]
  Change: use `mo-further`, and set `--mo-x` to the picked moment or the middle of the years.
- **C12** [M7] `today.html:panel; motion.yaml:source-open` - the exact words are not marked with `mo-exact`, as today's app does. [severity: cosmetic] [domain: motion] [who: drawing]
  Change: add it, and add to the new `source-open` line that it also plays for a second bar.
- **C13** [M8] `today.html?state=loading` - the words are there at once, not after 240 ms. [severity: cosmetic] [domain: motion] [who: drawing]
  Change: `animation-delay: var(--mo-patience)`.
- **C14** [M9] `today.html:All 34, heads of trays, names, Show all, Try again` - no answer to a press. [severity: cosmetic] [domain: motion] [who: drawing]
  Change: `mo-press` on bordered buttons; a thicker underline on wide rows of text. Bars stay without it.
- **C15** [D16] `v1-trays:Work without dates` - 13 of 17 pieces have a "Not yet" pill, which section 5 avoids, and this tray alone has no explaining line. [severity: cosmetic] [domain: design] [who: drawing]
  Change: use the small sign, and add a line such as "No source says when."
- **C16** [D17] `brief.md:8` - the tray's name and the order differ from the approved brief without a word. [severity: cosmetic] [domain: design] [who: brief]
  Change: keep both and list them as departures.
- **C17** [D18] `v1-full-390:To your years, one by one` - hard to understand. [severity: cosmetic] [domain: design] [who: drawing]
  Change: "Skip to your jobs, year by year".
- **C18** [D19] `v1-pressed-skill:also came up in 13 talks` - begins its line in lower case. [severity: cosmetic] [domain: design] [who: drawing]
  Change: "Also came up in 13 talks".
- **C19** [D20] `v1-release-b-1440:Show their names` - stands about 3 px above the sentence beside it. [severity: cosmetic] [domain: design] [who: drawing]
  Change: align the baselines.
- **C20** [D21] `drawn.html; brief.md:The files` - the approved summary and row of buttons are missing, unsaid. [severity: cosmetic] [domain: design] [who: brief]
  Change: "Only the rows are shown; the top of the page stays as approved."

### Outside this drawing, not counted

- The ring on the panel's title fades in with the panel, about 105 ms [M]. That comes from the approved `source-open` in `.pHive/brand/motion.yaml`. The rule that the ring never fades argues for changing it there.
- In the drawing at 320 px with 200 % text, "Timeline" is cut in the bottom bar [A]. Step 1 took the bar for today's app and did not trace it. The builder should look.

## Where the critics differed

| Question | Chosen | Not chosen |
| --- | --- | --- |
| Dashes to 2026 (B2): how heavy | blocking (step 3). It shows an unknown as a fact, in two lengths for one job | significant (step 1) |
| Dashes to 2026 (B2): how to fix | the approved timeline's own rule: 44 px, and a sentence in later windows. It answers Years and Months together | step 1's "keep the length and add words", or a new sign for a cut-off job |
| SQL and TypeScript (B1) | a line of its own (step 3), as Node.js already has, plus the key entry (steps 1 and 3) | a wider gap. It would move a bar off its year |
| Panel (B4) | step 1's two rules, and step 2's condition that nothing slides | scrolling covered things into view: the page does not slide sideways |
| "Not yet means: not yet" (C1) | cosmetic. The sign gets another name | hiding the sign from screen readers (step 3): then the sentence is "means: not yet", without a subject |
| "Waits for your yes" where nobody can answer (S12) | "not yet, you have not said yes" everywhere in (b) and in a copy, as the required sentence says | step 1's reverse, changing the sentence to the bars' words |
| Pieces drawn and in a tray (S4) | keep them, name the overlap. The owner can add talks to the chart, so taking them out would change the tray's number and make its search miss them | taking out what is drawn (step 3's first choice) |
| The key (C3) | one meaning for dashes on the whole chart; outline and filled for the group only | counting all shapes of the jobs (step 1), which would call a filled job a project on the phone |
| Outline out of view (C2) | cosmetic. The box already names the job, and motion constraint 14 forbids scrolling to it | significant (step 3) |

One count was set right from the source: four certificates, not three, also stand in the years.

## Recommended Changes

1. Make every sign true: B1, B2, B3, S5, S6, S12.
2. Settle the panel, its focus and its ways on: B4, S7 to S11.
3. Make one year right everywhere: S1, S2, S3.
4. Redraw parts, not the whole, then the fades: S13 to S17, C11 to C14.
5. Put the decisions into the brief: S3, S4, S9, C2, C16, C20.
6. Extend "What the app must change" with today's faults: the length of jobs without an end (B2), S3, S5, the window's line (S14), S18, S19, C7.
7. Finish the small things, redraw the pictures and run the checks again. Add checks for B3, B4, S13 and S16.

## What held up

- Orderbase shows the idea at once: two uses, a gap, and nothing claimed about the gap.
- Contrast was recomputed for text, bars, names and ribbon and agrees with the brief. Reflow at 320, text spacing, targets of bars and tab order passed.
- Bars never stretch. The pressed bar moved 0 px when the panel opened, and All 34 and the trays moved 0 px.
- The phone list says years, job and state in words. Disputes show both sides.
- The words for empty, error and search never turn unknown into no.

## Changes Made

None. This is a review.

## Remaining Issues

- Decisions for the brief, each with advice above: S3, S4, S9, C2, C16, C20. The standing yes for what the drawing lacks covers them; S4 renames an approved heading and should be shown to the owner.
- Not checked: a real screen reader, a phone, Safari and Firefox, Windows with a real contrast theme, people. Days is not drawn.
- To look at after the redraw: whether the extra lines of B1 keep the chart calm, and whether the short bars of B2 leave room for the names beside them.

## Summary

The structure is right: the group belongs between the jobs and the talks, its bars stand under their years, and the phone list is clear. It is not ready to build because some signs still say more than is on file: a mark that seems to cover a confirmed bar, jobs drawn to today without an end, and a table that says "Nothing on file" when nothing was read. Focus can also vanish behind the panel. All four can be fixed within this layout. The rest is mostly wording, ways on from the panel, and fades that the brief promises and the page does not play.

## Verdict

needs_revision
