## Security Review Verdict: passed

skill_invoked: skills/security-review/SKILL.md

Independent defensive implementation review of the PANT-4544 controller, supervisor, server routes, backup exclusion and Settings changes. The reviewer did not implement product code. Scope is authorization, input handling, configuration isolation and process lifecycle; no cryptanalytic work was performed.

## Findings

### Critical

None in the reviewed diff after revision.

### Informational

- **[dependency]** `src/app/tailnet-node.ts:20` and `src/app/tailnet-daemon.ts:4` — The adapter uses executables already on the application's PATH. No new package dependency or binary distribution mechanism is introduced. The trial covered Tailscale 1.94.2 on macOS arm64 only.
  **Suggestion:** Validate authenticated Serve and signed binary availability in each packaged release environment before declaring the optional feature release-ready.

## Reviewed boundaries

- `src/app/tailnet-node.ts:60`: a stopped node refuses calls without invoking the CLI; live commands always carry the private socket.
- `src/app/tailnet-node.ts:89`: the state directory and existing state tree are owner-only and reject symlinks; a lock prevents concurrent use. The control socket is in a short private temporary directory.
- `src/app/tailnet-node.ts:130`: login arguments are a direct executable argument array; sign-in links pass the HTTPS Tailscale-host allowlist at line 158. Daemon output is not exposed as diagnostics.
- `src/app/server.ts:1617`: paired-device GET responses omit sign-in URLs. Enrollment requires the owner session key plus explicit consent at line 1622.
- `src/app/server.ts:1639` and `src/app/tailscale.ts:134`: enable requires readable Serve state, port 443 on the private node and no Funnel on that port. The existing Host, Origin and pairing checks remain in force.
- `src/app/server.ts:1659`: disable revokes application access before cleanup. Line 1959 closes the listener, drains serialized mutations and stops the final owned node, preventing a queued start after shutdown.
- `src/app/tailnet-daemon.ts:6`: the supervisor terminates only its own child when the parent disconnects or exits. Normal stop and abrupt parent death were exercised without login.
- `src/backup.ts:64`: the whole node state directory is excluded, including nested certificate material. A focused test also inspects the created backup.
- `web/src/parts/OtherDevices.tsx:74`: failed enable retains pending state for retry/cancel; the error-state cancellation action also stops a possibly live daemon.

Injection, authorization, sensitive output, input validation, XSS, CSRF, SSRF, dependency changes, configuration and logging were considered. No user-controlled shell execution or arbitrary outbound destination was added. Logging is deliberately suppressed for enrollment output; this review does not claim a dependency vulnerability scan.

## Summary

No blocking security finding remains in this change. Focused mocked tests cover authorization, hostname/origin enforcement, Funnel refusal, private command routing, restart, cancellation and backup exclusion. Real tests covered unauthenticated daemon/controller startup, normal cleanup and exact-parent SIGKILL cleanup. Live enrollment, HTTPS certificates, peer access, packaged-app execution and the full repository gate were not run. This verdict is a scoped code review, not a release gate pass.
