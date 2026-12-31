# rt-14 third review — core evidence

All commands below name one test file. No combined test invocation or scripts/verify was run. Fixtures contain invented data in disposable folders; no real twin was accessed.

## Failing tests before fixes

- `npx vitest run src/__tests__/automatic-backup.test.ts -t third-review`: **5 failed, 40 skipped**. Intended failures: dead-process plaintext/parts survived; changed destination warning was overwritten; a concurrent winner was replaced; a retry cleared a saved disk error; copied archive/directory were not synced before success.
- `npx vitest run src/__tests__/automatic-backup.test.ts -t 'saved disk error'`: **1 failed, 44 skipped**, after adding the assertion that selecting a destination must also retain a saved error until successful backup.
- `npx vitest run src/__tests__/automatic-backup.test.ts -t 'published 1000'`: **1 failed, 46 skipped**. A concurrent winner timestamped one second after this run started was still replaced. Publication now compares the captured success identity as well as the interval, preserving clock-rollback behavior for an unchanged older future timestamp.
- `npx vitest run src/__tests__/backup-leftovers.test.ts`: **2 failed** before extending cleanup to the exact default manual-backup partial, SQLite journal, and plaintext `.d` work shapes under local backups. Arbitrary owner-named partials remain excluded.

## Passing checks

- `npx vitest run src/__tests__/automatic-backup.test.ts`: **47 passed**, 14.25 seconds. Includes source/error/destination/concurrent-publish checks, ordered file-sync → archive-rename → directory-sync → success-save, and genuine directory-sync EIO preserving the prior good backup.
- `npx vitest run src/__tests__/backup-leftovers.test.ts`: **2 passed**, 146 ms after the final narrow helper extension. Dead default partial/work/journal artifacts are removed; live young ones refuse forget through BusyError; expired reused-PID artifacts are removed; completed manual and arbitrary user-named files stay untouched.
- `git diff --check`: passed.

Startup and forget integration checks, independent backup/switch regression checks, and typecheck results are reported separately by their owners.

## Result

Verified backup scratch and outer transfer parts now carry PID and UUID. One helper recognizes exact current and legacy verified-backup shapes, plus exact default manual partial/work/journal names locally. It removes dead-PID or older-than-one-day artifacts without following links. Live young or legacy unknown-owner artifacts remain; forget refuses them as busy before modifying the source. Expiry uses wall-clock time rather than the logical backup schedule date. The helper runs at startup, before backups under lock, and before forget succeeds; external-part cleanup runs only after the destination identity was validated.

Publication under the source lock discards a candidate when the chosen destination changed or another process published since capture. A retry preserves any saved disk error; only successful publication clears it. Copied archives are fsynced before rename and their destination directory is synced before success/retention; genuine EIO is no longer swallowed as unsupported directory sync. Updated document/writing regressions verify forget is busy during an active restore, then succeeds and scrubs the final published archive after scratch cleanup.

Plugin-hive developer persona applied within the operator's single-test-file scope. Full scripts/verify remains with the operator.
