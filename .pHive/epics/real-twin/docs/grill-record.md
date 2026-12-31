# Grill Record — real-twin

**Source draft:** .pHive/epics/real-twin/docs/design-discussion.md
**CONTEXT.md substrate:** present
**inconsistency_risk_signals:** present (19 signals, from research-brief.md)
**round_number:** 1
**unresolved_count:** 18
**Generated:** 2026-12-31T02:34:00Z

Code was read in Sosia at `2da7cc6` and in GigRadar at `63732d95` (the research read `efa271b1`). Nothing was run against a twin, and no `SOSIA_HOME` was opened. "Read in code" means the lines were read, not that the behaviour was reproduced.

## Summary

- Vocabulary mismatches: 1 finding
- Hidden assumptions: 7 findings
- Unresolved tensions: 5 findings
- Convention violations: 3 findings
- Posture mismatches: 2 findings

Findings that can make release A show or teach something false: H1, H2, H5, U1, U2, C1.

## Vocabulary mismatches

- **V1** — "Drafts marked for work" uses "draft" for something that has no mark.
  - Draft location: line 76 ("Drafts marked for work get none"); also line 159
  - Reference: line 74, where the marks sit on a card's two versions; `.pHive/CONTEXT.md`, "Card" (one plain draft and two rewrites). A message written in Work together has a side, not an audience (`src/app/server.ts:1601`), and line 113 rejects using sides for this.
  - Question for planner: which text does the smiley rule apply to in A, and what says that this text is for work?

## Hidden assumptions

- **H1** — Draft assumes each role in today's graph has one job's dates.
  - Draft location: lines 23 and 70; line 193 ("Low risk"). Line 120 puts the danger of two jobs becoming one in D only.
  - Why this matters: a role's key is kind and name, so one title at two employers is already one row. `upsertCareerNode` (`src/graph/store.ts:343-344`) lets later attributes replace earlier ones and drops empty ones. So a row can hold one job's start and another job's end, or keep an old end for a job with none. Today that text is hidden. A would draw it as a dated bar. The range check at `store.ts:347` does not run on rows the import copies.
  - Question for planner: what does A show for a role linked to more than one employer, and for a start later than its end?

- **H2** — Draft assumes the date reader is only about roles.
  - Draft location: line 70 ("Sosia runs it after the import has copied and compared the rows")
  - Why this matters: GigRadar gives start and end to every kind in the tree, and reads LinkedIn certificates as skills with "Started On" and "Finished On" (`src/lib/profile-ingestion/deterministic.ts:33`). `computeFreshness` (`src/graph/freshness.ts:68`) uses `validTo` when there is no last use. A certificate's expiry could then become the day a skill was last used, and change how fresh it looks. Other readers of the date fields are the order in `src/twin.ts:105` and what is told to others (`src/for-others.ts:276`).
  - Question for planner: which kinds get dates in A, and which test shows that a skill's freshness did not move?

- **H3** — Draft assumes that shipping A puts dates on the owner's screen.
  - Draft location: lines 15, 70 and 183
  - Why this matters: the reader runs at import. An updated app over an old mirror shows the same undated timeline until an import by the new version has run. The import is a separate job, and the draft does not say which Sosia version it uses.
  - Question for planner: what makes the dates appear after an update, and what does the screen say until then?

- **H4** — Draft treats the employer label and the hiding of repository projects as screen work.
  - Draft location: line 72
  - Why this matters: a fact row from `/api/facts` has no employer and no list of source kinds (`FactRow`, `src/owner.ts:47-70`). Both need a change on the server. The label also needs a rule for several links, for an unconfirmed or withdrawn link, and for a title that already holds the company ("Title at Company", from Sosia's own LinkedIn reader).
  - Question for planner: where are employer and source kinds added, and what is the label in each of those cases?

- **H5** — Draft assumes training pairs are the only place where a pick is read as "the other one is wrong".
  - Draft location: lines 29, 74 and 172
  - Why this matters: `lessonOf` (`src/voice/cards.ts:375`) does the same and tells the owner at once, at the end of the round: "You turned down every message ...". A version marked for friends would still count as turned down. Unlike pairs, this is visible in A.
  - Question for planner: how do the marks change the lesson and the round's counts?

- **H6** — Draft assumes marks and the next deck give the owner something in A.
  - Draft location: lines 74 and 76 ("The next deck is made with less of it and with both audiences")
  - Why this matters: only tests call `pairsOf` today, so marks change nothing the owner sees until E. `cards` in `training/voice.py` has no setting for smileys, and the voice's prompt never names the reader. A deck also needs a trained voice and a run over files made from the owner's writing. The draft does not say who runs it, while line 144 keeps agents away from the twin. So the first complaint, too many smileys on the cards, may still be there after A.
  - Question for planner: is a new deck part of A, who makes it, and with what change to `voice.py`? If it is not part of A, what does A tell the owner about the smileys?

- **H7** — Draft assumes GigRadar's yes is not here yet and can be carried over once.
  - Draft location: line 92; question 2 at line 154; line 122
  - Why this matters: the import copies every column, `confirmation_state` included, and the app already shows those facts as confirmed. C starts from the last mirror (line 86), so every such yes is in it from the first minute. A "no" to question 2 would mean taking marks away, which the draft does not plan. The "false yes" at line 122 is on the owner's screen today, not only in C.
  - Question for planner: what happens to marks already in the mirror for each answer to question 2, and should the check on how GigRadar sets them come before that question is asked?

## Unresolved tensions

- **U1** — A present job and an unknown end look the same in A.
  - Draft location: lines 72, 140 and 162
  - Tension: "Present" runs to today, but line 25 says the graph holds LinkedIn only, and LinkedIn leaves the end empty for a present job. By line 162 that means "not known". So the job the owner has now fades out and says "end not known", and the bar to today may never appear in A. There is also no field that says "still going": `FactRow` has only `validTo`, where empty means unknown. A mirror takes no answer, so the owner cannot correct it before C.
  - Question for planner: may LinkedIn's own rule for an empty end count as the source saying "present"? If not, how will the screen word this for the job the owner has now?

- **U2** — Both versions can be right, but a card still wants one winner.
  - Draft location: lines 9, 29 and 74
  - Tension: the answers are first, second, neither, later or fixed (`src/voice/store.ts:48`). The switches are "separate from 'this one is me'". An owner who marks one version for work and one for friends must still pick one or say neither, and line 17 promises one tap.
  - Question for planner: does marking both versions finish a card, and what is then stored as its answer? How does this work when versions come one at a time (vt-06)?

- **U3** — The rule for pairs is written in two ways and leaves out the usual case.
  - Draft location: lines 74 and 172
  - Tension: line 74 allows a pair inside one audience. Line 172 says both switches on makes no pair, without saying whether that is one version or both. Not covered: one version for work and friends against one for work; one marked and one unmarked; neither marked, which is every earlier answer.
  - Question for planner: what does each combination of marks and pick give: a pair, two good examples, or nothing?

- **U4** — The first Ariadne pass belongs to B but must happen before A.
  - Draft location: lines 82, 133 and 13
  - Tension: line 82 wants numbers from before A. Line 133 says B needs A's dates, "or Ariadne judges an empty chart". If A goes straight to stories (line 201) without this pass in it, the "before" picture is lost. The demo twin has none of the faults yet (line 168), so a pass on it today would not show them.
  - Question for planner: is the first pass a story in A, and on which made-up data is it run?

- **U5** — A builds marks that B may replace.
  - Draft location: lines 72, 78 and 82
  - Tension: A draws the tray and the fading bar, and puts "Title, Employer" on bars in the present lanes. B then gives each employer its own row with roles on it, where the employer need not be on the bar. Drawing before building is asked for twice, for the same screen.
  - Question for planner: which marks in A are certain to survive B, and is it right to draw the others now?

## Convention violations

- **C1** — Draft proposes that `src/draft/tone.ts` keeps smileys out of drafts.
  - Draft location: line 76 ("get none, by a plain rule")
  - Convention: the head of `src/draft/tone.ts`: the check "speaks up and never decides: the draft comes back exactly as it went in". Its rules come from the side's written tone. It can remark on a smiley; it cannot make sure there are none.
  - Question for planner: a remark the owner may ignore, or a new step that changes text? If it changes text, where, and how does the owner see it?

- **C2** — Draft builds the shared date reader on code outside the shared graph.
  - Draft location: line 70 ("building on `linkedInDate` in `src/material/linkedin.ts`")
  - Convention: `CLAUDE.md`: `src/graph/` is shared with GigRadar, and a bug is fixed in both. GigRadar has no `src/material/`, and `linkedin.ts` itself imports from the graph's store, so the graph importing it back would make a circle.
  - Question for planner: in which file does the one function live, so that both repos can hold the same copy and the same test table?

- **C3** — Draft plans "a short design step" without naming the skills or files.
  - Draft location: lines 78 and 82
  - Convention: `.claude/rules/pantheon-ways-of-working.md`, section 8: `/plugin-hive:design`, then `/plugin-hive:design-review`, and `/plugin-hive:visual-qa` for the built screen. `CLAUDE.md`: a movement that is not in `.pHive/brand/motion.yaml` is added there first. ap-26 says not to build another chart than the one drawn.
  - Question for planner: which stories in A run which skill, and which existing drawing does each one replace?

## Posture mismatches

- **P1** — A mirror stops being an exact copy, and the switch check changes with it.
  - Draft location: lines 37 and 70
  - Posture reference: `.pHive/CONTEXT.md`, "Mirror / own"; the head of `src/import-gigradar.ts` ("compared row by row"). Writing dates into copied rows forces a change in the check that protects the change of owner. If both sides are rewritten before they are compared, the check must still see a real difference, such as a date changed on one side only.
  - Question for planner: why store the read date instead of reading it when a fact is shown, which leaves the copy and the check alone? If it is stored, which rows may the function touch, and which test shows that a real difference still stops the switch?

- **P2** — "B needs no decision from the owner" does not match B's own order.
  - Draft location: lines 41, 82 and 151
  - Posture reference: line 15 ("few questions"); `CLAUDE.md`: look and motion are settled before screens. Line 82 puts "the owner's look at the pictures" before the screen, so B waits for the owner.
  - Question for planner: is that look an approval B waits for, or something shown while the work goes on?

## Notes

- Checked in code and right: the accepted date forms (`src/graph/store.ts:257`), `linkedInDate` not reading "03/2019", "Present" or seasons, the sentence of undated names, open bars running to the right edge, `fromGigradar` being true only on a mirror, and the switch check comparing whole rows.
- The timeline already has a list for undated moments ("... pieces have no date"). The new tray would be a second place for undated things. Both need names that tell them apart.
- `web/src/screens/Record.tsx:458` shows a fact with a start and no end as "now". That breaks line 140 today, and A's dates will make it show on many more facts.
- The table for screen readers and the phone's list are drawn apart from the chart. A label or hidden project changed only in the chart would leave them saying something else.
- Wish 2, everything from GigRadar, is not met by A or B. The question after A, "What is still wrong here?", will mostly get that answer unless the screen says what is not in yet.
- Signals 2, 8, 9, 13 and 15 were read against the draft and gave no finding of their own in this round.

## Out of scope (this pass)

Grill does NOT propose solutions, score quality, gate work, or prioritize findings. Each finding ends with a question for the planner; the planner's job is to revise the draft (or document accepted deviations) before stories are written.

## Resolutions (revision after round 1)

Added by the writer on the planner's decisions and [architect-review.md](architect-review.md). The findings and the header count above are left as the grill wrote them. "Draft" means the revised [design-discussion.md](design-discussion.md).

| Finding | Status | How, or why |
|---|---|---|
| V1 | resolved | The rule for drafts is gone. Only new cards for work are written without smileys (A8). |
| H1 | resolved, rest accepted | A role linked to two or more employers gets no read date, and a range that runs backwards is dropped (A1). A mixed role with one link can still show a wrong range. Accepted: it cannot be seen from the row; D settles it. |
| H2 | resolved | Read dates only for roles, employers, clients, projects and education. A test shows that a skill's freshness does not move (section 7). |
| H3 | resolved | Dates are read when a fact is shown, so the update is enough. No import is needed. |
| H4 | resolved | The server adds employers (A3) and which projects come only from a repository (A4). The draft gives the label for no link, a withdrawn link and a title that names the company. An unconfirmed link is shown as the fact's own page shows it. Two employers: no bar, so no label. |
| H5 | resolved | A marked version leaves the "turned down" line. The counts per voice stay, because one winner is still picked (A7). |
| H6 | resolved, one part open | A8 makes a new deck: the voices are told the reader, and work cards have no smileys. **Open:** the planner runs it on the owner's computer, and `CLAUDE.md` keeps agents out of a real twin. It needs the owner's word, or the owner starts it. |
| H7 | resolved, rest accepted | Question 2 is asked in the architect's words. In C the marks go back to waiting for either answer. Accepted for A: they keep showing as today, because a mirror cannot change them. |
| U1 | accepted | An empty end says "end not on file", also for the owner's present job. A blank does not say "present", and unknown is not guessed. The owner can correct it from C on. The bar is plain, not faded. |
| U2 | resolved | Picking one winner stays. Marks are extra and do not finish a card. One at a time, they stand under the version shown. |
| U3 | resolved | The table in A6 and A7 covers every combination, earlier answers included. |
| U4 | resolved | A0 is the first story of A, on the demo twin with made-up faults added first. |
| U5 | resolved | The tray, the switches and B's timeline are drawn in one run (A5). A3 comes earlier because its label is in the accepted drawing; B may move it, at little cost. |
| C1 | resolved | `src/draft/tone.ts` is not touched. |
| C2 | resolved | The reader lives in `src/graph/dates.ts`. `src/material/linkedin.ts` uses it from there. |
| C3 | resolved | A5 names the skills and the drawings it starts from. A4 and A7 end with visual-qa. New movement goes into `motion.yaml` first. |
| P1 | resolved | Nothing is stored. The mirror and the switch check stay as they are. |
| P2 | resolved | The draft no longer says B needs nothing. B, A4 and A7 wait for one look at the pictures. 0.7.3 does not. |

From the notes: the two undated lists have different names (A4), `Record.tsx:458` is changed in A1, the table and the phone's list change with the chart (A3), and A4 says what has not come over yet.

Resolved or accepted: 17. Open in part: 1 (H6).
