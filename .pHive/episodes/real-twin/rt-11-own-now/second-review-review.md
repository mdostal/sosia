## Review Verdict: passed

Independent reviewer of checkpoint `4527293`, the compatible `origin/dev` merge `e89b2b9`, and final correction `02e38cf`. Read the reviewer persona, bound review and verify skills, rubric reference, CLAUDE.md, architecture, story, research brief and both story references. No implementer reasoning report was read. No source/test edits, real twin access, full suite, build, platform writes or PR writes were performed by this reviewer.

Authority: owner comment `01a2ca9f-52bc-77a4-9211-074b84b00387` and the PR #175 review on `bd780294`, with earlier owner corrections to format 8 and automatic verified backups. Historic format 6/manual backup/full local verification text is superseded. The latest owner explicitly reserves `scripts/verify` for himself.

## Findings

No unresolved findings. The review independently found that the new archive PID/UUID cleanup expression omitted SQLite companions. A real child killed during backup left its `-journal` after cleanup. This was fixed in `02e38cf`: `src/backup-leftovers.ts:10` recognizes journal/WAL/SHM suffixes without changing the PID capture or live-process guard. The new regression at `src/__tests__/second-review.test.ts:55` covers a real killed backup, companion cleanup, recognized live-PID names, unrelated files and good archives. The rollback crash matrix now retries unconditionally after publication too (`src/__tests__/second-review.test.ts:135`).

## Verify Evidence

### Current acceptance criteria

- **supported — AC-1:** “Backup: check `twin_id` first; if `--backup` names something that exists, refuse and change nothing; write to a `.part` name with the process id, check THAT file, then rename. PR #168 (rt-14) already has names with the process id and a helper that clears leftovers of dead processes: use the same name shape, so its clean-up finds yours too.” Identity/existing-destination refusal precedes directory or scratch creation at `src/backup.ts:604`; staged verification precedes fsync/rename at `src/backup.ts:318`; recognized PID/UUID staging is at `src/backup.ts:198`. Cleanup reuses the PR #168 helper and extends its companion recognition at `src/backup-leftovers.ts:10`. Tests: `src/__tests__/second-review.test.ts:33`, `:42`, `:48`, `:55`, `:76`.
- **supported — AC-2:** “switch back: as the review says: unique names, journal files removed, one transaction, integrity check before the rename, fsync. A second try after a kill at any moment works, also in the same second. Kill tests for `switch back` at each stage, like the ones for `switch now`. Leftovers of its own from an earlier killed try are removed; the good `after-switch` copy is kept.” Unique names at `src/switch.ts:421`; preserved owner copy is checked and synced before publication at `:434`; all three metadata writes share one transaction at `:445`; integrity precedes staged-file sync and rename at `:454`; directory sync follows publication at `:461`; recognized dead stages and legacy journals are removed at `:490`; completed good copies are excluded. Retry of an already-published mirror is at `:412`. Tests: `src/__tests__/second-review.test.ts:108`, `:118`, `:127` plus independent post-publication harnesses.
- **supported — AC-3:** “Busy: every open on these paths waits and gives the plain busy refusal.” Changed opens consistently use `BUSY_WAIT_MS`; enclosing sync/async wrappers map SQLite errors (`src/home.ts:178`, `src/switch.ts:192`, `:409`, `src/import-gigradar.ts:137`, `:151`, `src/backup.ts:599`). Backup copying establishes a waited read transaction and bounds async copy retries (`src/backup.ts:93`). Tests: `src/__tests__/second-review.test.ts:85`, `:91`; existing held-reader test at `src/__tests__/switch-now.test.ts:213`.
- **supported — AC-4:** “README line as said.” The stale manual-backup instruction is removed at `README.md:43`; subsequent instructions describe automatic creation and verification.

### Original story acceptance criteria, audited with explicit supersessions

- **supported — S-1:** “Given a made-up GigRadar database, when the step runs, then every link that opened before opens after, and sides give the same answers.” Prior links are checked against the final stage (`src/switch.ts:203`, `:224`); per-piece provenance preserves source-side membership (`src/sides.ts:66`). Evidence: `src/__tests__/switch-now.test.ts:177`, `:224`, `:292`, `:380`.
- **supported under owner replacement — S-2:** “Given no backup, an old one, no sign, or no word from the owner, when asked, then it refuses, says which, and nothing changed.” The owner replaced a prerequisite archive with creation and verification under the switch lock. Missing/old user archives are therefore no longer the acceptance condition. Consent/capability refuse before backup (`src/switch.ts:189`, `:205`); archive identity, integrity, hashes and live projection are checked before import (`src/backup.ts:629`, `:681`). Evidence: `src/__tests__/switch-now.test.ts:83`, `:103`, `:111`, `:121`, `:238`.
- **supported — S-3:** “Given a fact GigRadar marked confirmed, when the twin is own, then it is not confirmed, and says \"GigRadar says you confirmed this\"; one tap makes it confirmed.” Origins and downgrades share the ownership transaction (`src/switch.ts:234`); owner read/UI wording is in `src/owner.ts:152`, `web/src/screens/Record.tsx:327`; one-fact yes remains `src/record.ts:639`. Evidence: `src/__tests__/switch-now.test.ts:263`.
- **supported — S-4:** “Given a crash at any point, when opened again, then the twin is wholly a mirror or wholly own.” Stage transaction, file sync and replacement remain ordered (`src/switch.ts:234`, `:271`, `src/import-gigradar.ts:94`). Evidence: actual SIGKILL matrix at `src/__tests__/switch-now.test.ts:346` and rollback matrix at `src/__tests__/second-review.test.ts:127`.
- **supported — S-5:** “Given 14 days have not passed, when the owner goes back, then the mirror is as it was and what was written since is named and kept.” Rollback deadline and comparison precede preservation/publication (`src/switch.ts:389`, `:420`). Evidence: `src/__tests__/switch-now.test.ts:194`, `:199`, `:207`, `:305`, plus rollback crash tests.
- **supported under owner replacement — S-6:** “Given a format 5 twin, when opened, then it steps to 6 with a copy kept.” Target is explicitly corrected to 8 (`src/home.ts:18`). Upgrade applies predecessor steps and preserves the snapshot (`src/upgrade.ts:158`). Evidence: formats 5/6/7 cases at `src/__tests__/switch-now.test.ts:62`, `:317`.
- **absent, explicitly owner-deferred — S-7:** “Given the finished work, when scripts/verify runs, then it ends with VERIFY OK.” This reviewer did not run or claim this gate. Current owner instruction is “Single test files only; the full `scripts/verify` stays with me.” Its result remains an owner acceptance gate, not an outstanding authorized reviewer command.

### Fallback claims

- **supported:** Backup verification failure leaves no published new archive (`src/backup.ts:318`, `:326`; `src/__tests__/second-review.test.ts:76`). Existing destinations are refused before backup writes.
- **supported:** A crash after mirror publication is retryable with identical `now` (`src/switch.ts:412`). Independent foreground SIGKILL harnesses passed at both `renamed` and `published`; the committed matrix now asserts these retries too.
- **supported:** Hourly import skips an own twin without touching GigRadar (`src/import-gigradar.ts:137`; `src/__tests__/switch-now.test.ts:429`). Normal import still refuses it (`:424`).

### Command/test evidence

- **supported, coordinator supplied:** Original singly run focused files: second-review 24/24, backup 12/12, switch 21/21, switch-now 75/75 (132 cases). These results were consumed as supplied evidence, not independently rerun.
- **supported, coordinator supplied on final correction:** Selected cleanup/renamed/published tests 3 passed, 22 skipped, 2.59 seconds; final root typecheck and diff check passed. There are 133 distinct focused cases across earlier runs and the added regression; no claim that all 133 were rerun on the tiny suffix correction.
- **supported, independently executed on e89b2b9:** `npm run typecheck` exit 0; `node scripts/check-public` reported `check-public OK (785 files)`; same-now post-publication rollback harnesses passed. All child processes were foreground/collected and all synthetic fixture folders removed.
- **supported, independent red evidence:** Killing backup during `midway` left the archive journal after cleanup before the final fix. The committed regression and its red evidence are documented in `second-review-test-spec.md` and `second-review-cleanup-red.txt` beside this report.

Evidence summary: 10/10 applicable behavioral acceptance claims supported; original full-gate result absent and explicitly owner-deferred. No unsupported fallback is treated as a pass.

## Rubric and audit

Default reviewer rubric, aggregated using `plugin-hive/hive/references/rubric-format.md`: spec-fidelity, domain-compliance, security and architecture (critical) pass; convention-adherence, performance and test-coverage (improvement) pass. Evidence above establishes the behavioral contract. Changes stay within the authorized backup/switch/import/docs/test scope; private staging, read-only source access and secret-exclusion behavior remain intact. Verification's extra I/O is deliberate and bounded to this one-time switch. No new network, UI or model path was introduced.

Both story references were re-read: design-discussion.md Release C and architect-review.md sections 2–3. Their historical format 6 and manual backup assumptions are superseded explicitly; their ownership, side-preservation, read-only adapter and fourteen-day rollback constraints remain satisfied.

audit-first walk: complete (10/10 applicable behavioral ACs evidenced, 2/2 refs re-read; full gate explicitly owner-deferred).

Applying the rubric to that audit yields `change_verdict: passed`. Full verification and final acceptance remain with the owner.
