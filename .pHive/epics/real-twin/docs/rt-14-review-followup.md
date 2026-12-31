# rt-14 follow-up review

skill_invoked: `plugin-hive/skills/review/SKILL.md`; persona: `hive/agents/reviewer.md`.

**change_verdict: passed**, scoped to PR 168's five requested fixes and focused checks. Full `scripts/verify` is explicitly reserved for the user; this is not a full-gate pass.

## Findings

No unresolved blocking findings in the final changes. Review caught and implementation corrected two issues: the incomplete-archive regression initially rejected for an unrelated missing lock, and a twin-only generation guard missed forgetting writing without changing `twin.db`. The corrected test produces a valid incomplete archive; a separate writing-only regression reproduced publication after forget before the recursive source manifest fixed it.

| Requested fix | Final evidence |
| --- | --- |
| Compare restore with the live source | Counts captured under the source lock in `src/automatic-backup.ts:119` and `:217`; valid incomplete archive rejected in `src/__tests__/automatic-backup.test.ts:169`. |
| Startup, cancellation and lock scope | Deferred first attempt at `src/app/server.ts:2343`, abort at `:2364`; `src/app/launch.ts:139` emits readiness before the immediate runs. Restore/transfer occur outside the live lock; publication checks source generation at `src/automatic-backup.ts:238`. Lifecycle tests at `src/__tests__/automatic-backup-lifecycle.test.ts:50`, `:70`, `:94`; cancellation/forget regressions at `src/__tests__/automatic-backup.test.ts:251`, `:264`, `:273`, `:291`, `:321`. The switch retains its continuous lock in `src/switch.ts:147`. |
| Reject redirected automatic destinations | Component validation and directory identity checks at `src/automatic-backup.ts:56` and `:88`. Inner `makeBackup` writes stay in private local staging; guarded asynchronous transfer publishes externally only after rechecks. Initial link cases at `src/__tests__/automatic-backup.test.ts:195`; swapped-destination cleanup sentinel at `:304`. |
| Retain real copies per folder/local calendar | Existing regular manifested files are grouped by local days/months at `src/automatic-backup.ts:138`; destination, missing-file and local-boundary regressions at `src/__tests__/automatic-backup.test.ts:206`, `:218`, `:226`, `:234`. Manual copies remain untouched. |
| Recover after a backward clock change | Nonnegative elapsed-time check at `src/automatic-backup.ts:186`; success and failed-attempt rollback regression at `src/__tests__/automatic-backup.test.ts:243`. |

## Acceptance-criteria audit

- “Given an own twin, when a day has passed, then a new backup is there; given a mirror, then none is needed and none is made unless asked.” Evidence: `src/__tests__/automatic-backup.test.ts:27` and `:41`.
- “Given eight days, when the eighth is made, then the oldest of the week goes and one a month stays; a backup the owner made is never removed.” Evidence: `src/__tests__/automatic-backup.test.ts:52`, `:206`, `:218`, `:226`, `:234`.
- “Given a backup, when checked, then it was restored to a throwaway folder and counted equal.” Evidence: `src/__tests__/automatic-backup.test.ts:75`, `:87`, `:169`.
- “Given a full disk or a folder that is gone, when a backup fails, then Settings says so and the last good one is untouched.” Evidence: `src/__tests__/automatic-backup.test.ts:112`, `:130`; existing app backup suites also pass.
- “Given the finished work, when scripts/verify runs, then it ends with VERIFY OK.” Pending the user's full run, excluded from this focused follow-up verdict by explicit instruction.

Re-read references: `.pHive/epics/real-twin/docs/design-discussion.md:144` requires automatic backup and a tried restore; `.pHive/epics/real-twin/docs/architect-review.md:23` requires the switch's single lock and fresh backup. Both agree with the retained contracts.

**audit-first walk: complete (4/4 in-scope ACs evidenced, 1 explicitly deferred, 2/2 refs re-read).** The default rubric passes spec fidelity within the requested scope, domain compliance, security, architecture, conventions, performance and test coverage. This audit supports the `passed` change verdict above.

## Validation and limits

`npm test -- --maxWorkers=1 src/__tests__/backup.test.ts src/__tests__/switch.test.ts src/__tests__/forget.test.ts src/__tests__/automatic-backup.test.ts src/__tests__/automatic-backup-lifecycle.test.ts src/__tests__/app-automatic-backup.test.ts src/__tests__/app-backup.test.ts`: **7 files, 85 tests passed**.

`npm run typecheck`, `scripts/check-public` (687 files), `scripts/check-tokens`, and `git diff --check` passed. All fixtures are disposable synthetic twins. No real twin or `SOSIA_HOME` was read; no full suite, package build or `scripts/verify` was run.

Cancellation is cooperative across synchronous filesystem work; the server does not wait for a stalled asynchronous backup. Directory guards are best-effort component/identity rechecks, not an atomic filesystem isolation guarantee. Full verification remains with the user.
