# Review and validation

Independent reviewer: no code correctness findings. Current marks use latest row IDs, marked losers cannot become negative examples, audience metadata stays scoped, and the endpoint preserves blind responses. Existing backup validation accepts the new numbered migration without changes to backup code.

| Acceptance criterion | Evidence |
| --- | --- |
| Design table in all answering modes | `src/__tests__/voice-fits.test.ts`, twelve combinations across hand, both and one |
| Unpicked marked version not counted as turned down | Marked rejected lesson test |
| Test cards never teach | Marked test-card training and lesson exclusion test |
| Upgrade retains answers; old backup restores | Format-2 migration and backup round-trip test |
| Withdrawal means not said | Current audience list, latest-ID, withdrawal and reopening tests |
| `scripts/verify` ends with VERIFY OK | Pending dragon gate; full suites prohibited on hive by runtime instructions |

Tester recorded the red phase: 20 failures from missing mark functions/endpoint, 3 passing unmarked cases, 14 unrelated existing tests skipped.

Developer validation passed:

- `npm test -- src/__tests__/voice-cards.test.ts src/__tests__/voice-ways.test.ts src/__tests__/voice-fits.test.ts src/__tests__/app-voice.test.ts` — 66 passed.
- `npm run typecheck`.
- Five direct invalid-input assertions; no rows written.
- `git diff --check`.

Independent reviewer validation passed:

- `scripts/check-public --history`.
- `scripts/check-licences`.
- `scripts/check-tokens`.

Code review passes with no implementation revisions requested. Formal story verdict is `needs_revision` solely for the missing full-gate evidence (5/6 acceptance criteria evidenced). No VERIFY OK or GATE-PASS is claimed. The dragon review lane must run `scripts/gate-summary` against the final PR head before acceptance.
