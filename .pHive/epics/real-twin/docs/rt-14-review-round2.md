# rt-14 second review — core evidence

## Red before fixes

`npx vitest run src/__tests__/automatic-backup.test.ts -t 'second-review'`: **7 failed, 26 skipped**. The failures were newest-copy deletion on rollback, missing private child under a normal unchanged 0755 parent, acceptance of nonsticky shared-write parents, hour-long publication-busy retry suppression, source-change false disk errors, linked switch backup writes, and rejection of a home under a linked ancestor.

An additional migration regression, `-t 'existing default destination'`, failed before canonicalizing a previously saved default destination through a home alias.

## Green after fixes

`npx vitest run src/__tests__/automatic-backup.test.ts`: **40 passed** (12.38 seconds). Additional cases cover sticky shared parents, known permissionless disks versus unknown permission failures, foreign/linked private children, filesystem capability probes, read-only Windows parent ACLs, and switch-folder replacement during capture. `npx vitest run src/__tests__/automatic-backup.test.ts -t 'Windows parent|source changes without|existing default'`: **3 passed, 37 skipped** (2.07 seconds), covering the final ACL generic-bit, fallback-counter, and alias-lastFile corrections. The independent reviewer runs combined core checks on the final files.

`git diff --check`: passed. Typecheck/UI results are recorded by the API/UI agent; the temporary missing-warning fixture error was fixed there.

## Decisions implemented

- Future-dated copies are preserved but claim no weekly/monthly slot; the newly published target is always kept.
- A chosen parent keeps its rights and remains the Settings destination. Sosia writes inside its own `Sosia backups` child, private on permission-capable disks; archives are 0600 on POSIX. Nonsticky parents writable by others are refused. Windows parent ACL checks allow read-only access and reject other-user mutation rights; the child uses `privateFolder()`.
- Explicit FAT/exFAT detection permits disks without rights, with `warning: "This disk cannot keep backup files private from other users."`. Linux statfs magic is used only on Linux; macOS resolves the mounted device with df before diskutil; Windows uses Get-Volume -FilePath. Unknown/probe errors remain strict.
- Only real failures record retry backoff. Busy and source-change conflicts do not record a disk error or postpone the next tick. Three consecutive source-change conflicts cause the fourth attempt to retain the source lock through capture, restore, transfer, and publication. This protects concurrent forgetting while ensuring a busy twin eventually gets a checked copy.
- Home is canonicalized, including older saved default paths. Switch backup staging stays in private home scratch, with destination checks around the final transfer/publication; linked backups folders are refused.

## Scope and platform limits

Actual disposable POSIX folder modes, archive modes, symlinks, SQLite backup/restore, cancellation, contention, and retention were exercised on the macOS worker. FAT/exFAT recognition and Windows ACL/probe cases use controlled mocks; no removable FAT disk or live Windows filesystem was available. No real twin was opened. Full scripts/verify remains with the operator as explicitly requested. Plugin-hive developer persona was followed within the authorized focused-test scope.
