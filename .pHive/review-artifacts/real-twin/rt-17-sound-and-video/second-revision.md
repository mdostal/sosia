## Second review revision

Merged `origin/dev` at d451c21 into the existing PR branch (merge d3f7979). The four initial tests in `sound-followup.test.ts` all failed before the fixes: shutdown wrote to stdin, the worker installed signal listeners, unreadable input retained saved words, and publication admitted a hash forgotten between its last check and the write lock.

The desktop Rust file now differs from dev only in its five-second stop grace and explanatory comment. Its existing platform-specific pipe setup and nonblocking Unix writes are preserved. No close message is written before kill. The source regression checks this boundary; native desktop compilation/execution was not run on hive.

The worker installs no process signal handlers. The CLI owns its AbortController, joins cancellation, and exits 130/143. App close passes its own signal and joins work. Process tests cover a TERM-ignoring speech child and SIGTERM after a later HTTP Read now: launch returns, the registry entry disappears, and the child and private scratch are gone.

Unreadable sources discard their pending marker and old hash's saved words even when the new hash cannot be read. A failed stamp includes mode and change time; unchanged failures are reported once. Changed rights/size/time or an explicit Read now permit another attempt. Publication checks forgotten prints again inside `write()`. Forget is awaited by its callers and joins matching in-process work before removing leftovers; a delayed-cleanup regression verifies no late checkpoint remains.

Other fixes cover old malformed locks/reapers (fresh/live locks remain held), three automatic resume attempts before waiting for Read now, malformed local-tool output, corrupt pending markers, external-process folder refusal without a failed stamp, files disappearing during traversal, normalized status keys, a full Read now scan queued after startup resume, and model instructions only when the model is missing.

## Validation

Single-file runs passed: sound-followup (26), sound-review (18), sound (5), intake (18), app-intake (3), app-launch (9), app-server (48), forget (10), forget-drafts (4), interview-read (25), neighbour-drafts (10), public-copy (24). Core TypeScript and diff checks passed. All fixtures are made-up twins and local tool stand-ins; no real twin was accessed.

Full `scripts/verify`, native desktop builds and Windows/Linux execution remain with the reviewer. This revision supersedes the first revision's control-pipe close design.
