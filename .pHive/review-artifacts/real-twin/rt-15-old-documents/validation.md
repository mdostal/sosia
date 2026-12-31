# PANT-4677 validation

Skills: plugin-hive:execute (TDD), plugin-hive:security-review, plugin-hive:review.

All four behavioral acceptance criteria are covered by synthetic fixtures: the four legacy formats and line links; preserved DOC/DOCX originals with one visible source identity; persistent picture-only PDF status; malformed, oversized, deeply nested, cyclic and external-resource inputs.

Final focused backend run: 143 tests in 11 files passed. Final Add/Folders/Record UI run: 56 tests in 3 files passed. Root and web typechecks, check-licences, check-public, check-tokens and git diff --check passed.

Independent tester confirmed acceptance, migration, material, add-material and intake tests; independent reviewer reran old-documents and old-document-upgrade (21 passed). HTML table boundaries and exclusion of ODT deletion history/annotations were corrected and regression tested.

Security review: passed, no critical findings. Informational: PDF operator limits apply after materialization; per-image limits do not cap aggregate PDF resources.

Code review: no unresolved blocking code findings. Formal change_verdict: needs_revision only because the fifth acceptance criterion requires scripts/verify ending VERIFY OK, which is not evidenced. The operator prohibits full suites and heavy builds on hive; SSH to dragon failed with No route to host. Full gate remains required before merge. No real twin or SOSIA_HOME was read.

Compatibility: the additive, idempotent format-6 migration persists read_note; older clients cannot open format 6. A future piece_origin migration planned as format 6 must use a later version. Unsupported or locked legacy Word variants are refused; no OCR is performed.

## PR review revision (2026-12-31)

Addressed all seven findings from PR #169 at 4a9c582. Synthetic regression baseline: 45 failed and 2 preserved safety guards passed; tests committed separately as 76acea3 before the implementation commit.

- RTF: word/table/page boundaries, Windows/UTF-8/MacRoman encodings, trailing NUL, group-scoped Unicode fallback, curly quotes, headers and footers.
- HTML: declared charset/legacy fallback, inline hidden styles, block separators and preformatted whitespace.
- DOC: v3 low stream-size bits, header/footer/textbox stories, section/column boundaries and nonbreaking hyphens.
- ODT: master-style headers and footers, kept separate from body text.
- PDF: textless files use a bounded isolated worker with image decoding disabled; actual image-limit diagnostics classify large scans without confusing image-looking comments in blank PDFs. The exact pdf.js diagnostic is version-specific and regression tested. Worker timeout: 15 seconds; heap limit: 256 MB; termination is awaited.
- Source counts: connections and frequentWords share normalized document text identity; side-filtered source lines preserve their original citation links.

Independent tester: 122/122 tests across seven files, including all 47 review regressions. Independent revision code/security review: passed with no findings, 67 targeted tests and seven direct synthetic probes. Root typecheck and package inclusion of new worker/helper verified. Original full scripts/verify gate remains pending; no VERIFY OK claimed.
