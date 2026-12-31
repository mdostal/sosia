# Design discussion: the career is in the twin

31 December 2026. It extends the epic `real-twin`. From [career-request](career-request.md) (O1-O16, D1-D14: settled, not reopened here) and [career-research-brief](career-research-brief.md). The earlier [design-discussion](design-discussion.md) stands. Not yet grilled or reviewed.

## 1. What Are We Doing?

**Goal:** the owner opens the app and sees their career, from the first job to now, with what was under each job and where that is written. They do not click yes a thousand times, and nothing is made up.

Three slices, each a release, and the voice alongside. Slice 1 puts the career into the twin. Slice 2 shows it on the timeline and in Record. Slice 3 sets up files, search and index by itself. The voice words chat replies with the owner's own model, while their Claude still does the thinking.

## 2. What I Found

The twin is not short of papers. It is short of relations. An accepted role or project keeps its employer as an attribute (`suggestionEmployer`, `src/record.ts`), but screens read edges only (`employersOf`, `src/owner.ts`). No suggestion, reading, LinkedIn or feed path writes a skill-to-work edge. The reading prompt never asks where a technology was used, the schema is strict, and `asWritten` keeps an employer only for role, project and outcome (`src/material/suggest.ts`).

A moment from a document has no date (`src/connections.ts`), so skills sit on the timeline where they were talked about. A LinkedIn position arrives as "Title at Company" with no employer (`src/material/linkedin.ts`), so it does not meet the same role from a resume.

On the screen side the drawing covers the timeline, trays, certificates, Home and Settings. It does not draw hover explanations, skills over years, a job opened into its parts, conflicts, the automatic log or empty jobs (findings-screens, part 3). No screen calls `/api/career-cards`.

Mnemosyne is Node with its own SQLite store and runs inside the package with one native module. It has no embedder and no parent watch. A trained adapter exists as a shape only: nothing converts or serves it.

## 3. My Proposed Approach

### Slice 1: the career is in it

**A relation is its own claim.** I add one change to `ChangeSchema` in `src/record.ts`, at the end of the union, because `KeptChangeSchema` picks options by position:

```
{ do: "link", rel: "used" | "under" | "backs",
  kind, name, employer?,                  // the near end
  to: { kind, name, employer?, from? } }  // the far end, by name, not by id
```

`used` is a skill at a role, project, client or employer. `under` is a project under a client or employer, or a client under an employer. `backs` is a certificate and the skill or work it belongs to. A field on the fact would be cheaper, but then "X at job A" and "X at job B" share one fingerprint, a yes to X hides the relation, and a no to the relation is a no to X. As its own claim it has its own yes, no, undo and sources.

In the graph each has one direction: work `uses_skill` skill; `part_of` and `client_of` for `under`; skill `evidenced_by` certificate and certificate `learned_in` work for `backs`. Readers accept the older `practiced_in` too. No change to the graph's tables.

**How the model says it.** `readingPrompt` asks, for each technology, client, project and certificate, which work it belongs to, with the passage. For example, a made-up resume line: "At Bramblewick Cycles, built the order tool in Ruby." `readAnswer` parses it, `FromDocument` allows it, and `asWritten` drops an end the document does not name. `findPassage` checks the words. In addition, code requires the far end to be named in the passage or in the heading above it, not just anywhere in the document. `partsOf` repeats the last heading at the top of the next part, and links get their own cap beside `MAX_PER_PART`, so facts do not crowd them out. If no heading or sentence says where, there is no link.

**Carried through, step by step:**

- **Suggestion.** `suggestIn` gathers equal links from several documents into one row with `sources`, as certificates do now. `fingerprint`, `changeKey`, `suggestionIdentity`, `sameSuggestionIdentity`, `factChoices` and `askedBefore` get a link branch keyed on rel and both ends. `changeKey` is used to find nodes, so no caller may treat a link as a fact.
- **Waiting for an end.** A link names its ends. If one is not on file yet, the row waits and says what for. Each accept tries the waiting links again. A certificate's `skills` become `backs` links, so they are no longer lost when the skill is not on file yet.
- **Card.** `groupLines`, `slotsOf`, `shown` and `answerCard` in `src/career-cards.ts` take links as lines under their role or project: "Ruby, used here, 3 sources". `CardLine` and `acceptLineIn` accept them. Owner wording for Waiting is in `src/owner.ts`.
- **Yes.** A new `acceptLink` beside `acceptOne` resolves both ends, calls `linkCareerNodes` and `addCareerEvidence({ edgeId })`, and `holdEvidence` for held sources. It does not confirm the ends.
- **Automatic.** PANT-4792's rounds take a link as "a line with a key, its suggestions and its distinct sources". The edge stays `proposed`, with the mark in the log. Never `owner_confirmed`.
- **Undo.** `Undo` records the edge id, the edge row before, and the evidence added. `takeBack` gets a link branch. Its "a later yes changed this" guard looks at both ends, so taking back a role does not leave an edge to nothing. `waitAgain` is unchanged.
- **No.** `recordRefusal`, `reach` and `refusedAcross` (`src/suggestion-refusals.ts`) cover that pair across all sources, and neither end. A no to the skill or the job covers its links. A new `sayNoToLink` closes an edge already on file.
- **Forget.** `src/forget-twin.ts` already removes edges emptied of evidence. It must also handle link rows in `retainedSuggestions` (they keep `nodeId` today), drop an edge's yes when its owner evidence goes, and leave no name of a forgotten end in a waiting link.
- **Re-reading.** The `read-by-model:` mark gains the reading's version (D6). `wasRead` and `readAll` offer papers read by an older one. Links have new fingerprints and pass; facts said before are `seen`, so nothing doubles and earlier yes and no rows stay.

`open` and `prove` on evidence that hangs on an edge are not verified, and `find_index` handles `node:` targets only. The first story must test both.

**One line of agreement, per kind.** "Sources" always means distinct sources.

| Kind | Sources agree when they name | Automatic `careful` also needs |
| --- | --- | --- |
| employer | the same firm, by record spellings | no other condition |
| role | employer and title, starts compatible | known employer, no date conflict |
| project, outcome | name and employer (or client) | known employer or client |
| client | name, and employer where given | no date conflict |
| skill on file | the same skill | nothing against it |
| used, under, backs | the same pair of ends | both ends on file or in the same round |
| certificate | `sameCertificate`: giver, number, date compatible | a named giver |
| education | school and course | no date conflict |

PANT-4792 words `careful` as "a known employer". Certificates, skills and education have none, so the widening story (D3) replaces it with the last column.

**Counting distinct sources (D4).** Today `identityOf` in `career-cards.ts` joins same text, same page address, GigRadar copies and all LinkedIn. It moves into one function, `distinctSources`, used by cards, auto and the screens. It adds near-identical: two documents whose five-word runs are mostly contained in one another are one source. I propose 80% containment of the shorter in the longer and tune it on made-up resumes. It errs toward one source.

**Conflicts (O11)** are a denial against backing, two dates that cannot both hold, or one stay with two titles. Auto never takes them. One function lists them with both sides, their passages and links; they show on the card line, in the source panel, on Home under "What is missing", and at `GET /api/conflicts`.

**Other sources (O7).** LinkedIn positions become title and employer (D5); this also covers the volunteering rows of pull request 208. `Projects.csv` is read, which 208 does not do. The website: the owner adds page addresses or files; a PDF by address is allowed; the owner can mark a page as their website. The reader gets the page address as context. Near-identical counting applies to the site and its resume PDF. What the owner said: notes and typed interview answers go through the same link reading, then the owner's own turns in recordings, with those passages only.

**Certificates (O3, O4).** A `version` attribute, written only when the source says it. "No certificate paper on file" when no source is the certificate itself; the reading flags that, and the words never say there is none. The owner can type one in (`addOwnFact` gets a route). Vendor grouping is by giver name. A vendor's database product is a skill `used` on the later work; a client programme or contract is a client, project or role tied by `under`.

**In the window (D7, D9, D14).** A route over `readAll` to start, watch and stop the reading, resumable. The demo gets a rich made-up career behind a flag.

### Slice 2: timeline and Record

**Spans are derived on read, never stored.** A new `src/spans.ts` walks `uses_skill` and `practiced_in` from a skill to its work and returns `{ from, to, end, via, basis, confirmed }`. Basis is `work` (dates on a project), `job` ("from your time at …"), or `own word`. A role or project with dates gives them. An employer with one stay gives that stay; with several, and no role named, the skill is listed under the employer and not drawn. A project with no date inside a dated job is drawn quiet, "some time at …", over the job's years. A certificate date is a point, not use.

Spans never write `validFrom`, `lastPracticedAt`, years, level or freshness, and `practiceSpan` stays as rt-21 left it. Talk moments from `gather` stay a separate, quieter lane: "came up in talks". A skill with only those is never drawn as used. Ties that still wait are drawn with the drawing's "? Not yet" mark, so the career shows before every line is settled.

**Everything under it.** One function, `under(db, factId)` in `src/under.ts`, answers `GET /api/under/<id>` for the owner only. It returns the fact, its dates and how sure; `parts` grouped as employer, roles, clients, projects, results, technologies, certificates and education; `sources`, distinct, with counts and links; and `conflicts`. From a job it walks down. From a skill it walks back to works, spans and certificates. From a project: client, employer, role, technologies, results. From a client: employer, projects, technologies. From a certificate: giver, skills backed, work tied, and others from the same giver. Held pieces show as a count; withdrawn links do not show.

The other edge readers get the new edges too: the map (`connections`), `resumeFacts` and `bears` (`src/twin.ts`), `skills.ts`, sides and the interviewer. Each needs a look and a test. The public copy and neighbours stay as they are.

**Screens.** Build the approved drawing (O15), after `/plugin-hive:design` draws what it lacks (D8): hover and focus that explain (also by press), skill rows over the years, a job opened, Record views for jobs, projects, technologies and certificates, conflicts, the one-source list, empty places, and which sources are in. Movements go into `motion.yaml` first. Ariadne passes light and dark, phone and wide. PANT-4793 draws the automatic log.

### Slice 3: layers by themselves

Documents become passages first (D12): a `document` kind in `find`, `#line=` links, `LINKS` in `src/draft/claims.ts`, and a rule for which documents may be searched (not commit rows, not other people's words, not held). Then Sosia runs its own instance (D10, D11): the bundled Node starts a pinned Mnemosyne on port 0, with a `llama-server` and one small model. The instance folder is a cache, left out of backups and restores, deleted and rebuilt after a forget. A small wrapper watches the parent, and a start clears an orphan it can prove is its own. `meaning-sent.json` is keyed by instance, not address. Saves send `status` and `source_ref`, in small batches with a long timeout, in the background with progress. `localEmbedder` accepts a loopback server only when Sosia started it. The chat's `find` uses meaning on every engine. Settings shows the layers as on, building or off, with why.

### The voice, alongside (D13)

The training script converts its adapter to GGUF. The owner adds that file in Settings. The base model is a checked download with progress, kept outside `SOSIA_HOME`. `llama-server` serves it; `src/voice/rewrite.ts` rewrites per paragraph, takes links out and puts them back by code, keeps "not on file" word for word, and runs both checks of `voice-training`. A failed paragraph stays plain, and plain text is one press away. It learns only from `own` writing; writing since ChatGPT stays out unless typed in Sosia or cleared by the owner, and held pieces and other people's words stay out. Training stays outside the app and never starves other GPU work. The owner judges by blind cards. It ships only when forgetting a source turns the voice off.

### Upgrade of existing twins

PANT-4792 takes format 9. This takes format 10, because an older Sosia cannot parse a `link` row and must refuse the twin. The step gives every accepted role, project and outcome its employer edge from the employer it already names (D1), and copies the passages that named it onto the edge, so forgetting that paper removes the edge. An employer named but not on file is made as a fact without a yes. Matching then reads edges, and stops reading the attribute. LinkedIn roles are re-read from the stored export document, only where title and company match its row exactly. The step declares its row counts. Skills, certificates and clients accepted earlier get ties from the second reading only, because nothing on file says where they belong.

### What each release lets the owner see

- **Slice 1:** press "read my papers", watch it, stop it. Jobs show their employer and dates. Technologies and certificates wait under their job or are taken in, marked. The timeline still looks as today.
- **Slice 2:** the drawing. Each job opens to what was under it, skills sit in the years of the work, conflicts are questions with both sides.
- **Slice 3:** search finds document passages and finds by meaning, with nothing to install.
- **Voice:** replies in their own words, with plain text one press away.

### The owner's points

| Point | Approach | Slice |
| --- | --- | --- |
| O1 timeline from the beginning | links, then spans; talks apart | 1, 2 |
| O2 platform at two early jobs | one `used` link per job, two spans | 1, 2 |
| O3 certificates | giver, version, date, "no paper on file", typed entry | 1, 2 |
| O4 later vendor work | `used` and `under` to the work; grouped by giver | 1, 2 |
| O5 timeline look and touch | drawing, added hover and motion, Ariadne | 2 |
| O6 Record useful | `under` and Record views | 2 |
| O7 unused sources | LinkedIn rest and projects, website pages and PDF, what they said | 1 |
| O8 true knowledge base | a passage behind every fact and link | 1, 3 |
| O9 own Mnemosyne with levels | passages, instance, index; graph stays in `twin.db` | 3 |
| O10 no thousand clicks | grouped lines; auto widened to all kinds | 1 |
| O11 conflicts called out | one list, both sides with sources | 1, 2 |
| O12 auto on, can be off | rt-27, rt-28 | 1 |
| O13 log, undo, rate, train | rt-27, rt-28, links included | 1 |
| O14 own voice | add-on by file, serve, rewrite, check | alongside |
| O15 the UI | the drawing, plus its missing parts | 2 |
| O16 import before testing | slice 1; see question 2 | 1, 2 |

## 4. What Could Go Wrong

**The careful level may take in little of what matters.** A relation is often written in one paper only, and counting resume variants as one makes that more likely. Then the links wait, and "not 1000 clicks" rests on the card's per-job yes. Drawing waiting ties keeps the timeline full, but it must not read as settled. I do not know the share; `lookAuto` on the rich made-up career is a weak guide.

**The reader may tie a technology to the wrong job.** A heading does not mean everything below it happened there. A skills list at the end of a resume ties to nothing and must stay untied. Two sources of the same author can agree on the same mistake, and auto then takes it.

**Names split and merge.** One firm under two names makes two rows, and nothing lets the owner say "these are one" short of renaming. A product under three names is three skills. "Migration" at one employer merges across clients, because client is not part of identity.

**Some reader is missed.** A new change kind and new edges reach many places. A `switch` without a link branch, or a reader that counts an edge as proof, is a quiet bug.

**The layers are the heaviest install risk.** Extra native binaries, Mac signing not tried, an unreleased Mnemosyne, an English-only model, and a first index of up to an hour. **The voice** may change meaning in ways the checks miss, and its speed on a CPU is not measured.

**Releases out of step.** Auto accept is on by default in rt-27, but its screen is rt-28.

## 5. Dependencies and Constraints

- **PANT-4781, pull request 208 (rt-26):** open. It changes `linkedin.ts` and the LinkedIn source identity. Merge first.
- **Pull request 210:** open. It changes `career-cards.ts`, `record.ts` and adds `sourceHeld`. Cards and auto build on it.
- **PANT-4792 (rt-27):** in progress, format 9, rounds, log, undo, rating. It starts from 210. A story after it widens it to links and the other kinds.
- **PANT-4793 (rt-28):** backlog. Its "off at first" is outdated (D3).
- **Stories to extend, not double:** rt-05, rt-12, rt-16, rt-18, rt-19, rt-25, PANT-4635 (width). The voice reuses `voice-training` vt-13 and vt-14.
- **Rules:** nothing true without a yes; unknown is never no; held stays held; family health, legal and tax never go in; logos are not redrawn; made-up data only; `src/graph/` fixed in both places; a mirror writes nothing, so slice 1 needs an own twin.

## 6. Open Questions

Work starts on the recommended answers.

1. **Does auto run before its screen exists?** *No. rt-28's switch, log and undo ship with slice 1; until then nothing starts a round in the app.*
2. **Does slice 1 alone make O16 true?** *No. The data is in but the timeline looks as before. Tell the owner to judge after slice 2.*
3. **D1 says no accepted skill or client without an edge. What about a hobby, a freelance client or a skill no paper places?** *The rule holds where a source or the record says where it belongs. The rest is listed as "not tied to any work", with a way to tie it.*
4. **May a waiting tie be drawn on the timeline?** *Yes, with "? Not yet".*
5. **Does a card's yes for a job take its technologies too?** *Yes for ticked lines, each shown and each to untick.*
6. **Does an undated project borrow its job's years?** *Only as the quiet "some time at …".*
7. **Vendor as its own kind?** *No. Group by giver and name. A new kind rebuilds a table shared with GigRadar.*
8. **May the owner say two names are one?** *Yes: an alias for employers and skills, small story in slice 2.*
9. **Which model for documents that are not English?** *Ship the small English one, measure, and say so in Settings; word search still works.*
10. **Which text does chat keep after a rewrite?** *Both; the next turn is fed the plain one.*

## 7. Verification Strategy

Tests use made-up people and firms. Each slice passes `scripts/verify` and `scripts/check-public`.

- **Links:** a table test walks one link through suggest, card, yes, auto, undo, no, forget and re-read, and compares every table with the start. Two jobs with one skill stay two. A link before its job waits, then lands.
- **Agreement:** resume variants count one; two independent papers count two; each exclusion of PANT-4792 for links.
- **Truth:** a heading that does not govern a line makes no link; a span never changes years, level or freshness.
- **Upgrade:** format 8 and 9 to 10, every old yes unchanged, forgetting a paper removes the edges it proved.
- **`under`:** from each kind on the rich demo; held and withdrawn never show.
- **Screens:** Playwright at 390 and 1440, light and dark, keyboard and reader; Ariadne contrast and motion; `design-review` and `visual-qa`.
- **Layers:** a real instance in a test, not a fake server; kill the parent and find no process; forget, then search the folder's bytes for the word; package weight and a clean start offline on Linux and a Mac.
- **Voice:** rewrites built to break facts must all fall back to plain.

## 8. Scale Assessment

**Large.** About 40 source and screen files in slices 1 and 2 (my estimate), plus packaging for slice 3 and a new serving path for the voice. It changes what a twin can hold (format 10), crosses reading, deciding, forgetting, screens, packaging and process life, and depends on two open pull requests and two tickets. It needs a structured outline and horizontal and vertical plans before stories. Slice 1 should start with one thin path: one `link` from a made-up paper to a card, a yes, an undo and a forget, then widen.

Unknowns that could move the size: how often careful agreement happens, how well a model ties technologies to work, Mac packaging, and rewrite speed.

SCOPE_CLASS: single-epic

## Not done

- No code, no test run, no real twin opened. No claim here about what a real twin contains beyond the request's shapes.
- Not verified: `open` and `prove` on edge evidence; the 80% containment figure; speed and signing on a Mac; Windows.
- Not designed: the missing screens (D8), a training screen, training on a Mac, crawling a website by its links, merging two facts.
- Not run: grill, the collaborative review this skill asks for in full mode, stories, `epic.yaml` changes.
