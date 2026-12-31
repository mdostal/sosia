# Independent final review — rt-16-certificates

Skill invoked: `skills/review/SKILL.md`; persona `hive/agents/reviewer.md`. Default rubric from persona; aggregation from `hive/references/rubric-format.md`. Application diff reviewed against origin/dev, then all three reported fixes re-reviewed.

**Code review: passed. No outstanding code findings.**

**Overall change_verdict: needs_revision solely for missing AC5 verification evidence.** This is an environmental verification gap, not a demonstrated product defect or a request for more implementation changes. The required `scripts/verify` / `VERIFY OK` result remains pending on dragon; this runtime prohibits a full local suite and dragon was reported unreachable. The default rubric requires a fail when a mandatory AC has no satisfying evidence, so this report does not claim unconditional story acceptance.

## Resolved findings

1. `src/record.ts:95`: non-fact certificate changes now resolve to the existing key only when exactly one normalized name matches. Suggestion refuses absent/ambiguous targets, acceptance checks again, and upsert preserves the matched key. Waiting handles unresolved legacy suggestions without throwing. Tests at `src/__tests__/certificates.test.ts:148` and 160 cover same-node denial/conflict evidence and ambiguity refusal.
2. `src/material/suggest.ts:114`: separate earned/expiry date sets require an immediately introducing date label, so a four-digit credential number no longer becomes an earned date. Regression at `src/__tests__/certificates.test.ts:167`. Unlabelled dates may conservatively remain unknown; this is safe fallback, not guessed precision.
3. `src/review.ts:101`: certificates stay in detailed Waiting, outside name-only conversational groups. Distinct issuers/renewals cannot receive one accidental grouped approval. Regression at `src/__tests__/certificates.test.ts:176`.

Reviewer independently ran `npx vitest run src/__tests__/certificates.test.ts --maxWorkers=1`: **17/17 passed**. `git diff --check` passed. Developer additionally reports 53 targeted certificate/owner/review tests and backend typecheck passing. Previous UI review remains applicable; UI was unchanged during fixes. Only made-up fixtures were opened; SOSIA_HOME was not read.

## Acceptance criteria audit

1. "Given LinkedIn's certificate file, when added, then each row suggests one certificate with its giver and dates." Pass: `src/material/linkedin.ts:136`, `src/__tests__/certificates.test.ts:37`.
2. "Given a resume that names a certificate without a date, when suggested, then the date is not on file, never guessed." Pass: `src/material/suggest.ts:114`; ordinary and invented-date coverage in `src/__tests__/certificates.test.ts:49`, 98 and 167.
3. "Given the same certificate in several files with small differences in its name, when suggested, then the owner is asked once." Pass for documented case/punctuation/certificate-certification variants: `src/certificates.ts:9`, `src/record.ts:114`, `src/__tests__/certificates.test.ts:59`. Unknown identity fields intentionally stay separate rather than merge ambiguous credentials.
4. "Given an expired certificate, when its skill is shown, then the skill's freshness did not move and the certificate says when it ran out." Pass: `src/record.ts:398`, `src/__tests__/certificates.test.ts:75`, `web/src/__tests__/certificates.test.tsx:23`. Own Record heading and timeline point are covered by UI tests; undo tracks only new edges.
5. "Given the finished work, when scripts/verify runs, then it ends with VERIFY OK." Pending external gate as described above. Targeted tests are not a substitute for this result.

References re-read from origin/docs/real-twin-full-history: `.pHive/epics/real-twin/docs/design-discussion.md` (certificate is its own dated thing, supports skill without setting age); `.pHive/epics/real-twin/docs/architect-review.md` (date/owner/adapter constraints). No AC/reference contradiction found. Shared schema already contains certification and evidenced_by; optional identityKey does not change imported rows or graph storage format. README, architecture and context document the behavior.

Rubric outcomes: spec-fidelity fail ONLY for AC5 missing evidence; domain-compliance pass; security pass; architecture pass; convention-adherence pass; performance pass; test-coverage pass. No outstanding code changes requested by this review.

**audit-first walk: complete (4/5 ACs fully evidenced, 2/2 refs re-read).** On this audit: **code_review_verdict: passed**; default whole-story rubric **change_verdict: needs_revision**, exclusively pending `scripts/verify` evidence.
