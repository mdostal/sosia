# Independent review: rt-08-new-deck

Code review passes after two findings were corrected. Full story acceptance remains pending the dragon gate: no `VERIFY OK` or `GATE-PASS` is claimed.

Reviewed with `plugin-hive:review` (`skills/review/SKILL.md`), its reviewer rubric, `CLAUDE.md`, the story, the application/test/documentation diff, and both cited design references. Review ran as the independent reviewer step of the caller's execution workflow. No application or test code was changed by the reviewer; no real twin, model, or `SOSIA_HOME` was opened.

## Findings resolved

- **Critical, correctness:** `training/voice.py:205` originally stripped factual text: `option 8)`, `(x)` and a drive letter followed by a colon. The filter now confines ASCII matching to punctuation eyes and preserves ambiguous letter/number forms. Regression cases at `training/test_voice.py:48` pass. Friends and unknown audiences remain byte-for-byte unchanged.
- **Critical, privacy:** `training/voice.py:224` originally restored descriptors before flushing buffered native output. A subprocess using native `printf` leaked its synthetic text at exit; a library's cached original Python stdout also leaked. The implementation now flushes native stdio and original Python streams while descriptors still point to the sink, on success and failure. The subprocess regression at `training/test_voice.py:60` covers native output, cached stdout/stderr and exception text, and passes.

No remaining implementation revisions requested. Audience is generation metadata, never an owner mark: the nullable migration does not infer legacy audiences, the importer does not write `fits`, and conflict-on-ID preserves existing words, order and answers. Both adapters receive the intended reader. The UI explains the no-smileys rule without claiming the voice learned it (`web/src/screens/HowYouSound.tsx:503`).

## Acceptance coverage

| Criterion, verbatim | Evidence |
| --- | --- |
| Given a made-up voice, when a card is made, then the prompt names the reader. | `training/voice.py:217`; both-adapter mocked generation test, `training/test_voice.py:94` |
| Given a work card, when made, then neither version has a smiley; given a friends card, then smileys are left alone. | `training/voice.py:212`; face/filter and friends-unchanged assertions, `training/test_voice.py:40`; both-version generation assertions |
| Given a deck from the last release, when loaded, then it works. | Optional nullable schema, `src/voice/cards.ts:82`; migration, `src/voice/store.ts:81`; legacy import/migration tests, `src/__tests__/voice-cards.test.ts:98` |
| Given the run on real writing, when it prints, then only counts come out. | Output boundary, `training/voice.py:224`; synthetic subprocess success/failure and mocked generation tests, `training/test_voice.py:60`. No real writing accessed; synthetic stand-ins exercise the same output boundary. |
| Given the finished work, when scripts/verify runs, then it ends with VERIFY OK. | Not evidenced: runtime instructions prohibit full suites/builds on hive. Dragon must run the final-head full gate. |

Additional invariants are tested at `src/__tests__/voice-cards.test.ts:84`: audiences survive reopening, duplicate IDs do not change queued cards, and generation metadata fabricates no owner marks. The historical answer/backup migration case in `src/__tests__/voice-fits.test.ts` passes. Design discussion A8 and `architect-review.md` section 4 were re-read; no contract contradiction found.

## Independent validation

- `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover training` — 9 passed after corrections, including native/cached-stream subprocess checks on success and failure.
- `npm test -- src/__tests__/voice-cards.test.ts src/__tests__/voice-fits.test.ts` — 38 passed.
- `npm test -w web -- src/__tests__/how-you-sound.test.tsx` — 8 passed.
- `git diff --check` — passed.

Audit-first walk: complete (4/5 ACs evidenced with synthetic fixtures, 2/2 references re-read). Default rubric: architecture, domain compliance, security, conventions, performance and focused test coverage pass. Spec fidelity remains unproven only for the explicit full-gate criterion. Therefore `change_verdict: needs_revision` is the formal story verdict pending gate evidence; the implementation review verdict is **passed**. The review lane should run `scripts/verify` and attach `scripts/gate-summary` for the final PR head before acceptance.
