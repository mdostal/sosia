TDD test-spec evidence

Focused command: npx vitest run src/__tests__/switch-now.test.ts --testTimeout=30000
Result: 28 tests failed as expected: 27 reach the absent switchNow API; format migration expects 6 and receives 5. The fixture import and backup operations completed. Captured output: test-spec-run.txt.

Only test files and episode artifacts were written. No implementation or other story tests were read. Public API signatures came from the isolated researcher. All source data describes Robin Vale, a made-up person. No SOSIA_HOME or real twin was opened.

Audit walk, story bullets in order:

1. Given a made-up GigRadar database, when the step runs, then every link that opened before opens after, and sides give the same answers.
   Tests: keeps imported links, takes a final import and opens the fourteen day way back; preserves source sides on imported recordings while new own facts have no imported origin; settled %s interviews do not block the step; an interview still waiting refuses before changing the mirror; normal import still refuses an own twin; hourly import skips an own twin without needing the source

2. Given no backup, an old one, no sign, or no word from the owner, when asked, then it refuses, says which, and nothing changed.
   Tests: refuses %s and leaves the mirror unchanged; refuses a %s capability without changing the twin

3. Given a fact GigRadar marked confirmed, when the twin is own, then it is not confirmed, and says "GigRadar says you confirmed this"; one tap makes it confirmed.
   Tests: lowers imported confirmation, retains its provenance, and accepts one owner yes

4. Given a crash at any point, when opened again, then the twin is wholly a mirror or wholly own.
   Tests: reopens wholly mirror or own after a crash at %s

5. Given 14 days have not passed, when the owner goes back, then the mirror is as it was and what was written since is named and kept.
   Tests: going back within fourteen days restores the mirror and names and keeps own additions

6. Given a format 5 twin, when opened, then it steps to 6 with a copy kept.
   Tests: opening a format five twin migrates to six and keeps a readable format five copy

7. Given the finished work, when scripts/verify runs, then it ends with VERIFY OK.
   Tests: External scripts/verify gate deferred to dragon by operator; no local full suite/build.

References re-read: .pHive/epics/real-twin/docs/design-discussion.md and architect-review.md. Tests follow the final import, one transaction, explicit owner confirmation, origin retention, and fourteen-day rollback contracts.

Coverage limits: the crash tests use the specified stop hook, not child SIGKILL; exhaustive link types, forgotten-piece exclusion, and exact user-facing confirmation wording still need review coverage. The source-side check covers recordings and the own-piece provenance check covers facts. Refusal unchanged checks compare mode and graph rows, not every home file. Existing suite and scripts/verify were not run: operator requires dragon for the full gate. This is red test evidence, not finished product validation.

audit-first walk: BLOCKED (AC #7 external verification pending; AC #1 and #4 need broader crash/link coverage). A completed test-spec marker is deliberately not written; the implementation may proceed on the delivered red tests with these explicit coverage limits.
