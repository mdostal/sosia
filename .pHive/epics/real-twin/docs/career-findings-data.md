# Raw findings: how a career gets into the twin (O1-O4, O7, O8, O10-O13, O16)

Branch `plan/real-twin-career`. Read from code; "PROBED" also ran on a made-up own twin from a scratch copy of `src/`. No real twin was opened. Test suite not run (the worktree has no `node_modules`).

## 0. The findings that change the plan

1. **An accepted role or project has no link to its employer. PROBED** (0 edges, `FactRow.employers` = `[]`). Accept stores the employer as attributes `suggestionEmployer` / `suggestionEmployerId` (`src/record.ts:688`). Edges are made only when the owner edits an employer and the fact already had an edge (`moveEmployer`, `record.ts:585-604`), and for certificate→skill (`record.ts:726-731`). `employersOf` reads edges only (`src/owner.ts:90-101`), so timeline and Record do not show the employer. Matching (`suggestion-identity.ts:80-82`) does read the attributes, so two places disagree.
2. **Nothing writes a skill↔work edge** in suggestion, reading, LinkedIn or GigRadar-feed paths. The only production `linkCareerNodes` callers are `record.ts:600,729` (plus `demo.ts`; edges in a switched twin would come from `import-gigradar.ts`).
3. **A LinkedIn role has no `employer`. PROBED.** `linkedin.ts:140` makes `name: "Title at Company"`. It does not match the role "Title" at employer "Company" from a resume (it waits as a second role), and career cards skip it (`career-cards.ts:145-146`). No employer node is suggested from LinkedIn either.
4. **Only recordings date a moment.** `connections.ts:207`: evidence from a document has `date = null`. So skill ribbons sit where things were talked about (O1).
5. **Re-reading would drop the new relation.** See §2.4.

## 1. The graph

- Node kinds (`src/graph/schema.ts:16-32`): project, employer, role, client, skill, domain, deployment, outcome, education, coursework, concept, methodology, certification, milestone.
- Edge relations with intended direction (`schema.ts:35-68`): role_at (role→employer), client_of (client→employer), part_of (project→employer|client|project), uses_skill (project|role|employer|deployment→skill), practiced_in (skill→project|role|employer|client|deployment), learned_in (skill|certification→education|coursework|project|role), evidenced_by (any→outcome|deployment|milestone|certification|project), in_domain, deployed_as, achieved, cross_knowledge, related_to, prerequisite_of, transfers_to.
  - Skill↔role/employer/client/project: `uses_skill` or `practiced_in` already exist. No migration needed for the edge itself. Two directions mean the same thing; readers handle them unevenly (§3).
  - Skill↔certificate: `evidenced_by` (skill→certification). Product/version↔vendor or "client programme"↔work: only `part_of`, `related_to`.
- Edge row (`schema.ts:150-162`): `valid_from`, `valid_to`, `confirmation_state`, `confidence`, `evidence_refs`, `invalidated_at`; UNIQUE (from,to,relation), so **one edge per pair**: two stints with one skill at one employer cannot be two edges.
- Dates on a skill: every node has `valid_from`/`valid_to` and `last_practiced_at` (`schema.ts:136-148`); `career_skill_versions(version,start,end)` (`:164-174`) exists, but `upsertSkillVersion` (`store.ts:593`) has no caller in `src/`. Nothing in the Sosia accept path sets `last_practiced_at`.
- Evidence (`schema.ts:191-202`): `target` `node:|edge:|version:<id>`, `source_kind` (document, linkedin, site, repo, answer, owner, test; `:78`), `source`, `passage`, `offset`, `document_hash`, `owner_confirmed`, `stance`; UNIQUE (target,source,passage). **Edges can carry their own evidence and passage** (`addCareerEvidence({edgeId})`, `store.ts:640`). But `find_index` reindex, `acceptOne`, undo and career cards handle `node:` targets only (`record.ts:521-532,678,1020-1032`; `career-cards.ts:206`). `forget-twin.ts:120-135`, `sides.ts:124`, `switch.ts:58` do know edge targets.
- Twin format: `TWIN_FORMAT = 8` (`src/home.ts:18`), in `PRAGMA user_version`. Raise: bump constant, add `UPGRADE_STEPS[8]` (`src/upgrade.ts:24-83`; loop `:158-165`), add new tables to `createTwin` (`home.ts:107-140`). Upgrade works on a copy, fails if any table's row count changes unless the step declares it, keeps a snapshot. PANT-4792 already claims **format 9**.
- `src/graph/` is shared with GigRadar until the switch (CLAUDE.md: fix in both).
- `confirmation_state` is a CHECK of inferred|proposed|owner_confirmed (`schema.ts:116,134`); order matters (`strongerConfirmation`, `store.ts:311-315`). A new value needs a table rebuild; `needsExperienceGraphV2` (`schema.ts:219-229`) would not notice.

## 2. From a paper to a fact

### 2.1 Reading (`src/material/suggest.ts`)
- `readingPrompt` `:51-70`: kinds, do=fact|level|evidence; `employer` asked only for role/project/outcome; dates only for role/employer; certificates may give `skills`. **Never asks which job, client, project or certificate a technology was used in**, nor for a client.
- **Where the relation is lost:** (a) prompt `:64` does not ask; (b) `ChangeSchema` is `.strict()` (`record.ts:52`), so an extra field drops the whole item (`readAnswer :120-124`); (c) `asWritten :239-253` keeps `employer` only for `AT_AN_EMPLOYER` (role, project, outcome `:218`) and dates only for `HAS_DATES` (role, employer, client, project, education `:220`); (d) a document is cut into parts of 12,000 chars (`:26,166-178`), so a technology and the heading naming its job can land in different parts; (e) `skills` is applied only for certificates (`record.ts:726`).
- Passage check: `findPassage :208-215` (word for word apart from whitespace). `names()` `:226` checks the employer stands somewhere in the whole document, not near the passage.
- `READ_MARK` `:275-278,344`: meta `read-by-model:<hash>` = a timestamp; **no prompt version**. Removed by forget (`forget-twin.ts`, documents loop).

### 2.2 Bulk reading (rt-24, `material/read-all.ts`)
- Only caller is CLI `sosia read [--max] [--look]` (`cli.ts:310-333`). The window has one-at-a-time `POST /api/documents/<id>/read` (`server.ts:1143-1180`; `Add.tsx:311`). `sosia load` calls no model. This fits "hundreds never read".
- `toRead :49-69` passes over: LinkedIn exports, read-marked, copies, same text, `commit:` docs.

### 2.3 Suggestion → card → yes → undo → forget
- `Change` union `record.ts:51-63`; `Suggestion` table `home.ts:26-40` (what JSON, passage, place, sources JSON, fingerprint, state waiting|yes|no, undo).
- `suggestIn :273-369`; `fingerprint :133-140` = source + do + kind + `graphKey` (name/employer/role start) + level|stance|facet. `program:"gigradar"` has its own grouping (`:333-352`), certificates theirs (`:314-332, 390-441`). Only those two group **several sources into one suggestion row**; ordinary document suggestions are one row per source.
- `acceptOne :628-771` writes one node + node evidence + `owner_yes`; returns one fact. `Undo` (`:471-494`) records node, evidence ids, `certificateEdges`, `employerEdges`.
- `decide :894`, `accept :848`, `takeBack :1010-1076` (refused if a later yes changed the same node; keyed on `undo.nodeId` only).
- `sayYesToFact :972-984` confirms a node, never an edge. `sayNoToFact :992`.
- Career cards (`src/career-cards.ts`, rt-25): kinds **employer, role, project, outcome only** (`:18`): no client, skill, certificate, education. Lines group by employer (`groupLines :129-200`), `ticked` = 2+ distinct sources, nothing against, placed (`:317`). `answerCard :361`, `acceptLineIn` `record.ts:801-827` (undo = list of ids). **No screen** (nothing in `web/src` calls `/api/career-cards`; that is rt-18).
- Refusals: `suggestion-refusals.ts:17-92`, keyed to a node or identity; knows nothing about relations.
- Forget: `forget-twin.ts:93-135,159-216`: removes suggestions, evidence, orphaned nodes and their edges; an edge target emptied of evidence is removed (`edges`); a surviving node that loses its owner evidence drops to `inferred` (`losesYes :143-148`); no such step for edges.

### 2.4 What carrying "skill used at role X" needs (facts, not a design)
- A field on `Change` (or a new `do`): `ChangeSchema`, `KeptChangeSchema`, `EditedChangeSchema` (`record.ts:51-68`), `FromDocument` (`suggest.ts:75`), and the GigRadar `Item` schema.
- A way to name the far end before it exists: resolve like `suggestionEmployer` (by name + employer + start) or wait, as certificate `skills` fail to do: **the link is made only if the skill node already exists at accept time** (`record.ts:727-728`) and is never retried. Order-dependent silent loss today.
- `fingerprint`, `changeKey`, `sameSuggestionIdentity`, refusal `covers` must see the relation, or: the same skill from the same paper with a new "used at" is `seen` / `repeats` (`suggest.ts:328-335`, `record.ts:353-355`; `askedBefore` compares identity, not extra fields), and a yes already given hides it. Across jobs in one paper, "X at job A" and "X at job B" collapse into one.
- One document suggesting one skill twice keeps only the longer passage (`suggest.ts:322-335`).
- Accept: `linkCareerNodes` + `addCareerEvidence({edgeId})`; Undo must record edge ids, prior edge row and edge evidence ids; `takeBack`'s "later yes" guard looks at one `nodeId`, so two nodes share an edge unguarded; held evidence (`holdEvidence`), `find_index`, forget's `losesYes` analog, merge/rename in `acceptOne`.
- Where it shows: Waiting wording (`owner.ts:460-505`), career card lines (skills are not lines), Record, SourcePanel.

### 2.5 Re-reading already read papers
- Needs a mark that says which reading it had (today a bare timestamp), a way past `wasRead` (no flag in `readAll`; the single-document route ignores the mark), and dedupe that lets a relation through (above). Waiting, yes and no rows from the first reading stay; `before` includes all of them (`suggest.ts:265-273`).
- "Papers are read once": most are unread (rt-24 never run from the window), so a reading that asks for relations first avoids re-reading those.

### 2.6 LinkedIn (`material/linkedin.ts`)
- Reads only Positions, Skills, Education, Publications, Certifications (`:17`). **No Projects.csv** and nothing else from a full export (O7). Positions description goes in `summary`; technologies in it are not extracted, and `sosia read` passes LinkedIn over.
- Skills have no date and no position.

### 2.7 Certificates (rt-16)
- Done: kind, issuer/credentialId/from/to, LinkedIn and document suggestions, cross-source grouping, expiry, `evidenced_by` link counted as proof (`linked-certificates.ts`), Record heading, timeline point, number kept out of text.
- Not there: link to a skill not yet on file (above); no version field (stays inside the name, `certificates.ts:3`); no link to vendor, job or programme (O3/O4); no "named, no paper found" state (a fact needs a passage); `addOwnFact` (`record.ts:868`) has **no caller**, so the owner cannot type a certificate as a fact directly. Story yaml still says `pending`.

## 3. Timeline data

- Routes: `/api/themes`, `/api/connections` (`server.ts:243-244`), `/api/facts?kind=` (`:238` → `owner.ts:104`).
- `web/src/screens/Timeline.tsx` `Timeline()`: bars = facts of kinds role, project, education, certification (`DID`) with `validFrom`; employer and client facts are never loaded. Undated ones are listed by name in one sentence ("of what you did has no date"). Ribbons = top 5 themes not role/project/education/certification (`ribbonFor`, `SHOWN`). Year span = bar years + moment years.
- **Which rule puts a skill in a year:** `themes()` (`connections.ts:290-321`) → `gather :147-227`: a moment is (a) an owner's own turn naming it, dated `episodes.occurred_at`; or (b) evidence on it or naming it, dated **only if it comes from a recording**. `valid_from`, edges and `last_practiced_at` are not used. `first/last/peak` from dated moments only; `lastUsed = lastPracticedAt ?? validTo`.
- **Years today:** `practiceSpan` (`graph/life.ts:56-74`), sole caller `owner.ts:150-189`: from `practiced_in`/`learned_in` to project, coursework, education, milestone, and `uses_skill` from project. **Role and employer are excluded on purpose** (rt-21, "a job title never counts", `life.ts:1-4`, ARCHITECTURE "Who asks"). `years` = max end − min start over pieces with BOTH dates (so an ongoing job adds nothing); it gives a number, not the intervals a timeline needs.
- "From your time at …" therefore needs: the edges (none today), a decision against the rt-21 wording, and a derivation in or beside `gather`/`themes` that yields dated spans marked as derived (distinct from talk moments).
- Readers of these functions: `themes` → server, `hardly-shown.ts:315,317` (also MCP `twin_hardly_shown`; "Strong" = 3+ sources, proof 2+, yes); `connections` → server → `Map.tsx` (edges are a connection reason, `connections.ts:442-469`, filtered by `valid_from`; **new skill-role edges would appear on the map**, and roles/projects are themes). `practiceSpan` → `FactRow.years`.
- Other edge readers that would change: `skills.ts:46,~85` (`how: "job"`, `usedWith`), `twin.ts:430-500` (`resumeFacts`) and `:559-580` (`bears`), `sides.ts:124`, `graph/interviewer.ts:409,724`, `interview/session.ts:54`, `model/for-model.ts:100-115`.
- `skills.ts`/`twin.ts` `lastUsed`/`fresh` read `lastPracticedAt`/`validTo` of the skill node only, never tied work.
- Public copy (`public-copy.ts:220-345,484-493`): tables about, skills, pieces; no roles, employers, edges or skill dates. A certificate piece has its earned date.

## 4. The owner's web pages and notes as sources

- Built (rt-19): `material/page.ts`: one typed `https` address, private addresses refused, redirects checked, **only text/html, xhtml, plain, markdown** (`:239-241`), 2 MB, no links followed, no scripts run (a script-rendered page gives little or no text), versions of one URL = one source (`text-identity.ts:30-34`). UI: `Add.tsx:248,327`. Slides done.
- Missing for a site with a page per employer plus a resume PDF: (a) no crawl or address list: each page typed by hand; (b) a PDF by URL is refused (upload of the file works, `material/read.ts`); (c) a fetched page then needs the model read, one press each, or CLI `sosia read`; (d) the page URL does not reach the reader as context (name only), so a per-employer page whose employer is only in the heading relies on the model and `names()`; (e) evidence kind becomes `document`, not `site` (`record.ts:510-518`), so proof 1, not 3, and "website" counting differs (`hardly-shown` needs the owner to mark it); (f) resume PDF and site page with different words count as **two** sources although one author wrote both.
- Notes (rt-20): `material/notes.ts`, `POST /api/notes/list|read`, code parsing (`parseNote :481`), roles "X at Y" give `employer` (`:439-445`), skills bare (`:530`). "What the owner said" outside notes: recordings/interview facets (`facet` suggestions only via interview, `record.ts:290`). No path turns a spoken "I used X at Y" into a relation.

## 5. Ticket rt-27 (PANT-4792): readers of `state='yes'` and of confirmation

Ticket (in_progress, draft PR asked): format 9, who accepted (owner|auto), rounds table, levels careful/wide on career-card lines, never `owner_yes`/`owner_confirmed`, a state of its own, undo, rate, lessons; on by default. No screen (rt-28). Story files are not yet in this worktree's `stories/`.

Suggestion `state='yes'` (decide each for auto):
- `record.ts:319,337` (certificate/feed "seen"), `:373-376` (`withdraw`, interview take-back), `:567,769` (writes), `:1014,1017` (`takeBack` and its "later yes" guard)
- `forget-twin.ts:93` (retained suggestions), `:167` (facet words)
- `held.ts:103` (`facetYeses`); `interview/session.ts:119` (`joinChapters`)
- `owner.ts:600` (`openSource` context, sources of a fact); `hardly-shown.ts:438` (`state` of frequent words)
- `home.ts:32` CHECK state IN (waiting,yes,no); `app/server.ts:943,1032`; `web/src/api.ts:332`, `Waiting.tsx:104,364,414`

`confirmation_state` / `confirmed`:
- graph: `store.ts:205,311-315,392,537,831-837`; `schema.ts:116,134,236-238`
- write: `record.ts:341,600,661,696,700,706,724,729,806,934` ; `yes.ts:19-23`; `demo.ts`
- answers: `twin.ts:69,271-297` (non-confirmed: ALL evidence counts `:275`; "proven" needs confirmed `:261`), `:334` (`deniedFacts`), `:510,533` (counts), `:575`
- owner window: `owner.ts:116` (**every non-owner_confirmed fact is listed as waiting**), `:136-171`, `:489-504`; `Record.tsx:327,380`; `Waiting.tsx:352-354`
- others: `for-others.ts:279,330-344`; `public-copy.ts:243,303-311,333-339`; `skills.ts:100`; `model/for-model.ts:83,136,177,193`
- derived: `connections.ts:75-77,315,444,465`; `linked-certificates.ts:17-18` (auto edges/certificates would prove nothing); `career-cards.ts:168,190,209,222,385` (auto facts would come back as lines); `suggestion-refusals.ts:19,63,96`; `graph/interviewer.ts:412,514,752,760`; `interview/session.ts:45,54`
- `owner_yes`: `twin.ts:312`, `suggestion-identity.ts:60`, `yes.ts:30`, `record.ts:679,745,1054`, `forget-twin.ts:193,198`, `switch.ts:72,351`
- evidence `owner_confirmed`: `twin.ts:275`, `suggestion-refusals.ts:48`, `forget-twin.ts:146`, `switch.ts:263-275,386-387`, `store.ts:661,827`
- Also unconfirmed today: GigRadar-mirror `said_yes` (`piece_origin`, `owner.ts:171`, `sides.ts:209`).
- Note: there is **no "automatic" path for skills or relations** in the ticket's levels: it works on career-card lines, which hold only employer/role/project/outcome. Skills, certificates, clients, education and skill-at-work links would all stay waiting (against O10).

## 6. Entity matching

- Key: `careerNodeKey` (`store.ts:63-69`): NFKC, fold Latin accents, lower case, tokens; employer/client lose trailing legal suffixes. Exact equality only. No fuzzy match, no abbreviation or product alias.
- Employer aliases: `attributes.aliases` of an employer node (`suggestion-identity.ts:61-67`), added when the owner renames (`record.ts:716-720`). Career card `spellings` = aliases + variants that share a key; **no way to say two names are one firm** short of renaming.
- Scoped identity (`:28-32`): role/project/outcome = name + employer (+ role start). `sameStart :106`: a missing start ≠ a present one for facts; `factChoices` asks the owner.
- Source identity (`career-cards.ts:89-108`): same text, same page URL, GigRadar copy mark, all LinkedIn = one. Resume variants with small edits are **distinct sources** unless GigRadar marked `copyOf`, so tailored resumes can manufacture "agreement" (affects O10/careful's 2 sources).
- Skills: by key only; "Product X", "Vendor Product X", "Product X 11g" are three nodes. `attributes.otherNames/aliases` are read by `skills.ts` but not by matching.
- Wrong-match risks: legal-suffix strip also removes a real trailing "Co"/"Company"/"AG"/"SA"; two firms with one name merge; same project title with no employer attaches to "the one that fits" (`career-cards.ts:171-175`); generic project names ("Migration") at one employer merge across clients (client is not part of identity); certificates with no issuer match any issuer (`certificates.ts:19-26`); `themes` name mentions match any whole-word occurrence (a skill that is an ordinary word).
- Missed-match risks (lower agreement): "Title at Company" (LinkedIn) vs title+employer; title variants ("Sr." vs "Senior"); employer short name vs long; dates at different precision are fine (`comparePartialDates`).
- Conflicts (O11): shown as `against` only for `denies`; disagreeing dates are `DateCount[]` on a card line (`career-cards.ts:289-302`). Outside cards nothing raises two different dates for one fact; `twin.ts` "disputed" = denies + backing only.

## inconsistency_risk_signals

1. "Employer of a fact": attribute (`suggestionEmployer`) in matching, edge in display/readers. ARCHITECTURE says matching uses "role_at/part_of edges"; Sosia accept makes none.
2. `uses_skill` (work→skill) vs `practiced_in` (skill→work): same meaning; `practiceSpan` reads uses_skill from project only; `skills.ts` accepts four relations; `bears`/`resumeFacts` read uses_skill.
3. rt-21 and `life.ts`: a job's dates never count for a skill's years. Career request: skill time comes from the job ("from your time at …"). Direct tension.
4. ARCHITECTURE "Career cards": `?after=`; code takes `seen` (`career-cards.ts:333`). Story rt-25 says in_review; request says merged; rt-16/19/20/23 yaml say `pending` though built; epic.yaml has no rt-24, rt-26, rt-27, rt-28 entries.
5. "Source" means: a document, a distinct content, a kind for sides ("LinkedIn, documents, websites"), an evidence `source` string. "One source" for resume variants and site+PDF is unsettled.
6. "Confirmed" means: node state, evidence `owner_confirmed`, `owner_yes` row, suggestion `yes`, GigRadar `said_yes`. rt-27 adds "auto". Request says "several sources agree → taken in" vs CLAUDE.md "Nothing becomes true without the owner's yes" (ticket says update CLAUDE.md).
7. "Card": voice card vs career card (CONTEXT.md). "Moment": talk vs dated work; the request wants a quieter talk layer.
8. O10 covers everything; PANT-4792 covers only career-card lines.
9. ARCHITECTURE "A skill's … Years come from dates on what was done" reads as built; with no edges written, it is empty on real data.
10. CONTEXT.md repeats the rt-16 and "New voice decks" paragraphs.
11. A web page the owner calls their website is stored as `document`; proof table treats `site` as 3 (`twin.ts:248`).
12. CLAUDE.md in this worktree (one twin, dev branch, `scripts/verify`) differs from the older copy in `/pantheon/code/sosia`; plan from the worktree's.

## Unanswered

- How many real documents are unread and why (no twin opened).
- Whether the real twin was switched from a mirror that already carried GigRadar edges (then some employers would show, others not).
- What a full LinkedIn export's other CSVs contain for this owner; the page layout of the owner's website (script-rendered or not).

VALIDATION NOTE: Checked: no external library or API in scope. Source: codebase-only (plus `multica issue get PANT-4792`). Confidence: high for §0-3 and §5 (grep-based list may miss indirect readers such as `proveNode`/`standings` users), medium for §6 risks (read, not tested).
