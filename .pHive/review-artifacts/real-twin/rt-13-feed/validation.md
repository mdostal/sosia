# rt-13 feed review validation

All material is made up; no real twin or SOSIA_HOME was read. Node 24.18.1 on hive.

The six main regression groups and the copy/markable-document cases first failed before the fixes; the two Waiting UI regressions also failed before the UI changes. Additional checks cover explicit field replacement/clearing, blob caching, and accepted source-context display.

The fixes include two pre-existing dev behaviors, as requested: ordinary acceptance could replace existing words/dates, and non-feed suggestions could revive withdrawn/refused facts. Older tests that expected these behaviors now assert preservation/refusal; unrelated review tests use Julia instead of the demo's withdrawn Fortran.

One opt-in synthetic measurement with `node scripts/measure-gigradar-feed.ts`:

| Workload | Result | Target |
| --- | --- | --- |
| Import 2,000 suggestions, 400 text files, 20 employers, 400 certificates | 247 ms | <30,000 ms |
| Waiting page, 100 rows | 14 ms | <300 ms |
| GET /api/review, local HTTP | 83 ms | <1,000 ms |

This single measurement was taken after transaction/index changes, before final source-context and provenance refinements. It is a local observation, not a production latency guarantee. A small 30/60-entry regression checks linear database work in normal tests, without timing thresholds. The opt-in script is not part of the regular suite.

Targeted tests run one file at a time: backend `gigradar-feed`, `gigradar-review`, `record`, `certificates`, `certificate-identity`, `owner`, `review`, `forget`, `add-material`, `certificate-evidence`, `certificate-ingestion`, `neighbours-doc`; frontend `waiting-feed`, `waiting-keys`, `certificates`. Both TypeScript checks and `git diff --check` pass.

Full `scripts/verify` and its `scripts/gate-summary` wrapper were not run on hive, per the operator's instruction. This is implementation validation, not an independent review or a merge-gate result. The branch includes rt-11 from PR #175, uses its format-8 origin table, and targets dev. The full employer card remains rt-18.
