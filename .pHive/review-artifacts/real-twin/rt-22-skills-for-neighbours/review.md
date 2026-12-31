# rt-22 independent implementation review

skill_invoked: skills/review/SKILL.md
supporting_skills: skills/verify/SKILL.md, skills/security-review/SKILL.md
mode: sequential inline; independent reviewer, no recursive delegation
base: origin/dev d3efb89 (updated from f4a7782 during review; incoming changes do not overlap this implementation)

## Review Verdict: passed

audit-first walk: complete (8/8 in-scope functional ACs evidenced, 1/1 references re-read; original ninth full-gate AC explicitly deferred by operator).

`change_verdict: passed` follows that audit and the default rubric below. This is an implementation review pass, not a claim that the reserved full gate ran or permission to mark the story complete.

## Findings

### Critical

None outstanding. The review reproduced one privacy defect and independently verified its correction: a lookup using an old skill name returned the newly private canonical name even with `answer: unknown`. `src/for-others.ts:319` now carries only the requested text into the private reply, with an empty fallback for internal callers. `src/for-others.ts:397` supplies the original question. The regression at `src/__tests__/for-others.test.ts:76` checks that the private name cannot escape.

### Improvements

None outstanding. The existing exact neighbour tool-list assertion was updated for registration of `twin_skills` at `src/__tests__/cardea-suada.test.ts:158`; permission checks still determine whether it answers.

## Verify Evidence

### Acceptance Criteria

- **supported** AC-1: “Given a neighbour without the permission, when it asks, then it gets nothing and is told why.”
  Artifact: `src/mcp.ts:80`; `src/__tests__/skills.test.ts:81`. Authentication and the distinct skills permission are checked on every request, before the exporter reads the twin.
- **supported** AC-2: “Given a neighbour with it, when it asks, then it gets only skills its side may see, with the level, proof, last use and yes that twin_prove gives.”
  Artifact: `src/skills.ts:31`, `src/skills.ts:50`, `src/skills.ts:73`; `src/__tests__/skills.test.ts:102`. Proof and confirmation reuse the proof path, with current visibility and side filtering. Last use reads the same stored dates used for freshness, rather than inventing a date from its score. Owner override keeps life null.
- **supported** AC-3: “Given a skill that was removed, refused, joined or made private since the mark, when asked with that mark, then it comes as its link and `withdrawn`, with no name and no reason; only a skill the owner joined to one this neighbour may see also carries `joinedInto`.”
  Artifact: `src/skills.ts:109`; `src/__tests__/skills.test.ts:134`. Withdrawals are constructed afresh without a stored name or reason; visible current survivor membership gates the join link.
- **supported** AC-4: “Given a renamed skill, when asked, then its link is the same.”
  Artifact: `src/skills.ts:45`; `src/__tests__/skills.test.ts:125`. Rows and snapshots use fact identity, not display name.
- **supported** AC-5: “Given two skills used in one piece the neighbour may not see, when asked, then usedWith does not name them.”
  Artifact: `src/skills.ts:53`; `src/__tests__/skills.test.ts:164`, `src/__tests__/skills.test.ts:234`. Linked pieces and evidence require current visibility; held evidence is excluded. Positive shared visible evidence and revocation are tested too.
- **supported** AC-6: “Given a suggestion the owner has not answered, when asked, then it is not in the list.”
  Artifact: `src/skills.ts:43`; `src/__tests__/skills.test.ts:120`. Enumeration reads current graph records, not pending suggestions, and writes no facts or approvals.
- **supported** AC-7: “Given an unknown mark, when asked, then the answer says mark_unknown.”
  Artifact: `src/skills.ts:107`, `src/skills.ts:120`; `src/__tests__/skills.test.ts:176`, `src/__tests__/skills.test.ts:250`, `src/__tests__/skills.test.ts:270`.
- **supported** AC-8: “Given docs/neighbours.md, when its example runs as a test, then it passes with a made-up person.”
  Artifact: `src/__tests__/skills.test.ts:223`, consuming the `skills-example` fence in `docs/neighbours.md`.
- **absent, explicitly deferred** AC-9: “Given the finished work, when scripts/verify runs, then it ends with VERIFY OK.”
  No full verify/gate-summary was run in this review. The operator reserved that work and authorized focused tests, both typechecks and check-public on this host. This remains a delivery limitation, not an inferred pass.

### Fallback Claims

- **supported** Restart on a changed, expired, evicted, incomplete or incorrectly scoped mark.
  Artifact: `src/skills.ts:100`, `src/skills.ts:124`, `src/skills.ts:130`. Each continuation regenerates current rows and delta fingerprints; a changed view fails closed. Marks become complete only when the final page is returned. The caller's prior completed mark remains usable for retry unless explicitly expired/evicted.
- **supported** Revoked access cannot replay persisted names.
  Artifact: `src/skills.ts:28`, `src/skills.ts:96`, `src/neighbours.ts:167`, `src/neighbours.ts:190`, `src/neighbours.ts:230`. Saved rows contain link fingerprints, not names; token/permission/side changes and removal clear snapshots, backup copying strips them, and scope includes token generation.
- **supported** Explicit skill privacy applies to existing non-owner paths.
  Artifact: `src/for-others.ts:58`, `src/for-others.ts:248`, `src/for-others.ts:278`, `src/for-others.ts:319`, `src/for-others.ts:364`, `src/hardly-shown.ts:429`, `src/public-copy.ts:321`. The fixed private proof response contains no canonical stored name.
- **supported** Default-off permission and existing control reuse.
  Artifact: `web/src/screens/Neighbours.tsx:17`, `web/src/screens/Neighbours.tsx:240`, `src/app/server.ts:527`, `src/app/connections.ts:26`. Manual defaults omit skills; HTTP validation derives from the shared read enum; paired-app scope defaults do not acquire it. No new screen/design is introduced.

### Command/Test Results

- **supported, independently run after correction** `npm test -- src/__tests__/skills.test.ts src/__tests__/for-others.test.ts --maxWorkers=2`: 34 passed, 2 files, exit 0.
- **supported, independently run** Disposable invented-twin fixture asserted dated last use, explicit allowed how values, visible linked project how, exclusion of unsided project provenance in a scoped neighbour, aliases, and unnamed-client scrubbing. All assertions passed. Fixture removed after stores closed; no real twin or SOSIA_HOME was read.
- **supported, supplied collaborator evidence** Both typechecks and check-public passed; focused HTTP/app-connections checks passed 14/14; web seen controls passed 6/6; final focused root regressions passed 61/61 and Cardea/Suada passed 7/7. These are collaborator-reported results, not independently rerun here.

## Rubric

| Criterion | Severity | Outcome | Evidence |
| --- | --- | --- | --- |
| spec-fidelity | critical | pass within operator-authorized scope | AC mapping above; full gate explicitly deferred |
| domain-compliance | critical | pass | Changed paths are the rt-22 export, privacy integration, permission controls, tests and named documentation; no graph/provider ownership changes |
| security | critical | pass | Current per-call authorization, private proof correction, side/visibility filtering, no name cache, client scrubbing |
| architecture | critical | pass | D6 exception remains named-neighbour-only; default owner tools unchanged; no approval or fact writes |
| convention-adherence | improvement | pass | Existing prove, visibility, side, permission and source-control primitives reused |
| performance | improvement | pass | Seven-day lifetime, 64 snapshots, 100-entry pages and explicit skill cap; no heavyweight runtime work added; no large-scale performance claim made |
| test-coverage | improvement | pass | AC tests plus complete/partial loads, revocation, rotation, ID reuse, side changes, co-use and canonical-name regression |

## Security Review Verdict: passed

No outstanding critical or informational security findings in this scope. Reviewed authentication, scope binding, SQL parameterization, private data handling, input limits, response construction and permission defaults. No new external fetch, dependency or cryptographic algorithm was introduced. The scoped security review assessed implementation behavior only.

The referenced `.pHive/epics/real-twin/docs/full-load.md` was re-read in full. Its wire shape, link-only withdrawals, visibility-scoped join/co-use and unknown-mark recovery match the implementation. The story's reference excerpt is shorthand rather than verbatim text in that file; the full contract was used. The example life value is superseded by the owner's explicit null-until-rt-21 instruction.
