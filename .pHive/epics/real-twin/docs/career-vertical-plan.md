# Vertical plan: the career is in the twin

31 December 2026. Epic `real-twin`. It cuts [career-horizontal-plan](career-horizontal-plan.md) (layers L1 to L16) into increments that each leave the app working. Fixed and not reopened: the order of D43, the releases (a) to (d) of D60, D64 and D65; then slice 2, slice 3 and the voice. From [career-design-discussion](career-design-discussion.md), [career-request](career-request.md) and the three reviews. "Item" and "S" numbers are the [security review](career-security-review.md)'s; † is a starting value (D67), tested and tuned by its story; the 0.5 s for an opened job and for a find, and the slow paragraph of the voice, are this plan's own. Made-up names only.

## 1. Slicing strategy

- **Increments:** 20 (V0 to V19) and one design track. **Stories:** 72 new (rt-29 to rt-100), 3 tickets that get story files (rt-26, rt-27, rt-28), 5 old ones extended (rt-05, rt-07, rt-12, rt-16, rt-18).
- **What a slice is here:** one step of D43, cut across the twin file, the claim, the readers, a route and a screen, merged to dev and working. A release gathers steps: (a) before, (b) after step 4, (c) after step 6, (d) after step 9.
- **The first slice that proves the idea is V2:** one tie, handed in by a test, puts one technology into the years of its job on today's timeline. No model, no card, no pass. V0 and V1 clear the way for it and each change what the owner or a test can see.
- **Order inside slice 1** follows what must be safe before the next thing exists: readers tell states apart (V3) and papers can be held (V4) before a paper is read for ties (V5); sources are counted honestly (V6) before one yes takes a job (V7); the screen with log and undo opens the passes (V8); only then the many sources (V9) and the one press that reads all (V10).
- **Screens wait for briefs; data does not** (D31). Every data story names the screen story that shows it.
- **A story is one pull request**, under about 800 changed lines. Methodology `tdd` for every story that changes code. A design story runs `/plugin-hive:design` and `/plugin-hive:design-review`. A live story is a list of steps on the owner's own twin, done by the planner, with a checked backup first and counts only in its report.
- **Two rules that let agents work side by side.** (1) A new route lives in its own file under `src/app/routes/` and costs one line in `src/app/server.ts`; a new screen part lives in its own file under `web/src/parts/` and costs one line in its screen. (2) Six files are queues, one story at a time in the order of section 3: `src/record.ts`, `src/career-cards.ts`, `src/owner.ts`, `src/material/suggest.ts`, `src/upgrade.ts`, `web/src/screens/Timeline.tsx`.

## 2. Vertical slice plan

### V0. Release (a): what is ready goes out (before slice 1)

- **Works after:** held recordings stay out everywhere, the rest of a LinkedIn export is read, a passed test never lowers a level. The owner sees more of LinkedIn. Format stays 8.
- **Stories:** rt-26, rt-29. **Layers and files:** L4 `src/recording-hold.ts` (210), L5 `src/material/linkedin.ts` (208), L14 `CHANGELOG.md`.
- **Waits for:** pull requests 210, 208, 211 and PANT-4798, all by their own builders.
- **Not yet:** any new format, any tie. **Verified by:** their own tests; `scripts/verify`; the updater brings it to a made-up own twin.
- **Limits:** none new. **Commit:** "release: held recordings stay out, the rest of LinkedIn". **Size:** small (a release and a check).

### V1. Step 1: every job names its employer; the twin can go back (format 10)

- **Works after:** on an upgraded made-up twin each role, project and result that named an employer has its edge, shown on today's timeline and Record; `sosia upgrade back` puts the old file back and says what is lost.
- **Stories:** rt-27 (shut), rt-40, rt-41, rt-42, rt-43, rt-44, rt-45. **Layers and files:** L1 `src/home.ts`, `src/upgrade.ts`, `src/cli.ts`; L3 `src/record.ts` (`acceptOne`, `moveEmployer`), `src/suggestion-identity.ts`; L4 `src/for-others.ts`, `src/sides.ts`, `src/held.ts`, `src/__tests__/held-fixture.ts`; L9 `web/src/screens/Settings.tsx` (rt-44 only).
- **Waits for:** V0 out, then rt-27 merged (9 before 10) with its changes checked by the planner (D63); brief I for rt-44 only.
- **Not yet:** ties, spans, paper holds on a screen. The format may still grow until (b).
- **Verified by:** upgrade from 8 and from 9 with every yes kept and dates unchanged; a stop at every step; the old app refuses the new file and opens the old one; copies asked as a neighbour, in the public copy and per side after the original changed; the marker word through all ten held states; `run`, `set`, `undo`, `rate` answer "not yet".
- **Limits:** items 3, 4, 7, 10; S7: forget with three backups in 5 s with progress per backup; item 14 for the way-back route (this computer only).
- **Commit:** "feat!: format 10, each job has its employer edge". **Size:** large (7 stories).

### V2. Step 2: one tie, by hand, on today's timeline (the proof)

- **Works after:** a test hands in "this technology was used in this role"; after a yes the technology stands in the role's years under "What you worked with", with "from your time at …"; no, take back and forget each leave every table as before. The rich made-up career opens behind a flag.
- **Stories:** rt-46, rt-47, rt-48, rt-39, rt-49, rt-50, rt-05. **Layers and files:** L3 new `src/ties.ts`, `src/record.ts`, `src/suggestion-refusals.ts`, `src/forget-twin.ts`, `src/owner.ts` (wording, counts); L7 new `src/spans.ts`, `src/app/routes/spans.ts`; L9 new `web/src/parts/Explain.tsx`, `YearsOfUse.tsx`, `Trays.tsx`, `web/src/parts/Marks.tsx`, `states.ts`, `Timeline.tsx`; L13 `src/demo.ts`.
- **Waits for:** V1; briefs A and B for rt-49, rt-50 and the fourth tray of rt-05. The data stories merge without them.
- **Not yet:** a paper that makes a tie; an answer to a tie on a screen (cards come in V7, and the screen says so).
- **Verified by:** one table test comparing every table before and after suggest, yes, take back; no, then the same pair from a second paper (seen) and another job (added); yes, then forget; a role made by a yes, a tie, the role taken back, no orphan evidence; an old `practiced_in` edge gets no second one. Playwright on the rich career at 1440 and 390: the technology in its job's years, not at the year of a talk.
- **Limits:** S8: spans in 0.2 s, timeline with waiting spans 0.5 s; item 10 (forget reaches refused ties, other rows' undo, index rows); item 14 for `/api/spans`.
- **Commit:** "feat: a tie puts a technology into the years of its work". **Size:** large (7 stories).

### V3. Step 3: every reader tells the states apart

- **Works after:** a taken-in tie set by a test adds no job to a resume and nothing to a neighbour's answer; the model is told "taken in automatically, not checked"; years leave it out; a tie whose only evidence is held speaks nowhere. A switched made-up twin answers as before.
- **Stories:** rt-51, rt-52, rt-53. **Layers and files:** L4 new `src/state.ts`; L7 `src/owner.ts`, `src/connections.ts`, `src/review.ts` (rt-52); `src/twin.ts`, `src/skills.ts`, `src/for-others.ts`, `src/model/for-model.ts`, `src/public-copy.ts` (rt-53).
- **Waits for:** V2 (rt-46), rt-45. **Not yet:** any pass; the states come from tests.
- **Verified by:** each door (neighbour, public copy, resume, model, MCP, command line) for each state; hold then release per reader; the switched twin through every reader before and after the upgrade, same answers except the employer edges and what `edgeShown` hides.
- **Limits:** items 2, 9: no leak; S5: one tie pulls in no unrelated skill, †50 facts and 200 edges to the model; the map under 1 s at 5,000 edges.
- **Commit:** "feat: readers tell yes, taken in, waiting, denied and held apart". **Size:** medium.

### V4. Step 3b: a paper can be held; lists stay fast

- **Works after:** the owner holds a paper on Add or on the opened paper; code holds health, legal, tax and other people's papers by their words; a held paper is in no reading, tie, card, span or search; the list shows what would go to the owner's Claude. Waiting reads only its page.
- **Stories:** rt-54, rt-55, rt-56. **Layers and files:** L4 new `src/paper-hold.ts`, `src/held.ts`; L5 `src/material/read-all.ts` (`toRead`); L6 `src/career-cards.ts`; L7 `src/owner.ts` (`listWaiting`), `src/review.ts`; L8 `src/app/routes/papers.ts`; L9 new `web/src/parts/PaperHold.tsx`, `Add.tsx`, `SourcePanel.tsx`.
- **Waits for:** V1 (the table), rt-45; brief I for rt-55. **Not yet:** "Read my papers" for all (V10).
- **Verified by:** the marker word with the paper holds added; papers already in the twin are looked at once at the first start and `toRead` gives none out before (D69); an unsure paper is held and can be released.
- **Limits:** item 1; S6: 50 rows in 0.5 s at 30,000 waiting; S1: cards in 1 s, next question in 1 s; item 14 for the hold routes.
- **Commit:** "feat: a paper can be held, and nothing held is read". **Size:** medium.

### V5. Step 4, and release (b): a paper read gives `?` bars

- **Works after:** one paper read (one by one, from Add) asks where each technology was used; ties wait, drawn with `?` over the years of their job; a technology with no place stands in "Not tied to any work". Release (b) goes out: formats 9 and 10, one `feat!`, one yes of the owner.
- **Stories:** rt-57, rt-58, rt-59, rt-60, rt-61. **Layers and files:** L3 `src/ties.ts` (heading rule), `src/record.ts` (reading again); L5 `src/material/suggest.ts`, `src/certificates.ts` (ties to certificates, D37); L13 `web/e2e/release-b.spec.ts`; L14 `CHANGELOG.md`; L15.
- **Waits for:** V2, V3, V4 all merged, with their screens (briefs A, B, I). **Not yet:** an answer to a tie; a count of distinct sources; passes. Until (c) a yes to a certificate brings no skill; the note says so.
- **Verified by:** the heading rows (skills list under the last job, two columns, a table, a page break); the eight rows of reading again; the hostile paper gets no tie in; release check (b): one paper read with a fixed answer gives `?` bars at two early jobs, at 1440 and 390. Live (rt-61): backup checked, upgrade, counts before and after, held papers counted, a few papers read.
- **Limits:** item 8 (random fence, hidden text dropped, both ends checked by code); S3: 90 items stored in 0.5 s; S8.
- **Commit:** "feat!: the reading asks where a thing was used". **Size:** large.

### V6. Step 5: sources that are really different

- **Works after:** two tailored versions of one resume count as one source on cards, the map and "hardly shown"; two fresh papers count as two. Fewer things are "Strong", and what was taken in before is listed "rests on one source now".
- **Stories:** rt-62. **Layers and files:** L6 new `src/distinct-sources.ts`, `src/career-cards.ts` (count in the line key), `src/connections.ts`, `src/hardly-shown.ts`; L5 `src/material/read-all.ts` (longest of a family first).
- **Waits for:** V5; rt-52 (same file `src/connections.ts`). **Not yet:** the job card on a screen.
- **Verified by:** a tailored copy at 0.73 is one; under 40 runs only equality; two screens give one number. **Limits:** S8: first count in 1 s, not repeated per card; item 8 (a copy is one source).
- **Commit:** "feat: one count of distinct sources". **Size:** medium.

### V7. Step 6, and release (c): one yes for a job

- **Works after:** Waiting shows three job cards; every undisputed line is ticked, a line with one source says so; one yes takes the ticked lines, ends before ties; a disputed line has its question. The `?` bars of that job lose their `?`, and undo brings them back.
- **Stories:** rt-63, rt-64, rt-18, rt-65. **Layers and files:** L6 `src/career-cards.ts`, new `src/questions.ts`; L8 `src/app/routes/questions.ts`; L9 new `web/src/parts/JobCard.tsx`, `Question.tsx`, `Waiting.tsx`; L13 `web/e2e/release-c.spec.ts`.
- **Waits for:** V6; briefs A, E, F for rt-18. **Not yet:** passes; questions on Home; joining two spellings.
- **Verified by:** every tie has a card (employer, giver, "No employer named"); the conflict table of D30 row by row; release check (c): one yes on the card takes the `?` away and undo brings it back.
- **Limits:** S1: 20 lines answered in 2 s, cards in 1 s; S2: one job with 1,000 overlapping date ranges under 1 s; item 14.
- **Commit:** "feat: one yes for a job, with its questions". **Size:** large.

### V8. Step 7: passes open, with their switch, log and undo

- **Works after:** auto accept is on at `careful`; a pass takes in what two distinct sources agree on, ties and every kind; Waiting has "For you | Taken in automatically" by pass and job; a line, a job, a pass or all can be undone and taken in again; Home says once what happened.
- **Stories:** rt-66, rt-67, rt-28. **Layers and files:** L6 `src/auto-accept.ts`; L8 `src/app/routes/passes.ts`; L9 new `web/src/parts/AutoLog.tsx`, `Waiting.tsx`, `Settings.tsx`, `Home.tsx`.
- **Waits for:** V7, V3; brief D (and A) for rt-28; rt-66 opens nothing until rt-28 is merged (D57). **Not yet:** judging by cards (slice 2).
- **Verified by:** a pass over the switched made-up twin: every reader's answers before and after, nothing lost, only marks new (D68); undone lines stay out of the next pass; "Take it in again" names what it left out; a pass stopped half way is closed at the next start; the hostile paper gets nothing in at `careful` and `wide`.
- **Limits:** items 5, 6, 8; S1: 1,000 lines in 1 min, no freeze over 0.5 s; S4: undo of a 1,000-line pass under 10 s, with progress, safe to stop; item 14 for the pass routes.
- **Commit:** "feat: automatic acceptance, with its log and undo". **Size:** large.

### V9. Step 8: the other sources

- **Works after:** LinkedIn positions, volunteering and projects make card lines; the owner's site lists its pages, the owner ticks and takes them; a certificate says whether the paper itself is on file and asks "Which version?"; the owner can type one; notes, interview answers and own turns give ties.
- **Stories:** rt-68, rt-69, rt-70, rt-71, rt-72. **Layers and files:** L5 `src/material/linkedin.ts`; `src/material/page.ts`; `src/certificates.ts`; `src/material/notes.ts`, `src/interview/read.ts`, `src/recordings.ts`; L8 `src/app/routes/site.ts`, `certificate.ts`; L9 `web/src/parts/FromWebsite.tsx`.
- **Waits for:** V5 (rt-58), V7 (rt-63); brief C for rt-70. The four data stories touch four different files and run together.
- **Not yet:** Record's certificate columns (slice 2).
- **Verified by:** an endless calendar, a site map that lists itself, a redirect to an inside address and to another host; a page nearly the resume counts with it as one; same number one certificate, other number or date two.
- **Limits:** item 12: 60 requests, 2 MB, 15 s, 5 redirects, †5 min and 50 MB in all, site map depth 2 and 5 MB unpacked, PDF 10 MB; item 14.
- **Commit:** "feat: LinkedIn, the website, certificates and the owner's own words". **Size:** large.

### V10. Step 9, and release (d): one press reads all; the owner tests

- **Works after:** "Read my papers" on Add shows what is in and what is not, reads all papers in the server, can be stopped, goes on after a restart, says when the plan's limit is reached, and a pass follows. Release (d) goes out, the owner's own twin is read and passed over, and the owner is asked to test.
- **Stories:** rt-73, rt-74, rt-75, rt-76, rt-77. **Layers and files:** L5 `src/material/read-all.ts`; L8 `src/app/routes/reading.ts`; L9 new `web/src/parts/ReadPapers.tsx`, `Add.tsx`, `Home.tsx`; L13 `web/e2e/release-d.spec.ts`; L15.
- **Waits for:** V8, V9; brief C. **Not yet:** the drawn look; two spellings of a technology are still two rows.
- **Verified by:** the D44 check: read, one pass at `careful`, open the timeline; one platform at two early jobs in those years, one tie taken in (two distinct sources), the other with `?`; Playwright at 1440 and 390. D34: nothing is in neither. Under 10 questions on the 100 made-up papers. Live (rt-76): backup, read all, one pass, counts only. rt-77: the owner's own test, their findings into `/plugin-hive:triage`.
- **Limits:** item 10 (forget reaches the reading's progress file and text in memory); time shown only after five papers; no freeze over 0.5 s.
- **Commit:** "feat: read my papers, in the window". **Size:** large.

### V11. Slice 2a: a job opened on the drawn timeline

- **Works after:** the timeline has employer rows as approved; a job opens under its row as a page with its margin: roles, projects, clients, technologies, results, each line with its source numbers; pointing, focus and press say the same on every row; `years-from` answers "why these years".
- **Stories:** rt-78, rt-79, rt-80, rt-81. **Layers and files:** L7 new `src/opened.ts`, `src/app/routes/opened.ts`; L9 new `web/src/parts/Page.tsx`, `Timeline.tsx`, `web/src/motion.css`.
- **Waits for:** release (d); brief E (and A). **Not yet:** Record. **Verified by:** screen tests at 390, 1100, 1440, light and dark, keys and reader; one count of held pieces per opened fact; `visual-qa` and Ariadne.
- **Limits:** items 9, 14 for `/api/opened/<id>`; the opened job in 0.5 s†. **Commit:** "feat: a job opened, with where it is written". **Size:** large.

### V12. Slice 2b: a useful Record

- **Works after:** Record has Jobs, Projects and Technologies with distinct-source counts and filters; a certificate shows version, giver and "The certificate itself is not on file".
- **Stories:** rt-82, rt-16. **Layers and files:** L9 `web/src/screens/Record.tsx`, `web/src/parts/Page.tsx` (read only). **Waits for:** V11; brief G.
- **Verified by:** 60 jobs and projects, empty filter, nothing found; `design-review`. **Limits:** 50 rows and Show more. **Commit:** "feat: Record by job, project and technology". **Size:** medium.

### V13. Slice 2c: questions, Say where, and two names that are one

- **Works after:** a question shows on Home and on the opened page, three at a time, and an answer closes it everywhere; the owner ties a piece to a job; two spellings of a technology or an employer, or two facts of one job, are joined, with both lists shown first.
- **Stories:** rt-83, rt-84, rt-85. **Layers and files:** L3 `src/record.ts` (join); L6 `src/questions.ts`; L9 `Home.tsx`, new `web/src/parts/SayWhere.tsx`, `Join.tsx`.
- **Waits for:** V11; briefs F and H. **Verified by:** a join and its undo leave no orphan; D34 holds after a join. **Limits:** item 10; next question 1 s. **Commit:** "feat: questions on Home; say where; join two names". **Size:** medium.

### V14. Slice 2d: judging, Home and Settings as drawn; slice 2 goes out

- **Works after:** the owner judges what was taken in by a hand of cards (right, wrong, not sure, later); Home and Settings have the approved groups, with the own button and the switches under each version in place.
- **Stories:** rt-86, rt-87, rt-07, rt-12, rt-88. **Layers and files:** L6 `src/auto-accept.ts` (rating, lessons with ids); L9 new `web/src/parts/Judge.tsx`, `Home.tsx`, `Settings.tsx`, `web/src/parts/Deck.tsx`, `web/src/screens/HowYouSound.tsx`.
- **Waits for:** V8, V13; brief H; PANT-4635. **Verified by:** "wrong" never overwrites the owner's later work; `#automatic` still lands; `polish-audit`. Live: update, counts, the D34 check on counts.
- **Limits:** item 5 (lessons keep ids). **Commit:** "feat: judging what was taken in; Home and Settings as drawn". **Size:** large.

### V15. Slice 3a: `llama-server` in the package (may start during slice 1)

- **Works after:** the package for Linux and for a Mac carries `llama-server` and one small embedding model, pinned with checksum and licence; a test starts it on port 0, reads the port it got and stops it.
- **Stories:** rt-89. **Layers and files:** L11 new `vendor/llama-server.json`, `vendor/model.json`, `scripts/package`, `scripts/package-linux`, `scripts/build-mac-tools`, `scripts/package-check.ts`, `scripts/check-licences`, `desktop/Entitlements.plist`.
- **Waits for:** nothing; a Mac to try signing on. **Not yet:** anything started by the app. **Verified by:** weight measured against about 55 MB; Mac signing tried at once, which decides between D10's two roads; nothing fetched on first start.
- **Limits:** item 11 (checksum when packed). **Commit:** "build: llama-server and the small model in the package". **Size:** medium.

### V16. Slice 3b: documents found by word, at their line

- **Works after:** search finds a passage of a paper and opens it at its line. **Stories:** rt-90. **Layers and files:** L7 `src/index-recordings.ts`, new `src/index-documents.ts`, `src/twin.ts` (`find`).
- **Waits for:** V4 (paper holds). **Verified by:** a held paper's marker word is in no index row; forget removes its rows. **Limits:** items 1, 10; find in 0.5 s†. **Commit:** "feat: papers are searchable in passages". **Size:** medium.

### V17. Slice 3c: the app runs its own layers; slice 3 goes out

- **Works after:** the app starts `llama-server` and its own Mnemosyne by itself, on an own twin; search by meaning answers with nothing installed or typed; Settings says on, being built, or off and why; a forget rebuilds the index while words answer.
- **Stories:** rt-91, rt-92, rt-93, rt-94, rt-95. **Layers and files:** L11 new `vendor/mnemosyne.json`, new `src/layers/run.ts`, `src/layers/guard.ts`, `src/meaning.ts`, `src/backup.ts`, `src/forget.ts`; L9 `Settings.tsx`, `Home.tsx`.
- **Waits for:** V15, V16; Mnemosyne's tagged release (PANT-4799); brief H for the Search block. **Verified by:** no process after the parent is killed; no forgotten word in the folder's bytes; a clean offline start on Linux and a Mac; an orphan stopped only when pid, start time and command match.
- **Limits:** items 10, 11, 14; lookup 2 s, save of 32 pieces 120 s. **Commit:** "feat: search by meaning, set up by itself". **Size:** large.

### V18. Voice a: the owner's voice file is in

- **Works after:** the training script writes a GGUF add-on; Settings takes the file at this computer, checks it, copies it by hash and says what it was trained on.
- **Stories:** rt-96, rt-97. **Layers and files:** L12 `training/voice.py`, `training/test_voice.py`, new `src/voice/file.ts`, `src/app/routes/voice.ts`; L9 `Settings.tsx`.
- **Waits for:** V15; brief H for the field. rt-96 waits for nothing. **Verified by:** a broken file of each kind is refused before native code sees it. **Limits:** item 13: †500 MB; item 14. **Commit:** "feat: a trained voice comes in as a file". **Size:** medium.

### V19. Voice b: replies in the owner's own words

- **Works after:** a chat reply is thought by the owner's Claude and worded by their own model, paragraph by paragraph; plain text is one press away; a forget turns the voice off and Settings says why. Blind cards judge it.
- **Stories:** rt-98, rt-99, rt-100. **Layers and files:** L12 `src/app/chats.ts`, `src/model/on-this-computer.ts`, `src/check.ts`, `src/forget.ts`; L9 `web/src/screens/Chat.tsx`.
- **Waits for:** V18. **Verified by:** rewrites built to break facts stay plain; addresses and "not on file" come back word for word; a crash gives plain; the GPU is left alone while other work runs. Live (rt-100): trained by the planner on writing already cleared, counts only; the owner judges by cards.
- **Limits:** item 13; a paragraph that takes too long stays plain†. **Commit:** "feat: replies worded by the owner's own voice". **Size:** large.

### Design track (beside everything)

Order: A (begun); then B, I, C, D and E together; then F and G; then H. Each is one design story (rt-30 to rt-38) by the ui-designer. Release (b) needs A, B, I. Release (c) needs E and F. Release (d) needs C and D.

## 3. What can run at the same time

Lanes own their files. Two stories of one lane never run together; lanes do.

| Lane | Stories, in order | Files only this lane writes |
| --- | --- | --- |
| Record | rt-27, rt-40, rt-41, rt-43, rt-46, rt-47, rt-57, rt-59, later rt-84 | `src/home.ts`, `src/upgrade.ts`, `src/record.ts`, `src/ties.ts`, `src/suggestion-identity.ts`, `src/suggestion-refusals.ts`, `src/forget-twin.ts` |
| State | rt-45, rt-42, rt-51, then rt-52 beside rt-53 | `src/state.ts`, `src/held.ts`; rt-52: `src/owner.ts`, `src/connections.ts`, `src/review.ts`; rt-53: `src/twin.ts`, `src/skills.ts`, `src/for-others.ts`, `src/model/for-model.ts` |
| Reading | rt-54, rt-58, rt-73; rt-68, rt-69, rt-71, rt-72 beside each other | `src/paper-hold.ts`, `src/material/*`, `src/certificates.ts`, `src/interview/read.ts` |
| Cards | rt-56, rt-62, rt-63, rt-64, rt-66, rt-67, later rt-86 | `src/career-cards.ts`, `src/distinct-sources.ts`, `src/questions.ts`, `src/auto-accept.ts` |
| Spans | rt-48, later rt-78 | `src/spans.ts`, `src/opened.ts` |
| Window | one story per screen file at a time: `Timeline.tsx` rt-50, rt-05, rt-80; `Add.tsx` rt-55, rt-70, rt-74; `Waiting.tsx` rt-18, rt-28; `Settings.tsx` rt-44, rt-28, rt-87, rt-12, rt-93, rt-97; `Home.tsx` rt-28, rt-74, rt-83, rt-87 | each its own new part under `web/src/parts/`; rt-49 alone writes `Marks.tsx`, `states.ts`, `Explain.tsx` |
| Made-up | rt-39, then rt-60, rt-65, rt-75 | `src/demo.ts`, `web/e2e/release-*.spec.ts` |
| Packing | rt-89, rt-91, rt-92, rt-94 | `vendor/`, `scripts/package*`, `src/layers/`, `src/meaning.ts` |
| Voice | rt-96, rt-97, rt-98, rt-99 | `training/`, `src/voice/file.ts`, `src/app/chats.ts` |
| Design | rt-30 to rt-38 | `.pHive/design/`, `.pHive/brand/motion.yaml` |

Three files are crossed by two lanes; the order is fixed here: `src/owner.ts` rt-46, then rt-56, then rt-52; `src/material/read-all.ts` rt-54, then rt-62, then rt-73; `src/material/suggest.ts` rt-58, then rt-72. From the first day these start together: the Design lane, rt-39's people and papers, rt-89, rt-96, and V0.

## 4. Overlay diagram

```mermaid
graph TD
  accTitle: Increments over layers and releases
  accDescr: Each box is an increment with the layers it cuts. Arrows are the order. Releases a to d close slice 1; slice 2, slice 3 and the voice follow; packing and design run beside.
  V0["V0 release a · L4 L5 L14"] --> V1["V1 step 1 format 10 · L1 L3 L4 L9"]
  V1 --> V2["V2 step 2 one tie · L3 L7 L9 L13"]
  V2 --> V3["V3 step 3 readers · L4 L7"]
  V1 --> V4["V4 step 3b held papers · L4 L5 L6 L9"]
  V2 --> V4
  V3 --> V5["V5 step 4 + release b · L3 L5 L13 L15"]
  V4 --> V5
  V5 --> V6["V6 step 5 distinct sources · L5 L6"]
  V6 --> V7["V7 step 6 + release c · L6 L8 L9"]
  V7 --> V8["V8 step 7 passes · L6 L8 L9"]
  V7 --> V9["V9 step 8 other sources · L5 L8 L9"]
  V8 --> V10["V10 step 9 + release d, owner tests · L5 L9 L15"]
  V9 --> V10
  V10 --> V11["V11 opened job · L7 L9"]
  V11 --> V12["V12 Record · L9"]
  V11 --> V13["V13 questions, join · L3 L6 L9"]
  V13 --> V14["V14 judging, Home, Settings · L6 L9 L15"]
  V12 --> V14
  P["V15 llama-server packed · L11 L14"] --> V17["V17 own layers · L11 L9 L15"]
  V4 --> V16["V16 passages · L7"]
  V16 --> V17
  V14 --> V17
  P --> V18["V18 voice file · L12 L9"]
  V18 --> V19["V19 own voice · L12 L9 L15"]
  DS["Design A to I · L10"] -.screens wait.-> V2
  DS -.-> V7
  DS -.-> V11
```

## 5. Deferred items

- **The training screen, rounds and recipes of the voice:** stay in the epic `voice-training` (D13). Here only the file and the reply.
- **Turning imported edges round, renaming LinkedIn roles in the upgrade:** not done; one matching rule instead (D24).
- **A page for conflicts, a badge for one-source lines, "accept all", zoom by wheel, a vendor row on the timeline, years added up:** left out (UI review part 6).
- **Aliases for skills before slice 2:** two spellings are two rows until V13; the release note says so (D38).
- **Certificate tied to work:** it stands beside the job by its date.
- **A second embedding model for other languages:** the small model is English first; named as a risk, no story.
- **Fetching the packed parts on first start:** only if rt-89 finds the package cannot carry them; then one more story.
- **The desktop layout redo (PANT-4635):** its own ticket; rt-87 fits the groups, not the widths.

## 6. Risk by slice

| Increment | Risk | The main one |
| --- | --- | --- |
| V0 | low | four pieces of other builders must all land first |
| V1 | high | the only copy of the record is rewritten; tables are frozen at (b) before V7 and V8 use them |
| V2 | medium | `src/record.ts` is the meeting point of five stories |
| V3 | high | one missed reader makes a taken-in edge read as the owner's |
| V4 | high | holding by words misses a paper, and a miss goes to an online model |
| V5 | high | a heavy breaking release; how well a model ties is unknown |
| V6 | medium | 0.5 is a guess; too low joins papers that are different |
| V7 | medium | three briefs in a row (A, E, F) stand before the screen |
| V8 | high | speed of a pass at 30,000 rows; undo that must hold |
| V9 | medium | the fetcher's check is loosened for site maps and PDFs |
| V10 | medium | the plan's limit of the owner's Claude; early jobs with one source |
| V11 to V14 | medium | `Timeline.tsx` is rebuilt under the new rows |
| V15 to V17 | high | Mac signing, port 0, an unreleased Mnemosyne |
| V18, V19 | medium | a rewrite changes meaning past its checks; speed |

## 7. Moldability notes

- V4 may merge before V3; V9 may run beside V8. Inside V9 any of the four sources can be dropped to a later release without touching the rest.
- V12 and V13 can swap. rt-07 and rt-12 hang on nothing in the career and can go in any release.
- V15, V16 and rt-96 can start on the first day. V17 slips alone if Mnemosyne's release is late.
- If rt-46 or rt-58 passes 800 lines, split by "store" and "decide"; the order stays.
- A need for a table found after (b) is format 11 and a second breaking release; that is the one change that costs the owner another yes.

## 8. Story list

`dep` are story ids without "rt-". `Rel` is the slice and release. cx: L low, M medium, H high. All `tdd` unless design or live.

| Id | Title | Purpose | dep | Brief | Rel | Extends | cx |
| --- | --- | --- | --- | --- | --- | --- | --- |
| rt-26 | The rest of a LinkedIn export (PANT-4781) | story file for pull request 208 | | | 1a | | M |
| rt-27 | Automatic acceptance, the part without a screen (PANT-4792) | log with `target` and ids, passes shut, "pass" for "round" | 29 | | 1b | rt-25 | H |
| rt-28 | Switch, log and undo on the screen (PANT-4793) | on by default; undo and take in again; notice on Home | 67, 34, 49 | D, A | 1d | rt-27 | H |
| rt-29 | Release (a) | 210, 208, 211, PANT-4798 out; checked on a made-up twin | 26 | | 1a | | L |
| rt-30 | Brief A: marks and explanation | design story; `explain`, `years-from` in motion.yaml | | A | design | rt-04 | M |
| rt-31 | Brief B: years of use and trays | design story | 30 | B | design | rt-04 | M |
| rt-32 | Brief I: holding a paper, the way back | design story | 30 | I | design | | L |
| rt-33 | Brief C: Read my papers | design story; starts from I's list | 30, 32 | C | design | | M |
| rt-34 | Brief D: automatic acceptance | design story; by pass and job | 30 | D | design | | M |
| rt-35 | Brief E: the page with its margin | design story | 30 | E | design | | H |
| rt-36 | Brief F: job card and questions | design story; giver's card, "No employer named" | 35 | F | design | | H |
| rt-37 | Brief G: Record | design story | 35 | G | design | | M |
| rt-38 | Brief H: forms, judging, Settings | design story; the voice field and Search block first | 36, 37 | H | design | | M |
| rt-39 | The rich made-up career | 17 years, 100 papers, one hostile, fixed answers; behind a flag | 46 | | 1b | | H |
| rt-40 | Format 10, checked by content | every table of slice 1 with its store and test; content check, disk, flush | 27 | | 1b | | H |
| rt-41 | Every job has its employer edge | upgrade step, `acceptOne`, `moveEmployer`, the title rule | 40 | | 1b | | H |
| rt-42 | A copy knows its original | `piece_copy` read for who may see, side, held | 40 | | 1b | | M |
| rt-43 | The way back, by command | `sosia upgrade back`; says what is lost | 41 | | 1b | | M |
| rt-44 | The way back, in Settings | the button, at this computer only | 43, 32 | I | 1b | | L |
| rt-45 | One marker word through every held state | the shared test; `sourceHeld` everywhere; forget speed | 29, 40 | | 1b | | M |
| rt-46 | A tie is a claim: suggest, yes, take back | `src/ties.ts`; out of counts and Waiting | 41, 45 | | 1b | | H |
| rt-47 | A tie's no and forget; a fact with its ties | one press takes back a fact; no orphan | 46 | | 1b | | H |
| rt-48 | Spans | years of use, worked out on read; waiting spans apart | 46 | | 1b | | M |
| rt-49 | Marks, words and the explanation box | one words module; the half square | 30 | A | 1b | | M |
| rt-50 | "What you worked with" on today's timeline | rows by work, `?`, the box on new rows | 48, 49, 31, 39 | A, B | 1b | | H |
| rt-05 | Trays, with "Not tied to any work" | the wall of names goes | 50, 31 | B | 1b | itself | M |
| rt-51 | One function for the state, one for what is shown | `stateOf`, `edgeShown`; GigRadar's as today | 45, 46 | | 1b | | M |
| rt-52 | The owner's reads tell the states apart | years, map, employer lookup, review | 51, 56 | | 1b | | M |
| rt-53 | The doors tell the states apart | resume, neighbour, model, other programs, public copy | 51, 42 | | 1b | | H |
| rt-54 | A paper can be held | by the owner and by its words; looked at once | 40, 45 | | 1b | | H |
| rt-55 | Holding a paper, on the screen | Add, opened paper, the list of what is sent | 54, 32 | I | 1b | | M |
| rt-56 | Group once, read one page | cards and Waiting stay fast | 46 | | 1b | rt-25 | M |
| rt-57 | The heading rule, checked by code | reach of a heading; table rows | 46 | | 1b | | M |
| rt-58 | The reading asks where a thing was used | `ties` list, fence, one batch, ties to certificates | 57, 54, 56, 47 | | 1b | | H |
| rt-59 | Reading again | eight rows; the mark carries its version | 58 | | 1b | | M |
| rt-60 | Release (b): check, note, `feat!` | `?` bars at two early jobs | 44, 05, 52, 53, 55, 59, 39 | | 1b | | M |
| rt-61 | Release (b) on the owner's own twin | live: backup, yes, upgrade, counts | 60 | | 1b | | M |
| rt-62 | Distinct sources, one function | 0.5 of the shorter; three counts become one | 52, 59 | | 1c | rt-25 | H |
| rt-63 | Ties and ends on the job card | three kinds of card; ticked lines; ends first | 62, 47 | | 1c | rt-25 | H |
| rt-64 | What is a conflict, and its question | the D30 table; answers saved with undo | 63 | | 1c | | H |
| rt-18 | The job card in Waiting | one yes for a job | 63, 64, 49, 35, 36 | A, E, F | 1c | itself | H |
| rt-65 | Release (c): check and note | one yes takes the `?` away | 18 | | 1c | | L |
| rt-66 | Passes open, for ties and every kind | `careful`, `wide`; never a summary; fast | 64, 53, 27 | | 1d | rt-27 | H |
| rt-67 | Undo that holds; take it in again | remembered by a print; names what it left out | 66 | | 1d | rt-27 | H |
| rt-68 | LinkedIn positions, volunteering, projects | each a title and an employer | 26, 63 | | 1d | rt-26 | M |
| rt-69 | The owner's website: list and limits | same host, 60 requests, PDF as a file | 62 | | 1d | rt-19 | H |
| rt-70 | The website's pages, ticked and taken | one press | 69, 33 | C | 1d | rt-19 | M |
| rt-71 | Certificates: the paper, the version, typed | one or two; "Which version?" | 58, 63 | | 1d | rt-16 | M |
| rt-72 | What the owner said gives ties | notes, interview answers, own turns | 58 | | 1d | rt-20 | M |
| rt-73 | Reading all papers, in the server | stop, go on, limit said, a pass follows | 58, 62, 66 | | 1d | rt-24 | H |
| rt-74 | Read my papers, on Add and Home | what is in, what is not, the receipt | 73, 33, 55 | C | 1d | | H |
| rt-75 | Release (d): the D44 check | and D34, and under 10 questions | 28, 68, 70, 71, 72, 74 | | 1d | | M |
| rt-76 | Release (d) on the owner's own twin | live: read all, first pass, counts | 75 | | 1d | rt-23 | M |
| rt-77 | The owner's test | their findings go to triage | 76 | | 1d | | L |
| rt-78 | `opened`: the tree under a job | state, source numbers, conflict per line | 52 | | 2 | | H |
| rt-79 | The page with its margin | one part for every opened thing | 35, 49 | E | 2 | | H |
| rt-80 | The drawn timeline with the opened job | employer rows; the box on all rows; `years-from` | 78, 79, 50 | A, E | 2 | rt-04 | H |
| rt-81 | Opened project, client, technology, certificate | the same page from the other end | 80 | E | 2 | | M |
| rt-82 | Record: Jobs, Projects, Technologies | columns, filters | 79, 78, 37 | G | 2 | | H |
| rt-16 | Certificates in Record: version, paper, giver | "not on file" said | 82, 71 | G | 2 | itself | M |
| rt-83 | Questions on Home and on the opened page | three at a time | 64, 36, 80 | F | 2 | | M |
| rt-84 | Two names that are one, in the record | technologies, employers, two facts of one job | 67 | | 2 | | H |
| rt-85 | Say where, and These two are one | forms under a piece | 84, 81, 38 | H | 2 | | M |
| rt-86 | Judging what was taken in | hand of cards; lessons with ids | 28, 38, 07 | H | 2 | rt-27, rt-07 | M |
| rt-07 | For work and For friends under each version | keys and throws as drawn, used again by rt-86 | | | 2 | itself | M |
| rt-87 | Home and Settings as drawn | groups; `#automatic` lands | 28, 38 | H | 2 | | M |
| rt-12 | The button that makes the twin your own | in its drawn place | 87 | | 2 | itself | M |
| rt-88 | Slice 2 out, and on the owner's twin | release, live, counts | 81, 16, 83, 85, 86, 12 | | 2 | | M |
| rt-89 | `llama-server` and the model in the package | port 0 checked, Mac signing tried, weight measured | | | 3 | | H |
| rt-90 | Papers searchable in passages | by word, at their line | 54 | | 3 | rt-15 | M |
| rt-91 | Mnemosyne pinned and packed | waits for PANT-4799's release | | | 3 | | M |
| rt-92 | The app runs its own layers | start, stop, orphans, tokens, guard | 89, 91 | | 3 | | H |
| rt-93 | Search by meaning by itself | sync; Search block in Settings; line on Home | 92, 90, 87 | H | 3 | | H |
| rt-94 | Forget and hold rebuild the layers | `REBUILD`; out of backups | 92 | | 3 | | M |
| rt-95 | Slice 3 out, and on the owner's twin | clean offline start on Linux and a Mac | 93, 94 | | 3 | | M |
| rt-96 | The training script writes the GGUF | pinned converter | | | voice | | M |
| rt-97 | The voice file, checked and added | our checks first; by hash; in Settings | 89, 96, 38 | H | voice | | H |
| rt-98 | Replies worded by the owner's model | per paragraph, both checks, plain one press away | 97 | | voice | vt-14 | H |
| rt-99 | Forgetting turns a voice off | Settings says why and takes a new file | 97 | | voice | vt-13 | M |
| rt-100 | The owner's voice, trained and judged | live: trained on cleared writing; blind cards; release | 98, 99 | | voice | | M |

## 9. Traceability

Every point and decision with its stories ("rt-" left out). Where no story is needed, the reason stands.

| Id | Stories | Id | Stories |
| --- | --- | --- | --- |
| O1 | 41, 46, 48, 50, 58, 80 | O2 | 48, 50, 58, 75 |
| O3 | 71, 63, 16 | O4 | 58, 63, 81, 16 |
| O5 | 30, 49, 50, 79, 80 | O6 | 78, 79, 80, 82 |
| O7 | 26, 68, 69, 70, 72, 73 | O8 | 46, 58, 78, 90 |
| O9 | 89, 90, 91, 92, 93, 94 | O10 | 27, 62, 63, 18, 66 |
| O11 | 64, 18, 83 | O12 | 27, 66, 28 |
| O13 | 27, 67, 28, 86 | O14 | 96, 97, 98, 99, 100 |
| O15 | 30 to 38, 05, 07, 12, 80, 87 | O16 | 60, 61, 75, 76, 77 |
| D1 | 41, 46, 75 | D2 | 46, 48, 52 |
| D3 | 27, 66, 28 | D4 | 62 |
| D5 | 68 | D6 | 59 |
| D7 | 73, 74 | D8 | 30 to 38 |
| D9 | 39 | D10 | 89, 91, 95 |
| D11 | 92, 94 | D12 | 90 |
| D13 | 96, 97, 98 | D14 | 46, 47 (index rows, forget); the rest 92, 93 |
| D15 | 48, 50, 60 | D16 | 69, 70 |
| D17 | 66, 28, 86 | D18 | none: it only points to D15, D17 and the design's answers, carried by their stories |
| D19 | 49, 51 | D20 | 27, 46, 78 |
| D21 | 57 | D22 | 46, 48, 63, 18 |
| D23 | 59 | D24 | 41, 84 |
| D25 | 52 | D26 | 63, 66, 28 |
| D27 | 62, 73, 74 | D28 | 43 |
| D29 | 71 | D30 | 64, 66 |
| D31 | 48, 50, 05, 30 to 36 | D32 | 69, 70 |
| D33 | 28, 86 | D34 | 05, 75, 88 |
| D35 | 47, 67 | D36 | 48, 62, 66 |
| D37 | 58, 63 | D38 | 63, 84 |
| D39 | 47, 89, 94, 99 | D40 | 51, 52, 53 |
| D41 | 46 | D42 | 26, 27, 28 (story files), 07 |
| D43 | the order of 40 to 74, by V1 to V10 | D44 | 39, 75 |
| D45 | 48, 78 | D46 | 49, 50, 05, 66, 72, 80 |
| D47 | none of its own: replaced by D60 | D48 | 54, 55 |
| D49 | 45, 51 | D50 | 40, 42 |
| D51 | 27, 67 | D52 | 67 |
| D53 | 40, 43, 44 | D54 | 39, 57, 58, 66 |
| D55 | 56 | D56 | 51 |
| D57 | 27, 66, 28 | D58 | 57 |
| D59 | 63, 18 | D60 | 29, 60, 65, 75 |
| D61 | 96, 98, 99 | D62 | 48 |
| D63 | 27, 91, 30 to 38 | D64 | 51, 56, 63, 67 |
| D65 | 40 | D66 | 32, 44, 55 |
| D67 | 53, 57, 69, 97 | D68 | 51, 66 |
| D69 | 54, 61 | D70 | 05, 41, 46, 54, 58 |

## 10. What cannot be built in this order as written

1. **Tables are frozen before their code.** Format 10 is frozen at (b), but the undone prints are used first in step 7 and the answers to questions in step 6. So rt-40 builds each table with its store function and test, and rt-64 and rt-67 may not change a column. Otherwise: format 11 and a second breaking release, against D65.
2. **rt-27 needs the date rule of D30 before step 6 builds it.** rt-27 merges with the rule as one small function of its own; rt-64 makes it the one rule for cards and passes. Passes are shut meanwhile, so nothing wrong can be taken in.
3. **"The longest of a family first" is written under the reading (step 4) and needs step 5.** At (b) papers are read one by one, so it lands with rt-62 and is used by rt-73.
4. **The rich career "comes with step 2", but its fixed answers need the tie.** Its people, firms and papers start on the first day; the answers follow rt-46.
5. **The voice may be ready before brief H.** H is last in the briefs' order and draws the voice field and the Search block. rt-38 draws those two first, or the voice waits for slice 2's drawings.
6. **The head of the line is outside this plan:** 210, 208, 211, PANT-4798, then rt-27's changes. Until they land only the Design lane, rt-39, rt-89 and rt-96 can move. PANT-4799 holds V17 the same way.
7. **A Mac is needed** for rt-89, rt-92 and rt-95. Nothing on this computer can try the signing.
8. **Two old texts say the opposite of what is settled:** rt-18's story says a one-source line starts unticked (D64: ticked, and it says so); PANT-4793 says "off at first" (D3: on). Both are corrected when the story files are written.
