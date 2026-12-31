# Independent review of PR 177 revisions

**Verdict: passed.** No remaining findings against the owner's five requested revisions. Reviewed the PR review comment, the exact owner decisions in issue thread `01a2ca85-7754-7dce-a085-067ea6339623`, the uncommitted diff after the `origin/dev` merge, and `pr-177-revision.md`. This is a focused revision review under `plugin-hive:review`, not a full-gate pass.

1. `web/src/screens/HowYouSound.tsx:650`: the short `vc-fine` rule follows the answer controls and keyboard help inside `.vc-main`; it is absent from the header, loading and error branches. The updated unit assertions check placement and absence. The implementer recorded all 9 `phone-menu.spec.ts` cases passing with one worker, including the existing 390×844 first-view control bounds; `web/test-results/.last-run.json` confirms passed with no failed tests.
2. `training/voice.py:205`: standalone boundaries and repeated mouths match the requested rules. The combined original-text match pass prevents deletion from creating another match; cleanup is restricted to spaces/tabs adjoining a removed match. Face matches consume ZWJ continuations. All code, punctuation, repeated-mouth and joined-face examples from the review are regression cases; unrelated spacing and friends text remain unchanged.
3. `training/voice.py:273`: generation catches `SystemExit` as well as ordinary exceptions and emits the generic failure message; the test also verifies that `KeyboardInterrupt` propagates.
4. `scripts/verify:11` uses `python3 -B`; `.gitignore` excludes `__pycache__/` and `*.pyc`.
5. `src/voice/cards.ts:688`: `Pair` and `Single` expose nullable `audience` independently of owner `audiences`. All three output construction paths retain it. Tests cover work, friends and null across a pair, a single-half answer and a marked example without fabricating owner marks.

The revision record includes red-first evidence for both required fixes: 19 failing Python subcases and 2 failing HowYouSound tests before implementation, followed by successful focused runs. It also records 24 voice-fits tests passing. I independently reran only `python3 -B -m unittest discover -s training -p test_voice.py` (12 passed) and `git diff --check` (passed). No build, typecheck, full suite, real twin or model access was performed by this reviewer.

Audit-first walk: complete (5/5 requested revision points evidenced). Full `scripts/verify` remains with the owner as explicitly requested; no `VERIFY OK` or `GATE-PASS` is claimed.
