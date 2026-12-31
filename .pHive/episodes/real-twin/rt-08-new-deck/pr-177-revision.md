# PR 177 requested revisions

Applied the owner’s five decisions on the same branch after the coordinator merged origin/dev. No real twin, SOSIA_HOME or trained model accessed.

1. The rule is one short `vc-fine` line below answer controls and keyboard help inside `vc-main`. It is absent from loading, load-error and the header.
2. ASCII smileys require start/whitespace before and whitespace/end/sentence punctuation after, with repeated mouths. Face emoji consume joined continuations. Matches are found before editing; cleanup only touches whitespace at removal sites. The review’s code, punctuation, repeated-mouth and joined-emoji examples are regression cases. Unchanged text, including outside whitespace, remains byte-identical.
3. Generation catches Exception and SystemExit and emits the fixed failure message; KeyboardInterrupt still propagates.
4. The verification command uses `python3 -B`; git ignores `__pycache__/` and `*.pyc`.
5. Training Pair/Single include nullable `audience`, independently from the owner’s `audiences`. Tests cover work, friends, unknown, a preference pair, a single-half answer and a marked example.

Tests were changed before implementation. Red evidence: Python 19 failing subcases across the review regressions; HowYouSound 2 failing tests; voice-fits 3 failing intended-audience cases. All are green after the fixes.

Commands were run sequentially with one test file at a time and one worker where applicable:

- `python3 -B -m unittest discover -s training -p test_voice.py` — 12 passed.
- From web: `../node_modules/.bin/vitest run src/__tests__/how-you-sound.test.tsx --maxWorkers=1` — 9 passed.
- `node_modules/.bin/vitest run src/__tests__/voice-fits.test.ts --maxWorkers=1` — 24 passed.
- From web: `../node_modules/.bin/playwright test e2e/phone-menu.spec.ts --workers=1` — 9 passed (23.8 seconds), including the 390×844 How you sound first-view assertion.
- `npm run build:web` — passed, solely to supply the absent web/dist for the requested phone browser test.

An initial npm web-test invocation rejected duplicate maxWorkers flags before running tests; direct vitest invocation above enforces one worker.

No full suite, typecheck or scripts/verify was run. Full verification stays with the owner as requested.

`git diff --check` passed. No commits or platform writes were made by the implementer.
