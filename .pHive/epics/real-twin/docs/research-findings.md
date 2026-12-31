# Real twin: research findings

Raw findings for the design discussion. Nothing here is decided.

- **S** is this repo, read at `2da7cc6`. **G** is GigRadar's live checkout, read at `efa271b1`. G is private; only its code paths are named here.
- No counts, names or text from anybody's twin are in this file. Words like "some" and "most" stand in for counts that were given to the planner separately.
- "Found" means read in code or measured. "Idea" means proposed by this research.

## 1. Why the roles have no dates

**Found**

- The dates are in the graph, but in a form the date fields refuse. Each role carries `attributes.start` (and most `attributes.end`) as LinkedIn writes them, for example "Mar 2019". `valid_from` and `valid_to` stay empty.
- The check accepts only `2019`, `2019-05` or `2019-05-04`: S `src/graph/store.ts:257`, used by `dateAttribute` at `:274-276`. G has the same code in `src/lib/experience-graph/store.ts:274-277`. The v2 upgrade has the same gap: S `src/graph/schema.ts:234`.
- GigRadar copies the text as it stands: G `src/lib/career-graph/ingest.ts:85-96` and `:117`.
- A fact's detail shows the raw text (S `src/twin.ts:421-422`). The timeline and the facts list read only `valid_from` and `valid_to` (S `src/owner.ts:92`, `:126`), so they call the same role undated.
- Second cause: the graph was filled from an early tree that held LinkedIn only. The large tree, with the documents in it, was written later, and the graph step (G `ingest.ts:841`, tree part `:855-859`) was not run again. So no role in the graph rests on a document.
- When sources disagree, the tree import keeps `dateVariants` and sets no date: G `ingest.ts:91`. G `gaps.ts:95-103` calls that "conflicting", and S `src/graph/interviewer.ts:627` can ask about it.
- The tree compares date text exactly. "2019", "Jan 2019" and "01/2019" count as three different answers. A good part of the disagreements goes away once the dates are read properly.
- Tailored resumes give one job different titles, and many files are exact copies of each other. Counting files would let one resume vote many times.
- Projects read from repos can carry first and last commit dates (G `ingest.ts`, `importRepo`), but older imports lack them, and those attribute names never reach `valid_from`.
- GigRadar already has owner rules `set-dates`, `same-employer`, `not-employer`, `rename` and `remove`: G `src/lib/profile-ingestion/overrides.ts:30-42`, applied on read in `profile-store.ts:23-33`.

**Trap: a wholesale import would merge different jobs.** A node's key is its kind and name (S `src/graph/store.ts:65-68`, UNIQUE(kind, key)). The same title at two employers becomes one role with mixed dates and evidence.

**Idea: the rule**

1. Read every date into ISO. `linkedInDate` (S `src/material/linkedin.ts:116`) does most forms; it lacks `MM/YYYY`, "Present" and seasons.
2. Compare at the precision both sides share, with `comparePartialDates` (S `src/graph/store.ts:268`). "2019" and "2019-05" agree; keep the finer one.
3. A job is its employer plus an overlapping date range. The title is a label on it. Other titles are kept as "also called".
4. Count one vote per distinct file hash, never per path. LinkedIn and the owner's own words weigh more than a tailored resume.
5. Offer the winner when it has at least twice the votes of the next one. Otherwise ask, and show both with their sources.
6. An owner's answer beats every vote. A date chosen by the rule is still a suggestion.

**Smallest first step:** read the date text into `valid_from` and `valid_to`. It dates the roles already in the graph without any new import. CLAUDE.md asks for the fix in both copies of the graph code. Doing it in Sosia's import as well makes it show on a mirror even if GigRadar is not changed.

## 2. How Sosia could receive the tree and the originals

**What GigRadar offers today**

| Way | What it gives | Limit |
|---|---|---|
| MCP `get_profile_tree` | the whole tree | no paging, several MB in one answer: G `src/mcp/tools/profile.ts:10-20` |
| MCP `search_profile` | matching parts | at most 50: same file `:21-28` |
| MCP `get_corpus_status` | one row per source file | a list only: `tools/career-graph.ts:146-165` |
| MCP `list_resumes` | id, label, time | never the text or path: `tools/config.ts:357-383` |
| MCP `list_episodes`, `get_episode` | recordings with text | works now: `tools/episodes.ts:98-132` |
| HTTP | nothing for profile or resumes | routes in `src/app/api` |
| Command line | `profile:ingest`, `graph:ingest`, `graph:status` | no export: `package.json:41-49` |

- MCP runs over stdio only, so the caller must be able to start GigRadar's program.
- Resumes are encrypted. `loadResume` (G `src/lib/documents/resume-store.ts:130`) opens them with the vault key (`src/lib/security/vault.ts:204-239`). Sosia must not hold that key, so GigRadar has to hand them over opened.

**Idea: one small export in GigRadar.** `npm run profile:export -- --out <folder>` writes:

- `manifest.json`: format number, time, and a hash per part.
- One file per employer: roles, projects, dates by source, each source as a file hash plus the quoted passage's place.
- `files/<hash>`: the original documents and the opened resumes. Files are readable by the owner only, and a second run writes only what changed.

It applies the owner's rules first. Without the passages the tree is a small fraction of its size, because Sosia can find each passage again in the original.

On the Sosia side: `src/material/gigradar-profile.ts` reads that folder and makes suggestions. It never opens GigRadar's database, which the repo's adapter rule requires.

**Other routes**

- *Paged MCP tool* (`get_profile_tree` with employer and after). Good for a live link. Does not carry originals. Fine as a second step.
- *Sosia reads the folders of originals itself*, through intake (S `src/intake.ts`). Needs no work in GigRadar. It accepts `.pdf .docx .txt .md` and captions (`:69-71`); `.doc`, `.odt`, `.html` and loose LinkedIn CSV files are passed over. It loses GigRadar's reading, so every document would go through a model again (section 4).

**Recommendation:** export for the tree and the resumes; intake for originals the owner points at. Same hash means same document, so using both adds nothing twice.

## 3. What an `own` twin needs so GigRadar can keep feeding it

Whether to go `own` early is not decided. This lists what it would take.

**What the import does today.** It builds a new `twin.db` from GigRadar's rows, ids included, and replaces the old file. Tables: S `src/import-gigradar.ts:18-20`. It refuses an `own` twin (`assertReplaceable`, `:75`). A feed must add to a living file instead.

**Matching.** After the change ids drift apart, so match by meaning and keep a map from GigRadar's ids to Sosia's:

| Table | Match by |
|---|---|
| `career_nodes` | kind and key (but see the trap in section 1) |
| `career_edges` | from, to, relation, after mapping both ends |
| `career_skill_versions` | skill and version |
| `career_evidence` | target, source and passage, after mapping the target |
| `career_facets` | node and facet |
| `episodes` | source and external id |
| documents | file hash |
| `consolidation_proposals`, `interview_*` | turn into suggestions and an interview recording |

**What breaks or needs care**

1. **Truth.** GigRadar marks some rows as confirmed by the owner. Upserting them would make things true in Sosia with no yes given in Sosia. Either the yes in GigRadar counts (an owner decision) or they arrive as suggestions.
2. **Refusals.** A refusal is remembered per source: `fingerprint`, S `src/record.ts:98`. The same role from the next document asks again. LinkedIn works around it with `sameAs` (S `linkedin.ts:225`). A feed needs one rule for all sources.
3. **Dates are not in the fingerprint.** A second date for the same fact from the same source looks already seen, so it is never offered.
4. **Forgetting.** `keptOut` guards added files (S `record.ts:161`) and the import has its own check. A feed must run the check on every document, recording and quote.
5. **Withdrawn facts.** An upsert does not bring a withdrawn fact back. That is right and needs a test.
6. **Deletions in GigRadar.** An upsert never sees them. Offer "GigRadar no longer has this" as a question; do not remove by itself.
7. **Links and sides.** `sosia:fact/N`, choices and sides hang on ids. They stay good if the first `own` file is the last mirror with its ids kept.
8. **The "everything from GigRadar" side.** `fromGigradar` is true only for a mirror (S `src/sides.ts:59`). On an `own` twin that rule stops applying with no warning. Pieces that relied on it become "no side" and drop out of every side's answers. That fails safe (nothing leaks between sides), but the twin seems to forget. Needs an origin kept per piece.
9. **Indexes.** The import refreshes search, held-back text and recordings for the whole file. A feed must do it per piece.
10. **The hourly job** calls the import, which will fail on an `own` twin. It must call the feed.

**What `src/switch.ts` assumes**

- The twin equals GigRadar table by table, every link opens, no difference that matters is left.
- GigRadar has asked Sosia for at least two weeks. The table for this, `sosia_asks`, exists on GigRadar's `dev` branch but not in the live checkout, so the two weeks have not started.
- No interview sessions or proposals are waiting (`:105-107`). The planning notes treat this as a stop in force; it is not at the moment.
- The owner says so with `--solid` (`:144`). The way back lasts 14 days (`:15`) and puts the old snapshot in place of the twin.
- There is no "go early" path and no window for any of it; command line only.

**The big conflict.** GigRadar's half of the switch (so-25, PANT-4191) freezes its career tables once Sosia is `own`, and empties them after two weeks. A GigRadar that keeps feeding Sosia is the opposite plan. Decide this before building either. A clean split could be: GigRadar keeps collecting (documents, recordings, the tree) and stops deciding (career facts).

## 4. How material becomes facts, and grouping it

**Found**

- The path is `suggest` (S `src/record.ts:176`), then the owner's yes or no in `decide`, then `acceptOne` (`:350`). `decide` already takes many answers in one transaction.
- A model reads each document in parts of 12,000 characters, up to 30 suggestions a part (S `src/material/suggest.ts:20-22`). Repeats are removed only inside one document. A folder of similar resumes would ask the same thing again and again, and pay for it each time.
- A change can be a new fact or a line of evidence (`ChangeSchema`, S `record.ts:38`). It has no employer, no link to another fact, and no "only change the dates". A yes to a role writes no `role_at` edge.
- Dates that differ do not count as a dispute (`againstOf`, S `src/owner.ts:459`).
- Review by talking groups by fact, eight at a time (S `src/review.ts:21`, `:94`, `:145`). Nothing groups by employer.
- LinkedIn names a job "Title at Company" (S `linkedin.ts:148` on). GigRadar uses the bare title. Taking both gives two facts for one job.

**Can hundreds be grouped? Yes.** The tree already holds employer, role, project and source for each item, so plain code can group them with no model.

**Idea: one career card per employer**

- Shows the employer, the dates with their votes ("5 documents say 2019 to 2022, 1 says 2018"), the titles used, and the projects as a list with ticks.
- One answer writes the employer, the role, its dates, the edges and evidence from every source, in one transaction.
- Close dates become a question on the card.
- Order: employers named by the most distinct documents first. Anything found in a single document stays in the searchable archive and is not asked about unless looked for.
- Items with no employer go to a separate "where does this belong?" card, last.

**Needs:** a grouped change (or a group id on suggestions), the employer in a role's identity, edges on yes, several evidence lines per yes, and refusals that hold across sources.

**Limit to keep:** ap-23 forbids a button that says yes to everything, and a test checks it. A card must show what it holds, open every line, and count only for itself.

## 5. The timeline

**What it draws** (S `web/src/screens/Timeline.tsx`)

- Bars for roles, projects and education only (`:23`). No employers, certificates, wins or deployments.
- A bar's label is the fact's name. The employer is not shown.
- Everything without `validFrom` goes to `undated` (`:123-139`) and is printed as one long sentence of names. With no role dated, that sentence is most of what the owner sees.
- No end date draws the bar to the right edge. That is right for a present job and wrong for an unknown end.
- Five ribbons (`:22`), chosen by number of sources (S `src/connections.ts:273`).
- Only recordings give a moment a date (S `connections.ts:158`). Evidence from documents, LinkedIn and repos has none. So the ribbons show when recordings were made, not when the owner did things.

**What counts as junk**

| Seen | Why |
|---|---|
| Projects with package-like names | repo folder names taken as project names; most projects are of this kind |
| Ribbons for everyday words | one-word skills are matched as whole words anywhere in talk |
| Ribbons squeezed at one end | recordings cover a short recent time |
| A long list of undated names | section 1 |
| The same job twice | two naming rules, section 4 |

**Missing:** mail and manual episodes are not searched for themes (`CHECKED_SOURCES`, S `src/index-recordings.ts:18`).

**What the drawing promised** (`.pHive/design/app-look/3-timeline.html`): a few bars labelled "Title, Employer" over ten years, five ribbons that visibly grow and fade, a picked moment with its words, and sentences such as "It grew when X faded, and the two often meet". The code has the ribbons and the moment. It lacks the employer label and those sentences.

**Ideas, in order of effect**

1. Date the roles (section 1).
2. One row per employer: role bars on it, projects inside.
3. Replace the sentence of names with a short "place these" tray that asks a few at a time.
4. Leave repo projects out until the owner names them or they are tied to a role.
5. Let document evidence take the time range of the role it supports. Draw it lighter and say so; ap-26 forbids guessing a date.
6. Separate "still going" from "end not known".

An earlier Ariadne pass already found that at 390 px the bars lose their names and the rows drift (PANT-4404).

## 6. Voice: work, friends, or both

**Found**

- The prompt says nothing about who is being written to: `VOICE`, S `training/voice.py:31`. `cards` does know: `WHO` (`:192`) names a friend, a boss, a client and so on. That is saved as the card's `to`, and the model never sees it.
- An answer is first, second, neither, later or fixed (S `src/voice/store.ts:43`). There is no way to say "both, for different people".
- `pairsOf` and `lessonOf` (S `src/voice/cards.ts`) treat one version as better than the other. When both are right for different people, that teaches the model something false.
- `lessonOf` has no measure for smileys.

**Smallest change**

1. A new step in `VOICE_STEPS` (S `src/voice/store.ts:23`): a table `fits(card, version, for, at)`, add-only, the latest counts, with `for` one of work, friends, both, neither.
2. `POST /api/voice/fits`.
3. Two switches under each version: "For work" and "For friends". Both may be on. They are separate from "this one is me".
4. A pair is made only inside one audience. If one version is for work and the other for friends, both are kept as good examples and no pair is made.
5. A new optional field in the deck, guessed from `WHO`: boss, client, colleague means work; friend, brother or sister, parent means friends. Old decks still load.
6. The prompt gains "for work" or "for friends" once there are labelled examples. Until then, a plain rule can remove smileys from work drafts. That is a rule, not training, and the screen should say so.

Backup and restore check the format number of `voice.db`, so they must learn the new one.

**How it relates to sides.** A side (S `src/sides.ts`) decides what may be told, and has tone rules. An audience decides how it sounds. They are different; a side can have a default audience. The voice epic says writing gets no side; an audience label keeps to that. `versions` already has a column called `side` meaning first or second, so do not call the new thing "side".

**Knowing the audience of past mail.** Not possible from what is stored. `Mail` (S `src/material/mail.ts:6`) never reads the recipient, `WritingInput` (S `src/writing.ts:26`) has no place for it, and addresses are masked. Idea: at collection, work out a label from the recipient (a company domain, a personal mail provider, a contact group), store the label only, never the address. Old pieces get it by collecting again and matching on source and external id. Free-mail addresses can be clients, so the label is a guess the owner can correct. `writing.db` has no upgrade path yet; vt-07 plans one. The collector that reads mail is not in this repo.

## 7. Data layers

| Layer | Today | Gap |
|---|---|---|
| Archive | originals by hash in `files/`, text in `documents` (`own` only) | GigRadar's originals and resumes are not in it; recordings are text only, no sound |
| Word search | `find_index`: facts, evidence, recordings | **documents are not searchable** |
| Meaning (vectors) | own Mnemosyne instance through S `src/meaning.ts` | same three kinds only (`:27`, `:35`); sync is started by hand |
| Graph | `career_*` in `twin.db` | sections 1, 3 and 4 |
| Voice | `writing.db`, `voice.db` | no audience |
| Choices | `choices.db`: sides, refusals, forgotten | refusals per source |

ARCHITECTURE.md:226-237 names four ways of keeping things: files, database, index, voice. "An index says where, the record says what." That holds up; the work is filling the layers.

**Documents gap.** A document can be opened but not found until a line of it becomes evidence. Add a `document` kind, cut into passages with line numbers, to the word index, the link pattern and the Mnemosyne layer, with the same hold and forget rules. This is what makes "keep everything, ask about little" work.

**GigRadar recordings.** Circleback recordings are carried and searchable. Mail and manual episodes are carried but have no passages, so they are not. On an `own` twin new ones stop unless a feed brings them.

**Limits**

- 50 MB a file (S `src/material/read.ts:22`).
- Word search ranks the newest 4,000 matches when there are more (S `src/twin.ts:77`). The target is 200 ms at 100,000 passages. Documents would add many passages; measure again.
- Mnemosyne calls wait 2 seconds (S `meaning.ts:25`), and the same wait covers saving batches of 500. Likely too short when it also computes vectors. Not tested.
- Each sync reads every piece again (`searchablePieces`, `:243`).
- A backup stores each file as one value, so a single database near 1 GB would not fit.

**What the installed app needs for Mnemosyne.** Nothing in `scripts/package*` includes it and no screen mentions it. It needs: a way to install or find an instance of its own, on this computer only; start and stop with the app; a free port, not a fixed one; an embedding model (a local one, or none, which gives words only); a sync after each change; and one line in Settings that says whether it is on. Search by words must keep working without it.

## 8. Stories and tickets this touches

| Story | State | Meaning for this epic |
|---|---|---|
| so-08 | deferred by the owner on 2026-12-28, "Resumes are GigRadar's job" | about *making* resumes; reading them in as sources is a different thing, confirm |
| so-15 | pending, code built, refuses today | the switch; section 3 |
| so-24 | pending, code built, waits on a drawing | interviews in Sosia |
| so-25, PANT-4191 | in review | freezes and empties GigRadar's tables; conflicts with a feed |
| ap-22 | done | LinkedIn import; naming rule and `sameAs` |
| ap-23 | done | no yes to everything |
| ap-26 | done | timeline; never guess a date |
| ap-28 | done | says "No resumes: GigRadar makes those" |
| vt-04 | epic file says pending, the story says done | fix the record |
| vt-07 | pending | say what is yours; natural place for the audience of old writing |
| vt-08, 09, 15, 16 | pending | training and use; must know about audience |
| PANT-4635 | open | layout passes; the timeline work belongs with it |
| PANT-4404, PANT-4398 | recorded | timeline on a phone; waiting rows |

No story was found for: a GigRadar feed or export, reading dates, career cards by employer, searching documents, an audience label, Mnemosyne in the installed app.

## inconsistency_risk_signals

1. **"Roles have no dates."** The dates are there as text. Planning a date interview first would ask for what is already known.
2. **"GigRadar keeps feeding" against so-25**, which freezes and empties GigRadar's tables. HIGH.
3. **"Nothing becomes true without the owner's yes" against rows GigRadar marks as confirmed.** Whose yes counts is not written down. HIGH.
4. **"Resumes too" against "No resumes"** in so-08 and several app stories. Making and reading are mixed up in the wording.
5. **No yes to everything (ap-23) against grouped cards.** A card with many ticked lines gets close to it.
6. **Two identities for a job:** bare title against "Title at Company". Neither includes dates.
7. **"A no never comes back" is true per source only.**
8. **The side for GigRadar's material stops applying on an `own` twin.** It fails safe, but answers get thinner with no warning.
9. **No path in `twin.db`** (the intake rule) against `corpus_sources`, which carries paths over from GigRadar.
10. **"Side" has two meanings** (a side of life, and version 0 or 1), and audience would be a third if named badly.
11. **The voice lesson assumes one right version.** The owner says both can be right.
12. **ARCHITECTURE.md says search by meaning is built.** The installed app cannot get it.
13. **Notes say interviews block the switch.** None wait now; what blocks it is that the two weeks have not started.
14. **The drawing's labels and sentences are not in the timeline**, though ap-26 is marked done.
15. **vt-04 has two different states** in the epic file and the story.

## Suggested order

1. Read dates into ISO, in both copies.
2. Timeline: employer label, tray in place of the sentence, repo projects out.
3. Voice: `fits` table and two switches. Independent of everything else.
4. Owner decisions: early `own`, whose yes counts, what happens to so-25.
5. Search documents.
6. GigRadar export and Sosia's adapter.
7. Career cards by employer.
8. Feed for an `own` twin, with sides and refusals fixed first.

Steps 1 and 2 work on a mirror. Steps 5 to 8 need an `own` twin to be of use.

## VALIDATION NOTE

- Read from code and measured with read-only counts. No tests were run and no file but this one was changed.
- The writing store was not opened, and no `SOSIA_HOME` was opened or listed. Statements about the twin's content come from GigRadar's side and from the import code.
- Not tested: Mnemosyne's wait on large batches, search speed with documents added, the size of an export.
- No outside documentation was used; every claim is about these two codebases.
