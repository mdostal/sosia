Independent post-implementation validation

Command: npx vitest run src/__tests__/switch-now.test.ts --testTimeout=30000
Result: 39 passed (39), 1 file passed. Duration 6.81 seconds.

Actual foreground child processes were terminated with SIGKILL at all five hooks: imported, checked, snapshot, committed, published. Every test asserted the child signal, reopened through public APIs, checked mode/confirmation/origin consistency and every fixture link class, then finished the switch (when still mirror) and successfully rolled back. No child remained running.

Refusal cases now compare active database and switch JSON bytes before calling recovery/migration readers. Four additional format-five refusal cases verify byte preservation and raw user_version remains five. The forgotten-recording test verifies both recording and turn stay absent after the final import. All fixture link classes (fact, evidence, recording, turn and timestamp anchor) open before and after; recording content is identical. Source-side assertions now require the expected concrete side before checking parity.

Test-author corrections: canonical sosia links replaced invalid shortened links; source episodes gained external_id, content_hash and file_path required by the existing public forget API. Forget only supports recordings/documents/writing, so the forgotten fixture uses a recording. No product source was read or changed during this phase.

Remaining qualification: deterministic hooks cover reported durable stage boundaries, not arbitrary instruction-level kill timing inside SQLite/fsync/rename. Independent source review must confirm no uncovered publication writes. Full scripts/verify remains deferred to dragon under the operator restriction. The focused tests do not claim VERIFY OK.

Audit update: AC1–6 have executable coverage; AC7 remains the explicit external gate. Both cited design references were read during the isolated test-spec phase. The earlier red run remains recorded separately as TDD evidence.

Review follow-up validation

Root command: npx vitest run src/__tests__/switch-now.test.ts --testTimeout=30000
Result: 57/57 passed, 13.05 seconds. The actual SIGKILL table now includes write:1 through write:13 (each mutating transaction statement), snapshot-created, origins, downgraded, mode, and renamed, in addition to the original five stages. Every child must report SIGKILL; each case checks recovery, completion and rollback. After renamed the active twin is own; all prepublication cases remain mirror.

Web command (web directory): npx vitest run src/__tests__/record.test.tsx -t 'rt-11' --maxWorkers=1
Result: 1 passed, 38 intentionally deselected, 532 milliseconds. The rendered Record displays exactly “GigRadar says you confirmed this”; one owner Yes through Waiting sends one yes request; the next Record renders Yes and no attributed phrase. Test uses the existing synthetic fake-server fixture. Initial fixture-only failures (missing proofMeans; ambiguous success-text matcher) were corrected by the test author.

No product source edits. These focused results supersede earlier test counts in this report; scripts/verify remains external.

Final focused result after reviewer-requested edge/version/evidence coverage:

- Root: npx vitest run src/__tests__/switch-now.test.ts --testTimeout=30000 — 58/58 passed, 11.46 seconds.
- Web (entire affected file): npx vitest run src/__tests__/record.test.tsx --maxWorkers=1 — 39/39 passed, 1.05 seconds.

The additional source fixture creates a confirmed uses_skill edge, a skill version, and confirmed evidence attached separately to the edge and version. The test verifies edge confirmation becomes proposed, every evidence owner_confirmed becomes zero, edge/evidence origins retain said_yes=1, and the version ID remains with said_yes=0. Versions have no confirmation column; tests do not invent one.

These are the final tester-owned results. Root/web typechecks were handled separately by the developer. Full scripts/verify was not run here.
