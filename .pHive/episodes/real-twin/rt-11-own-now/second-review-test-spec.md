Second-review TDD evidence for PANT-4673

Requirements: owner comment `01a2ca9f-52bc-77a4-9211-074b84b00387` and PR #175 review of `bd780294` (issuecomment-8245557733). These override the historical story's manual-backup, format-6, and full-local-verification wording. Fixtures only; no real twin or SOSIA_HOME read. Implementation was not inspected for this test-spec phase; tests reuse the existing test suite's fixture, subprocess and lock patterns.

## Executed red evidence

- `npx vitest run src/__tests__/second-review.test.ts --maxWorkers=1 --testTimeout=30000`: 23 cases, 22 failed and 1 passed, 10.08 seconds of tests. The PID naming assertion already passed and is retained as an existing contract regression, not claimed as new red evidence.
- After adding the cleanup case: `npx vitest run src/__tests__/second-review.test.ts --maxWorkers=1 --testNamePattern='switch cleanup'`: 1 failed, 23 skipped, 10.32 seconds of tests. All 24 final cases have therefore executed; 23 have observed failures. No other test file or full suite ran.
- First attempted run had an incomplete test fixture (missing `episodes` table). It was corrected before these recorded behavioral failures; that invalid run is not red evidence.

Observed failures: missing identity creates `backups/` and an orphan archive, or creates the explicit target; an existing target is replaced instead of refused; verification failure leaves the target published. Exclusive-writer cases throw raw SQLite errors, including sidecar and hourly/import failures in roughly 9–127 ms rather than waiting. Cleanup masks the interruption with raw `database is locked`. A real hot rollback journal causes the successfully restored database to fail integrity with `Page N: never used`. A real SIGKILL after preserving the owner copy makes same-time retry throw `EEXIST`. Ten crash-stage cases fail because switchBack has no fault hooks yet (child exits normally instead of SIGKILL); those are explicit instrumentation gaps, not claimed proof of ten observed corruption bugs.

## Acceptance audit and manifest

```yaml
tests:
  - file: src/__tests__/second-review.test.ts
    test_name: missing identity refuses before any backup write (explicit destination=%s)
    acceptance_criteria: 'Backup: check twin_id first'
    cases: [default destination, explicit destination]
    evidence: failed; recursive home listing unchanged assertion detects even an empty/new backup directory; explicit target absence and twin bytes also asserted
  - file: src/__tests__/second-review.test.ts
    test_name: existing destination is refused without changing either twin or archive
    acceptance_criteria: 'if --backup names something that exists, refuse and change nothing'
    evidence: failed; promise resolved instead of refusal
  - file: src/__tests__/second-review.test.ts
    test_name: publishes from a process-identifiable part file only after successful verification
    acceptance_criteria: 'write to a .part name with the process id'
    evidence: passed existing PID name contract; successful final archive integrity asserted
  - file: src/__tests__/second-review.test.ts
    test_name: failed verification never publishes the archive and cleans its PID staging file
    acceptance_criteria: 'check THAT file, then rename'
    evidence: failed; failed verification leaves final target present
  - file: src/__tests__/second-review.test.ts
    test_name: removes stale rollback journals instead of replaying them onto the restored mirror
    acceptance_criteria: 'unique names, journal files removed, one transaction, integrity check before the rename, fsync'
    evidence: failed; real killed transaction leaves hot journal and restored integrity is broken
  - file: src/__tests__/second-review.test.ts
    test_name: same-time retry after SIGKILL immediately after preserving owner copy succeeds
    acceptance_criteria: 'A second try after a kill at any moment works, also in the same second'
    evidence: failed with EEXIST after actual SIGKILL
  - file: src/__tests__/second-review.test.ts
    test_name: SIGKILL at rollback %s keeps a whole twin and permits same-time retry
    acceptance_criteria: 'Kill tests for switch back at each stage ... Leftovers of its own from an earlier killed try are removed; the good after-switch copy is kept'
    cases: [kept-created, kept, restored, 'meta:1', 'meta:2', 'meta:3', committed, checked, renamed, published]
    evidence: failed absent hooks; tests require SIGKILL, integrity, same fixed now retry, no staging leftovers, byte-preserved earlier good copy and retained post-switch fact
  - file: src/__tests__/second-review.test.ts
    test_name: '%s waits then gives plain BusyError'
    acceptance_criteria: 'Busy: every open on these paths waits and gives the plain busy refusal'
    cases: [switch twin, switch choices, hourly twin, import twin, backup twin, backup choices]
    evidence: all failed; assert BusyError, BUSY_WAIT_MS elapsed and unchanged active twin bytes
  - file: src/__tests__/second-review.test.ts
    test_name: switch cleanup under an exclusive writer waits and gives plain BusyError
    acceptance_criteria: 'Busy: every open on these paths waits and gives the plain busy refusal'
    evidence: failed; raw SQLite error from cleanup
```

README removal is a documentation correction, checked by review rather than a test. Transaction and fsync ordering need independent implementation review in addition to crash observations; a process kill cannot prove power-loss durability. Ten proposed switchBack fault hooks follow existing switchNow test style; coordinator approved their stage names. Existing story references `.pHive/epics/real-twin/docs/design-discussion.md` and `architect-review.md` were re-read, including the ownership/way-back/backup contracts. Prior story coverage remains in existing switch-now, switch, backup and UI tests; this phase does not claim to rerun it. Full `scripts/verify` stays with the owner.

audit-first walk: complete for second-review scope (3/3 code correction groups covered, 1/1 documentation correction assigned to review, refs 2/2 re-read). Test-spec red is complete; green and independent durability review remain implementation-phase obligations. No completion marker for implementation or overall story is written.

## Independent-review follow-up: killed backup companions

Added `cleans killed backup SQLite companions while preserving live and unrelated files` to `second-review.test.ts`. A real child holds the switch lock, starts verified backup, and SIGKILLs itself in `midway`. The test requires a real surviving rollback journal before cleanup, supplies corresponding WAL/SHM fixture companions, and requires cleanup of the dead process's main file and all companions while preserving current-process part files and unrelated prior archives/notes.

Executed only `npx vitest run src/__tests__/second-review.test.ts --maxWorkers=1 --testNamePattern='cleans killed backup|rollback renamed|rollback published'`: 1 failed, 2 passed, 22 skipped (25 total), 1.12 seconds of tests. Red evidence: cleanup removed the killed archive main part but left its `-journal`, `-shm`, and `-wal` paths. No implementation change made by tester.

The rollback matrix now unconditionally calls switchBack again with identical `now`, including after `renamed` and `published`; both focused reruns passed. This closes the earlier retry-coverage gap without relaxing the retained-copy or integrity assertions. All child processes collected.
