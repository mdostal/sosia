# rt-14 lifecycle review fixes

Synthetic disposable folders only; no real twin or SOSIA_HOME was opened.

## Changes

- `src/app/server.ts`: schedule the first automatic backup with `setImmediate` after server readiness. Keep nonoverlapping interval checks. Clear the immediate and interval on close, abort the active attempt, and do not await a stalled backup promise.
- `src/__tests__/automatic-backup-lifecycle.test.ts`: opening resolves before backup starts, HTTP health remains available during an asynchronous stall, closing aborts without waiting for that stall, and closing immediately cancels the first scheduled attempt. Every stalled test promise is released and collected before fixture removal.
- `src/__tests__/app-backup.test.ts` and `src/__tests__/app-automatic-backup.test.ts`: bound the wait for initial scheduled success in own-twin fixtures before testing separate operations. Startup readiness no longer means backup completion. Empty and mirror fixtures do not wait for a success they should never produce.
- `README.md`, `docs/ARCHITECTURE.md`, `.pHive/CONTEXT.md`: describe readiness, cancellation, live-source verification, split automatic locking, local-calendar retention and path validation.

## Red evidence

Before changing server behavior, `npx vitest run src/__tests__/automatic-backup-lifecycle.test.ts` failed both initial regression tests: opening did not settle within 250 ms while backup was stalled; closing likewise did not settle within 250 ms. Each test released the mock stall afterwards and collected the outstanding promises.

## Green evidence

`npx vitest run src/__tests__/automatic-backup-lifecycle.test.ts src/__tests__/app-automatic-backup.test.ts src/__tests__/app-backup.test.ts`: 3 files, 13 tests passed. The new lifecycle suite contributes 3 tests. A previous expanded run identified two fixtures that assumed startup had already completed its copy; the bounded fixture waits above address that changed contract.

## Scope and limits

No workers or child-process packaging changes. The readiness promise resolves before the first copy starts synchronous work, allowing the desktop ready notification first. Cancellation is cooperative: it prevents publication after asynchronous work resumes, but cannot preempt a synchronous filesystem call already executing. Server close no longer waits on the backup promise. The companion automatic-backup regression work is responsible for testing last-good-copy and state preservation separately from these server lifecycle tests.

`npx tsc --noEmit`: passed after the companion signal implementation landed. The focused 13-test command above was rerun against that final implementation and passed; `git diff --check` also passed. Documentation was aligned with actual retention (all existing copies from the latest seven distinct local days, plus the first existing copy per local month) and short publication/manifest locks.

Full verification and package builds were not run on hive, per the task's explicit focused-test limit.
