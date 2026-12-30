# Focused validation evidence

Results supplied by the implementation and desktop specialists; reviewer checked final source and `git diff --check`. No real twin was used.

| Command | Result | Scope |
| --- | --- | --- |
| `npm run typecheck` | passed | Final feature source `a493dae` |
| `npm test -- --run src/__tests__/update.test.ts src/__tests__/update-schedule.test.ts` | 35 passed | Final probe environment isolation and companion fixture correction |
| `npm test -w web -- src/__tests__/settings.test.tsx src/__tests__/app.test.tsx` | 32 passed | Final feature source |
| `npm run typecheck -w web` | passed | After latest dev merge; subsequent changes only probe environment/backend tests |
| `npm test -- --run src/__tests__/app-server.test.ts` | 44 passed | After latest dev merge; server source unchanged afterward |
| `npm test -- src/__tests__/desktop.test.ts src/__tests__/app-launch.test.ts` | 27 passed | Desktop/launch implementation (command documented in `docs/update-restart-check.md`), before latest dev's installConfig wiring; source reviewed afterward |
| `git diff --check` | passed | Reviewer's final local check |

The inherited process-group test failed on both base and feature. Companion [PR #150](https://github.com/mdostal/sosia/pull/150) writes the PID before READY, asserts a positive PID and allows bounded reaping time while preserving ESRCH. Its base update suite passed 28 tests and isolated cleanup test passed once. The correction is merged into the feature branch.

Not executed: native Rust/Cargo compilation, real Linux AppImage replacement and restart, full `scripts/verify`, and its `scripts/gate-summary` wrapper. Rust tooling is absent here; this worker is prohibited from heavy builds/full suites; the permitted Linux worker is unavailable. These are outstanding review/acceptance requirements, not passes.
