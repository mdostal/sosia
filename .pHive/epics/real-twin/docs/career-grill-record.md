# Grill Record — real-twin (the career is in the twin)

**Source draft:** `.pHive/epics/real-twin/docs/career-design-discussion.md` (third draft, commit a8152c2)
**CONTEXT.md substrate:** present
**inconsistency_risk_signals:** present (`career-research-brief.md`)
**round_number:** 3
**unresolved_count:** 1
**Generated:** 2026-12-31T17:48:24Z

Run by the tpm persona, who did not write the draft. Third and last round. Read against `career-request.md` (O1-O16, D1-D67), the three reviews, rounds 1 and 2 (`career-grill-record-round-1.md`, `career-grill-record-round-2.md`), `.pHive/CONTEXT.md`, the code of this worktree and the branch `origin/pant-4792-auto-accept` at 720420e (read with `git show`). D64 to D67 are newer than the draft and are counted as settled. No code was run and no twin was opened. Of pull requests 208, 210 and 211 only the state and the file list were read.

"L" is a line of the draft. Code is cited as `file:line` in this worktree; "branch" means `origin/pant-4792-auto-accept`.

Only what would make a story writer build the wrong thing, or what the planner must still decide, is a finding. Everything smaller is in Notes, with the line and the wording that fixes it.

## Summary

- Vocabulary mismatches: clean (two wording points in Notes)
- Hidden assumptions: clean
- Unresolved tensions: 1 finding
- Convention violations: clean
- Posture mismatches: clean

All 9 findings of round 2 and all 8 critical items of the security review are answered in the text, and the answers hold against the code. One of them (V1, the states) holds as written but meets D56 in a place the draft does not list in its part 6: what happens to something from GigRadar when a pass takes it in.

## Round 2, finding by finding

| Id | Answered in the text? | Holds against the code? |
| --- | --- | --- |
| V1 | yes, L64-71, D56 | yes: an edge has its own state (`src/graph/store.ts:537`), the switch sets imports to `proposed` and keeps the trace in `piece_origin` (`src/switch.ts:260-271`), and `accepted_by` comes with format 9 (branch `src/home.ts:83`). The order of rules 4 and 5 is U1 below |
| H1 | yes, L81-88, D58, D67 | yes: four ends and four test rows; `partsOf` cuts by length today (`src/material/suggest.ts:166`), which the text says it changes |
| H2 | yes, L214, D61 | yes: the script trains a PEFT add-on only (`training/voice.py:130-138`); vt-10 to vt-14 are pending (`.pHive/epics/voice-training/epic.yaml:84-116`), and the text no longer waits for them |
| H3 | yes, L171, D59 | yes: lines are employer, role, project and outcome today, and a line with no employer is skipped (`src/career-cards.ts:18`, `:146`); the giver's card and "No employer named" are new in step 6 |
| U1 | yes, L129, D57 | yes: the doors are `/api/auto/{look,set,run,undo,rate}` (branch `src/app/server.ts:968-985`) and `sosia auto` (branch `src/cli.ts:350`); nothing starts a pass by itself |
| U2 | yes, L237-245, D60 | yes: one paper can be read from the window today, and no card screen exists yet (`src/app/server.ts:964` is a route only), so "a tie cannot be answered yet" in (b) is true |
| U3 | yes, L160-165, D62 | yes, it can be tested from the table |
| C1 | yes, L9, L196, L240, D60, D65 | yes: a newer format is refused (`src/home.ts:75`); 9 and 10 go out together |
| P1 | yes, L131, L210, L222, D63 | yes as a plan: the branch still has `line_name`, `employer`, `node_id` and `round_id` (branch `src/home.ts:35-48`), which the text names as owed before the merge |

## Security review, critical items

| Item | Answered in the text? | Holds against the code? |
| --- | --- | --- |
| 1 papers sent | yes, L75, step 3b, D48 | yes: a document is never held today (`src/owner.ts:588-593`), `toRead` takes all (`src/material/read-all.ts:49-68`), health is by file name only (`src/load.ts:77`) |
| 2 held tie speaks | yes, L64-73 (`edgeShown`, rule 1) | yes: only evidence is filtered today (`src/twin.ts:153`); `bears` is the one reader that drops the edge (`src/twin.ts:571-575`) |
| 3 copies | yes, L77, L202, D50 | yes as designed; the yes after the upgrade is in Notes |
| 4 held in one place | yes, L64, L278, D49 | yes: `holdEvidence` knows recordings only (`src/held.ts:62-86`) |
| 5 names in the log | yes, L131, L133, D51 | yes: owed by the builder; see P1 above |
| 6 undone comes back | yes, L57, L133, D52 | yes: the branch keeps only "rated wrong" out, by key (branch `src/auto-accept.ts:157-178`) |
| 7 upgrade | yes, L202, D53 | yes: counts only today (`src/upgrade.ts:97-99`, `:155-175`), no way back in `src` |
| 8 a paper talks | yes, L81-90, D54 | yes: the fence is fixed today (`src/material/suggest.ts:58-60`) |

## Vocabulary mismatches

Clean. Two wording points are in Notes ("tie" and a project's employer; `piece_origin` names other programs too).

## Hidden assumptions

Clean.

## Unresolved tensions

- **U1** — A pass that takes in something from GigRadar moves it from "as today" to "taken in", so agreement between two papers takes it out of resumes, a neighbour's answer and the years.
  - Draft location: L69-70 (rule 4, "taken in: … also when it came from GigRadar's feed", stands before rule 5, "waits, from GigRadar … treat it as they do today"), L56 ("an imported edge is reused"), L141-144 (resumes: "a taken-in edge adds no job"; neighbours: "the owner's and GigRadar's edges say `how: \"job\"`"; years: "leave out taken-in edges"), L281 (the test compares before and after the upgrade only)
  - Tension: D56 says what came from GigRadar "keeps today's treatment in every reader: it stays in resumes, neighbours' answers and years". D25 says an automatic tie never changes a skill's years. The first match wins, so a piece that is both imported and named by the automatic log is "taken in". This will be the common case on the switched twin the owner tests: a pass takes any line whose fact is on file and not confirmed by the owner (branch `src/auto-accept.ts:175` leaves out only `line.fact?.confirmed`), the papers read in step 9 name the same jobs and technologies as the import, and `liveEdge` reuses the imported edge. Today these edges count: the years reader looks at no state (`src/owner.ts:150-157`), nor does `resumeFacts` (`src/twin.ts:440`) or the neighbour's `how` (`src/skills.ts:77-84`). So after the first pass of release (d) a skill loses years, and a job leaves a resume, because two papers agreed about it. Read the other way (origin first), an edge taken in by a pass counts as a job, which L137 and D40 forbid for anything that did not come from GigRadar. Part 6 does not list this meeting, and no test in part 7 runs a pass over an imported twin.
  - Question for planner: when a pass takes in a fact or an edge that `piece_origin` names as GigRadar's, do the readers keep today's treatment for it (D56) or the taken-in one (rule 4), and which test on a switched made-up twin holds that after a pass?

## Convention violations

Clean. Release (b) is marked breaking and waits for the owner's yes (L9, L240), as `CLAUDE.md` asks.

## Posture mismatches

Clean. The three pieces of work without a carrier in round 2 have one (D63), and L198 says what waits when one is late.

## Notes

None is counted. Each names the line and the wording that fixes it.

Bring in line with D64 to D67 and with this round:

- **L3:** "D1-D63" is D1-D67, and the link "[2](career-grill-record.md)" must point to `career-grill-record-round-2.md`; this file is round 3 now. L263: "D46 to D67". L314: drop "no third grill".
- **L171 (D64):** after "whatever its number of sources" add "; a line with one source says so".
- **L222 and the brief table (D66):** replace "The planner adds them to a brief" with "Brief I draws them"; add the row "I | holding a paper (Add, an opened paper, the list before reading) and the way back in Settings | step 3b, step 1; before release (b)".
- **L196 (D65):** "No decision says this; it is my rule" can go; D65 says it.

Wording a story writer could take wrongly:

- **"Tie" and a project's employer.** L11-15 define a tie as the claim `do: "tie"`, and L52 says a project needs no tie to its employer. L169 then says "A project is tied to an employer", and L169 and L282 put "every … project with no tie" into "Not tied to any work". Read by the letter, every project that has an employer and no client or technology lands in the tray. Fix at L169 and L282: "with no tie and no employer edge".
- **L70, rule 5:** "`piece_origin` names it" should read "`piece_origin` names it with the program `gigradar`". The table also holds other origins, for example the notes of corrections (`src/load.ts:263`), and rows for suggestions (`src/record.ts:364`).
- **L52:** `suggestIn` parses with `NewKeptChangeSchema`, which is built from positions too (`src/record.ts:81`, `:274`). Add: "and joins `NewKeptChangeSchema`, or `suggestIn` refuses a tie before it can branch".
- **L57:** today taking back a yes stops when a later yes changed the same fact (`src/record.ts:1017-1018`) and reads `undo.nodeId` throughout (`:1020`). Add: "a tie's undo is branched at the top of `takeBack`, and a tie is never the 'later yes' that blocks a fact".
- **L202:** "`acceptOne` does the same for each new yes" stands after the checks before the rename. Say: "`acceptOne` writes the same edge for each new yes and enters its copied passages in `piece_copy`"; security item 3 names step 2 as well as step 1.
- **L202:** "A missing one is made, `proposed`": by `stateOf` that employer waits (rule 6) while its edge is the owner's. Add where it is answered: "it waits on its job card".
- **L75:** say when papers already in the twin are checked by their words: "at the upgrade to format 10, before the list is first shown", and that a paper held then takes its evidence out as a held recording does. Otherwise a story checks only new papers.
- **L129 (D57):** the branch has five routes and no MCP tool. Say which are shut: "`run`, `set`, `undo` and `rate` answer 'not yet'; `look` may answer".
- **L169:** "first one for each dated job that has any, … up to 12 wide or 8 on a phone" does not say what happens with more dated jobs than rows. D31 says the earliest are always in. Add: "with more jobs than rows, the earliest first, the rest under 'All'".
- **L240, release (b):** from step 4 the reader no longer fills a certificate's `skills` (L92), and ties cannot be answered before (c). So between (b) and (c) a yes to a certificate on Waiting brings no skill. Say so in the row, or keep filling `skills` until step 6.
- **L281:** "the same answers before and after the upgrade" cannot hold for the employer lookup (the upgrade adds edges) or for an edge whose evidence is all held (rule 1). Add: "except the employer edges the upgrade adds and edges that `edgeShown` hides".
- **Brief F (L231):** name the giver's card and "No employer named"; both are built in step 6 and no brief lists them.
- **Voice (L214, L245 "none planned"):** security item 13 copies the voice file into the twin by its hash, and vt-13 must know what a voice was trained on. Say where that is kept (a file in the twin folder, like the reading's progress), or that it is format 11.
- **Security items taken over by reference:** L286 says the items are the review's, so these hold without being written out: "upgrades and passes do not count as owner edits" (item 6), lessons written to a file (item 5), "a failed delete says so" (item 10), addresses that differ only in their query (item 12), the backup saying whether the voice file is in it (item 13). A story writer who reads only the draft will miss them; one line at L133 and in rows 10, 12 and 13 would carry them.
- **Small:** PR 210 and the branch both bring `src/recording-hold.ts`; rt-27 merges after (a), so the second one meets the first. The branch must also read past tie rows from step 2 on, though passes are shut.

Checked and found as the draft says: the timeline shows five themes by talk (`web/src/screens/Timeline.tsx:22`, `:188`); the twin format is 8 here and 9 on the branch; `KeptChangeSchema` picks options by position and `facet` is the last (`src/record.ts:59-63`); `mcp.ts` takes `ChangeSchema`, so a neighbour cannot send a tie (`src/mcp.ts:159`); a yes keeps the employer as an attribute and screens read edges (`src/record.ts:688`, `src/owner.ts:90-98`); the fetcher refuses nothing by host after a redirect (`src/material/page.ts:225-236`). Not checked again: Mnemosyne's repo, `llama-server`, and the claims about `find_index` and `connections.ts`, which rounds 1 and 2 and the architect read.

For the next gate: `ui:major` stands as before. U1 touches what leaves the twin toward a neighbour and a resume after an automatic pass (`security:plan-audit`, for the story of step 3 and of step 7).

## Out of scope (this pass)

Grill does NOT propose solutions, score quality, gate work, or prioritize findings. Each finding ends with a question for the planner; the planner's job is to revise the draft (or document accepted deviations) before stories are written.
