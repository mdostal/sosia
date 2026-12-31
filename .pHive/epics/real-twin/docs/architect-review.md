# Architect review of the real-twin draft (round 1)

Verdict: approve with escalation. S is this repo, G is GigRadar. Read from code; nothing was run.

## 1. Dates: read them on the way out, never write them

- New pure file `src/graph/dates.ts`. `readWrittenDate(text)` gives `{ at }`, `{ ongoing: true }` or null. The body of `linkedInDate` moves there (re-exported from `src/material/linkedin.ts`); add `MM/YYYY`, seasons (year only), and Present, Current, Now, Today.
- `datesOf(row)` gives `{ from, to, end: known | ongoing | unknown, read }`: a stored valid date wins; else read `attributes.start` and `attributes.end`; a read date that makes the range run backwards is dropped; with `dateVariants` only, a date when all agree at shared precision (keep the finest), else undated.
- Call it in `toNode` (`src/graph/store.ts`). Two raw SQL readers change too: `src/owner.ts:92-132` and the sort in `src/twin.ts:105`.
- Leave `upsertCareerNode`, `dateAttribute`, the import and `readForSwitch` alone. No row changes, so the switch check stays exact, an own twin is dated too, and GigRadar needs nothing.
- Guards: only role, employer, client, project and education (a certificate stored as a skill must not age it). A role with `role_at` edges to two or more employers gets no read date.
- `FactRow` gains `end`, `datesRead`, `employers[]`. `resumeFacts` keeps the raw text. Outward answers now carry role dates: test that.
- Tests: the table of written forms; `readForSwitch` still "same"; the same fact dated on an own twin; a certificate's end does not age a skill; two employers stay undated.

## 2. "A yes in GigRadar counts" is not safe

An agent can set every one of GigRadar's confirmed marks through its tools, and saved answers from an agent are ingested as the owner's. The row does not show who set it. A plain switch would carry them all over. Ask the owner again as: "GigRadar cannot tell your yes from an agent's. Shall these say 'GigRadar says you confirmed this' until you tap yes?" Recommended: yes.

## 3. Going own early

Live first: (a) G's so-25 changed: freeze only `career_*`, `consolidation_proposals`, `interview_*`; keep `episodes` and `corpus_sources` writable; never empty what collects; an application answer is saved even when the graph refuses. (b) A marker Sosia can read that G keeps collecting. (c) Automatic backups and one restore tried. (d) The hourly job stops importing on an own twin. (e) Twin format 6: `piece_origin(piece PRIMARY KEY, program, said_yes)`.

The act, one folder lock: owner's word, marker and fresh backup or refuse; refuse only for proposals still open; a last import inside the lock (this also clears "forgotten pieces block the switch for good"); check links; snapshot; then in one transaction fill `piece_origin`, lower GigRadar's confirmed marks to proposed with `said_yes = 1`, set `mode = own`. `fromGigradar` becomes "a mirror, or has an origin row". Way back: as built, 14 days; no further format change in that time. C needs a screen. Ship C's code as a normal release that does nothing until the button is pressed: a breaking release would hold up every later one.

## 4. Work and friends marks

`VOICE_STEPS` gains `fits(id, card, half, audience work|friends, marked 0|1, at)`; the latest row counts; no row means "not said". `POST /api/voice/fits`. A marked version is never the losing one: both unmarked, a pair as today; kept version marked and other not, a pair with those audiences; other version marked, no pair. Each marked version is a good example for its audiences, whatever was picked. `lessonOf` leaves marked versions out of its "no" list. Test cards never teach.

## 5. Documents at scale

A separate contentless index `find_index_documents` with `document_passages(id, document_id, line_from, line_to, print)`; each distinct passage once; its own share of results. In the same index, documents would push facts out of the newest 4,000 and every delete would scan everything. Until documents have a hold rule, only the owner's own search sees them.
