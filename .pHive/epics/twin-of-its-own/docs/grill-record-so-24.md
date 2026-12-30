# Grill Record — twin-of-its-own

**Source draft:** .pHive/epics/twin-of-its-own/stories/so-24-career-interview.yaml
**CONTEXT.md substrate:** present
**inconsistency_risk_signals:** absent (heuristic pass)
**round_number:** 2
**unresolved_count:** 6
**Generated:** 2026-12-29T21:02:17Z

## Summary

- Vocabulary mismatches: clean
- Hidden assumptions: 4 findings
- Unresolved tensions: 2 findings
- Convention violations: clean
- Posture mismatches: clean

Round 1 check: V1, V2, V3, H1, H2, H3, H6, H7, H8, H9, H10, U2, U3 and C1 are fixed in the draft and agree with the code. Two round-1 items are only half fixed: H5 (a stale facet value) comes back as H1 below, and U1 (what a taken-back turn still does) comes back as U1 below. The other new findings come from the edits: the new facet change and the model reading of answers.

What was checked this round: the draft (268 lines), src/record.ts, src/graph/store.ts, src/home.ts, src/writing.ts, src/index-recordings.ts, src/twin.ts, src/connections.ts, src/for-others.ts, src/graph/interviewer.ts, .pHive/brand/motion.yaml, ap-21's src/material/suggest.ts on its branch, and GigRadar's live-interview.ts and interviewer.ts at commit e97d5e7a (code only).

## Vocabulary mismatches

Clean.

## Hidden assumptions

- **H1** — Two waiting answers on one facet overwrite each other. Line 50 lets follow-ups on a facet be asked while its first suggestion still waits, so one facet can have two waiting facet suggestions. Each one's value is "the value on file, then the new words" (line 62), and the value on file has not changed yet, since nothing is saved before a yes. A yes to the first and then a yes to the second calls saveCareerFacet twice, and the second replaces the first. The words of the first answer are lost. takeBack of the first then restores a value from before the second. Line 63 also says the fingerprint uses "the new words only", but fingerprint() in record.ts hashes the change's value, which here holds the on-file text too, and today it leaves the value out entirely for any kind but level, test and evidence.
  - Draft location: lines 49-50, 62-64
  - Why this matters: a test of "a yes never loses what was there" with two answers on one facet fails. An implementer cannot build the fingerprint line 63 describes from the change as defined.
  - Question for planner: Should the change hold only the new words and record.ts join them to the value on file at the moment of the yes? And should fingerprint() add the facet name and the new words for a facet change, stated in the story?

- **H2** — Adding facet to record.ts's change lets ap-21's reading make facet changes too. ap-21's suggest.ts parses the model's reply with FromDocument, which is the shared change schema with only "test" left out. Once "facet" is in that schema, the model may return facet changes from any document and from every interview answer. Those would be model-worded facet values, saved by saveCareerFacet on a yes, against line 61's rule that a facet suggestion is the owner's own words.
  - Draft location: lines 61, 65
  - Why this matters: an implementer who adds facet to the schema the obvious way opens it to the model, and no criterion catches it.
  - Question for planner: Should the story say that facet changes come only from session.ts, and that the model's reading (ap-21's and this one) refuses do: "facet"?

- **H3** — The interviews table always needs a format bump and an upgrade step. home.ts adds new tables by raising TWIN_FORMAT (now 4) and adding a step in upgrade.ts, as the suggestion tables did. Every twin made before this story lacks the table, so "src/upgrade.ts if an older twin needs it" is always true.
  - Draft location: line 190 (files_to_modify, src/home.ts)
  - Why this matters: without the bump, an existing twin opens with no interviews table and the first interview fails.
  - Question for planner: State TWIN_FORMAT 5 and the upgrade step plainly, with a criterion that an interview starts on a twin made at format 4?

- **H4** — What a yes to a facet writes besides the facet is not said. acceptOne in record.ts upserts the node as owner_confirmed, adds an "owner said it" evidence row and an owner_yes row. If a facet yes goes the same path, answering one question about a node found in documents confirms the whole node and removes its "unconfirmed" gap, which changes what the interview asks next.
  - Draft location: lines 61-64
  - Why this matters: two implementers would build this two ways, and the gap ranking tests would differ.
  - Question for planner: Does a facet yes confirm the node it is about, or does it only save the facet?

## Unresolved tensions

- **U1** — A taken-back answer is only left out of search. Line 71 keeps the turn in the recording and leaves it out of find_index. But index-recordings.ts still writes every turn to passages, and passages feed more than search: twin.ts open() shows the turns around a link, connections.ts reads the owner's passages, and for-others.ts shows every owner turn of an opened recording to others through the door. So an answer the owner took back can still be opened, linked and shown to others.
  - Draft location: lines 71-72, line 194
  - Tension: "take back" is promised as gone from use, yet three readers of passages still use the turn.
  - Question: Should a taken-back turn be left out of passages too (or marked and skipped by open, connections and the door), with a criterion for each?

- **U2** — A refused fact comes back from the next answer. Model suggestions from an answer carry the link of that turn (line 78). The fingerprint includes the source, so a fact the owner refused from turn 3 is new again when the owner mentions it in turn 7. ap-21 avoids this with suggestedBefore, which checks the document without its #line part. record.ts says a no never comes back.
  - Draft location: lines 63, 65, 78
  - Tension: per-turn links keep passages exact but break "a no is never asked again" inside one interview.
  - Question: Should the model reading check earlier refusals against the whole interview recording (the link without #turn), as ap-21 does for a document?

## Convention violations

Clean.

## Posture mismatches

Clean.

## Notes

- Take back (line 72) needs a way to leave out one writing.db piece. writing.ts has dropWriting for a whole thread only, and an upsert keeps the state of a piece the owner already ruled on. writing.ts's entry in files_to_modify names only the sosia-chat judging. Worth one line there.
- Line 68 keeps "About: <name>" in the turn. That text then enters the recording, search and writing.db as if the owner typed it. A planner may want it kept in the interviews table instead.
- Line 79 says nothing is sent to the model while the interview is held. It does not say whether facet suggestions (no model) are still made while held, or whether held answers are read once the hold is let go.
- The diff count by line is 57 changed lines, not 55. Near enough, and the three parts named are right.

## Out of scope (this pass)

This pass did not read SOSIA_HOME, any twin or any database file. It did not run tests or build the code, and did not check the drawing, the route table in the outline or so-15 beyond what the draft quotes. It did not judge GigRadar's own behaviour, only whether the draft reports it correctly.

## Resolution (planner, after round 2)

Each finding was checked against the code before it was resolved (src/record.ts fingerprint() and acceptOne, src/home.ts TWIN_FORMAT, ap-21's suggest.ts on PR #70, src/twin.ts and src/connections.ts reading passages). All six are resolved in the story; the notes are taken up too.

- **H1** — The facet change holds the new words only. record.ts joins them to the value on file at the moment of the yes, so two waiting answers on one facet both survive. fingerprint() adds facet to the kinds whose value is hashed, and hashes the facet name too. takeBack restores the value from just before that yes. Two criteria: two answers on one facet, and the fingerprint.
- **H2** — Only session.ts makes facet changes. The model reading (ap-21's and the answer reading) refuses do "facet", as FromDocument refuses "test". src/material/suggest.ts is in files_to_modify. One criterion.
- **H3** — TWIN_FORMAT 4 to 5, with a step in src/upgrade.ts (its own files_to_modify row). One criterion: an interview starts on a twin made at format 4.
- **H4** — A facet yes saves the facet and adds owner evidence. It does not confirm the node and writes no owner_yes row, so the unconfirmed gap stays. A design decision and one criterion.
- **U1** — Taken-back turns are never written to passages, also after a reindex. Search, open, connections and the door all read passages, so none of them return the turn. The transcript keeps the turn, so numbers never shift. The take-back criterion says so.
- **U2** — Answer suggestions are fingerprinted and checked for earlier refusals on the interview link without #turn, as ap-21 does with #line. One criterion.
- **Notes** —
  - writing.ts gains a function that leaves out one piece by source and id.
  - A name the owner gives a turn is kept in the interviews table, not in the turn's text.
  - While the interview is held, no suggestion of any kind is made. Held answers are read once, in order, when the hold is let go.
  - The drift is 55 changed lines by `diff <gigradar> <sosia> | grep -c '^[<>]'` (41 removed, 14 added). The story keeps 55.

unresolved_count after resolution: 0
