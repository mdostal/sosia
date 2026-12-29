# Grill Record — twin-of-its-own

**Source draft:** .pHive/epics/twin-of-its-own/stories/so-24-career-interview.yaml
**CONTEXT.md substrate:** present
**inconsistency_risk_signals:** absent (heuristic pass)
**round_number:** 1
**unresolved_count:** 17
**Generated:** 2026-12-29T20:54:16Z

## Summary

- Vocabulary mismatches: 3 findings
- Hidden assumptions: 10 findings
- Unresolved tensions: 3 findings
- Convention violations: 1 finding
- Posture mismatches: clean

What was checked: GigRadar's interviewer.ts and live-interview.ts at commit e97d5e7a (code only), Sosia's src/graph/interviewer.ts, src/graph/store.ts, src/record.ts, src/writing.ts, src/index-recordings.ts, src/recordings.ts, src/home.ts, src/import-gigradar.ts, the ap-21 story, .pHive/brand/motion.yaml, .pHive/CONTEXT.md, CLAUDE.md, docs/ARCHITECTURE.md and web/src/screens/Add.tsx. These claims hold: the 55-line diff and its three parts, the GigRadar line numbers, GAP_VALUE (5/4/3/3/2/1), the lead bonus of 2, DEPTH_PACING (5/2/1, 20/4/2, 45/6/3), the staff chapters, that saveCareerFacet and restoreCareerFacet exist and are not called yet, that import-gigradar.ts does not carry interview_proposals, the ARCHITECTURE step 3 text, and that Add.tsx already shows "Answer questions".

## Vocabulary mismatches

- **V1** — "staged mode" does not mean what the draft says. In GigRadar's staged mode the facet answer and the owner's own evidence are still saved at once (applyOwnerTurn calls saveCareerFacet with status answered and saves evidence as owner-confirmed). Only the parts the model pulls out wait as proposals. Sosia's plan goes further: the facet answer waits too.
  - Draft location: line 60 ("In GigRadar's words this is its staged mode, with no immediate mode.")
  - Reference: GigRadar `src/lib/career-graph/live-interview.ts` (applyOwnerTurn); draft line 200 (design decision says GigRadar "can save answers at once")
  - Question for planner: Drop the "staged mode" comparison, or say plainly that Sosia is stricter than GigRadar's staged mode?

- **V2** — "Recording" and "turn" are defined as spoken. CONTEXT.md says a recording is "a transcribed conversation" and a turn is "one spoken piece of a recording". The interview is typed only (line 85, line 207). "Suggest" is defined as "another program offers a fact"; here Sosia itself suggests, and suggests a facet, not only a fact.
  - Draft location: line 71 ("Each interview is one recording (episodes, source interview)"), line 58 (facet suggestion)
  - Reference: `.pHive/CONTEXT.md` lines 22, 23, 25
  - Question for planner: Widen the CONTEXT.md terms (recording, turn, suggest) in this story, or name the typed interview something else?

- **V3** — Chapter names and rules differ from planChapters. The mid-career "boundaries" chapter is titled "What you want next" in code, not "where your work stops" (staff and senior use other titles). planChapters drops a chapter that has no nodes and no open prompt (for example concepts, skills, trade-offs, what carried over), so "a chapter with no node asks its open question" is not true for every chapter. The budget is not flat: capstone, projects and flagship get weight 1.5.
  - Draft location: lines 32-34 (chapter lists), line 37 ("When the chapter has no node, its open question is asked once."), line 30 ("2 questions a chapter")
  - Reference: `src/graph/interviewer.ts` and GigRadar `src/lib/experience-graph/interviewer.ts` (planChapters, chapter titles, budget weight)
  - Question for planner: Use the code's chapter titles, say that empty chapters with no open prompt are skipped, and state the 1.5 weight, so the tests in AC line 90 match the code?

## Hidden assumptions

- **H1** — Draft assumes Sosia's snapshot can mark "evidence from a waiting suggestion". In Sosia a waiting suggestion lives in the `suggestions` table and is never in career_evidence until a yes. So the proposal flag only matters for carried GigRadar evidence whose source looks like `interview:N:turn:M:pK`.
  - Draft location: line 24 ("Sosia's snapshot marks evidence from a waiting suggestion the same way"), line 19
  - Why this matters: The catch-up step may build and test a flag for a case that cannot happen, while the real case (carried GigRadar proposals still in career_evidence, or not) is left unstated.
  - Question for planner: Is the flag kept only for carried GigRadar evidence, and should a waiting Sosia suggestion count in knowledgeState at all (it does not, today)?

- **H2** — Draft leans on ap-21 for things ap-21 does not name. The ap-21 story never names `readDocument`, and `src/material/suggest.ts` does not exist yet. ap-21 has no "limit per part". ap-21 does not describe a "one-call client" that the owner's claude command may read.
  - Draft location: line 50 ("readDocument in src/material/suggest.ts"), line 55 ("the same one-call client as ap-21"), line 225 ("the ap-21 limit per part")
  - Why this matters: The risk mitigation and the model call rest on names that may never exist in that shape.
  - Question for planner: Name what ap-21 really provides, or add the function and the limit to ap-21 first?

- **H3** — Draft assumes an interview recording is indexed and searchable. `src/index-recordings.ts:17` has `CHECKED_SOURCES = ["circleback","transcript"]`, so source "interview" makes no passages, and naming a speaker, hold and release refuse it. index-recordings.ts is not in files_to_modify. Also holdReason marks a whole recording "may be private" on words like diagnosis or divorce, and then holds the evidence that quotes it, so "kept and searchable" can fail for an honest answer.
  - Draft location: line 71 ("it opens, searches and holds like any recording"), line 54, AC line 102 ("the answer is kept and searchable")
  - Why this matters: AC 102 and AC 99 fail with the code as it is, and the change is outside the listed files.
  - Question for planner: Add "interview" to the checked sources and index-recordings.ts to files_to_modify, and say what a held interview does to the session and its suggestions?

- **H4** — Draft assumes a suggestion can be "withdrawn" without a schema change. `suggestions.state` is checked to be one of waiting, yes or no, and the fingerprint is unique with ON CONFLICT DO NOTHING. A withdrawn suggestion needs a new state or a delete, and "the same suggestion may come back" needs the fingerprint to be free again. That means a home.ts schema change and a twin format bump with an upgrade; home.ts is listed only for the interviews table.
  - Draft location: line 66 ("Its waiting suggestions are withdrawn. That is not a no, so the same suggestion may come back."), line 181, AC line 103
  - Why this matters: Without it, a re-asked answer that gives the same suggestion is silently dropped.
  - Question for planner: Withdraw by delete or by a new state, and is the format bump and upgrade part of this story?

- **H5** — Draft assumes the facet change fits record.ts as is. The fingerprint is built from source, do, kind, key and value for the existing kinds; the facet change has no defined fingerprint. One facet can get several facet suggestions in one interview (the gap answer, then each follow-up). On yes, saveCareerFacet replaces the value, so a later yes overwrites an earlier one (GigRadar appends `previous` plus `probe: answer`). takeBack refuses when a later yes exists on the same node, so a yes on one facet can block taking back another facet of the same thing.
  - Draft location: line 58 ("{do: \"facet\", kind, name, facet, value}"), AC line 98
  - Why this matters: Two yeses on one facet lose words, and takeBack may be refused in normal use.
  - Question for planner: What is the facet fingerprint, do follow-up answers append or replace, and is the takeBack block per facet or per node?

- **H6** — Draft assumes accepted interview evidence counts as the owner's own. sourceKindOf falls back to "document" for a recording link, so evidence from an interview turn gets source kind "document", not "owner". ownerConfirmed is set on yes, so knowledgeState is fine, but the label is wrong.
  - Draft location: line 71 ("A suggestion's link is sosia:recording/<id>#turn=<n> on the owner's turn"), line 59
  - Why this matters: Anything that reads source kind (proof, display, the door) treats the owner's own answer as a document.
  - Question for planner: Should an interview turn map to source kind "owner", and where is that set?

- **H7** — Draft assumes typed answers land as "own" in writing.db. In `src/writing.ts` only source SOSIA_CHAT with kind chat is judged "own"; source "sosia-interview" would be judged "ask" (written since assistants), and an answer under 5 words is "left out". recheck() would downgrade them too. writing.ts is not in files_to_modify. Also isHeldBack picks held-out data by thread ("one conversation in ten"), and dropWriting expects ids `<thread>/<n>`. With thread `<interview id>/<turn>` every turn is its own conversation, so turns of one interview end up on both sides of the training split.
  - Draft location: line 73 ("source sosia-interview, kind chat, thread <interview id>/<turn>. Typed answers are own"), AC line 104
  - Why this matters: AC 104 fails as written, and held-out data leaks into training.
  - Question for planner: Add writing.ts to files_to_modify with a rule for sosia-interview, and use thread = interview id with id = `<interview id>/<turn>`?

- **H8** — Draft assumes the follow-up cap counts only follow-ups. chooseFollowUp counts every probe asked on the facet minus the gap and confirm ones, so a facet opened by a metric or lead probe from rankGapProbes (scale, comparison, failure) has already used a follow-up. At early career (cap 1) such a facet gets none. probesAsked counts only the current run of turns on that facet. follow-up.ts also needs hasMetric (live-interview.ts:161), which is not listed.
  - Draft location: line 45 ("The cap is the depth's follow-ups per facet"), AC line 93, line 22
  - Why this matters: Tests written from the draft expect follow-ups the carried code will not ask.
  - Question for planner: Keep GigRadar's counting as is (and say so in AC 93), or count only follow-ups?

- **H9** — Draft assumes rank order is strict by kind. Other terms move scores: the facet order bonus (up to about 0.3), a stale skill with no last-used date, the lead bonus of 2 (the failure lead uses missing facet, others missing metric), the floor for unknown nodes, and the dedupe that keeps the best probe per node and facet.
  - Draft location: line 36, AC line 91 ("a conflict comes before a missing number, which comes before ...")
  - Why this matters: AC 91 holds only if the test pins those terms; otherwise it can fail on correct code or pass on wrong code.
  - Question for planner: Should AC 91 say "no lead probe, same facet position, known nodes" so it tests GAP_VALUE alone?

- **H10** — Draft assumes a skipped question stays unknown without being saved. GigRadar saves a skipped facet with status "skipped", and rankGapProbes leaves skipped facets out, so it is never asked again. Sosia saves nothing, so a skipped facet is asked again in every new interview. The draft also mixes a per-question skip with the skip-chapter control.
  - Draft location: line 48 ("Skip is never a no, and a skipped facet stays unknown."), AC line 97
  - Why this matters: The owner is asked the same thing each time, and AC 97 does not say what a per-question skip does.
  - Question for planner: Is there a per-question skip, and where is "skipped" kept (the interviews table, choices) so it is not asked again?

## Unresolved tensions

- **U1** — A taken-back turn is "marked in the recording" and "left out of search", but the recording has no such mark and turn links are positions.
  - Draft location: lines 64, 71; AC line 103
  - Tension: The transcript body is written as `- **Speaker:** text` with no taken-back mark, and reindex parses the body again, so the mark is lost; `#turn=<n>` is the 0-based position, so removing a turn shifts the links of evidence already accepted from later turns.
  - Question for planner: Where is "taken back" stored so reindex keeps it, and do turns keep their numbers (stay in the body, marked) or are links rewritten?

- **U2** — Follow-ups are judged on "everything the owner said on that facet in this interview", but the low risk adds "the words already accepted for that facet".
  - Draft location: lines 46, 202, 228
  - Tension: The description and design decision say one source; the risk mitigation says two. GigRadar uses the saved facet value if there is one, else the answer.
  - Question for planner: Which is it, and should the description and AC 92 say so?

- **U3** — "Fix a bug in both" is extended to src/interview/, but session.ts is "rewritten to write through record.ts", not copied.
  - Draft location: lines 23, 25 ("CLAUDE.md says so in the same line"), line 192
  - Tension: A rule for copied code is applied to rewritten code, where a GigRadar fix may have no matching line. Line 25 also says CLAUDE.md already says so; today it names only src/graph/ (CLAUDE.md line 9).
  - Question for planner: Limit the rule to next.ts and follow-up.ts (the copied parts), and word line 25 as a change to make?

## Convention violations

- **C1** — suggestion-arrives fades in "the owner's half only". motion.yaml says the owner's words and the owner's half never move, and "What the owner said ... stands still". A suggestion the model made (fact, level, evidence) is the twin's reading, not the owner's words, so showing it as the owner's half also says the owner said it.
  - Draft location: line 80 ("mo-appear, the owner's half only, no twin half, no tick, the same as a held part with no partner")
  - Convention: `.pHive/brand/motion.yaml` never_moves ("The owner's words and the owner's half"), principles ("What moves is the twin and its proof. What the owner said, typed or is reading stands still."), work-join build note
  - Question for planner: Which half does a waiting suggestion show (facet suggestion versus model suggestion), and does the moment move the twin's part instead of the owner's?

## Posture mismatches

Clean. The draft keeps the model out of asking, keeps one model call per answer, and adds one small table; no posture departure found.

## Notes

- Findings H3, H4 and H7 each touch a file that is not in files_to_modify (src/index-recordings.ts, the home.ts schema for suggestions, src/writing.ts). The story's file list is likely short.
- The motion choices for questions (answer-stream) and for a yes on the screen (waiting-yes) match motion.yaml.
- No personal data was read. No database file and no SOSIA_HOME were opened.

## Out of scope (this pass)

Grill does NOT propose solutions, score quality, gate work, or prioritize findings. Each finding ends with a question for the planner; the planner's job is to revise the draft (or document accepted deviations) before stories are written.

## Resolution (planner, after round 1)

Grill does not change the draft; the planner answered each finding in the story. Every claim below was checked against the code first.

- **V1** Resolved. The comparison now says Sosia is stricter than GigRadar's staged mode, which still saves a facet answer at once.
- **V2** Resolved. `.pHive/CONTEXT.md` is in files_to_modify: Recording and Turn also cover a typed interview, and Suggest covers Sosia's own reading of an answer.
- **V3** Resolved. The chapters use the code's titles. A chapter with no node and no open question is left out. The 1.5 budget weight is stated, and the first criterion tests both.
- **H1** Resolved. The proposal flag is scoped to carried GigRadar evidence from interview proposals.
- **H2** Resolved, though part of the finding was wrong. ap-21's `src/material/suggest.ts` exists on pull request #70 (still open), with readDocument, readAnswer, findPassage and MAX_PER_PART (30). The story names these and says the file is not on dev yet.
- **H3** Resolved. `src/index-recordings.ts` is in files_to_modify: interview joins CHECKED_SOURCES. A hold covers the whole interview: it goes on, but nothing is searched or sent to the model until the owner lets it go. A criterion covers this.
- **H4** Resolved. Withdraw deletes the waiting row, since nothing was decided, so the suggestions table needs no new state and no format bump.
- **H5** Resolved. The facet value is the value on file followed by the new words, and saveCareerFacet replaces the value with that whole. The fingerprint comes from fingerprint() (the turn link and the new words). takeBack keeps record.ts's rule that works per node.
- **H6** Resolved. sourceKindOf gives owner for an interview turn, and a criterion checks it.
- **H7** Resolved. `src/writing.ts` is in files_to_modify: sosia-interview is judged as sosia-chat is. The thread is the interview id and the id is `<interview id>/<turn>`, so one interview lands on one side of the split.
- **H8** Resolved. GigRadar's counting is stated: probes in a row apart from gap and confirm, so a metric gap question counts. hasMetric is carried, and a criterion pins the counting.
- **H9** Resolved. The ranking criterion holds the lead and facet-order terms equal, checks the value formula and the +2 for the lead.
- **H10** Resolved. Skip question, skip chapter and wrap-up are separate. Skipped probe keys are kept in the interviews table, so later interviews do not ask them and nothing is written to the twin.
- **U1** Resolved. A taken-back turn keeps its place and number. The interviews table keeps taken-back turn numbers, and indexing leaves them out after a reindex too.
- **U2** Resolved. Follow-ups are judged on the value on file plus this interview's words, in both the description and the design decision. A criterion covers it, and the risk was rewritten.
- **U3** Resolved. The rule covers only the copied files, next.ts and follow-up.ts. session.ts is Sosia's own. The line is now worded as a change to make to CLAUDE.md.
- **C1** Resolved. The owner's words keep mo-still. suggestion-arrives makes the suggestion's words appear (mo-appear) with no half and no tick, as after a No. The halves meet only on a yes (waiting-yes).

Open after resolution: 0. Round 2 checks this.
