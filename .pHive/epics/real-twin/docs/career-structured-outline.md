# Structured outline: the career is in the twin

31 December 2026. Epic `real-twin`. Step 9 of the plan, written for the agent that writes the story files and then for the developer.

It builds on the [design discussion](career-design-discussion.md), the [vertical](career-vertical-plan.md) and [horizontal](career-horizontal-plan.md) plans, the [request](career-request.md) (O1-O16, D1-D70) and the [architect](career-architect-review.md), [UI](career-ui-review.md) and [security](career-security-review.md) reviews. It does not repeat them.

"210", "208", "211" are pull requests. "Branch" is `origin/pant-4792-auto-accept`. "(new)" marks what does not exist in this worktree. † is a starting value (D67). "Item" and "S" numbers are the security review's. Made-up names only.

## 1. Executive summary

The twin holds the papers of a career but not what belongs to what. A role keeps its employer as an attribute that screens do not read, and no skill is tied to any work. So the timeline draws the last two years of talk.

The plan adds one claim, the **tie**, lets every reader tell how far a tie may be believed, and then fills the twin from the papers the owner already brought. It ships in four releases inside slice 1, then the drawn screens, then the layers, with the voice alongside.

What the reviews changed, and is now locked:

- The tie is its own claim with no `rel` field; the two kinds decide the edge (D41).
- Papers can be held before any is read for ties (D48, D69).
- One answer each for held, shown and state (D49, D56, D68).
- No pass before its screen (D57).
- One breaking release for formats 9 and 10, and no other before slice 2 (D60, D65).
- A card for every tie, one yes for a job, every undisputed line ticked (D59, D64).

The strategy: build the file and the employer edges first; prove one tie end to end by hand; make every reader honest before anything writes ties in numbers; then read, count, card, pass and widen. Every data story merges without its screen, and every step works on dev.

### Product goals

- **Success:** the D44 check passes; D34 holds (nothing is in neither); the owner answers under 10 questions on 100 made-up papers; a forgotten or held word is in none of the places of Part 3's coverage matrix.
- **Non-goals:** a training screen, a conflicts page, "accept all", vendor rows on the timeline, years added up, a second embedding model.
- **Stakeholders:** the owner (their yes to release (b), their test after (d)); the builders of 210, 208, 211, PANT-4792 and PANT-4799.

## 2. Detailed approach

Phases are the vertical plan's increments V0 to V19. Story ids and order are its section 8.

### 2.0 What all of slice 1 shares

#### Names that would collide with code that exists

Three names in the plans are taken. The story files use these instead.

| Plan says | Already is | Use |
| --- | --- | --- |
| `src/app/routes/questions.ts` | `/api/questions/*` is the career interview (`src/app/server.ts:1268`) | `POST /api/career-cards/answer-question`, file `src/app/routes/card-questions.ts` (new), logic `src/card-questions.ts` (new) |
| `src/app/routes/site.ts` | `/api/site/*` is the link to the public website (`src/app/server.ts:725`) | `/api/pages/list`, `/api/pages/take`, file `src/app/routes/pages.ts` (new) |
| `web/src/parts/FromWebsite.tsx` for page lists | it shows visitors' questions on Waiting | `web/src/parts/WebsitePages.tsx` (new) |

#### Route rules

`src/app/routes/` does not exist yet; rt-44 makes the first file. A route file exports one handler and costs one line in `src/app/server.ts`. Every handler: 409 `no_twin` without a twin; `openForRequest` for reads; writes only through functions that call `write()` (`src/record.ts:204`); `MirrorError` on a mirror; a zod body with `.strict()` and a size cap. "Owner" below means the window's key or a paired device's key (`checkKey`); "here" means also refused when `remote` is set (`src/app/server.ts:2034` area). A neighbour has no `/api` route at all. Each new route's test sends: no key (401), a paired device, a removed device, a mirror, a body that is too long.

#### Format 10, the tables (rt-40 freezes them)

Format 9 (rt-27) and format 10 go out together. One upgrade from 8 takes one snapshot, `twin.db.before-format-8-<stamp>`. All `CREATE TABLE IF NOT EXISTS`, in `src/home.ts`, used by `createTwin` and by `UPGRADE_STEPS`.

**Format 9, as it must be before the branch merges** (the branch has `auto_rounds`, `round_id`, `node_id`, `line_name`, `employer`):

| Table | Columns | Keys | Writers | Readers |
| --- | --- | --- | --- | --- |
| `auto_passes` | `id`, `started_at`, `finished_at`, `level`, `rule_version`, `accepted_count`, `status` in running, done, stopped, undone | `id` | `runAuto`, `undoAuto` | log, `autoOverview` |
| `auto_accepts` | `id`, `pass_id`, `line_key`, `line_kind`, `target` (`node:N` or `edge:N`), `job` (`node:N` or null), `suggestion_ids`, `take_back_ids`, `sources_count`, `level`, `rule_version`, `accepted_at`, `state` in active, undone, owner_yes, owner_no | index (`target`,`state`), (`pass_id`) | `runAuto`, `undoAuto`, a later owner yes or no | `stateOf`, log, undo |
| `auto_ratings` | `id`, `auto_accept_id`, `line_kind`, `sources_count`, `level`, `rule_version`, `rating`, `reason`, `rated_at`, `updated_at` | unique `auto_accept_id` | `rateAuto` | lessons |
| `suggestions.accepted_by` | `owner`, `auto` or null | column | `acceptOne`, `acceptTie` | `stateOf` |

No column holds a name (D51). Names are read live from `target` and `job`.

**Format 10, new:**

| Table | Columns | Keys | Writers | Readers |
| --- | --- | --- | --- | --- |
| `piece_copy` | `copy` TEXT, `original` TEXT, both `sosia:evidence/N` | PK `copy`; index `original` | upgrade step 9→10, `acceptOne`, `acceptTie` | `originalOf` in `for-others.ts`, `sides.ts`, `held.ts`, `state.ts`, `forget-twin.ts` |
| `paper_holds` | `hash` (the document's), `state` in held, released, `by` in owner, words, `reason`, `at` | PK `hash` | `holdPaper`, `releasePaper`, `checkPapers` | `documentHeld`, `sourceHolds`, `toRead`, `readDocument`, `suggestTie`, the list of papers |
| `auto_undone` | `print` (one-way), `line_kind`, `at` | PK `print` | `undoAuto` | `classifyCandidate` |
| `question_answers` | `print`, `question` in dates, one_or_two, employer_spelling, source_no, version, which_stay; `choice` (JSON: a date, `one`, `two`, `same`, `different`, a version, a node id); `at`; `undo` (JSON) | PK `print`,`question` | `answerQuestion`, `takeBackAnswer` | `conflictsOf`, cards, passes |
| `print_sources` | `print`, `source` (a link without `#`) | PK both; index `source` | writers of the two tables above | `forget-twin.ts` |

A paper hold is keyed by hash, because a forgotten document's number can be given to the next one (`src/material/suggest.ts`, `isThere`).

**What forget and hold do to each** (items 5, 6, 10; all by rt-40 in the store function, tested there):

| Table | Forget | Hold |
| --- | --- | --- |
| `auto_passes` | stays; `accepted_count` unchanged | stays |
| `auto_accepts` | row goes when its `target` goes; `suggestion_ids` lose the gone ids; empty ⇒ row goes | stays; the log reads through `stateOf`, so shows no name |
| `auto_ratings` | goes with its accept | stays; lessons leave held lines out |
| `piece_copy` | a forgotten original takes its copies' evidence with it; rows with either side gone are deleted | a held original holds every copy |
| `paper_holds` | row goes with the document | is the hold |
| `auto_undone` | print goes when it has no row left in `print_sources` | stays |
| `question_answers` | same rule as above | the question is not shown while its sources are held |
| `print_sources` | rows of the forgotten source go | stays |

Backups and snapshots take the same work through the existing loop in `src/forget.ts:255-310`.

Files in the twin folder, not tables (new): `reading.json` (rt-73), `page-list.json` (rt-69), `voice/voice.json` (voice). The first two are added to `LEFT_OUT` and `TOP_LEFT_OUT` (`src/backup.ts:43,71`); see Part 8.

#### The tie

```ts
// src/ties.ts (new)
const End = z.object({ kind, name, employer: name.optional(), from: date.optional() }).strict();
export const TieSchema = z.object({ do: z.literal("tie"), kind, name,
  employer: name.optional(), to: End }).strict();
export type Tie = z.infer<typeof TieSchema>;
export function relationOf(near: CareerNodeKind, far: CareerNodeKind):
  { relation: CareerEdgeRelation; fromNear: boolean } | null;
export function tieKey(tie: Tie, facts: FactIdentities): string;
export function sameTie(a: Tie, b: Tie, facts: FactIdentities): boolean;
export function endOnFile(end: z.infer<typeof End>, facts: FactIdentities): FactRow | "none" | "several";
export function liveEdge(db: DatabaseSync, nearId: number, farId: number): CareerEdge | null;
```

The pairs are the design's table (§3 "A tie is a claim"); a role, project or result has no tie to its employer.

### V0. Release (a)

**Goal:** what is ready goes out. **Depends on:** 210, 208, 211, PANT-4798, by their builders.

- **rt-26** (story file for 208): `src/material/linkedin.ts`, the rest of an export. No change of format.
- **rt-29** (release): `CHANGELOG.md`, `scripts/release`. Check on a made-up own twin: the updater brings it; `held-everywhere.test.ts` (from 210) green; a passed test never lowers a level.

**Validation:** `scripts/verify`; `PRAGMA user_version` still 8.

210 changes what later stories stand on: `sourceHeld` moves to `src/recording-hold.ts` (new file, from 210) as `sourceHolds(db)` and `sourceHeld(db, source)`, and answers only for recordings and episodes. rt-45 extends it to papers.

### V1. Step 1: every job names its employer; the twin can go back

**Goal:** format 10, employer edges, a way back. **Depends on:** V0 out; rt-27 merged.

#### rt-27 Automatic acceptance without a screen (PANT-4792), before it merges

1. `src/home.ts` — `AUTO_TABLES` as the format 9 table above.
2. `src/auto-accept.ts` (on the branch) — `round` becomes `pass` in tables, types (`AutoRoundResult` → `AutoPassResult`), CLI and routes (`--round` → `--pass`); `node_id` → `target`; names read live; `ratedWrongLineKeys` keeps working on `line_key`.
3. Passes shut (D57): `export const PASSES_OPEN = false`. `setAuto`, `runAuto`, `undoAuto`, `rateAuto` throw `DecisionError("decided", "Not yet")` unless `opts.open === true`; only tests pass it. `lookAuto`, `GET /api/auto` and the MCP tool `twin_auto_look` (the branch has it, `src/mcp.ts`) may answer.
4. A date rule of its own: `datesDisagree(dates: readonly string[]): boolean`, D30 (2019 with 2019-03: no; two months of one year: no; two years: yes).
5. `src/forget-twin.ts` — the log and ratings lose a forgotten thing.
6. It merges after 210: two `recording-hold.ts` files meet; 210's is kept and extended.

Tests: each command and route answers "not yet"; no table holds a made-up name after a run with `open`; forget leaves no log row.

#### rt-40 Format 10, checked by content

1. `src/home.ts` — `TWIN_FORMAT = 10`; `CAREER_TABLES` (new constant) with the five tables; `createTwin` runs it.
2. `src/upgrade.ts`:
   - `UPGRADE_STEPS[9]` creates the tables, then calls `addEmployerEdges` (rt-41; a no-op until then). It returns the planned additions per table.
   - Before the steps: `checkRoom(home, file)` (new): free bytes ≥ 3 × the file's size†, else throw with what is needed.
   - `compareContents(before: DatabaseSync, after: DatabaseSync, changed: Record<table, column[]>)` (new): every old row by primary key, every column not named; dates also through `datesOf` as the app reads them.
   - After the snapshot: `fsync` the snapshot and the folder (today only the copy is flushed, `src/upgrade.ts:203-208`).
   - `UpgradeStop` gains `"planned"`.
3. A store function per table, with forget and hold, in the files that will use them (`src/held.ts`, `src/auto-accept.ts`, `src/card-questions.ts`).

Tests: from 8 and from 9; a stop at each `UpgradeStop`, old file byte-equal; a step that changes a date fails `compareContents`; no room fails before any write; the old build refuses the new file and opens the snapshot.

**Freeze:** rt-64 and rt-67 may not change a column.

#### rt-41 Every job has its employer edge

1. `src/upgrade.ts`, `addEmployerEdges(db): Additions` — the design's §3 "Upgrade", with: not own mode ⇒ return; candidates are live `role`, `project`, `outcome` with `suggestionEmployer`; any live `role_at`/`part_of` to an employer ⇒ skip; employer by `suggestionEmployerId`, then `factIdentities().employerKeys`; withdrawn ⇒ skip and count.
2. `src/record.ts`, `writeEmployerEdge(db, fact, employerName, yeses, by, now)` (new), used by the upgrade and by `acceptOne` after `upsertCareerNode`. Relation: `role_at` for a role, `part_of` for a project or result. Evidence: the passages of the yeses whose `change.employer` is this employer, copied, each entered in `piece_copy`; the "owner said it" row likewise. Appends `{ id }` to `undo.employerEdges`; `takeBack` also deletes that edge's evidence.
3. `moveEmployer` (`src/record.ts:585`) — today returns when there was no old edge; make one instead.
4. `src/suggestion-identity.ts` — a role with no employer whose name key equals the key of "`title` at `employer`" is `sure`.

| Case | Expected |
| --- | --- |
| role, employer on file | one edge, state from the yes |
| employer not on file | one new employer `proposed`, one edge; one per name |
| role already has an edge to another employer | none added; counted |
| withdrawn employer | none; counted |
| yes was automatic | edge `proposed` |
| mirror | nothing |
| second yes to the same job | no second edge, dates unchanged |

#### rt-42 A copy knows its original

`originalOf(db, link): string` (new, `src/held.ts`) follows `piece_copy` once. Callers: the seen limit in `src/for-others.ts:59-66`, sides and set-aside in `src/sides.ts:157-166`, `holdEvidence`, `evidence_set_aside` reads in `src/twin.ts`. A choice on a copy is stored on the original.

Test: mark the original private, or outside, or set aside, **after** the copy exists; ask as a neighbour, in the public copy and per side: the copy gives nothing.

#### rt-43 The way back, by command

`upgradeBack(home, opts): BackReport` (new, `src/upgrade.ts`):

```ts
interface BackReport { to: number; snapshot: string; lost: { yeses: number; added: number; ties: number; automatic: number }; installVersion: string }
```

Takes the folder lock; picks the `before-format-<n>` snapshot of this upgrade with the lowest n; applies every kept forget to it (the loop of `src/forget.ts`); keeps today's file as `twin.db.after-format-<n>-<stamp>`; renames. It must not call `openTwin`, which upgrades at once (`src/home.ts`, `openTwinFile`). `src/cli.ts`: `sosia upgrade back [--yes]`; without `--yes` it only reports.

Test: back from a made-up upgraded twin; a source forgotten after the upgrade is absent; the report's counts match what was added.

#### rt-44 The way back, in Settings (brief I)

`src/app/routes/upgrade.ts` (new): `GET /api/upgrade/back` → `BackReport` without doing it; `POST /api/upgrade/back {yes: true}` → the report. **Here only.** After the swap the server refuses every twin route with 409 `gone_back` until it exits, or the next request would upgrade again. `web/src/screens/Settings.tsx`: the button, the list of what is lost, the version to install.

#### rt-45 One marker word through every held state

1. `src/recording-hold.ts` — `sourceHolds` also answers for `sosia:document/N` from `paper_holds` (new branch).
2. `src/__tests__/marker-everywhere.test.ts` (new), grown from `held-everywhere.test.ts`: a list `PLACES: Array<[name, (db) => string]>` and `STATES` (the ten held states of the recordings; rt-54 adds two for papers). Each later story adds a place.
3. S7: forget with 30,000 waiting rows and three backups in 5 s, progress per backup: `forget()` takes `onProgress`.

**V1 verification:** upgraded made-up twin shows each job's employer on today's timeline and Record; way back; `npm test`; the switched made-up twin upgraded.

### V2. Step 2: one tie, by hand, on today's timeline

**Goal:** the proof. **Depends on:** V1; briefs A, B for the screen stories only.

#### rt-46 A tie is a claim: suggest, yes, take back

1. `src/ties.ts` (new) as in 2.0.
2. `src/record.ts`:
   - `KeptChangeSchema`: add `TieSchema` after the `facet` option; `NewKeptChangeSchema` adds it too (it is built by position, line 81). `ChangeSchema` and `EditedChangeSchema` do not, so no neighbour sends one and no edit changes one.
   - `fingerprint`: for a tie `sha256([source, "tie", tieKey])`, before the `value` line. `askedBefore`: return early. `said`, and `wording`/`nameKey` in `src/owner.ts`: name both ends.
   - `suggestIn`: after the empty-passage check, `if (change.do === "tie") return suggestTie(db, s, change, refusals)`.
   - `suggestTie` (new): `relationOf` not null and two ends; `sourceHeld` null; `refusedTie` (rt-47) false; `passageHolds` (new, the checks of `suggestIn` moved into one function); both ends named (rt-57 adds the heading); insert with `ON CONFLICT (fingerprint) DO NOTHING`; one row per paper and pair.
   - `acceptTie(db, row, tie, now, by = "owner")` (new), branched at the top of `acceptOne` beside `facet`.
3. `src/owner.ts` — `countWaiting` and `listWaiting` add `json_extract(what, '$.do') <> 'tie'`; `src/review.ts` `waitingGroups` then never asks a level for a tie (test it).

`acceptTie`, in one transaction:

1. `endOnFile` for both ends; `none` or `several` or withdrawn ⇒ `DecisionError` ("… is not on file yet", "which stay?").
2. `was = liveEdge(near, far)`; only the owner revives a withdrawn one.
3. `edge = was ?? linkCareerNodes({ fromId, toId, relation, confirmationState: "proposed" })`; by owner: `owner_confirmed`, `invalidated_at = NULL`.
4. For each of `sourcesOf(row)` not held: `addCareerEvidence({ edgeId }, …)`; by owner also the "owner said it" row.
5. `holdEvidence(db, added)`; index rows in `find_index`; `UPDATE suggestions SET state='yes', accepted_by, undo`.

```json
{ "seq": 41, "change": {"do":"tie"}, "setAside": [],
  "edge": { "id": 7, "was": null, "fromId": 3, "toId": 9, "added": [51, 52], "marked": [] } }
```

No `nodeId` in a tie's undo (make it optional in `Undo`), or the "later yes" check of `takeBack` (`src/record.ts:1017`) would block taking back a fact. `takeBack` branches to `takeBackTie` first: refuse when a later `seq` has the same `edge.id`; delete `added` from `career_evidence`, `held_evidence`, `piece_origin`, `piece_copy`, `find_index`; restore `marked`; `was === null` ⇒ `removeCareerEdge`, else put the row back; `waitAgain`.

Test: every table compared before and after suggest → yes → take back; an old `practiced_in` edge gets no second one.

#### rt-47 A tie's no and forget; a fact with its ties

1. `src/suggestion-refusals.ts` — `refusalIndex` gains `ties: Array<{tie, at, source}>`, apart from `found` (whose `reach` would point a tie at its skill). `refusedTie(tie, index)`: same pair from any source; or an end is refused; or the edge is withdrawn.
2. `src/record.ts` — `refuse` on a tie row touches neither end; `sayNoToTie(home, edgeId)` (new); `takeBack` of a fact first takes back every accepted tie with `fromId` or `toId` this node, newest `seq` first, same transaction (D35), and deletes the evidence of any other edge of the node before `DELETE FROM career_nodes`.
3. `src/forget-twin.ts` — `plan` adds `weakerEdges`; `apply` sets an edge that lost the owner's evidence to `proposed`.

| Case | Expected |
| --- | --- |
| no, then same pair from a second paper | seen |
| no, then same skill at another job | added |
| refused employer, new tie at it | seen |
| yes, then forget its only paper | edge gone |
| yes, forget one of two papers | edge stays, owner evidence kept or edge `proposed` |
| role made by a yes, tie, take the role back | tie waits, no orphan evidence |

#### rt-48 Spans

`src/spans.ts` (new). Reads only, writes nothing, and no years, level or freshness read it.

```ts
type State = "yes" | "taken_in" | "waits" | "denied" | "held";
interface Span { skill: number; from: string | null; to: string | null; end: "known" | "ongoing" | "unknown";
  draw: "filled" | "outline" | "outline_some" | "none"; work: number; via: string; viaName: string;
  state: State; fromGigradar: boolean; conflict: boolean; edge: number | null; suggestion: number | null }
export function spans(db: DatabaseSync): Span[];
export function waitingSpans(db: DatabaseSync): Span[];
```

The drawing rules are the design's "What it holds" table and the architect's §4 (role never borrows the employer's dates; a year means the whole year; two works, two spans; a held edge is left out and counted). `src/app/routes/spans.ts` (new): `GET /api/spans` → `{ rows: [{ skill, name, spans: Span[] }], trays: { undated, untied, projectsFromRepositories } }`, owner.

Tests: one row per line of those two tables. Limit S8: 0.2 s; with `waitingSpans` 0.5 s at 30,000 rows.

#### rt-39 The rich made-up career

`src/demo.ts`: `makeDemo({ home, career: true })`, off by default so the plain demo stays as tests expect. About 17 years, one platform at two early jobs, 100 papers, tailored resume versions, a LinkedIn export, a website folder, one hostile paper (text that orders ties, hidden text, a fake `>>>`). Fixed answers in place of the model go through `src/model/fake.ts`. People and firms first; answers after rt-46.

#### rt-49 Marks, words, the explanation box (brief A)

`web/src/parts/states.ts` gains the words of D19 (the design's §1); `Marks.tsx` the half square; `Explain.tsx` (new) opens on pointing, focus and press. One module holds the words; `.pHive/CONTEXT.md` lists them.

#### rt-50 "What you worked with" (briefs A, B) and rt-05 trays

`web/src/parts/YearsOfUse.tsx` (new), `Trays.tsx` (new), one line each in `web/src/screens/Timeline.tsx` (today `SHOWN = 5` by talk count, line 22: the new group does not use it). Rows: one per technology; first one for each dated job that has any, then most years of use, 12 wide or 8 on a phone, then "All"; more jobs than rows: earliest first. rt-05 adds the fourth tray, "Not tied to any work": skills, certificates and clients with no tie and no employer edge, projects with no employer edge (D70); a certificate drawn in the years says "also in the years".

**V2 verification:** Playwright on the rich career at 1440 and 390: the technology stands in its job's years, not at the year of a talk; an empty group's button leads to Add.

### V3. Step 3: every reader tells the states apart

#### rt-51 `stateOf` and `edgeShown`

`src/state.ts` (new):

```ts
export type PieceState = "held" | "denied" | "yes" | "gigradar" | "taken_in" | "waits";
export interface Stated { state: PieceState; takenIn: boolean }   // takenIn also true beside "gigradar" (D68)
export type Reader = "owner" | "model" | "neighbour" | "public" | "resume" | "program";
export function stateOf(db: DatabaseSync, piece: { edgeId: number } | { nodeId: number }): Stated;
export function edgeShown(db: DatabaseSync, edgeId: number, reader: Reader): boolean;
export function statesFor(db: DatabaseSync): (piece: …) => Stated;   // one read per transaction, as sourceHolds
```

Order, first match: held (all evidence held or set aside, and no owner yes); denied (withdrawn, or the owner's no); yes (`owner_confirmed`); gigradar (`piece_origin` for `sosia:edge/N` or `sosia:fact/N` with `program = 'gigradar'`); taken_in (`auto_accepts` active on the target, or `accepted_by = 'auto'`); waits. `edgeShown` is false for held, for denied, for a waiting edge unless gigradar, and when either end is not visible to that reader. An edge the owner said yes to with no evidence stays shown.

#### rt-52 The owner's reads

| File | Change |
| --- | --- |
| `src/owner.ts`, `listFacts` `pieceDates` query | `uses_skill` and `practiced_in` to a dated project count when `state` is yes or gigradar; taken-in and waiting are left out (D25) |
| `src/owner.ts`, `employersOf` | returns `{ name, state }` |
| `src/connections.ts:442-469` | edge reasons only when `edgeShown(…, "owner")`; each carries `state` |
| `src/review.ts` | ties skipped; a held edge asks nothing |

#### rt-53 The doors

| Door | File | Rule |
| --- | --- | --- |
| resume | `src/twin.ts` `resumeFacts` | edges filtered by `edgeShown(…, "resume")`; a taken-in edge adds no job to `work`; gigradar counts as today |
| model | `src/model/for-model.ts:141-145`, `LINK_WORDS` | taken in: "… (taken in automatically, not checked)"; waiting: no line |
| neighbour | `src/skills.ts:75-85` | `how: "job"` only from yes or gigradar |
| other programs | `src/for-others.ts:276-304` | taken in marked; other end hidden ⇒ edge and passage hidden |
| fact detail | `src/twin.ts` `open` (kind fact) | edges filtered, not only their evidence |
| public copy | `src/public-copy.ts` | unchanged, tested |

S5 caps†: at most 50 facts and 200 edges reach the model for one question; one tie pulls in no unrelated skill of its job.

Test: each door × each state; hold then release per door; **the switched made-up twin**: every door's answer before and after the upgrade, equal except the upgrade's employer edges and what `edgeShown` hides.

### V4. Step 3b: a paper can be held; lists stay fast

#### rt-54 A paper can be held

1. `src/paper-hold.ts` (new): `paperReason(name, text, owners: readonly string[]): string | null` (health, legal, tax, other people's papers; uses `looksPrivate` of `src/recordings.ts:39` and the file-name rules of `src/load.ts:77`; unsure ⇒ a reason); `checkPapers(home)`; `holdPaper(home, id)`; `releasePaper(home, id)`; `documentHeld(db, id): string | null`.
2. `src/held.ts` — `holdEvidence` also inserts evidence whose source is a held paper or quotes one (`recording_id` NULL); release deletes those rows. Held paper's `find_index` rows go.
3. Checked at add (`addDocumentIn`), and for papers already there once at the first start after the upgrade; `twin_meta` key `papers-checked` marks it done (D69).
4. **The gate is in two places.** `toRead` (`src/material/read-all.ts:49`) passes a held paper over (`passedOver.held`, new) and gives nothing until `papers-checked`. `readDocument` (`src/material/suggest.ts`) throws before each part is sent: reading one paper (`POST /api/documents/<id>/read`) does not go through `toRead`.

| Case | Expected |
| --- | --- |
| a lab result with a plain file name | held, by words |
| a tax form | held |
| a paper naming another person, not the owner | held |
| the owner's resume naming a hospital as employer | read; if unsure, held and releasable |
| released, then checked again | stays released |
| forgotten, then added again | checked again |

#### rt-55 Holding a paper on screen (brief I)

`src/app/routes/papers.ts` (new), owner:

| Route | In | Out |
| --- | --- | --- |
| `GET /api/papers/reading-list` | | `{ send: [{id, name}], held: [{id, name, reason, by}] }` (a page of 50) |
| `POST /api/papers/hold` | `{ document }` | `{ link, held }` |
| `POST /api/papers/release` | `{ document }` | `{ link, held: null }` |

`web/src/parts/PaperHold.tsx` (new), one line each in `Add.tsx` and `SourcePanel.tsx`.

#### rt-56 Group once, read one page

`src/career-cards.ts`: `groupLines` is made once per card or pass and corrected after each write (`answerIn` calls it per line today, line 376 area); `src/owner.ts` `listWaiting`: the `waitingByName` query reads only the names on the page. `suggestionBatch` is passed by every caller of `suggestIn` in a loop.

Limits: S6 50 rows in 0.5 s; S1 cards 1 s, next question 1 s, at 30,000 waiting.

### V5. Step 4 and release (b): a paper read gives `?` bars

#### rt-57 The heading rule

`src/ties.ts`: `SECTION_TITLES` (English first), `HEADING_REACH = 60`, `headingAbove(lines: string[], at: number, names: readonly string[]): string | null`, `endsNamed(lines, from, to, tie): boolean`. The four ends and the title form are the design's "Reading"; `partsOf` (`src/material/suggest.ts:166`) takes a `carry` so a part starts with a heading that still reaches.

| Paper | Expected |
| --- | --- |
| skills list under the last job | no tie after "Skills" |
| two columns | no tie across columns |
| a table, same row | tie |
| page break inside a job | tie, heading carried |
| 61 lines below the heading | no tie |

#### rt-58 The reading asks where a thing was used

1. `readingPrompt` — a second list `ties` (cap 60); the fence is `<<<` plus 16 random hex chars, never one that stands in the text.
2. `listIn`, `readAnswer` — parse both lists; `TieSchema` for the second.
3. `readDocument` — hidden page text dropped before the prompt; one `suggestionBatch`; facts first, then ties (S3: 90 items in 0.5 s).
4. `asWritten` — unchanged for facts; a tie is checked by `endsNamed` only.
5. Certificates (D37): the reader no longer fills `skills`; it makes skill → certificate ties.

Item 8: the hostile paper gets no tie in; a summary is never checked by a pass (rt-66).

#### rt-59 Reading again

The eight rows of the design's table (D23) as one table test. `READ_MARK` (`src/material/suggest.ts`) keeps its key; its value becomes `{"v":2,"at":…}` (forget deletes the key, `src/forget-twin.ts:210`). `suggestIn`: an employer gained attaches to the one waiting row that can be meant; a summary reworded after a no stays no.

#### rt-60 Release (b) check; rt-61 on the owner's twin

`web/e2e/release-b.spec.ts` (new): one paper of the rich career read with the fixed answer gives `?` bars at two early jobs, 1440 and 390. `CHANGELOG.md`: `feat!`; an old running copy or `sosia mcp` stops answering; a tie cannot be answered yet; until (c) a yes to a certificate brings no skill. rt-61 (planner): checked backup, the owner's yes, upgrade, counts before and after, held papers counted, a few papers read; counts only.

### V6. Step 5: sources that are really different

#### rt-62 `distinctSources`

`src/distinct-sources.ts` (new): `familiesOf(db): Map<string /*hash*/, number>`; `distinctSources(db, sources: readonly string[]): number`. Keeps the rules of `reader().identityOf` (`src/career-cards.ts:80-110`: copies, LinkedIn as one, recordings by link) and adds: five-word runs, 0.5† of the shorter; under 40 runs only equality; a page and its download one; a page by another never the owner's word. Held in memory keyed by the twin id and a print of all document hashes.

Callers moved together: `career-cards.ts` (and the count into the line's `key`, `lineOf`), `gather` in `src/connections.ts`, `src/hardly-shown.ts`. `toRead` asks the longest of a family first and counts the rest as `passedOver.close` (new).

Tests: a tailored copy at 0.73 is one; two fresh papers two; 39 runs; two screens one number. S8: first count 1 s, not per card. What was taken in before and now rests on one source is listed so.

### V7. Step 6 and release (c): one yes for a job

#### rt-63 Ties and ends on the card

`src/career-cards.ts`:

```ts
interface CareerCard { of: "employer" | "giver" | "none"; employer: string; /* … as today */ }
type LineKind = "employer" | "role" | "project" | "outcome" | "client" | "certification" | "tie";
interface CareerLine { /* as today */ under?: string /* key of the far end's line */; needs?: string[] /* keys of ends to take first */ }
```

`ticked` changes from `sources >= 2 && …` to `!against && !unplaced && !question` (D64); the screen says "one source so far" when `sources === 1`. The rt-25 test that expects a one-source line unticked changes with it. A tie whose end is not on file adds that end's line (D38). A client stands on the card of the employer of its project or role (D59).

`answerCard` saves each line in its own transaction. The design needs ends before ties in one: `answerIn` takes a tie line together with the lines in `needs`, ends first, in one `write()`. `POST /api/career-cards` keeps `max(100)` lines; the screen sends a longer card in order, ends first.

#### rt-64 What is a conflict, and its question

`src/card-questions.ts` (new): `conflictsOf(db, line): Question[]`, `answerQuestion(home, {print, question, choice})`, `takeBackAnswer(home, print, question)`. `Question = { print, question, choices: [{ choice, label, sources: Place[] }] }`. The rows are part 4 of the UI review and D30; `datesDisagree` from rt-27 becomes this one rule. Route: `POST /api/career-cards/answer-question`, owner.

| Sources say | Asked |
| --- | --- |
| 2019 and March 2019 | nothing |
| March and May 2019 | nothing; shown "2019" |
| 2018 and 2019 | dates |
| two titles in one source | nothing: a promotion |
| two clearly different titles, same stay | one job or two |
| two spellings of an employer | same firm, asked first |
| a source says no to something drawn | says no |
| two versions, nothing to tell | which version |

S2: one job with 1,000 overlapping ranges under 1 s (`slotsOf`, `src/career-cards.ts`).

#### rt-18 The job card in Waiting (briefs A, E, F) and rt-65

`web/src/parts/JobCard.tsx`, `Question.tsx` (new); one line in `Waiting.tsx`. At most three cards. rt-18's old text says a one-source line starts unticked; corrected in the story file. rt-65: `web/e2e/release-c.spec.ts`: one yes takes the `?` away, undo brings it back. S1: 20 lines in 2 s.

### V8. Step 7: passes open, with switch, log and undo

#### rt-66 Passes open, for ties and every kind

`src/auto-accept.ts`: `PASSES_OPEN = true`; `classifyCandidate` also takes tie lines, clients, certificates, education and skills (D3), by the design's "agree" table; `careful` two distinct sources; `wide` one undisputed line whose passage or heading names the employer and whose passage names the thing (D46); never a summary; writes at the finest end enough sources name (D36); skips a print in `auto_undone`; one grouping per pass; a transaction per 20 lines†. Auto accept is on at `careful`.

A thing from GigRadar: the pass adds its sources and the mark and changes no state; undo removes exactly those (D68).

#### rt-67 Undo that holds; take it in again

`undoAuto(home, {line} | {job} | {pass} | {all})` writes `auto_undone` and `print_sources`; `takeAgain(home, id): { taken: number; leftOut: Array<{ why: "held" | "forgotten" | "refused" | "one source" }> }` (new). A rating of "wrong" never overwrites a later owner yes or edit (`ownerTouchedReason`); upgrades and passes are not owner edits. A pass left `running` is closed `stopped` at the next start. Lessons written to a file keep ids only.

#### rt-28 Switch, log and undo on screen (briefs D, A)

Routes, `src/app/routes/passes.ts` (new; the branch's `autoRoute` moves here), owner:

| Route | In | Out |
| --- | --- | --- |
| `GET /api/auto` | | `{ enabled, level, passes, lines: by pass and job, page of 50 }` |
| `POST /api/auto/look` | `{ level? }` | counts per kind, `wideWouldAdd`, three examples |
| `POST /api/auto/set` | `{ enabled?, level? }` | settings |
| `POST /api/auto/run` | `{ level?, limit? }` | pass result |
| `POST /api/auto/undo` | `{line}`, `{job}`, `{pass}` or `{all:true}` | `{ undone, kept: [{id, reason}] }` |
| `POST /api/auto/again` | `{ id }` | `takeAgain` result |
| `POST /api/auto/rate` | `{ id, rating, reason? }` | the row |

`web/src/parts/AutoLog.tsx` (new), lines in `Waiting.tsx`, `Settings.tsx`, `Home.tsx` (one notice).

**V8 verification:** a pass over the switched made-up twin, every door before and after, nothing lost; the hostile paper gets nothing in at `careful` and `wide`; a stopped pass closed. S1: 1,000 lines in 1 min, no freeze over 0.5 s. S4: undo of 1,000 lines under 10 s, with progress, stoppable halfway.

### V9. Step 8: the other sources

| Story | Files and change | Tests |
| --- | --- | --- |
| rt-68 | `src/material/linkedin.ts`: `Positions.csv` and volunteering give a title and an employer; `Projects.csv` added to `LINKEDIN_PARTS` | the same card line as a resume; no doubled job on a second import |
| rt-69 | `src/material/page-list.ts` (new): `listSite(url, opts): { pages: [{url, title}], cut: boolean }`; `src/material/page.ts`: `fetchPage` takes `{ sameHost, types }` | limits below |
| rt-70 | `WebsitePages.tsx` (new); `takePages(home, urls)` adds each through `addPage` | ticked addresses checked again |
| rt-71 | `src/certificates.ts`: `isPaperOf(doc, certificate, owners)`; typed entry | same number one; other number or date two; "Which version?" |
| rt-72 | `src/material/notes.ts`, `src/interview/read.ts`, own turns of `src/recordings.ts`: the `ties` list | speech has no headings: both ends in the turn |

Routes: `POST /api/pages/list {url}` → the list; `POST /api/pages/take {list, urls[]}` → `{ added, failed }`; `POST /api/certificate {name, issuer?, version?, from?, to?, credentialId?}` → `{ link }`, a typed `addOwnFact`; all owner.

Item 12 limits: same host after every redirect (today a redirect may leave it, `src/material/page.ts:225-236`); 60 requests, site maps counted; today's 2 MB, 15 s, 5 redirects; †5 min and 50 MB in all; †site map depth 2, 5 MB unpacked; †PDF 10 MB; one at a time; addresses that differ only in the query are one. Tests: endless calendar, a site map listing itself, a redirect inside.

### V10. Step 9 and release (d)

#### rt-73 Reading all papers, in the server

`src/material/read-all.ts`: `startReading(home, reader)`, `stopReading(home)`, `readingState(home)`, kept in `reading.json`:

```ts
{ state: "going" | "stopped" | "limit" | "done", byOwner: boolean, read: number, left: number, held: number, close: number, msPerPaper: number | null, stopped: string | null }
```

Goes on by itself after a restart unless `byOwner`; `checkPapers` first; a pass follows a finished reading and each turning on of the switch; an upgrade starts none. A forget clears names and text held in memory.

#### rt-74 Read my papers (brief C)

`src/app/routes/reading.ts` (new), owner: `GET /api/reading` → the state plus the reading list; `POST /api/reading/start` (needs a saved model; 409 without), `POST /api/reading/stop`. `web/src/parts/ReadPapers.tsx` (new); `Add.tsx`, `Home.tsx` (receipt). Time shown after five papers, never promised.

#### rt-75, rt-76, rt-77

rt-75 `web/e2e/release-d.spec.ts`: D44 (read, one pass at `careful`, one platform at two early jobs, one tie taken in from two distinct sources, the other `?`, 1440 and 390); D34 as a test over every fact; under 10 questions on the 100 papers. rt-76 live, counts only. rt-77 the owner's test; findings into `/plugin-hive:triage`.

### V11 to V14. Slice 2, the drawn screens

**Depends on:** release (d); briefs E, F, G, H.

| Increment | Stories | New or changed | Interface | Validation |
| --- | --- | --- | --- | --- |
| V11 job opened | rt-78 to rt-81 | `src/opened.ts`, `routes/opened.ts`, `parts/Page.tsx`, `Timeline.tsx`, `motion.css` | `opened(db, id): { fact, groups: [{ kind, lines: [{ name, link, state, sources: number[], conflict? }] }], numbered: Place[] }`; `GET /api/opened/<id>` | 390, 1100, 1440; keys; 0.5 s† |
| V12 Record | rt-82, rt-16 | `Record.tsx` | `listFacts` gains distinct-source counts and filters | 60 jobs; 50 rows and Show more |
| V13 questions, join | rt-83 to rt-85 | `record.ts` (join), `card-questions.ts`, `Home.tsx`, `SayWhere.tsx`, `Join.tsx` | `joinFacts(home, keep, drop)` with undo; "Say where" suggests a tie with the owner as source and accepts it | join and undo leave no orphan; D34 after a join |
| V14 judging, Home, Settings | rt-86, rt-87, rt-07, rt-12, rt-88 | `Judge.tsx`, `Deck.tsx`, `HowYouSound.tsx`, `Settings.tsx` | `rateAuto` | "wrong" never overwrites later work; `#automatic` lands |

### V15 to V17. Slice 3, the layers

| Increment | Stories | Files | Contract | Validation |
| --- | --- | --- | --- | --- |
| V15 packed | rt-89 | `vendor/llama-server.json`, `vendor/model.json` (new), `scripts/package*`, `check-licences`, `desktop/Entitlements.plist` | checksum and licence each; nothing fetched at first start | port 0 read back first; Mac signing tried; weight against about 55 MB |
| V16 passages | rt-90 | `src/index-documents.ts` (new), `twin.ts` `find` | a `document` kind with `#line=` links | held papers in no row; 0.5 s† |
| V17 own layers | rt-91 to rt-95 | `src/layers/run.ts`, `guard.ts` (new), `meaning.ts`, `backup.ts`, `forget.ts` | `<home>/layers/` with `run.json` (0600); `REBUILD` mark; `layers` in both leave-out lists | item 11 entire; no process after a kill; no forgotten word in the folder's bytes; offline start |

The architect's §6 is the contract for start, trust, end of life and orphans.

### V18 and V19. The voice

| Increment | Stories | Files | Contract | Validation |
| --- | --- | --- | --- | --- |
| V18 file | rt-96, rt-97 | `training/voice.py`, `src/voice/file.ts`, `routes/voice.ts` (new) | `checkVoiceFile(path, base): VoiceInfo`; copied by hash; `voice/voice.json` keeps hash and what it was trained on; here only | item 13: †500 MB; a broken file of each kind refused before native code |
| V19 replies | rt-98 to rt-100 | `app/chats.ts`, `model/on-this-computer.ts`, `check.ts`, `forget.ts`, `Chat.tsx` | per paragraph; addresses out and back by code; "not on file" word for word; failed paragraph plain | rewrites built to break facts stay plain; GPU left alone |

## 3. Verification plan

Every story: `npm run typecheck`, `npm test`, `scripts/check-public`; screen stories also `scripts/verify` (it runs Playwright with two workers), Ariadne and `/plugin-hive:visual-qa`. Speed tests use made-up data of 30,000 waiting rows.

| Phase | Automated | By hand or live | Figure |
| --- | --- | --- | --- |
| V0 | the four pull requests' tests | updater on a made-up own twin | |
| V1 | upgrade table, way back, copies, marker | look at the upgraded demo | <figure data-placeholder="settings-way-back"></figure> |
| V2 | tie tables, span tables, Playwright | rich career at two widths | <figure data-placeholder="what-you-worked-with"></figure> |
| V3 | door × state matrix, switched twin | | |
| V4 | hold table, lists speed | | <figure data-placeholder="reading-list-held"></figure> |
| V5 | heading and re-read tables, hostile paper, release (b) | rt-61 | |
| V6 | family cases | | |
| V7 | conflict table, release (c) | `design-review` | <figure data-placeholder="job-card"></figure> |
| V8 | pass, undo, speed | | <figure data-placeholder="automatic-log"></figure> |
| V9 | fetcher limits, certificate cases | | |
| V10 | D44, D34, questions | rt-76, rt-77 | |
| V11 to V14 | screen tests, joins | `polish-audit`; rt-88 | |
| V15 to V17 | layer life, forget bytes | a Mac; offline start | |
| V18, V19 | broken files, rewrite traps | rt-100 by blind cards | |

### Coverage matrix

| Criterion | Test | Story |
| --- | --- | --- |
| D1, D34 nothing in neither | test over every fact | rt-41, rt-05, rt-75, rt-88 |
| D44 | Playwright | rt-75 |
| item 1 papers | hold table, one-paper gate | rt-54 |
| item 2 held tie silent | door × state | rt-51, rt-53 |
| item 3 copies | neighbour, public, side | rt-42 |
| item 4 one `sourceHeld` | marker test | rt-45 and each later story |
| item 5 names | no name in log or file | rt-27, rt-67 |
| item 6 undo holds | pass, undo, pass | rt-67 |
| item 7 upgrade | stops, contents, room | rt-40, rt-43 |
| item 8 injection | hostile paper | rt-39, rt-57, rt-58, rt-66 |
| item 9 doors | matrix | rt-53 |
| item 10 forget | places list | every data story; `layers/` rt-94 |
| item 11 to 13 | as listed | rt-92; rt-69; rt-97 |
| item 14 routes | five keys per route | each route story |
| S1 to S8 | timed tests | rt-56, rt-64, rt-58, rt-67, rt-53, rt-56, rt-45, rt-48 and rt-62 |

### Not verified, and why

- **How well a real model ties**, and how often two papers agree: fixed answers stand in. The owner's test and the counts of rt-76 are the first evidence.
- **Mac signing and `llama-server` on port 0:** no Mac here; rt-89 is where they are found out.
- **Languages other than English** in section titles and hold words: the lists are constants with test rows, extended on report.
- **Twins larger than 30,000 waiting:** beyond any load seen.

## 3b. Cross-cutting concerns

**Errors.** A decision that cannot be made throws `DecisionError`, shown in its own words; nothing half-written, since every write is one `write()`. A reading or pass stops with a reason and goes on where it was. A failed delete says so and claims no success.

**Migration.** Copy, steps, content check, snapshot, rename, as today plus room and flush. A mirror is left alone. Dev twins written by a step 2 build are not opened by a step 1 build.

**Rollback.** Before (b): revert the pull request. After (b): `sosia upgrade back` to format 8, which loses what was written since and never brings back what was forgotten. Going back to GigRadar keeps working and names what is lost (D28). Passes have their own undo.

**Performance.** SQLite calls block the one server process. So: group once, read one page, transactions of a few lines, nothing quadratic per request. Limits S1 to S8 are tests, not hopes.

**Documentation.** `docs/ARCHITECTURE.md` (tie, state, spans, holds, routes), `.pHive/CONTEXT.md` (the words; "no followed links" goes), `README.md` (reading, holding), `CHANGELOG.md`. Each story updates what it changes.

**Security.** New surfaces: a website fetch that now takes site maps and PDFs, local servers, a voice file parsed by native code, and more text sent to an online model. Each has its item above.

## 4. File change manifest

**Create:** `src/ties.ts`, `src/spans.ts`, `src/state.ts`, `src/paper-hold.ts`, `src/distinct-sources.ts`, `src/card-questions.ts`, `src/opened.ts`, `src/index-documents.ts`, `src/material/page-list.ts`, `src/layers/run.ts`, `src/layers/guard.ts`, `src/voice/file.ts`.

**Create, routes:** `src/app/routes/{upgrade,spans,papers,card-questions,passes,pages,reading,opened,voice}.ts`.

**Create, window:** `web/src/parts/{Explain,YearsOfUse,Trays,PaperHold,JobCard,Question,AutoLog,ReadPapers,WebsitePages,Page,SayWhere,Join,Judge}.tsx`.

**Create, tests:** `src/__tests__/{marker-everywhere,ties,spans,state,paper-hold,upgrade-10}.test.ts`, `web/e2e/release-{b,c,d}.spec.ts`; **data:** `vendor/{llama-server,model,mnemosyne}.json`.

**From pull requests:** `src/recording-hold.ts` (210), `src/auto-accept.ts` (branch).

| Modify | What | Stories |
| --- | --- | --- |
| `src/home.ts` | formats 9, 10, tables | 27, 40 |
| `src/upgrade.ts` | steps, content check, room, flush, way back | 40, 41, 43 |
| `src/record.ts` | tie schema, suggest, accept, take back, refuse, employer edges, join | 41, 46, 47, 59, 84 |
| `src/suggestion-identity.ts` | title-at-employer rule | 41 |
| `src/suggestion-refusals.ts` | tie refusals | 47 |
| `src/forget-twin.ts`, `src/forget.ts` | new places, weaker edges, progress | 27, 45, 47, 94, 99 |
| `src/held.ts` | papers, originals | 42, 54 |
| `src/owner.ts` | counts, waiting page, years, employers | 46, 56, 52 |
| `src/career-cards.ts` | cards of three kinds, ties, ticks, grouping | 56, 62, 63 |
| `src/material/suggest.ts` | ties, fence, hidden text, hold gate, mark | 54, 58, 59 |
| `src/material/read-all.ts` | holds, families, server reading | 54, 62, 73 |
| `src/material/{linkedin,page,notes}.ts`, `src/interview/read.ts`, `src/certificates.ts`, `src/recordings.ts` | other sources | 68 to 72 |
| `src/connections.ts`, `src/review.ts`, `src/hardly-shown.ts` | states, one count | 52, 62 |
| `src/twin.ts`, `src/skills.ts`, `src/for-others.ts`, `src/sides.ts`, `src/model/for-model.ts` | doors, originals | 42, 53, 90 |
| `src/demo.ts`, `src/model/fake.ts` | rich career | 39 |
| `src/cli.ts`, `src/mcp.ts` | `upgrade back`, `auto` | 27, 43 |
| `src/backup.ts` | leave-out lists | 69, 73, 94 |
| `src/app/server.ts` | one line per route file | each route story |
| `web/src/screens/{Timeline,Waiting,Add,Home,Settings,Record,Chat}.tsx`, `web/src/parts/{Marks,SourcePanel,Deck}.tsx`, `states.ts`, `api.ts` | screens | window stories |

**Delete:** nothing. **Unchanged but affected:** `src/graph/` (no table change; edges written through it), `src/import-gigradar.ts` and `src/switch.ts` (their `proposed` rows are read as "gigradar"), `src/public-copy.ts`, `src/interview/session.ts` (must not throw on a tie row), `src/added.ts`.

## 5. Risk registry

| # | Risk | Sev | Lik | Mitigation | Owner |
| --- | --- | --- | --- | --- | --- |
| R1 | A reader is missed and tells a waiting, taken-in or held tie as fact | high | med | two functions, door × state matrix, marker test | rt-51, rt-53 |
| R2 | The upgrade damages the only copy | high | low | content compare, room, flush, stops, way back | rt-40, rt-43 |
| R3 | A private paper is sent to the online model | high | med | hold by words before any read, the list, both gates | rt-54 |
| R4 | A frozen table is wrong when its code comes | high | med | store function and test with each table; review before (b) | rt-40 |
| R5 | Release (b) is large and late | med | high | data stories do not wait for screens; (a) goes first | planner |
| R6 | Branch and 210 conflict in the same files | med | high | 210 first; rt-27 rebased by its builder; planner checks | rt-27 |
| R7 | Early ties rest on one source; the timeline looks unsure | med | high | one yes per job; `wide` shows its count | rt-63, rt-66 |
| R8 | One yes carries a wrong tie in | med | med | one-source said on the line; untick; undo | rt-18 |
| R9 | `src/record.ts` queue stalls five stories | med | med | fixed order; split "store" and "decide" past 800 lines | planner |
| R10 | A pass freezes the app | med | med | group once, small transactions, timed test | rt-56, rt-66 |
| R11 | The 0.5 family figure joins different papers | med | med | test both sides; a question more, never a false fact | rt-62 |
| R12 | The fetcher loosened too far | med | low | same host, counted requests, inside-redirect test | rt-69 |
| R13 | Unreleased Mnemosyne, unsigned binaries, port 0 | med | high | slice 3 slips alone; rt-89 first | planner |
| R14 | A rewrite changes meaning past its checks | med | med | per paragraph checks, plain one press away, blind cards | rt-98 |

**R1.** Today edges are read in at least seven places and only one drops a held edge (`bears`, `src/twin.ts:571`). The mitigation is not a list of places but a rule for reviewers: a pull request that reads `career_edges` or `listCareerEdges` calls `edgeShown` or says why not, and adds its row to the matrix.

**R2.** The old file is never changed in place, and that stays. What is new is that a step now writes rows, so counts prove little; the content compare and the planned additions are the proof. The live step (rt-61) starts with a backup that is restored once before the upgrade.

**R3.** Code finds most, not all. The list shown before reading is the second guard, and it is the owner's. A held paper in doubt costs one press; a sent one cannot be taken back.

**R4.** Freezing is the price of one breaking release. The two tables used late (`auto_undone`, `question_answers`) are keyed by a print and a kind, with choices in JSON, so most later needs fit without a column.

## 6. Dependency map

```mermaid
graph TD
  accTitle: Dependency Map
  accDescr: Internal and external dependencies for this plan, from the four pull requests through slice 1 releases to slice 2, the layers and the voice.
  P210[PR 210 holds] --> A[V0 release a]
  P208[PR 208] --> A
  P211[PR 211] --> A
  P4798[PANT-4798] --> A
  A --> R27[rt-27 format 9, shut]
  R27 --> V1[V1 format 10]
  V1 --> V2[V2 one tie]
  BA[Briefs A and B] -.screens.-> V2
  V2 --> V3[V3 readers]
  V1 --> V4[V4 held papers]
  V2 --> V4
  BI[Brief I] -.screens.-> V4
  V3 --> V5[V5 release b]
  V4 --> V5
  V5 --> V6[V6 distinct sources] --> V7[V7 release c]
  V7 --> V8[V8 passes]
  V7 --> V9[V9 other sources]
  V8 --> V10[V10 release d]
  V9 --> V10
  V10 --> S2[V11 to V14 slice 2]
  V15[V15 llama-server packed] --> V17[V17 own layers]
  V4 --> V16[V16 passages] --> V17
  MN[PANT-4799 tagged Mnemosyne] --> V17
  MAC[A Mac] --> V15
  V15 --> V18[V18 voice file] --> V19[V19 replies]
  CL[The owner's Claude plan] -.limit.-> V10
```

**External:** `llama-server` and llama.cpp's converter (pinned); one small embedding model with a licence that fits MIT; Mnemosyne at a tagged release (without it the instance waits, packing and passages do not); the owner's model (without it reading stops and says why; everything else works).

**Internal:** the six queued files of the vertical plan, section 3.

**Blocking questions:** none blocks the start. rt-44 and rt-55 wait for brief I; rt-69's list of limits is complete as written.

## 7. Elicitation: stress-testing this plan

### Why won't this work?

**A reader nobody listed.**
Failure: a taken-in or held tie is told as the owner's fact somewhere we did not look.
Trigger: edges are read by many small queries, some of them written after this outline.
Impact: a neighbour or a resume says what the owner never said, which breaks the one rule of the product.
Signal: the marker word turns up in a new place, or a review finds a query on `career_edges` with no `edgeShown`.
Our answer: rt-51 makes two functions, rt-53 tests each door against each state, and the marker test is the place every later story must add to. We believe the list is complete for today's code, and not for tomorrow's, so the review rule of R1 goes into each story's criteria.

**The model ties badly, or two papers seldom agree.**
Failure: the timeline is full of `?`, or nearly empty.
Trigger: resumes versions count as one source, and many early jobs appear in one paper only.
Impact: the owner opens the app after (d) and sees much that is unsure; O1 and O10 feel unmet.
Signal: after rt-61's few papers, the share of dated jobs with at least one tie.
Our answer: unsure is the honest state, one yes per job clears it, and `wide` says how much more it would take. If ties are wrong rather than unsure, the heading rule and the prompt are tuned on made-up papers built to look like the failure, before (c).

**The tables freeze before their code.**
Failure: rt-64 or rt-67 needs a column that does not exist.
Trigger: a case in the conflict table or in undo that nobody thought through.
Impact: format 11, a second breaking release, against D65.
Signal: the story writer of rt-64 cannot express an answer in `choice`.
Our answer: each table ships with its store function and a test that writes every case of its consumers. Before (b) the planner re-reads rt-64 and rt-67 against the tables; until then the upgrade may still change.

**The branch does not rebase.**
Failure: rt-27 is late or lands broken after 210.
Trigger: it changes 28 files, among them `record.ts`, `owner.ts` and `career-cards.ts`, and brings its own `recording-hold.ts`.
Impact: V1 cannot start, so all of slice 1 waits.
Signal: the builder's first rebase onto 210.
Our answer: rt-27 starts its changes now against 210's branch. If it still fails, the engine is cut to a stub with its tables and shut doors, and the rest moves into rt-66.

**Holding by words misses a paper.**
Failure: a health or legal paper is read.
Trigger: a plain name and words outside the lists, or another language.
Impact: private words reach an online model; this cannot be undone.
Signal: in rt-61, the owner reads the list before reading and finds one.
Our answer: unsure is held, the list is shown before anything is sent, and the live step has the owner look before the first read. We do not claim the check is complete.

### What assumptions are we making?

| Assumption | Mark | Note |
| --- | --- | --- |
| Edge evidence already opens and lists | VERIFIED | architect §1; `open`, `listEvidence` |
| `career_edges` needs no change | VERIFIED | relations exist, `src/graph/schema.ts` |
| A second employer edge drops dates | VERIFIED | probed, `src/graph/store.ts:208-228`; avoided |
| A tailored resume keeps 0.73 of its five-word runs | VERIFIED | probed on made-up papers |
| 210 lands in roughly its present shape | ASSUMED | open, not a draft; rt-45 is small if it changes |
| A model can follow a second list of ties | ASSUMED | same shape as facts |
| Card grouping once per card meets 1 s | ASSUMED | 1.8 s today at 30,000 with repeated work |
| Two distinct papers agree often enough | RISKY | if not, `wide` or the card carries slice 1; the default could not be reconsidered without the owner |
| Words find private papers | RISKY | if not, reading would have to start from a ticked list, a change to C's screen |
| `llama-server` takes port 0; unsigned Mac build can start it | RISKY | if not, a port search, and D10's fetch-once road |

### What is the simplest version?

**Must have:** employer edges, the tie, `stateOf` and `edgeShown`, spans and the group on the timeline, paper holds, the reading that asks, the job card. Without any of these O1 and O2 are not met safely.

**Should have:** distinct sources and passes (O10, O12), the other sources (O7), reading in the server (D7). Each makes the first version much less work for the owner.

**Could cut:** the website list (the owner can add pages one by one today), judging by cards, Record's columns, search by meaning, the voice. We lose O6, O9, O14 for a time and nothing that was promised for the test after (d).

### What will we wish we had thought of?

**Two spellings of one technology** are two rows until slice 2. It will look broken. We accept it because joining is its own feature and a release note says so.

**A project belongs to an employer, not a role.** Two roles at one firm share their projects. Deferred: the dates usually separate them.

**Undo of an upgrade after weeks** loses weeks. The button says what is lost; a merge back is not offered and would be a project of its own.

**A second device open during an upgrade** will see errors until reloaded. Acceptable for one owner.

**Papers added after the reading** are read one by one unless "Read my papers" is pressed again. That press is cheap, since read papers are passed over.

**Reading again with a later reader** is prepared by the version in the mark and not built.

### Where are we over-engineering?

`piece_copy` could be avoided by referring to the original piece instead of copying. It stays: an edge needs its own evidence row for forget and count, and the table is two columns (D50).

`print_sources` exists only so a one-way print can be forgotten. It is small and the alternative stores names.

The ten held states walked per story look heavy; they are one list in one test, and each story adds one line.

`page-list.json` and `reading.json` could be tables. As files they need no format and no freeze.

The guard process for `llama-server` has one consumer. It stays because an orphan holding the port and memory is what the owner would notice.

Not built, on purpose: a `rel` field, gathered sources on a tie row, a conflicts page, a span cache, a source table.

## 8. Decision points for sign-off

### Already locked (affirm as a group)

D1-D70: the tie and its states; releases (a) to (d) with one breaking release; holds before reading; passes shut until their screen, then on at `careful`; every undisputed line ticked; GigRadar loses nothing; voice after the packed server and the GGUF step; MIT, no NVIDIA packages, nothing to install; made-up data only.

### Open, with defaults (no D covers them)

1. ★ **What counts as another person's paper.** Default: held when the head of the paper names a person and none of the owner's names, or `looksPrivate` hits; anything unsure is held (rt-54). Override to hold only the three word lists.
2. **One yes on a card of more than 100 lines.** Default: the screen sends it in several requests, ends first; each tie goes with its ends in one transaction. Override to raise the cap.
3. **`reading.json` and `page-list.json` in backups.** Default: left out, as `meaning-sent.json` is; a restore starts the reading anew and passes over what was read. Override to keep them.
4. **Route and file names** of 2.0, in place of the taken ones. Default: as written. Override with other names before rt-44.
5. **Free room before an upgrade.** Default: three times the file†. Override with another factor.

Net: affirm the locked group, accept the defaults, weigh in on item 1.
