## Verify Evidence

Reviewed source head: `a493dae` (merged latest dev and companion test correction). Evidence follows `skills/verify/SKILL.md`.

### Acceptance Criteria

- **[supported]** AC-1: With updates on, a long-running copy looks about once each day, never more frequently for automatic attempts, and retries a failed look at the next daily deadline.
  Artifact: `src/app/update-schedule.ts:26`; `src/__tests__/update-schedule.test.ts:11` and `:28` cover daily attempts, persistence and next-day retry.

- **[supported]** AC-2: With updates off, automatic and manual looks fetch nothing and no update installs; Settings provides Look now when enabled.
  Artifact: `src/app/update-schedule.ts:27`, `src/app/update.ts:346`, `web/src/screens/Settings.tsx:261`; scheduler disabled test and `src/__tests__/update.test.ts:270` cover off.

- **[supported]** AC-3: Concurrent scheduled, manual and Settings requests share one check, and a successfully installed update is not installed repeatedly while the old process still runs.
  Artifact: `src/app/update-schedule.ts:28`, `src/app/server.ts:1253`; `src/__tests__/update-schedule.test.ts:41` coalesces manual calls and `src/__tests__/update.test.ts:312` proves no reinstallation.

- **[supported]** AC-4: After installation, Settings says Restart to use the installed version and offers a working desktop restart button.
  Artifact: `src/app/server.ts:1271`, `web/src/screens/Settings.tsx:258`; `web/src/__tests__/settings.test.tsx:412` checks Look now/restart requests and `src/__tests__/update.test.ts:312` checks manual callback.

- **[supported]** AC-5: A desktop with nobody at the window and no chat or write underway restarts automatically at a quiet moment and returns on the same port.
  Artifact: `src/app/server.ts:1290`, `src/app/server.ts:1914`, `src/app/server.ts:1938`, `desktop/src/lib.rs:233`; `src/__tests__/update.test.ts:312` covers presence, lock, unfinished write, rejection and admission freeze; `src/__tests__/desktop.test.ts:142` tests same-port fresh authentication. This is source/focused-test evidence, not real AppImage execution.

- **[supported]** AC-6: Background CLI and repository copies explain which update and restart actions they support.
  Artifact: `src/app/server.ts:1328`, `src/app/launch.ts:108`, `desktop/src/lib.rs:46`, `README.md:277` document and expose supported modes; unsupported copies have no restart callback.

- **[absent]** AC-7: Made-up-clock tests cover scheduling, retry, off, manual look and quiet restart; a real AppImage verifies replacement and same-port restart before acceptance.
  Artifact: `.pHive/epics/daily-updates/docs/checks.md`: fake-clock tests passed, but real Linux AppImage replacement/restart was not executed. The whole criterion is absent because its required live component lacks evidence.

### Fallback Claims

- **[supported]** Unsupported launch modes explain manual installation/restart.
  Artifact: `src/app/server.ts:1328`, `README.md:277`.
- **[supported]** A rejected shell restart resumes admission; an unknown response never reopens writes on a timeout.
  Artifact: `src/app/server.ts:1284`, `src/app/launch.ts:122`, `desktop/src/lib.rs:207`.
- **[supported]** A new trial start cannot inherit the occupied restart port.
  Artifact: `src/app/update.ts:242`, `src/__tests__/update.test.ts:392`.

### Command/Test Results

- **[supported]** Root/web typechecks and focused backend, scheduler, UI and desktop tests passed at the scopes stated.
  Artifact: `checks.md` contains exact commands, counts and head applicability.
- **[absent]** Native Rust compilation, real AppImage acceptance and full `scripts/verify` passed.
  Artifact: `checks.md` explicitly records these unexecuted checks.

## Summary

10 supported, 0 failed, 2 absent — evidence only, no verdict. AC-7 remains absent; focused tests do not substitute for its live acceptance requirement.
