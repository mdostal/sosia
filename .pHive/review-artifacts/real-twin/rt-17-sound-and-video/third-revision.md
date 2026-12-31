## Third review revision

Merged dev at `f4a7782` (format 8, automatic backups, own-now) in merge `04bb960`. Dev's forget, automatic-backup, public-copy, interview and draft tests are unchanged from dev. Before the fixes, the new review file failed on all four runtime/source-check blockers, and dev's unchanged forget file failed eight tests on the asynchronous API.

| Finding | Change and evidence |
| --- | --- |
| Windows shutdown | Windows alone gets the EOF-only stdin pipe and explicit desktop flag. Visibility and restart replies never write to it on Windows. Stop drops the pipe, waits the grace, then kills. The server's real-process EOF test joins a TERM-ignoring speech child, removes scratch, returns from launch, and unregisters. Three opt-in tests show ordinary stdin EOF does not stop a terminal/service server. |
| Public check | Replaced the flagged property access with a destructured call; recorded the old commit/file/rule in `docs/going-public.md`. Source and history checks pass. |
| Unreadable watched directories | Root and nested directory tests report once and continue other folders. Saved words are discarded; pending markers remain because inaccessible files are unknown, not gone. Restoring access resumes them. |
| Forget with another process | The synchronous API checks sound activity under the twin lock before upgrade/cleanup and again before mutation, raising BusyError. A real external-process test verifies the recording and active scratch stay unchanged on refusal. |
| Dev compatibility | Synchronous `forget()` is restored. The app request awaits matching in-process work before calling it. Dev's backup idle guards and symlink checks remain intact; unchanged dev tests pass. |
| Archive rollback | A newly published archive is removed on transaction failure, but a committed archive is not removed by later cleanup. An injected SQLite failure verifies rollback cleanup. |
| Forget cancellation | A distinct cancellation reason avoids the false folder-refusal message. A queued Read now still reads a new file after forgetting. |
| Restore | This computer's speech model and tools remain in place during replacement restore; regression verifies their contents. |
| Backup contention | Publication awaits `backupLetsGo`; BusyError reports a retry message and keeps progress. Tests cover the wait and the retry result. |
| Invalid PID | Only positive safe integers count as live. Eight invalid-PID cases pass. |

## Validation and remaining platform evidence

Individual `npx vitest run ... --maxWorkers=2` runs pass: sound-third-review (21), sound-followup (26), sound-review (18), sound (5), intake (18), forget (18), automatic-backup (46), backup (12), first-run (30), public-copy (24), app-intake (3), app-launch (9), app-server (48). The two desktop restart-protocol tests also pass with that worker limit.

`npm run typecheck`, `npm run typecheck -w web`, `scripts/check-public --history`, and `git diff --check` pass. Only made-up twins and tool stand-ins were used.

The real-child EOF test ran on macOS here. The requested Linux run is still pending: the supplied runner name could not resolve, and there is no accessible local Linux runtime. Runner access was requested. The Windows half was **not run on Windows**, and no native desktop build was performed. The operator runs full `scripts/verify`.
