# PANT-4677 validation

Skills: plugin-hive:execute (TDD), plugin-hive:security-review, plugin-hive:review.

All four behavioral acceptance criteria are covered by synthetic fixtures: the four legacy formats and line links; preserved DOC/DOCX originals with one visible source identity; persistent picture-only PDF status; malformed, oversized, deeply nested, cyclic and external-resource inputs.

Final focused backend run: 143 tests in 11 files passed. Final Add/Folders/Record UI run: 56 tests in 3 files passed. Root and web typechecks, check-licences, check-public, check-tokens and git diff --check passed.

Independent tester confirmed acceptance, migration, material, add-material and intake tests; independent reviewer reran old-documents and old-document-upgrade (21 passed). HTML table boundaries and exclusion of ODT deletion history/annotations were corrected and regression tested.

Security review: passed, no critical findings. Informational: PDF operator limits apply after materialization; per-image limits do not cap aggregate PDF resources.

Code review: no unresolved blocking code findings. Formal change_verdict: needs_revision only because the fifth acceptance criterion requires scripts/verify ending VERIFY OK, which is not evidenced. The operator prohibits full suites and heavy builds on hive; SSH to dragon failed with No route to host. Full gate remains required before merge. No real twin or SOSIA_HOME was read.

Compatibility: the additive, idempotent format-6 migration persists read_note; older clients cannot open format 6. A future piece_origin migration planned as format 6 must use a later version. Unsupported or locked legacy Word variants are refused; no OCR is performed.
