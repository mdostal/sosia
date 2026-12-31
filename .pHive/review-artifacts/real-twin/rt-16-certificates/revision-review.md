# Independent revision review — PANT-4678 / PR 171

Reviewed the eight requests in the owner's PR comment at `7266d19` and Multica thread `01a2ca3c-b91d-7532-9987-a3ff95d6f171`, against the revised shared checkout (privacy commit `a83b0f6`, evidence commit `99fa4d4`, final identity changes including chronology and ambiguity regressions).

skill_invoked: skills/review/SKILL.md
security_skill_invoked: skills/security-review/SKILL.md

## Verdict

**Eight-request implementation review: passed. Security review: passed. Full story change_verdict: needs_revision solely because AC5 remains unverified.** No unresolved product defect was found in the reviewed revisions. This is not a claim that the full gate passed.

Audit-first walk: complete (4/5 original ACs evidenced; 8/8 revision requests evidenced; 2/2 cited references re-read). The default rubric's critical spec-fidelity criterion fails on missing AC5 evidence, producing the full-story verdict above. Other criteria—domain compliance, security, architecture, conventions, performance and focused coverage—pass within this review scope. No agent domain restrictions beyond the assigned file scopes were supplied.

## Eight requested cases

| Request | Evidence and result |
|---|---|
| 1. Numbers never leave owner views, including passages and waiting certificates | `src/certificate-privacy.ts:6` collects numbers from nodes, suggestions and undo; `:25` escapes and replaces them; outward objects are recursively scrubbed. `src/__tests__/certificate-privacy.test.ts:18` covers accepted/waiting/withdrawn LinkedIn and document passages, find/open and public database bytes; `:45` covers MCP and private linked certificates. Passed. |
| 2. Expired certificates back skills without refreshing them | `src/linked-certificates.ts:13` limits links to active owner-confirmed certificates/edges. `src/twin.ts:241` counts proof on file. `src/__tests__/certificate-evidence.test.ts:13` checks prove/listFacts/open/export, practice/freshness, and withdrawn/unaccepted exclusions. `web/src/__tests__/certificates.test.tsx:51` checks Record and SourcePanel expiry text. Passed. |
| 3. Timeline precision and label containment | `web/src/screens/Timeline.tsx:501` clips labels; `:603` and `:637` apply precision to table and list. `web/src/__tests__/certificates.test.tsx:66` checks year-only dates at Months/Days and clipping. Passed. |
| 4. Compatible identities gather sources and exact fields; ambiguity stays separate | `src/certificates.ts:13` preserves qualifiers and checks issuer/number/date compatibility including resulting chronology. `src/record.ts:247` merges only an unambiguous waiting candidate; accepted evidence retains each source. `src/__tests__/certificate-identity.test.ts:20` covers precision, all sources and undo; `:31` covers distinct qualifiers; `:90` and `:96` cover contradictory ranges and active identity-key ambiguity. Passed. |
| 5. Enrich existing legacy certificates only after yes; read old written dates | `src/graph/dates.ts:40` adds certification while excluding skills. `src/record.ts:99` resolves active legacy identities through datesOf; acceptance enriches that row. `src/__tests__/certificate-identity.test.ts:35` checks unchanged pre-yes storage, one node after yes and exact restoration after undo. Passed. |
| 6. Search/export/outward certificate fields and links | `src/__tests__/certificate-evidence.test.ts:37` checks giver and certificate aliases; `:27` checks resumeFacts inclusion. Privacy tests check public fields/date while excluding numbers; MCP tests check private links remain hidden and public links show giver/expiry. Passed. |
| 7. Explicit prose dates; invalid dates refused before acceptance | `src/material/suggest.ts:125` handles issued-by prose and explicit ranges. `src/record.ts:38` validates ISO/calendar dates. `src/__tests__/certificate-identity.test.ts:52` and `:55` cover invalid dates and both requested prose forms. The review additionally reproduced a merged reversed-date acceptance failure; the chronology guard and test at `:90` now prevent it. Passed. |
| 8. Withdrawn certificates do not make name-only corrections ambiguous | `src/record.ts:99` filters invalidated nodes; `src/__tests__/certificate-identity.test.ts:62` checks the sole active target. Passed. |

Aggregation lifecycle was also inspected: source withdrawal and forget planning account for secondary sources, with tests at `src/__tests__/certificate-identity.test.ts:75` and `:85`; refusal remains recorded and acceptance/undo preserves source evidence. Waiting renders gathered sources individually.

## Original acceptance audit

- “Given LinkedIn's certificate file, when added, then each row suggests one certificate with its giver and dates.” — `src/__tests__/certificates.test.ts:37`, passed.
- “Given a resume that names a certificate without a date, when suggested, then the date is not on file, never guessed.” — `src/__tests__/certificates.test.ts:49`, passed.
- “Given the same certificate in several files with small differences in its name, when suggested, then the owner is asked once.” — `src/__tests__/certificates.test.ts:59` and identity tests, passed.
- “Given an expired certificate, when its skill is shown, then the skill's freshness did not move and the certificate says when it ran out.” — `src/__tests__/certificate-evidence.test.ts:13` and web tests, passed.
- “Given the finished work, when scripts/verify runs, then it ends with VERIFY OK.” — `.pHive/epics/real-twin/stories/rt-16-certificates.yaml:19`: **not evidenced**. Full verification is prohibited on hive; the parent reports dragon unreachable. Obtain `VERIFY OK` through the authorized external gate before full acceptance.

Re-read `.pHive/epics/real-twin/docs/design-discussion.md:254` and `architect-review.md:7`. Their skill-age and stored-date protections remain intact. The older architect list excludes certification from read dates; the owner's explicit revision request supersedes that list while still leaving certificates stored in legacy skills unchanged.

## Independent checks

All runs used disposable fictional fixtures, never a real twin or SOSIA_HOME, with `--maxWorkers=1`:

- Privacy/evidence/identity: initially 22 tests passed.
- Web certificate regressions: 4 tests passed.
- Original certificate tests: 17 tests passed.
- After reviewer findings were fixed, identity/evidence/original certificates: 34 tests passed (15 + 2 + 17). Together with privacy and web, 45 distinct focused tests passed.

Security review inspected outward disclosure, visibility authorization, bound SQL parameters, escaped regular expressions, React text rendering and date validation. No new critical security finding remains. No new network destination, dependency or authentication mechanism is introduced in these fixes.
