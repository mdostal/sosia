# rt-22 research and red test specification

Only invented records in temporary homes were used. No application implementation was written during this phase.

## Findings

- `src/mcp.ts` has a neighbour-only branch and opens stores per call. Register `twin_skills` there, not on owner or anonymous/public servers. Keep the existing four-read owner chat contract.
- `src/neighbours.ts` filters permissions through `READS`. Add an opt-in `skills` read; existing neighbours must not gain it implicitly. Permission, token, on/off and side checks must apply to every page and delta.
- The agreed contract is `.pHive/epics/real-twin/docs/full-load.md`. `life` remains null in rt-22. Internal `methodology` maps to wire `method`. Unknown dates/levels are null, not guessed negatives. `twin_prove` currently exposes freshness rather than raw last-use; use the same underlying last-practiced/valid-to date basis without estimating dates from the freshness score.
- Existing skills cross sides. Evidence and co-use must still respect the neighbour's current side and current visibility. `usedWith` must require a shared visible piece, not just a graph relationship or shared private source address.
- `src/for-others.ts` currently always describes skills, before considering piece choices, and `chooseSeen` rejects skill choices. The accepted explicit-private contract needs a coherent override and changes to existing find/open/prove/status paths, not only export filtering. Default skills remain described across sides; explicit privacy is stricter.
- Graph invalidation retains `supersededBy`, allowing a joined withdrawal only when the survivor is visible. A mere deletion must not manufacture a join. Withdrawals are exact link/state records; never include names or reasons.
- Prefer private persisted snapshots with opaque random marks/cursors scoped to neighbour identity/token generation and side. Reopening an MCP server must preserve a valid mark. Bind cursors to their originating snapshot and since mark. Persist completion consistently: advancing the mark before the client receives every page can silently lose changes.
- Revalidate saved rows against current visibility on every continuation. Returning `mark_unknown` and requiring a fresh complete load is acceptable when the snapshot changes. If continuing a fixed snapshot, subsequent deltas must include edits made during pagination. Never return a stored name after privacy revocation.
- Snapshot lifetime/size needs a bound and stale marks must yield `mark_unknown`. Scope marks to more than reusable integer neighbour IDs; deletion/recreation or token rotation must not inherit prior access.
- API validation was codebase-only: existing SDK InMemoryTransport tests are the local reference; no context7 tool was supplied. No new SDK API is needed.

## Manifest

All tests live in `src/__tests__/skills.test.ts`.

| Criterion | Test |
| --- | --- |
| Own opt-in permission; gate on every read | requires its own permission, rechecks revocation and keeps owner/public servers without the tool |
| Same scoped level/proof/yes, kinds and unknowns | exports kinds, unknown nulls and the same scoped proof and yes as twin_prove |
| Pending suggestions excluded | does not turn an unanswered suggestion into a skill |
| Rename retains link; persistent deltas | keeps rename links stable and returns only changes after a durable mark |
| Removed/refused/joined/private withdrawals | withdraws removed, refused, joined and private records without names or reasons |
| Explicit privacy remains consistent | does not disclose explicitly private skills through existing neighbour doors |
| Hidden co-use excluded, baseline cross-side skills preserved | keeps skills across sides but excludes co-use from hidden or other-side pieces |
| Unknown marks and neighbour-scoped cursors | rejects unknown marks, other-neighbour marks and cursors |
| Complete pages and delta consistency | pages consistently and never loses a change made between pages |
| Privacy revocation mid-page | never emits saved private names when visibility is revoked during pagination |
| Executable docs | executes the documented skills example with a made-up twin |
| Final scripts/verify acceptance | deferred to dragon by host instruction; not represented by a test that runs the full suite recursively |

The documentation test consumes a `json skills-example` fence holding `call`, `arguments` and partial `answer`; it uses an empty invented twin and a neighbour with skills permission. This keeps existing Cardea/Suada examples unchanged. Page fixtures contain 125 records; the agreed implementation page size is 100.

## Red-run evidence

- `npm ci --ignore-scripts --no-audit --no-fund`: passed, 219 packages installed.
- `npm test -- src/__tests__/skills.test.ts --maxWorkers=2`: **11 failed, 11 total**, 567ms. Failures are missing `twin_skills` registration/tool and missing docs example, as expected before implementation. Fixtures initialized successfully.
- `npm test -- src/__tests__/neighbours-doc.test.ts --maxWorkers=2`: **2 passed**, 405ms. Existing executable neighbour documentation remains green.
- No full suite, heavy build or scripts/verify was run on Hive.

## Remaining review checks

Add/inspect positive visible co-use coverage, dated last-use/how/alias values, token rotation, removed/recreated neighbour IDs, side changes during paging, incomplete marks, and HTTP permission-schema/UI default-off parity. The implementation reviewer must check these alongside the acceptance tests rather than infer them from a green red-to-green run.

## Follow-up specification corrections and edge checks

The accepted explicit-private skill behavior supersedes two legacy assertions that skills could not have their own visibility. Updated `src/__tests__/for-others.test.ts` to assert default described, explicit private (including unknown prove), explicit described, and reset to default. Updated `web/src/__tests__/seen.test.tsx` to assert the two existing privacy controls, selected-state changes, request bodies and reset; skill Public is not offered.

Added three skills edge tests:

- Shared visible evidence produces symmetric link-only usedWith, and revoking those pieces removes the association in the delta.
- Eight-day-old marks expire; token rotation rejects old marks and credentials; deletion/recreation with the same neighbour integer ID does not inherit marks.
- Incomplete marks cannot seed a delta, and changing side invalidates a continuation cursor while a fresh load succeeds.

Validation after implementation:

- `npm test -- src/__tests__/skills.test.ts src/__tests__/for-others.test.ts --maxWorkers=2`: **33 passed**, 1.45s.
- From `web/`, `npx vitest run src/__tests__/seen.test.tsx --maxWorkers=2`: **6 passed**, 410ms.
- These additional checks found no implementation bugs. Dated/how/alias values and HTTP/UI permission parity remain independent-review checks. No full verify was run here.
