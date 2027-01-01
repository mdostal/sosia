# Design Review — Brief H (`career-forms`, `rt-38-brief-h-forms-judging-settings`)

- **Reviewed at:** `2026-12-31T21:25:00-06:00`
- **Topic:** `career-forms` · **Story:** `rt-38-brief-h-forms-judging-settings` (`PANT-4827`) · **Rendition:** `v2`
- **Artifacts reviewed:**
  - `.pHive/design/career-forms/{settings.html,home.html,forms.html,judge.html}`
  - `.pHive/design/career-forms/{brief.md,constraints.md,accessibility-constraints.md,animations-constraints.md,selected.txt}`
  - `.pHive/design/career-forms/source/{forms.css,settings.js,home.js,forms.js,judge.js,build.mjs,measure.mjs,shoot.mjs}`
  - `.pHive/brand/motion.yaml` (`voice-file-check`, `judge-reasons`)
  - `.pHive/design/career-forms/v2*.png` (visual inspection of 19 representative `1440` and `390` light & dark captures)
- **Verdict:** **APPROVED** (`0` open findings)

---

## Automated Verification Summary

| Suite | Result | Details |
| --- | --- | --- |
| `scripts/check-tokens` | PASS | Zero non-token colours across `career-forms` |
| `scripts/check-public` | PASS | `0` hits (100% synthetic people, firms, products, paths, RFC 2606 example host) |
| `source/measure.mjs` | PASS | `52 / 52` computed DOM pairs pass WCAG 2.2 AA (`light` & `dark`), auto-resolved to exact `web/src/tokens.css` tokens; `0` bespoke hexes |
| `source/shoot.mjs` (`pictures`) | PASS | All 43 surface states rendered & audited at `1440` & `390` (`light` & `dark`) — `0` axe violations, `0` sideways scroll, `0` text cuts, `0` small touch targets, `0` mobile flex-column gaps, `0` forbidden `"round"` words |
| `source/shoot.mjs` (`widths`) | PASS | All 8 core views pass at `320px`, `1100px`, `1280px`, `200%` text size, WCAG 1.4.12 spacing, and `forced-colors: active` |
| `source/shoot.mjs` (`behaviour`) | PASS | All 12 old Settings addresses (`#who` … `#light-and-dark`), `390px` 5-group menu + Back, single Copy of GigRadar banner, `Say where` guard & undo, `Join` side-by-side & kept-name guard, private certificate number protection, and Judge card-vs-reasons arrow key isolation all pass (`229 / 229` total checks) |

---

## Visual Inspection & Polish Applied Before Sign-off

1. **Disabled `Save` / `Join` visual affordance (`forms.css`):** During visual inspection of `v2-say-where-open-1440-light.png` and `v2-join-compare-1440-light.png`, disabled `.btn.yes` buttons initially retained bright amber `--you`. Fixed to `--paper` ground + `--soft` text + `1.5px dashed var(--edge)` border (`6.62:1` light / `8.59:1` dark), making disabled state unmistakable while preserving WCAG AA contrast. Re-verified in `v2-join-compare-1440-light.png`.
2. **Judging `wrong` view feedback & rail alignment (`judge.js`):** During visual inspection of `v2-judge-wrong-1440-dark.png`, initial `?state=wrong` displayed the default `"Right..."` feedback line and an extra inline `Undo` link above the `"Taken out."` box, and counted `0 wrong` in the rail. Fixed so `?state=wrong` / `?state=changed` initialize `wrongCount = 1`, align the feedback line, and omit the duplicate `Undo` link while the box is open. Re-verified in `v2-judge-wrong-1440-dark.png` and `v2-judge-changed-1440-light.png`.
3. **Public-repo hygiene (`settings.js`):** Replaced synthetic Tailscale-domain and home-directory placeholders caught by `scripts/check-public` with `https://sosia.example.invalid`, `~/gigradar/gigradar.db`, `~/Backups`, and `~/.local/share/sosia` prior to Commit 1.

---

## Coverage Checklist

- [x] Voice in `Who thinks` (`none`, `checking`, `refused`, `refused-old`, `in-use`, `in-use-unknown`, `forgotten`) & Base model (`absent` with `4.3 GB`, `fetching`, `stopped`, `wrong`, `ready`) — drawn & committed first.
- [x] Search block in `Settings` → `This app` (`on`, `building` with `1,200 of 8,400`, `off` and why) + Home quiet line (`building` vs absent when `on`) — drawn & committed first.
- [x] Small forms under a piece (`Say where`, `These two are one` with side-by-side lists before Join + never on certificates, `Type a certificate` with optional `"if you know it"` & private number).
- [x] Judging what was taken in (`line`, `wrong` + 6 optional reasons, `"18 of 20 right"` tally never grading owner, fewer than 5 lines `"Too few to judge yet"`, owner-changed line `"Kept as you changed it."`, `not-saved`, `copy`).
- [x] Settings five groups (`Who thinks`, `You`, `Who may see it`, `Your records`, `This app`) at `1440px` (`220px` rail) and `390px` (menu + Back), all 12 old addresses mapped and verified, Copy of GigRadar single banner, Paired device mode.
- [x] Strictly additive edits to `.pHive/brand/motion.yaml` and `.pHive/design/index.yaml`.
