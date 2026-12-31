# Review fixes implementation

Implemented the owner review of PR 175, with the subsequent decision that the switch makes its own backup under its existing folder lock. No real twin was opened.

- `src/backup.ts`, `src/switch.ts`, `src/cli.ts`: optional backup output destination (default `backups/`), asynchronous folder lock retained through backup and verification, private restoration scratch inside the twin folder, integrity of every SQLite payload, live file hashes and database schema/row counts/hashes, and eligible file manifest comparison. The existing backup API still takes its own lock. Neighbour secret normalization works on a private SQLite copy and leaves the live store untouched.
- `src/sides.ts`, `src/for-others.ts`: origin-backed GigRadar source settings remain visible and counted after ownership.
- `src/switch.ts`: rollback preview compares with the switch-normalized snapshot baseline, omits origin bookkeeping, and names edges with their links. Genuine subsequent owner confirmations and evidence remain visible.
- `src/import-gigradar.ts`, `src/switch.ts`: SQLite waits use the existing timeout; replacement lock contention becomes BusyError before active publication.
- `src/home.ts`, `src/upgrade.ts`: actual dependency migrations retain document notes at format 6 and certificate sources at format 7; origin/identity is format 8. Executed upgrade steps declare intended metadata additions; no historical format threshold controls the count check.
- `web/src/screens/Record.tsx`, `Waiting.tsx`: imported attribution is visible beside the owner yes; attributed facts remain in Only not yet and share its sort rank, with alphabetical ties.
- README, architecture and context document the new backup contract and format 8.

## Validation

Failing-first regressions were supplied by the separate tester. Initial review 3/4/5 regressions: 4 failed, then 4 passed. Existing sides/for-others/switch tests: 54 passed. Backup and migration review regressions: 18 passed after the recorded red runs. Backup/switch-now focused checkpoint: 87 passed. The corrected reconfirmation expectation includes both its genuine new evidence link and fact link.

After refreshing the actual dependency branches, the final backend selection ran 221 tests in 11 files: 218 passed, with three failures solely from newly merged tests expecting format 7. The two old-document-upgrade cases and one certificate-identity case now use TWIN_FORMAT; their two-file rerun passed all 19 tests. No production code changed for those failures. Root typecheck passed again after these authorized test-maintenance edits.

Web typecheck passed; web record tests passed 42/42. Public hygiene passed (762 files). The backend selection covered backup, switch-now, switch, sides, for-others, record, interview-read, upgrade, old-document-upgrade, certificate-ingestion and certificate-identity. This was focused validation, not the full suite. The owner explicitly retains `scripts/verify`; it was not run on hive.

## Exact final commands

From the repository root (the first run produced 218 passes and the three stale format assertions documented above):

```sh
npm run -s typecheck && npx vitest run src/__tests__/backup.test.ts src/__tests__/switch-now.test.ts src/__tests__/switch.test.ts src/__tests__/sides.test.ts src/__tests__/for-others.test.ts src/__tests__/record.test.ts src/__tests__/interview-read.test.ts src/__tests__/upgrade.test.ts src/__tests__/old-document-upgrade.test.ts src/__tests__/certificate-ingestion.test.ts src/__tests__/certificate-identity.test.ts --maxWorkers=2
```

After only those two test files were corrected, from the repository root:

```sh
npm run -s typecheck && npx vitest run src/__tests__/certificate-identity.test.ts src/__tests__/old-document-upgrade.test.ts --maxWorkers=2
```

From `web/`:

```sh
npm run -s typecheck && npx vitest run src/__tests__/record.test.tsx --maxWorkers=2
```

From the repository root:

```sh
node scripts/check-public
```
