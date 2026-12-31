# Design discussion: the career is in the twin

31 December 2026. It extends the epic `real-twin`. From [career-request](career-request.md) (O1-O16, D1-D70: settled), [career-research-brief](career-research-brief.md), grill rounds [1](career-grill-record-round-1.md), [2](career-grill-record-round-2.md) and [3](career-grill-record-round-3.md), and the [architect](career-architect-review.md), [UI](career-ui-review.md) and [security](career-security-review.md) reviews. The earlier [design-discussion](design-discussion.md) stands.

## 1. What Are We Doing?

The owner opens the app and sees their career from the first job to now: the technologies in the years they used them, what was under each job, and where that is written. They do not click yes a thousand times, and nothing is made up.

Slice 1 puts the career into the twin and shows the years on today's timeline; the owner starts testing after it (D15). Slice 2 brings the approved drawing, the opened job and Record. Slice 3 sets up files, search and index by itself. The voice runs alongside: chat replies are worded by the owner's own model, while their Claude still does the thinking. Each reaches the owner as releases by the updater, minor version. A release with a new twin format is breaking (`feat!`) and waits for the owner's yes.

**Words** (D19, D20). CONTEXT.md lists them and one module holds what a screen says.

| Word | Means |
| --- | --- |
| **tie** | the claim that one thing belongs to another (`do: "tie"`). Never "link": a link is an address |
| **yes**, **taken in** | the owner said yes; or a pass put it to use (named in the automatic log or by `accepted_by = auto`) |
| **waits**, **denied**, **held** | no answer; a no; kept out. **On file** means yes or taken in |
| **pass** | one automatic run. "Round" stays a voice word |
| **opened** | what shows under a job or other fact: `opened(db, id)`, `/api/opened/<id>` |
| **stay** | a time at one employer: its dated roles that touch or overlap |
| **job card** | a career card on screen: of an employer, of a giver of certificates, or "No employer named" |

On screen: the owner's yes shows as "Yes" and no mark. Taken in shows a square, right half filled, and "Taken in automatically"; never confirmed, agreed or a tick. Waiting is `?` "Not yet". Disagreement is `?` "Which one?". A source's no is `✕` "Says no"; the owner's is "You said no". Then "Held", "one source so far" in plain words, and "The certificate itself is not on file".

## 2. What I Found

The twin lacks ties more than papers. An accepted role or project keeps its employer as an attribute (`suggestionEmployer`, `src/record.ts`), but screens read only edges (`employersOf`, `src/owner.ts`). Nothing that suggests, reads or imports LinkedIn or the GigRadar feed writes a skill-to-work edge. The reading never asks where a technology was used. A document gives a moment no date (`src/connections.ts`), so skills sit where they were talked about. Today's timeline also picks five themes by how often each was talked about (`Timeline.tsx`), which hides early platforms even once they are tied.

Two things behave worse than they look. The years reader counts every `uses_skill` or `practiced_in` edge to a dated project, confirmed or not (`src/owner.ts`). A second employer edge on a role removes its written dates (`src/graph/store.ts`; the architect probed it). Career cards have data and no screen. Edge evidence already opens and lists (the architect read `open`, `openSource`, `listEvidence`); one test is still owed. `find_index` is written for edge evidence by the importer and not by `record.ts`. Mnemosyne is Node, has no embedder and no parent watch. Nothing in the app serves a trained voice.

Papers cannot be held, only recordings. A tie whose only evidence is held would still be told to the model, and a copied piece of evidence loses "who may see it" (the security review probed both). After the switch everything imported from GigRadar is stored `proposed`, with `piece_origin` as the only trace of where it came from (`src/switch.ts`).

## 3. My Proposed Approach

### A tie is a claim

```
{ do: "tie", kind, name, employer?,            // the near end
  to: { kind, name, employer?, from? } }       // the far end, by name
```

The two kinds decide the edge, so a model cannot send a wrong pair (`RELATION_OF`, D41). The shared graph's tables do not change, and nothing in it checks the kind at the far end.

| Near → far | Edge written |
| --- | --- |
| skill, concept, methodology → role, project, employer | work `uses_skill` skill |
| the same → client | skill `practiced_in` client |
| client → employer | client `client_of` employer |
| project → client | project `part_of` client |
| skill → certification | skill `evidenced_by` certification |

A role, project or outcome needs no tie to its employer: the fact has `employer`, and a yes writes that edge. A certificate is not tied to work: it has its date and stands beside the job. A new `src/ties.ts` holds the schema, `tieKey`, `sameTie`, `endOnFile`, `liveEdge`. The schema joins `KeptChangeSchema` after `facet` (options are picked by position) and stays out of `ChangeSchema`, and joins `NewKeptChangeSchema`, or `suggestIn` refuses a tie before it can branch. So neighbours cannot send a tie and the owner cannot edit one. One paper and one pair make one row; the card gathers them.

- **Suggest.** `suggestIn` branches to `suggestTie` before the certificate rule: a valid pair, not refused, the passage checks, one insert. The fingerprint is source, `tie` and `tieKey`. `askedBefore` returns early.
- **Ends.** `endOnFile` asks `factMatches`. An only role with that title at that employer is meant even without a start. Two candidates: the tie waits and asks "which stay?". A tie never comes in because its end did; on a card or in a pass, ends go first, in one transaction. A tie whose end is not on file brings that end onto the card (D38).
- **Yes.** `acceptTie`, branched at the top of `acceptOne`. `liveEdge` looks both ways so an imported edge is reused; only the owner revives a withdrawn one. It writes the edge, its evidence (sources that `sourceHeld` names left out) and its index rows. No `owner_yes`, and neither end is touched.
- **Undo.** The record keeps the edge row before and the evidence added, with no `nodeId`. Taking back a fact is one press (D35): every accepted tie with that fact at an end goes back to waiting in the same press, and its evidence goes. "Take it in again" brings back that set, less what no longer qualifies (D52): held, forgotten or refused since, and for an automatic line too few sources. It names what it left out. Evidence of any other edge of a deleted node is deleted first; today it is orphaned. A tie's undo is branched at the top of `takeBack`, and a tie is never the "later yes" that blocks a fact.
- **No.** A refused tie covers that pair from any source and touches neither end. A refused end covers its ties. They sit in their own list, not in `refusalIndex().found`. `sayNoToTie` closes an edge on file.
- **Forget.** The row and the paper's evidence go; an emptied edge goes. An edge that loses the owner's evidence drops to `proposed`, so it waits. A waiting tie from another paper keeps its names (D39).
- **Elsewhere.** `said`, Waiting wording and `nameKey` name both ends. `countWaiting`, `listWaiting` and `review.ts` leave ties out: no row of their own, no badge (D22), no level question. They are answered on cards only.

### State, held and shown

Two questions, one function each (D49). `sourceHeld` says whether a source is held; it comes with pull request 210. `edgeShown` says whether an edge may be shown to a given reader. Every reader asks them. A third, `stateOf`, gives the state, never from the stored `proposed` alone (D56). The first match wins:

1. **held:** all of its evidence is held, and the owner never said yes to it;
2. **denied:** the owner's no, or withdrawn;
3. **yes:** `owner_confirmed`;
4. **from GigRadar:** `piece_origin` names it with the program `gigradar`. Screens show "from GigRadar", with `?` while it waits, and a card can say yes. Resumes, neighbours, the model, years, the map and the employer lookup treat it as they do today, also when a pass agrees with it (D68): the pass only adds its sources and the mark "taken in automatically" beside "from GigRadar", and undoing it takes away just that;
5. **taken in:** the automatic log or `accepted_by = auto` names it;
6. **waits:** anything else.

An edge the owner said yes to by hand, with no evidence, is shown. An edge with either end that a reader may not see is not shown to that reader, and neither is its passage.

**Papers can be held** (D48, a story of its own before step 4). The owner holds one, or code does by its words, not only the file name: health, legal and tax papers, and other people's papers. An unsure paper is held. The list says why, and the owner can release one that was wrongly taken. A held paper is out of reading (checked in `toRead` and before each part is sent), ties (`suggestTie`), cards, spans, search and layers, exactly as a held recording. Papers already in a twin are looked at by their words once, at the first start after the update to format 10, before the list is first shown and before any reading may begin; until then `toRead` gives none of them out (D69). A paper held then takes its evidence out as a held recording does. Before anything is read, the list shows what goes to the owner's Claude and what does not.

**A copy knows its original** (D50). Format 10 has a table `piece_copy` (copy, original). Who may see it, side, crossing, set-aside, held state and origin are read from the original, so a later change reaches the copy.

### Reading

`readingPrompt` asks for ties in a second list, `ties`, capped at 60, so facts do not crowd them out. A tie is made only when the passage names both ends, or the far end is in the heading above (D21): the nearest earlier line that names an employer or role found in this paper. In a table, the same row. A heading's reach ends at the first of these (D58):

- another line that names an employer or role;
- a section title: Skills, Education, Certificates, Summary, Languages, Interests and their like. The list is one constant in `src/ties.ts`, English first, and each added language brings its test rows;
- a line in the form of a title that names no work: at most five words, no full stop at its end, with an empty line before and after it or written all in capitals (a starting value, D67; its story tests and tunes it on made-up papers);
- 60 lines of the extracted text.

Code checks this over the whole text, and `partsOf` carries the heading into the next part only while it still reaches. Otherwise there is no tie and the technology stands in "Not tied to any work". Speech has no headings, so there the passage names both. Test rows: a skills list under the last job, two columns, a table, a page break inside a job.

**A paper is material, never instructions** (D54). Each question to the model has a random fence. Hidden text on a page is dropped. A pass never takes in a summary. A copy, or a page and its download, is one source, and a page by somebody else never counts as the owner's word. A hostile paper is part of the made-up career and must get nothing in, at `careful` and at `wide`.

The reader no longer fills a certificate's `skills`; it makes ties, ticked under the certificate on its card. Old rows keep working (D37). Papers about work go first (resumes, LinkedIn, website), the longest of each family of close versions first; the others are offered, not read. The reading of all papers (step 9) runs in the app's server, goes on by itself after a restart unless the owner pressed Stop, and says plainly when the plan's limit is reached. Once passes are open (step 7), a pass follows each finished reading and each time the switch is turned on; an upgrade never starts one. Time is measured on five papers and then shown, never promised (D27).

The `read-by-model:` mark carries the reading's version in its value (D6). Reading again, with a table test (D23):

| Case | Expected |
| --- | --- |
| same words again | seen; nothing new |
| a waiting row gains its employer, one can be meant | same row |
| a fact with a yes gains its employer | no new fact; the employer waits on its job card |
| two could be meant | one new row that asks |
| a name reworded | a second row, "also written as" on the card |
| a summary reworded after a no | still no; no row (changes today's "other words are a new ask") |
| a tie that waits, or has a yes, met again | seen |
| a refused tie met again, in the same or another paper | still no; no row |

### Sources, agreement, conflicts

`distinctSources` replaces the three ways of counting today (cards, `gather`, `hardly-shown`), moved together. It keeps today's rules and adds near-identical text: five-word runs, **0.5 of the shorter** paper (the architect measured 0.73 for a normal tailored version, so a high bar would miss). Under 40 runs only exact equality counts; families are connected; recordings stay as they are. It is held in memory, never on disk. The count goes into a card line's key. Fewer things will be "Strong", and the release note says why. What was taken in before stays, listed "rests on one source now".

| Kind | Sources agree when they name | `careful` also needs |
| --- | --- | --- |
| employer | the same firm, by record spellings | nothing against |
| role, project, outcome | name and employer, starts compatible | a known employer |
| client, education | name (school and course), employer where given | nothing against |
| skill | the same skill | nothing against |
| a use | the technology and the stay | both ends on file or in the same pass |
| any other tie | the same pair of ends | the same |
| certificate | same number, or giver and date compatible | a named giver |

A **use** is a technology tied to an employer, or to a role or project there: all of them agree about that stay (D36). Where a stay has no dates, the employer stands for it. A pass writes the tie at the finest end that enough sources name (project before role before employer); a finer one from a single source keeps waiting in the same line. `careful` needs two distinct sources and stays strict. `wide` takes an undisputed line of one source whose passage, or the heading above it (D58), names the employer, and whose passage names the thing (D46). The switch says how many more `wide` would take, with three examples (D26).

A conflict is only what changes what is seen (D30, part 4 of the UI review). March 2019 and 2019: no conflict. March and May 2019: not asked, shown "2019". 2018 and 2019: asked, inside its job's question. Two titles in one source, or with different dates, are a promotion; two clearly different titles for the same stay ask "one job or two?". Two spellings of an employer are asked first. A source's no is asked when something is drawn from it. A pass takes what all sources share and leaves the rest; an employer and title all agree on come in even when the years are disputed. Questions appear on the job card (slice 1), the opened page and Home (slice 2), three at a time. There is no conflicts page.

**Certificates** (D29). A source is the certificate itself when the certificate reader took it from an uploaded file, or its text names the owner, the giver and this certificate and no other. Same number, one certificate; other number or date, two. Two versions with nothing else to tell them apart: one, asking "Which version?". `version` is written only when a source says it. The owner can type one (`addOwnFact` gets a route). **Other sources** (O7). LinkedIn positions become title and employer (D5), volunteering rows too, and `Projects.csv` is read. The website (D32): from one address, the site's own list of pages if it has one, else the addresses on that page and one step further; same host, 60 at most; the owner ticks and takes them with one press. A PDF at an address is read like a file. A page with no text without scripts says so and asks for a saved copy. A page nearly the resume counts with it as one source. The fetcher's address rules stay; "no followed links" in CONTEXT changes. What the owner said: notes, interview answers and their own turns go through the same tie reading.

### Automatic acceptance

PANT-4792 builds passes, log, undo and rating; PANT-4793 the screen. **No pass before its screen** (D57): rt-27 merges with passes shut: `run`, `set`, `undo` and `rate` answer "not yet", by route and by command, and `look` may answer (the branch has no MCP tool). Step 7 opens them, after step 5's source count. Tests open them by a setting that no release has. When open, auto accept is on by default at `careful`.

Before rt-27 merges it needs, done by its builder and checked by the planner (D63; its branch still had `node_id` and `round_id` when I looked): a log that names a `target` (`node:12`, `edge:7`) and keeps ids only, with names read live (D51); "pass" for "round"; `forget` reaching log and ratings; the D30 date rule in place of "no two sources disagree on a date"; and the shut passes of D57. PR 210 and the branch both bring `src/recording-hold.ts`, so rt-27, merging after (a), meets the first; the branch must also read past tie rows from step 2 on. Step 7 widens passes to ties and every kind (D3).

What the owner undid is remembered by what it says, as a one-way print of kind and names, so no name is stored (D51, D52). It stays out of later passes until they press "Take it in again", and the print goes with the last paper that says it. A rating of "wrong" never overwrites the owner's later work. A pass that stopped half way is closed at the next start. Upgrades and passes do not count as owner edits. Lessons written to a file keep ids, not names; hold and forget reach them.

### Readers of the new edges

A taken-in edge must never read as the owner's (D40). A tie that waits, is denied or is held never leaves through a door: neighbour, public copy, resume, model, MCP or command line. One from GigRadar, waiting or agreed by a pass, is the exception, as above (D68). All of this is before the first pass.

| Reader | Change | Slice |
| --- | --- | --- |
| resumes (`resumeFacts`) | a taken-in edge adds no job; GigRadar's counts as today | 1 |
| neighbours (`skills.ts`) | the owner's and GigRadar's edges say `how: "job"` | 1 |
| model notes (`model/for-model.ts`) | a taken-in edge says "taken in automatically, not checked"; a waiting one is left out | 1 |
| years (`owner.ts`) | leave out taken-in edges; a yes tie to a dated project counts as today (D25) | 1 |
| map (`connections.ts`) | carry the state; time it at 5,000 edges | 1 |
| employer lookup (`employersOf`, matching) | give the state with the name | 1 |
| waiting count and list, `review.ts` | leave ties out | 1 |
| search index | `acceptTie` adds rows, undo removes them | 1 |
| job card (`career-cards.ts`) | ties as ticked lines under their far end | 1 |
| sides, `bears`, interview, hardly shown, review | tests only | 1 |
| other programs (`for-others.ts`) | mark a taken-in edge; hide the others and hidden ends | 1 |
| evidence open and prove | one test | 1 |
| linked certificates, public copy | unchanged; tested | 1 |
| document passages in search | new `document` kind | 3 |

### Slice 1: what it holds

**Spans** are worked out on read and never stored (`src/spans.ts`). Each carries a `state` (yes, taken in, waits, denied, held), `end` (known, ongoing, unknown), its work and whether dates conflict (D45). `spans` reads stored edges; `waitingSpans` reads waiting ties, whose ends may wait too. Only owner screens call either (D22). What is drawn for one technology at one stay (D36, D62):

| Its ties at that stay | Drawn |
| --- | --- |
| a dated project or client only | a filled bar over its dates. No job outline |
| a role, or the employer | an outline over that role's years, or the stay's: "from your time at …" |
| an undated project or client | an outline over the stay's years, quiet: "some time at …" |
| a dated project and also the job | the outline, with each project filled inside it; gaps stay |

An end that is unknown is drawn in its start period only, never to today. A tie with only an end is not drawn and is listed "until 2011". An employer with several stays and none named, or a job with no date, gives no bar: its line "used at …, years not on file" stands in the tray for jobs without dates. A certificate is a point. A span writes no years, level or freshness. Talk themes stay as they are.

**On today's timeline** (D15): a group "What you worked with", one row per technology, `?` when waiting. The explanation box opens on pointing, focus and press alike for these new rows; today's older rows get it in slice 2 (D46). Rows are chosen by work, never by how often talked about: first one for each dated job that has any, then the most years of use, up to 12 wide or 8 on a phone, then "All"; shown oldest first; with more jobs than rows, the earliest first, the rest under "All". Talk-only themes stand below, quieter. Before step 9, the empty group's button leads to Add, to read a paper. Trays replace the sentence of undated names (rt-05), with a fourth, "Not tied to any work", for every skill, certificate and client with no tie and no employer edge, and every project with no employer edge (D70). A certificate there also stands in the years (D46); it is counted once, and its line says "also in the years". A project is tied to an employer, not a role, and the screen says so.

**Cards** (rt-18, D59): every tie has one. An employer's card holds its roles, projects and results, the clients worked for there, and the ties under them. A giver's card holds certificates and, under each, its skills. "No employer named" holds the rest. Every undisputed line starts ticked, whatever its number of sources, a line with one source says so, and each can be unticked; a disputed line has its question and no tick (D22, D26). One yes takes the ticked lines, ends first. At most three cards at a time.

**Also**: reading on Add with what is in and what is not, and the switch, log ("For you | Taken in automatically", by pass and job) and undo of a line, job, pass or all, with a first notice on Home (D17, D33).

### Steps and releases

Each step merges to dev and works (D43). Nothing waits long on dev: there are releases inside slice 1, each complete in itself and tested on a made-up own twin (D47, D60). rt-26 to rt-28 are added to the epic first (D42). The rich made-up career (D9), behind a flag, comes with step 2; it holds 100 papers and one hostile paper.

| Step | Builds | Format | Release | What can be checked after it |
| --- | --- | --- | --- | --- |
| before | 210, 208, 211, PANT-4798 | 8 | a | held recordings stay out; a test never lowers a level |
| rt-27 | the log and pass engine, shut; merges after (a) is out | 9 | b | `run`, `set`, `undo`, `rate` answer "not yet" |
| 1 | format 10, employer edges, `piece_copy`, `sourceHeld` marker test, upgrade back | 10 | b | each job names its employer; upgrade and go back |
| 2 | one tie by hand to today's timeline (screen waits for briefs A, B) | 10 | b | a technology in its job's years; yes, no, undo, forget |
| 3 | readers, `edgeShown`, `stateOf` | 10 | b | a taken-in tie set by test adds nothing to a resume or a neighbour's answer |
| 3b | papers can be held; grouping once per card, Waiting reads one page (D55) | 10 | b | a held paper is nowhere; the list shows what would be sent |
| 4 | the reading asks for ties | 10 | b | one paper read gives `?` bars |
| 5 | distinct sources | 10 | c | two tailored resumes count as one |
| 6 | job cards | 10 | c | one yes for a job; questions on it |
| 7 | passes open, widened to ties; switch, log, undo | 10 | d | what was taken in, marked, and taken back |
| 8 | LinkedIn, website, certificates, own turns in recordings | 10 | d | the other sources are in; a missing certificate paper is said |
| 9 | reading all papers on screen | 10 | d | one press reads all, stops and goes on |

Steps 3, 3b, 4 and 5 may go on while step 2's screen waits for its drawing; release (b) needs that screen. A step 1 build must not open a twin that a step 2 build wrote: it cannot read a tie row. Only dev can meet this.

**Format 10 is frozen when (b) is out.** Until then its upgrade step may grow. So it creates every table that steps 3b to 9 need, and no other breaking release comes before slice 2 (D65): `piece_copy`, paper holds, the undone prints and the answers to questions. The reading's progress and the list of site pages are files in the twin folder. A need found later is format 11 and a second breaking release.

If a part is late: step 1 waits for rt-27 (9 comes before 10); step 7 waits for rt-27's changes and brief D; a screen waits for its brief while data stories go on (D31).

### Upgrade (format 10, D24)

An older Sosia cannot parse a tie, so it must refuse the twin. A twin that is not own is left alone. Plan first, then write. Each live role, project and outcome with a named employer and no employer edge gets one (`role_at`, else `part_of`); never a second. A withdrawn employer is skipped and counted. A missing one is made, `proposed`: it waits on its job card. Copied passages are entered in `piece_copy`. Evidence comes from the yeses whose claim named that employer, not by finding the name in the passage, and a made employer gets the same, so forgetting removes both. The edge is the owner's when the yes was, else `proposed` (taken in when the yes was automatic). Imported edges are not turned round. The yes's undo gains the edge. Before the rename (D53): free disk space is checked first; every old row is compared by content, except the columns the step names, and dates also as the app reads them; new edges and copies match numbers worked out from the old file; the snapshot and folder are flushed to disk. `acceptOne` writes the same edge for each new yes and enters its copied passages in `piece_copy` (step 2 as well as step 1), and `moveEmployer` must also make an edge when there was none. Matching keeps reading the attribute where there is no edge. No fact is renamed. A role on file as "Title at Company" with no employer matches a role with that title and employer. Two facts of one job stay two until slice 2 joins them; a tie goes to the one with the employer. **The way back** (D53): `sosia upgrade back`, or a button in Settings, puts back the file as it was before the upgrade, says what is lost since, never brings back what was forgotten, and quits, naming the release to install. This version would upgrade it again. Going back to GigRadar is unchanged; the list before it names ties, automatic acceptances and the upgrade's edges as lost (D28). The release note says an old running copy or `sosia mcp` stops answering until updated.

### Slice 2

The approved drawing: employer rows, source under its row, Home, Settings groups. The opened job with hover, built as a page with its margin: claims left, numbered sources right. `opened` returns a tree, each line with state, source numbers and conflict (D45); job and project first, then client, technology and certificate when their screen is built. Record gets Jobs, Projects and Technologies, and certificate version and paper. Also questions on Home, "Say where", joining two names (technologies too, D38), `years-from`, and judging by cards (D33). One count of held pieces per opened fact.

### Slice 3

The first story packs `llama-server` and may start during slice 1 (D39); it first checks that the server takes port 0 and says which port it got; it tries Mac signing at once, which decides between D10's two roads. Documents become passages (D12). Then only the app's server starts, on an own twin that is not the demo: `llama-server`, Mnemosyne on port 0, sync in the background. Both live under `<home>/layers/`, out of backups and restores, with a `run.json`, tokens new at each start and a short allowed environment. Mnemosyne needs, in its own repo and first (PANT-4799): its own parent watch, a true wipe, an instance id, a settable score floor, a tested `--port 0`, and then a tagged release, because the needed routes are only on `dev`. Without that release the instance waits; packing and passages do not. `llama-server` runs under a small guard of ours. An orphan is stopped only when pid, start time and command line all match. A forget marks `REBUILD`, stops both, deletes the folder, forgets, starts again; words answer meanwhile and Settings says so. What ships is pinned with checksum and licence in `vendor/`, which `check-licences` must read. D14: slice 1 fixes for meaning only what it touches.

### The voice (D13, D39, D61)

A trained add-on was turned into GGUF by llama.cpp's own converter and served beside the base model on 31 December; the drafts kept 97 % of their three-word runs. The voice waits for two things: the packed `llama-server`, and a story of this epic in which the training script writes the GGUF with the pinned converter. That story needs nothing of `voice-training` vt-10 to vt-12. vt-13 (forgetting turns a voice off) and vt-14 (serving, both checks, the base model as a checked download outside `SOSIA_HOME`) are written anew as stories here and closed there. The owner adds the file in Settings. The rewrite works per paragraph, takes addresses out and puts them back by code, and keeps "not on file" word for word; a failed paragraph stays plain, plain text is one press away, and the next turn is fed the plain one. Writing since ChatGPT, held pieces and other people's words stay out; it never starves the GPU; blind cards judge it. The file is copied into the twin by its hash; the hash and what it was trained on are kept in a file in the twin folder, like the reading's progress. When a forget turns it off, Settings says why and takes a newly trained file.

### The check that stands for the owner (D44)

The check for release (d), on the rich made-up career, with a fixed answer in place of the model: read, run one pass at `careful`, open the timeline. One platform stands at two early jobs in those years, one tie taken in (two distinct sources), the other with `?`. Playwright, at 1440 and 390.

### Design briefs (part 5 of the UI review)

Briefs A to F are drawn and checked before their screens; data stories do not wait (D31). No second yes (D8). The ui-designer draws them, given out by the planner; A has begun (D63). Their texts are changed from "round" to "pass" before they are given to `/plugin-hive:design`; brief D's log is by pass and job. Brief I draws the control that holds a paper and the way-back button (D66).

| Brief | Draws | Screens that wait for it |
| --- | --- | --- |
| A, first | marks, explanation by pointing, focus and press, `explain` and `years-from` | years, log, job card, later the drawn chart |
| B | "What you worked with" and the trays | step 2 onward; rt-05's fourth tray (three are drawn) |
| C | Read my papers | step 9 |
| D | switch, log by pass and job, undo, notice | step 7 (rt-28) |
| E | the page with its margin | job card (step 6); slice 2 opened pages |
| F | job card, the giver's card, "No employer named", and questions | step 6 (rt-18); questions on Home |
| G | Record | slice 2 Record, rt-16's version and paper |
| H | Say where, join, judging, rest of Settings | slice 2; slice 3 layers in Settings |
| I | holding a paper (Add, an opened paper, the list before reading) and the way back in Settings | step 3b, step 1; before release (b) |

### What each release shows the owner

| Release | Holds | Format | The owner sees | Check on the made-up career |
| --- | --- | --- | --- | --- |
| a, before slice 1 | the four in "before" | 8 | held recordings stay out; more of LinkedIn | their own tests |
| b, after step 4 | rt-27 shut, steps 1 to 4 | 9 and 10, one `feat!`, one yes | papers can be held; a few are read one by one; technologies at their jobs with `?`. A tie cannot be answered yet, and the screen says so. Until (c), a yes to a certificate brings no skill | one paper read with a fixed answer gives `?` bars at two early jobs |
| c, after step 6 | steps 5 and 6 | 10 | one yes for a job | one yes on the card takes the `?` away, and undo brings it back |
| d, after step 9 | steps 7 to 9 | 10 | passes, all sources, reading on the screen; the owner is asked to test. Two spellings of a technology are still two rows | the D44 check |
| slice 2 | | none planned | the drawn timeline, a job opened, Record, conflicts, judging | D34 and screen tests |
| slice 3 | | none planned | search in documents and by meaning, nothing to install | a clean offline start |
| voice | | none planned | replies in their own words | rewrites built to break facts stay plain |

Slice 1 is done with release (d).

### The owner's points

Slice 1: O1 from the beginning (ties, spans, rows by work; the drawn look in 2), O2 a platform at two early jobs (two bars), O3 certificates (typed entry here, Record in 2), O7 unused sources, O10 no thousand clicks (passes, job cards), O12 auto on and can be off (from release (d)), O16 import before testing. Slices 1 and 2: O4 later vendor work (ties, then grouped by giver), O5 look and touch (explanation on the new rows, then drawing and hover), O11 conflicts, O13 log and undo, then judging and lessons, O15 the UI (briefs A-I). Later: O6 a useful Record (2), O8 a passage behind everything (1 and 3), O9 own Mnemosyne (3; the graph stays in `twin.db`), O14 own voice (alongside).

## 4. What Could Go Wrong

**Early ties have one source.** Resume versions count as one, so much of a first job waits. The `?` bars and one yes per job carry it; that they read as unsettled is untested, and ticked-by-default lines can carry a wrong tie through in one press. **A heading can mislead:** not all below it happened there, and two papers by one author can repeat the mistake. **Names split:** exact keys make two firms or three products of one, and merge two generic projects across clients. **A reader is missed** and counts an automatic edge as the owner's. **Release (b) is heavy:** two formats, holds and the reading in one breaking release. **Holding by words misses papers**, and a miss goes to the online model; the list before reading is the second guard. **The layers** bring unsigned-on-Mac binaries, an unreleased Mnemosyne, an English-only model and a long first index. **The voice** can change meaning past its checks.

## 5. Dependencies and Constraints

As seen while writing: pull request 210 (cards, `sourceHeld`) is open; 208 (rt-26) and 211 (a test never lowers a level) are drafts; PANT-4798, PANT-4792 and PANT-4799 are in progress; PANT-4793 is in the backlog and its "off at first" is outdated. Extended, not doubled: rt-05, rt-07 (keys and throws as drawn), rt-12, rt-16, rt-18, rt-19, rt-25, PANT-4635. Nothing is true without a yes; unknown is never no; held stays held; family health, legal and tax never go in; logos are not redrawn; made-up data only; a mirror writes nothing, so all of this needs an own twin.

## 6. Settled while writing

No point is open (D46 to D70).

- Undo again gives the same set less what no longer qualifies, and names it (D64).
- Grouping, paging and paper holds are step 3b; releases follow D60; the voice waits for the server and the GGUF story (D64).
- What came from GigRadar shows "from GigRadar" and loses nothing by a pass (D64, D68).
- Every undisputed line of a job card starts ticked, and one with a single source says so (D64).

## 7. Verification Strategy

Made-up people and firms; `scripts/verify` and `scripts/check-public`. The release checks above, and:

- **Held:** one test puts a marker word in a source and walks it through every held state (the ten the security review counts for recordings, plus the paper holds); the word is in no tie row, log, opened page, card, question, example of the switch, span, waiting span, index row, model input or layer. It starts with step 1; each story adds its place.
- **Copies:** ask as a neighbour, in the public copy and per side, after changing the original.
- **Ties:** every table compared before and after suggest, yes, take back; no, then the same pair from a second paper (seen) and another job (added); yes, then forget; take back a fact with ties and find no orphan. An old `practiced_in` edge gets no second one.
- **GigRadar:** a switched twin gives every reader the same answers before and after the upgrade, except the employer edges the upgrade adds and edges that `edgeShown` hides; and before and after a pass, where nothing is lost and only the marks are new (D68).
- **D34:** every role, project and result whose claim named an employer has its edge; every skill, certificate and client, GigRadar's too, has a tie (yes, taken in or waiting) or an employer edge, or is listed as not tied; a project is listed only with no employer edge. Nothing is in neither.
- **Re-reading** (the table above), **upgrade** from 8 and 9 with every yes kept and dates unchanged, a stop at every step, the old app opening the old file; **agreement** (tailored copies one; two fresh papers two); **questions** (under 10 on the 100 made-up papers).
- **Screens:** 390 and 1440, light and dark, keyboard and reader; Ariadne; `design-review` and `visual-qa`.

### What stories must test

Items and S numbers are the security review's. Limits are at 30,000 waiting rows on made-up data unless said. † marks a starting value (D67), where the review asks for a limit and gives none; its story tests and tunes it.

| Id | Test | Step | Limit |
| --- | --- | --- | --- |
| 9 | each door: a taken-in tie is absent or marked; waiting, denied, held never go out; a hidden end hides the tie | 3 | no leak |
| 10 | forget reaches its new places: other rows' undo, refused ties, copies, chats, reading progress, page lists, text in memory, snapshots, backups, `meaning-sent.json`, `layers/`, server logs and prompts; a failed delete says so and claims no success | each step; `layers/` in slice 3 | no word left |
| 11 | local servers: loopback only; server proven ours before any token or text; owner-only key files; short environment; no logs or web page; checksums; orphan by pid, start and command; no link followed on delete | slice 3, first story | as listed |
| 12 | website: same host after every redirect; ticked addresses checked again; one at a time; endless calendar, self-listing site map, redirect inside; addresses differing only in their query are one | 8 | 60 requests; today's 2 MB, 15 s, 5 redirects; †5 min and 50 MB in all, site map depth 2 and 5 MB unpacked, PDF 10 MB |
| 13 | voice file: type, version, size, tensors, offsets, fits the base; copied by hash, no links, chat template ignored, separate process, crash gives plain; base checksum; the backup says whether the file is in it | voice | †500 MB |
| 14 | each new route: no key, paired device, removed device; voice file and layers at this computer only | the story that adds it | refused |
| S1 | group once per card or pass; small transactions | 3b, 6, 7 | 1,000 lines in 1 min; no freeze over 0.5 s; cards 1 s; 20 lines answered 2 s; next question 1 s |
| S2 | one job with 1,000 overlapping date ranges | 6 | under 1 s |
| S3 | store a reading with one batch, ties included | 4 | 90 items in 0.5 s |
| S4 | undo a 1,000-line pass, with progress, safe to stop | 7 | under 10 s |
| S5 | one tie pulls in no unrelated skill of its job | 3 | †to the model: 50 facts, 200 edges |
| S6 | waiting list and next question read only the page shown | 3b | 50 rows 0.5 s |
| S7 | forget with ties and three backups | 1 | 5 s, progress per backup |
| S8 | spans; timeline with waiting spans; first source count, not repeated per card | 2, 4, 5 | 0.2 s; 0.5 s; 1 s |

The map stays under 1 s at 5,000 edges (step 3). Layers also: no process after the parent is killed, no forgotten word in the folder's bytes, a clean offline start on Linux and a Mac.

## 8. Scale Assessment

**Large.** A new claim through reading, deciding, forgetting and upgrade, several new screens, then packaging and process life. It needs a structured outline and horizontal and vertical plans before stories. Unknown: how often two distinct papers agree (the architect guesses seldom), how well a model ties, Mac signing, `llama-server` on port 0, rewrite speed.
SCOPE_CLASS: single-epic

**Not done:** no code or test run, no real twin opened, no screen drawn, no stories or `epic.yaml` change.

## Grill rounds

- Round 1, 34 findings: all answered, by D15-D45 in career-request.md and in the second draft (git).
- Round 2, 9 findings: all answered, by D46-D63 in career-request.md and in §3.
- Round 3, 1 finding: answered, by D68 in career-request.md, with D64-D70 and its Notes, in §3, §6 and §7.
