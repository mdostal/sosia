# rt-14 implementation evidence

Implemented automatic own-twin backups while the app is open; mirror/no twin skip. A successful copy is due every 24 hours, with failed attempts throttled to one hour. The source folder lock spans backup, restore verification and publication. Switch-over uses the same checked backup while retaining the lock through ownership change.

The destination defaults to backups/automatic. An existing external folder can be saved in Settings; missing destinations are never recreated. Each candidate is restored to a private disposable folder, and every twin table count is compared with the archived twin before publication. Cleanup runs on success and failure. The local manifest retains seven recent copies and the first of each UTC month, pruning only scheduled files in the current destination. Manual copies are never pruned.

Settings exposes destination, last checked copy and failures. Local schedule state is excluded from backups and retained on restore; failed state writes leave in-memory errors visible. Server startup triggers a copy and shutdown waits for the active copy. Forget also scrubs default local automatic archives, retaining the existing warning about external backups.

## Research and decisions

Read CLAUDE.md, docs/ARCHITECTURE.md, the rt-14 story, design discussion and architect review from origin/docs/real-twin-full-history. Reused backup/restore, folder locks, private-folder and existing HTTP/Settings patterns. Chose a separate automatic subfolder to avoid changing manual downloads. Used the archived snapshot, not the changing live twin, as the restore count reference. The switch retains its existing rollback database snapshot as well as the new whole-folder backup.

## TDD and focused verification

Tester wrote the initial seven acceptance tests without reading implementation. Initial run failed because automatic-backup.ts was absent. Implementation made them pass; acceptance tests were not modified. Switch specialist adapted the existing synchronous API tests and added three regressions. Tester added server/UI tests and adapted one old assertion that assumed own startup produced no backup.

- npm test -- src/__tests__/app-backup.test.ts src/__tests__/app-automatic-backup.test.ts src/__tests__/automatic-backup.test.ts src/__tests__/switch.test.ts src/__tests__/backup.test.ts src/__tests__/forget.test.ts: 6 files, 64 tests passed (including automatic-archive source erasure regression).
- npm test -w web -- src/__tests__/automatic-backup.test.tsx src/__tests__/backup.test.tsx: 2 files, 7 tests passed.
- npm run typecheck: passed.
- npm run typecheck -w web: passed.
- git diff --check: passed.
- scripts/check-public: check-public OK (658 files), current files only.
- scripts/check-tokens: check-tokens OK.

All data was synthetic and disposable. No real twin or SOSIA_HOME was read. Full scripts/verify was not run: this hive runtime forbids heavy builds/full suites; the full gate remains required on dragon. No VERIFY OK claim is made.

## Changed code

src/automatic-backup.ts, src/backup.ts, src/app/server.ts, src/switch.ts, src/cli.ts, src/forget.ts, web/src/screens/Settings.tsx. Documentation updated in README.md, docs/ARCHITECTURE.md and .pHive/CONTEXT.md. Tests are in the corresponding backup, automatic-backup and switch files.
