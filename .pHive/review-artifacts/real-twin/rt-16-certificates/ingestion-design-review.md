# Independent review of the ingestion design

Reviewed through `e5bef5b`, including `acdc217`. Authority: the owner's December 31 design-change thread and format correction; earlier scrubber reviews are historical motivation. No real twin or SOSIA_HOME accessed. No product edits made by this reviewer.

skill_invoked: skills/review/SKILL.md
skill_invoked: skills/security-review/SKILL.md

## Code review verdict: passed

Audit-first walk: complete (4/4 implementation acceptance criteria evidenced; the fifth, owner-run verification, explicitly pending; 2/2 story references re-read).

No unresolved critical findings or improvements. The default rubric's implementation spec fidelity, domain compliance, security, architecture, conventions, performance and focused test coverage pass. This is a code-review verdict, not a claim that the owner's verification gate passed.

Resolved during review:

- `src/certificates.ts:29` previously put the normalized credential directly into the graph identity key, and `src/twin.ts:142` returned it through `open`. A lowercase synthetic credential reproduced the leak; the prior uppercase byte assertion missed it. Identity keys are now hashes, certificate keys are omitted from program projections, and tests cover both normalized identifiers and existing legacy keys.
- `src/__tests__/certificate-identity.test.ts:72` still expected format 6. It now expects 7; separate real-schema 5→7 and 6→7 cases preserve `documents.read_note` and add `suggestions.sources`.
- A malformed certificate file with a recognized number column but missing Name previously fell through to unchanged stored text. The reader now sanitizes recognized columns even when no certificate can be suggested, covered by a regression.

## Boundary checks

- `src/material/linkedin.ts:165`: column replacement happens before `addDocument`; the ZIP is not kept. CSV quotes, commas, multiline cells, surrounding text and line offsets survive, with established BOM/line-ending normalization. Non-number fields containing identical numeric text remain ordinary source text.
- `src/__tests__/certificate-ingestion.test.ts:39`: lowercase identifier bytes are absent from direct program results, model and public wrappers, MCP responses, stored document/evidence text, find_index, syncMeaning payloads and the public-copy file. Owner list/waiting/source screens retain the number.
- `src/__tests__/certificate-ingestion.test.ts:86`: arbitrary owner document text retains numeric identifiers under normal visibility rules. Certificate metadata uses an explicit issuer allowlist.
- `src/record.ts:61`: edited dates are compared with the stored suggestion before strict validation. Unchanged legacy written dates remain usable; newly supplied invalid dates fail. HTTP parsing uses the matching edit schema and keeps new-suggestion validation strict.
- No certificate scrubber symbols or scrubber tests remain under src or web. The scrubber-only changes to model, MCP, claims and chats are absent against dev.

## Acceptance criteria evidence

1. “Given LinkedIn's certificate file, when added, then each row suggests one certificate with its giver and dates.” — `src/__tests__/certificates.test.ts:40`, plus ingestion CSV tests.
2. “Given a resume that names a certificate without a date, when suggested, then the date is not on file, never guessed.” — `src/__tests__/certificates.test.ts:54` and the year-shaped number regression at line 167.
3. “Given the same certificate in several files with small differences in its name, when suggested, then the owner is asked once.” — `src/__tests__/certificates.test.ts:65`, identity and compatibility regressions.
4. “Given an expired certificate, when its skill is shown, then the skill's freshness did not move and the certificate says when it ran out.” — `src/__tests__/certificates.test.ts:83`, `src/__tests__/certificate-evidence.test.ts:13`.
5. “Given the finished work, when scripts/verify runs, then it ends with VERIFY OK.” — deliberately not run: the latest owner instruction reserves scripts/verify to the owner. Acceptance remains pending that result.

Re-read design-discussion.md's certificate-as-earned-evidence contract and architect-review.md's date/freshness boundaries. The newer format correction and owner-only number policy supersede earlier design details.

## Independent validation

113 focused tests passed across certificates, certificate-evidence, certificate-compatibility, certificate-ingestion, certificate-identity, old-document-upgrade and app-server. TypeScript `tsc --noEmit` passed after the final fixes. `git diff --check` passed. No full suite, heavy build or scripts/verify was run by this reviewer.

## Security review verdict: passed

### Critical

None unresolved. The demonstrated internal-key disclosure is fixed and regression tested.

### Informational

None.

The reviewed input and output boundaries keep structured credential metadata on owner surfaces, preserve ordinary document visibility semantics and avoid a per-response text scrubber. Owner-run verification remains separate and pending.
