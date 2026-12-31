# RT-11 owner review regression tests

Fixture-only targeted tests. No real twin, full suite, build, commit, or platform mutation by tester. Current owner decisions supersede the earlier supplied-backup and format-6 story assumptions. Production work remains with the implementation agent.

## Failing-first evidence

- `npx vitest run src/__tests__/switch-now.test.ts -t 'review [345]' --maxWorkers=1`: initially 4 failed, 58 skipped. Source controls absent after switch; immediate rollback preview showed phantom imported writes; added edge appeared as `career_edges row 1`; held reader raised raw database locked after about 145ms.
- From `web/`, `npx vitest run src/__tests__/record.test.tsx -t 'review 6|attributed words' --maxWorkers=1`: 3 failed, 38 skipped. Waiting omitted attribution; Only not yet omitted Loom tuning; Your yes sorted it last as unknown. An initial malformed new web fixture was corrected before this meaningful failing run.
- `npx vitest run src/__tests__/record.test.ts src/__tests__/interview-read.test.ts -t 'is 5|older twin gains' --maxWorkers=1`: 2 failed, 44 skipped due to hardcoded format 5. After dynamic expectations and realistic pre-identity fixture, `-t 'at least 5|older twin gains'` passed both.
- `npx vitest run src/__tests__/switch-now.test.ts -t 'review 1' --maxWorkers=1`: 8 failed, 57 skipped. New backup destination and omitted destination both refused; corrupt choices/chats/writing/voice/nested SQLite archives with recomputed hashes were accepted; verification scratch was outside home.
- Latest checkpoint: `npx vitest run src/__tests__/switch-now.test.ts -t 'review 1|owner reconfirmation' --maxWorkers=1`: 8 intended backup failures, 1 reconfirmation pass, 56 skipped. Reconfirmation legitimately adds evidence as well as changing the fact; its assertion names both. Backup writing fixture queries the actual `pieces` table.

## Acceptance mapping

```yaml
tests:
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 1: creates a fresh optional-destination backup including mutations after an old archive'
    acceptance_criteria: 'switchNow creates own verified backup UNDER existing folder lock right before final import; optional --backup destination'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 1: no backup argument creates its own archive under the folder lock'
    acceptance_criteria: 'optional --backup destination'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 1: rejects corrupt archived SQLite %s even with matching manifest hashes'
    acceptance_criteria: 'every SQLite integrity'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 1: verification scratch stays private inside home'
    acceptance_criteria: 'private scratch inside home'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 3: origin-backed GigRadar controls stay counted and editable after ownership'
    acceptance_criteria: 'origin-backed GigRadar sources counted/editable after switch'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 4: an immediate way-back preview has no phantom writes'
    acceptance_criteria: 'no phantom writtenSince or doubles, actual writes named'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 4: names actual post-switch fact and edge writes once'
    acceptance_criteria: 'no phantom writtenSince or doubles, actual writes named'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 4: an owner reconfirmation after the switch is a real named write'
    acceptance_criteria: 'no phantom writtenSince or doubles, actual writes named'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 5: a held SQLite reader waits then reports BusyError without changing active bytes'
    acceptance_criteria: 'held SQLite reader waits BUSY_WAIT_MS then BusyError unchanged'
    type: integration
  - file: web/src/__tests__/record.test.tsx
    test_name: 'review 6: Only not yet includes GigRadar-attributed facts awaiting the owner'
    acceptance_criteria: 'Record Only not yet includes saidByGigradar'
    type: integration
  - file: web/src/__tests__/record.test.tsx
    test_name: 'review 6: Your yes sorts attributed facts with other facts awaiting the owner in both directions'
    acceptance_criteria: 'defined Your yes sort'
    type: integration
  - file: web/src/__tests__/record.test.tsx
    test_name: "shows GigRadar's confirmation as attributed words until one owner yes (rt-11)"
    acceptance_criteria: 'Waiting words beside Yes'
    type: integration
  - file: src/__tests__/record.test.ts
    test_name: 'is at least 5, with the suggestions, the documents, evidence that is a test and interviews'
    acceptance_criteria: 'capture existing record/interview hardcoded failures then correct realistic expectations/tests'
    type: integration
  - file: src/__tests__/interview-read.test.ts
    test_name: 'an older twin gains the interviews table, keeps its rows, and can be interviewed'
    acceptance_criteria: 'capture existing record/interview hardcoded failures then correct realistic expectations/tests'
    type: integration
```

## Final additions and verification

- Review 2: `review 2: upgrades real format %s without identity through the actual predecessor steps` covers formats 5, 6 and 7, removing absent predecessor columns and identity/origin schema, executing the actual merged steps, preserving exact old snapshot bytes and fact rows, and checking read_note, sources and origins afterward. Initial command `npx vitest run src/__tests__/switch-now.test.ts -t 'review 2' --maxWorkers=1` produced 2 intended failures (formats 6/7, twin_meta 3 to 4) and 1 pass (format 5).
- Review 1: `review 1: locked verification refuses live %s drift without relying on mtime` covers same-mtime changed regular bytes, SQLite row-content changes with unchanged count, added file and removed file. `review 1: the verified helper requires the existing switch lock` covers the lock prerequisite. Initial selected run had 5 failures because the agreed helper export was not implemented yet; this is interface TDD evidence, not a claim of five observed logic defects.
- Review 1: `review 1: switch refuses a failed fresh verification under its lock before final import` verifies the switch actually calls the verified helper under its lock and keeps active bytes unchanged on failed verification even when fresh source data awaits import. `review 1: backup refusal leaves every active database byte unchanged` supplies an actual corrupt live SQLite sidecar. Both passed after implementation.
- Scratch location test also checks mode 0700.
- Latest tester run: `npx vitest run src/__tests__/switch-now.test.ts -t 'review [12]' --maxWorkers=1`: **18 passed, 57 skipped** after implementation. Final broader focused checks are delegated to backend; no full suite was run by this tester.

```yaml
additional_tests:
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 2: upgrades real format %s without identity through the actual predecessor steps'
    acceptance_criteria: 'format 5/6/7 missing twin_id upgrade to format 8 using actual predecessor migrations'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 1: locked verification refuses live %s drift without relying on mtime'
    acceptance_criteria: 'hashes/counts live; no mtime'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 1: the verified helper requires the existing switch lock'
    acceptance_criteria: 'switchNow creates own verified backup UNDER existing folder lock right before final import'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 1: switch refuses a failed fresh verification under its lock before final import'
    acceptance_criteria: 'active bytes unchanged on refusal'
    type: integration
  - file: src/__tests__/switch-now.test.ts
    test_name: 'review 1: backup refusal leaves every active database byte unchanged'
    acceptance_criteria: 'active bytes unchanged on refusal'
    type: integration
```

## Audit walk

1. “switchNow creates own verified backup UNDER existing folder lock right before final import; optional --backup destination; private scratch inside home, every SQLite integrity, hashes/counts live; no mtime.” Covered by review-1 cases above: switch integration, default/explicit destination, full modified-state archive, root/nested corrupt SQLite with recomputed manifests, private scratch, live drift and lock assertions.
2. “format8 depends on pending #169,#171; defer those upgrade tests until I signal.” Signal received after real dependency integration; format5/6/7 migration test uses actual steps, with no synthetic migrations.
3. “origin-backed GigRadar sources counted/editable after switch.” Review3 verifies both source views, counts and subsequent side/visibility edits.
4. “no phantom writtenSince or doubles, actual writes named.” Review4 checks empty baseline, exact added fact/edge links, and real reconfirmation fact/evidence writes.
5. “held SQLite reader waits BUSY_WAIT_MS then BusyError unchanged.” Review5 holds an actual read transaction, checks error class, minimum wait and unchanged active bytes.
6. “Record Only not yet includes saidByGigradar, defined Your yes sort, Waiting words beside Yes.” Web tests cover the filter, both sort directions and attribution before the existing confirmation action.
7. “capture existing record/interview hardcoded failures then correct realistic expectations/tests.” Both original failures captured and corrected; realistic older fixtures delete identity/origins.

References re-read: tester.md role contract; CLAUDE.md; docs/ARCHITECTURE.md; PR175 owner review; merged src/upgrade.ts real migration definitions. Architecture's supplied recent backup and format-6 wording is superseded by the explicit owner decision and actual merged format sequence.

Existing refusal active-byte and SIGKILL coverage retained. Superseded supplied-backup stale/missing/future/wrong-twin prerequisite cases removed: `--backup` now names an output destination. Consent, capability, waiting-proposal and realistic format-5 refusal checks retained.

Audit-first walk: complete (AC 7/7 covered, refs 5/5 re-read). This declares coverage completion, not the full delivery gate green. No completed episode marker written; backend owns final focused verification and reviewer owns acceptance.
