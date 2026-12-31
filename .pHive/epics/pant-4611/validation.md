PANT-4611 validation

Implementation: default-off draft permission, twin_draft and twin_draft_result on the shared stdio/HTTP neighbour path, transient token/home/side-bound handles, isolated chosen-model prompts, owner per-piece learning decisions in Connections, and pair erasure through the existing forgetting/backup lifecycle. Network prerequisite #145 is included; target stays dev.

Review: backend design review required separate pairs to avoid bulk-consent bypass. Independent security review found quoted result/short sentence persistence and verified the fixes. Final review found shared-draft forgetting needed transitive fingerprint expansion in live and backup stores; regression tests cover it. Final reviewers reported no blocking findings.

Checks on Hive:
- npm run typecheck — passed.
- npm run typecheck -w web — passed.
- npx vitest run src/__tests__/neighbours.test.ts src/__tests__/neighbour-drafts.test.ts src/__tests__/mcp-http.test.ts src/__tests__/forget-drafts.test.ts src/__tests__/forget.test.ts --maxWorkers=1 — 47 tests passed, 5 files.
- From web: npx vitest run src/__tests__/draft-pairs.test.tsx src/__tests__/neighbours.test.tsx --maxWorkers=1 — 14 tests passed, 2 files.
- git diff --check — passed.

The HTTP acceptance tests use a real MCP HTTP client and a fake chosen model. They exercise permission denial, generation, correction, owner yes/no/forget, quoted-input rejection, caller-forged consent, cross-neighbour/rotated-token replay, forgotten-text resubmission and permission/side/token changes during generation. Backup tests inspect stored bytes for both draft and approved-text markers after erasure.

Limitations: claims are conservatively unverified because drafting reads no twin passages; plain tone rules run, not a second model review. Learning adds only consented approved text to the existing writing pipeline, not direct pair fine-tuning. External backups, exported datasets and already-trained models remain outside automatic erasure. Full scripts/verify and gate-summary were not run: operator prohibits full suites/heavy builds on Hive; the dragon review gate owns those.
