## Work Report: Visual QA — phone-menu (PANT-4307)

Skill: plugin-hive `visual-qa` (followed by hand from `skills/visual-qa/SKILL.md`; persona `hive/agents/ui-designer.md`; prompt `hive/references/ui-prompts/visual-qa.md`). Dispatch: sequential, inline.

Gate: `.pHive/design/index.yaml` present; `.pHive/project-profile.yaml` present (its `tech_stack` lists only the MCP server stack, not React/Vite, so the web files were located by hand).

Scope: index entry `phone-menu` only.

- Brief: `.pHive/design/phone-menu/brief.md`
- Wireframe PNG: `.pHive/design/voice-cards/v3-phone.png` (1 of 1 available), plus the `@media(max-width:760px)` rules in `.pHive/design/voice-cards/v3.html:316-332`
- Implementation: `web/src/parts/Frame.tsx`, `web/src/App.tsx:59-70`, `web/src/app.css:1077-1129` (760 px block) and `web/src/app.css:1132-1227` (the phone's bar)
- Built screenshots, 390x844 light plus one wide: this folder (`light-*.png`, `light-*-more.png`, `voice-first-view.png`, `wide-home.png`). No dark screenshots were provided.

## Findings

Matches (checked against brief and v3):

- Top line is logo (44 px, `app.css:1105-1108`) and name only; no links up there (`Frame.tsx:81-84`). Seen on all 13 phone shots.
- Bar: fixed, full width, 60 px items on `--lift` with a `--line` top edge, columns `1fr 1.15fr .95fr .95fr 1.2fr` (`app.css:1141-1165`), identical to `v3.html:328-329`. Safe-area padding added as the brief asks.
- Order Talk, Timeline, Map, Add, More (`Frame.tsx:28`). More panel at right, above the bar, 240 px wide, 48 px rows (`app.css:1182-1203`); rows Home, Record, Waiting, How you sound, Settings (`light-home-more.png`).
- Count pill on More and on the Waiting row is v3's `.count` token for token (`app.css:1209-1219` vs `v3.html:213`).
- Current screen: ink, bold, 3 px ink top line in the bar (`app.css:1171-1176`; `light-talk.png`, `light-timeline.png`, `light-map.png`, `light-add.png`); for screens under More, More is marked the same way and the row has pilcrow + bold (`light-waiting-more.png`, `light-how-you-sound-more.png`, `light-home-more.png`).
- End of page kept clear: frame padding `--bar-h` (`app.css:1115-1117`) and `scroll-padding-bottom` 74 px + safe area (`app.css:1137-1139`), same numbers as v3 (`v3.html:318`, `332`).
- How you sound first view: card, "Version 1 is me", Later and Neither all end above the bar top at y≈783 (`voice-first-view.png`, Neither ends ≈764).
- Wide window: the side-menu markup is unchanged apart from extracting `Brand` (`Frame.tsx:86-102` vs the pre-change file); `wide-home.png` shows the 168 px side menu with every screen.
- Forced colours: current line uses `Highlight` (`app.css:1221-1226`).

Discrepancies:

- VQA-1 `web/src/App.tsx:64-65` vs brief `phone-menu/brief.md` "Layout: More ... carry the count of what waits for the owner's yes" — the count is `facts - factsConfirmed` only, while the Waiting screen counts unconfirmed facts plus undecided suggestions (`web/src/screens/Waiting.tsx:149`). On the shots the Waiting row in More says **6** right under a page titled **"7 things wait for your yes"** (`light-waiting-more.png`). [severity: significant] [score: 85]
- VQA-2 `web/src/app.css:379-390` (`.source`, z-index 5) vs brief "The end of a page is kept clear of the bar" — the source side sheet ("Where it comes from", used on Home, Talk, Timeline, Record, Map, Waiting) is `position: fixed; top:0; bottom:0; width: min(440px,100vw)` under the bar (z-index 8, `app.css:1144`). On a phone it is full width and its bottom 61 px sit behind the bar; it has only 24 px bottom padding, so when its content scrolls, the last ~37 px of it can never come out from under the bar. Not covered by the e2e "end of page" check, which only measures `main *` (`web/e2e/phone-menu.spec.ts:67-72`). Not seen in a screenshot (none has the panel open); established from the CSS. [severity: significant] [score: 80]
- VQA-3 `web/src/app.css:1088-1096` vs `v3-phone.png` / `v3.html:319` — the top line keeps the old `.side` 1 px `--line` bottom border; v3's top line has none. Visible in every phone shot. [severity: cosmetic] [score: 45]
- VQA-4 `web/src/app.css` (no print rule) vs `v3.html:337` (`@media print{.bar,.side{display:none}}`) — the fixed bar would print over page content. Brief does not mention print. [severity: cosmetic] [score: 30]

## Changes Made

(Leave empty — this is a QA pass, not a fix pass.)

## Remaining Issues

- Brief ambiguity: "the count of what waits for the owner's yes" does not name its source. v3 shows one number (6) on More, on the Waiting row and in the drawing's Waiting screen; the build has two different numbers on screen at once. A decision is needed only on which source; either way the More/Waiting row count should equal the Waiting page's.
- Intentional deviations, accepted by the brief: More announces "now on <screen>" with visually hidden text and a `.here` class instead of v3's `aria-current` on the summary (brief, Accessibility); nav label "Sosia" instead of v3's "Menu"; safe-area padding added.
- v3-phone.png's How you sound card layout (Later beside the yes button, no Neither) predates the current card screen and is outside this entry's scope; only "fits in the first view" was checked.
- Dark mode: no dark screenshots in this folder, so dark fidelity is not visually verified here (absent evidence). The e2e spec runs light and dark (`phone-menu.spec.ts:45`), but its result was not available to this pass.

## Summary

The bar, the More panel, the count pill, the current-screen marking, the end-of-page clearance and the How you sound first view match the v3 760 px rules and the new brief closely, often value for value, and the wide window is unchanged. Two significant discrepancies remain: the count in More and on the Waiting row disagrees with the Waiting page (6 vs 7 on the shots), and the source side sheet sits under the bar on a phone, so its end can be covered. Neither is a missing component; both are fixable in a few lines.

Verdict: fidelity-acceptable

Discrepancies: 4 total (0 blocking, 2 significant, 2 cosmetic)
Stories checked: PANT-4307 (phone-menu)
Design briefs: 1
Wireframe PNGs: 1 / 1
