# rt-08-new-deck implementation evidence

The story and design discussion A8 require recipient-aware generation, a work-only smiley rule, audience metadata, legacy compatibility, counts-only output and unchanged queued cards. No real twin, SOSIA_HOME or model weights were accessed.

Tests were written before implementation. The Python red run had 4 passing existing tests and 2 errors: the audience function was absent and the mocked generator still imported unavailable peft. The TypeScript acceptance tests were also written first, but dependencies were installed before their first run, so no TypeScript red-run evidence is claimed.

Both adapters now receive the reader and intended audience. Explicit work and friends relationships are classified; others remain unknown. Work output loses face emoji and conventional ASCII emoticons before existing safety checks; friends and unknown are untouched. Intended audience is not a mark or a learned preference. Store format 4 adds nullable audience; old rows stay unknown. Reimport by ID still leaves queued cards untouched, including their versions and order. New generation uses an audience-aware ID prefix to avoid collisions with legacy seeds.

Generation silences Python streams and file descriptors 1 and 2 around model calls; errors expose a fixed message, not exception contents. Normal output contains aggregate counts and per-version word averages, never voice names. The owner starts any run using their own writing; this agent used made-up data and a mock model only.

Focused validation:

- `python3 -m unittest discover training` — 7 passed.
- `npm test -- src/__tests__/voice-cards.test.ts src/__tests__/voice-fits.test.ts src/__tests__/voice-ways.test.ts src/__tests__/app-voice.test.ts` — 69 passed.
- `npm test -w web -- src/__tests__/how-you-sound.test.tsx` — 8 passed.
- `npm run typecheck` and `npm run typecheck -w web` — passed.
- `scripts/check-public` and `scripts/check-tokens` — passed.

The old-format fixture in voice-fits now seeds its historical schema directly; calling today's importer against an intentionally unmigrated fixture would require a column that did not exist then. The original migration and restore assertions still pass.

`scripts/verify` now includes the Python tests. Full verify, builds and full suites were not run: host instructions reserve these for dragon. No VERIFY OK or gate pass is claimed. The reviewer must collect the full gate against the submitted head.

Independent review caught ambiguous ASCII matches (`8)`, `(x)`, `D:\`). A regression test first failed on four examples; restricting emoticon eyes to punctuation and dropping reversed faces preserves numbers, variable names and drive letters. Numeric/letter-eyed or reversed forms are intentionally not deleted because they cannot be distinguished safely from facts. `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover training` then passed all 8 tests, including existing standard smileys and Unicode faces.

A second independent-review regression reproduced C stdio buffered output escaping at process exit. Generation now flushes native stdio while descriptors still target the sink, including the exception path. A subprocess test exercises native printf on success and failure, verifies counts only on success and no synthetic private text on either path. All 9 Python tests pass after the fix.

The subprocess regression also covers cached original Python stdout/stderr references. These streams are flushed before descriptor restoration, so libraries holding pre-redirection references cannot release their buffered text with the counts. The expanded test failed before this fix and all 9 tests pass afterwards.
