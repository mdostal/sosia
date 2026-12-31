## Implemented

- `src/switch.ts`: explicit async `switchNow`, capability subprocess guard, checked backup, existing-link preservation, last-import staging, snapshot, provenance/confirmation/mode transaction, atomic publication and five synchronous fault hooks. Legacy go remains intact.
- `src/import-gigradar.ts`: switch-lock-checked composition helper, same source SQLite transaction for copying and switch reads, preserved twin identity, and hourly own-mode successful skip before source access.
- `src/home.ts`, `src/upgrade.ts`: format 6 origins and opaque twin identity, including copy-preserving format-5 migration.
- `src/backup.ts`: archives retain twin identity; switch validation checks archive integrity, every payload hash/size, freshness, embedded twin identity/integrity and foreign/newer formats.
- `src/sides.ts`, `src/owner.ts`: per-piece GigRadar source after ownership and saidByGigradar fact flag until existing one-tap confirmation. New own pieces have no imported origin.
- `src/cli.ts`: now flags and hourly import option.
- README, ARCHITECTURE and CONTEXT updated.

## Write boundaries and source stability

The switch acquires one folder lock before reading prerequisites. It never calls openTwin/upgrade on the active database during refusal checks. Source import opens one read-only SQLite transaction; copyTable verifies copied rows before exclusions, and readSwitchSnapshot uses that same connection/transaction. The callback only sees a committed staged mirror. Forgotten exclusions happen before indexing. Existing addresses and internal/held addresses are checked before any snapshot or ownership change.

The mirror snapshot is copied from the final-import stage and fsynced, then the folder is fsynced on POSIX. One transaction on the staged database fills origin records, downgrades graph/evidence confirmations, and sets mode plus rollback metadata. The committed stage is fsynced before the existing atomic replacement. The folder is fsynced after publication. Snapshot cleanup checks active switch_snapshot in case replacement succeeded before a later close error. Process death before publication leaves the active mirror; death after publication leaves own plus the snapshot. Stale stage/journal files are removed under the lock on retry. Existing non-DELETE journal mode refuses without changing it; Windows has no directory fsync through this API.

## Validation

- Initial independent contract: 28/28 passed after tester corrected canonical link fixtures.
- Focused regression: seven files, 121/121 passed (switch-now, switch, upgrade, backup, sides, owner, twin).
- Expanded regression after independent tests were added: nine files, 173/174 passed. The only failure was tester fixture misuse of forget. Resolved by the independent tester: the corrected source fixture includes the fields required by the existing forget API; latest expanded own-now suite passes 58/58 including forgotten recording/turn exclusion. Eight regression files passed, including public-copy and for-others.
- Final npm run typecheck: passed.
- scripts/check-public: passed, 686 files.
- No tests were modified by implementation. No full verify or heavy build run on this host; required integration gate remains for dragon.

## Review limits

External hourly scheduler adoption is pending; only the repository command is delivered. Capability timeout is five seconds. Backup files without an identity cannot authorize early ownership; open/upgrade and take a new backup first. The existing Record confirmation cell now renders “GigRadar says you confirmed this” when saidByGigradar is true; confirmed, withdrawn and denied states retain precedence. No new switch screen is added. No real twin or SOSIA_HOME was read. No commit, issue or PR action was taken by this step.

## Independent-review fixes

The existing Record confirmation display consumes `saidByGigradar`, with an optional field added to the web API type. It displays the required exact phrase until the existing one-fact yes confirms the fact.

Crash instrumentation now includes `snapshot-created` (copy exists before chmod/fsync), `origins`, `downgraded`, `mode` (all inside the uncommitted staged transaction), and `renamed` (immediately after active rename, before directory fsync). Each individual transactional INSERT/UPDATE/meta write also invokes `write:N`: for the fixture, 1–5 insert origins, 6–8 downgrade node/edge/evidence, and 9–13 write ownership metadata. All pre-rename stages leave mirror active; renamed/published expose own with its snapshot. Existing stages remain compatible. Tester owns SIGKILL and visible-label tests.

After these fixes, root and web typechecks passed; the two focused backend switch suites passed 60/60. No implementation edits to tests.

## Final independent test-author evidence

`npx vitest run src/__tests__/switch-now.test.ts --testTimeout=30000`: 58/58 passed, including actual SIGKILL after all 13 ownership transaction statements and snapshot/publication boundaries. `cd web && npx vitest run src/__tests__/record.test.tsx --maxWorkers=1`: 39/39 passed, including exact GigRadar attribution disappearing after one owner yes. Full verification remains deferred; no VERIFY OK claim.

## Final independent reviewer validation

Nine focused backend suites: 194/194 passed. Affected Record UI suite: 39/39 passed. Root and web typechecks passed. Public check passed (693 files). The final combined regression supersedes the earlier 173/174 fixture failure. Independent review verdict passed; see review-final.md for exact commands, per-write crash mapping and the deferred full-gate/deployment limits.
