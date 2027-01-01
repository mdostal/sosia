# Design review — Career record (Brief G)

*Date:* 2026-12-31T21:00:00-06:00
*Topic:* `career-record` (`rt-37-brief-g-record`, `PANT-4826`)
*Drawings reviewed:* `.pHive/design/career-record/record.html` (`v2`, 110 rendered PNGs)
*Verdict:* `approved` (`0` open findings)

## Scope & automated checks

- **Token & contrast verification (`source/measure.mjs`):** `34/34` pairs pass WCAG 2.2 AA in both light and dark themes; every colour maps directly to `web/src/tokens.css`.
- **Playwright render, width, `axe-core`, and behaviour suite (`source/shoot.mjs`):** `230 good, 0 bad` across:
  - 23 states × `1440 px` and `390 px` × light & dark themes, plus `320 px`, `1100 px`, `1280 px`, `200%` text, WCAG 1.4.12 wide text spacing, and `forced-colors: active`.
  - Zero `axe-core` WCAG 2.1/2.2 AA violations.
  - Zero sideways scroll, zero clipped text, zero duplicate IDs, `>= 44 px` touch targets on `< 1100 px`, `>= 24 px` desktop targets.
  - Interactive checks covering exact column sets for Jobs (6), Projects (6), Technologies (5), Certificates (7); `>= 1280 px` split layout (`280 px` list + Brief E page beside), `1100 px` folded table + inline open, `< 1100 px` stacked blocks with zero vertical flex gaps, `200%` text auto-stacking; 60-row pagination (`50` + `Show 10 more`, focus to row 51); all three filters (`Only not yet`, `Only taken in automatically`, `One source so far`), empty-filter naming active filter, search `nothing-found` + `Back to everything`; Certificates rules (3+ giver grouping for `Guild of Small Forges`, ungrouped `Ostler & Finch` with 2, `"Version 4 or 5: which one?"`, `"The certificate itself is not on file"` + `Add it`, `"your own word"`, ran-out open diamond); single top Copy-of-GigRadar banner with `"Make it my own"` and zero repeated notices; error recovery (`role="alert"`, `"Could not be read"`, `Try again`); keyboard tab navigation and `Escape` focus restoration; and word-rule checks across all sources and docs.

## Visual inspection & findings resolved before approval

Visual review of rendered `1440 px`, `1100 px`, `390 px` light/dark and `forced-colors` PNGs (`v2-jobs-full`, `v2-jobs-open`, `v2-projects-open`, `v2-tech-open`, `v2-certs-full`, `v2-certs-open-version`, `v2-certs-open-nopaper`, `v2-certs-open-own`, `v2-copy`, `v2-error`, `v2-empty-filter`, `v2-nothing-found`, `v2-jobs-open-forced`) caught and resolved 4 items before final approval:

1. **Certificate conflict heading & line states (`v1` → fixed in `v2`):** Opening `Workshop electrics` initially inherited Brief E's generic conflict title (`"Version 4 or Version 5"`) and applied `? Which one?` to all certificate rows plus Brief E's placeholder `"They are brief F."` note. Restored the heading to `Workshop electrics`, scoped the conflict mark strictly to the `Version` row, and replaced the placeholder note with `Answer on the card`.
2. **`320 px` at `200%` text wrapping (`v1` → fixed in `v2`):** The certificate giver group header overflowed `320 px` by `22 px` under `200%` text due to `white-space: nowrap` on the count. Added `flex-wrap: wrap`, `min-width: 0`, and `overflow-wrap: anywhere`, bringing overflow to `0 px`.
3. **Technology row ID mismatch (`v1` → fixed in `v2`):** `v2-tech-open` failed to open `Perl` during first visual inspection because `coreTechnologies()` prefixed `skill-perl` as `tech-skill-perl`. Normalized row IDs to `tech-<slug>`, verified `Perl` opens cleanly beside the `280 px` list at `1440 px` and under its block at `390 px`.
4. **Mobile flex-basis discipline:** Verified zero vertical blank gaps on `390 px` light & dark captures (`v2-jobs-full`, `v2-jobs-open`, `v2-certs-full`, `v2-certs-open-version`, `v2-tech-open`).

## Acceptance checklist (`rt-37-brief-g-record`)

- [x] Four tabs inside Record (`Jobs`, `Projects`, `Technologies`, `Certificates`) with exact required columns; `Sources` counts distinct sources, never pieces.
- [x] Certificates cover all states: with version, `"Version 4 or 5: which one?"`, `"The certificate itself is not on file"` + `Add it` (never `"missing"` or `"false"`), `"your own word"`, ran-out open diamond, and 3+ of one giver grouped (`Guild of Small Forges`).
- [x] Full table with no piece open; `280 px` list beside Brief E opened page from `1280 px`; folded table + inline open at `1100–1279 px`; stacked blocks below `1100 px` and at `200%` text.
- [x] Filters (`Only not yet`, `Only taken in automatically`, `One source so far`), 60-row pagination, few, empty, empty filter, nothing found, copy of GigRadar (one top banner with `"Make it my own"`), and error (`Could not be read`, `Try again`).
- [x] Strictly additive `.pHive/brand/motion.yaml` (`record-piece-open`) and `.pHive/design/index.yaml` (`career-record`).
- [x] Strictly made-up people, firms, and products only; `./scripts/check-tokens` and `./scripts/check-public` verified.
