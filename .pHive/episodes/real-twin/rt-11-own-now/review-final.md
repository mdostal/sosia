## Review Verdict: passed

Reviewed SHA: 421d759fd1159a88f9a90b516847d6ddb26e8ed3 plus the six-file working diff containing the review fixes, against origin/dev 87b7d56.
skill_invoked: plugin-hive/skills/review/SKILL.md

Independent reviewer, distinct from implementation and test authors. Sequential local review under the explicit hive resource restriction. Both initial findings are resolved; no remaining code-review findings. This is code-ready, with full scripts/verify and deployment qualification explicitly outstanding, not VERIFY OK or permission to operate a real twin.

### Findings resolved

- `web/src/screens/Record.tsx:325` now displays exactly “GigRadar says you confirmed this” for the imported pending confirmation. Confirmed/denied/withdrawn states retain precedence. `web/src/__tests__/record.test.tsx:252` renders the phrase, performs exactly one yes through the existing Waiting route, then verifies Yes and disappearance of the attribution. No new switch UI was added.
- `src/switch.ts:235-266` calls an indexed hook after every ownership transaction mutating statement. `src/__tests__/switch-now.test.ts:183` actually SIGKILLs a child after each of the thirteen statements in the supported fixture, and at snapshot creation, transaction group boundaries, commit, immediate rename, and completed publication. Each child must report SIGKILL; all cases reopen, check state/link consistency, finish if still mirror, and roll back successfully. `src/import-gigradar.ts:97-108` now calls the publication hook immediately after rename, before directory fsync.
- `src/__tests__/switch-now.test.ts:240` directly checks confirmed edge demotion, all evidence demotion including version/edge targets, retained said_yes, and version provenance. Versions have no confirmation column and correctly retain said_yes=0.

### Acceptance audit — exact story bullets

1. **Satisfied:** “Given a made-up GigRadar database, when the step runs, then every link that opened before opens after, and sides give the same answers.” `src/switch.ts:224,291` preserves opening addresses and checks internal links; `src/sides.ts:66` retains per-piece GigRadar provenance. Tests `src/__tests__/switch-now.test.ts:129,217` cover side answers and fact/evidence/recording/turn/timestamp links. Shared infoOf covers public-copy/for-others and normalized recording pieces; those regression suites pass. New own material receives no imported origin.
2. **Satisfied:** “Given no backup, an old one, no sign, or no word from the owner, when asked, then it refuses, says which, and nothing changed.” `src/switch.ts:189-213`, `src/backup.ts:538`, tests `src/__tests__/switch-now.test.ts:68,201`. Raw readonly checks avoid openTwin migration; refusal tests compare bytes before recovery readers, including format-five cases. Backup validation checks archive application/version/integrity, file sizes/hashes, embedded DB identity/integrity, and invalid/future/one-hour-old dates. Identity-less backups require an explicit upgrade and new backup.
3. **Satisfied:** “Given a fact GigRadar marked confirmed, when the twin is own, then it is not confirmed, and says "GigRadar says you confirmed this"; one tap makes it confirmed.” `src/switch.ts:237-266`, `src/owner.ts:147`, `src/yes.ts:17`, `web/src/screens/Record.tsx:325`; backend test `src/__tests__/switch-now.test.ts:100` and UI test `web/src/__tests__/record.test.tsx:252`. Imported confirmation is attributed, not accepted as owner truth; one-fact yes remains the existing route.
4. **Satisfied for the requested process-crash contract:** “Given a crash at any point, when opened again, then the twin is wholly a mirror or wholly own.” Transaction/publication proof and per-statement SIGKILL coverage below. Tests `src/__tests__/switch-now.test.ts:183` exercise each mutating ownership statement and the distinct snapshot/publication write groups; no arbitrary machine-power-loss or syscall-internal fault claim is made.
5. **Satisfied:** “Given 14 days have not passed, when the owner goes back, then the mirror is as it was and what was written since is named and kept.” `src/switch.ts:216` and switchBack/writtenSince below it; test `src/__tests__/switch-now.test.ts:142`. Snapshot is the last-import mirror; own changes are named and retained in the kept copy. All SIGKILL cases also finish and roll back. Existing switch regression passes.
6. **Satisfied:** “Given a format 5 twin, when opened, then it steps to 6 with a copy kept.” `src/upgrade.ts:64,138`, `src/home.ts:19`, test `src/__tests__/switch-now.test.ts:154`, and passing upgrade regression. The retained old copy is opened and confirmed version five; ordinary refusal paths do not auto-upgrade.
7. **Explicitly deferred, not claimed satisfied:** “Given the finished work, when scripts/verify runs, then it ends with VERIFY OK.” Operator restriction forbids the full gate on hive; dragon is unavailable. The parent explicitly treats this as an external gate, not a code-review blocker. No VERIFY OK output exists for this change.

### Complete ownership write mapping and crash proof

The thirteen indexed statements are: 1–5 origin INSERTs for nodes, edges, versions, evidence, and episodes; 6 node confirmation UPDATE; 7 edge confirmation UPDATE; 8 evidence owner_confirmed UPDATE; 9 mode; 10 switched_at; 11 way_back_until; 12 switch_snapshot; 13 switch_skipped. Every conditional UPDATE branch calls wrote(), so any supported additional confirmation-bearing source column is instrumented too; the fixture's thirteen cases reflect the current supported schema. BEGIN/COMMIT bracket all those statements in a single transaction. Group hooks additionally delimit origins, downgrades, and metadata.

Source copying/fingerprints and readSwitchSnapshot share one read-only transaction in `src/import-gigradar.ts:167-191`. Forgotten exclusions happen before indexing. The newly created DELETE-journal stage commits and closes before the switch callback. Active non-DELETE modes refuse (`src/switch.ts:203`), avoiding unsafe raw copies of a live WAL main file. The staged committed mirror is copied, then snapshot file and parent directory are synced (`src/switch.ts:228-232`) before any ownership writes. `snapshot-created` kills before chmod/fsync; `snapshot` kills after them. Neither point has modified the active file.

The transaction at `src/switch.ts:234-268` changes only the private stage. Any process death before publication leaves the active mirror unchanged; retry discards stage and rollback journal (`src/import-gigradar.ts:161-163`). The committed stage closes and is explicitly fsynced at `src/switch.ts:270-271`. Publication is one rename while holding the folder lock and an exclusive transaction on the old DB (`src/import-gigradar.ts:92-108`), followed by directory sync at `src/switch.ts:274`. `renamed` kills before that sync; `published` follows it. No later database ownership writes occur. Snapshot cleanup inspects active metadata before removing anything (`src/switch.ts:281-284`), preserving rollback when rename succeeded before an exception.

The original five hooks alone were not exhaustive: imported and checked are both before ownership writes, with checked performing reads only. The final tests now cover the actual distinct write groups and every ownership SQL mutation rather than relabeling those five hooks as exhaustive. SQLite transaction isolation plus private-stage publication covers interruption within a SQL statement; executable tests cover the explicit boundaries. Windows skips directory fsync (`src/switch.ts:306`); this review does not establish Windows power-loss durability. Orphan inactive snapshots/stages after a kill do not become active records.

### References, cross-cutting concerns and rollout limits

Both cited references were reread: `.pHive/epics/real-twin/docs/design-discussion.md` (release C and owner answers) and `.pHive/epics/real-twin/docs/architect-review.md` (sections 2–3). Original switch-screen language is superseded by explicit CLI-only scope; the existing fact explanation remains required and is now implemented. README, ARCHITECTURE and CONTEXT describe new ownership/provenance behavior. No real twin or SOSIA_HOME accessed. Adapter boundary is retained: only import-gigradar opens the external source DB. Open/unknown interview proposals block; settled proposals and sessions do not. Source-side choices and shared public-copy/for-others consumers retain provenance through infoOf.

The hourly repository entry point (`src/import-gigradar.ts:133`) checks own mode before source access; ordinary import still refuses own. An actual external scheduler, automatic backup deployment, and real restore/rollout were not performed. These are deployment prerequisites, not implied by the code-review pass. Full scripts/verify remains pending on the authorized gate host.

### Reviewer-run commands and results

- Root: `npx vitest run src/__tests__/{switch-now,switch,upgrade,backup,sides,owner,twin,public-copy,for-others}.test.ts --testTimeout=30000 --maxWorkers=1` — **9 files, 194/194 passed**, 21.99s. Includes final switch-now 58 tests; supersedes the earlier 173/174 fixture failure.
- Web directory: `npx vitest run src/__tests__/record.test.tsx --maxWorkers=1` — **39/39 passed**, 1.17s.
- Root: `npm run typecheck` — passed.
- Root: `npm run typecheck --workspace web` — passed.
- Root: `scripts/check-public` — **check-public OK (693 files)**.

### Rubric roll-up

spec-fidelity PASS for code scope with the explicit external full-gate deferral recorded above; domain-compliance PASS (no additional team restrictions supplied, source/tests remain with their respective authors); security PASS (readonly active guards, backup integrity/identity checks, bounded local capability execution); architecture PASS (adapter, one source snapshot, private-stage transaction); convention-adherence PASS (existing confirmation and replacement routes); performance PASS (bounded capability process, one-time import work); test-coverage PASS (per-statement kills, refusal bytes, rollback/migration, visible explanation and regressions).

audit-first walk: complete (6/7 ACs fully evidenced, 1/7 explicitly deferred; 2/2 refs re-read).
change_verdict: passed, from the all-pass code-review rubric under the explicit full-gate deferral. No remaining findings. Full-gate/rollout acceptance remains pending.
