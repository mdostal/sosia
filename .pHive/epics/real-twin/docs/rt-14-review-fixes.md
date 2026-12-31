# rt-14 reviewer fixes — test evidence

All fixtures use disposable, invented twins. No real twin or SOSIA_HOME was read. Full scripts/verify is reserved for the authorized runner, per the host restriction.

## Failing tests before fixes

- `npx vitest run src/__tests__/automatic-backup.test.ts --testTimeout=30000 --hookTimeout=30000`: 11 failed, 10 passed before implementation. Failures covered unlocked restore/destination changes; chosen/default folder and ancestor links; per-destination existing monthly retention; missing-copy retention; seven distinct local days; local months; backward clock; cancellation during restore.
- The incomplete snapshot mock initially hit the stale fixture's missing source lock. After correcting its call to `alreadyLocked: false`, `npx vitest run src/__tests__/automatic-backup.test.ts -t 'valid but incomplete'` failed for the intended reason: a valid archive missing a live-source row resolved successfully instead of rejecting with the counts mismatch. This was run before the source-count implementation change.
- After the first implementation, `npx vitest run src/__tests__/automatic-backup.test.ts -t 'writing forgotten'` failed: forgetting a writing-only source during restore still published a successful archive because twin.db itself was unchanged. The source-generation guard was expanded to a metadata manifest of all backed-up files and SQLite WALs.

## Passing focused checks

- `npx vitest run src/__tests__/automatic-backup.test.ts --testTimeout=30000 --hookTimeout=30000`: 26 passed (final run, 1.81 seconds).
- `npx tsc --noEmit`: passed.
- `git diff --check`: passed.

The final regressions also cover same-count source edits, destination replacement during asynchronous transfer (including safe cleanup of an unrelated sentinel), and cancellation after capture, restore, and destination transfer. Manual copies remain outside pruning.

## Implementation

`src/automatic-backup.ts` captures live table counts while holding the source lock. Automatic copies are staged privately inside the source home, restored and compared without its lock, and copied asynchronously to a validated destination. Publication briefly reacquires the source lock, checks that source metadata did not change, then rereads state so a concurrent destination setting is preserved. Cancellation checks precede publication and retention. The switch helper retains its caller-owned lock through backup and verification.

Destination checks reject chosen/default links and linked ancestors, and preserve folder identity across asynchronous transfer and before publication/removal. Standard macOS system aliases are allowed only as ancestors. Retention considers existing regular manifested copies in the captured destination, keeps all copies from the latest seven local dates and the first existing copy of each local month, and leaves uncertain files alone. Clock deadlines suppress a run only for nonnegative elapsed intervals.

Skill/persona: plugin-hive developer persona read; focused implementation/testing performed under the explicit no-heavy-build/full-suite host restriction. No new UI or brand work.
