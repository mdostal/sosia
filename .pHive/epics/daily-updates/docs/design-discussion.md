# Daily updates design

PANT-4546 extends the existing signed-release installer, not its trust policy. One story covers the shared server, desktop shell and existing Settings panel.

## Boundaries and decisions

1. A scheduler owns due time, a bounded retry deadline, an in-flight promise, and the last displayed result separately. Reading Settings is observation; Look now explicitly requests a fresh look and coalesces with work already underway. Automatic attempts happen no more than daily, including failure retries; explicit manual Look now is the exception. Disabled updates fetch nothing.
2. Installation and activation are different states. Preserve the installed version while this process still reports its original running version; never repeatedly replace the same package. Breaking offers retain the existing explicit agreement.
3. Only a desktop shell with a restart capability may claim automatic activation. It launches the updated package at its stable path, preserves home and headless state, releases the old socket and reuses the exact listening port. Repository and CLI/background modes explain their limits.
4. Automatic restart waits for absence and no work. Presence includes the native window and web/remote owner activity; chat streams, asynchronous mutations and twin locks block restart. A new request cannot race between the idle decision and shutdown. Probe processes never schedule checks or activation.
5. Add Look now and Restart to use VERSION to the existing Updates panel using its current controls and styles. No new screen or motion vocabulary is introduced. Show a pending restart until activation, not merely a successful download.

## Validation and delivery

Use an injected clock and controllable check/restart callbacks for scheduling, retry, off, coalescing and quiet conditions; retain installer tests. Run focused checks on this worker. A real Linux AppImage must demonstrate replacement plus same-port restart. The Linux gate worker is currently unreachable; absence of that evidence is explicitly unresolved, never a simulated pass. Full scripts/verify remains with a permitted gate worker. Deliver a PR to dev; reviewer/owner accepts and merges.

## Workflow execution

Single story: local sequential plan/grill/review orchestration, with bounded implementation and desktop specialists coordinated by the lead. Configured methodology is tdd; actual test authorship/order is reported rather than presenting developer-authored tests as an independent test-spec phase. Review uses the default reviewer rubric and a fresh reviewer context. No prior completed stories are modified.
