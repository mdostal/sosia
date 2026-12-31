# rt-14 second follow-up: independent review

skill_invoked: `plugin-hive/skills/review/SKILL.md`; persona: `hive/agents/reviewer.md`.

**change_verdict: passed**, scoped to the owner's six decisions following review of `d7eddb8c`. No remaining actionable blocking finding in that scope. Full `scripts/verify` remains with the owner; this is not a full-gate pass.

## Decision audit

| Owner decision | Final evidence |
| --- | --- |
| “The newest backup is never pruned, and copies dated in the future take no slot.” | `src/automatic-backup.ts:182` excludes future entries from day/month slots; `:184` preserves the newly published target. Clock rollback with seven future copies: `src/__tests__/automatic-backup.test.ts:346`. |
| “do NOT refuse a normal folder” and “never change the rights of a folder the owner chose” | `src/automatic-backup.ts:86` selects a private child; `src/backup-privacy.ts:29` checks the parent without changing it. Tests cover unchanged 0755 and sticky parents, unsafe shared parents, private child/file modes, foreign ownership, known permissionless disks, strict unknown failures and Windows read-only versus mutation ACLs at `src/__tests__/automatic-backup.test.ts:356`, `:367`, `:415`, `:421`, `:434`, `:450`, `:471`. Settings warning is a plain paragraph at `web/src/screens/Settings.tsx:1006`. |
| “409 and no saved error” for busy | `src/app/server.ts:2062` explicitly maps `BusyError`; scheduler classifies it separately at `src/automatic-backup.ts:301`. Capture does not record a failed-attempt timestamp, so publication contention retries even when the catch cannot reacquire the lock. `src/__tests__/automatic-backup.test.ts:373` and the API regression cover this. |
| “no error, no hour's wait” and “After three tries in a row” use the locked fallback | Source conflicts retry at the next tick; the fourth attempt retains the lock through capture, restore, transfer and publication at `src/automatic-backup.ts:288`. Captured live counts remain the verification reference; source/forget checks remain in place. Conflict and fallback test: `src/__tests__/automatic-backup.test.ts:384`; document and writing-only forget regressions at `:267` and `:276`. |
| “refuse a linked `<home>/backups` in the switch backup and in forget” while linked home ancestors work | Switch uses private local staging and checks the target before transfer/publication at `src/automatic-backup.ts:135`. Forget refuses before even an upgrade mutates the twin at `src/forget.ts:423`. Fresh and saved-state home aliases are covered at `src/__tests__/automatic-backup.test.ts:409` and `:462`; switch replacement at `:484`; forget tests verify unchanged source and external bytes on refusal. |
| Demo “PUT /api/backup/automatic answers 409 and changes nothing” | `src/app/server.ts:2057` refuses before parsing or changing a folder. The API regression confirms neither home is modified and demo deletion still succeeds. |

**audit-first walk: complete (6/6 owner decisions evidenced; latest issue decision and PR review re-read).** The default rubric passes scoped fidelity, security, architecture, domain compliance, conventions, performance and test coverage. This audit supports the change verdict above.

Review identified and implementation corrected the Windows composite `Modify` mask rejecting read-only access, the saved default destination retaining an aliased home prefix, and the switch's remaining target-local staging boundary. Final tests include these cases. Permission probes use actual path/volume selection, bounded subprocesses, and strict handling of unknown/error results. The Windows mutation mask includes generic write/all rights without treating generic read as write; Microsoft's [FileSystemRights reference](https://learn.microsoft.com/en-us/dotnet/api/system.security.accesscontrol.filesystemrights) informed this check.

## Validation and limits

Independent combined run: **7 core suites, 106 tests passed**, with `--maxWorkers=1`: backup, switch, forget, automatic-backup, automatic-backup-lifecycle, app-automatic-backup and app-backup. `scripts/check-public` passed (699 files, including this artifact), `scripts/check-tokens` passed, and `git diff --check` was clean. Companion integration evidence records root/web typechecks and three focused web tests passing in `rt-14-round2-api-forget-ui.md`.

All fixtures are disposable synthetic twins. No real twin, `SOSIA_HOME`, full suite or package build was used. Windows ACL and permissionless-filesystem branches are covered with simulated responses, not a native Windows machine or actual FAT/exFAT mount. Cancellation and filesystem guards remain cooperative/best-effort as documented. Full verification is explicitly reserved for the owner.
