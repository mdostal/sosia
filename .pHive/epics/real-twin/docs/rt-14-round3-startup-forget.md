# rt-14 third review: startup and forget

Disposable synthetic twins only. This round runs one test file per invocation; no full verification or build runs.

## Red evidence before changes

- `npx vitest run src/__tests__/first-run.test.ts`: 29 passed, 1 failed. A dead-process backup scratch directory still existed after starting the server.
- `npx vitest run src/__tests__/forget.test.ts`: 12 passed, 4 failed. Forget left dead/reused-PID plaintext copies, reported success over live scratch, and accepted both a valid and a dangling `backups/automatic` symlink.

## Implementation

- `src/first-run.ts`: `clearHalfMade` calls the shared `cleanupBackupLeftovers` helper, preserving existing first-run partial-twin behavior and converting removed canonical paths to home-relative results.
- `src/forget.ts`: validate both backup directories with lstat, refusing linked or non-directory storage before mutation. Call cleanup with `requireIdle` under a short pre-upgrade lock, then again under the mutation lock, so live young copies cannot be overlooked or raced into a successful forget.
- `src/__tests__/first-run.test.ts`: actual server startup removes dead-PID scratch and parts and an expired current-PID scratch, while retaining current live work, unrelated names and symlinks without changing the outside target.
- `src/__tests__/forget.test.ts`: verifies dead/expired and legacy plaintext removal, source marker absence after success, busy refusal over young live scratch/parts or unknown legacy scratch with every source byte unchanged, and linked/dangling automatic-directory refusal.
- `README.md`, `docs/ARCHITECTURE.md`, `.pHive/CONTEXT.md`: document cleanup, busy refusal, linked automatic-folder handling and companion publication/retry fixes.

The shared cleanup helper and backup naming/publication changes are supplied by the companion core work. Legacy UUID-only leftovers are conservative: younger than one day means unknown active work and blocks forget; older copies are removable. Permissionless filesystems and Windows execution are not exercised by these macOS tests.

## Green evidence after the shared helper landed

Each test command was a separate invocation containing exactly one file:

- `npx vitest run src/__tests__/first-run.test.ts`: 30 passed.
- `npx vitest run src/__tests__/forget.test.ts`: 18 passed.
- `npx tsc --noEmit`: passed.
- `git diff --check`: passed.

The cleanup-age fixtures use real wall time, independently of the invented historical document date. The dead PID comes from a short-lived Node child that has exited; the reused/live PID fixtures use this test process, with only the expired scratch directory timestamp set to 25 hours earlier. No process is killed by these new tests.
