# Architect review of the delivery plan

31 December 2026. Reviews [career-vertical-plan](career-vertical-plan.md) and [career-horizontal-plan](career-horizontal-plan.md) against the code here, pull request 210 (4a5a785) and pull request 212, which is rt-27 (720420e, "212" below). Read, not run; the chains in part 6 are computed from the plan's own `dep` column. "Now" means a story that waits for no other story.

**In short.** The order is sound and the slices are real. Four things block: format 10 lacks columns and freezes more than tables (1); one story leaves dev leaking (2); the whole engine of rt-27 stands before release (b) without being used there (3); several stories that may run together write the same file (4). With the changes below, (b) waits for a shorter line and eight pieces can start now.

## 1. Format 10 is not complete (question 3). Blocks

**The JSON is part of the format, not only the tables.** `KeptChangeSchema` is strict and is parsed for every waiting row (`src/owner.ts:477`, `src/career-cards.ts`). A new `do`, or one new field in a tie or a fact, stops the (b) app exactly as a new table would. rt-40 must freeze the claim shapes too.

| What | Columns | Why |
| --- | --- | --- |
| `piece_copy` | `copy_id` INTEGER PRIMARY KEY, `original_id` INTEGER NOT NULL; index on `original_id` | D50. Always the first original, never a copy of a copy. An original that is gone: the copy is held |
| `paper_holds` | `document_id` PRIMARY KEY, `state` (held, free), `by` (owner, words), `reason`, `rule`, `looked_at` | D48, D69. **No row means "not looked at"**, and `toRead` gives it none out. `rule` lets a better check look again without undoing the owner's "free" |
| `held_evidence.source` **(missing)** | TEXT, null for old rows | Today a quote remembers only a `recording_id` (`src/home.ts:128`). A piece that quotes a held *paper* could be held, but never let go: 210's `evidenceHolds` keeps a row with no recording id for ever |
| `undone` | `suggestion_id` PRIMARY KEY, `print`, `press`, `by` (owner, auto), `undone_at`; index on `print`, on `press` | D52 needs the print. **D35 also needs the set**: "Take it in again" brings back the same ties, but `waitAgain` clears `undo` (`src/record.ts:1079`). `press` is that set. On forget, move the print to another row that says the same, else it goes |
| `question_answers` | `question` TEXT PRIMARY KEY (a print), `kind`, `about` (`node:12`, `edge:7`, null), `answer`, `suggestion_ids`, `undo`, `state` (answered, later), `answered_at` | D30. No names in it. `later` because the owner may skip and come back. The print must not change when a paper is added |
| `auto_accepts`, `auto_ratings`, `auto_passes` (format 9) | `target` TEXT for `node_id`; no `line_name`, `employer`; `pass_id`; index on (`target`, `state`) | D51. 212 still has all the old names (`src/home.ts` there) |
| indexes on `suggestions` | (`state`, `json_extract(what,'$.do')`, `id`); (`json_extract(undo,'$.nodeId')`) and the two edge ends, where `state='yes'` | S6: a page of 50 must skip ties in SQL. S4: each take back reads all yeses (`src/record.ts:1017`) |

**Claim shapes to settle before (b):**
- The tie's far end lacks `issuer` and `credentialId`. D29 makes two certificates of one name when the numbers differ; `{kind, name, employer?, from?}` cannot say which. Add both, optional.
- **Version of a certificate.** The design writes a `version`; the code keeps it in the name (`src/certificates.ts:3`) and `fact` has no such field. Keep it in the name, and "Which version?" renames. Otherwise the field must come in now.
- **Joining two names (rt-84, slice 2)** has no place for its undo, and "no format planned" is then not true. Do not guess a table now: write in the plan that slice 2 may be format 11.
- `find_index` can only be searched by link with a full read (210 says so in `indexEvidence`). If rt-45 misses S7, a table (`link`, row) belongs in format 10. Measure before (b).

**Change:** rt-40 holds this list and an SQL test per table. It need not build store functions for `undone` and `question_answers`: a function no one calls proves nothing. Instead, walk rt-64's and rt-67's criteria through the columns on paper, before (b).

## 2. A story that leaves dev wrong (question 1). Blocks

- **rt-41 before rt-42 leaks.** rt-41 copies passages onto edges; until rt-42, "who may see it" is read by the copy's own link, so a private piece reaches a neighbour. rt-42 needs only the table and can be tested with rows made by hand. **Change:** rt-41 depends on rt-42; build side by side, merge rt-42 first.
- **rt-46 must also change `src/review.ts`.** A tie row would be asked as a level question. The horizontal plan says so (its section 3), V2's file list does not. **Change:** name it in rt-46.
- **rt-58 takes a certificate's skills away until (c)** (V5, "a yes to a certificate brings no skill"). That makes (b) worse than today. **Change:** D37 moves to rt-63, where the card can answer the tie.
- **Who opens the passes?** rt-66 "opens nothing until rt-28", but no story has the line. **Change:** the last part of rt-28 opens them, as a criterion.

## 3. rt-27: only its tables belong before (b) (questions 4, 6). Blocks

212 is 1,342 changed lines on top of 210, and none of D63's changes are in it yet: `node_id`, `line_name` and rounds stand, nothing is shut, `Settings` default to on with an open `run`, a refused line is remembered by a key that changes, and a summary is taken in (`acceptAutoCareerLineIn`, against D54). `autoLessons` also writes names into a file by default.

Release (b) uses none of it. Only the numbers 9 and 10 tie them.

**Change:** split.
- **rt-27a:** `accepted_by`, the three tables, the upgrade step 8→9, forget. About 150 lines; right after (a).
- **rt-27b:** engine, routes, command, shut by D57, on the date rule of rt-64a (part 5). It merges any time before rt-66, after rt-56, which changes the grouping it uses. Lessons and rating routes go to rt-86.

This also ends point 10.2 of the plan (a date rule of its own in rt-27).

## 4. Two stories, one file (question 2)

| File | Stories that may meet | Change |
| --- | --- | --- |
| `src/held.ts`, `src/recording-hold.ts` | rt-54 (Reading) with rt-42, rt-45, rt-51 (State) | rt-54's store and gate move to the State lane: 45, 42, 54, 51 |
| `src/forget-twin.ts`, `src/forget.ts` | rt-45 (forget speed, State) with rt-41, rt-47 (Record) | the speed part of rt-45 goes to rt-47 |
| `src/owner.ts` | rt-05 is not in the fixed order, but its story file changes `owner.ts` (`rt-05-tray.yaml`, `files_to_modify`) | order: 56, 46, 05, 52. Better: the tray's reads in a new `src/untied.ts` |
| `src/review.ts` | rt-46, rt-52, rt-56 | order: 56, 46, 52 |
| `src/career-cards.ts`, `src/record.ts` | rt-27b, rt-66, rt-67 (Cards) with rt-59 (Record) | add rt-27b, 66, 67 to the `record.ts` queue |
| `src/material/suggest.ts` | rt-54 (check before each part is sent), rt-58, rt-59 (the mark, `:275,344`), rt-72 | order: 54, 58, 59, 72; the plan names two of four |
| `src/upgrade.ts` | rt-43 with rt-41 | rt-43 in its own `src/upgrade-back.ts` |
| `src/ties.ts` | rt-57 with rt-46, rt-47 | rt-57 in its own `src/tie-heading.ts` |
| `src/material/read-all.ts` | rt-54, rt-62, rt-73 | "longest of a family first" goes from rt-62 to rt-73, its only user |
| `web/src/screens/Waiting.tsx` | rt-18 and rt-28: neither depends on the other | rt-28 depends on rt-18 |
| `web/src/api.ts` (993 lines), `src/app/server.ts` | every story with a route | `src/app/routes/` does not exist yet, so four stories would each invent it. One small story now: the routes folder with one example moved, and types per route in `web/src/api/` |
| `docs/ARCHITECTURE.md`, `epic.yaml`, `CHANGELOG.md` | all | one paragraph per story under its own heading; the release story writes the changelog |

## 5. Dependencies, splits, joins (questions 1, 4)

**Can go:**

| Edge | Why |
| --- | --- |
| rt-39 ← 46 | people and papers need no tie. The fixed answers go to rt-60 |
| rt-43 ← 41 | putting back `twin.db.before-format-*` works from format 8 today, and forget already cleans those files (`src/forget.ts:201,512`). It can start now |
| rt-45 ← 40; rt-46 ← 45 | `sourceHeld` comes with 210; the marker test grows by story |
| rt-51 ← 45, 46 | `edgeShown` and `stateOf` read edges, `accepted_by` and the log: rt-27a is enough |
| rt-56 ← 46 | grouping is slow today; it must be *before* ties |
| rt-57 ← 46 | a function over text |
| rt-58 ← 47 | no one can refuse a tie on a screen before (c). (b) itself waits for rt-47 |
| rt-62 ← 52, 59 | it needs rt-56 only (same file). Then `connections.ts`: 62, 52 |

**Must be added:** 41 ← 42; 46 ← 56; 28 ← 18; 66 ← 52 (D40; today it comes only through rt-62).

**Too large, split:**
- **rt-40:** *40a* content check, free space, flush (`src/upgrade.ts`; no new format, start now); *40b* tables and shapes.
- **rt-46:** *46a* `src/ties.ts` without a database write: schema, `RELATION_OF`, keys (start now; rt-48 and rt-57 build on it); *46b* suggest, yes, take back.
- **rt-41:** the title rule ("Title at Employer") goes to rt-68; nothing before needs it.
- **rt-54:** *54a* the hold and its gate; *54b* the look by words and the first start. The second is a list of words to tune and should not hold up the first. Both before (b).
- **rt-64:** *64a* the D30 table as one function, `src/conflicts.ts` (start now); *64b* questions and answers.
- **rt-28:** *a* log, undo, "Take it in again" in Waiting; *b* switch, notice on Home, opens the passes.

**Too small, join:** rt-65 into rt-18's last pull request; rt-44 stays alone, since it waits for brief I. rt-12 with rt-87.

**Right as they are:** rt-42, 47, 48, 49, 50, 55, 63, 66, 67.

## 6. The shortest path to (b) (question 6)

| | Longest line to (b) | Stories |
| --- | --- | --- |
| Plan | 26 → 29 → 27 → 40 → 41 → 46 → 48 → 50 → 05 → 60 → 61 | 11 |
| Changed | 26 → 29 → 27a → 40b → 42 → 41 → 46b → 47 (or 58) → 60 → 61 | 10; rt-42 is built beside rt-41, so nine in time, and 27a, 42 and 46b are far smaller than what they replace |

(c) goes from 14 to 11 and the owner's test (d) from 17 to 14 (rt-28 counted once).

**Start now, waiting for nothing:** 40a, 43, 46a, 64a, 39 (small part), the routes story, 89, 96. After (a): 27a, 45, 56, then 62.

**Leave (b) for (c):**
- **rt-52 and rt-53.** No tie can be answered on a screen in (b) and no pass runs, so no taken-in edge exists for a reader to misread. What (b) does need is that a held edge is silent in *every* reader, because the upgrade makes employer edges: put that call into rt-51. This moves part of D43's step 3 behind step 4. **The planner decides**; if D43 stands as written, both can still run beside the line above, from rt-51 on, without making it longer.
- **rt-05.** Until then a technology with no place stands where it stands today.
- **rt-59**, except the version in the mark, which goes to rt-58. It serves reading everything (rt-73).

**Must stay in (b):** 47 (forget), 51, 54a and b, 55, 43, 44. A breaking release without them is not honest.

## 7. Over-built, or for after (d) (question 5)

| What | Change |
| --- | --- |
| **rt-69, rt-70** (site list, 60 requests, site maps, limits) | after (d). One address already works (`web/src/parts/FromWebsite.tsx`), and the résumé PDF can be added as a file. The planner takes the few pages in rt-76, so O7 holds for the test. It moves D16 and D32 to the next release, and the riskiest fetcher work with them |
| rt-39: 100 papers, 17 years | two parts: two early jobs, three papers and the hostile one for (b); the hundred for rt-75 |
| rt-55: the list of what would be sent | to rt-74. In (b) papers are read one by one; the opened paper says held or not |
| rt-64b: undo of an answer, "one job or two?" | (c) ships a disputed line with both sides and no tick; the question may follow in (d) |
| rt-71: the typed certificate | after (d); needs no format. "The certificate itself is not on file" stays |
| Ratings, tally, lessons file in 212 | slice 2, rt-86 |
| rt-72: interview answers and own turns | keep notes for (d); the rest may follow |

Do not cut: rt-67's lasting undo, rt-62, rt-66 for ties, rt-73 and rt-74. Without them the owner finds the same fault again.

VERDICT: flag

Changes, one line each:
1. rt-40: add `held_evidence.source`, `undone` with its press, `later` in answers, the indexes; freeze claim shapes as well as tables.
2. Tie far end: add `issuer` and `credentialId`; decide that a certificate's version stays in its name.
3. Say that slice 2's join may need format 11.
4. rt-41 waits for rt-42.
5. Split rt-27: tables before (b), engine before rt-66; rating and lessons to rt-86.
6. rt-46 changes `src/review.ts`; rt-56 goes before it.
7. D37 moves from rt-58 to rt-63.
8. Drop: 39←46, 43←41, 45←40, 46←45, 51←45/46, 56←46, 57←46, 58←47, 62←52/59. Add: 46←56, 28←18, 66←52.
9. Fix the file queues of part 4; one small story for `src/app/routes/` and `web/src/api/` first.
10. Split rt-40, 46, 54, 64, 28; join rt-65 to rt-18 and rt-12 to rt-87; title rule to rt-68.
11. (b) without rt-05, rt-59 and, if the planner agrees, rt-52 and rt-53, with `edgeShown` in every reader by rt-51.
12. After (d): rt-69, rt-70, the typed certificate; smaller rt-39 and rt-55 for (b).
13. The last part of rt-28 opens the passes.
