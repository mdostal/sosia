# What the owner asked, 31 December 2026 (names left out)

The plan extends the epic `real-twin`. Each line has a number; every number must be covered by a story (traceability). Names of firms, products, certificates and places are left out on purpose: this repo is public. "The owner" is they.

## The owner's points
- **O1** The timeline has nothing from the beginning of the career; it only claims things from recent talks. "Completely wonk".
- **O2** A platform used at two early jobs must show at those jobs, in those years.
- **O3** Certificates: one for that platform (its version is not certain) and others of the same vendor. They belong on the career, with issuer, version and date where known, or named as "no paper found".
- **O4** Later work with the same vendor (a database product, a client programme, contracts) is tied to the work it belongs to.
- **O5** The timeline is cleaned up in how it looks and how it interacts: hover that explains itself, motion that helps, cleaner and useful.
- **O6** The Record is not useful. It must pull up which projects a job had, what was underneath, which technologies, and what the sources were.
- **O7** Sources that exist and are not used: the full LinkedIn export (projects, previous history), the owner's website (its record of all companies with years and tech, and the resume PDF), and what the owner said.
- **O8** An end-to-end, true knowledge base.
- **O9** Its own internal Mnemosyne instance with several levels, set up by itself: the files; a vector index and graph of the information; a full semantic search layer; a database of all pieces that tie together.
- **O10** Nobody clicks yes a thousand times. When several sources agree, it is taken in by itself.
- **O11** Conflicting sources are brought up and called out to the owner, both sides with their sources.
- **O12** Auto accept is on by default and can be turned off.
- **O13** Automatic acceptance is logged apart from the owner's own yes; it can be undone and done again; the owner can rate and judge it, and the ratings serve training.
- **O14** The owner's own voice model, trained on the writing already cleared, so replies are worded like the owner. Thinking stays with the owner's Claude.
- **O15** The UI needs heavy work; the drawing on branch `design/one-drawing` (`.pHive/design/real-twin/`) is approved: timeline, Record, source panel, tray, "Say when", work and friends, Home, Settings, light and dark, phone and wide.
- **O16** The import of data must be fixed before the owner starts testing. The owner opens the app again when their career is really in it.

## What was found in a real twin (shape only)
Skills have no date and are tied to no job, so the timeline puts them where they were *talked about*: the last two years. Most projects have no date and are listed as a wall of names under the chart. Hundreds of papers are in the twin and were never read by the model. Certificates and education are nearly empty. Search by meaning exists (`src/meaning.ts`) and was never set up, because it takes terminal commands.

## Decided, do not reopen
- Order: slice 1 (the career is in it), slice 2 (timeline and Record), slice 3 (layers by themselves), and the voice alongside. Each slice is a release by the updater. Version bump: minor. Sidecars: committed.
- The papers are read once with the owner's Claude, *after* the reading asks for the job, client, project or certificate a technology was used in.
- A skill's time comes from the work it is tied to, and says so ("from your time at …"). It is never made up. When it only came up in talks, that is a different, quieter thing on the timeline.
- Auto accept: ticket PANT-4792 (story rt-27, no screen), PANT-4793 (rt-28, screen). An automatic acceptance is never the owner's yes. Levels `careful` and `wide`; on by default at `careful`. A line with one source and no conflict is listed quietly, never as a task.
- Voice: writing since ChatGPT, held pieces and other people's words stay out. Never starve other work on the GPU. Judged by blind cards in the app. The voice of the early years is the one the owner likes best.
- Layers: offline, Linux and Mac, no terminal, no fixed port, no NVIDIA packages, nothing to install or type.
- Never in: family health, legal, tax. A held piece stays held. Unknown is never "no". Picked logos are never redrawn.
- Existing stories: rt-05, rt-07, rt-12, rt-16, rt-18, rt-19, rt-25 (merged), rt-26 (pull request 208), rt-27, rt-28. Extend or reuse them; do not double them. New stories start at rt-29.

## Settled by the planner after the research
- **D1** Slice 1 is not done while an accepted role, project, client or skill has no edge to what it belongs to: display and matching read the same relation. Facts accepted before get their edges when the twin is upgraded, from the employer they already name.
- **D2** The time of a technology comes from the work it was *used* in, by a passage that says so. That does not break the rule that a job *title* never counts: the title still proves nothing. It is shown as "from your time at …", and it never becomes the owner's own "since when".
- **D3** Auto accept covers everything that reading brings: roles, employers, clients, projects, results, certificates, education, skills, and the relation of a skill to its work. PANT-4792 builds the mechanism on career-card lines; a story after it widens it. On by default in both tickets; PANT-4793's "off at first" is outdated.
- **D4** Agreement needs sources that are really different. Near-identical versions of one resume count as one source.
- **D5** A LinkedIn position is a title and an employer, like in a resume, and makes the same card line.
- **D6** One mark tells which reading a paper had, so a better reading can be done later without doubling anything and without losing an earlier yes or no.
- **D7** The owner starts the reading, sees how far it is and can stop it, in the window. It must not need a terminal.
- **D8** The drawing is approved; what it lacks (career-findings-screens.md, part 3) is drawn by /plugin-hive:design inside the approved look before it is built, and does not wait for another yes.
- **D9** A made-up career rich enough to judge the screens is a story of its own, early in slice 1, behind a flag so the plain demo stays as tests expect it.
- **D10** The layers ship inside the app: a pinned Mnemosyne (Node, run by the Node in the package), a `llama-server` built for the processor (Vulkan and Metal where they are there), and one small embedding model with a licence that fits MIT. About 55 MB more to download is accepted; nothing is fetched on first start, so it works offline. Weight is measured before it is merged. If the package cannot carry it on one of the two systems, the parts are fetched once by themselves with a checksum and visible progress, never with a click.
- **D11** Sosia starts and stops its own instance (free port, loopback, tokens in files), and nothing of it stays behind after a crash. The instance's folder is a cache: outside backups, deleted and rebuilt when something is forgotten. The facts, the graph and the links stay in `twin.db`; the index only finds.
- **D12** Documents become searchable, by word and by meaning, in passages that open at their line. This comes before the instance, because word search gains from it at once.
- **D13** The voice: the epic `voice-training` holds the design (`llama-server` with a GGUF add-on, links taken out and put back by code, checks per paragraph, plain text one press away). Here it gets the shortest road to "replies in the app are worded by the owner's own model": the add-on trained outside the app by its script, put in by a file, no training screen. `llama-server` is the same program as in D10. The training screen stays in `voice-training`.
- **D14** The first slice also fixes what makes an install unusable for meaning today only where slice 1 touches it; everything else of the layers waits for slice 3.
- **D15** Slice 1 includes the years: the timeline as it looks today draws a technology over the years of the work it was used in, and what only came up in talks quieter and apart. The owner starts testing after slice 1, so slice 1 must make O1 and O2 visible. Slice 2 brings the drawn look, the opened job and the hover.
- **D16** The owner's website: from one address Sosia lists the pages of the same site it links to, and the owner takes them all with one press. A PDF at an address is read like a file.
- **D17** Slice 1 ships the switch, the log and the undo of automatic acceptance on a screen; no round starts in the app before those are there. Judging by a hand of cards may follow in slice 2.
- **D18** Answers to the open questions of the design discussion: 1 as D17; 2 yes, by D15; 3, 4, 5, 6, 7, 8, 9, 10 as recommended there.

## Planner's answers after grill round 1 and the two reviews (31 December)

The architect's review (`career-architect-review.md`) and the designer's (`career-ui-review.md`) are taken over, except where a line below says otherwise. "Tie" is the word for the new claim.

- **D19 (V1, V3) States and words.** A fact or a tie is in one of these states: *yes* (the owner), *taken in* (automatic, stored `proposed`, named in the automatic log), *waits*, *denied*, *held*. "On file" is yes or taken in. The words on every screen are the table in part 3 of the designer's review; a certificate without its paper says "The certificate itself is not on file". One module holds the words, CONTEXT.md lists them.
- **D20 (V2, V4) Names.** The claim is `do: "tie"`, never "link" (a link is an address). What opens under a job is `opened(db, id)`, route `/api/opened/<id>`. An automatic run is a *pass*, never a round.
- **D21 (H1) Where a tie may come from.** The passage names both ends, or the far end is in the heading above it: the nearest earlier line that names an employer or role found in this paper, with no other such line between. In a table: the same row. Otherwise no tie is made, and the technology stands in "Not tied to any work".
- **D22 (H2, U2) The job card (rt-18) is in slice 1**, with ties as ticked lines, one yes for a job. Ties and one-source lines never count in the badge or stand as rows of their own. A waiting tie is drawn from the first day, over the years of its job, with the small `?`.
- **D23 (H3) Reading again.** An employer gained attaches to the row or fact that had none, when only one can be meant; a reworded name is a second row (named on the card as "also written as"); a reworded summary after a no stays no. A table test gives the expected rows for each.
- **D24 (H4, H5, H6) Upgrade.** As the architect's part 3. Evidence of an edge is chosen by the claim that named the employer, not by looking for the name in the passage. A made employer gets the same passages, so forgetting removes it. No confirmed fact is renamed: a role "Title at Employer" without an employer matches a role with that title and employer. Two facts of one job that are both on file stay two until slice 2 joins them; a tie goes to the one that has the employer.
- **D25 (H7) Years.** An automatic tie never changes a skill's years. A tie with the owner's yes to a dated project counts as it does today.
- **D26 (H8) First jobs have often one source.** `careful` stays strict. Such lines are drawn with `?`, can be taken by one yes on the job card, and the switch says how many more `wide` would take, with three examples. `wide` takes an undisputed line of one source.
- **D27 (H9) Reading.** Papers about work first (resumes, LinkedIn, website), the longest of each family of close versions first and the others offered, not read. It runs in the app's server, survives a restart, and says plainly when the plan's limit is reached. A pass follows a finished reading. Time is measured on five papers and then shown, never promised.
- **D28 (H10) Way back.** Unchanged; the list before going back names ties, automatic acceptances and edges of the upgrade as lost.
- **D29 (H11) Certificates.** A source is the certificate itself when the certificate reader took it from an uploaded file, or when its text names the owner, the giver and the certificate and it holds no other one. Same number: one certificate. Other number or other date: two. Two versions with nothing else to tell: one, with the question "Which version?".
- **D30 (H12, F5) What is a conflict.** The table in part 4 of the designer's review. Two titles in one source, or with different dates, are a promotion. A pass takes in what all sources share ("2019") and leaves the rest out; an employer and a title all agree on come in even when the years are disputed.
- **D31 (U1, U3) Slice 1 has spans, the group "What you worked with", the trays, reading, switch with log and undo, and the job card.** Briefs A to F of the designer's review are drawn and checked first; data stories do not wait. Rows are picked by work, the earliest jobs always in, never by how often a thing was talked about.
- **D32 (U4) Website.** The site's list of pages if it has one, else the addresses on the given page and one step further, same host only, 60 at most. The owner ticks and takes them with one press. A page that shows no text without scripts says so and asks for a saved copy. A page that is nearly the resume counts with it as one source.
- **D33 (U5) Slice 1:** switch, log, undo, take in again (PANT-4793). **Slice 2:** judging by cards.
- **D34 (U6) D1 is met when** every role, project and result on file whose claim named an employer has its edge, and every skill, certificate, client and project on file either has a tie (yes, taken in or waiting) or stands in "Not tied to any work". Nothing is in neither.
- **D35 (U7) Taking back a fact is one press.** Its ties go back to waiting with it and their evidence goes; "Take it in again" brings back the same set.
- **D36 (U8) Agreement about a use is counted for a technology and a stay at an employer.** Role, employer and project there agree about that. A pass writes the tie at the finest end that enough sources name; a finer one from a single source keeps waiting in the same line. A screen draws one use per stay.
- **D37 (U9) Certificates and skills.** The reader no longer fills `skills`; it makes ties skill to certificate, ticked under the certificate on its card. Old rows keep working.
- **D38 (U10) Spellings.** A tie whose end is not on file brings that end along on the card, so none waits unseen. Two spellings of a technology stay two rows until slice 2 joins them; the release note says so.
- **D39 (U11, U12, U13) Voice and search.** Packing `llama-server` is the first story of slice 3 and may start during slice 1; the voice waits only for that. After a forget turned the voice off, Settings says why and takes a newly trained file. While the index is rebuilt, words answer and Settings says so. A waiting tie of another paper keeps the names that paper says.
- **D40 (C1) Before the first pass:** resumes, neighbours, the model's notes, years, the map and the employer lookup tell a taken-in edge from the owner's. This is slice 1.
- **D41 (C2) Relations** as the architect's `RELATION_OF`; a technology at a client is `practiced_in`. The shared graph does not change.
- **D42 (C3) Epic:** rt-26, rt-27 and rt-28 are added first; rt-07 is extended.
- **D43 (P1) Order inside slice 1**, each merged to dev and working: (1) format 10 with employer edges; (2) one tie from paper to today's timeline, by hand; (3) readers tell states apart; (4) reading asks for ties; (5) distinct sources, at 0.5 of the shorter paper; (6) job card; (7) automatic passes with switch, log and undo; (8) LinkedIn, website, certificates; (9) reading on the screen. A release goes out before slice 1 with what is ready (held recordings, LinkedIn rest, tests never lower a level). Slice 1 itself is one release.
- **D44 (P2) The check that stands for the owner.** On the rich made-up career, with a fixed answer in place of the model: read, one pass at `careful`, open the timeline. One platform stands at two early jobs in those years, one tie taken in (two distinct sources), the other with `?`. By Playwright, at 1440 and 390.
- **D45 (F3, F4)** `opened` returns a tree with state, source numbers and conflict on every line; spans carry the five states and `end: known | ongoing | unknown`.
- **D46 Open points of the second draft.** (1) The new rows of slice 1 get the explanation box on pointing, focus and press alike; today's older rows get it in slice 2. (2) (3) (4) as recommended there. (5) The owner's own turns in recordings are read in step 8, with the other sources.
- **D47 Releases inside slice 1.** Nothing waits long on dev: after steps 3, 6 and 9 there is a release, each complete in itself and tested on a copy of an own twin that is made up. "Slice 1" is done with the last one, and the owner is asked to test then.

## Planner's answers after the security and speed review (31 December)

`career-security-review.md` is taken over whole: its items 1 to 8 are design, 9 to 14 and S1 to S8 are acceptance tests with the limits it gives, in the stories it names. Settled on top of it:

- **D48 (item 1) A paper can be held**, by the owner and by what it says. A story of its own before step 4. Code looks for health, legal and tax papers and for other people's papers by their words, not only the file name; when unsure the paper waits for the owner. Before "Read my papers" is pressed the list shows what goes to the owner's Claude and what does not, and the owner can hold more. Held papers are out of reading, ties, cards, spans, search and layers, exactly as held recordings.
- **D49 (items 2, 4) Two questions, one function each:** `sourceHeld` for a source, `edgeShown` for an edge. Every reader asks them. One marker-word test walks all held states through all places; each story adds its place. The function for sources comes with pull request 210, the test with step 1.
- **D50 (item 3) A copied piece knows its original.** Format 10 has a small table `piece_copy` (copy, original); who may see it, side, set-aside and held are read from the original, so a later change reaches the copy. A test asks as a neighbour, in the public copy and per side.
- **D51 (item 5)** The automatic log keeps ids and reads names live. No name is stored in it.
- **D52 (item 6)** What the owner undid is remembered by what it says and stays out of later passes until they press "Take it in again", which checks everything anew. A pass that stopped is closed at the next start.
- **D53 (item 7)** The upgrade compares contents, not only counts, checks free space, writes to disk before the rename, and has a tested way back in the app (`sosia upgrade back`, and a button in Settings) that says what is lost and never brings back what was forgotten.
- **D54 (item 8)** The tie rule is checked by code. Each question to the model has a random fence. A summary never comes in by a pass. A hostile paper is part of the made-up career and must get nothing in, at `careful` and at `wide`.
- **D55 (S1, S6)** Grouping once per card or pass, and Waiting reading only its page, come before ties are stored (step 4), not only before step 7.

## Planner's answers after grill round 2 (31 December)

- **D56 (V1) What a state is worked out from.** Never from the stored `proposed` alone. *Taken in* is an acceptance that the automatic log or `accepted_by = auto` names. What came from GigRadar (`piece_origin`) keeps today's treatment in every reader: it stays in resumes, neighbours' answers and years, with its "from GigRadar". Anything else that is `proposed` waits. One function gives the state; a test runs a switched twin through every reader and finds the same answers as before.
- **D57 (U1) No pass before its screen.** rt-27 merges with passes shut: route, command and MCP answer "not yet" until step 7 opens them, after step 5's source count. Tests open them by a setting that no release has.
- **D58 (H1) How far a heading reaches.** To the first of: another line naming an employer or role; a section title (Skills, Education, Certificates, Summary, Languages, Interests and their like, in the languages the reader knows); a line that stands alone in the form of a title and names no work; 60 lines. After that there is no tie. Test rows: a skills list under the last job, two columns, a table, a page break inside a job.
- **D59 (H3) Every tie has a card.** Cards are of an employer, of a giver of certificates, and one "No employer named" for the rest. A client stands on the card of the employer whose project or role was done for it.
- **D60 (C1, U2) Releases.** (a) *Before slice 1:* 210, 208, 211, 4798: no new twin format. (b) *After step 4:* formats 9 and 10 together, one breaking release (`feat!`), one yes of the owner; papers can be held, a few can be read one by one, technologies stand at their jobs with `?`. (c) *After step 6:* one yes for a job. (d) *After step 9:* passes, all sources, reading on the screen; the owner is asked to test. rt-27 merges after (a) is out. This replaces the release points of D47. Each has its own check on the made-up career: (b) one paper read with a fixed answer gives `?` bars at two early jobs; (c) one yes on the card takes the `?` away, and undo brings it back; (d) D44.
- **D61 (H2) The voice.** A trained add-on was turned into GGUF by llama.cpp's own converter and served beside the base model on 31 December; the drafts kept 97 % of their three-word runs. So: a story of this epic has the training script write the GGUF with the pinned converter; it needs nothing of vt-10 to vt-12. vt-13 and vt-14 are written anew as stories here and closed there. It waits for the packed `llama-server` and that story.
- **D62 (U3)** A technology tied only to a dated project is drawn at that project only. The outline of the job's years stands only when a tie to the job, its role or an undated project says so.
- **D63 (P1) Who.** PANT-4792's changes: its builder, checked by the planner. Mnemosyne's: PANT-4799. Briefs A to H: the ui-designer, given out by the planner; A has begun.

## Planner's answers to the third draft (31 December)

- **D64** The readings in part 6 of the third draft hold: undo again gives the same set less what no longer qualifies, and names it; step 3b; releases by D60; the voice waits for both; imports show "from GigRadar"; every undisputed line of a job card starts ticked, and one with a single source says so.
- **D65** Format 10 makes every table slice 1 needs, so no other breaking release comes before slice 2. Waiting for late work as written there.
- **D66** Brief I: holding a paper (on Add, on an opened paper, in the list before "Read my papers") and the way back after an upgrade in Settings. Drawn before release (b).
- **D67** The limits marked † and the title rule are starting values; their stories test and tune them on made-up papers.

## Planner's answers after grill round 3, the last (31 December)

- **D68 (U1) GigRadar's own record never loses by a pass.** What `piece_origin` names as from the program `gigradar` keeps today's treatment in every reader, also when a pass agrees with it: it stays in resumes, neighbours' answers and years. The pass only adds its sources and the mark "taken in automatically" beside "from GigRadar", and undoing it takes away just that. Test: a switched made-up twin, every reader's answers before and after a pass; nothing is lost, and only the marks are new.
- **D69** Papers already in a twin are looked at for D48 once, at the first start after the update, before any reading may begin; until then `toRead` gives none of them out.
- **D70** The Notes of round 3 are taken over as written there. "Not tied to any work" asks a project only for its employer.

## Planner's answers after the architect's review of the delivery plan (31 December)

`career-architect-plan-review.md` is taken over: its changes 1 to 13 hold. In particular:

- **D71 Format 10 freezes tables and claim shapes** (its part 1): `piece_copy`, `paper_holds`, `held_evidence.source`, `undone` with its press, `question_answers` with `later`, the indexes; the tie's far end may carry `issuer` and `credentialId`; a certificate's version stays in its name and "Which version?" renames it. Slice 2's joining may need format 11.
- **D72 rt-27 is two pull requests:** *27a* `accepted_by`, the three tables, the step from 8 to 9, forget; right after release (a). *27b* the engine, routes and command, shut (D57); any time before rt-66. Rating and lessons go to rt-86.
- **D73 The doors after (b).** rt-52 and rt-53 leave the line to (b) and stand before rt-66, because before a pass runs no taken-in edge exists. rt-51 puts `edgeShown` into every reader before (b). This changes D43's step 3 and nothing the owner sees.
- **D74 (b) goes out without** rt-05 and rt-59 (the mark's version comes with rt-58), with the small part of rt-39 and with "held or not" on the opened paper only. rt-05, rt-59, rt-52 and rt-53 follow in (c) or (d).
- **D75 The website's list** (rt-69, rt-70), the typed certificate and the interview answers and own turns of rt-72 do not hold up (d); they go out when ready. Before the owner's test the planner takes the few pages of the owner's site one by one, so that O7 holds.
- **D76 Splits and joins** as its part 5; new ids take a letter (rt-40a, rt-40b, rt-46a, rt-46b, rt-54a, rt-54b, rt-64a, rt-64b, rt-28a, rt-28b). rt-28b opens the passes.
- **D77 One small story first** for `src/app/routes/` and `web/src/api/` (rt-101). File queues as its part 4.
- **D78 The outline's open decisions** take its defaults: a paper whose head names another person and none of the owner's names is held, as is anything `looksPrivate` finds or the check is unsure of; a job card over 100 lines goes in several requests, ends first; `reading.json` and `page-list.json` stay out of backups; the route and file names as the outline has them; three times the twin file as free room before an upgrade.

## Planner's answers after the ui-designer's review of the outline (31 December)

- **D79** `career-ui-plan-review.md` is taken over: P1 to P12 hold, and its parts 3 and 4 go into the stories word for word. In particular:
  - *P1* rt-30 to rt-38 are stories with a release: (b) A, B, I; (c) E, F; (d) C, D; slice 2 G, H; voice J (new story). Its additions to B, C, D, F and H go into those briefs before they are given out.
  - *P3* from (c) on, what stands on a job card or waits as a one-source line is neither a row of its own nor counted in the badge (rt-63).
  - *P4* `Span` carries the number of distinct sources and a link to the paper, for waiting ties too (rt-48). The badge is the same before and after the upgrade (rt-41, a test).
  - *P5, P11* at (b) the screen says that a tie cannot be answered yet (rt-50); at (c) that sentence goes and a `?` leads to its job card, which has an address (rt-18).
  - *P7* `Page.tsx` is built once, in rt-18; rt-79 widens it.
  - *P8* the typed certificate gets a screen story in slice 2, drawn in H; the website's list is drawn in C.
  - *P10* held papers are listed on Add already at (b), with the reason and "Let it go" (rt-55). This widens D74.
  - *P12* rt-05 goes out with (c).
- **D80** The tpm's three further splits hold (rt-39a/b, rt-71a/b, rt-72a/b), rt-64b stays in (c), and rt-40b waits for rt-46a.

## Planner's answers after the architect's review of the outline (31 December)

- **D81** Its corrections stand and its eleven findings are taken over with its recommendations:
  1. A mirror's and the demo's `proposed` edges are "from GigRadar" (as `sides.ts` treats them); the owner always sees stored waiting edges, with `?`.
  2. The employer edge of an automatic job has the state of the yes that made it.
  3. A yes's undo records `madeEmployer`; an employer another job needs stays as `proposed`, and other jobs' edges stay.
  4. Each yes lists its own evidence copies. Taking one back removes only those; the edge goes only when no other yes rests on it, whichever came first.
  5. `takeBack` returns ties to waiting only when the fact itself goes.
  6. An owner's yes and "Take it in again" delete the `undone` rows with that print.
  7. An undone log line reads its name from its suggestions, through the hold check.
  8. `writeEmployerEdge` lives in a new `src/employer-edges.ts`.
  9. After `sosia upgrade back` a mark stops every upgrade, also by the app and `sosia mcp`, until the owner asks for one. `BackReport` lists lost paper holds. The closing page of brief I therefore says: "This version leaves it alone until you ask for the update", with the older version to install; it no longer says that this version would update it again.
  10. rt-48 waits for rt-51.
  11. `question_answers.answer` stores which suggestion was chosen, never its words.

## Planner's answers while building (31 December)

- **D82 The tie's key and its groups** (found by rt-46a). `tieKey` folds every word of the far end the same way before it is frozen: Unicode NFKC, lower case, runs of white space to one space, ends trimmed. Punctuation stays. Whoever asks "was this refused, undone or already said?" uses `sameTie`, never the key alone (rt-47, rt-66, rt-67). `sameTie` is not a grouping: a tie without a start matches several stays. So `waitingSpans` (rt-48) groups by the stay a tie names; one without a start joins a group only when exactly one fits, else it is its own line, "years not said".
- **D83 Two ways of naming one recording** (`sosia:recording/<id>`, `episode:<tool>:<ext>`) always share one hold decision. A held owner's interview shows no turns and no waiting suggestions in its own view either until it is let go (rt-45).
- **D84 When two titles are one job** (rt-64a's review). Not "they share a word". Two titles of the same years are one name only when, after spelling, word order and a small table of synonyms and short forms, their words are the same or one title's words are all in the other's ("Developer" and "Senior software developer"). Otherwise the owner is asked ("Software engineer" and "Mechanical engineer", "Team lead" and "Team assistant"). Rank: a rank said by one side only does not matter, except a rank that makes it another job (intern, trainee, apprentice, assistant, deputy, vice): then ask. Two different ranks ("Junior", "Senior") in the same years: ask. Years that do not touch, also an end in one source before a start in the other, are never one name. A needless question is better than a contradiction the owner never sees.
- **D85 Open points of slice 2, 3 and the voice.** Joining two names takes format 11, so slice 2 is a breaking release with the owner's yes once. The base model for the voice is fetched only when the owner presses for it, with its size said first, or taken from a file they have; before rt-97 is built the planner tests that the file fits the trained add-on. A voice goes off when a piece of the owner's writing that could have been taught, dated on or before its making or undated, is forgotten; forgetting anything else leaves it on (rt-99). "Right" in judging is the owner's own yes (rt-86). The guard program is made by whichever of rt-92 and rt-98 comes first.
- **D86** Three titles in one stay where one fits two that differ ("Engineer", "Software engineer", "Mechanical engineer"): one question, once, with all three. "Which version?" waits in (c) and has something to ask from rt-71a on. The columns of the automatic acceptance are those rt-27a merges.
- **D87 Two titles, the rule as built** (adds to D84; rt-64a). A rank said by one side only counts as the same job only when the rest of one title stands in the other. A plural counts as its singular in the last word only. Of 32 made-up pairs that are one job, 14 are asked: accepted, a needless question is better than a contradiction nobody sees.
- **D88 Headings of jobs in a paper** (rt-57). The bar is the table of 83 made-up papers in the tests: 138 jobs kept, 6 lost, 4 wrong. A rule that is stricter on paper but loses more of the table is not better. Ten more layouts come in as rows of that table first, "Employer · Full-time" of a LinkedIn page before all. rt-58 passes the names of known employers.
- **D89 Forgetting with 30,000 waiting rows** (rt-45 measured it: 20 to 31 s, the aim is 5 s). One pass over the index instead of one per row. Format 10 gets no link table. rt-47 builds it.
- **D90 Which Sosia to install after going back.** Format 8 names 0.13.0. Formats 9 and 10 go out together and name 0.14.0.
- **D91 The answers of a held interview** stay out of the voice training too. To be built before the next training run (rt-97).
- **D92 Who a piece was written to** (from the owner's later wish, PANT-4918). `writing.db` keeps each piece's source and id, but not its reader. rt-105 keeps the reader where the source names one, for the owner alone: never sent to a model, never at a door, gone when the piece is forgotten. It does not build tone levels and does not change what may be trained: letters to a partner still wait for the owner's own yes.
- **D93 `docs/neighbours.md` is built on by others.** GigRadar (PANT-4914) and Kuebiko offer Sosia from their own pages, after that document, the install steps, the local name and the connect steps. Every release checks them. A change is written on PANT-4914 and told to Kuebiko before the release. rt-53 is the first that changes the document.
- **D94 The way back says what it does not count.** rt-44 counts noes and recordings too, so only what is truly uncounted is left in that sentence. "Show it to me" on a held paper needs a route of its own, for the owner at this computer only: rt-55 brings it.

## Held for the owner

Not to be started by anybody, nor given to a builder of the board, until the owner says so. The owner may build these in their own sessions.

- **PANT-4918 Tone levels** (close friends, partner, work, very formal; personal and business apart; each trained on its own pieces with who they were for). Plan and grill first. It will stand on rt-07 and rt-08 (work and friends), rt-105 (who a piece was written to) and the voice stories; those go on as planned.
