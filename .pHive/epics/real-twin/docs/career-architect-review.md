# Architect review: the career is in the twin

31 December 2026. Reviews [career-design-discussion](career-design-discussion.md) against the code of this worktree and the first commit of `origin/pant-4792-auto-accept` (c9b093b, format 9). "Probed" = run on made-up data in memory. No real twin was opened. D1-D18 are not reopened.

**In short.** The relation as its own claim is right. It should be smaller than drafted: no `rel` field, no gathering of sources in one row, no `under` for an employer, no `backs` to work. Eight things must be settled before stories are cut:

1. PANT-4792's log can only point at a fact (`auto_accepts.node_id NOT NULL`). Change it now, before it merges.
2. The draft's slice 1 leaves the timeline as it is (sections "What each release lets the owner see", question 2). D15 says slice 1 shows the years. `spans` moves to slice 1.
3. Even with spans, the timeline would not show an early platform: it picks its five rows by how often a thing was *talked about* (`Timeline.tsx:188`, `connections.ts:320`).
4. An edge has no "you have not checked this" mark where chat, neighbours and resumes read it (§1, readers).
5. `under` project→employer would change which project a project is (`suggestion-identity.ts:69,82`).
6. Taking back a yes that made a fact leaves its edges' evidence behind (probed: 1 orphan row).
7. A second employer edge on a role removes its written dates (`store.ts:208-228`; probed: `2009-03` became null).
8. 80% containment misses a normally tailored resume (probed: 0.73).

## 1. Is `do: "link"` the smallest sound shape?

**Yes, as a claim of its own.** Compared with:

| Shape | Cost | Why not |
| --- | --- | --- |
| **A. `uses: [names]` on the role or project** (cheapest I can defend; `skills` on a certificate already works so, `record.ts:52,726`) | no new `do`; about 5 places | one yes for all names; no "not this one"; one passage for twenty technologies; agreement cannot be counted per pair, so O10 and O11 fail for relations |
| **B. `usedAt` on the skill** | 1 field | two jobs in one paper share a fingerprint (`record.ts:139`); a yes to the skill hides the relation (`:355`) |
| **C. nothing stored: same section of one paper, worked out on read** | no format | no yes, no no, no undo; a guess shown as a finding |
| **D. `link`** | format 10; the list below | chosen |

**Make D smaller:**

- **Drop `rel`.** The two kinds decide the relation, so a model cannot send a wrong pair. One table, `RELATION_OF`:

| Near → far | Edge written (from, relation, to) |
| --- | --- |
| skill, concept, methodology → role, project, client, employer | work `uses_skill` skill; for a **client**: skill `practiced_in` client, because `schema.ts:40` does not list client for `uses_skill` |
| client → employer | client `client_of` employer |
| project → client | project `part_of` client |
| skill → certification | skill `evidenced_by` certification |

- **No link from project, role or outcome to employer.** The change already has `employer`. `acceptOne` writes that edge itself (step 3). Two ways to say one thing would disagree, and `factIdentities` takes *every* `part_of`/`role_at` edge to an employer as a scope.
- **Keep `link` out of `ChangeSchema`.** That schema is also what a neighbour may send (`mcp.ts:159`) and what `LinesInput` takes (`server.ts:1139`). Put `LinkSchema` in `KeptChangeSchema` and `NewKeptChangeSchema` only. `EditedChangeSchema` then refuses to edit a link, for free. "At the end of the union" is needed only because `KeptChangeSchema.options[4]` must stay `facet` (`record.ts:81`): put it after `facet`.
- **One row per paper and pair**, as any other suggestion. The card line gathers them, as it does for facts (`career-cards.ts:276-287`), and PANT-4792 already logs a list of `suggestion_ids`. The certificate machinery (`regroupCertificates`, 50 lines) exists because certificate identity is loose; links do not need it. Forgetting one paper then drops one row, and `retainedSuggestions` never meets a link.

**What must know it, in the order to build.** *S* = silently wrong today if left out, *T* = the type checker stops you.

| # | Where | What |
| --- | --- | --- |
| 1 | `home.ts:18`, `upgrade.ts:24` | format 10 (§3) |
| 2 | new `src/links.ts` | `LinkSchema`, `RELATION_OF`, `linkKey`, `sameLink`, `endOnFile`, `liveEdge` |
| 3 | `record.ts:59,81` schemas; `:534` `said` *T* | add it |
| 4 | `record.ts:133,147` `fingerprint`, `askedBefore` *S* | value is null for an unknown `do`; both must branch first |
| 5 | `record.ts:278` *S* | refuses anything of kind `certification` that is not a fact; harmless while a certificate is always the far end. Keep it so |
| 6 | `record.ts:289`, `suggestion-refusals.ts:17,58` *S* | §2, "No" |
| 7 | `record.ts:628` `acceptOne` | branch at the top, beside `facet` (`:631`); else it upserts the near end as a confirmed fact |
| 8 | `record.ts:1010` `takeBack` *S* | §2, "Undo" |
| 9 | `forget-twin.ts:143` *S* | `losesYes` is for nodes only; an edge that keeps a paper but loses the owner's evidence must drop to `proposed` |
| 10 | `owner.ts:429-431,549` wording, `nameKey` *S* | shows only "Ruby" today |
| 11 | `owner.ts:438` `countWaiting`; `listWaiting:464` *S* | thousands of links would become the owner's to-do count. Leave links out of both; the card shows them |
| 12 | `review.ts:101-131,316-322` *S* | a skill link would be asked as a **level** question and sent back as `do: "level"`. Skip links |
| 13 | `career-cards.ts:18,137-153` *S* | links are skipped quietly; add them as sub-lines of their far end |
| 14 | `material/suggest.ts:52,75,120,239` | prompt, `FromDocument`, `readAnswer`, `asWritten` |
| 15 | `interview/session.ts:488`, `sides.ts:85` | parse only; test that they do not throw |
| 16 | `web/src/api.ts:268`, `Waiting.tsx:341-395,588-643` | not reached if 11 holds; add the type |

**Readers of edges** (no change to parse, but the new edges reach them):

| Reader | Effect | Do |
| --- | --- | --- |
| `model/for-model.ts:141-145` | tells the model "Linked: … uses …" and never says it is unconfirmed | add "taken in automatically, not checked" or "not confirmed" |
| `skills.ts:75-85` | tells a connected program `how: "job"` from any edge | only confirmed edges, or a mark |
| `twin.ts:436-475` `resumeFacts` | an unchecked edge puts a job in a resume | give `confirmed` on each edge; an automatic one does not widen `work` |
| `owner.ts:150-157` years | reads `uses_skill` from a dated project with no look at confirmation. So links **do** change "years", against the draft's claim | leave out edges the log holds as automatic; correct the draft's sentence |
| `connections.ts:357-362,442-469` map | each skill↔role edge is a reason, and every linked theme joins the pair count | carry `confirmation`; time it at 5,000 edges |
| `for-others.ts:294`, `sides.ts:118-124` | already follow edge evidence, and both ends' marks | test only |
| `linked-certificates.ts:17` | needs both confirmed | right as it is |
| `interview/session.ts:52`, `interviewer.ts:409` | fewer gaps asked about | test only |
| `open`, `openSource`, `listEvidence` (`twin.ts:153,158`; `owner.ts:221,241`) | edge evidence opens and lists today | the draft's "not verified" is settled by reading; one test |
| `find_index` | `indexFacts` (`import-gigradar.ts:69`) indexes edge evidence, `reindex` (`record.ts:521`) does not | `acceptLink` adds its rows, `takeBack` removes them |

## 2. The first thin path

**One case:** a made-up resume says "At Bramblewick Cycles, built the order tool in Ruby". The skill and the role are on file with a yes; the role has dates. Result: Ruby stands on the timeline in the years of that role, "from your time at Bramblewick Cycles". No model (the test hands in the link), no card, no automatic round.

**`src/links.ts`**

```ts
const End = z.object({ kind, name, employer: name.optional(), from: date.optional() }).strict();
export const LinkSchema = z.object({ do: z.literal("link"), kind, name,
  employer: name.optional(), to: End }).strict();   // kind/name/employer = the near end
export type Link = z.infer<typeof LinkSchema>;

RELATION_OF(nearKind, farKind): { relation, workFirst: boolean } | null   // null: refused
linkKey(l): string            // names only, no database: [relation, near id, far id], ids by suggestionIdentity()
endOnFile(db, end, facts): FactRow | "none" | "several"
liveEdge(db, near, far): EdgeRow | null
sameLink(a, b, facts): boolean
```

- `endOnFile` builds `{ do: "fact", kind, name, employer, from }` and asks `factMatches` (`suggestion-identity.ts:120`). One `sure` wins. Else one `maybe` wins: an only role with that title at that employer is meant even if the paper gives no start. When the end names an employer and the fact has none, it is no match. Two or more: `"several"`; the link waits and says "which stay?".
- `liveEdge` looks for **every** equal relation in both directions (`uses_skill` and `practiced_in`), withdrawn ones too, and returns the oldest. This is how an imported edge is reused and not doubled.

**`suggestIn`** (`record.ts:273`). Straight after the parse and the empty-passage check, before the certificate rule at `:278`: `if (change.do === "link") return suggestLink(...)`. It

1. refuses when `RELATION_OF` is null or both ends are the same;
2. returns `seen` when `refusedLink(...)`;
3. runs the passage checks of `:291-313` (move them into one function, `passageHolds`, and call it from both);
4. inserts one row in `suggestions`: `from_source`, `what`, `passage`, `place`, `fingerprint`, `made_at`; `sources` stays `[]`; `ON CONFLICT (fingerprint) DO NOTHING`.

**Fingerprint:** `sha256(JSON.stringify([source.trim(), "link", linkKey(change)]))`. `readDocument` calls it with the bare document link (`suggest.ts:330`), so the same pair on two lines of one paper is one row, and two jobs stay two. `askedBefore` returns early for a link: it has no older form.

**`acceptLink(db, row, link, now, by = "owner")`**, called from `acceptOne` before line 636, inside the transaction and lock of `write()` (`record.ts:204`):

```
near = endOnFile(link), far = endOnFile(link.to)
none / several / withdrawn      -> DecisionError("decided", "<name> is not on file yet" | "Which stay ...?")
was = liveEdge(near, far)       -> full row or null
by auto and was?.invalidated_at -> DecisionError (only the owner brings a withdrawn edge back)
edge = was ?? linkCareerNodes({ from, to, relation, confirmationState: "proposed" })
by owner: UPDATE career_edges SET invalidated_at = NULL, confirmation_state = 'owner_confirmed',
          updated_at = now WHERE id = edge.id        -- the graph never clears a withdrawal (probed)
marked = evidence rows on edge:<id> before (id, owner_confirmed, stance)
for source of sourcesOf(row), not sourceHeld(source):   -- origin/fix/career-cards-after-review
   addCareerEvidence({ edgeId }, { sourceKind: sourceKindOf(...), source, passage,
                                   ownerConfirmed: by === "owner" })
by owner: addCareerEvidence({ edgeId }, { sourceKind: "owner", source: "sosia:suggestion/<row.id>",
          passage: "The owner said it on <day>: Ruby, used as <role> at <employer>.", stance: "affirms" })
holdEvidence(db, added); index the added, not held rows in find_index
UPDATE suggestions SET state='yes', decided_at, accepted_by = by, undo = <below> WHERE id
return { id, link: "sosia:fact/<far id>" }
```

It writes no `owner_yes` and touches neither node. `career_edges.valid_from/valid_to` stay null: the time is the work's, and is read from it.

**Undo record**, in `suggestions.undo`:

```json
{ "seq": 41, "change": { "do": "link" }, "setAside": [],
  "edge": { "id": 7, "was": null, "fromId": 3, "toId": 9, "added": [51, 52], "marked": [] } }
```

`was` is the whole edge row, or null when the yes made it. **There is no `nodeId`** (make it optional in `Undo`). With one, the guard at `record.ts:1017` would stop the owner from taking back "Ruby" because of a later link, and `openSource` (`owner.ts:600`) would show link rows as a fact's context.

**`takeBack` of a link:** refuse when a later yes (`seq`) has the same `undo.edge.id`; delete `added` from `career_evidence`, `held_evidence`, `piece_origin`, `find_index`; restore `marked`; `was === null` → `removeCareerEdge`, else put the row's columns back; `waitAgain`.

**`takeBack` of a fact that the yes had made** (`undo.node === null`): first take back every link yes whose `fromId` or `toId` is this fact, newest `seq` first, in the same transaction. They wait again. "Take back those thirty first" is no answer to give an owner. Then delete the evidence of any other edge of the node *before* `DELETE FROM career_nodes` (`:1070`): the cascade takes the edge and leaves its evidence (probed), and `brokenLinks` then reports it (`switch.ts:57`).

**No.** `recordRefusal` for a link stores `{ refusal: { link: true } }`; the pair is in `what`. The key is `sameLink`, worked out against today's facts and not stored, because an end can be named before it is on file. `refusedLink(link, index)` is true when

- a refused link is the same pair, from **any** source. A missing start covers only when there is one such stay on file;
- the near or the far end is itself refused: `refusedAcross` for `{ do: "fact", … }` of that end;
- the edge on file is withdrawn.

Links must not go into `refusalIndex().found`: `reach` would point them at the skill (`suggestion-refusals.ts:18`). Keep a second list, `links`. A no to a link never touches either end.

**Forget.** The row goes (`forget-twin.ts:87-94`), with its `sosia:suggestion/<id>` evidence and the paper's; an edge left empty goes (`:121`). New: `weakerEdges`, as step 9 of §1. A waiting link from another paper keeps its names, because that paper says them itself: the draft's rule about this is not needed.

**Timeline.** `spans(db)` for roles only, `GET /api/spans`, one more row group in `Timeline.tsx`.

**Done when** one table test compares *every* table before and after: suggest → yes → take back; suggest → no → same pair from a second paper is `seen`, another job is `added`; yes → forget the paper; yes to a role made by a yes → yes to a link → take back the role → no orphan evidence. A twin with an old `practiced_in` edge gets no second edge. Playwright: Ruby in 2009-2011, not at the talk's year.

**Then widen:** (a) the prompt and the check that the far end is in the passage or the heading above, (b) card sub-lines, ends before links in one transaction, (c) automatic rounds, (d) the other pairs. The draft's "each accept tries the waiting links again" must go: a link nobody said yes to may not come in because its end did. In a card it is ticked with its ends; in automatic mode the next round takes it.

## 3. Format 10

**Steps**, after PANT-4792's `UPGRADE_STEPS[8]`. `UPGRADE_STEPS[9]`:

1. **Not an own twin: do nothing and return.** A mirror is compared row by row with GigRadar's file before the switch (`switch.ts:97`, "rows differ; import again first"); one added edge stops it.
2. **Plan first, write after.** For each live role, project and outcome with `suggestionEmployer`:
   - it has any live `role_at`/`part_of` edge to an employer → skip. Never add a second (point 7 above). If edge and attribute disagree, count it for the report;
   - find the employer by `suggestionEmployerId`, then by `employerKeys`. A withdrawn one → skip and count;
   - none on file → one new employer, `proposed`, once per name key.
3. **Write.** Edge `role_at` or `part_of` for role and project; `achieved` runs from project or role to outcome (`schema.ts:43`), so an outcome takes `part_of` as `moveEmployer` does today (`record.ts:598`). State: `owner_confirmed` when `accepted_by = 'owner'`, `proposed` when `auto`.
4. **Evidence.** Copy the source passages and the "owner said it" row from the yeses of that fact whose `change.employer` is this employer. Choose by the change, not by looking for the name in the passage: it often stands in a heading. A new employer gets the same passages, so it can be forgotten.
5. **Undo.** Append `{ "id": <edge> }` to `undo.employerEdges` of the yes that named the employer. `takeBack` already deletes such an edge (`record.ts:1050`); add its evidence.
6. `holdEvidence(db, <new ids>)`, `piece_origin` for rows from GigRadar, index rows.

**From then on** `acceptOne` does steps 3 and 4 for each new yes. `moveEmployer` returns early when there was no old edge (`:597`), so an employer typed in an edit makes none today: fix it there. **Keep reading the attribute** when there is no edge. The code already prefers edges (`suggestion-identity.ts:82`); taking the fallback away splits every skipped fact from its suggestions.

**Row counts.** `upgradeTwin` fails when a table differs from what the step declares (`upgrade.ts:176`). Declared: `career_edges` +E, `career_nodes` +N, `career_evidence` +(edge copies + employer copies), `held_evidence` +H, `piece_origin` +P; `suggestions`, `owner_yes`, `documents` +0. Return the **planned** numbers, not a count taken after writing, or the check checks nothing. Evidence is unique by (target, source, passage): plan with a set.

**LinkedIn roles: take the rewrite out of the upgrade.** Renaming confirmed facts, their keys, and the names in waiting rows and undo records is the riskiest part, and nothing needs it. Give matching one rule instead: a role with no employer, whose name key equals the key of "`title` at `employer`" of the incoming change, is `sure`. It composes a name and does not parse one, so the rule at `suggestion-identity.ts:1` holds. The next suggestion with an employer then attaches and brings the edge.

**An older app** refuses the file: "written by a newer Sosia" (`home.ts:89`). That is also why `link` needs a format: `KeptChangeSchema.parse` throws in `listWaiting` and `groupLines` on one unknown row. A second installed copy, and a running `sosia mcp` of the old version, stop answering until they are updated; say so in the release note. The way back is `twin.db.before-format-9-…`, which lacks everything written since.

**A twin switched from another program, with edges in either direction:**

| Case | Goes wrong | Rule |
| --- | --- | --- |
| skill `practiced_in` role exists, link writes role `uses_skill` skill | two edges, two reasons on the map, one yes on one of them | reuse through `liveEdge` |
| both directions exist | same | use the older; show pairs, not edges; delete none |
| role has an imported employer, attribute names another | second employer, dates lost | skip and report |
| project is `part_of` a client only | looks tied, has no employer | still add the employer edge |
| imported edge without evidence | cannot be forgotten by paper; looks unproved | stays; "from GigRadar" by `piece_origin` |
| imported edge is `owner_confirmed`, copied | counted as said here | `piece_origin.said_yes` already tells (`switch.ts:264`) |
| way back still open | `switchBack` names each added edge as written since (`switch.ts:376-399`) | right, but say in the list that the upgrade made them |

Do not turn imported edges round in the upgrade.

## 4. `spans`

`spans(db): Map<skillId, Span[]>`, `Span = { from, to: string | null, end: "known" | "ongoing" | "unknown", basis: "project" | "client" | "job", via: factLink, viaName, edge, confirmed, automatic, quiet }`. It reads dates through `getCareerNodes`, so written dates count. Dates stay as written, with their precision.

| Case | Rule |
| --- | --- |
| Which work wins | dated project, then dated client, then role, then employer. A skill tied to a project *and* its job shows the project; the job is in "via" |
| Role dates | the role's own. It never borrows the employer's |
| End `ongoing` | runs to today |
| End `unknown` | drawn in its start period only, open edge, "the end is not on file". Today's bars run to the right edge (`Timeline.tsx:493`); for a skill of an early job that would claim twenty years |
| Only an end, no start | not drawn; listed "until 2011" |
| Employer, no role named | join its dated roles that touch or overlap. One block: that is the time. Two or more: listed, not drawn. No dated role: the employer's own dates |
| Several stays, role named | that role's stay. Title fits two stays: the link waits (§2) |
| Project inside a job, no dates | quiet, "some time at …", over the one block of its employer; else listed. Never from the client's other projects |
| Year only | the whole year at both ends. In months and days it is drawn only where `known >= win.needs`, as today (`Timeline.tsx:386`) |
| Two spans of one skill | separate, one per work; the screen may join what touches, the data does not. A gap stays a gap |
| Dates in conflict | use the date on file and carry `conflict: true`. Nothing on file: not drawn, and the conflict is the question |
| Held | an edge with evidence that is all held is left out and counted, as `bears` does (`twin.ts:566-571`). An edge with none stays |
| Set aside, denied | evidence set aside does not count; an edge with nothing else left is out |
| Withdrawn edge, skill or work | out, no count |
| Automatic or proposed | `confirmed: false`; drawn with the mark |
| A link that still waits | from a second function, `waitingSpans`, only when both ends are on file. Never merged into `spans`, so no other reader takes it for a fact |
| Certificate | a point on its own row, not a span |

It writes nothing, and `years`, level and freshness do not read it.

**`connections.ts`:** `gather`, `momentsOf` and `themes` stay as they are: `hardly-shown.ts:315` and MCP read them, and a span is not a moment. Only the edge reasons at `:442-469` see links. **`Timeline.tsx`:** (1) load `/api/spans` with the rest (`:186`); (2) choose rows by it (`:188`): skills with spans first, those from the earliest work always in, then by length, and "show all"; `SHOWN = 5` by talk count hides exactly O1 and O2; (3) add span years to `span` (`:300`); (4) draw the band under "What you did", talk dots stay under "What came up", thinner; (5) the same in `PeriodList` (`:634`) and the table (`:583`), or the phone shows nothing new; (6) one sentence of undated names (`:347`) becomes a folded list.

## 5. Distinct sources by near-identical text

**Cost, measured** on this machine under load: 600 invented papers of 900 words, 5-word runs as 32-bit hashes, all pairs through an inverted index: 83 ms + 188 ms. It is not a cost question.

**The number is.** One changed word breaks five runs. Two versions of a 900-word paper with 30 changed words each kept **0.73**. At 80% they would "agree" with one another. Start at **0.5 of the shorter**, tune on made-up tailored resumes, and test the other side: two papers by the owner about one job, freshly written. Rules: under 40 runs only exact equality counts; families are connected components; it applies to papers and pages, and recordings stay as they are. An independent paper that quotes half of another becomes one source: a question more, never a false fact.

**Where kept: nowhere on disk.** Hold it in the process, keyed by the twin's id and a print of all document hashes; build on first use. A table would need every way in to fill it (`addDocumentIn`, `addFileIn`, `addCommit`, load, feed), and `forget` to clean it. `reader()` in `career-cards.ts:79` is made anew for each request, so the memo must stand outside it.

**What it changes on screens:** card counts fall, and lines lose their tick (`career-cards.ts:317`). The line's `key` does not hold the count (`:281-285`), so an answer to an older showing is still taken: put the count in the key. "Strong" needs 3 sources (`connections.ts:75`) and uses its own identity (`:159`): move `gather`, `hardly-shown.ts:370` and cards to the one function **together**, or two screens give two numbers. Fewer things are "Strong" afterwards; the release note says why. What was taken in automatically stays, with its logged count; list it as "rests on one source now", and raise `rule_version`.

**Use it for reading too.** Read the longest paper of each family first and show the rest as "n close versions, not read", with a button. They cannot add agreement, and this may save most of the questions to the owner's model. `toRead` (`read-all.ts:49`) already passes over exact copies.

## 6. Slice 3: the processes

**Who starts.** Only the app's server (`sosia app`), after it is ready and only on an own twin that is not the demo. New `src/layers/run.ts`. `sosia mcp` and the CLI connect and never start. Order: `llama-server`, then Mnemosyne with that address, then sync in the background.

**Files:** `<home>/layers/` holds `instance/` (Mnemosyne's home), `run.json` (0600: pids, start times, program paths, addresses, an id made at first build) and two token files, new at each start. Do not reuse `meaning.json`: it is the owner's own setting for an instance they run, and it goes into backups. `meaningFor` looks at `run.json` first. The sent list moves into `layers/` and is keyed by the id, which ends "send all again at every start" (`readSent`).

**Ports.** Mnemosyne: `--port 0` and `instance.json`. `llama-server`: whether it takes port 0 and says which it got is **not verified**; else ask for a free port, start, check `/health`, try again up to three times. Both on 127.0.0.1. `llama-server` also gets a key from a file: any local program could otherwise use it.

**Environment:** pass a short allowed list, never `...process.env`. Mnemosyne reads `PANTHEON_API_URL` (`pantheon-client.mjs:61`) and `OPENAI_API_KEY` (`embedded/config.mjs:194`) and would use them.

**Trust.** `localEmbedder` (`meaning.ts:127`) keeps refusing `openai:*`, except for a client made from `run.json` whose answer carries the id. Timeouts: 2 s for a lookup, 120 s for a save of 32 pieces.

**End of life.** Today's guard reaches the server only (`lib.rs:194-211`, `parent.ts`). Mnemosyne gets its own parent watch (below). `llama-server` is not ours: start it through a small guard, the bundled Node running `src/layers/guard.ts`, which uses `exitWithParent` and stops its child. SIGTERM, 3 s, SIGKILL, and all of it inside the shell's own grace of 5 s. Stop both before an update, a restore, a change of twin folder, and a forget.

**Crash.** Restart after 1, 5 and 30 s; a fourth time in ten minutes → "off", with the reason in Settings. Words answer throughout.

**Orphan.** On start, read `run.json`. Stop a pid only when it is alive, its start time is the kept one **and** its command line names our program and this `layers/` folder. A bare pid is no proof. Not ours but the folder is taken: leave it, use a new `instance-<n>/`, say so.

**Forget and hold.** (1) write `layers/REBUILD`; (2) stop both; (3) delete `instance/` and the sent list, and check they are gone; (4) forget in `twin.db`; (5) start and index again. A start that finds `REBUILD` begins at 2. If 3 fails, forget says so and does not claim success. `POST /forget` alone leaves words in the WAL (findings §2.4). A piece held later goes the same way, once, when the app is idle.

**Backup.** `layers` into `LEFT_OUT` and `TOP_LEFT_OUT` (`backup.ts:43,71`) and into the "there" filter of a restore (`:548`); stop the processes before the swap.

**Pin and pack.** Not an npm git dependency: `copyDependencies` (`package-check.ts:124`) would bring tsx, esbuild and the MCP SDK. Instead `vendor/mnemosyne.json` = `{ repo, tag, commit, files, sha256 }`; the package script fetches, checks and stages `src/`, `bin/*.mjs`, `package.json` and LICENSE under `resources/server/vendor/mnemosyne`. `better-sqlite3` becomes Sosia's own pinned dependency, so the lock file and `check-licences` see it, and `require` finds it one folder up. `runsHere` looks at a package's lists, not at single files: add a filter for foreign prebuilds inside it. `llama-server` and the model go the same way, with licence and checksum; `check-licences` must read `vendor/*.json`. Try Mac signing of the two binaries in the first story, not the last: it decides between D10's two roads.

**What must change in Mnemosyne** (own repo, own tickets, first): (1) a **tagged release** with the layer file, `/lookup`, `/forget` and save by link; these are only on `dev`. (2) `MNEMOSYNE_PARENT_PID`: stop when it is gone, as `parent.ts` does; a wrapper that imports `server.mjs` starts nothing, because of `isDirectRun()`. (3) `secure_delete` and `wal_checkpoint(TRUNCATE)` after a forget. (4) `/health` gives the instance id. (5) `min_score` per instance, for the small model. Not needed: `status` by default; Sosia sends it.

## 7. What is missed, what to cut

**Missed**

1. **PANT-4792 now:** `auto_accepts.node_id INTEGER NOT NULL` → `target TEXT NOT NULL` (`node:12`, `edge:7`), as `career_evidence.target`. The ticket asks that another kind of line needs no new table. `forget` must reach `line_name` and `employer` in both `auto_accepts` and `auto_ratings`.
2. **Cost of an answer.** `answerIn` groups everything again for each line (`career-cards.ts:377`), and `suggestIn` without a `batch` rebuilds all identities per item (`record.ts:277`), which is how `readDocument` calls it (`suggest.ts:338`). With links there may be ten times as many rows. Pass a batch, and give a round one grouping per write that it corrects. Test: 30,000 waiting rows.
3. **A project is tied to an employer, not to a role.** Two roles at one firm: "projects of this job" can only be answered per firm, or by dates. Say so on screen; add no pair for it now.
4. **The heading rule needs code**, not a prompt: `partsOf` cuts at 12,000 characters and knows no headings (`suggest.ts:166`). Define "heading above": the nearest earlier line that names an employer or role found in this paper, with no other such line between.
5. **30 items per part** (`MAX_PER_PART`), and `readAnswer` drops the rest quietly (`:108`). Ask for links in a second list, `links`, with a cap of 60.
6. **D6:** `forget` clears the mark by its key (`forget-twin.ts:210`): put the version in the value, not in the key.

**Cut, or move**

| In the draft | Why not needed for O1-O16 | Instead |
| --- | --- | --- |
| `rel` | follows from the kinds | `RELATION_OF` |
| links gathered with `sources` | the card gathers | one row per paper |
| `under` to an employer | the field is there | edge from `acceptOne` |
| `backs`: certificate → work | "earned while there" is not "learned there"; the certificate has its date, and stands beside the job | skill → certificate only |
| retrying links at each accept | would accept without a yes | order inside a card or round |
| LinkedIn rename in the upgrade | risk without gain | one matching rule |
| `basis: "own word"` in spans | `practiceSpan` shows it | leave |
| `under(db, id)` for five kinds at once | O6 asks for a job and its projects | job and project in slice 2; others when a screen asks |
| alias for skills | O3 and O4 need the vendor grouped, not merged | employers only |
| "held pieces show as a count" in every group | noise | one count per opened fact |

**Order I would build:** PANT-4792 fix → merge 210, 208 → format 10 and employer edges → thin path with spans → reading asks → distinct sources → cards → automatic → LinkedIn, website, certificates → slice 2. Mnemosyne's tickets start now, beside it.

**Not verified:** `llama-server` with port 0; Mac signing; how often two *distinct* papers agree on a pair. My guess is seldom, and then most links stay "one source so far", which the timeline must draw from the first day (`waitingSpans`).

**Verdict:** approve-with-escalation. Flags: security:plan-audit (moderate), performance:audit (moderate).
