# Independent owner-fix review

Reviewed `9d8db56` against prior PR `cb04f5be`, including current owner fixes and refreshed #171 integration. Bound reviewer persona, review skill, verify skill and default rubric were read. This is the dispatched independent reviewer step, not a self-review. Dependency features were examined for integration with the seven fixes, not claimed as a new review of their entire implementation.

## Findings

No critical or improvement findings in the seven fixes. Reviewed the final two dependency test expectation corrections as well.

## Verify evidence and acceptance audit

1. **Supported:** “Backup: do not judge a given backup by file times.” “switch now makes its own backup while it holds the folder lock, right before the final import” and checks private restoration, every SQLite file, live counts/hashes, with optional destination. `src/switch.ts:190,213`, `src/backup.ts:541,562,639`, `src/cli.ts:217`; tests `src/__tests__/switch-now.test.ts:82,102,110,120,136,141,153,160`. Tests cover drift without mtime, corruption, lock ownership, refusal before import and scratch permissions. The comparison copies neighbours before sanitizing (`src/backup.ts:591`), preserving live tokens and database bytes. Rowid/bigint-aware logical hashing avoids backup page-layout differences.
2. **Supported:** “Upgrade check: expected additions come from the steps that run, never from a number. This step ends as format 8 (#169 takes 6, #171 takes 7). Test from 5, 6 and 7, with twin_id missing.” `src/home.ts:18`, `src/upgrade.ts:59,70,76,160`; `src/__tests__/switch-now.test.ts:61`. Actual predecessor migrations execute on fixtures lacking appropriate columns, origins and identity; snapshot bytes and fact rows are retained.
3. **Supported:** “Everything from GigRadar stays listed as long as one piece carries it, with its count, and can be changed or taken away.” `src/sides.ts:185,202`, `src/for-others.ts:154,163`; test `src/__tests__/switch-now.test.ts:170` verifies both views/counts and revoked side/private visibility.
4. **Supported:** “What was written since: only what the owner or a program really wrote; not the switch's own marks, no doubles.” `src/switch.ts:321,350,359`; tests `src/__tests__/switch-now.test.ts:187,192,200`. Baseline normalization removes imported downgrades while preserving actual reconfirmation as a fact and new evidence. Origins are excluded; edges use canonical links.
5. **Supported:** “Locked: wait, then a plain busy message and nothing changed. Never a raw database error. Test with an open reader.” `src/import-gigradar.ts:93`, `src/switch.ts:193,281`; test `src/__tests__/switch-now.test.ts:206` holds a real read transaction and asserts BusyError, elapsed BUSY_WAIT_MS and unchanged active bytes.
6. **Supported:** “Only not yet includes GigRadar says you confirmed this; it has a place in the order of Your yes; Waiting shows it beside the Yes button. Words only, in today's look; no new layout.” `web/src/screens/Record.tsx:357,374`, `web/src/screens/Waiting.tsx:404`; tests `web/src/__tests__/record.test.tsx:250,1161,1168`. Attribution shares Not yet's rank, both directions are tested, and Waiting uses its existing soft text style.
7. **Supported:** “Tests that hard-code format 5.” `src/__tests__/record.test.ts:324`, `src/__tests__/interview-read.test.ts:214`; failing-first evidence in `review-fixes-test-spec.md`. Current-format assertions replace equality to 5; missing identity/origins are explicit. Two newly merged dependency test files now use TWIN_FORMAT; their reviewed changes retain migration/content assertions.

## References and contradictions

Re-read owner PR comment (`gh pr view 175 --comments`), authoritative issue comment `01a2ca7b-0b7d-7517-a5ff-334732a95e9e`, `CLAUDE.md`, `docs/ARCHITECTURE.md` and `research-findings.md`. The original research's step-5 origins and supplied-backup premise are superseded by the later owner decision and actual migration sequence. Current architecture consistently describes format 8 and fresh locked backup verification. Documented secret exclusions remain intentional.

## Command/test evidence

- Tester report: review-1/review-2 selection 18 passed, 57 skipped; failing-first cases for seven requests recorded in `review-fixes-test-spec.md`.
- Refreshed backend report: root/web typechecks passed, web record 42/42 passed, public check 762 files passed.
- Refreshed 11-file backend run: 218 passed, 3 failed solely on newly merged dependency hardcoded format-7 expectations (`certificate-identity.test.ts`, `old-document-upgrade.test.ts`). Minimal current-format fixes inspected: imports plus expected target version only. Their two-file rerun passed 19/19 and root typecheck passed again. Thus the 221-test selection is cumulatively green; the whole selection was not rerun. Evidence: `review-fixes-implementation.md`.
- Full scripts/verify is absent by explicit owner decision, deferred to owner/dragon. No full suite, heavy build or real twin access occurred. Reviewer did not duplicate the supplied runs.

## Rubric and audit

Source review passes spec-fidelity, domain-compliance, security, architecture, convention-adherence and performance. Test-coverage also passes after inspecting the two dependency expectation corrections and their selected green rerun. Backend changes stay in src/docs, tester changes in tests, frontend changes in existing screens. No platform/status mutations were performed by this reviewer.

Audit-first walk: complete (7/7 ACs evidenced, 5/5 task refs re-read). Final change_verdict: **passed**, computed from the seven passing default-rubric criteria above. This is a code-review verdict, not a claim that the deferred full delivery gate ran.
