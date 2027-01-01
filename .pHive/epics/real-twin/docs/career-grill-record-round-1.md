# Grill Record — real-twin (the career is in the twin)

**Source draft:** `.pHive/epics/real-twin/docs/career-design-discussion.md`
**CONTEXT.md substrate:** present
**inconsistency_risk_signals:** present (`career-research-brief.md`, 28 signals)
**round_number:** 1
**unresolved_count:** 34
**Generated:** 2026-12-31T17:23:29Z

Run by the tpm persona, who did not write the draft. Read against `career-request.md` (O1-O16, D1-D18), `.pHive/CONTEXT.md`, `CLAUDE.md`, `docs/ARCHITECTURE.md` and the code on this branch. D15-D18 are newer than the draft. No code was run, no twin was opened, and pull requests 208 and 210 and tickets PANT-4792 and PANT-4793 were not read: what the draft says about them is taken as said.

"L" is a line of the draft. Code is cited as `file:line` on this branch.

## Summary

- Vocabulary mismatches: 4 findings
- Hidden assumptions: 12 findings
- Unresolved tensions: 13 findings
- Convention violations: 3 findings
- Posture mismatches: 2 findings

The test the draft has to pass: the owner opens the app after slice 1 and sees their first jobs with the platform used there, in those years. As written, the answer is no (U1, U2, H8, H2).

## Vocabulary mismatches

- **V1** — "accepted", "taken in", "on file", "`proposed`" and "yes" are used for one thing and for different things.
  - Draft location: L44 ("It does not confirm the ends"), L45 ("The edge stays `proposed` … Never `owner_confirmed`"), L62 ("both ends on file"), L104 ("are taken in, marked")
  - Reference: CONTEXT.md "Confirmed — the owner said yes to it"; the graph has three states, `inferred`, `proposed`, `owner_confirmed` (`src/graph/schema.ts:116`); D1 says "accepted … has no edge"; brief signals 2 and 11
  - Question for planner: for each of fact, edge and end of a link, which stored state does "on file", "accepted" and "taken in" mean, and does a `proposed` edge count as the edge D1 asks for?

- **V2** — "link" and "under" each name two things.
  - Draft location: L28 (`do: "link"`), L37 ("links get their own cap"), L96 ("takes links out and puts them back", meaning addresses), L29 (`rel: "under"`), L84 (`under(db, factId)`, `/api/under/<id>`)
  - Reference: CONTEXT.md "Link — an address such as `sosia:fact/12`"; the draft also says "tie" and "relation" for the new claim
  - Question for planner: which one word names the new claim everywhere (code, screens, stories), so it is never read as an address, and which name does the walk function get so it is not the relation `under`?

- **V3** — Three wordings for "we have no paper", next to two for "undecided".
  - Draft location: L74 ("No certificate paper on file"), L82 and L160 ("? Not yet")
  - Reference: O3 says "no paper found"; CONTEXT.md "Unknown — not on file"; brief signal 5 ("Not yet", "not proven yet", "Not on file"; automatic is none of them)
  - Question for planner: what are the exact words for a certificate without its paper, a tie that waits, a tie taken in automatically, and a tie with one source, and where is that list kept?

- **V4** — "round" and "card" already mean voice things.
  - Draft location: L45 ("PANT-4792's rounds"), L62 ("in the same round"), L96 ("blind cards"), L132 ("the card's per-job yes")
  - Reference: CONTEXT.md "Round — five cards dealt together", "Card" (voice) against "Career card"; D17 "a hand of cards"; brief signal 3
  - Question for planner: what is an automatic pass called in code and on screen, so a "round" of auto accept is not confused with a round of voice cards?

## Hidden assumptions

- **H1** — The draft assumes a document has headings that code can find.
  - Draft location: L37 ("named in the passage or in the heading above it", "`partsOf` repeats the last heading")
  - Why this matters: `partsOf` splits plain lines at 12,000 characters and knows no heading (`src/material/suggest.ts:166-178`); documents are extracted lines of PDF, Word and HTML. Today the employer check looks at the whole text, not the passage (`suggest.ts:249`). If a heading cannot be told from a line, either no link passes the check (everything waits untied) or the check falls back to "anywhere in the document" and ties a technology to the wrong job. A table on a web page (O7) has no heading at all.
  - Question for planner: what is a heading in extracted text, by which rule, and what happens to a line whose job stands 300 lines above it, or in a table cell?

- **H2** — The draft assumes links are answered on a career card in slice 1.
  - Draft location: L43 ("take links as lines under their role or project"), L104 ("wait under their job"), L132 ("rests on the card's per-job yes")
  - Why this matters: career cards have no screen (`docs/ARCHITECTURE.md:512`; nothing under `web/src` calls `/api/career-cards`). `groupLines` drops every change whose kind is not employer, role, project or outcome, and every change that is not a fact or evidence (`src/career-cards.ts:139`, `:146`). Without the card, each link is one row on Waiting (`src/owner.ts:477-483`): a job with thirty technologies is thirty yeses.
  - Question for planner: on which screen, in which slice, does the owner say yes to a job with its technologies in one press, and is rt-18 inside slice 1?

- **H3** — "Nothing doubles" on a second reading is asserted, not shown.
  - Draft location: L49 ("facts said before are `seen`, so nothing doubles")
  - Why this matters: the new prompt is meant to find the employer more often. A role, project or outcome read before without an employer and now with one is not the same identity (`src/suggestion-identity.ts:191` compares employers exactly), so `askedBefore` does not find it (`src/record.ts:147-155`) and a second row is made. If the first had a yes, an unscoped confirmed fact and a scoped waiting one stand side by side. A model also words names differently between readings.
  - Question for planner: which cases does the re-read test cover (employer gained, name reworded, summary reworded after a no), and what is the expected row count for each?

- **H4** — The upgrade assumes stored passages name the employer.
  - Draft location: L100 ("copies the passages that named it onto the edge")
  - Why this matters: a kept passage need not name the employer; `asWritten` only checked that the name stands somewhere in the document (`suggest.ts:249`). So the edge gets a passage that does not say where the work was, which is exactly what L37 forbids for new links, or it gets no passage and nothing removes it when the paper is forgotten.
  - Question for planner: what evidence does an upgrade edge carry when no stored passage names the employer, which state does that edge get, and does forgetting the paper still remove it?

- **H5** — LinkedIn roles already accepted are assumed to be repairable in place.
  - Draft location: L100 ("LinkedIn roles are re-read … only where title and company match its row exactly"), L175 ("every old yes unchanged")
  - Why this matters: such a role is on file under the name "Title at Company" with no employer (`src/material/linkedin.ts:140`). Giving it a title and an employer renames a fact the owner confirmed and changes its key. If the same job is also on file from a resume, there are now two confirmed facts for one job, and "merging two facts" is listed as not designed (L193). A `used` link to that job then matches one of them, or neither.
  - Question for planner: after the upgrade, how many facts does one job have that came from LinkedIn and from a resume, which one do links attach to, and does "every old yes unchanged" still hold?

- **H6** — An employer made by the upgrade is assumed to be harmless.
  - Draft location: L100 ("An employer named but not on file is made as a fact without a yes")
  - Why this matters: forgetting removes a fact only when evidence on it goes (`src/forget-twin.ts:112-123`). A node made with no evidence never qualifies, so the firm's name from a forgotten paper stays in `career_nodes`. It also appears as a fact waiting for a yes that no source backs.
  - Question for planner: what ties an upgrade-made employer to the paper its name came from, so forget removes the name, and what does the owner see for it?

- **H7** — "A span never changes years" is assumed true of today's reader.
  - Draft location: L82 ("Spans never write … years … and `practiceSpan` stays as rt-21 left it"), L174 (test: "a span never changes years, level or freshness")
  - Why this matters: `/api/facts` already gives `practiceSpan` the dates of every project joined by `uses_skill` or `practiced_in`, with no look at the edge's state (`src/owner.ts:148-157`, `:189`). The first `used` link to a dated project changes a skill's `years`, including a link taken in automatically.
  - Question for planner: do years change when a `used` link to a dated project lands, by the owner's yes and by an automatic one, and if they must not, which reader changes?

- **H8** — The draft assumes a second independent source exists for the first jobs.
  - Draft location: L62 ("the same pair of ends"), L68 ("80% containment … errs toward one source"), L132 ("I do not know the share")
  - Why this matters: a resume grows by adding at the top; the lines about the first jobs are the same in every version, so all resumes count as one source for exactly the jobs O1 and O2 are about. LinkedIn's skills list ties to no job. The website and its resume PDF may also count as one (L72). Then every early tie has one source, `careful` takes none, and by the request "a line with one source … is listed quietly, never as a task".
  - Question for planner: for a first job named only in resumes and on the website, which sources count, does `careful` take its technologies, and if not, where does the owner meet them?

- **H9** — The reading of everything is assumed to be one press and a wait.
  - Draft location: L72 (notes, interview answers, then recordings), L76 ("A route over `readAll` to start, watch and stop"), L104
  - Why this matters: `readAll` asks three at a time and stops after three failures in a row (`src/material/read-all.ts:19-21`); several hundred papers in parts of 12,000 characters, plus recordings, go to the owner's own plan, which has limits. The draft does not say how long this takes, what the owner sees when the plan runs out, whether the app must stay open, or what starts the automatic pass afterwards.
  - Question for planner: from pressing "read my papers" to the first job showing its platform, what are the steps and the rough time, and what does the owner see at a plan limit?

- **H10** — The way back to GigRadar is not mentioned.
  - Draft location: L100 (format 10), L151 (rules)
  - Why this matters: after the switch fourteen days remain to go back (`docs/ARCHITECTURE.md:535`). A twin of format 10 holds claims and edges GigRadar never had, and an older Sosia refuses it (`src/home.ts:75`).
  - Question for planner: if slice 1 is released inside the fourteen days, what becomes of links, automatic acceptances and upgrade edges when the owner goes back?

- **H11** — Code is assumed to know that a source "is the certificate itself", and that a version does not split a certificate.
  - Draft location: L63 (`sameCertificate`: giver, number, date), L74 ("A `version` attribute", "when no source is the certificate itself; the reading flags that")
  - Why this matters: a model's flag is the only thing behind "no paper on file". Version is not part of a certificate's identity, so two versions of one certificate with missing numbers merge into one row (`src/record.ts:404-410`) and one version is lost. O3 says the version of the owner's own certificate is not certain.
  - Question for planner: by what rule is a document the certificate's paper, and when two sources give two versions, is that one certificate with a conflict or two certificates?

- **H12** — "One stay with two titles" is assumed to be a conflict.
  - Draft location: L70
  - Why this matters: a promotion is one stay with two titles. Cards already keep one line per title (`src/career-cards.ts:220`). If every promotion is a conflict, auto never takes those jobs and the owner gets a question for the most common shape of a career.
  - Question for planner: what tells two titles in one stay (a promotion) from two sources that disagree about one title?

## Unresolved tensions

- **U1** — The draft keeps the years out of slice 1; D15 puts them in.
  - Draft location: L78-82 (`src/spans.ts` under slice 2), L104 ("The timeline still looks as today"), L113-114 (O1, O2 in "1, 2"), L158 (question 2: "No … judge after slice 2")
  - Tension: D15 and D18 say the owner starts testing after slice 1 and must see O1 and O2 there. Today's timeline reads only `/api/facts` and `/api/themes` and draws no skill as a bar (`web/src/screens/Timeline.tsx:134-150`, `:180-186`), so slice 1 needs the span reader, a route and a change to that screen, none of which the draft's slice 1 lists.
  - Question for planner: which parts of slice 2 (spans, the route, talk-only shown quieter and apart) move into slice 1, and what exactly does today's timeline draw for a technology used at two jobs?

- **U2** — Ties that wait: drawn in slice 1 or not?
  - Draft location: L82 ("Ties that still wait are drawn with the drawing's '? Not yet' mark"), L160 (question 4), L132
  - Tension: the "? Not yet" mark belongs to the drawing, which arrives in slice 2. By H8 most early ties will wait. If slice 1 draws only what was taken in, the first jobs stay bare; if it draws waiting ties on today's look, there is no agreed mark that keeps them from reading as settled.
  - Question for planner: in slice 1, is a waiting tie drawn over its job's years, with which mark, and who approves that mark?

- **U3** — Slice 1 now has screens, and every drawing step is in slice 2.
  - Draft location: L88 ("after `/plugin-hive:design` draws what it lacks … Ariadne passes"), against L42 (Waiting wording), L70 (conflicts on Home), L72 (website pages), L74 (typed certificate), L76 (reading progress), D15 (years), D17 (switch, log, undo)
  - Tension: D8 says what the drawing lacks is drawn before it is built; the owner's rule is tokens and drawing before the first screen. Seven surfaces land in slice 1 with no drawing step before them.
  - Question for planner: which slice 1 surfaces are drawn and checked for contrast and motion before they are built, and where does that step sit in the order?

- **U4** — D16 asks for the website's pages from one address; the draft says the opposite.
  - Draft location: L72 ("the owner adds page addresses or files"), L193 ("Not designed: … crawling a website by its links")
  - Tension: D16 lists the pages of the same site and takes them with one press. Today's fetcher follows nothing (`src/material/page.ts:2-3`), CONTEXT.md says "no followed links", and the brief leaves open whether the site renders without scripts.
  - Question for planner: how are a site's pages listed (which links, how deep, how many), what if the site needs scripts, and does every page count as one source with the resume PDF?

- **U5** — The automatic log's screen is in two slices at once.
  - Draft location: L88 ("PANT-4793 draws the automatic log", under slice 2), L125 (O13 "log, undo, rate, train" in slice 1), L142, L157
  - Tension: D17 puts switch, log and undo on a screen in slice 1 and lets judging by cards follow in slice 2. The draft's table puts rating in slice 1 and its screen list puts the log in slice 2. PANT-4793 is still in the backlog and PANT-4792 is in progress.
  - Question for planner: which of switch, log, undo, redo and rating ship in slice 1, on which screen, and which ticket carries each?

- **U6** — D1 and D18's answer 3 cannot both be a test of "done" on an existing twin.
  - Draft location: L100 ("Skills, certificates and clients accepted earlier get ties from the second reading only"), L159 (question 3: "listed as 'not tied to any work'")
  - Tension: D1 says slice 1 is not done while an accepted skill or client has no edge. Earlier skills get ties only if the second reading finds one and the tie is then accepted; the rest sit in a list. So either D1 fails on every real twin, or the list counts as meeting it.
  - Question for planner: what is the checkable sentence for D1 after D18: which accepted facts must have an edge, which may stand in "not tied to any work", and does a waiting or `proposed` tie count?

- **U7** — Undo either blocks or loses.
  - Draft location: L46 ("Its 'a later yes changed this' guard looks at both ends")
  - Tension: today a yes cannot be taken back while a later yes touched the same fact (`src/record.ts:1017`). With links, taking back a job means taking back each of its ties first: thirty presses for one job, against O10. Without the guard, a take-back that deletes the fact (`record.ts:1070`) deletes its edges by cascade (`src/graph/schema.ts:152-153`), the link rows still say "yes", and their evidence rows stay with nothing to hang on. O13 asks that an automatic acceptance be undone and done again; a job and its ties taken in one pass (L62) meet the same guard.
  - Question for planner: when the owner takes back a job with ties, by hand or from the automatic log, how many presses is it, what happens to each tie and its evidence, and can it be done again?

- **U8** — One use, three possible far ends.
  - Draft location: L31 (`used` at "a role, project, client or employer"), L62 ("the same pair of ends"), L80
  - Tension: one paper ties a technology to the employer, another to the role, a third to a project there. They do not name the same pair, so they never agree and nothing is taken in. If each is accepted, one use is three edges, three card lines and overlapping spans.
  - Question for planner: do an employer, a role at it and a project under it count as agreeing ends, and which single edge is stored and drawn?

- **U9** — A certificate's skills travel two ways.
  - Draft location: L42 ("A certificate's `skills` become `backs` links")
  - Tension: the `skills` field stays in the schema and the prompt (`src/record.ts:52`, `suggest.ts:65`), and a yes to the certificate already makes the edge as the owner's, with no question of its own (`record.ts:726-731`). As links, each skill of each certificate is its own claim with its own yes. The draft does not say whether the field goes, so the same edge can be made by both paths, in two different states.
  - Question for planner: does the `skills` field stay, and does a yes to a certificate still cover its skills, or is each a separate line?

- **U10** — Names that split, with the alias a slice later.
  - Draft location: L30 ("the far end, by name, not by id"), L42 ("the row waits and says what for"), L136, L164 (question 8: alias "small story in slice 2")
  - Tension: D15 has the owner testing after slice 1; D18 leaves aliases to slice 2. Skills match by exact key and only employers have aliases (`src/suggestion-identity.ts:62-66`). A link whose end is on file under another spelling waits for an end that will never arrive, and a platform under three names is three rows at the early jobs. The draft gives no place where a link waiting for an end is counted or ends.
  - Question for planner: in slice 1, what does the owner see for a tie whose end is on file under another spelling, and can D15 and D18's answer 8 both hold?

- **U11** — The voice is "alongside" but cannot go first, and can be turned off with no way back.
  - Draft location: L9, L96 ("`llama-server` serves it", "It ships only when forgetting a source turns the voice off", "Training stays outside the app")
  - Tension: D13 says the server is the same program as in D10, which slice 3 packages, so the voice cannot ship before that packaging exists. And if forgetting one piece of writing turns the voice off, the only way back is a training run outside the app with no screen.
  - Question for planner: which piece of slice 3 does the voice wait for, and what does the owner do in the app after a forget turned their voice off?

- **U12** — Forget rebuilds the index; the first index takes up to an hour.
  - Draft location: L92 ("deleted and rebuilt after a forget"), L140 ("a first index of up to an hour")
  - Tension: both are stated and not joined: every forget costs a full rebuild.
  - Question for planner: what does search answer, and what does Settings say, during the rebuild after a forget?

- **U13** — A waiting link that names an end whose paper was forgotten.
  - Draft location: L48 ("leave no name of a forgotten end in a waiting link")
  - Tension: the link may rest on another paper that still says that name word for word. Removing it throws away a claim from a paper the owner kept; keeping it leaves the name.
  - Question for planner: when paper A is forgotten and paper B's waiting link names the same end, does B's link stay?

## Convention violations

- **C1** — Edges nobody said yes to reach the resume and the map in slice 1.
  - Draft location: L45 ("The edge stays `proposed`"), L86 (the look at other edge readers, placed in slice 2)
  - Convention: `CLAUDE.md` "Nothing becomes true without the owner's yes"; request: "An automatic acceptance is never the owner's yes"
  - Evidence: the resume reader takes every current edge and adds the skills of a work through `uses_skill` with no look at the state (`src/twin.ts:440`, `:465`); so do the map (`src/connections.ts:358`) and the employer of a fact (`src/owner.ts:94`). The edges exist from slice 1.
  - Question for planner: which readers must tell an automatic edge from the owner's before the first automatic pass runs, and is that work in slice 1?

- **C2** — The relations chosen do not fit what the shared graph says each one joins.
  - Draft location: L33 ("`used` is a skill at a role, project, client or employer"), L35 ("work `uses_skill` skill", "certificate `learned_in` work")
  - Convention: `src/graph/schema.ts:40` gives `uses_skill` from a project, role, employer or deployment, not a client; `:50` gives `learned_in` to education, coursework, a project or a role, not an employer or client; `CLAUDE.md`: `src/graph/` is shared with GigRadar, fix in both
  - Question for planner: for a skill at a client and a certificate tied to an employer, which relation is written, and is that a change to the shared graph that GigRadar gets too?

- **C3** — The story list drops one and builds on three that are not in the epic.
  - Draft location: L148-150
  - Convention: request L34 names rt-07 among stories to extend, and L3 asks that every number be covered by a story; `epic.yaml` on this branch has no rt-26, rt-27 or rt-28 (brief signal 28)
  - Question for planner: is rt-07 extended or left, and are rt-26 to rt-28 added to the epic before the new stories are numbered from rt-29?

## Posture mismatches

- **P1** — Slice 1 is not one working increment.
  - Draft location: L23-76, L98-100, L183 ("Slice 1 should start with one thin path")
  - Posture reference: tpm, "every slice leaves the product in a working, verifiable state" and "if a bug appears, it was introduced in the current slice"; request: "each slice is a release"
  - Evidence: one release carries the new claim through nine steps, the agreement table, distinct-source counting, conflicts, LinkedIn, the website, recordings, certificates, the reading route, the demo, format 10 with an upgrade, the widening of auto accept, and now D15 to D17. It waits on two open pull requests, one ticket in progress and one in the backlog; its format number depends on PANT-4792 landing first (L100). The thin path named at L183 ends at a card that has no screen (H2).
  - Question for planner: in which order are the parts of slice 1 built and released, what can the owner check after each, and what is the first one that shows a first job with its platform?

- **P2** — The check for slice 1 is not the owner's own test.
  - Draft location: L102-104, L168-175
  - Posture reference: tpm, "think in terms of what can be verified"; O16 and D15
  - Evidence: the verification list tests links, agreement, upgrade and forget table by table. Nothing asserts, on the rich made-up career (D9), that the timeline shows a technology at two early jobs in those years after the reading and one automatic pass at `careful`.
  - Question for planner: what is the one end-to-end check on the made-up career that stands for "the owner opens the app and sees it", and at which level of auto accept does it pass?

## Notes

- Signals from the brief that the draft answers well enough for this round: 8 (employer as attribute and edge), 9 (`uses_skill` and `practiced_in`), 10 (rt-21 and D2), 13 (auto on by default), 22 and 23 (Mnemosyne is Node; meaning needs set-up).
- Checked and found as the draft says: the union picks options by position (`src/record.ts:59-63`); `asWritten` keeps an employer for role, project and outcome only (`suggest.ts:218`, `:249`); a document moment has no date (`src/connections.ts:207`); format is 8 today (`src/home.ts:18`); a step can declare its row counts (`src/upgrade.ts:161-163`); `addOwnFact` has no caller (`record.ts:868`); a certificate's skill link is skipped when the skill is not on file (`record.ts:726-728`).
- The draft itself lists as not verified: `open` and `prove` on evidence that hangs on an edge. The search index is written for facts only (`record.ts:521-531`), and the upgrade's own check opens one skill and nothing on an edge (`upgrade.ts:181-185`).
- An untracked `career-ui-review.md` sits beside this file. It is another reviewer's and was not read or changed.
- For the next gate: slice 1 now carries three or more new screens (U3), which the tpm catalogue calls `ui:major`; C1 touches what leaves the twin toward a neighbour.

## Out of scope (this pass)

Grill does NOT propose solutions, score quality, gate work, or prioritize findings. Each finding ends with a question for the planner; the planner's job is to revise the draft (or document accepted deviations) before stories are written.
