Second review follows the owner's comment of 2026-12-31 (01a2ca9f-52bc-77a4-9211-074b84b00387) and review of bd780294 in PR #175.

The owner requires three code corrections: verify backup identity before writing, refuse an existing destination and verify a PID-staged archive before publication; make switch-back durable and retryable after process death with unique staging, journal cleanup, integrity checks and preserved after-switch copies; consistently wait and return plain busy refusals for relevant SQLite opens and asynchronous backup copies. Remove the stale manual-backup sentence in README.

Execution uses the Hive execute TDD workflow: a tester establishes failing regressions, a backend developer implements the corrections, and a fresh independent reviewer checks the final changes. Existing research and the owner's concrete repros supply the research brief. Relevant persona memory directories are absent. The coordinator writes only episode records; the parent owns integration and platform delivery.

Only made-up fixtures may be used. Never inspect SOSIA_HOME or real twins. Run single test files sequentially, never full suites or scripts/verify; the owner owns that gate. PR #168 remains separate, but its PID temporary-name shape and cleanup contract must be inspected and reused. The parent merged origin/dev before this work, including #169; preserve format 8 and the certificate changes already integrated.

Completion requires actual red/green evidence for each code correction, switch-back kill/retry coverage, final independent review, and parent handoff on the same PR against dev. Historical first-review records remain unchanged.
