# rt-13 second-review validation

Synthetic material only; no real twin or SOSIA_HOME was read. Node 24.18.1 on hive.

The eight initial cases in `gigradar-second-review.test.ts` all failed before implementation: existing identity/display names, employer/start grouping, refusal scope/owner revival, employer-linked withdrawal, later sources, both explicit-date cases, and surviving source context. `app-server.test.ts` also reproduced the two withdrawn-Fortran failures before switching that fixture to Julia. The final second-review file contains 12 cases, adding inferred/withdrawn display, legacy-date clearing, test/facet refusal scope and dispute resolution.

One identity function supplies kind, normalized name key, employer key for scoped work and role start. Matching/grouping/refusals reuse it; graph keys are separate from display names. Refusals follow the requested operation and ignore set-aside denials and older refusals superseded by owner confirmation. New sources after acceptance wait again and gather in one card. Explicit date edits bypass old-date merging, including legacy certificate attributes. Forget retains only surviving accepted source context and discards its undo snapshot.

The complete scan selected test files by record/owner/review/twin/forget/waiting/app-server names and direct imports of those modules, the app server and Record/Waiting/Review screens. Every file ran individually with one worker, sequentially. Failures were corrected and their files rerun; targeted reruns also cover the final identity indexing and forget changes. Full `scripts/verify` / `scripts/gate-summary` was deliberately not run, per the operator.

## Prerequisite repairs

Merged `origin/dev` and PR #175/#168 head `6434fac`. The wider scan exposed three prerequisite failures, independently reproduced on that exact head: demo snapshots included the new random installation ID, a locking assertion expected old English wording, and forgetting through a resolved path failed to shrink the twin's own public copy. The public-copy defect also reproduced on dev with a portable linked-home test. Separate [PR #180](https://github.com/mdostal/sosia/pull/180), targeting dev, fixes these and is merged into this feature branch. It preserves content assertions, validates identity format, and tests typed busy errors plus unchanged bytes. The additional app-server-consumer scan also found a desktop restart fixture that compared a temporary-directory alias with the canonical home; its root is now canonical while all exact path, file-integrity and key-rotation assertions remain. That correction is included in PR #180 too. Nothing is merged remotely.

## Synthetic measurement

One updated run of `node scripts/measure-gigradar-feed.ts`, using roughly 4 KB text originals and actual `roles` entries (not roles only in `items`):

| Workload | Result | Target |
| --- | --- | --- |
| 2,000 suggestions, 400 originals, 20 employers, 400 certificates | 370 ms | <30,000 ms |
| Waiting, 100 rows | 14 ms | <300 ms |
| Local HTTP GET /api/review | 109 ms | <1,000 ms |

This is a local measurement, not a production guarantee. The script stays opt-in; the regular suite uses the small operation-count regression. Both backend and frontend typechecks pass.

## Individual test files

1,341 tests passed in 84 files (including corrected reruns). No full-suite result is claimed.

| File | Passed |
| --- | --- |
| `src/__tests__/add-material.test.ts` | 16 |
| `src/__tests__/app-add.test.ts` | 12 |
| `src/__tests__/app-automatic-backup.test.ts` | 9 |
| `src/__tests__/app-backup.test.ts` | 7 |
| `src/__tests__/app-connections.test.ts` | 6 |
| `src/__tests__/app-devices.test.ts` | 17 |
| `src/__tests__/app-hardly-shown.test.ts` | 3 |
| `src/__tests__/app-intake.test.ts` | 3 |
| `src/__tests__/app-local-names.test.ts` | 6 |
| `src/__tests__/app-neighbours.test.ts` | 4 |
| `src/__tests__/app-public.test.ts` | 1 |
| `src/__tests__/app-questions.test.ts` | 6 |
| `src/__tests__/app-read-document.test.ts` | 4 |
| `src/__tests__/app-seen.test.ts` | 2 |
| `src/__tests__/app-server.test.ts` | 48 |
| `src/__tests__/app-sides.test.ts` | 5 |
| `src/__tests__/app-site.test.ts` | 2 |
| `src/__tests__/app-voice.test.ts` | 16 |
| `src/__tests__/attack-public.test.ts` | 29 |
| `src/__tests__/automatic-backup-lifecycle.test.ts` | 4 |
| `src/__tests__/automatic-backup.test.ts` | 46 |
| `src/__tests__/backup.test.ts` | 12 |
| `src/__tests__/bears.test.ts` | 5 |
| `src/__tests__/cardea-suada.test.ts` | 7 |
| `src/__tests__/certificate-compatibility.test.ts` | 24 |
| `src/__tests__/certificate-evidence.test.ts` | 2 |
| `src/__tests__/certificate-identity.test.ts` | 17 |
| `src/__tests__/certificate-ingestion.test.ts` | 5 |
| `src/__tests__/certificates.test.ts` | 17 |
| `src/__tests__/chat.test.ts` | 13 |
| `src/__tests__/check.test.ts` | 37 |
| `src/__tests__/claude-here.test.ts` | 37 |
| `src/__tests__/connections.test.ts` | 15 |
| `src/__tests__/dates.test.ts` | 50 |
| `src/__tests__/demo.test.ts` | 14 |
| `src/__tests__/first-run.test.ts` | 30 |
| `src/__tests__/for-model.test.ts` | 11 |
| `src/__tests__/forget-drafts.test.ts` | 4 |
| `src/__tests__/forget.test.ts` | 18 |
| `src/__tests__/gigradar-feed.test.ts` | 26 |
| `src/__tests__/gigradar-review.test.ts` | 12 |
| `src/__tests__/gigradar-second-review.test.ts` | 12 |
| `src/__tests__/hardly-shown.test.ts` | 22 |
| `src/__tests__/heimdall.test.ts` | 11 |
| `src/__tests__/held.test.ts` | 11 |
| `src/__tests__/installed.test.ts` | 4 |
| `src/__tests__/intake.test.ts` | 18 |
| `src/__tests__/interview-read.test.ts` | 25 |
| `src/__tests__/interview.test.ts` | 28 |
| `src/__tests__/linkedin.test.ts` | 9 |
| `src/__tests__/lock.test.ts` | 6 |
| `src/__tests__/mcp-http.test.ts` | 8 |
| `src/__tests__/meaning.test.ts` | 17 |
| `src/__tests__/model.test.ts` | 29 |
| `src/__tests__/neighbour-drafts.test.ts` | 10 |
| `src/__tests__/neighbours-doc.test.ts` | 2 |
| `src/__tests__/old-document-upgrade.test.ts` | 2 |
| `src/__tests__/old-documents.test.ts` | 20 |
| `src/__tests__/old-review-count.test.ts` | 5 |
| `src/__tests__/old-review-legacy.test.ts` | 42 |
| `src/__tests__/old-second-review.test.ts` | 38 |
| `src/__tests__/owner.test.ts` | 17 |
| `src/__tests__/portunus.test.ts` | 28 |
| `src/__tests__/public-copy.test.ts` | 24 |
| `src/__tests__/record.test.ts` | 20 |
| `src/__tests__/repositories.test.ts` | 13 |
| `src/__tests__/review.test.ts` | 19 |
| `src/__tests__/search-speed.test.ts` | 1 |
| `src/__tests__/second-review.test.ts` | 26 |
| `src/__tests__/sides.test.ts` | 14 |
| `src/__tests__/suggest-from-documents.test.ts` | 11 |
| `src/__tests__/switch-now.test.ts` | 75 |
| `src/__tests__/switch.test.ts` | 24 |
| `src/__tests__/test-evidence.test.ts` | 6 |
| `src/__tests__/tone/app-drafts.test.ts` | 6 |
| `src/__tests__/twin.test.ts` | 19 |
| `src/__tests__/update.test.ts` | 35 |
| `src/__tests__/upgrade.test.ts` | 10 |
| `web/src/__tests__/certificates.test.tsx` | 6 |
| `web/src/__tests__/forget.test.tsx` | 6 |
| `web/src/__tests__/record.test.tsx` | 41 |
| `web/src/__tests__/review.test.tsx` | 4 |
| `web/src/__tests__/waiting-feed.test.tsx` | 3 |
| `web/src/__tests__/waiting-keys.test.tsx` | 12 |


## Third review — dev 0.8.0

Merged `origin/dev` (`d3efb89`) before implementation. Each of B1–B7 was reproduced by a failing test before its repair: `suggestion-rules.test.ts` (B1–B3, B5–B7) and `app-gigradar-feed.test.ts` (B4, HTTP 500 instead of 400). The identity/refusal tables and subsequent boundary cases now live in one file. The seven blocking findings, four small findings, and six writer-contract gaps are addressed.

- Identity and graph matching: `src/suggestion-identity.ts`; refusal decisions and persisted typed targets: `src/suggestion-refusals.ts`. Titles are not split. Employer edges/aliases and shared start precision match; ambiguous records require the owner's explicit choice. Renames keep node IDs and links.
- Existing unconfirmed values are shown before Yes; accepted changes correspond to the displayed values. Same-key spelling edits, renamed nodes, cleared dates, legacy certificates and rejected conflicting edits are covered.
- Refused later-source claims do not suppress other sources, tests or levels. Edge denials do not become node denials. A retained grouped source keeps the owner's evidence and `prove` result after forgetting another file. Same-node disputes stay out of bulk review.
- HTTP exercises import, Waiting, accept/refuse, edits and reversed dates on new/existing facts, open, forget, and fact refusal. UI covers original-name initialization, 4000-character summaries, unconfirmed wording, ambiguous choices, and explicit target submission.
- The documented complete made-up export at `src/__tests__/fixtures/gigradar-export/` is imported by `gigradar-feed.test.ts`, including its PDF and recording. The writer contract now states receipt uniqueness, certificate-only fields and skill-link ordering, roles versus items, optional empty folders, transcript grammar/limits/deduplication, twin selection, usedIn storage, and copy-only behavior.

Validation uses selected related files, `--maxWorkers=2`, with 30000 ms test/hook timeouts. Across the 55 backend files and five UI files: **1,086 tests pass** after the affected-file reruns and separate dev repair. Initial broad run: 1,008/1,015 backend tests passed; its seven failures were repaired and rerun (new choice and employer-rename cases bring the backend total to 1,017). Final focused backend run: 13 files / 248 tests passed; final identity/certificate/owner/HTTP rerun: 4 files / 64 tests passed. Final UI run: 5 files / 69 tests passed. Both typechecks pass. No dev tests were rewritten; two prior feature-branch tests were updated for the operator's new explicit-title and visible-unconfirmed contracts.

Two independent failures in the newly merged dev backup code were reproduced on a clean `d3efb89` worktree. Repair: [PR #186](https://github.com/mdostal/sosia/pull/186), also merged into this feature branch. Its unchanged `second-review`, `backup` and `automatic-backup` suites pass: 3 files / 93 tests. The earlier prerequisite repairs remain in PR #180.

Synthetic one-shot measurement: 400 files, 2,000 suggestions, 400 certificates, 20 employers; import **378 ms**, first Waiting page **25 ms**, HTTP review **122 ms**. These are local observations, not latency guarantees. No real twin or SOSIA_HOME was read. Full `scripts/verify` and `scripts/gate-summary` remain operator-owned and were not run here.

Final checks: both typechecks, `scripts/check-public` (822 files), and `git diff --check` pass. After merging PR #186 locally, the 10 targeted backup/link/publication checks pass on the feature branch too. Employer renames also retain the stable employer node reference for scoped work.
