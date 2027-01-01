# Horizontal plan: the career is in the twin

31 December 2026. Epic `real-twin`. From [career-design-discussion](career-design-discussion.md) (final), [career-request](career-request.md) (O1-O16, D1-D81), and the [architect](career-architect-review.md), [UI](career-ui-review.md) and [security](career-security-review.md) reviews. Second version, in line with D71 to D77. This is the map: what each layer must hold when slice 1, slice 2, slice 3 and the voice are all out. The order is in [career-vertical-plan](career-vertical-plan.md). Paths are of this worktree; "210" means pull request 210. Made-up names only.

## 1. Layer inventory

| # | Layer | Today | How it is touched |
| --- | --- | --- | --- |
| L1 | Twin file and upgrade | format 8 (`src/home.ts`), upgrade by row counts (`src/upgrade.ts`) | formats 9 and 10, check by content, a way back |
| L2 | Shared graph | `src/graph/`, shared with GigRadar | tables unchanged; new edges written through it |
| L3 | Claims and decisions | `src/record.ts`: suggest, yes, no, take back | a new claim, the tie; employer edges on every yes |
| L4 | State, held, shown | only recordings can be held (`src/held.ts`) | one answer each for held, shown and state; papers can be held |
| L5 | Reading and sources | `src/material/`: one prompt, facts only | asks for ties; LinkedIn, website, certificates, the owner's words |
| L6 | Agreement, cards, passes | cards have data, no screen (`src/career-cards.ts`); passes in pull request 212 | distinct sources, conflicts, job cards, passes with log and undo |
| L7 | Reads and doors | `src/owner.ts`, `src/twin.ts`, neighbours, model, map | every reader tells the states apart; spans; `opened` |
| L8 | App server | `src/app/server.ts`, 2,563 lines | new routes, the long reading, the layers' life |
| L9 | Window | `web/src/screens/`, `web/src/parts/` | years of use, trays, cards, log, reading; then the drawn look |
| L10 | Design | `.pHive/design/real-twin/` approved, `.pHive/brand/` | briefs A to I inside the approved look |
| L11 | Layers by themselves | `src/meaning.ts`, set up by terminal only | packed `llama-server`, own Mnemosyne, passages |
| L12 | Voice | `training/voice.py`, cards in `src/voice/` | the add-on as a file; replies worded by it |
| L13 | Made-up data and checks | `src/demo.ts`, `src/__tests__/`, `web/e2e/` | the rich career, the release checks, the marker test |
| L14 | Package, release, words | `scripts/package*`, `scripts/release`, `desktop/`, CHANGELOG | heavier package, one breaking release, new words |
| L15 | The owner's own twin | switched and loaded 31 December | upgraded, read, passed over; by the planner, counts only |
| L16 | Neighbours and GigRadar | `src/for-others.ts`, `src/skills.ts`, `src/import-gigradar.ts` | no new door; what leaves is marked or left out |

## 2. Per-layer requirements

### L1 Twin file and upgrade

- **Files:** `src/home.ts` (`TWIN_FORMAT`), `src/upgrade.ts`, new `src/upgrade-back.ts`, new `src/employer-edges.ts` (D81), `src/switch.ts`, `src/backup.ts`, `src/cli.ts`.
- **Format 9** comes with rt-27a: `accepted_by` and the three tables of the automatic log, with `target` (`node:12`, `edge:7`), a pass id and ids only (D72).
- **Format 10** freezes tables and claim shapes, so no second breaking release comes before slice 2 (D65, D71): `piece_copy`; `paper_holds`, where no row means "not looked at"; `held_evidence.source`; `undone` with its print and its press; `question_answers` with `later`; indexes on `suggestions` so a page skips ties in SQL. The reading's progress and the list of site pages are files in the twin folder. Slice 2's joining may need format 11.
- **Upgrade step:** a twin that is not own is left alone; plan first, then write; employer edges for every live role, project and result that names one and has none; never a second; evidence chosen by the claim that named the employer; copied passages entered in `piece_copy`; the yes's undo gains the edge (D24).
- **Before the rename** (D53): free disk space; every old row compared by content except the columns the step names; dates also as the app reads them; new edges and copies match numbers worked out from the old file; snapshot and folder flushed.
- **Way back:** `sosia upgrade back`, in its own `src/upgrade-back.ts`, and a button in Settings; says what is lost; never brings back what was forgotten; quits and names the release to install. Going back to GigRadar names ties, automatic acceptances and upgrade edges as lost (D28).
- **An older app** refuses the file. A step 1 build must not open a twin a step 2 build wrote.
- **Depends on:** L3 (what a yes writes), L4 (`sourceHeld` in the upgrade).

### L2 Shared graph

- **Files:** `src/graph/schema.ts`, `src/graph/store.ts`.
- **Untouched in its tables.** Edges go in by `linkCareerNodes` and `addCareerEvidence`. Nothing in it checks the far kind, so `RELATION_OF` in L3 is the guard (D41).
- A second employer edge on a role drops its written dates (`store.ts:208-228`). The plan avoids it and does not change the graph. If it is fixed, it is fixed in GigRadar's copy too (CLAUDE.md).

### L3 Claims and decisions

- **Files:** new `src/ties.ts`, new `src/tie-heading.ts`; `src/record.ts`; `src/suggestion-identity.ts`; `src/suggestion-refusals.ts`; `src/forget-twin.ts`; `src/forget.ts`; `src/yes.ts`.
- **`src/ties.ts`:** the schema, whose far end may carry `issuer` and `credentialId` (D71), `RELATION_OF`, `tieKey`, `sameTie`, `endOnFile`, `liveEdge`. **`src/tie-heading.ts`:** the heading rule with its list of section titles.
- **Schema:** the tie joins `KeptChangeSchema` after `facet` and `NewKeptChangeSchema`; it stays out of `ChangeSchema`, so no neighbour sends one and the owner cannot edit one.
- **Suggest:** `suggestTie` before the certificate rule; one row per paper and pair; `passageHolds` shared with facts; code checks that both ends stand in the passage or its heading.
- **Yes:** `acceptTie` at the top of `acceptOne`; reuses an imported edge; writes edge, evidence (held sources left out) and index rows; no `owner_yes`.
- **Take back:** a tie's own branch at the top of `takeBack`; a fact taken back takes its ties back to waiting in the same press, and no evidence is orphaned (D35).
- **No:** a refused pair is covered from any source; a refused end covers its ties; own list, not `refusalIndex().found`.
- **Forget:** row and evidence go; an emptied edge goes; an edge that loses the owner's evidence drops to `proposed`.
- **Employer edges:** `acceptOne` writes the edge for each new yes; `moveEmployer` makes one where there was none; matching keeps reading the attribute; "Title at Employer" without an employer matches the role with that title and employer (built with LinkedIn, rt-68).
- **Reading again:** the eight rows of the table in the design (D23).
- **Slice 2:** joining two names (technologies too) and two facts of one job (D24, D38); "Say where" writes a tie by the owner's own word.
- **Depends on:** L2, L4.

### L4 State, held, shown

- **Files:** `src/held.ts`; `src/recording-hold.ts` (from 210); new `src/state.ts` (`stateOf`, `edgeShown`); new `src/paper-hold.ts`; `src/for-others.ts`, `src/sides.ts` (read the original of a copy).
- **`sourceHeld`:** one answer for every source, used by the upgrade, `suggestTie`, `acceptTie` and all readers (D49).
- **`edgeShown`:** called by every reader before release (b), because the upgrade makes employer edges (D73). An edge whose evidence is all held, or with an end the reader may not see, is not shown, and neither is its passage. An edge the owner said yes to by hand stays.
- **`stateOf`:** held, denied, yes, from GigRadar, taken in, waits; first match wins; never from the stored `proposed` alone (D56). GigRadar's record loses nothing by a pass (D68).
- **Paper holds** (D48, D69): by the owner and by the paper's words (health, legal, tax, other people's papers); unsure means held; released by the owner; papers already in the twin are looked at once at the first start after the upgrade, and `toRead` gives none out before.
- **Copies** (D50): who may see it, side, crossing, set-aside, held and origin are read from the original.
- **Depends on:** L1 (tables).

### L5 Reading and sources

- **Files:** `src/material/suggest.ts`, `read-all.ts`, `linkedin.ts`, `page.ts`, `notes.ts`, `text-identity.ts`; `src/certificates.ts`; `src/interview/`; `src/recordings.ts`; `src/load.ts`.
- **Prompt:** a second list `ties`, capped at 60; a random fence per question; hidden text dropped; a paper is material, never instructions (D54).
- **Parts:** `partsOf` carries the heading into the next part only while it still reaches (D58).
- **Store:** one batch per reading, ties included (S3).
- **Mark:** `read-by-model:` carries the reading's version in its value (D6).
- **Certificates:** the reader makes ties skill to certificate and no longer fills `skills`; what counts as the certificate itself; one or two; "Which version?" renames the certificate, because the version stays in its name (D71); the owner can type one (D29, D37).
- **LinkedIn:** positions and volunteering become title and employer; `Projects.csv` is read (D5).
- **Website:** from one address the site's own list, else that page and one step further; same host after every redirect; 60 requests; limits for time, bytes, site map and PDF; a PDF is read like a file (D16, D32).
- **The owner's words:** notes, interview answers and own turns in recordings go through the tie reading; speech has no headings (D46).
- **Reading all:** papers about work first, the longest of a family of close versions first, the others offered; runs in the server, goes on after a restart, stops, says when the plan's limit is reached; time measured on five (D27).
- **Depends on:** L3, L4, L6 (families).

### L6 Agreement, cards, passes

- **Files:** new `src/distinct-sources.ts`; `src/career-cards.ts`; `src/auto-accept.ts` (pull request 212); `src/connections.ts` and `src/hardly-shown.ts` (their source count); new `src/conflicts.ts` (the D30 table as one function); new `src/questions.ts`.
- **`distinctSources`:** replaces three ways of counting; five-word runs, 0.5 of the shorter paper; under 40 runs only equality; held in memory; the count goes into a card line's key (D4).
- **What agrees:** the table per kind; a use is a technology and a stay (D36); a pass writes at the finest end enough sources name.
- **Conflicts** (D30): only what changes what is seen; a pass takes what all sources share.
- **Cards** (D22, D59): of an employer, of a giver, "No employer named"; ties as ticked lines under their far end; ends first in one transaction; every undisputed line ticked, one source says so; three at a time; grouping once per card (D55).
- **Passes** (rt-27b, D3, D57): shut until rt-28b opens them; `careful` and `wide`; on by default; every kind and ties; never a summary; small transactions; a stopped pass closed at the next start.
- **Undo** (D52): remembered by a one-way print of kind and names; "Take it in again" checks anew and names what it left out.
- **Slice 2:** rating, judging and lessons, with ids only (D72).
- **Depends on:** L3, L4, L5.

### L7 Reads and doors

- **Files:** new `src/spans.ts`, new `src/opened.ts`, new `src/untied.ts` (the trays' reads); `src/owner.ts`; `src/twin.ts`; `src/skills.ts`; `src/for-others.ts`; `src/model/for-model.ts`; `src/connections.ts`; `src/review.ts`; `src/public-copy.ts`; `src/mcp.ts`; `src/cli.ts`.
- **Spans:** worked out on read, never stored; five states; `end`: known, ongoing, unknown; one per work; `waitingSpans` apart, for owner screens only (D45, D62).
- **Each reader** as the table in the design: resumes, neighbours, model notes, years, map, employer lookup, other programs, waiting count and list, review, search index (D40).
- **Doors:** a waiting, denied or held tie never leaves; a taken-in one is absent or marked.
- **`opened(db, id)`:** a tree, each line with state, source numbers and conflict; job and project first.
- **Caps:** one tie pulls in no unrelated skill of its job (S5).
- **Depends on:** L4.

### L8 App server

- **Files:** `src/app/server.ts`; new files under `src/app/routes/`, one per group, and types per route under `web/src/api/`, both made first by rt-101 (D77); `src/app/chats.ts`; `src/app/parent.ts`, `src/app/guard.ts`.
- **Routes:** `/api/spans`; `/api/opened/<id>`; papers held and released; reading start, stop and progress; passes (`look`, `run`, `set`, `undo`, `rate`); site pages; a typed certificate; upgrade back; voice file; layers' state.
- **Each new route** is tested with no key, from a paired device and from a removed one; the voice file and the layers at this computer only (item 14).
- **Long work** leaves the server answering: no freeze over 0.5 s.
- **Depends on:** L3 to L7, L11, L12.

### L9 Window

- **Files:** `web/src/screens/Timeline.tsx`, `Waiting.tsx`, `Add.tsx`, `Home.tsx`, `Settings.tsx`, `Record.tsx`, `Chat.tsx`; `web/src/parts/Marks.tsx`, `states.ts`, `SourcePanel.tsx`, `FromWebsite.tsx`, `Review.tsx`; `web/src/api.ts`; `web/src/motion.css`.
- **New parts:** `Explain.tsx` (the box), `YearsOfUse.tsx` (the group), `Trays.tsx`, `JobCard.tsx`, `Question.tsx`, `AutoLog.tsx`, `ReadPapers.tsx`, `PaperHold.tsx`, `Page.tsx` (the page with its margin), `Judge.tsx`.
- **Words:** one module for what a state says on screen (D19).
- **Slice 1:** "What you worked with" with rows by work, trays with a fourth, holding a paper, reading, the job card, the switch with log and undo, the notice on Home.
- **Slice 2:** employer rows as drawn, the opened page, the explanation on every row, `years-from`, Record with Jobs, Projects and Technologies, certificates with version and paper, questions on Home, Say where, joining, judging, Home and Settings groups.
- **Slice 3 and voice:** a Search block and the voice file in Settings; one line on Home while the first index is made.
- **Every screen:** 390 and 1440, light and dark, keys and reader, error, loading, a copy of GigRadar, held.
- **Depends on:** L8, L10.

### L10 Design

- **Files:** `.pHive/design/real-twin/`, `.pHive/design/index.yaml`, `.pHive/brand/motion.yaml`.
- **Briefs** A marks and explanation; B years and trays; C reading; D automatic; E the page; F job card and questions; G Record; H forms, judging, Settings; I holding a paper and the way back.
- **Each:** by `/plugin-hive:design`, then `/plugin-hive:design-review`; "pass" for "round"; no second yes (D8). Built screens get `/plugin-hive:visual-qa` and Ariadne.
- **Depends on:** nothing. Only screens wait for it.

### L11 Layers by themselves

- **Files:** new `src/layers/run.ts`, `src/layers/guard.ts`; `src/meaning.ts`; new `vendor/*.json`; `scripts/package`, `scripts/package-linux`, `scripts/build-mac-tools`, `scripts/package-check.ts`, `scripts/check-licences`; `desktop/`; `src/backup.ts`; `src/forget.ts`.
- **Packed:** `llama-server` for the processor, one small embedding model, a pinned Mnemosyne; checksum and licence each; weight measured; Mac signing tried first (D10).
- **Life:** only the app's server starts them, on an own twin that is not the demo; port 0, loopback, tokens new at each start, a short environment; proven ours before any token; orphans by pid, start time and command (D11, item 11).
- **Passages:** documents found by word and by meaning, opening at their line; held papers stay out (D12).
- **Forget and hold:** mark `REBUILD`, stop, delete, forget, start; words answer meanwhile.
- **Outside this repo:** Mnemosyne's parent watch, true wipe, instance id, score floor, `--port 0`, tagged release (PANT-4799).
- **Depends on:** L4, L8, L14.

### L12 Voice

- **Files:** `training/voice.py`, `training/test_voice.py`; `src/model/on-this-computer.ts`, `src/model/engine.ts`; `src/app/chats.ts`; `src/check.ts`; `src/writing.ts`; `src/voice/`.
- **Script** writes the GGUF with the pinned converter (D61).
- **File:** checked by our code (type, version, size, tensors, offsets, fits the base); copied by hash; hash and what it was trained on kept in a file in the twin folder (item 13).
- **Reply:** per paragraph; addresses out and back by code; "not on file" word for word; a failed paragraph stays plain; plain one press away; the next turn is fed the plain one.
- **Forget** turns the voice off; Settings says why and takes a new file.
- **Depends on:** L11 (the same `llama-server`).

### L13 Made-up data and checks

- **Files:** `src/demo.ts`; `src/__tests__/held-fixture.ts`; `web/e2e/`; `src/model/fake.ts`; `scripts/verify`, `scripts/check-public`.
- **Rich career** behind a flag: about 17 years, one platform at two early jobs, 100 papers, tailored resume versions, a LinkedIn export, a website, one hostile paper, fixed answers in place of the model (D9, D54).
- **Checks:** one per release (D60), D44 at 1440 and 390, D34, questions under 10, the marker word, the tables of reading again and of headings, the speed limits S1 to S8.

### L14 Package, release, words

- **Files:** `CHANGELOG.md`, `docs/ARCHITECTURE.md`, `.pHive/CONTEXT.md`, `scripts/release`, `../epic.yaml`, `../stories/`.
- Release (b) is `feat!` and waits for the owner's yes. It goes out without the trays, reading again and the readers' marks (D74); (d) without the website's list, the typed certificate and the owner's spoken words (D75). Notes say: an old running copy stops answering; fewer things are "Strong"; two spellings are two rows until slice 2.
- CONTEXT.md gains tie, taken in, pass, opened, stay, job card, and loses "no followed links".

### L15 The owner's own twin

- By the planner only. Before each step a backup that is checked. Counts only in any report. Steps: release (b) with the hold check of papers; release (d) with the reading of all papers and the first pass; slice 2; the layers; the voice file.

### L16 Neighbours and GigRadar

- **Untouched:** `src/import-gigradar.ts`, the feed, the adapters. No tie comes in from a neighbour. `src/skills.ts` and `src/for-others.ts` change in L7.

## 3. Cross-layer dependencies

| From | Needs | Why |
| --- | --- | --- |
| L1 format 10 | rt-27a (format 9) merged | 9 comes before 10; the engine, rt-27b, is not needed |
| L3 employer edges of the upgrade | L4 `piece_copy` read first | else a private piece reaches a neighbour by its copy |
| L3 `acceptTie` | L4 `sourceHeld` (210) | held sources are left out of evidence |
| L3 any tie row on dev | L7 waiting count, list and review leave ties out | else the owner's to-do count fills |
| L5 reading with ties | L4 paper holds; L6 grouping once; L7 one page read | no private paper sent; no freeze (D55) |
| L5 heading rule | L3 `src/ties.ts` | checked by code, not by the prompt |
| L6 passes open | L4 `stateOf`, L7 readers (rt-52, rt-53), L6 `distinctSources`, L9 log and switch | no pass before its screen (D57); no taken-in edge read as the owner's (D40) |
| L6 cards with ties | L3 ties, L6 conflicts | ends before ties |
| L7 spans | L3 employer edges and ties, L4 states | the time is the work's |
| L9 years of use | L7 `/api/spans`, L10 briefs A and B | |
| L9 holding a paper, way back | L4, L1, L10 brief I | before release (b) |
| L9 job card | L6, L10 briefs A, E, F | |
| L9 switch and log | L6 passes, L10 briefs A, D | |
| L9 reading | L5 reading all, L10 brief C | |
| L9 slice 2 pages | L7 `opened`, L10 briefs E, G, H | |
| L11 instance | Mnemosyne's tagged release (PANT-4799) | routes are only on its `dev` |
| L11 passages | L4 paper holds | held stays held |
| L12 voice | L11 packed `llama-server`; the GGUF story | one program for both |
| L15 each live step | its release out; a checked backup | |

## 4. Layer map diagram

```mermaid
graph TD
  accTitle: Layer map of the career plan
  accDescr: Design feeds the window; the window reads the server; the server reads doors, cards and reading; all rest on claims, state and the twin file. Layers and voice stand beside, the made-up career checks everything.
  L10[L10 Design: briefs A to I] --> L9[L9 Window]
  L9 --> L8[L8 App server]
  L8 --> L7[L7 Reads and doors: spans, opened, readers]
  L8 --> L6[L6 Agreement, cards, passes]
  L8 --> L5[L5 Reading and sources]
  L5 --> L6
  L6 --> L3[L3 Claims and decisions: the tie]
  L5 --> L3
  L7 --> L4[L4 State, held, shown]
  L6 --> L4
  L3 --> L4
  L3 --> L2[L2 Shared graph, unchanged]
  L4 --> L1[L1 Twin file: formats 9 and 10]
  L3 --> L1
  L8 --> L11[L11 Layers by themselves]
  L11 --> L4
  L12[L12 Voice] --> L11
  L8 --> L12
  L11 --> MN[Mnemosyne's repo, PANT-4799]
  L13[L13 Made-up career and checks] -.checks.-> L9
  L13 -.checks.-> L7
  L14[L14 Package, release, words] --> L11
  L14 --> L15[L15 The owner's own twin]
  L16[L16 Neighbours and GigRadar] -.reads.-> L7
```

## 5. Scope summary

- **Layers:** 16, of which L2 and L16 are untouched in their code.
- **Items:** about 150: 3 new claim paths, 4 new tables, 9 new modules, about 12 route groups, 10 new window parts, 9 briefs, 3 packed programs.
- **New against changed:** about half new files; the rest changes six files that everything meets: `src/record.ts`, `src/career-cards.ts`, `src/owner.ts`, `src/material/suggest.ts`, `src/app/server.ts`, `web/src/screens/Timeline.tsx`.
- **Size:** very large. 82 new stories, rt-26 to rt-28 with story files, and 3 old ones extended.
- **Largest layer:** L9, the window: six screen groups in slice 1, nine more in slice 2.
- **Riskiest layers:** L1 (the only copy of the record is rewritten), L4 (one missed reader leaks or overclaims), L11 (unsigned binaries, an unreleased Mnemosyne, `llama-server` on port 0 not verified).
- **Unknown:** how often two distinct papers agree; how well a model ties; rewrite speed of the voice.
