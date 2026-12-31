# rt-14 second review: API, forget and Settings

All fixtures are disposable synthetic twins. No real twin or SOSIA_HOME was read. This follows the developer persona and the user's explicit focused-test limit; no scripts/verify or package build was run.

## Changes and regression evidence

- `src/app/server.ts`, `src/__tests__/app-automatic-backup.test.ts`: a folder change with a `BusyError` answers 409/busy before generic disk validation. The saved state stays byte-for-byte unchanged. Regression first failed with actual HTTP 400 versus expected 409; final coverage includes record, backup, forget and public folder locks.
- The same files reject `PUT /api/backup/automatic` with 409 while the made-up twin is shown, before parsing or writing a folder choice. Regression first failed with actual HTTP 200. It now asserts no owner/demo schedule file, no destination mutation, and successful `DELETE /api/demo` removing the demo folder.
- `src/forget.ts`, `src/__tests__/forget.test.ts`: canonicalize home and reject a linked backups folder before even an upgrade can modify the live twin. The linked-backup regression first failed because no exception was raised. Final coverage compares every source and external file's bytes before/after rejection and verifies that a legitimate home beneath a linked ancestor remains usable.
- `web/src/screens/Settings.tsx`, `web/src/__tests__/automatic-backup.test.tsx`: display `warning` as a plain paragraph independently of backup error. The regression first failed because the warning was absent; it now checks that a successful last-copy date remains visible and no error alert appears. Folder guidance explains Sosia's private child folder, and retention wording uses local calendar days.
- `README.md`, `docs/ARCHITECTURE.md`, `.pHive/CONTEXT.md`: updated the six review decisions, including companion retention, privacy and retry work.

## Focused results

- `npx vitest run src/__tests__/app-automatic-backup.test.ts src/__tests__/forget.test.ts src/__tests__/automatic-backup-lifecycle.test.ts src/__tests__/app-backup.test.ts`: 4 files, 30 tests passed.
- In `web/`, `npx vitest run src/__tests__/automatic-backup.test.tsx`: 3 tests passed.
- Root `npx tsc --noEmit`: passed.
- Web `npx tsc --noEmit`: passed after choosing the existing `forbidden` API error code for the demo 409.
- `git diff --check`: passed.

The companion automatic-backup changes supply the warning field and filesystem enforcement, source-change retry/fallback, future-date retention and switch path validation. Those have separate core regression evidence; this artifact does not claim a real FAT/exFAT mount or Windows ACL execution.


Final companion integration check: added `warning: null` to the lifecycle state fixture after the required field landed. Re-ran root and web `npx tsc --noEmit`: both passed. Re-ran the focused web automatic-backup suite: 3 passed. Documentation now explicitly distinguishes the normal unlocked verification path from the fourth attempt after three source changes, which holds the lock through capture, restore check, destination transfer and publication, releasing before retention/cleanup. Tests ran on macOS; permissionless-filesystem/Windows behavior uses simulated filesystem/platform responses in companion tests, not an actual FAT/exFAT mount or Windows machine.
