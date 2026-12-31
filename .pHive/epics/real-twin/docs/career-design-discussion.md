# Design discussion: the career is in the twin

31 December 2026. It extends the epic `real-twin`. From [career-request](career-request.md) (O1-O16, D1-D45: settled), [career-research-brief](career-research-brief.md), [grill round 1](career-grill-record.md), the [architect review](career-architect-review.md) and the [UI review](career-ui-review.md). The earlier [design-discussion](design-discussion.md) stands.

## 1. What Are We Doing?

The owner opens the app and sees their career from the first job to now: the technologies in the years they used them, what was under each job, and where that is written. They do not click yes a thousand times, and nothing is made up.

Slice 1 puts the career into the twin and shows the years on today's timeline; the owner starts testing after it (D15). Slice 2 brings the approved drawing, the opened job and Record. Slice 3 sets up files, search and index by itself. The voice runs alongside: chat replies are worded by the owner's own model, while their Claude still does the thinking. Each is a release by the updater, minor version.

**Words** (D19, D20). CONTEXT.md lists them and one module holds what a screen says.

| Word | Means |
| --- | --- |
| **tie** | the claim that one thing belongs to another (`do: "tie"`). Never "link": a link is an address |
| **yes**, **taken in** | the owner said yes; or a pass put it to use (stored `proposed`, named in the automatic log) |
| **waits**, **denied**, **held** | no answer; a no; kept out. **On file** means yes or taken in |
| **pass** | one automatic run. "Round" stays a voice word |
| **opened** | what shows under a job or other fact: `opened(db, id)`, `/api/opened/<id>` |
| **stay** | a time at one employer: its dated roles that touch or overlap |
| **job card** | the career card of one employer, on screen |

On screen: the owner's yes shows as "Yes" and no mark. Taken in shows a square, right half filled, and "Taken in automatically"; never confirmed, agreed or a tick. Waiting is `?` "Not yet". Disagreement is `?` "Which one?". A source's no is `✕` "Says no"; the owner's is "You said no". Then "Held", "one source so far" in plain words, and "The certificate itself is not on file".

## 2. What I Found

The twin lacks ties more than papers. An accepted role or project keeps its employer as an attribute (`suggestionEmployer`, `src/record.ts`), but screens read only edges (`employersOf`, `src/owner.ts`). Nothing that suggests, reads or imports LinkedIn or the GigRadar feed writes a skill-to-work edge. The reading never asks where a technology was used. A document gives a moment no date (`src/connections.ts`), so skills sit where they were talked about. Today's timeline also picks five themes by how often each was talked about (`Timeline.tsx`), which hides early platforms even once they are tied.

Two things behave worse than they look. The years reader counts every `uses_skill` or `practiced_in` edge to a dated project, confirmed or not (`src/owner.ts`). A second employer edge on a role removes its written dates (`src/graph/store.ts`; the architect probed it). Career cards have data and no screen. Edge evidence already opens and lists (the architect read `open`, `openSource`, `listEvidence`); one test is still owed. `find_index` is written for edge evidence by the importer and not by `record.ts`. Mnemosyne is Node, has no embedder and no parent watch. Nothing serves a trained voice.

## 3. My Proposed Approach

### A tie is a claim

```
{ do: "tie", kind, name, employer?,            // the near end
  to: { kind, name, employer?, from? } }       // the far end, by name
```

The two kinds decide the edge, so a model cannot send a wrong pair (`RELATION_OF`, D41). The shared graph does not change.

| Near → far | Edge written |
| --- | --- |
| skill, concept, methodology → role, project, employer | work `uses_skill` skill |
| the same → client | skill `practiced_in` client |
| client → employer | client `client_of` employer |
| project → client | project `part_of` client |
| skill → certification | skill `evidenced_by` certification |

A role, project or outcome needs no tie to its employer: the fact has `employer`, and a yes writes that edge. A certificate is not tied to work: it has its date and stands beside the job. A new `src/ties.ts` holds the schema, `tieKey`, `sameTie`, `endOnFile`, `liveEdge`. The schema joins `KeptChangeSchema` after `facet` (options are picked by position) and stays out of `ChangeSchema`, so neighbours cannot send a tie and the owner cannot edit one. One paper and one pair make one row; the card gathers them.

- **Suggest.** `suggestIn` branches to `suggestTie` before the certificate rule: a valid pair, not refused, the passage checks, one insert. The fingerprint is source, `tie` and `tieKey`. `askedBefore` returns early.
- **Ends.** `endOnFile` asks `factMatches`. An only role with that title at that employer is meant even without a start. Two candidates: the tie waits and asks "which stay?". A tie never comes in because its end did; on a card or in a pass, ends go first, in one transaction. A tie whose end is not on file brings that end onto the card (D38).
- **Yes.** `acceptTie`, branched at the top of `acceptOne`. `liveEdge` looks both ways so an imported edge is reused; only the owner revives a withdrawn one. It writes the edge, its evidence (held sources left out) and its index rows. No `owner_yes`, and neither end is touched.
- **Undo.** The record keeps the edge row before and the evidence added, with no `nodeId`. Taking back a fact is one press (D35): when the fact leaves the file, its ties go back to waiting and their evidence goes, and "Take it in again" brings back the same set. Evidence of any other edge of a deleted node is deleted first; today it is orphaned.
- **No.** A refused tie covers that pair from any source and touches neither end. A refused end covers its ties. They sit in their own list, not in `refusalIndex().found`. `sayNoToTie` closes an edge on file.
- **Forget.** The row and the paper's evidence go; an emptied edge goes. An edge that loses the owner's evidence drops to `proposed`. A waiting tie from another paper keeps its names (D39).
- **Elsewhere.** `said`, Waiting wording and `nameKey` name both ends. `countWaiting`, `listWaiting` and `review.ts` leave ties out: no row of their own, no badge (D22), no level question.

### Reading

`readingPrompt` asks for ties in a second list, `ties`, capped at 60, so facts do not crowd them out. A tie is made only when the passage names both ends, or the far end is in the heading above: the nearest earlier line that names an employer or role found in this paper, with no other such line between. In a table, the same row. Code checks this over the whole text and `partsOf` carries that line into the next part. Otherwise there is no tie and the technology stands in "Not tied to any work" (D21). Speech has no headings, so there the passage names both.

The reader no longer fills a certificate's `skills`; it makes ties, ticked under the certificate on its card. Old rows keep working (D37). Papers about work go first (resumes, LinkedIn, website), the longest of each family of close versions first; the others are offered, not read. The reading runs in the app's server, survives a restart (Stop stays stopped), and says plainly when the plan's limit is reached. A pass follows a finished reading. Time is measured on five papers and then shown, never promised (D27).

The `read-by-model:` mark carries the reading's version in its value (D6). Reading again, with a table test (D23):

| Case | Expected |
| --- | --- |
| same words again | seen; nothing new |
| a waiting row gains its employer, one can be meant | same row |
| a fact with a yes gains its employer | no new fact; the employer waits on its job card |
| two could be meant | one new row that asks |
| a name reworded | a second row, "also written as" on the card |
| a summary reworded after a no | still no; no row (changes today's "other words are a new ask") |

### Sources, agreement, conflicts

`distinctSources` replaces the three ways of counting today (cards, `gather`, `hardly-shown`), moved together. It keeps today's rules and adds near-identical text: five-word runs, **0.5 of the shorter** paper (the architect measured 0.73 for a normal tailored version, so a high bar would miss). Under 40 runs only exact equality counts; families are connected; recordings stay as they are. It is held in memory, never on disk. The count goes into a card line's key. Fewer things will be "Strong", and the release note says why. What was taken in before stays, listed "rests on one source now".

| Kind | Sources agree when they name | `careful` also needs |
| --- | --- | --- |
| employer | the same firm, by record spellings | nothing against |
| role, project, outcome | name and employer, starts compatible | a known employer |
| client, education | name (school and course), employer where given | nothing against |
| skill | the same skill | nothing against |
| a use | the technology and the stay | both ends on file or in the same pass |
| certificate | same number, or giver and date compatible | a named giver |

A role, employer or project at one stay agree about that use. A pass writes the tie at the finest end enough sources name; a finer one from a single source keeps waiting in the same line (D36). `careful` needs two distinct sources and stays strict; `wide` takes an undisputed line of one. The switch says how many more `wide` would take, with three examples (D26). Ties always pass the D21 rule.

A conflict is only what changes what is seen (D30, part 4 of the UI review). March 2019 and 2019: no conflict. March and May 2019: not asked, shown "2019". 2018 and 2019: asked, inside its job's question. Two titles in one source, or with different dates, are a promotion; two clearly different titles for the same stay ask "one job or two?". Two spellings of an employer are asked first. A source's no is asked when something is drawn from it. A pass takes what all sources share and leaves the rest; an employer and title all agree on come in even when the years are disputed. Questions appear on the job card (slice 1), the opened page and Home (slice 2), three at a time. There is no conflicts page.

**Certificates** (D29). A source is the certificate itself when the certificate reader took it from an uploaded file, or its text names the owner, the giver and this certificate and no other. Same number, one certificate; other number or date, two. Two versions with nothing else to tell them apart: one, asking "Which version?". `version` is written only when a source says it. The owner can type one (`addOwnFact` gets a route). **Other sources** (O7). LinkedIn positions become title and employer (D5), volunteering rows too, and `Projects.csv` is read. The website (D32): from one address, the site's own list of pages if it has one, else the addresses on that page and one step further; same host, 60 at most; the owner ticks and takes them with one press. A PDF at an address is read like a file. A page with no text without scripts says so and asks for a saved copy. A page nearly the resume counts with it as one source. The fetcher's address rules stay; "no followed links" in CONTEXT changes. What the owner said: notes, interview answers and their own turns go through the same tie reading.

### Automatic acceptance

PANT-4792 builds passes, log, undo and rating; PANT-4793 the screen. Before rt-27 merges it needs (its branch still has `node_id` and `round_id`): a log that names a `target` (`node:12`, `edge:7`); "pass" for "round"; `forget` reaching the names kept in the log and ratings; and the D30 date rule. A later story widens it to ties and every kind (D3). Give a pass one grouping of the waiting rows and give `suggestIn` a batch: today each answer and each item rebuilds them, and ties may multiply rows by ten. Test 30,000 waiting rows.

### Readers of the new edges

A taken-in edge must never read as the owner's (D40). All of this is slice 1, before the first pass.

| Reader | Change | Slice |
| --- | --- | --- |
| resumes (`resumeFacts`) | an automatic edge does not add a job | 1 |
| neighbours (`skills.ts`) | only the owner's edges say `how: "job"` | 1 |
| model notes (`model/for-model.ts`) | say "taken in automatically, not checked" or "not confirmed" | 1 |
| years (`owner.ts`) | leave out automatic edges; a yes tie to a dated project counts as today (D25) | 1 |
| map (`connections.ts`) | carry the state; time it at 5,000 edges | 1 |
| employer lookup (`employersOf`, matching) | give the state with the name | 1 |
| waiting count and list, `review.ts` | leave ties out | 1 |
| search index | `acceptTie` adds rows, undo removes them | 1 |
| job card (`career-cards.ts`) | ties as ticked lines under their far end | 1 |
| sides, other programs, `bears`, interview | tests only | 1 |
| evidence open and prove | one test | 1 |
| linked certificates, public copy | unchanged | none |
| document passages in search | new `document` kind | 3 |

### Slice 1: what it holds, in order

**Spans** are worked out on read and never stored (`src/spans.ts`). Each carries `state` (yes, taken in, waits, denied, held), `end` (known, ongoing, unknown), its work and whether dates conflict (D45). A dated project comes first, then client, role, employer. An employer with one stay gives that stay; several and none named: listed, not drawn. An unknown end is drawn in its start period only, never to today. An end with no start is listed "until 2011". An undated project inside a job is quiet, "some time at …". Gaps stay gaps. A certificate is a point. Waiting ties come from a second function, `waitingSpans`, whose ends may wait too; only owner screens call it (D22). Spans write nothing: no years, level or freshness. Talk themes stay as they are.

**On today's timeline**: a group "What you worked with", one row per technology, filled for a project's dates, outline for the job's ("from your time at …"), `?` when waiting. Rows are picked by work, the earliest jobs always in, never by talk: 12 wide, 8 on a phone, then "All". Talk-only themes stand below, quieter. Trays replace the sentence of undated names, with a fourth, "Not tied to any work" (rt-05). A project is tied to an employer, not a role, and the screen says so. **Also**: reading on Add with what is in and what is not; switch, log ("For you | Taken in automatically", by pass and job) and undo of a line, job, pass or all, with a first notice on Home (D17, D33); and the job card (rt-18), one yes for what is ticked, two-source lines ticked, three cards at a time.

Each step merges to dev and works (D43). First a release with what is ready: held recordings (pull request 210), the rest of LinkedIn (208), tests never lower a level. Then rt-27 (format 9), and rt-26 to rt-28 in the epic (D42). Slice 1 is one release. The rich made-up career (D9), behind a flag, comes with step 2.

| Step | Builds | What can be checked after it |
| --- | --- | --- |
| 1 | format 10 with employer edges | each job names its employer in Record and on the timeline |
| 2 | one tie by hand to today's timeline (waits for briefs A, B) | on made-up data, a technology in its job's years; yes, no, undo, forget |
| 3 | readers tell states apart | a taken-in tie set by test adds nothing to a resume or a neighbour's answer |
| 4 | the reading asks for ties | the owner reads a few papers one by one; technologies show with `?` |
| 5 | distinct sources | two tailored resumes count as one |
| 6 | job card | one yes for a job and its technologies; questions on it |
| 7 | passes, switch, log, undo | what was taken in, marked, and taken back |
| 8 | LinkedIn, website, certificates | the other sources are in; the certificate says if its paper is missing |
| 9 | reading on the screen | one press reads all, stops and goes on |

### Upgrade (format 10, D24)

An older Sosia cannot parse a tie, so it must refuse the twin. A twin that is not own is left alone. Plan first, then write. Each live role, project and outcome with a named employer and no employer edge gets one (`role_at`, else `part_of`); never a second. A withdrawn employer is skipped and counted. A missing one is made, `proposed`. Evidence comes from the yeses whose claim named that employer, not by finding the name in the passage, and a made employer gets the same, so forgetting removes both. The edge is the owner's when the yes was, else `proposed`; an unconfirmed imported edge waits and is not turned round. The yes's undo gains the edge. Row counts are the planned ones. `acceptOne` does the same for each new yes, and `moveEmployer` must also make an edge when there was none. Matching keeps reading the attribute where there is no edge. No fact is renamed. A role on file as "Title at Company" with no employer matches a role with that title and employer. Two facts of one job stay two until slice 2 joins them; a tie goes to the one with the employer. Going back to GigRadar is unchanged; the list before it names ties, automatic acceptances and the upgrade's edges as lost (D28). The release note says an old running copy or `sosia mcp` stops answering until updated.

### Slice 2

The approved drawing: employer rows, source under its row, Home, Settings groups. The opened job with hover, built as a page with its margin: claims left, numbered sources right. `opened` returns a tree, each line with state, source numbers and conflict (D45); job and project first, then client, technology and certificate when their screen is built. Record gets Jobs, Projects and Technologies, and certificate version and paper. Also questions on Home, "Say where", joining two names (technologies too, D38), `years-from`, and judging by cards (D33). One count of held pieces per opened fact.

### Slice 3

The first story packs `llama-server` and may start during slice 1 (D39); it tries Mac signing at once, which decides between D10's two roads. Documents become passages (D12). Then only the app's server starts, on an own twin that is not the demo: `llama-server`, Mnemosyne on port 0, sync in the background. Both live under `<home>/layers/`, out of backups and restores, with a `run.json`, tokens new at each start and a short allowed environment. Mnemosyne needs, in its own repo and first: a tagged release (the needed routes are only on `dev`), its own parent watch (a wrapper would start nothing), a true wipe, an instance id and a settable score floor. `llama-server` runs under a small guard of ours. An orphan is stopped only when pid, start time and command line all match. A forget marks `REBUILD`, stops both, deletes the folder, forgets, starts again; words answer meanwhile and Settings says so. What ships is pinned with checksum and licence in `vendor/`, which `check-licences` must read. D14: slice 1 fixes for meaning only what it touches.

### The voice (D13, D39)

It waits only for the packed `llama-server`. The training script writes a GGUF add-on; the owner adds it in Settings. The base model is a checked download outside `SOSIA_HOME`. The rewrite works per paragraph, takes addresses out and puts them back by code, keeps "not on file" word for word, and runs both checks of `voice-training`; a failed paragraph stays plain, plain text is one press away, and the next turn is fed the plain one. Writing since ChatGPT, held pieces and other people's words stay out; it never starves the GPU; blind cards judge it. When a forget turns it off, Settings says why and takes a newly trained file.

### The check that stands for the owner (D44)

On the rich made-up career, with a fixed answer in place of the model: read, run one pass at `careful`, open the timeline. One platform stands at two early jobs in those years, one tie taken in (two distinct sources), the other with `?`. Playwright, at 1440 and 390.

### Design briefs (part 5 of the UI review)

Briefs A to F are drawn and checked before their screens; data stories do not wait (D31). No second yes (D8). Where a brief says "round" for automatic acceptance, read "pass".

| Brief | Draws | Screens that wait for it |
| --- | --- | --- |
| A, first | marks, explanation, `explain` and `years-from` | years, log, job card, later the drawn chart |
| B | "What you worked with" and the trays | step 2 onward; rt-05's fourth tray (three are drawn) |
| C | Read my papers | step 9 |
| D | switch, log, undo, notice | step 7 (rt-28) |
| E | the page with its margin | job card (step 6); slice 2 opened pages |
| F | job card and questions | step 6 (rt-18); questions on Home |
| G | Record | slice 2 Record, rt-16's version and paper |
| H | Say where, join, judging, rest of Settings | slice 2; slice 3 layers in Settings |

### What each release shows the owner

| Release | The owner sees |
| --- | --- |
| before slice 1 | held recordings stay out; more of LinkedIn |
| slice 1 | Read my papers; jobs with employers; technologies in the years of the work; job cards; what was taken in, with undo. Two spellings of a technology are still two rows |
| slice 2 | the drawn timeline, a job opened, hover, Record, conflicts, judging |
| slice 3 | search in documents and by meaning, with nothing to install |
| voice | replies in their own words |

### The owner's points

| Point | Approach | Slice |
| --- | --- | --- |
| O1 from the beginning | ties, spans, rows by work | 1 (drawn look 2) |
| O2 platform at two early jobs | one use per stay, two bars | 1 |
| O3 certificates | paper, version, giver, typed entry | 1, Record 2 |
| O4 later vendor work | ties to the work; Record groups by giver | 1, 2 |
| O5 look and touch | drawing, hover, `years-from` | 2 |
| O6 Record useful | `opened`, Jobs, Projects, Technologies | 2 |
| O7 unused sources | LinkedIn, website, what they said | 1 |
| O8 true knowledge base | a passage behind every fact and tie | 1, 3 |
| O9 own Mnemosyne | passages, instance, index; graph stays in `twin.db` | 3 |
| O10 no thousand clicks | passes and job cards | 1 |
| O11 conflicts | questions with both sides | 1, 2 |
| O12 auto on, can be off | switch | 1 |
| O13 log, undo, rate | log and undo; judging and lessons on screen | 1, 2 |
| O14 own voice | file, serve, rewrite, check | alongside |
| O15 the UI | the drawing and briefs A-H | 1, 2 |
| O16 import before testing | slice 1 | 1 |

## 4. What Could Go Wrong

**Early ties have one source.** Resume versions count as one, so much of a first job waits. The `?` bars and one yes per job carry it; that they read as unsettled is untested. **A heading can mislead:** not all below it happened there, and two papers by one author can repeat the mistake. **Names split:** exact keys make two firms or three products of one, and merge two generic projects across clients. **A reader is missed** and counts an automatic edge as the owner's. **Slice 1 is large** for one release. **The layers** bring unsigned-on-Mac binaries, an unreleased Mnemosyne, an English-only model and a long first index. **The voice** can change meaning past its checks.

## 5. Dependencies and Constraints

Pull request 210 (cards, `sourceHeld`) is open; 208 (rt-26) is a draft; PANT-4792 is in progress; PANT-4793 is in the backlog and its "off at first" is outdated. Extended, not doubled: rt-05, rt-07 (keys and throws as drawn), rt-12, rt-16, rt-18, rt-19, rt-25, PANT-4635; the voice reuses `voice-training` vt-13 and vt-14. Nothing is true without a yes; unknown is never no; held stays held; family health, legal and tax never go in; logos are not redrawn; made-up data only; a mirror writes nothing, so all of this needs an own twin.

## 6. Open Questions

The questions of the first draft are answered (D18). Left, where sources differ or are silent:

1. **Hover in slice 1?** The UI review puts an explanation on the new bars; D15 puts hover in slice 2. *Slice 1 shows the words on press and focus; pointing comes in slice 2.*
2. **One use per stay, several dated projects.** D36 draws one use; both reviews draw a bar per work. *One line per stay: the job's years in outline, each dated project filled inside it, gaps kept.*
3. **What `wide` needs of a fact.** PANT-4792 wants the passage to name the employer and the thing; D26 says an undisputed line of one source. *Use the D21 rule: passage or heading above.*
4. **A certificate with no skill** stands in the years but has no tie (D34). *List it in "Not tied to any work" as well.*
5. **Own turns in recordings** have no step in D43. *Step 9, with the reading of everything.*

## 7. Verification Strategy

Made-up people and firms; `scripts/verify` and `scripts/check-public`. The D44 check above, and:

- **Ties:** every table compared before and after suggest, yes, take back; no, then the same pair from a second paper (seen) and another job (added); yes, then forget; take back a fact with ties and find no orphan. An old `practiced_in` edge gets no second one.
- **D34:** every role, project and result whose claim named an employer has its edge; every skill, certificate, client and project on file has a tie (yes, taken in or waiting) or is listed as not tied. Nothing is in neither.
- **Re-reading** (the table above), **upgrade** from 8 and 9 with every yes kept and dates unchanged, **agreement** (tailored copies one; two fresh papers two), **questions** (under 10 after 100 made-up papers).
- **Screens:** 390 and 1440, light and dark, keyboard and reader; Ariadne; `design-review` and `visual-qa`.
- **Layers and voice:** a real instance; no process after the parent is killed; no forgotten word in the folder's bytes; a clean offline start on Linux and a Mac; rewrites built to break facts stay plain.

## 8. Scale Assessment

**Large.** A new claim through reading, deciding, forgetting and upgrade, several new screens, then packaging and process life. It needs a structured outline and horizontal and vertical plans before stories. Unknown: how often two distinct papers agree (the architect guesses seldom), how well a model ties, Mac signing, `llama-server` on port 0, rewrite speed.

SCOPE_CLASS: single-epic

**Not done:** no code or test run, no real twin opened, no screen drawn, no stories or `epic.yaml` change, no second grill.

## Answers to grill round 1 (all 34 answered; §3 is My Proposed Approach)

| Id | Answer | Where |
| --- | --- | --- |
| V1 | five states; "on file" is yes or taken in; a taken-in edge counts for D1 (D19) | §1 |
| V2 | "tie"; `opened` (D20) | §1 |
| V3 | one word list, one module (D19) | §1 |
| V4 | an automatic run is a pass (D20) | §1 |
| H1 | the heading rule, in code; tables by row (D21) | §3 Reading |
| H2 | job card in slice 1; ties never in the badge (D22) | §3 Slice 1 |
| H3 | six cases with expected rows (D23) | §3 Reading |
| H4 | evidence chosen by the claim that named the employer (D24) | §3 Upgrade |
| H5 | no rename; matching rule; two facts stay two (D24) | §3 Upgrade |
| H6 | a made employer gets the same passages and waits on its card (D24) | §3 Upgrade |
| H7 | automatic ties never change years; the reader changes (D25) | §3 Readers |
| H8 | `careful` stays; `?` bars, one yes, `wide` offered (D26) | §3 Agreement, §4 |
| H9 | order, restart, limit, pass after; time measured, not promised (D27) | §3 Reading |
| H10 | unchanged way back that names what is lost (D28) | §3 Upgrade |
| H11 | rule for the paper; number, date, version question (D29) | §3 Certificates |
| H12 | promotion rule (D30) | §3 Conflicts |
| U1 | spans and the group move to slice 1 (D15) | §3 Slice 1 |
| U2 | drawn with `?` from the first day (D22) | §3 Slice 1 |
| U3 | briefs A to F before their screens (D31) | §3 Briefs |
| U4 | site pages from one address (D32) | §3 Other sources |
| U5 | switch, log, undo in slice 1; judging in slice 2 (D33) | §3 Slice 1, 2 |
| U6 | the D34 sentence | §7 |
| U7 | one press; ties wait and come back together (D35) | §3 Tie |
| U8 | agreement by stay; finest end (D36) | §3 Agreement |
| U9 | `skills` no longer filled; ties (D37) | §3 Reading |
| U10 | ends come on the card; spellings joined in slice 2 (D38) | §3 Tie, Releases |
| U11 | waits only for packed `llama-server`; new file after off (D39) | §3 Voice |
| U12 | words answer during the rebuild (D39) | §3 Slice 3 |
| U13 | the other paper's tie keeps its names (D39) | §3 Tie |
| C1 | readers table, all slice 1 (D40) | §3 Readers |
| C2 | `RELATION_OF`; graph unchanged (D41) | §3 Tie |
| C3 | rt-26 to rt-28 added; rt-07 extended (D42) | §3 Slice 1, §5 |
| P1 | nine steps with a check each (D43) | §3 Slice 1 |
| P2 | the end-to-end check (D44) | §3 Check |
