# Research brief: the career in the twin

31 December 2026. It digests [career-findings-data](career-findings-data.md), [career-findings-screens](career-findings-screens.md) and [career-findings-layers](career-findings-layers.md) for the points O1-O16 in [career-request](career-request.md). It adds no research. The earlier [research-brief](research-brief.md) covers the earlier round.

## Summary

We looked at why a twin with the owner's papers in it does not show their career, and at what layers and voice need to set up by themselves. The main finding: the relations are not there. An accepted role or project has no edge to its employer, no path writes a skill-to-work edge, and the reader never asks which work a technology was used in. So the timeline places skills where they were talked about, and Record cannot show a job with its parts. Search by meaning is built but nothing sets it up, its sync fails against today's Mnemosyne, and no trained voice can be served.

## Key files and surfaces

Reading and deciding:
- `src/material/suggest.ts`: the prompt, the answer parser, `asWritten`, the passage check, the read mark.
- `src/record.ts`: `ChangeSchema`, `suggestIn`, `fingerprint`, `acceptOne`, `acceptLineIn`, `takeBack`, `sayNoToFact`, `addOwnFact` (no caller).
- `src/suggestion-identity.ts`, `src/suggestion-refusals.ts`: matching and refusals.
- `src/career-cards.ts`: employer cards and `identityOf`, the distinct-source rule. Kinds: employer, role, project, outcome.
- `src/forget-twin.ts`: knows edge targets and removed edges.
- `src/material/read-all.ts`: bulk reading, started from the CLI only.
- `src/material/linkedin.ts`: reads a position as "Title at Company" with no employer.
- `src/material/page.ts`: one typed `https` page, HTML or text, no PDF by address.

Showing:
- `src/owner.ts`: `listFacts`, `employersOf` (edges only), `openSource`, `practiceSpan` inputs.
- `src/connections.ts`: `gather` and `themes`. A moment from a document has no date.
- `src/graph/schema.ts`, `src/graph/life.ts`: kinds, relations, and the rt-21 rule that a job title never counts.
- `web/src/screens/Timeline.tsx`, `Record.tsx`, `Waiting.tsx`, `web/src/parts/SourcePanel.tsx`. No screen calls `/api/career-cards`.
- `src/demo.ts`: the made-up twin. It is too small to judge the screens.

Layers and voice:
- `src/meaning.ts`: the adapter to a Mnemosyne instance.
- `src/twin.ts`, `src/draft/claims.ts`: `find` has no document kind.
- `src/model/chat.ts`: the chat's `find` uses words only for API-key and Ollama models. `checkClaims` checks links, not facts.
- `src/backup.ts`: the list of what a backup leaves out.
- `desktop/src/lib.rs`, `src/app/parent.ts`: process life. Nothing reaches a grandchild.
- `src/material/speech-setup.ts`: the pattern for a checked download.
- `training/voice.py`: trains a PEFT adapter. Nothing serves it.

## Patterns and conventions

- Every write is a suggestion, then a yes, a no, an undo or a forget, all in `src/record.ts` and `src/forget-twin.ts`. A new kind of claim must pass through each.
- A suggestion rests on a passage that code finds word for word in the source.
- Evidence can hang on an edge (`target` `edge:<id>`). The graph already has `uses_skill`, `practiced_in`, `part_of`, `client_of`, `role_at`, `learned_in`, `evidenced_by`. One edge per pair and relation.
- A source is its contents, not its file (`identityOf`). Only certificates and the GigRadar feed gather several sources into one suggestion row.
- A format change adds a step in `src/upgrade.ts`, works on a copy and keeps a snapshot.
- Downloads carry a pinned SHA-256, show progress and land in `tools/`, outside backups.

## Constraints

- Nothing becomes true without the owner's yes. Automatic acceptance is not that yes (PANT-4792).
- Unknown is never "no". A held piece stays held.
- No agent opens a real twin. The repo is public: made-up data only.
- `src/graph/` is shared with GigRadar until the switch.
- A job title never counts as proof or as years of a skill (rt-21).
- Layers: offline, Linux and Mac, no terminal, no fixed port, no NVIDIA packages, nothing to type.
- What ships is MIT, ISC, BSD or Apache-2.0. `scripts/check-licences` does not read vendored binaries or models.
- Format 9 is taken by PANT-4792. Today's format is 8.
- A backup stores a file as one blob of at most 1 GB, so no base model goes in `SOSIA_HOME`.
- A mirror writes nothing. Reading and accepting need an own twin.

## Risks

| Severity | Risk |
| --- | --- |
| High | The new relation is dropped in silence: the schema is strict, identity and refusals do not see it, and a certificate's skill link is made only if the skill is already on file |
| High | A second reading hides new relations behind an earlier yes, or asks everything twice |
| High | Edited copies of one resume count as two sources, so they seem to agree |
| High | PANT-4792 covers career-card lines only, so skills, certificates, clients, education and relations would all keep waiting (against O10) |
| High | An orphan child process stays after a crash and blocks the next start |
| High | Forgotten words stay in the index's write-ahead file; only deleting the folder is sure |
| High | A voice rewrite changes a fact and keeps the link, and today's check passes it |
| Medium | A technology and the heading that names its job land in different parts of a long document; 30 suggestions a part may cut relations off |
| Medium | Names match by exact key only: one firm or product under two spellings splits; two under one name merge |
| Medium | A LinkedIn role does not match the same role from a resume |
| Medium | First indexing takes minutes to an hour, and one save can outlast the 2 s timeout |
| Medium | The bundled model is English only. Speed on a Mac and rewrite speed on a CPU are not measured |
| Medium | The Mnemosyne features needed are on its `dev` branch only, in no release |

## Open questions

- What a full LinkedIn export's other tables hold for this owner, and whether the owner's website renders without scripts. No twin and no page was opened.
- Whether a twin switched from a mirror already carries employer edges from GigRadar.
- Which languages a twin holds, and how many searchable pieces.
- Whether Mnemosyne cuts a release, or Sosia pins a commit.
- Whether a voice trained on the newly cleared writing exists on disk.
- Signing extra binaries on a Mac, Mac unpacked sizes, Windows.

The design questions and their recommended answers are in [career-design-discussion](career-design-discussion.md).

## Recommendation

The writer's synthesis: make the relation a claim of its own, carry it through every step a fact goes through, and derive the timeline and "everything under it" from those edges. Then set up the layers, and give the voice its shortest road beside them.

## inconsistency_risk_signals

Merged from the three findings files. D = data, S = screens, L = layers, with the number there. Repeats are joined.

**The same word means several things**
1. "Source": a place a fact is written, an evidence row, a whole file that can be forgotten, a kind for sides, a distinct content (D5, S3). One source for resume variants, or for a website and its resume PDF, is unsettled.
2. "Confirmed" or "yes": node state, evidence `owner_confirmed`, `owner_yes`, suggestion `yes`, GigRadar's "you said yes", and now automatic (D6, S6).
3. "Card": voice card, career card, judging hand, GigRadar card (D7, S4). "Moment": a talk, or dated work (D7).
4. "Work": a side, a skill's life mark, a voice's reader, "without dates", employment (S5).
5. "Not yet", "not proven yet", "Not on file"; automatic is none of them (S7). Four names for "undated" (S8).
6. "Mnemosyne": the service on this computer, Sosia's own instance, the notes program (L1). "Levels", "layers" and "graph" each name several things (L6, L8).
7. "Voice": a trained add-on, a tone score, a side's tone rules, the two voices on a card, speech tools (L10).

**Two places disagree**

8. A fact's employer is an attribute in matching and an edge on screen; ARCHITECTURE says matching uses edges, and accept makes none (D1).
9. `uses_skill` and `practiced_in` mean one thing, and readers treat them differently (D2).
10. rt-21 says a job's dates never count for a skill; the request places a skill in the time of the job (D3).
11. "Several sources agree, taken in" beside "nothing becomes true without the owner's yes" (D6).
12. O10 covers everything; PANT-4792 covers career-card lines; rt-18 starts one-source lines unticked while level `wide` takes some (D8, S16).
13. PANT-4793 says auto accept is off at first; PANT-4792 and O12 say on (S1).
14. The drawing's brief says "proposed"; the request says approved (S2).
15. A skill's years "come from what was done" reads as built; with no edges it is empty (D9).
16. A web page the owner calls their website is kept as `document` (proof 1), not `site` (proof 3) (D11).
17. A source opens under its row (drawing), in a side panel (app), from the right (motion) (S10).
18. O5 asks for hover that explains; hover alone fails touch and keyboard; the drawing says press (S14). Targets are 24 px in the drawing and 44 elsewhere (S13).
19. Ribbons are "recordings and files" and the year span includes talk dates, while talk-only claims must be quieter (S11).
20. One row per employer needs one spelling per employer; `/api/facts` does not group spellings (S12).
21. "Project": repo-only ones are trayed, other undated ones have no place, freelance shows clients (S9). A certificate version has no field (S15).
22. The request assumed Python to freeze; Mnemosyne is Node (L2). Sosia says "local" means embedder `none` or Ollama; Mnemosyne says loopback (L5).
23. ARCHITECTURE says search by meaning is built; sync fails today, nothing sets it up, most chats skip it (L3). Its set-up makes a fixed-port service (L4).
24. "The index can be deleted and rebuilt" and "holds short entries", against full text copies that `forget` must remove (L7). README says held things never go; that holds at send time only (L15).
25. The voice design calls Mnemosyne in the app optional; O9 wants it by itself (L9).
26. O14 says "writing already cleared"; `own` means before ChatGPT or typed in Sosia, plus `ask` pieces the owner said yes to (L11). O14 says "replies"; the voice design reaches chat only after a training screen (L12).
27. The speech set-up to copy has manual steps on Intel Macs; layers may have none (L16).

**Records that lag**

28. Story and epic statuses lag behind what is built; rt-24 and rt-26 to rt-28 are missing from `epic.yaml` or `stories/`; ARCHITECTURE and code differ on the career-card paging word (D4, L13, L14). CONTEXT.md repeats two paragraphs (D10). CLAUDE.md differs between checkouts; plan from the branch's (D12).

## Confidence

High for the data paths and for sizes and behaviour on Linux. Medium for matching risks: read, not tested. Low for speed (the machine was loaded) and for anything on a Mac. The test suite was not run.
