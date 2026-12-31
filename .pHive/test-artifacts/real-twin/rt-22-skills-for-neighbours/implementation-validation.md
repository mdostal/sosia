# rt-22 implementation validation

All commands ran on Hive against invented disposable twins. No real home or twin was opened. Full suites, heavy builds, scripts/verify and scripts/gate-summary were deliberately not run: the member reserved that gate for dragon.

## Passing checks

- `npm test -- src/__tests__/skills.test.ts src/__tests__/for-others.test.ts src/__tests__/neighbours.test.ts src/__tests__/app-neighbours.test.ts src/__tests__/backup-neighbours.test.ts src/__tests__/neighbours-doc.test.ts --maxWorkers=2`: 6 files, 65 tests passed.
- `npm test -- src/__tests__/mcp-http.test.ts src/__tests__/app-connections.test.ts --maxWorkers=2`: 2 files, 14 tests passed.
- `npm test -- src/__tests__/hardly-shown.test.ts src/__tests__/public-copy.test.ts --maxWorkers=2`: 2 files, 46 tests passed.
- From `web/`, `node ../node_modules/vitest/vitest.mjs run src/__tests__/seen.test.tsx src/__tests__/neighbours.test.tsx --maxWorkers=2`: 2 files, 16 tests passed.
- `npm run typecheck`: passed.
- `npm run typecheck -w web`: passed.
- `scripts/check-public`: passed (811 files).
- `git diff --check`: passed.

Earlier runs correctly exposed two obsolete assertions that skills cannot be private and have no privacy controls. The implementation agent did not edit tests; the tester updated them for the accepted contract, added lifecycle/co-use tests and reran them. A first web invocation through npm duplicated the existing --maxWorkers flag; the direct local vitest command above corrected the invocation.

## Implementation choices

- Marks persist only fingerprints and opaque random handles in neighbours.db, not skill names or passages. Cache: seven days, 64 snapshots, 100,000 skills per snapshot; pages: 100 rows.
- A final page completes the mark. Every continuation rebuilds and compares both visible state and delta; any intervening visible change returns mark_unknown. Clients must discard the partial load and restart.
- Identity includes neighbour token generation and side. Permission, switch, side and token changes invalidate saved marks. Deletion and backup copying clear disposable cache entries.
- Explicit privacy overrides the default described skill in existing read paths, public-copy skill metadata and hardly-shown neighbour results. The SourcePanel reuses existing visibility controls.
- life remains null. Unknown values stay null or empty lists. Dates use stored last-practiced/end dates; co-use requires visible pieces. No graph store changes.

## Review correction: private canonical name

The reviewer found that proving a private renamed skill through its old lookup name echoed the stored new name in an unknown answer. The tester first captured a failing regression. `OthersCall` now carries caller-supplied `requestedSkill`; private proof answers echo that input, with an empty string for direct internal calls without caller context. MCP delegates to the same `askForOthers` path.

After the parent merged the current dev base (0.8.0):

- `npm test -- src/__tests__/for-others.test.ts src/__tests__/skills.test.ts src/__tests__/neighbours.test.ts src/__tests__/neighbours-doc.test.ts src/__tests__/mcp-http.test.ts --maxWorkers=2`: 5 files, 61 tests passed.
- `npm run typecheck`: passed.
- `git diff --check`: passed.

## Final validation on merged dev

**149 distinct focused tests passed** across the batches above: the original 141, the added private-canonical-name regression, and seven Cardea/Suada contract tests. Repeated runs are not counted twice. This is a focused selection, not a full-suite claim.

The tester ran `npm test -- src/__tests__/cardea-suada.test.ts --maxWorkers=2`: 1 file, 7 tests passed, with the named-neighbour tool-list expectation updated for twin_skills and exact owner lists unchanged.

After the privacy correction, `npm run typecheck`, `npm run typecheck -w web`, `scripts/check-public` and `git diff --check` all passed again. The final public check inspected 811 files. The full verification/gate-summary remains reserved for dragon.
