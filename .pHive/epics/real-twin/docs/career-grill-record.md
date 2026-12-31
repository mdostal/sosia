# Grill Record — real-twin (the career is in the twin)

**Source draft:** `.pHive/epics/real-twin/docs/career-design-discussion.md` (second draft, commit 334e8ff)
**CONTEXT.md substrate:** present
**inconsistency_risk_signals:** present (`career-research-brief.md`, 28 signals)
**round_number:** 2
**unresolved_count:** 9
**Generated:** 2026-12-31T17:34:50Z

Run by the tpm persona, who did not write the draft. Read against `career-request.md` (O1-O16, D1-D47), both reviews, round 1 (`career-grill-record-round-1.md`), `.pHive/CONTEXT.md`, the code of this worktree and the branch `origin/pant-4792-auto-accept` (read with `git show`). D46 and D47 are newer than the draft and are counted as settled. No code was run, no twin was opened, and pull requests 208 and 210 were not read.

"L" is a line of the draft. Code is cited as `file:line` in this worktree; "branch" means `origin/pant-4792-auto-accept`.

## Summary

- Vocabulary mismatches: 1 finding
- Hidden assumptions: 3 findings
- Unresolved tensions: 3 findings
- Convention violations: 1 finding
- Posture mismatches: 1 finding

Of the 34 findings of round 1, 29 are answered and the answer holds. Two answers do not hold against the code (V1, U11). Three hold but leave a rest that is a new finding here (H1, H2 with U9, U8). The new findings come mostly from D47 meeting the order of steps, and from one fact the draft does not know: after the switch, everything imported is stored `proposed`.

## Round 1, finding by finding

| Id | Answered in the text? | Holds against the code? |
| --- | --- | --- |
| V1 | yes, L15-17, D19 | **no**: see V1 below |
| V2 | yes, L15, L19 | yes |
| V3 | yes, L11, L23 | yes |
| V4 | yes, L18 | yes (the briefs still say "round", see Notes) |
| H1 | yes, L62, D21 | the rule is code now; its reach has no end: H1 below |
| H2 | yes, L124, step 6 | yes for work at an employer; not for other far ends: H3 below |
| H3 | yes, table at L68-75 | yes |
| H4 | yes, L142 | yes |
| H5 | yes, L142 | yes |
| H6 | yes, L142 | yes: a fact without the owner's yes is put on its employer's card (`src/career-cards.ts:168`) |
| H7 | yes, L109, D25 | yes, once V1 says what "automatic" is (`src/owner.ts:150-157` reads no state today) |
| H8 | yes, L90, L208 | yes |
| H9 | yes, L64, D27 | yes; one paper can be read from the window today (`src/app/server.ts:1173`), so step 4's check works before step 9 |
| H10 | yes, L142, D28 | yes |
| H11 | yes, L94, D29 | yes (`src/certificates.ts` is the reader) |
| H12 | yes, L92, D30 | yes |
| U1 | yes, L122-124 | yes (`web/src/screens/Timeline.tsx:22`, `:188` is what changes) |
| U2 | yes, L122, L124 | yes |
| U3 | yes, L160-173 | yes |
| U4 | yes, L94, D32 | yes |
| U5 | yes, L124, L146 | yes |
| U6 | yes, L229, D34 | yes, it can be tested |
| U7 | yes, L55, D35 | yes |
| U8 | yes, L90, D36 | the count is settled; what is drawn is not: U3 below |
| U9 | yes, L64, D37 | the field is settled; where the yes is given is not: H3 below |
| U10 | yes, L53, L180, D38 | yes |
| U11 | yes, L154 | **no**: see H2 below |
| U12 | yes, L150 | yes |
| U13 | yes, L57 | yes |
| C1 | yes, table at L104-118 | yes, once V1 says what "automatic" is |
| C2 | yes, L40-48, D41 | yes (`src/graph/schema.ts:38-50`; the store checks no kinds, `src/graph/store.ts:522-525`) |
| C3 | yes, L126, L212 | yes as a plan; `epic.yaml` still ends at rt-25, which the draft says |
| P1 | yes, table at L128-138 | the order holds; D47's releases cut it in new places: U1, U2, C1 below |
| P2 | yes, L158, D44 | yes for the last release only: U2 below |

## Vocabulary mismatches

- **V1** — "Taken in" is defined as stored `proposed`, and so is everything the owner brought from GigRadar.
  - Draft location: L16-17 ("taken in … stored `proposed`, named in the automatic log"), L102 ("A taken-in edge must never read as the owner's"), L106-111 (readers: "an automatic edge", "only the owner's edges", "leave out automatic edges", "give the state"), L122 (a span has one of five states), L142 ("an unconfirmed imported edge waits")
  - Reference: D19, D40. The switch sets every imported fact and edge that was confirmed in GigRadar to `proposed` and keeps the yes only in `piece_origin.said_yes` (`src/switch.ts:262-271`; `src/owner.ts:171` shows it as "GigRadar says you confirmed this"). The readers named in the table look at no state today (`src/owner.ts:150-157`, `src/twin.ts:440`, `src/skills.ts:77-84`). So after slice 1 a `proposed` edge can be: taken in by a pass, imported with GigRadar's yes, imported without one, made by the upgrade, or dropped there by a forget (L57). Only the first is in the automatic log.
  - Why a story writer builds the wrong thing: "tell states apart" read as "`proposed` is not the owner's" takes every imported job out of resumes, out of a neighbour's `how: "job"` and out of the years, on exactly the twin the owner will test. Read the other way, a span cannot say which of the five states an imported edge has, and if it "waits" there is no waiting row to say yes to.
  - Question for planner: by which stored fact does a reader tell "taken in" from the other `proposed` edges (the state, or the log), which of the five states does an imported edge have with and without GigRadar's yes, and where does the owner answer one?

## Hidden assumptions

- **H1** — The heading rule assumes a heading stops by itself.
  - Draft location: L62 ("the nearest earlier line that names an employer or role found in this paper, with no other such line between"), L208 ("A heading can mislead … two papers by one author can repeat the mistake"), L158 (the check takes a tie in with two distinct sources)
  - Why this matters: only another job line ends a heading's reach. A list of skills, an education block or a line about hobbies below the last job of a paper has no such line above it but that job. A resume lists the newest job first, so the last heading is the first job: the whole skills list passes the code check as "used at the first job". The website and a resume are distinct sources with the same build (D32 joins them only when the page is nearly the resume), so `careful` takes those ties in. That is a made-up answer to O1 and O2. `partsOf` carries the line into the next part without knowing where its block ended (`src/material/suggest.ts:166-178`). The draft names the risk in part 4 and gives no rule and no test row for it; the verification list (L228-232) has no heading case at all.
  - Question for planner: what ends a heading's reach besides the next job line, and which test row shows that a skills list under the last job makes no tie?

- **H2** — "The voice waits only for the packed `llama-server`" is not what the code and the voice epic say.
  - Draft location: L154 ("It waits only for the packed `llama-server`. The training script writes a GGUF add-on"), L212 ("the voice reuses `voice-training` vt-13 and vt-14"), L272
  - Why this matters: the training script writes a PEFT add-on and nothing else (`training/voice.py:132-138`); no file in the repo makes a GGUF from it, and the voice epic only names an outside script that needs torch and transformers (`.pHive/epics/voice-training/docs/research-brief.md:122`). vt-14 ("Serve a voice, with both checks") is pending and depends on vt-10 and vt-11, both pending; vt-13 depends on vt-12 and so-16 (`.pHive/epics/voice-training/epic.yaml:84-116`). So either the voice waits for five stories of another epic, or this epic builds its own serving and checks and doubles vt-13 and vt-14.
  - Question for planner: which story makes the file Settings takes, and are vt-13 and vt-14 built here without vt-10 to vt-12, or does the voice wait for them?

- **H3** — Every tie is assumed to have a job card to be answered on.
  - Draft location: L58 ("`countWaiting`, `listWaiting` and `review.ts` leave ties out: no row of their own"), L64 ("ticked under the certificate on its card"), L114 ("ties as ticked lines under their far end"), L46-47 (skill → client, skill → certification)
  - Why this matters: a card is one employer, and its lines are employer, role, project and outcome only (`src/career-cards.ts:18`, `:145-146`). A certificate has no career card; it is a row on Waiting today, and ties are taken out of Waiting. The same holds for a tie whose far end is a client, and for work on file with no employer. In slice 1 such a tie is drawn with `?` and has no place for a yes; "Say where" is slice 2 (L146). D37 moved a certificate's skills from the certificate's own yes into ties, so today's one press becomes none.
  - Question for planner: on which screen of slice 1 does the owner say yes to a tie whose far end is a certificate, a client, or work without an employer?

## Unresolved tensions

- **U1** — D47 releases the pass engine twice before its screen and its source count.
  - Draft location: L126 ("Then rt-27 (format 9)" before step 1), L134 (step 5: distinct sources), L136 (step 7: passes, switch, log, undo), L79 ("`distinctSources` replaces the three ways of counting")
  - Tension: D17 says no pass starts in the app before switch, log and undo are on a screen, and D4 says tailored copies count as one. rt-27 merges before step 1, and D47 puts a release after steps 3 and 6. The branch starts a pass from `POST /api/auto/run` and `sosia auto run` (branch `src/app/server.ts:968-1005`, `src/cli.ts:360`), it is on unless turned off, and its `distinctSources` is the number of different contents, nothing more (branch `src/career-cards.ts:70-72`). Nothing starts a pass by itself, which is good. But the first two releases carry a pass that anyone at the terminal or any caller of the route can run, with no log on screen and with two tailored resumes counted as two.
  - Question for planner: in the releases after steps 3 and 6, can a pass be started at all, and if it can, with which count of sources and which way to see and undo it?

- **U2** — What the first two releases show, and what checks them, is not written.
  - Draft location: L9 ("Each is a release"), L126 ("Slice 1 is one release"), L128-138 (one check per step), L158 (the check that stands for the owner), L177-183 (one row for slice 1)
  - Tension: these lines must be brought in line with D47 in any case. Beyond wording: after step 3 the group "What you worked with" is built (step 2), and no reading asks for ties before step 4, so in the first release it can only be empty. Its empty state is a button to "Read my papers" (`career-ui-review.md` 1.1), which is step 9. After step 6 the ties and the job card are there, and reading is still one paper at a time. D44's check needs a pass, so it can pass only in the last release; D47 wants each release "complete in itself and tested".
  - Question for planner: for the release after step 3 and the one after step 6, what does the owner see in "What you worked with", and which check on the made-up twin stands for each?

- **U3** — One use per stay, and "the project comes first", draw two different things.
  - Draft location: L122 ("A dated project comes first, then client, role, employer"), L124 ("filled for a project's dates, outline for the job's"), L219 with D46 (2) ("the job's years in outline, each dated project filled inside it")
  - Tension: when the only tie of a technology at a stay is to a six-month project, L122 gives one span, the project's. D46 (2) draws the job's years in outline around it. The outline says "from your time at …" for years that no passage speaks about (D2: the time comes "by a passage that says so"). The architect's rule was the first reading ("shows the project; the job is in 'via'"). `spans` and brief B are both written from these lines.
  - Question for planner: when a technology is tied only to a dated project, is the job's outline drawn around it, or only when a source ties it to the job or the employer itself?

## Convention violations

- **C1** — Format changes are breaking releases, and the draft calls every release a plain minor one.
  - Draft location: L9 ("Each is a release by the updater, minor version"), L126, L142 ("The release note says an old running copy … stops answering")
  - Convention: `CLAUDE.md`: "Mark a breaking change with `!` in the subject (`feat!: ...`); updaters hold those back." The updater installs nothing breaking until the owner agrees, and its own example is a new twin format (`src/__tests__/update.test.ts:70`, `:213`; `scripts/package:249`).
  - Evidence: format 9 (rt-27) and format 10 (step 1) both make an older Sosia refuse the twin (branch `src/home.ts:125`). With D47, format 10 goes out in the first of three releases, and the draft does not say in which release format 9 goes out. The upgrade section knows one format for the whole slice, but steps 4 to 9 store new things after it is released: a reading that survives a restart and remembers Stop (L64), the widened log (L98), the list of site pages (L94).
  - Question for planner: which of the releases before and inside slice 1 are `feat!` and wait for the owner's agreement, and does anything stored in steps 4 to 9 need a format of its own after format 10 is out?

## Posture mismatches

- **P1** — Three pieces of work that the order rests on have nobody who does them.
  - Draft location: L98 ("Before rt-27 merges it needs …": the log's `target`, "pass" for "round", `forget` reaching the kept names, the D30 date rule), L150 ("Mnemosyne needs, in its own repo and first": release, parent watch, wipe, instance id, score floor), L160-173 (briefs A to H "are drawn and checked before their screens")
  - Posture reference: tpm, "Nothing silently falls off the plan"; request L3, "every number must be covered by a story"
  - Evidence: PANT-4792 is in progress in another hand, and its branch still has `node_id`, `round_id` and "round" in its words (branch `src/auto-accept.ts:249`, `:295`, `:332-337`). The four changes are asked of it and are in no ticket the draft names. Mnemosyne's five changes are in another repo with no ticket. The eight briefs gate steps 2, 6, 7 and 9 and have no story, no number and no place in the nine steps.
  - Question for planner: who carries each of the three (ticket or story), and what do step 1, step 7 and slice 3 do when theirs is late?

## Notes

Small things, and places where the draft only has to be brought in line with D46 and D47. None is counted.

- **D46 (1):** L218 still says press and focus only; pointing is now in slice 1 for the new rows. L193 (O5, "2") and the brief table (L166) should say so.
- **D46 (5):** L222 says step 9; it is step 8. L137 (step 8) does not name the owner's own turns.
- **D46 (2) to (4):** part 6 still lists them as open; they are settled. L3 says "D1-D45".
- **D47:** L9, L126, L177-183 and L230-232 speak of one release for slice 1 (see U2).
- **D46 (4):** a certificate with no skill stands in the years and in "Not tied to any work". The tray's rule is that what is drawn and what is in trays adds up (`career-ui-review.md` 1.2); this piece is counted twice. And a certificate is never tied to work at all (L50), so the tray's name says something odd about it.
- **Briefs:** L162 says to read "pass" for "round", but the brief texts are what `/plugin-hive:design` is given, and brief D asks for a log "by round and job". The drawings will say "round" unless the texts change.
- **Step 2 waits for briefs A and B** (L131), and the steps are in order. D31 says data stories do not wait. The plan should say that steps 3 to 5 may go on while step 2's screen waits.
- **Dev between steps 1 and 2:** format 10 arrives with step 1, the tie claim with step 2. A dev twin at format 10 opened by a step 1 build throws on a tie row. Only dev sees it, since both are in one release.
- **The re-read table** (L68-75) has no row for a tie: a waiting tie, a tie with a yes and a refused tie met again by a newer reading. The rules at L52 and L56 give the answers; the test should hold them.
- **"A later story widens it to ties and every kind"** (L98) has no step. D44 needs it by step 7.
- **Concepts and methodologies:** L44 writes `uses_skill` to them; the shared graph's comment names only a skill as its far end (`src/graph/schema.ts:40`). Nothing enforces it (`src/graph/store.ts:522-525`), so it is a wording matter for the fix-in-both rule.
- **"Questions under 10 after 100 made-up papers"** (L230): the rich made-up career is not said to have 100 papers.
- Checked and found as the draft says: the timeline picks five themes by talk (`Timeline.tsx:22`, `:188`); years are read with no look at the state (`owner.ts:150-157`); only a second `role_at` edge removes written dates, a `part_of` to a client does not (`store.ts:208-228`); matching scopes by edges to an employer only (`suggestion-identity.ts:71`); the branch is format 9 and no pass starts by itself.
- For the next gate: `ui:major` stands as in round 1. V1 and U1 touch what leaves the twin toward a neighbour and what is taken in without a yes (`security:plan-audit`).

## Out of scope (this pass)

Grill does NOT propose solutions, score quality, gate work, or prioritize findings. Each finding ends with a question for the planner; the planner's job is to revise the draft (or document accepted deviations) before stories are written.
