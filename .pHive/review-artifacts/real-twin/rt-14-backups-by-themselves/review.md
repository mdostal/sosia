# Independent rt-14 review

skill_invoked: skills/review/SKILL.md

Read the complete reviewer persona and its review and verify skills from plugin-hive. Reviewed the working tree, including untracked additions, against origin/dev (local dev is stale). No source edits. The binding paths were resolved and read directly; the optional Python resolver could not import PyYAML in this runtime.

## Findings

No actionable source-code defect found. The lock covers scheduled backup, throwaway restore, publication and retention; switch-over keeps the same lock through the ownership change. Failed candidates do not replace the last successful archive. Pruning is confined to manifested automatic names in the active destination. The server follows its selected owner home and awaits its current copy on shutdown. Backup destination routes require local owner access. Restore preserves local schedule state, and forget includes the new default automatic directory without traversing a symlink there.

## Verify Evidence

skill_invoked: skills/verify/SKILL.md

### Acceptance Criteria

- **[supported] AC-1:** Given an own twin, when a day has passed, then a new backup is there; given a mirror, then none is needed and none is made unless asked.
  Artifact: `src/automatic-backup.ts:131`, `src/app/server.ts:2331`, `src/__tests__/automatic-backup.test.ts:24`, `src/__tests__/app-automatic-backup.test.ts:44`.
- **[supported] AC-2:** Given eight days, when the eighth is made, then the oldest of the week goes and one a month stays; a backup the owner made is never removed.
  Artifact: `src/automatic-backup.ts:112`, `src/__tests__/automatic-backup.test.ts:49`. The weekly and monthly sets are combined; the oldest weekly copy remains if it is also the first monthly copy.
- **[supported] AC-3:** Given a backup, when checked, then it was restored to a throwaway folder and counted equal.
  Artifact: `src/automatic-backup.ts:87`, `src/__tests__/automatic-backup.test.ts:72`, `src/__tests__/automatic-backup.test.ts:84`. Counts are compared with the archived snapshot; a deliberately changed restored database is rejected.
- **[supported] AC-4:** Given a full disk or a folder that is gone, when a backup fails, then Settings says so and the last good one is untouched.
  Artifact: `src/automatic-backup.ts:156`, `src/__tests__/automatic-backup.test.ts:109`, `src/__tests__/automatic-backup.test.ts:127`, `web/src/__tests__/automatic-backup.test.tsx:32`.
- **[absent] AC-5:** Given the finished work, when scripts/verify runs, then it ends with VERIFY OK.
  Artifact: `.pHive/episodes/real-twin/rt-14-backups-by-themselves/implementation.md`, verification section. The full gate was not run: hive identity prohibits full suites/heavy builds, and the orchestrator reports dragon unreachable. This is missing gate evidence, not a failing test or source defect.

### Fallback Claims

- **[supported]** Full destination or missing disk leaves the last good archive intact and exposes an error.
  Artifact: `src/__tests__/automatic-backup.test.ts:109`, `src/__tests__/automatic-backup.test.ts:127`.

### Command/Test Results

The developer supplied final outcomes in `.pHive/episodes/real-twin/rt-14-backups-by-themselves/implementation.md`; these were read, not independently rerun:

- **[supported]** Focused core: 64 tests across six backup/switch/forget/server files passed.
- **[supported]** Focused web: seven tests across two backup files passed.
- **[supported]** Root and web typechecks passed.
- **[supported]** check-public passed (658 files); check-tokens passed.
- **[supported]** git diff --check passed; also independently run during review.
- **[absent]** Full scripts/verify / VERIFY OK.

## Reference audit and rubric

Both references were read in their scoped backup sections from `origin/docs/real-twin-full-history`, where they exist: `.pHive/epics/real-twin/docs/design-discussion.md:107,144,201` and `.pHive/epics/real-twin/docs/architect-review.md:21`. Their requirements for an automatic copy from ownership day one, a tried restore, and a fresh backup under the switch lock agree with this implementation. Other release-C requirements are separate stories.

audit-first walk: complete (4/5 ACs evidenced, 2/2 refs re-read).

Default rubric: spec-fidelity FAIL solely for absent AC-5 evidence; domain-compliance PASS (no separate restricted implementation domain was supplied); security PASS; architecture PASS; convention-adherence PASS; performance PASS; test-coverage PASS for the implemented behavior.

change_verdict: needs_revision

This verdict follows the audit above and the rubric's critical missing-evidence rule. It requests the full gate evidence on an authorized runner, not further source changes. Focused checks do not establish VERIFY OK. The change is ready for a PR handoff awaiting that gate.
