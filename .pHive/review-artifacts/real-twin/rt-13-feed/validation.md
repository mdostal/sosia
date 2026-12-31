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
