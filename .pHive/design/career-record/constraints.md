# Design constraints — Career record (Brief G)

*Topic:* `career-record` (`rt-37-brief-g-record`, `PANT-4826`)
*Companion files:* `accessibility-constraints.md`, `animations-constraints.md`, `brief.md`

## Tokens & surfaces
- Every colour, font, radius, spacing, and motion value comes strictly from `web/src/tokens.css` (zero bespoke hex codes or magic timing numbers).
- Typography uses `Alegreya` (`--font-heading`) for headings, row/card titles, and giver group headers; `Alegreya Sans` (`--font-body`) with `lining-nums tabular-nums` for dates, counts, and source numbers.
- Supports both `light` (`#f2f5f4` paper / `#ffffff` lift) and `dark` (`#0f1714` paper / `#17221d` lift) themes.

## Layout & breakpoint invariants
- **Full table (`>= 1280 px`, no piece open):** Exact column sets — Jobs (6), Projects (6), Technologies (5), Certificates (7).
- **Split view (`>= 1280 px`, piece open):** `280 px` left list column + `minmax(0, 1fr)` Brief E opened page beside it with `24 px` gap.
- **Intermediate desktop (`1100–1279 px`):** Secondary columns fold into sub-lines inside the primary column (`Technologies` first in Jobs/Projects; `Proof` and `Version` in Certificates) so zero horizontal scrolling occurs. Opened piece renders inline directly below its row.
- **Narrow viewports (`< 1100 px`) & enlarged text (`@container rec (max-width: 50rem)`):** Tables and split layout switch cleanly to stacked blocks (`<article class="rec-block">`) with the opened page directly beneath its block.
- **Zero vertical flex gaps on mobile (`<= 760 px`):** Whenever flex containers switch to `flex-direction: column` (`.rec-meta-bar`, `.rec-more-bar`, `.rec-block-head`), child `flex-basis` MUST reset (`flex: 0 0 auto; width: 100%`).

## Copy & domain invariants
- `Sources` column always counts **distinct sources**, never pieces or claims.
- Certificates with `count >= 3` from the same known giver group under a collapsible giver header; givers with `1` or `2` certificates stay ungrouped.
- Certificates without their paper always read **`The certificate itself is not on file`** + **`Add it`** (hidden on copy); never say `"missing"` or `"false"`.
- Certificates typed by the owner say **`Your own word`**; version conflicts say **`Version 4 or 5: which one?`**; expired certificates show an open diamond and **`Ran out`** (never red).
- Copy of GigRadar states once in the top banner with **`Make it my own`** and never repeats copy notices inside rows or the opened page.
- Never use internal brief letters or forbidden terminology in user-visible copy.
