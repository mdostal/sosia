# Vertical plan: the career is in the twin

31 December 2026, second version: brought in line with the [architect's review of this plan](career-architect-plan-review.md), taken over as D71 to D77, and with D78 to D86. Epic `real-twin`. It cuts [career-horizontal-plan](career-horizontal-plan.md) (layers L1 to L16) into increments that each leave the app working. Fixed: the order of D43 as D73 changed it, the releases (a) to (d) of D60 with D74 and D75, D64, D65; then slice 2, slice 3 and the voice. "Item" and "S" numbers are the [security review](career-security-review.md)'s; † is a starting value (D67), tested and tuned by its story; the 0.5 s for an opened job and for a find, and the slow paragraph of the voice, are this plan's own. Made-up names only.

## 1. Slicing strategy

- **Increments:** 20 (V0 to V19), one group that follows (d) when ready, and a design track. **Stories:** 82 new (rt-29 to rt-104; ten of them made by splits and carrying a letter), rt-26, rt-27 and rt-28 with story files (rt-27 and rt-28 as two pull requests each), and rt-05, rt-07, rt-18 extended; what is left of rt-16, its part in Record, is the new rt-104, because old stories wait for rt-16 as it was built. rt-65 is joined into rt-18 and rt-12 into rt-87 (D76).
- **What a slice is here:** one step of D43, cut across the twin file, the claim, the readers, a route and a screen, merged to dev and working. A release gathers steps: (a) before, (b) after step 4, (c) after step 6, (d) after step 9.
- **The first slice that proves the idea is V2:** one tie, handed in by a test, puts one technology into the years of its job on today's timeline. No model, no card, no pass.
- **Order inside slice 1:** held edges are silent in every reader (V3) and papers can be held (V4) before a paper is read for ties (V5); sources are counted honestly and the doors tell a taken-in edge apart (V6) before a pass can make one (V8); one yes takes a job (V7); then the sources (V9) and the one press that reads all (V10). **What (b) does not wait for** (D74): rt-59, rt-52 and rt-53; rt-05 goes out with (c) (D79). What (d) does not wait for (D75): the website's list, the typed certificate, interview answers and own turns.
- **Screens wait for briefs; data does not** (D31). **A story is one pull request**, under about 800 changed lines, `tdd` when it changes code. A design story runs `/plugin-hive:design` and `/plugin-hive:design-review`. A live story is done by the planner on the owner's own twin, with a checked backup first and counts only in its report.
- **Side by side** (D77): rt-101 first makes `src/app/routes/` (one file per group of routes, one line in `src/app/server.ts`) and `web/src/api/` (types per route). A new screen part is its own file under `web/src/parts/`. Each story writes one paragraph under its own heading in `docs/ARCHITECTURE.md`; the release story writes `CHANGELOG.md`. The file queues are in section 3.

## 2. Vertical slice plan

### V0. Release (a): what is ready goes out (before slice 1)

- **Works after:** held recordings stay out everywhere, the rest of a LinkedIn export is read, a passed test never lowers a level. Format stays 8.
- **Stories:** rt-26, rt-29. **Layers and files:** L4 `src/recording-hold.ts` (210), L5 `src/material/linkedin.ts` (208), L14 `CHANGELOG.md`.
- **Waits for:** pull requests 210, 208, 211 and PANT-4798, by their own builders. **Not yet:** any new format, any tie.
- **Verified by:** their own tests; `scripts/verify`; the updater brings it to a made-up own twin. **Limits:** none new. **Commit:** "release: held recordings stay out, the rest of LinkedIn". **Size:** small.

### V1. Step 1: every job names its employer; the twin can go back (formats 9 and 10)

- **Works after:** on an upgraded made-up twin each role, project and result that named an employer has its edge, shown on today's timeline and Record; `sosia upgrade back` puts the old file back and says what is lost.
- **Stories:** rt-101, rt-40a, rt-43 (all three start now), rt-27a, rt-40b, rt-42, rt-41, rt-45, rt-44. **Layers and files:** L1 `src/home.ts`, `src/upgrade.ts`, new `src/upgrade-back.ts`, new `src/employer-edges.ts`, `src/cli.ts`; L3 `src/record.ts` (`acceptOne`, `moveEmployer`); L4 `src/for-others.ts`, `src/sides.ts`, `src/held.ts`, `src/__tests__/held-fixture.ts`; L8 new `src/app/routes/`, `web/src/api/`; L9 `web/src/screens/Settings.tsx` (rt-44).
- **Waits for:** V0 out, then rt-27a (9 before 10); rt-42 merges before rt-41, or a private piece reaches a neighbour by its copy; brief I for rt-44.
- **Not yet:** ties, spans, the engine of passes (rt-27b). Format 10 may grow until (b); then its tables and claim shapes are frozen (D71).
- **Verified by:** an SQL test per table of D71; rt-64b's and rt-67's criteria walked through the columns on paper; upgrade from 8 and 9 with every yes kept and dates unchanged; a stop at every step; the old app refuses the new file; copies asked as a neighbour, in the public copy and per side after the original changed; the marker word through all ten held states; the badge of Waiting is the same before and after the upgrade; after going back a mark stops every upgrade until the owner asks (D81).
- **Limits:** items 3, 4, 7, 10; item 14 for the way-back route (this computer only). **Commit:** "feat!: format 10, each job has its employer edge". **Size:** large (9 stories, 4 of them small).

### V2. Step 2: one tie, by hand, on today's timeline (the proof)

- **Works after:** a test hands in "this technology was used in this role"; after a yes it stands in the role's years under "What you worked with", with "from your time at …"; no, take back and forget each leave every table as before. A skill with a tie leaves "What came up". The small made-up career (two early jobs, three papers, one hostile) opens behind a flag.
- **Stories:** rt-46a, rt-39a (both start now), rt-46b, rt-47, rt-48, rt-49, rt-50. **Layers and files:** L3 new `src/ties.ts`, `src/record.ts`, `src/suggestion-refusals.ts`, `src/forget-twin.ts`, `src/forget.ts`, `src/owner.ts` and `src/review.ts` (ties left out); L7 new `src/spans.ts`, `src/app/routes/spans.ts`; L9 new `web/src/parts/Explain.tsx`, `YearsOfUse.tsx`, `Marks.tsx`, `states.ts`, `Timeline.tsx`; L13 `src/demo.ts`.
- **Waits for:** V1; rt-56 before rt-46b (grouping must be fast before ties); briefs A and B for rt-49 and rt-50.
- **Not yet:** a paper that makes a tie; an answer to a tie on a screen (V7); the trays (rt-05, after (b)).
- **Verified by:** one table test comparing every table before and after suggest, yes, take back; no, then the same pair from a second paper (seen) and another job (added); yes, then forget; a role made by a yes, a tie, the role taken back, no orphan evidence; an old `practiced_in` edge gets no second one. Playwright at 1440 and 390: the technology in its job's years, not at the year of a talk.
- **Limits:** each span carries its number of distinct sources and a link to its paper, waiting ties too (D79); S8: spans 0.2 s, timeline with waiting spans 0.5 s; S7 (now in rt-47): forget with ties and three backups in 5 s, progress per backup; item 10; item 14 for `/api/spans`. **Commit:** "feat: a tie puts a technology into the years of its work". **Size:** large (7 stories).

### V3. Step 3, the part before (b): one state, and held edges silent everywhere

- **Works after:** one function gives the state of a fact or edge; an edge whose evidence is all held speaks in no reader (resume, neighbour, model, years, map, other programs), which matters at once because the upgrade makes employer edges. A switched made-up twin answers as before.
- **Stories:** rt-51. **Layers and files:** L4 new `src/state.ts`; L7 one call each in `src/owner.ts`, `src/connections.ts`, `src/twin.ts`, `src/skills.ts`, `src/for-others.ts`, `src/model/for-model.ts`.
- **Waits for:** rt-27a (`accepted_by` and the log). **Not yet:** the marks for a taken-in edge in each reader (rt-52, rt-53, in V6): before a pass runs no such edge exists (D73).
- **Verified by:** hold then release per reader; the switched twin through every reader before and after the upgrade, same answers except the employer edges and what `edgeShown` hides. **Limits:** item 2: no leak. **Commit:** "feat: one state for every fact and edge; a held edge is silent". **Size:** medium.

### V4. Step 3b: a paper can be held; lists stay fast

- **Works after:** the opened paper says held or not, and the owner holds or frees it there; Add lists the held papers with the reason of each and "Let it go"; code holds health, legal, tax and other people's papers by their words; a paper not yet looked at is given to no reading; a held paper is in no tie, card, span or search. Waiting reads only its page.
- **Stories:** rt-56, rt-54a, rt-54b, rt-55. **Layers and files:** L4 new `src/paper-hold.ts`, `src/held.ts`, `src/recording-hold.ts`; L5 `src/material/read-all.ts` (`toRead`), `src/material/suggest.ts` (check before each part is sent); L6 `src/career-cards.ts`; L7 `src/owner.ts` (`listWaiting`), `src/review.ts`; L8 `src/app/routes/papers.ts`; L9 new `web/src/parts/PaperHold.tsx`, `SourcePanel.tsx`, `Add.tsx`.
- **Waits for:** V0 for rt-56; rt-40b and rt-45 for rt-54a; brief I for rt-55. **Not yet:** the list of what would be sent before "Read my papers" (rt-74).
- **Verified by:** the marker word with the paper holds added; no row means "not looked at" and `toRead` gives none out (D69); an unsure paper is held and can be freed; a quote of a held paper is held and let go with it (`held_evidence.source`).
- **Limits:** item 1; S6: 50 rows in 0.5 s at 30,000 waiting, ties skipped in SQL; S1: cards 1 s, next question 1 s; item 14. **Commit:** "feat: a paper can be held, and nothing held is read". **Size:** medium.

### V5. Step 4, and release (b): a paper read gives `?` bars

- **Works after:** one paper read (one by one, from Add) asks where each technology was used; ties wait, drawn with `?` over the years of their job, and the group says in words that this version cannot take an answer yet. A certificate's skills come as today. Release (b) goes out: formats 9 and 10, one `feat!`, one yes of the owner.
- **Stories:** rt-57, rt-58, rt-60, rt-61. **Layers and files:** L3 new `src/tie-heading.ts`; L5 `src/material/suggest.ts`; L13 `web/e2e/release-b.spec.ts` with the fixed answers; L14 `CHANGELOG.md`; L15.
- **Waits for:** V1 to V4 merged, with the screens of rt-44, rt-50 and rt-55 (briefs A, B, I). **Not yet:** an answer to a tie; the trays; reading again by the table (rt-59); passes.
- **Verified by:** the heading rows (skills list under the last job, two columns, a table, a page break); the hostile paper gets no tie in; the mark carries the reading's version; release check (b): one paper read with a fixed answer gives `?` bars at two early jobs, at 1440 and 390. Live (rt-61): backup checked, the owner's yes, upgrade, counts before and after, held papers counted, a few papers read.
- **Limits:** item 8 (random fence, hidden text dropped, both ends checked by code); S3: 90 items stored in 0.5 s; S8. **Commit:** "feat!: the reading asks where a thing was used". **Size:** large.

### V6. Step 5, the doors, and the trays

- **Works after:** two tailored versions of one resume count as one source on cards, the map and "hardly shown". A taken-in tie set by a test adds no job to a resume and nothing to a neighbour's answer; the model is told "taken in automatically, not checked"; years leave it out. The wall of names is gone: trays, with "Not tied to any work".
- **Stories:** rt-62, rt-52, rt-53, rt-05. **Layers and files:** L6 new `src/distinct-sources.ts`, `src/career-cards.ts` (count in the line key), `src/hardly-shown.ts`; L7 `src/connections.ts`, `src/owner.ts`, `src/review.ts` (rt-52); `src/twin.ts`, `src/skills.ts`, `src/for-others.ts`, `src/model/for-model.ts`, `src/public-copy.ts` (rt-53); new `src/untied.ts`, `web/src/parts/Trays.tsx` (rt-05).
- **Waits for:** rt-56 for rt-62; rt-51 for the two reader stories; rt-50 and brief B for rt-05. None holds up (b); all are in before rt-66.
- **Verified by:** a tailored copy at 0.73 is one, two fresh papers two; each door (neighbour, public copy, resume, model, MCP, command line) for each state; a hidden end hides the tie; everything drawn plus everything in trays adds up.
- **Limits:** S8: first count 1 s, not repeated per card; item 9; S5: one tie pulls in no unrelated skill, †50 facts and 200 edges to the model; the map under 1 s at 5,000 edges. **Commit:** "feat: one count of sources; readers tell taken in from yes". **Size:** large.

### V7. Step 6, and release (c): one yes for a job

- **Works after:** Waiting shows three job cards; every undisputed line is ticked, a line with one source says so; one yes takes the ticked lines, ends before ties; a disputed line has its question. A certificate's skills are now ties, ticked under it. The `?` bars of that job lose their `?`, and undo brings them back. A `?` leads to its job card, which has an address; what stands on a card is no row of its own and is not counted in the badge. The trays go out with it.
- **Stories:** rt-64a (starts now), rt-63, rt-64b, rt-18 (with the check and note of release (c)). **Layers and files:** L6 `src/career-cards.ts`, new `src/conflicts.ts`, new `src/questions.ts`; L5 `src/certificates.ts` (D37); L8 `src/app/routes/questions.ts`; L9 new `web/src/parts/Page.tsx` (the page with its margin, built once), `JobCard.tsx`, `Question.tsx`, `Waiting.tsx`; L13 `web/e2e/release-c.spec.ts`.
- **Waits for:** V5, rt-62, rt-05; briefs A, E, F for rt-18. **Not yet:** passes; questions on Home; joining two spellings.
- **Verified by:** every tie has a card (employer, giver, "No employer named"); the D30 table row by row in one function; an answer can be "later"; release check (c): one yes on the card takes the `?` away and undo brings it back; the sentence of (b), "cannot take your answer yet", is gone.
- **Limits:** S1: 20 lines answered in 2 s, cards 1 s; S2: one job with 1,000 overlapping date ranges under 1 s; item 14. **Commit:** "feat: one yes for a job, with its questions". **Size:** large.

### V8. Step 7: passes open, with their log, undo and switch

- **Works after:** auto accept is on at `careful`; a pass takes in what two distinct sources agree on, ties and every kind; Waiting has "For you | Taken in automatically" by pass and job; a line, a job, a pass or all can be undone and taken in again; Home says once what happened.
- **Stories:** rt-27b, rt-66, rt-67, rt-28a, rt-28b. **Layers and files:** L6 `src/auto-accept.ts`, `src/career-cards.ts`, `src/record.ts`; L8 `src/app/routes/passes.ts`; L9 new `web/src/parts/AutoLog.tsx`, `Waiting.tsx`, `Settings.tsx`, `Home.tsx`.
- **Waits for:** V6 and V7; rt-27b after rt-56 and rt-64a, any time before rt-66; briefs D and A for rt-28a and rt-28b. Passes stay shut until rt-28b, whose last criterion opens them (D57, D76).
- **Not yet:** rating, judging and lessons (rt-86).
- **Verified by:** a pass over the switched made-up twin: every reader's answers before and after, nothing lost, only marks new (D68); undone lines stay out of the next pass; "Take it in again" brings back the same press and names what it left out; a pass stopped half way is closed at the next start; a summary never comes in; the hostile paper gets nothing in at `careful` and `wide`.
- **Limits:** items 5, 6, 8; S1: 1,000 lines in 1 min, no freeze over 0.5 s; S4: undo of a 1,000-line pass under 10 s, with progress, safe to stop; item 14. **Commit:** "feat: automatic acceptance, with its log and undo". **Size:** large.

### V9. Step 8: the sources (d) needs

- **Works after:** LinkedIn positions, volunteering and projects make card lines, and "Title at Employer" meets its role; a certificate says whether the paper itself is on file and asks "Which version?"; notes give ties.
- **Stories:** rt-68, rt-71a, rt-72a. **Layers and files:** L5 `src/material/linkedin.ts`, `src/suggestion-identity.ts` (title rule); `src/certificates.ts`; `src/material/notes.ts`, `src/material/suggest.ts`.
- **Waits for:** rt-41 for rt-68; rt-58 and rt-63 for rt-71a; rt-58 for rt-72a. Three different files; they run together.
- **Verified by:** same number one certificate, other number or date two; a version answered renames the certificate; a role on file as "Title at Employer" matches. **Limits:** item 8 (a page by somebody else is never the owner's word). **Commit:** "feat: LinkedIn, certificates and notes give ties". **Size:** medium.

### V10. Step 9, and release (d): one press reads all; the owner tests

- **Works after:** "Read my papers" on Add shows what is in and what is not and what would be sent, reads all papers in the server (the longest of a family of close versions first), can be stopped, goes on after a restart, says when the plan's limit is reached, and a pass follows. Release (d) goes out; the owner's own twin is read and passed over; the owner is asked to test.
- **Stories:** rt-59, rt-73, rt-74, rt-39b, rt-75, rt-76, rt-77. **Layers and files:** L3 `src/record.ts` (reading again); L5 `src/material/read-all.ts`; L8 `src/app/routes/reading.ts`; L9 new `web/src/parts/ReadPapers.tsx`, `Add.tsx`, `Home.tsx`; L13 `src/demo.ts`, `web/e2e/release-d.spec.ts`; L15.
- **Waits for:** V8, V9; brief C. **Not yet:** the drawn look; two spellings of a technology are still two rows.
- **Verified by:** the eight rows of reading again; the D44 check on the rich career of 100 papers: read, one pass at `careful`, open the timeline; one platform at two early jobs in those years, one tie taken in (two distinct sources), the other with `?`; Playwright at 1440 and 390. D34: nothing is in neither. Under 10 questions. Live (rt-76): backup, the few pages of the owner's site taken one by one (D75), read all, one pass, counts only. rt-77: the owner's own test, their findings into `/plugin-hive:triage`.
- **Limits:** item 10 (forget reaches the reading's progress file and text in memory); time shown only after five papers; no freeze over 0.5 s. **Commit:** "feat: read my papers, in the window". **Size:** large.

### After (d), when ready (D75): the site's list, the typed certificate, the owner's spoken words

- **Works after:** the owner's site lists its pages, the owner ticks and takes them with one press; the owner types a certificate; interview answers and own turns in recordings give ties. Each goes out by the updater when it is ready; none needs a format.
- **Stories:** rt-69, rt-70, rt-71b, rt-72b. **Layers and files:** L5 `src/material/page.ts`, `src/interview/read.ts`, `src/recordings.ts`; L8 `src/app/routes/site.ts`, `certificate.ts`; L9 `web/src/parts/FromWebsite.tsx`.
- **Waits for:** rt-62, brief C, rt-71a, rt-72a. **Verified by:** an endless calendar, a site map that lists itself, a redirect to an inside address and to another host; a page nearly the resume counts with it as one.
- **Limits:** item 12: 60 requests, 2 MB, 15 s, 5 redirects, †5 min and 50 MB in all, site map depth 2 and 5 MB unpacked, PDF 10 MB; item 14. **Commit:** "feat: the website's pages with one press". **Size:** medium.

### V11. Slice 2a: a job opened on the drawn timeline

- **Works after:** the timeline has employer rows as approved; a job opens under its row as a page with its margin, each line with its source numbers; pointing, focus and press say the same on every row; `years-from` answers "why these years".
- **Stories:** rt-78, rt-79, rt-80, rt-81. **Layers and files:** L7 new `src/opened.ts`, `src/app/routes/opened.ts`; L9 `web/src/parts/Page.tsx` (widened from rt-18's), `Timeline.tsx`, `web/src/motion.css`.
- **Waits for:** release (d); briefs E and A. **Verified by:** screen tests at 390, 1100, 1440, light and dark, keys and reader; one count of held pieces per opened fact; `visual-qa` and Ariadne. **Limits:** items 9, 14; the opened job in 0.5 s†. **Commit:** "feat: a job opened, with where it is written". **Size:** large.

### V12. Slice 2b: a useful Record

- **Works after:** Record has Jobs, Projects and Technologies with distinct-source counts and filters; a certificate shows version, giver and "The certificate itself is not on file", and the owner can type one in a form.
- **Stories:** rt-82, rt-104, rt-103. **Layers and files:** L9 `web/src/screens/Record.tsx`. **Waits for:** V11; brief G. **Verified by:** 60 jobs and projects, empty filter, nothing found; `design-review`. **Limits:** 50 rows and Show more. **Commit:** "feat: Record by job, project and technology". **Size:** medium.

### V13. Slice 2c: questions, Say where, and two names that are one

- **Works after:** a question shows on Home and on the opened page, three at a time, and an answer closes it everywhere; the owner ties a piece to a job; two spellings, or two facts of one job, are joined, with both lists shown first.
- **Stories:** rt-83, rt-84, rt-85. **Layers and files:** L3 `src/record.ts` (join); L6 `src/questions.ts`; L9 `Home.tsx`, new `web/src/parts/SayWhere.tsx`, `Join.tsx`.
- **Waits for:** V11; briefs F and H. **Not yet settled:** the undo of a join has no place in format 10; rt-84 may be format 11 and a breaking release (D71). **Verified by:** a join and its undo leave no orphan; D34 holds after a join. **Limits:** item 10; next question 1 s. **Commit:** "feat: questions on Home; say where; join two names". **Size:** medium.

### V14. Slice 2d: judging, Home and Settings as drawn; slice 2 goes out

- **Works after:** the owner judges what was taken in by a hand of cards (right, wrong, not sure, later), and the ratings are kept as lessons; Home and Settings have the approved groups, with the own button in its place and the switches under each version.
- **Stories:** rt-86, rt-87 (with rt-12), rt-07, rt-88. **Layers and files:** L6 `src/auto-accept.ts` (rating routes, lessons with ids, from pull request 212); L9 new `web/src/parts/Judge.tsx`, `Home.tsx`, `Settings.tsx`, `web/src/parts/Deck.tsx`, `web/src/screens/HowYouSound.tsx`.
- **Waits for:** V8, V13; brief H; PANT-4635. **Verified by:** "wrong" never overwrites the owner's later work; lessons hold no name; `#automatic` still lands; `polish-audit`. Live: update, counts, D34 on counts. **Limits:** item 5. **Commit:** "feat: judging what was taken in; Home and Settings as drawn". **Size:** large.

### V15. Slice 3a: `llama-server` in the package (starts now)

- **Works after:** the package for Linux and for a Mac carries `llama-server` and one small embedding model, pinned with checksum and licence; a test starts it on port 0, reads the port it got and stops it.
- **Stories:** rt-89. **Layers and files:** L11 new `vendor/llama-server.json`, `vendor/model.json`, `scripts/package`, `scripts/package-linux`, `scripts/build-mac-tools`, `scripts/package-check.ts`, `scripts/check-licences`, `desktop/Entitlements.plist`.
- **Waits for:** a Mac to try signing on. **Verified by:** weight measured against about 55 MB; Mac signing tried at once, which decides between D10's two roads; nothing fetched on first start. **Limits:** item 11 (checksum when packed). **Commit:** "build: llama-server and the small model in the package". **Size:** medium.

### V16. Slice 3b: documents found by word, at their line

- **Works after:** search finds a passage of a paper and opens it at its line. **Stories:** rt-90. **Layers and files:** L7 `src/index-recordings.ts`, new `src/index-documents.ts`, `src/twin.ts` (`find`).
- **Waits for:** rt-54b. **Verified by:** a held paper's marker word is in no index row; forget removes its rows. **Limits:** items 1, 10; find in 0.5 s†. **Commit:** "feat: papers are searchable in passages". **Size:** medium.

### V17. Slice 3c: the app runs its own layers; slice 3 goes out

- **Works after:** the app starts `llama-server` and its own Mnemosyne by itself, on an own twin; search by meaning answers with nothing installed or typed; Settings says on, being built, or off and why; a forget rebuilds the index while words answer.
- **Stories:** rt-91, rt-92, rt-93, rt-94, rt-95. **Layers and files:** L11 new `vendor/mnemosyne.json`, new `src/layers/run.ts`, `src/layers/guard.ts`, `src/meaning.ts`, `src/backup.ts`, `src/forget.ts`; L9 `Settings.tsx`, `Home.tsx`.
- **Waits for:** V15, V16; Mnemosyne's tagged release (PANT-4799); brief H. **Verified by:** no process after the parent is killed; no forgotten word in the folder's bytes; a clean offline start on Linux and a Mac; an orphan stopped only when pid, start time and command match.
- **Limits:** items 10, 11, 14; lookup 2 s, save of 32 pieces 120 s. **Commit:** "feat: search by meaning, set up by itself". **Size:** large.

### V18. Voice a: the owner's voice file is in

- **Works after:** the training script writes a GGUF add-on; Settings takes the file at this computer, checks it, copies it by hash and says what it was trained on.
- **Stories:** rt-96 (starts now), rt-97. **Layers and files:** L12 `training/voice.py`, `training/test_voice.py`, new `src/voice/file.ts`, `src/app/routes/voice.ts`; L9 `Settings.tsx`.
- **Waits for:** V15; brief H for the field. **Verified by:** a broken file of each kind is refused before native code sees it. **Limits:** item 13: †500 MB; item 14. **Commit:** "feat: a trained voice comes in as a file". **Size:** medium.

### V19. Voice b: replies in the owner's own words

- **Works after:** a chat reply is thought by the owner's Claude and worded by their own model, paragraph by paragraph; plain text is one press away; a forget turns the voice off and Settings says why. Blind cards judge it.
- **Stories:** rt-102 (brief J), rt-98, rt-99, rt-100. **Layers and files:** L12 `src/app/chats.ts`, `src/model/on-this-computer.ts`, `src/check.ts`, `src/forget.ts`; L9 `web/src/screens/Chat.tsx`.
- **Waits for:** V18; brief J for rt-98. **Verified by:** rewrites built to break facts stay plain; addresses and "not on file" come back word for word; a crash gives plain; the GPU is left alone while other work runs. Live (rt-100): trained by the planner on writing already cleared, counts only; the owner judges by cards.
- **Limits:** item 13; a paragraph that takes too long stays plain†. **Commit:** "feat: replies worded by the owner's own voice". **Size:** large.

### Design track (beside everything)

Order: A (begun); then B, I, C, D and E together; then F and G; then H, the voice field and the Search block first; J before rt-98. One design story each (rt-30 to rt-38, rt-102), by the ui-designer, each with a release (D79): (b) A, B, I; (c) E, F; (d) C, D; slice 2 G, H; voice J. The additions to B, C, D, F and H of [career-ui-plan-review](career-ui-plan-review.md), part 5, go into the briefs before they are given out, and its parts 3 and 4 into the screen stories word for word.

## 3. What can run at the same time

Lanes own their files. Two stories of one lane never run together; lanes do.

| Lane | Stories, in order | Files only this lane writes |
| --- | --- | --- |
| Record | rt-40a, rt-27a, rt-40b, rt-41, rt-46a, rt-46b, rt-47, rt-59, later rt-84 | `src/home.ts`, `src/upgrade.ts`, `src/ties.ts`, `src/suggestion-refusals.ts`, `src/forget-twin.ts`, `src/forget.ts` |
| Alone, own new file | rt-43 `src/upgrade-back.ts`; rt-57 `src/tie-heading.ts`; rt-64a `src/conflicts.ts`; rt-48 `src/spans.ts`; rt-05 `src/untied.ts`; rt-101 the two folders | nobody else writes them |
| State | rt-45, rt-42, rt-54a, rt-54b; rt-51; then rt-52 beside rt-53 | `src/held.ts`, `src/recording-hold.ts`, `src/paper-hold.ts`, `src/state.ts` |
| Reading | rt-58, rt-73; rt-68, rt-71a, rt-72a beside each other; later rt-69, rt-72b | `src/material/linkedin.ts`, `page.ts`, `notes.ts`, `read-all.ts`, `src/interview/read.ts` |
| Cards | rt-56, rt-62, rt-27b, rt-63, rt-64b, rt-66, rt-67, later rt-86 | `src/distinct-sources.ts`, `src/questions.ts`, `src/auto-accept.ts`, `src/hardly-shown.ts` |
| Window | one story per screen file at a time: `Timeline.tsx` rt-50, rt-05, rt-80; `Add.tsx` rt-55, rt-74, rt-70; `Record.tsx` rt-82, rt-104, rt-103; `Waiting.tsx` rt-18, rt-28a; `Settings.tsx` rt-44, rt-28b, rt-87, rt-93, rt-97; `Home.tsx` rt-28b, rt-74, rt-83, rt-87; `SourcePanel.tsx` rt-55 | each its own new part; rt-49 alone writes `Marks.tsx`, `states.ts`, `Explain.tsx` |
| Made-up | rt-39a, rt-60, rt-39b, rt-75 | `src/demo.ts`, `web/e2e/release-*.spec.ts` |
| Packing, Voice, Design | rt-89, rt-91, rt-92, rt-94; rt-96 to rt-99; rt-30 to rt-38, rt-102 | `vendor/`, `scripts/package*`, `src/layers/`, `src/meaning.ts`; `training/`, `src/voice/file.ts`, `src/app/chats.ts`; `.pHive/design/`, `.pHive/brand/motion.yaml` |

**File queues** (a file two lanes meet in; one story at a time, in this order):

| File | Order |
| --- | --- |
| `src/record.ts` | rt-41, rt-46b, rt-47, rt-27b, rt-59, rt-66, rt-67, rt-84 |
| `src/career-cards.ts` | rt-56, rt-62, rt-27b, rt-63, rt-64b, rt-66, rt-67 (rt-27b is built while release (b) is checked, so it never stands before (b)) |
| `src/owner.ts` | rt-56, rt-51, rt-46b, rt-52 |
| `src/review.ts` | rt-56, rt-46b, rt-52 |
| `src/material/suggest.ts` | rt-54a, rt-58, rt-59, rt-72a, rt-72b |
| `src/certificates.ts` | rt-63, rt-71a, rt-71b |
| `src/connections.ts` | rt-51, rt-62, rt-52 |
| `src/for-others.ts` | rt-42, rt-51, rt-53 |
| `src/material/read-all.ts` | rt-54a, rt-73 |
| `src/suggestion-identity.ts` | rt-59, rt-68 |
| `src/employer-edges.ts` (new, D81) | rt-41, rt-66, rt-84 |

## 4. Overlay diagram

```mermaid
graph TD
  accTitle: Increments over layers and releases
  accDescr: Each box is an increment with the layers it cuts. Arrows are the order. Releases a to d close slice 1; slice 2, slice 3 and the voice follow; packing, design and the stories that start now run beside.
  NOW["start now: rt-101, 40a, 43, 46a, 64a, 39a, 30, 89, 96"] -.-> V1
  V0["V0 release a · L4 L5 L14"] --> V1["V1 step 1, formats 9 and 10 · L1 L3 L4 L8"]
  V0 --> V4["V4 step 3b held papers, fast lists · L4 L5 L6 L9"]
  V1 --> V2["V2 step 2 one tie · L3 L7 L9 L13"]
  V1 --> V3["V3 step 3 state, held edges silent · L4 L7"]
  V1 --> V4
  V4 --> V2
  V2 --> V5["V5 step 4 + release b · L3 L5 L13 L15"]
  V3 --> V5
  V4 --> V5
  V4 --> V6["V6 step 5, doors, trays · L6 L7 L9"]
  V3 --> V6
  V5 --> V7["V7 step 6 + release c · L5 L6 L8 L9"]
  V6 --> V7
  V7 --> V8["V8 step 7 passes · L6 L8 L9"]
  V6 --> V8
  V7 --> V9["V9 step 8 LinkedIn, certificates, notes · L5"]
  V8 --> V10["V10 step 9 + release d, owner tests · L5 L9 L13 L15"]
  V9 --> V10
  V10 --> AD["after d: site list, typed certificate, spoken words · L5 L8 L9"]
  V10 --> V11["V11 opened job · L7 L9"]
  V11 --> V12["V12 Record · L9"]
  V11 --> V13["V13 questions, join, maybe format 11 · L3 L6 L9"]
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

- **The training screen, rounds and recipes of the voice:** stay in the epic `voice-training` (D13). **Turning imported edges round, renaming LinkedIn roles in the upgrade:** not done; one matching rule, in rt-68 (D24).
- **A page for conflicts, a badge for one-source lines, "accept all", zoom by wheel, a vendor row on the timeline, years added up:** left out (UI review part 6).
- **Aliases for skills before slice 2:** two spellings are two rows until V13; the release note says so (D38). **A `version` field on a certificate:** not made; the version stays in the name, and "Which version?" renames (D71). **A table for `find_index` by link:** only if rt-47 misses S7; measured before (b), because it would belong in format 10.
- **A second embedding model for other languages; fetching the packed parts on first start:** no story unless rt-89 shows the need. **The desktop layout redo (PANT-4635):** its own ticket; rt-87 fits the groups, not the widths.

## 6. Risk by slice

| Increment | Risk | The main one |
| --- | --- | --- |
| V0 | low | four pieces of other builders must all land first |
| V1 | high | the only copy of the record is rewritten; tables and claim shapes are frozen at (b) before V7 and V8 use them |
| V2 | medium | `src/record.ts` is the meeting point of eight stories |
| V3 | medium | one reader without the call lets a held edge speak |
| V4 | high | holding by words misses a paper, and a miss goes to an online model |
| V5 | high | a breaking release; how well a model ties is unknown |
| V6 | high | one missed reader makes a taken-in edge read as the owner's; 0.5 is a guess |
| V7 | medium | three briefs in a row (A, E, F) stand before the screen |
| V8 | high | pull request 212 has none of D63's changes yet; speed at 30,000 rows; undo that must hold |
| V9, V10 | medium | the plan's limit of the owner's Claude; early jobs with one source |
| after (d) | medium | the fetcher's check is loosened for site maps and PDFs |
| V11 to V14 | medium | `Timeline.tsx` is rebuilt under the new rows; a join may cost format 11 |
| V15 to V17 | high | Mac signing, port 0, an unreleased Mnemosyne |
| V18, V19 | medium | a rewrite changes meaning past its checks; speed |

## 7. Moldability notes

- rt-52 and rt-53 may go out in (c) or in (d); only rt-66 waits for them. rt-64b's question on the card may follow in (d): (c) can ship a disputed line with both sides and no tick. Not taken here; it would shorten the line to (c) by one. V12 and V13 can swap. rt-07 hangs on nothing in the career.
- V15, V16 and rt-96 can start early. V17 slips alone if Mnemosyne's release is late. A need for a table or a field found after (b) is format 11 and a second breaking release.

## 8. Story list

`dep` are story ids without "rt-". `Rel`: 1a to 1d are the releases of slice 1, "1d+" follows (d) when ready. `V` is the increment; `epic.yaml` is written from this table by script. cx: L low, M medium, H high. All `tdd` unless design or live.

| Id | Title | Purpose | dep | Brief | Rel | V | Extends | cx |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rt-26 | The rest of a LinkedIn export (PANT-4781) | story file for pull request 208 |  |  | 1a | V0 |  | M |
| rt-27a | Automatic acceptance: the tables (PANT-4792) | `accepted_by`, three tables with `target` and ids, step 8 to 9, forget | 29 |  | 1b | V1 | rt-25 | L |
| rt-27b | Automatic acceptance: the engine, shut (PANT-4792) | engine, routes, command; "pass"; on rt-64a's rule | 27a, 56, 64a, 101 |  | 1d | V8 | rt-25 | H |
| rt-28a | The log and undo in Waiting (PANT-4793) | by pass and job; take in again | 67, 18, 34, 49 | D, A | 1d | V8 | rt-27 | H |
| rt-28b | The switch, the notice, and passes open (PANT-4793) | on by default; its last criterion opens the passes | 28a | D | 1d | V8 | rt-27 | M |
| rt-29 | Release (a) | 210, 208, 211, PANT-4798 out; checked on a made-up twin | 26 |  | 1a | V0 |  | L |
| rt-30 | Brief A: marks and explanation | design story; `explain`, `years-from` in motion.yaml |  | A | 1b | V2 | rt-04 | M |
| rt-31 | Brief B: years of use and trays | design story; (b) without answers and without trays | 30 | B | 1b | V2 | rt-04 | M |
| rt-32 | Brief I: holding a paper, the way back | design story; the first start; the closing page after going back | 30 | I | 1b | V1 |  | L |
| rt-33 | Brief C: Read my papers | design story; starts from I's list; goes on by itself; the website's list | 30, 32 | C | 1d | V10 |  | M |
| rt-34 | Brief D: automatic acceptance | design story; by pass and job; what "Take it in again" left out | 30 | D | 1d | V8 |  | M |
| rt-35 | Brief E: the page with its margin | design story | 30 | E | 1c | V7 |  | H |
| rt-36 | Brief F: job card and questions | design story; giver's card, "No employer named"; "Which stay?", a card over 100 lines | 35 | F | 1c | V7 |  | H |
| rt-37 | Brief G: Record | design story | 35 | G | 2 | V12 |  | M |
| rt-38 | Brief H: forms, judging, Settings | design story; the voice field and Search block first; a typed certificate | 36, 37 | H | 2 | V13 |  | M |
| rt-39a | The small made-up career | two early jobs, three papers, one hostile; behind a flag |  |  | 1b | V2 |  | M |
| rt-39b | The rich made-up career | 17 years, 100 papers, tailored versions, an export, a site | 39a |  | 1d | V10 |  | H |
| rt-40a | An upgrade checked by content | content compare, free space, flush; no new format |  |  | 1b | V1 |  | M |
| rt-40b | Format 10: tables and claim shapes | the list of D71, an SQL test per table | 27a, 40a, 46a |  | 1b | V1 |  | H |
| rt-41 | Every job has its employer edge | upgrade step, `acceptOne`, `moveEmployer`; `src/employer-edges.ts`; the badge is the same after the upgrade | 40b, 42 |  | 1b | V1 |  | H |
| rt-42 | A copy knows its original | `piece_copy` read for who may see, side, held | 40b |  | 1b | V1 |  | M |
| rt-43 | The way back, by command | `sosia upgrade back`, in its own file; says what is lost; a mark stops every upgrade until asked |  |  | 1b | V1 |  | M |
| rt-44 | The way back, in Settings | the button, at this computer only | 43, 32, 101 | I | 1b | V1 |  | L |
| rt-45 | One marker word through every held state | the shared test; `sourceHeld` everywhere | 29 |  | 1b | V1 |  | M |
| rt-46a | The tie, without a write | `src/ties.ts`: schema with `issuer` and `credentialId`, `RELATION_OF`, keys |  |  | 1b | V2 |  | M |
| rt-46b | A tie: suggest, yes, take back | out of counts, Waiting and `review.ts` | 46a, 41, 56 |  | 1b | V2 |  | H |
| rt-47 | A tie's no and forget; a fact with its ties | one press takes back a fact; no orphan; forget stays fast | 46b |  | 1b | V2 |  | H |
| rt-48 | Spans | years of use, worked out on read; waiting spans apart; each span with its source count and paper link | 46a, 51, 101 |  | 1b | V2 |  | M |
| rt-49 | Marks, words and the explanation box | one words module; the half square | 30 | A | 1b | V2 |  | M |
| rt-50 | "What you worked with" on today's timeline | rows by work, `?`, the box on new rows; a tied skill leaves "What came up"; says a tie cannot be answered yet | 48, 49, 31, 39a | A, B | 1b | V2 |  | H |
| rt-05 | Trays, with "Not tied to any work" | the wall of names goes; reads in `src/untied.ts` | 50, 31 | B | 1c | V6 | itself | M |
| rt-51 | One state; held edges silent in every reader | `stateOf`, `edgeShown`; GigRadar's as today | 27a |  | 1b | V3 |  | M |
| rt-52 | The owner's reads tell taken in from yes | years, map, employer lookup, review | 51, 62, 46b |  | 1c | V6 |  | M |
| rt-53 | The doors tell taken in from yes | resume, neighbour, model, other programs, public copy | 51, 42 |  | 1c | V6 |  | H |
| rt-54a | A paper can be held: the hold and its gate | by the owner; not looked at means not read | 40b, 45 |  | 1b | V4 |  | M |
| rt-54b | Papers held by their words | health, legal, tax, other people's; looked at once | 54a |  | 1b | V4 |  | M |
| rt-55 | Held papers, on Add and on the opened paper | the list with each reason and "Let it go"; hold and free on the paper | 54a, 32, 101 | I | 1b | V4 |  | L |
| rt-56 | Group once, read one page | cards and Waiting stay fast | 29 |  | 1b | V4 | rt-25 | M |
| rt-57 | The heading rule, checked by code | `src/tie-heading.ts`; reach of a heading; table rows | 46a |  | 1b | V5 |  | M |
| rt-58 | The reading asks where a thing was used | `ties` list, fence, one batch, the mark's version | 57, 54a, 56, 46b |  | 1b | V5 |  | H |
| rt-59 | Reading again | the eight rows | 58 |  | 1d | V10 |  | M |
| rt-60 | Release (b): check, fixed answers, note, `feat!` | `?` bars at two early jobs | 44, 47, 50, 51, 54b, 55, 58 |  | 1b | V5 |  | M |
| rt-61 | Release (b) on the owner's own twin | live: backup, yes, upgrade, counts | 60 |  | 1b | V5 |  | M |
| rt-62 | Distinct sources, one function | 0.5 of the shorter; three counts become one | 56 |  | 1c | V6 | rt-25 | H |
| rt-63 | Ties and ends on the job card | three kinds of card; ticked lines; a certificate's skills as ties; what is on a card is no row and not in the badge | 62, 47, 58 |  | 1c | V7 | rt-25 | H |
| rt-64a | What is a conflict | the D30 table as one function, `src/conflicts.ts` |  |  | 1c | V7 |  | M |
| rt-64b | The question, and its answer | saved with undo; "later" | 64a, 63, 101 |  | 1c | V7 |  | M |
| rt-18 | The job card in Waiting, and release (c) | one yes for a job; builds `Page.tsx`; a `?` leads to its card, which has an address; check and note of (c) | 63, 64b, 49, 35, 36, 05 | A, E, F | 1c | V7 | itself, rt-65 | H |
| rt-66 | Passes for ties and every kind | `careful`, `wide`; never a summary; fast; still shut | 27b, 52, 53, 63 |  | 1d | V8 | rt-27 | H |
| rt-67 | Undo that holds; take it in again | the print and the press; names what it left out | 66 |  | 1d | V8 | rt-27 | H |
| rt-68 | LinkedIn positions, volunteering, projects | each a title and an employer; the title rule | 26, 41 |  | 1d | V9 | rt-26 | M |
| rt-69 | The owner's website: list and limits | same host, 60 requests, PDF as a file | 62, 101 |  | 1d+ | V10+ | rt-19 | H |
| rt-70 | The website's pages, ticked and taken | one press | 69, 33, 74 | C | 1d+ | V10+ | rt-19 | M |
| rt-71a | Certificates: the paper itself, one or two, the version | "Which version?" renames | 58, 63 |  | 1d | V9 | rt-16 | M |
| rt-71b | A certificate typed by the owner | `addOwnFact` gets a route | 71a, 101 |  | 1d+ | V10+ | rt-16 | L |
| rt-72a | Notes give ties | the same reading | 58 |  | 1d | V9 | rt-20 | L |
| rt-72b | Interview answers and own turns give ties | speech has no headings | 72a |  | 1d+ | V10+ |  | M |
| rt-73 | Reading all papers, in the server | longest of a family first; stop, go on, limit said, a pass follows | 59, 62, 66, 101 |  | 1d | V10 | rt-24 | H |
| rt-74 | Read my papers, on Add and Home | what is in, what would be sent, holding on Add, the receipt | 73, 33, 55 | C | 1d | V10 |  | H |
| rt-75 | Release (d): the D44 check | and D34, and under 10 questions | 28b, 05, 39b, 68, 71a, 72a, 74 |  | 1d | V10 |  | M |
| rt-76 | Release (d) on the owner's own twin | live: site pages one by one, read all, first pass, counts | 75 |  | 1d | V10 | rt-23 | M |
| rt-77 | The owner's test | their findings go to triage | 76 |  | 1d | V10 |  | L |
| rt-78 | `opened`: the tree under a job | state, source numbers, conflict per line | 52, 101 |  | 2 | V11 |  | H |
| rt-79 | The page with its margin, widened | rt-18's part, for every opened thing | 35, 49, 18 | E | 2 | V11 |  | H |
| rt-80 | The drawn timeline with the opened job | employer rows; the box on all rows; `years-from` | 78, 79, 05 | A, E | 2 | V11 | rt-04 | H |
| rt-81 | Opened project, client, technology, certificate | the same page from the other end | 80 | E | 2 | V11 |  | M |
| rt-82 | Record: Jobs, Projects, Technologies | columns, filters | 79, 78, 37 | G | 2 | V12 |  | H |
| rt-104 | Certificates in Record: version, paper, giver | "not on file" said | 82, 71a | G | 2 | V12 | rt-16 | M |
| rt-83 | Questions on Home and on the opened page | three at a time | 64b, 36, 80 | F | 2 | V13 |  | M |
| rt-84 | Two names that are one, in the record | technologies, employers, two facts of one job; may be format 11 | 67 |  | 2 | V13 |  | H |
| rt-85 | Say where, and These two are one | forms under a piece | 84, 81, 38 | H | 2 | V13 |  | M |
| rt-86 | Judging what was taken in | rating routes, hand of cards, lessons with ids | 28b, 38, 07 | H | 2 | V14 | rt-27, rt-07 | H |
| rt-07 | For work and For friends under each version | keys and throws as drawn, used again by rt-86 |  |  | 2 | V14 | itself | M |
| rt-87 | Home and Settings as drawn, with the own button | groups; `#automatic` lands; rt-12 inside | 28b, 38 | H | 2 | V14 | rt-12 | H |
| rt-88 | Slice 2 out, and on the owner's twin | release, live, counts | 81, 104, 83, 85, 86, 87, 103 |  | 2 | V14 |  | M |
| rt-89 | `llama-server` and the model in the package | port 0 checked, Mac signing tried, weight measured |  |  | 3 | V15 |  | H |
| rt-90 | Papers searchable in passages | by word, at their line | 54b |  | 3 | V16 | rt-15 | M |
| rt-91 | Mnemosyne pinned and packed | waits for PANT-4799's release |  |  | 3 | V17 |  | M |
| rt-92 | The app runs its own layers | start, stop, orphans, tokens, guard | 89, 91 |  | 3 | V17 |  | H |
| rt-93 | Search by meaning by itself | sync; Search block in Settings; line on Home | 92, 90, 87, 101 | H | 3 | V17 |  | H |
| rt-94 | Forget and hold rebuild the layers | `REBUILD`; out of backups | 92 |  | 3 | V17 |  | M |
| rt-95 | Slice 3 out, and on the owner's twin | clean offline start on Linux and a Mac | 93, 94 |  | 3 | V17 |  | M |
| rt-96 | The training script writes the GGUF | pinned converter |  |  | voice | V18 |  | M |
| rt-97 | The voice file, checked and added | our checks first; by hash; in Settings | 89, 96, 38, 101 | H | voice | V18 |  | H |
| rt-98 | Replies worded by the owner's model | per paragraph, both checks, plain one press away | 97, 102 | J | voice | V19 | vt-14 | H |
| rt-99 | Forgetting turns a voice off | Settings says why and takes a new file | 97 |  | voice | V19 | vt-13 | M |
| rt-100 | The owner's voice, trained and judged | live: trained on cleared writing; blind cards; release | 98, 99 |  | voice | V19 |  | M |
| rt-101 | A folder for routes, a folder for their types | `src/app/routes/` with one route moved; `web/src/api/` |  |  | 1b | V1 |  | L |
| rt-102 | Brief J: a reply in the owner's own words | design story; who worded it, plain one press away | 30 | J | voice | V19 |  | M |
| rt-103 | A certificate typed by the owner, on the screen | the form for rt-71b's route | 71b, 38, 104 | H | 2 | V12 | rt-16 | L |

## 9. Traceability

Every point and decision with its stories ("rt-" left out). Where no story is needed, the reason stands.

| Id | Stories | Id | Stories |
| --- | --- | --- | --- |
| O1 | 41, 46b, 48, 50, 58, 80 | O2 | 48, 50, 58, 75 |
| O3 | 71a, 71b, 63, 104, 103 | O4 | 58, 63, 81, 104 |
| O5 | 30, 49, 50, 79, 80 | O6 | 78, 79, 80, 82 |
| O7 | 26, 68, 72a, 73, 76; then 69, 70, 72b | O8 | 46b, 58, 78, 90 |
| O9 | 89, 90, 91, 92, 93, 94 | O10 | 27b, 62, 63, 18, 66 |
| O11 | 64a, 64b, 18, 83 | O12 | 27b, 66, 28b |
| O13 | 27a, 67, 28a, 86 | O14 | 96, 97, 98, 99, 100, 102 |
| O15 | 30 to 38, 05, 07, 80, 87 | O16 | 60, 61, 75, 76, 77 |
| D1 | 41, 46b, 75 | D2 | 46b, 48, 52 |
| D3 | 27b, 66, 28b | D4 | 62 |
| D5 | 68 | D6 | 58 |
| D7 | 73, 74 | D8 | 30 to 38, 102 |
| D9 | 39a, 39b | D10 | 89, 91, 95 |
| D11 | 92, 94 | D12 | 90 |
| D13 | 96, 97, 98 | D14 | 46b, 47 (index rows, forget); the rest 92, 93 |
| D15 | 48, 50, 60 | D16 | 69, 70, 76 |
| D17 | 66, 28a, 28b, 86 | D18 | none: it only points to D15, D17 and the design's answers, carried by their stories |
| D19 | 49, 51 | D20 | 27b, 46a, 78 |
| D21 | 57 | D22 | 46b, 48, 63, 18 |
| D23 | 59 | D24 | 41, 68, 84 |
| D25 | 52 | D26 | 63, 66, 28b |
| D27 | 73, 74 | D28 | 43 |
| D29 | 71a, 71b, 103 | D30 | 64a, 64b, 66 |
| D31 | 48, 50, 05, 30 to 36 | D32 | 69, 70 |
| D33 | 28a, 28b, 86 | D34 | 05, 75, 88 |
| D35 | 47, 67 | D36 | 48, 62, 66 |
| D37 | 63 | D38 | 63, 84 |
| D39 | 47, 89, 94, 99 | D40 | 51, 52, 53 |
| D41 | 46a | D42 | 26, 27a, 27b, 28a, 28b (story files), 07 |
| D43 | the order of 40a to 74, by V1 to V10, as D73 changed step 3 | D44 | 39b, 75 |
| D45 | 48, 78 | D46 | 49, 50, 05, 66, 72b, 80 |
| D47 | none of its own: replaced by D60 | D48 | 54a, 54b, 55, 74 |
| D49 | 45, 51 | D50 | 40b, 42 |
| D51 | 27a, 67 | D52 | 67 |
| D53 | 40a, 43, 44 | D54 | 39a, 57, 58, 66 |
| D55 | 56 | D56 | 51 |
| D57 | 27b, 66, 28b | D58 | 57 |
| D59 | 63, 18 | D60 | 29, 60, 18, 75 |
| D61 | 96, 98, 99 | D62 | 48 |
| D63 | 27a, 27b, 91, 30 to 38 | D64 | 51, 56, 63, 67 |
| D65 | 40b | D66 | 32, 44, 55, 74 |
| D67 | 53, 57, 69, 97 | D68 | 51, 66 |
| D69 | 54a, 54b, 61 | D70 | 05, 41, 46b, 54b, 58 |
| D71 | 40b, 46a, 71a, 84 | D72 | 27a, 27b, 86 |
| D73 | 51, 52, 53, 66 | D74 | 60, 39a, 55, 58; then 05, 59, 52, 53 |
| D75 | 69, 70, 71b, 72b, 76 | D76 | 40a, 40b, 46a, 46b, 54a, 54b, 64a, 64b, 28a, 28b, 18, 87, 68 |
| D77 | 101 | D78 | 40a, 54b, 18, 73, 101 |
| D79 | 30 to 38, 102, 103, 41, 48, 50, 55, 63, 18, 79, 05 | D80 | 39a, 39b, 71a, 71b, 72a, 72b, 64b, 40b |
| D81 | 51, 41, 47, 67, 43, 32, 48, 64b | D82 | 46a, 46b, 47, 48, 66, 67 |
| D83 | 45 | D84 | 64a, 64b, 63, 66, 18, 36, 39b |
| D85 | 84, 97, 99, 86, 92, 98 | D86 | 64b, 71a, 27a |

## 10. What cannot be built in this order as written

Accepted by the architect and the planner as written, except point 2.

1. **Tables and claim shapes are frozen before their code.** Format 10 is frozen at (b), but the undone prints are used first in step 7 and the answers to questions in step 6. rt-40b holds the list of D71 with an SQL test per table, and rt-64b's and rt-67's criteria are walked through the columns on paper before (b); neither may change a column. Otherwise: format 11 and a second breaking release, against D65.
2. **Ended by D72 and rt-64a.** The date rule of D30 is one function that starts now; rt-27b, the engine, is built on it and stands after (b). rt-27 needs no rule of its own.
3. **"The longest of a family first" is written under the reading (step 4) and needs step 5.** It is in rt-73, its only user.
4. **The rich career "comes with step 2", but its fixed answers need the tie.** The small career starts now; the fixed answers are in rt-60 and rt-75; the hundred papers come for (d).
5. **The voice may be ready before brief H.** rt-38 draws the voice field and the Search block first, or the voice waits for slice 2's drawings. **The head of the line is outside this plan:** 210, 208, 211, PANT-4798. PANT-4799 holds V17 the same way. **A Mac is needed** for rt-89, rt-92 and rt-95.
6. **Two old texts say the opposite of what is settled:** rt-18's story says a one-source line starts unticked (D64: ticked, and it says so); PANT-4793 says "off at first" (D3: on). Both are corrected when the story files are written.

## 11. The longest lines, and what can start when

Computed from the `dep` column of section 8; a brief counts as a story. "With queues" adds the order of the file queues of section 3.

| To | Longest line | Stories | With queues |
| --- | --- | --- | --- |
| (b) | 26, 29, 27a, 40b, 42, 41, 46b, 47, 60, 61 | 10 | 10 |
| (c) | 26, 29, 27a, 40b, 42, 41, 46b, 47, 63, 64b, 18 | 11 | 12: rt-27b stands between 47 and 63 |
| (d), the owner's test | 26, 29, 27a, 40b, 42, 41, 46b, 47, 63, 66, 67, 28a, 28b, 75, 76, 77 | 16 | 18: rt-27b, and rt-64b before rt-66, both in the queue of `src/career-cards.ts` |

- **Now:** rt-26, rt-30, rt-39a, rt-40a, rt-43, rt-46a, rt-64a, rt-101, rt-89, rt-96, rt-07. Next behind them, still before (a): rt-57, rt-39b, briefs B, I, C, D, E, rt-49. rt-91 waits only for PANT-4799.
- **After release (a), rt-29:** rt-27a, rt-45, rt-56. Then rt-51 and rt-62, then rt-48 and rt-27b.
- **After rt-40b:** rt-42 and rt-54a; rt-41 as soon as rt-42 is merged. Then rt-46b, rt-53, rt-54b, rt-55, rt-68.
