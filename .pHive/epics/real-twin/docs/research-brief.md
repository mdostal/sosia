# Research brief: real-twin

Written on 2026-12-30 from [research-findings.md](research-findings.md) (Sosia at `2da7cc6`, GigRadar at `efa271b1`). "F1" to "F8" are its sections. Points marked **new** were read in Sosia's code while writing this. No real twin was opened.

## Summary

The owner used the installed app for real and found five problems: voice cards, an incomplete career, thin data layers, a poor timeline, and too little judging of the look. Most of the timeline problem has one cause. The roles do have dates, but as text such as "Mar 2019", which the date fields refuse (F1). That can be fixed on today's read-only copy. Everything about "pull it all in" needs a twin that owns its records, and that collides with a GigRadar story now in review (F3).

## Key files & surfaces

- `src/graph/store.ts`: accepts only ISO dates (F1). Shared with GigRadar, so a fix goes into both.
- `src/import-gigradar.ts`: builds the mirror and compares it row by row with GigRadar (F3).
- `src/switch.ts`: the move from mirror to own, and the way back (F3).
- `src/record.ts`: suggest, yes, no; refusals are remembered per source (F3, F4).
- `src/material/linkedin.ts`: has a date reader that covers most forms (F1).
- `web/src/screens/Timeline.tsx`, `src/connections.ts`: bars, undated names, ribbons (F5).
- `src/voice/store.ts`, `src/voice/cards.ts`, `training/voice.py`: answers, pairs, lessons, prompts (F6).
- `src/draft/tone.ts`: plain rules a program checks without a model. **New:** it has no rule for smileys.
- `src/meaning.ts`, `find_index`: search by meaning and by words (F7).
- GigRadar `src/lib/career-graph/ingest.ts`, `src/lib/profile-ingestion/`, `src/lib/documents/resume-store.ts`: where the dates, the profile tree and the encrypted resumes are (F1, F2).

## Patterns & conventions

- A program that plugs in goes through an adapter. Only the import opens GigRadar's database, read-only.
- A tool suggests, the owner decides. Each yes is counted alone (ap-23).
- Owner-only knowledge that must survive an import sits in its own file beside the twin (`choices.db`, `voice.db`).
- An index says where, the record says what. Indexes can be rebuilt.
- Stores have a format number and step forward in one transaction.
- Look and motion are settled in `.pHive/design/` and `.pHive/brand/` before a screen is built.

## Constraints

- A mirror takes no answers. The Waiting screen has no buttons on it.
- **New:** the import and the switch check compare every row with GigRadar by fingerprint. Dates that only Sosia fills in would count as a difference and stop the switch.
- GigRadar's career tables freeze when it sees that Sosia owns the records (so-25, F3).
- Resumes are encrypted in GigRadar. Sosia must not hold that key (F2).
- Documents can be added only to a twin that owns its records, and they are not searchable yet (F7).
- Two jobs with the same title share one key and would merge (F1).
- The timeline may not guess a date (ap-26).
- Word search must work without Mnemosyne.

## Risks

- **High:** GigRadar freezes its tables while we expect it to keep feeding.
- **High:** a wholesale import of the tree merges different jobs.
- **High:** a yes given in GigRadar becomes true in Sosia with no written rule for it.
- **Medium:** many similar resumes vote many times for one wrong date.
- **Medium:** pieces lose their side when the twin becomes own, and answers get thinner without a word.
- **Medium:** search slows down when documents are added. Not measured.
- **Medium:** voice pairs made from two versions that are both right teach something false.
- **Low:** Mnemosyne's two-second wait may be too short for large saves. Not tested.

## Open questions

1. May the twin become own now, with GigRadar collecting and no longer deciding?
2. Does a yes the owner gave in GigRadar count as their yes in Sosia?
3. May GigRadar hand Sosia readable copies of the encrypted resumes?

The proposed answers are in [design-discussion.md](design-discussion.md), section 6.

## inconsistency_risk_signals

Kept from the findings, with the same numbers. Signals 16 to 19 are new.

1. **"Roles have no dates."** They are there as text. A date interview first would ask for what is known.
2. **"GigRadar keeps feeding" against so-25**, which freezes and empties its tables. HIGH.
3. **"Nothing true without the owner's yes" against rows GigRadar marks as confirmed.** HIGH.
4. **"Resumes too" against "No resumes"** (so-08 and app stories). Reading and making are mixed up.
5. **No yes to everything (ap-23) against grouped cards.**
6. **Two identities for a job:** bare title against "Title at Company". Neither includes dates.
7. **"A no never comes back"** is true per source only.
8. **The side for GigRadar's material stops applying on an own twin.** It fails safe, without a warning.
9. **No path in `twin.db`** against `corpus_sources`, which carries paths from GigRadar.
10. **"Side" has two meanings.** Audience must not become a third.
11. **The voice lesson assumes one right version.** The owner says both can be right.
12. **ARCHITECTURE.md says search by meaning is built.** The installed app cannot get it.
13. **Notes say interviews block the switch.** What blocks it is that the two weeks have not started.
14. **The drawing's labels and sentences are not in the timeline**, though ap-26 is done.
15. **vt-04 has two states**, in the epic file and in the story.
16. **"Works on today's mirror" against "place these".** A mirror takes no answers, so the tray can show but not place.
17. **Dates filled in by Sosia against the switch check**, which wants every row the same.
18. **"One vote per distinct file" against tailored resumes.** Each is a different file with the same history in it.
19. **"No neighbour can say yes" (so-13) against a feed that carries yeses.** HIGH.
