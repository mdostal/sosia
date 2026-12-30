## Work Report: Design Review — 2026-12-30T0233 (phone-menu, PANT-4307)

Skill: plugin-hive `design-review --artifact-target implementation` (followed by hand from `skills/design-review/SKILL.md` and `hive/workflows/design-review.workflow.yaml`). Dispatch mode: sequential (inline); each persona taken in turn by one agent, no subagents.

```
Design Review — Target: implementation
Participants:
  Step 1: accessibility-specialist [ran]
  Step 2: animations-specialist    [ran]
  Step 3: ui-designer (critique)   [ran]
  Step 4: ui-designer (synthesis)  [ran]
```

Gate: `.pHive/project-profile.yaml` has a non-empty `tech_stack`, but it lists only the Node/MCP server stack; the React web app was reviewed with generic React/CSS conventions.

Artifacts (`design_artifacts`): `web/src/parts/Frame.tsx`, `web/src/App.tsx:59-70`, `web/src/app.css:1077-1129` and `:1132-1227`, `web/e2e/phone-menu.spec.ts` (read, not run), `.pHive/design/phone-menu/brief.md`, `.pHive/design/voice-cards/v3.html:316-337`, `.pHive/design/voice-cards/v3-phone.png`, `.pHive/brand/brand-system.yaml` tokens via `web/src/tokens.css`, `.pHive/brand/motion.yaml` via `web/src/motion.css`, and the screenshots in `.pHive/audits/visual-qa/2026-12-30T0233-phone-menu/`. Companion fidelity report: `.pHive/audits/visual-qa/2026-12-30T0233-phone-menu/report.md`.

No tests were run here (another process runs them); axe and keyboard results are therefore taken from code reading, not from a run.

---

### Step 1 — accessibility-specialist critique

Checked and sound:

- One `nav` landmark named "Sosia" in each width (`Frame.tsx:86`, `:138`); phone top line is a `header` (`Frame.tsx:82`); skip link kept (`Frame.tsx:78`).
- More is a native `details`/`summary` (`Frame.tsx:144-177`): Enter/Space native, Escape closes and refocuses the summary (`Frame.tsx:148-153`, `:120-124`), tap outside closes (`Frame.tsx:128-135`), a choice closes (`Frame.tsx:163`), screen change closes (`Frame.tsx:126`).
- `aria-current="page"` on bar links and on More's rows (`Frame.tsx:140`, `:163`); More's name carries ", now on <screen>" and ", N waiting for your yes" in visually hidden text, with the digit itself `aria-hidden` so it is not read twice (`Frame.tsx:63-71`, `:157`).
- Current state is not colour alone: bold + 3 px line (`app.css:1171-1176`), `Highlight` in forced colours (`app.css:1221-1226`).
- Contrast (computed from `tokens.css:168-231`): bar labels `--soft` on `--lift` 7.27:1 light, 7.57:1 dark; current `--ink` on `--lift` 16.5:1 / 13.4:1; count `--on-you` on `--you` 9.45:1 / 9.01:1.
- Targets: bar items ≈70x60 px at 390 wide, More rows 48 px high (`app.css:1157`, `:1201`).
- Focus ring: global 3 px ink outline (`motion.css:272`) pulled inside the bar with `outline-offset:-4px` (`app.css:1178-1180`), visible on More in `light-record.png`.
- `scroll-padding-bottom` keeps focused elements above the bar (`app.css:1137-1139`).

Findings:

- A11Y-1 `web/src/app.css:379-390` — the `.source` side sheet (role via `aside aria-label="Source"`, `SourcePanel.tsx:52`) is fixed top-to-bottom at z-index 5, under the bar's z-index 8 (`app.css:1144`). At 390 wide it is full width; its bottom 61 px are covered and, with 24 px padding, the end of a long source cannot be scrolled out from under the bar. Keyboard focus on a last link/button there can be hidden (WCAG 2.4.11 Focus Not Obscured is 2.2; under 2.1 this is a 1.4.10-style loss of content). Introduced by this change: before it there was no bottom bar. [severity: significant] [score: 80]
- A11Y-2 `web/src/parts/Frame.tsx:163` — choosing a row inside More closes the `details`, which hides the focused link, and nothing moves focus afterwards (no route-change focus in `App.tsx`). Focus falls to `body`; keyboard and screen-reader users lose their place (WCAG 2.4.3). The bar's own four links keep focus, so behaviour differs by item. The e2e keyboard test still passes because `tabTo` tabs up to 80 times (`phone-menu.spec.ts:104-111`). Where the next Tab lands depends on the browser's focus starting point. [severity: significant] [score: 60]
- A11Y-3 `web/src/parts/Frame.tsx:148-153` with `web/src/parts/SourcePanel.tsx:45-49` — Escape in open More calls `preventDefault` but not `stopPropagation`; with the source sheet also open, one Escape closes both. Rare combination. [severity: cosmetic] [score: 35]
- A11Y-4 `web/src/app.css:1182-1193` — More's panel is told from the page only by a `--line` border at 1.46:1 on `--paper` (1.72:1 dark) and no shadow. The rows are still readable as links, and this is v3's own treatment (`v3.html:331`), so it is not a 1.4.11 failure; noted only. [severity: cosmetic] [score: 30]

Not verified here (absent evidence, not failures): axe in light and dark, and VoiceOver/TalkBack reading of the summary. `phone-menu.spec.ts:45-95` covers axe in both schemes with More open and closed; its result was not available to this review.

### Step 2 — animations-specialist critique

- The brief asks for no motion (brief, "Motion"). The new CSS (`app.css:1132-1227`) has no `transition` or `animation`; the bar links do not carry `mo-*` classes; `details` opens in place. Nothing slides with or without reduced motion. `motion.yaml` correctly unchanged.
- No new motion compounds A11Y-1/A11Y-2. The existing `mo-source` slide (`motion.css:174-180`) is unchanged and already handled by the reduced-motion block (`motion.css:277-294`); it now slides in under the bar on a phone, which is A11Y-1, not a motion defect.
- No layout-thrashing properties animated; nothing to profile.

Findings: none.

### Step 3 — ui-designer critique

Against Nielsen's heuristics, the brief and v3:

- Visibility of status / match: the bar puts the four daily places one tap away and makes "where am I" visible even for screens under More (More marked, "now on" announced, pilcrow in the row). Good, and the wrap-to-four-rows problem is gone on every shot.
- Consistency: same tokens, same pill, same pilcrow as the side menu; wide window untouched.
- Recognition over recall: More hides five places; acceptable at 9 items, and the count on More hints why to open it.
- Cognitive load: top line + content + bar; no screen exceeds the 7-group guide because of the menu.

Findings:

- UX-1 `web/src/App.tsx:64-65` — the count on More and on the Waiting row is `facts - factsConfirmed`; the Waiting page counts unconfirmed facts **plus** undecided suggestions (`web/src/screens/Waiting.tsx:149`). On `light-waiting-more.png` the row says 6 directly below "7 things wait for your yes". Two numbers for the same thing on one screen breaks consistency and undercuts the "nothing true without your yes" promise. Fix is a code change (count from the same source as Waiting, e.g. `/api/facts?waiting=1` + `/api/waiting`), no design decision needed beyond "the badge equals the Waiting page". [severity: significant] [score: 85]
- UX-2 `web/src/App.tsx:61-69` — the count is fetched only on screen change, phase or round; after saying yes/no on Waiting the badge keeps the old number until the owner leaves the screen. [severity: cosmetic] [score: 55]
- UX-3 `web/src/app.css:1095` — the phone top line keeps the old `.side` bottom border; v3's top line has none (`v3-phone.png`). [severity: cosmetic] [score: 45]
- UX-4 `web/src/app.css` — no `@media print` hiding of `.bar`, which v3 has (`v3.html:337`). [severity: cosmetic] [score: 30]

### Step 4 — synthesis (ui-designer)

## Findings

Ranked, deduplicated (VQA ids refer to the companion visual-qa report):

- `web/src/App.tsx:64-65` — More / Waiting-row count (6) disagrees with the Waiting page (7); counts facts only, Waiting also counts suggestions. (= VQA-1) [severity: significant] [domain: design] [score: 85] — code fix
- `web/src/app.css:379-390` vs `:1144` — source side sheet lies under the phone bar; its end and last focusable can be covered. (= VQA-2) [severity: significant] [domain: accessibility] [score: 80] — code fix (lift `.source` above the bar on a phone, or give it bottom padding of `--bar-h` + safe area)
- `web/src/parts/Frame.tsx:163` — focus lost to `body` after choosing a row in More. [severity: significant] [domain: accessibility] [score: 60] — code fix
- `web/src/App.tsx:61-69` — count goes stale after a decision on Waiting until the screen changes. [severity: cosmetic] [domain: design] [score: 55] — code fix
- `web/src/app.css:1095` — top-line bottom border not in v3. (= VQA-3) [severity: cosmetic] [domain: design] [score: 45] — design call, then code
- `web/src/parts/Frame.tsx:148-153` — one Escape closes both More and the source sheet. [severity: cosmetic] [domain: accessibility] [score: 35] — code fix
- `web/src/app.css:1182-1193` — More panel edge only 1.46:1, no shadow (as in v3). [severity: cosmetic] [domain: accessibility] [score: 30] — design call
- `web/src/app.css` — bar not hidden in print. (= VQA-4) [severity: cosmetic] [domain: design] [score: 30] — code fix

Motion: no findings.

## Changes Made

(Leave empty — this is an audit/review, not a fix pass.)

## Remaining Issues

- Code fixes before merge (score ≥ 80): the count source (`App.tsx:64-65`) and the source sheet under the bar (`app.css:379-390`).
- Design decision (small): keep or drop the top-line rule (`app.css:1095`); whether More's panel needs more edge than v3 gave it.
- Follow-up validation, absent here: axe light/dark and reduced-motion results from `web/e2e/phone-menu.spec.ts`; a dark-mode screenshot set at 390x844; a check with the source sheet open on a phone; an e2e assertion that the count equals the Waiting page's number.
- `latest.yaml` (skill step 7) was not written: this run was limited to the two report folders.

## Summary

The phone menu is a faithful, well-built take on v3: one landmark, a native disclosure with proper Escape and outside-tap handling, current state marked in three non-colour ways, strong contrast in both schemes, generous targets, end-of-page clearance with matching scroll padding, no motion, and the wide window untouched. The How you sound first view fits with its card and all three answers above the bar. Two issues should be fixed before it ships: the count in More and on the Waiting row shows a different number from the Waiting page, and the source side sheet now sits under the bar on a phone so its end can be hidden. Both are small code fixes, not redesigns. Focus loss after choosing a row in More is the next thing worth fixing.

## Verdict

needs_revision
