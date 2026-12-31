# Independent second-revision review — PANT-4678 / PR 171

Reviewed the owner's second PR review at `576ae07`, the decisions in Multica thread `01a2ca54-5cb4-71c5-ad65-07e1ba786363`, and the resulting revision through `2aa6b84`. Read the reviewer persona, authoritative review skill, security-review skill, rubric aggregation rule, story, research brief, CLAUDE.md and both cited design references. This review made no product edits or issue comments.

skill_invoked: skills/review/SKILL.md
security_skill_invoked: skills/security-review/SKILL.md

## Verdict

**Requested revision code verdict: passed. Security verdict: passed. Full-story change_verdict: needs_revision solely for missing AC5 evidence (`scripts/verify` → `VERIFY OK`).** No unresolved product defect remains from the cases examined. The full gate is not claimed to have passed; heavy/full backend verification is prohibited on hive and belongs on the authorized integration host.

audit-first walk: complete (4/5 original ACs evidenced; 5/5 numbered revision requests and all three small notes evidenced; 2/2 cited references re-read).

The default rubric's critical spec-fidelity criterion fails only on absent AC5 evidence, yielding the full-story verdict above. Domain compliance, security, architecture, conventions, performance and focused coverage pass within this review scope. Assigned implementation file scopes were respected. The separately reported code verdict excludes the outstanding external verification gate.

## Revision coverage

| Request | Evidence |
|---|---|
| Central model/program redaction, including default MCP and resume | `src/model/for-model.ts:205` requires the store and applies the common boundary; all production callers updated. `src/mcp.ts:100` covers additional program replies; `src/twin.ts:423` covers resume facts. `src/__tests__/certificate-boundaries.test.ts:37` exercises direct model reads, resume, default MCP and raw owner retention. |
| Permissive kept dates, strict new input, every document kind | `src/record.ts:52` preserves stored strings, while `:57`, `:222` and `:233` validate new changes strictly. Acceptance normalizes a copy via `:85` and `:460`. `src/material/suggest.ts:108` normalizes every fact kind. `src/__tests__/certificate-compatibility.test.ts:19` covers format-5 waiting/yes/no rows and acceptance; the remaining legacy-date cases cover role/project/education/certification and unknown dates without rewriting stored words. |
| Prose-only whole-token redaction; short values require context | `src/certificate-privacy.ts:73` uses registered CSV credential/date offsets and structural spans; `:150` limits object traversal to named prose fields. Regression coverage includes 1/12/123, quoted commas, quoted labels, numeric years, links/IDs, repeated scrubbing, clipped passages, other CSV prose columns and longer unrelated credential fields. |
| A refusal covers only equal or less detail | `src/certificates.ts:34` performs directional coverage; `src/record.ts:262` uses it for rejected suggestions. Compatibility tests cover newly supplied giver, number, earned/expiry dates and coarser already-refused detail. |
| Skills table tests and empty state | `web/src/screens/Record.tsx:444` checks array length. `web/src/__tests__/record.test.tsx:265` updates expectations for the inserted column and explicitly tests absent/empty certificate arrays. Existing level/proof/freshness assertions remain intact. |
| Arrival order, re-import and underscore normalization | `src/record.ts:289` regroups original source changes deterministically; compatibility tests compare both source orders and provenance. `src/material/linkedin.ts:212` canonicalizes certificate spelling and `:227` checks each original source identity. `src/certificates.ts:10` folds underscores. The newer-export regression at `src/__tests__/certificate-compatibility.test.ts:76` changes document content rather than merely its filename. |

## Findings reproduced and resolved during this review

- **Re-import:** A precise resume using “Certificate”, followed by a coarser LinkedIn “Certification”, still reappeared after acceptance when the next export added a new skill. The aggregate name had been used for every source. Original source identities and canonical certificate names now make that export suggest only the new skill.
- **Clipped short number:** An imported row with credential `123` and a long Notes column leaked `,123,` through model search because the evidence was clipped before whole-row recognition. Registered prefix/field matching now handles the 200/400/2000-character passage limits, and quoted short IDs after labels are redacted.
- **Whole-field boundary:** A registered credential `123` incorrectly matched the beginning of an unrelated `1234` field during the prefix fix. Delimiter/EOF/clipping checks now preserve the unrelated field.
- **Other CSV prose:** Protecting a complete imported row shielded another known credential in Notes. Protection now covers only credential/date offsets; Notes is scrubbed as prose.
- **Repeated passes:** Redacting another number inside the certificate name changed the registered prefix, allowing a second pass to erase a year-valued date. Canonical redacted rows recompute offsets, and the compound fixture now passes through actual default MCP's two passes with the date intact.

All findings were communicated to the implementation owners, reproduced before repair, and rechecked after repair. No unresolved critical or improvement finding is recorded.

## Original acceptance audit

- “Given LinkedIn's certificate file, when added, then each row suggests one certificate with its giver and dates.” — `src/__tests__/certificates.test.ts:37`, passed.
- “Given a resume that names a certificate without a date, when suggested, then the date is not on file, never guessed.” — `src/__tests__/certificates.test.ts:49`, passed.
- “Given the same certificate in several files with small differences in its name, when suggested, then the owner is asked once.” — `src/__tests__/certificates.test.ts:59`, identity tests, and the new compatibility/re-import regressions, passed.
- “Given an expired certificate, when its skill is shown, then the skill's freshness did not move and the certificate says when it ran out.” — `src/__tests__/certificates.test.ts:75`, `src/__tests__/certificate-evidence.test.ts:13`, and web certificate coverage, passed.
- “Given the finished work, when scripts/verify runs, then it ends with VERIFY OK.” — **Not evidenced.** This remains a full-story acceptance gap, separate from the repaired code findings.

Re-read `.pHive/epics/real-twin/docs/design-discussion.md:254` and `.pHive/epics/real-twin/docs/architect-review.md:7`. Certificate proof does not change skill age. The older architect's limited list of date-readable kinds is superseded for standalone certificates by the owner's explicit revision; legacy certificates stored inside skills remain untouched.

## Independent verification

All fixtures were disposable, invented data; no real twin or SOSIA_HOME was accessed. Tests used `--maxWorkers=2`.

- Original certificate, identity, evidence and compatibility suites: **52 tests passed**.
- Final boundary and privacy suites: **17 tests passed**. Together these are **69 distinct focused backend tests**.
- Standalone probes reproduced the newer-export duplication and clipped/compound CSV privacy cases, then checked the repaired paths. Separate public-copy/outward probes with credentials `1` and `2019` retained `sosia:fact/13`, date `2019`, earned/expiry prose and public database lookup fields.
- `git diff --check` passed.
- The web agent reports the explicitly authorized full web suite passed: **374 tests**. This reviewer inspected the web diff; that full-suite count is delegated evidence, not an independent rerun.
- The implementation agents report backend typecheck and broader focused boundary/caller suites passed. Full backend suite and `scripts/verify` were not run on hive.

Security inspection covered disclosure boundaries, source provenance, retained owner-only data, visibility filtering, SQL parameter binding, regex escaping, input validation and React text rendering. This revision adds no network destination, dependency or authentication mechanism. No critical security finding remains in the examined paths.
