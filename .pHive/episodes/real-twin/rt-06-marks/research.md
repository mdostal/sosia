# rt-06-marks

Specification: `origin/feat/real-twin:.pHive/epics/real-twin/stories/rt-06-marks.yaml`, the design discussion's A6 table, and architect review section 4. The planning branch holds these files; delivery targets `dev` as the issue and repository require.

The store uses append-only answers, displayed halves (0 first, 1 second), and transactional numbered migrations. Marks follow the same history rule. Current fits are audience lists: an empty list means not said, including after withdrawal. Marks never complete a card or change pick counts. Marked examples may teach only for their audiences; test cards never teach. Any mark on the losing half suppresses its preference pair, even across different audiences.

Tests first, then backend implementation, then independent review. UI switches belong to rt-07. No real twin is opened and no SOSIA_HOME value is read.

Host constraint: the runtime forbids heavy builds and full suites on hive. Focused tests and type checking run here; `scripts/verify` and the truthful `scripts/gate-summary` result must come from the dragon gate. Do not claim VERIFY OK from focused tests.
