## Scope and design review

The issue already chooses the preferred architecture: a second userspace node, with the computer-port implementation retained as an explicit fallback. This execution plan makes that choice testable; it does not require tagging the computer or enrolling a real tailnet during development.

The process adapter must bind every CLI call to its private socket, keep credentials out of backups, serialize mutations, and stop only the child it owns. Startup may restore previously approved access but a Settings read must never enroll a node. The owner must see the assigned DNS name, including a collision suffix, before pairing another device.

Trust checks remain at Sosia's HTTP boundary: exact hostname, HTTPS Origin and unconditional Funnel refusal. API errors and disable must not leave access inadvertently enabled. A failed sign-in or unavailable binary must preserve an explicit route to the existing fallback. The review must cover interrupted setup, shutdown, port changes and switching modes, as well as the happy path.

Settings extends the existing section and visual tokens: primary own-address consent, secondary host-port consent, a sign-in link and completion action, actual address with pairing, and cancellation. No new visual language is required.

The isolated trial measures daemon readiness before authentication. It cannot establish certificate issuance or peer connectivity without an owner-approved sign-in; those limits must remain visible in the handoff.
