Second-review implementation for PANT-4673

Owner scope: comment `01a2ca9f-52bc-77a4-9211-074b84b00387` and PR175 review of `bd780294`. All checks below use synthetic fixtures. No real twin or SOSIA_HOME was inspected. No full suite, build or scripts/verify ran; the owner retains that gate.

## Changes made

- `src/backup.ts`: checks identity before creating backup directories/files, refuses existing destinations (including dangling symbolic links), performs restore/integrity/logical-count/hash verification on the unpublished PID/UUID part, and only then syncs and renames it. Default verified destinations are unique. Verification scratch uses private folders inside home. Busy SQLite reads/copies wait and map to BusyError, including neighbours-token reads; async copy retries are bounded. Temp side files are removed in finally.
- `src/backup-leftovers.ts`: reused unchanged from PR168 head `1975ad627fc852589131ffcc7893b6b7c3037d71`, fetched for inspection without merging its branch. Verified archive and scratch names use its exact recognized PID/UUID shape. The switch invokes its dead-process cleanup after identity/destination preflight, with parent identity checks for an explicit external destination.
- `src/switch.ts`: the switch async boundary maps busy errors even from its cleanup read. Switch-back uses separate unique PID staging for the kept owner twin and restored mirror. The owner copy passes integrity, file sync, rename and directory sync before the mirror is prepared. All three metadata writes share one transaction. The mirror passes integrity and file sync before publication, followed by directory sync. Interrupted own stages and their journals/WAL/SHM are cleaned on retry; completed after-switch copies remain. A retry after completed publication returns the saved result. Ten fault hooks cover kept-created through published.
- `src/home.ts`: added the async counterpart of busyAsBusyError so rejected backup promises use the same plain refusal.
- `src/import-gigradar.ts`: hourly import, build and switch-source reads use the configured timeout and busy mapping.
- `README.md`: removed the obsolete instruction to manually make a backup before switch now.

## Executed checks

Each test command ran alone and completed before the next test file started.

| Command | Final result |
| --- | --- |
| `npx vitest run src/__tests__/second-review.test.ts --maxWorkers=1 --testTimeout=30000` | 24 passed, 84.35s (84.05s tests), after the final source changes |
| `npx vitest run src/__tests__/backup.test.ts --maxWorkers=1 --testTimeout=30000` | 12 passed, 1.90s |
| `npx vitest run src/__tests__/switch.test.ts --maxWorkers=1 --testTimeout=30000` | 21 passed, 917ms |
| `npx vitest run src/__tests__/switch-now.test.ts --maxWorkers=1 --testTimeout=30000` | 75 passed, 31.41s |
| `npm run typecheck` | exit 0, including the final tester adaptations |
| `git diff --check` | exit 0 |

Total final focused cases: 132 passed. Earlier dedicated run passed 24/24 in72.94s; a subsequent busy-path audit justified its rerun. Red evidence (23 behavioral/instrumentation failures plus one existing PID baseline pass) is recorded by the tester in `second-review-test-spec.md`.

An intermediate switch-now run passed74/75: its privacy test intercepted only mkdtempSync, whereas the PR168-compatible scratch now uses mkdirSync. The tester, with coordinator approval, updated that instrumentation to observe actual private scratch modes and paths; final75/75 passed. The tester also adapted old switch fixtures so existing archived backups remain verification inputs while actual switches use fresh destinations. The backend developer did not modify test files.

## Review notes

All three code correction groups and the README correction are implemented. Kill tests observe process-crash recovery; power-loss durability also requires reviewing the sync/rename ordering. The external target is checked before work and again immediately before rename. The folder lock coordinates Sosia writers. No commits, branch merges, platform comments or PR changes were made by this implementation worker; integration and final independent review remain with the coordinator/parent.


## Independent-review follow-up

The fresh reviewer reproduced a killed verified backup leaving its SQLite journal: the imported PR168 cleanup regex recognized only the main PID/UUID part. `src/backup-leftovers.ts` now accepts only the three SQLite companion suffixes (`-journal`, `-wal`, `-shm`) after the same recognized archive/owner shape. Existing process-liveness, age, file-kind and folder-identity checks remain in force.

The tester supplied the failing kill regression. With explicit coordinator approval after the tester thread limit was reached, the backend worker changed only its live fixture basename from unrecognized `live.sosia` to recognized `automatic-<UUID>.sosia`, retaining every assertion. This narrow exception verifies actual matching live-PID companions are preserved, alongside unrelated files.

Final follow-up command: `npx vitest run src/__tests__/second-review.test.ts --maxWorkers=1 --testTimeout=30000 --testNamePattern='cleans killed backup|rollback renamed|rollback published'` — 3 passed, 22 skipped, 2.59s. `npm run typecheck` after that fixture correction — exit 0. The unchanged 132-case checks above were not rerun. Source frozen for final independent inspection.
