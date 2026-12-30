## Review Verdict: passed

skill_invoked: skills/review/SKILL.md

Audit-first walk: complete (8/8 implementation acceptance criteria evidenced; criterion 9's reuse document evidenced, external posting remains the orchestrator's delivery action; story and architecture references re-read).

Delivery follow-up: [feature PR #147](https://github.com/mdostal/sosia/pull/147) opened against `dev`; the requested [Vulcan #64 reuse note](https://github.com/mdostal/vulcan/issues/64#issuecomment-8231564691) is now posted. Criterion 9's external handoff is complete. The review findings below retain their original review-time wording.

The default reviewer rubric passes spec fidelity for the implementation scope, domain compliance, security, architecture, conventions, performance and focused test coverage. The independent reviewer changed documentation only, not the product implementation. This is not a full integration-gate verdict.

## Findings

### Critical

None after revision.

### Improvements

No implementation change required by this review. Release validation remains explicitly outstanding below.

## Acceptance Criteria Coverage

1. **"Settings asks before creating a separate node and explains the one-time Tailscale sign-in."** `web/src/parts/OtherDevices.tsx:170` presents consent; `src/app/server.ts:1622` requires the owner session and `consent: true`. The Settings and API tests verify no launch on initial GET or missing consent.
2. **"The node requests sosia and uses the actual DNS name returned by Tailscale, explaining a changed name."** `src/app/tailnet-node.ts:69` reads the assigned DNS name; line 130 requests the configured name. Settings displays the changed-name notice. The API and Settings tests use a suffixed example hostname.
3. **"A separate private state directory and control socket isolate the node from the computer's Tailscale."** `src/app/tailnet-node.ts:60` scopes every command; lines 89–117 protect state and allocate the short socket directory. Unit tests assert command arguments and refusal while stopped; live tests used only fresh fake homes.
4. **"Userspace mode requires no host tagging, TUN changes, shared HTTPS port, or administrator access."** `src/app/tailnet-node.ts:117` uses userspace networking and automatic UDP port selection. The separate node's Serve configuration uses port 443. Live unauthenticated startup required no administrator action. Live authenticated Serve is not claimed.
5. **"The original host-port option remains an explicit fallback."** `web/src/parts/OtherDevices.tsx:200` presents a separate choice and confirmation. `src/app/server.ts:1647` stops a pending private node before host enable and rejects conflicting enabled modes. Mocked API tests switch back after disable; error-state cancellation restores the fallback path.
6. **"Exact Host and HTTPS Origin enforcement, pairing, and unconditional Funnel refusal remain intact."** The existing guard remains unchanged. `src/__tests__/app-devices.test.ts:347` exercises the private-node path with a paired key, rejects HTTP Origin and Funnel, and refuses paired-key enrollment. Existing tests cover unpaired/expired/revoked access and off-state host rejection.
7. **"Disable, restart, errors, and shutdown handle the isolated process safely; its credentials never enter a backup."** `src/app/server.ts:1659`, `:1907` and `:1959` handle disable, restart without login and shutdown draining. `src/app/tailnet-daemon.ts:6` owns child cleanup. Unit/API tests cover state preservation, backup omission and restart; the live trial records normal stop and abrupt-parent cleanup.
8. **"Record binary size and cold daemon readiness time, distinguishing that from authenticated HTTPS readiness."** `docs/tailnet-node-trial.md:5` records 36,616,372 combined binary bytes, 35.8 ms direct daemon startup, a separate 172.6 ms controller sample, and 205.1 ms observed parent-death cleanup. All are explicitly unauthenticated single samples.
9. **"Document the reusable product-neutral boundary and post a reuse note on Vulcan issue 64."** `docs/tailnet-node-trial.md` identifies the exported controller, driver interfaces and caller sequence. The orchestrator owns posting the requested external note after the feature PR exists, so it can link the reviewable result; that external action is not asserted complete here.

## Validation and limits

- Backend developer reported `npm run typecheck` and the focused controller/API tests passing (10 tests), including a physical backup check.
- Frontend developer reported the focused OtherDevices tests passing (9 tests) and the web typecheck passing.
- Reviewer executed the real isolated startup/normal-stop and exact-parent SIGKILL trials documented in `docs/tailnet-node-trial.md`. No real twin or login was used.
- Reviewer ran `scripts/check-public`, `scripts/check-tokens` and `git diff --check`: passed.
- A pre-existing HTTP-test helper restart failure was reproduced on unchanged base and is handled in a separate fix PR; it is not a feature regression.
- Full `scripts/verify`, `scripts/gate-summary`, browser visual checks, authenticated enrollment/HTTPS/peer tests and packaged cross-platform checks: **NOT RUN**. The full gate belongs on the designated gate host. Windows private-node support is explicitly unavailable; binaries are not bundled.

## Summary

The reviewed implementation is ready for PR review with the stated validation limits. Earlier socket isolation, sign-in URL exposure, unreadable Serve handling, cancellation recovery and shutdown sequencing findings were addressed. External reuse-note delivery and the full gate remain visible handoff tasks.
