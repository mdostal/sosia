# Visual & Layout Constraints — Brief H (`career-forms`)

These constraints govern implementation of `rt-85`, `rt-86`, `rt-87`, `rt-93`, `rt-97`, `rt-99`, and `rt-103`.

## 1. Colour tokens (100% `web/src/tokens.css`, zero bespoke hexes)

All colours MUST reference CSS custom properties from `web/src/tokens.css`. Never introduce hex, `rgb()`, or `hsl()` literals.

| Token | Light value | Dark value | Usage in Brief H |
| --- | --- | --- | --- |
| `--paper` | `#f2f5f4` | `#111917` | Page ground, inactive group rail, Join comparison panels, disabled buttons, local-only notes |
| `--lift` | `#ffffff` | `#1b2522` | Settings cards, Home search strip, `.srcbox` forms, Judge card, active group rail item |
| `--ink` | `#16211d` | `#e8eeeb` | Primary text, headings, active borders, selected radio/reason rings |
| `--soft` | `#4b5a54` | `#a9b7b1` | Lead copy, field hints, timestamps, rail secondary text, disabled button label |
| `--line` | `#c5cfca` | `#35433e` | Internal row rules, card borders |
| `--edge` | `#6d7d76` | `#7d8d86` | Input borders, interactive card/form borders, progress bar track border |
| `--you` | `#f6bb35` | `#f2b632` | Owner primary action (`Save`, `Join`, `Right`, `Make it my own`) |
| `--on-you` | `#2b1d00` | `#2b1d00` | Text on `--you` buttons |
| `--you-pale` | `#fdeec8` | `#3b2c08` | Forgotten voice notice, untied badge, Judge `"Kept as you changed it."` box |
| `--twin` | `#0d5257` | `#20696c` | Twin action buttons (`Get it`, `Go on`, `Open it`, `Next card`) |
| `--on-twin` | `#f3fbfa` | `#f3fbfa` | Text on `--twin` buttons |
| `--twin-field` | `#d6e7e4` | `#17302f` | Taken-in-automatically badge, checking/building badges |
| `--twin-text` | `#0d5257` | `#8ad2cb` | Progress bar fill (`.cf-bar-fill`), links on `--lift`, `.srcbox` left accent border |
| `--source` | `#a0123c` | `#ff93ac` | Source paper links and quote left border on Judge cards |
| `--source-pale` | `#f7d9e1` | `#4a1c2b` | Expanded source quote background on Judge cards |
| `--done` | `#24633a` | `#92d5a3` | Verified / `In use` / `Ready` / `Careful` marks and done status text |
| `--done-pale` | `#dcecdf` | `#183322` | Done status box and verified mark ground |
| `--stopped` | `#963405` | `#ffab85` | Refused voice/base alerts, failed save/join alerts, inline field errors |
| `--stopped-pale` | `#fbe3d6` | `#43200f` | Alert box ground |

> **Progress bar rule:** Always paint `.cf-bar-fill` with `var(--twin-text)` (8.89:1 light / 9.11:1 dark on `--lift`), never `var(--twin)` (which drops below 3:1 against dark `--lift`).

## 2. Responsive & container-query layout

- **Settings desktop (`>= 1100px`):** `220px` left group rail (`.groups`) beside the active group content (`1fr`). Cards inside a group flow in two equal columns (`minmax(0, 1fr)`) whenever width permits (`>= 400px` per column), collapsing cleanly to 1 column under `@container cf (max-width: 44rem)` (including `1440px` at `200%` text size).
- **Settings phone (`<= 760px`):** Groups render as a top-level menu; opening a group renders only that group with `← Settings` back link at the top.
- **Join comparison (`.join-grid`):** Always two columns side by side on desktop (`repeat(2, minmax(0, 1fr))`), stacking to 1 column at `<= 760px` or `@container cf (max-width: 38rem)`.
- **Certificate date rows (`.cert-dates`):** Three columns (`Year`, `Month`, `Day`) on wide screens; single column at `<= 760px` or `@container cf (max-width: 38rem)`.
- **Judging (`.jg-wrap`):** Main hand column (`max-width: 620px`) beside `300px` right rail on desktop; stacks vertically below `1100px` or `@container cf (max-width: 48rem)`.
- **Zero vertical flex gaps on mobile:** Whenever any flex container switches to `flex-direction: column` at `<= 760px`, reset children to `flex: 0 0 auto; width: 100%` (never inherit a pixel `flex-basis` from desktop). Verified automatically by `source/shoot.mjs`.

## 3. Disabled primary actions

- In `Say where` (nothing preselected) and `These two are one` (kept name not yet chosen), `Save` and `Join` remain disabled until the required choice is made.
- Disabled buttons use `background: var(--paper); color: var(--soft); border: 1.5px dashed var(--edge);` — preserving AA readability (`6.62:1` light / `8.59:1` dark) while visually distinguishing disabled from active `--you` amber buttons.

## 4. Word & framing rules

- Use `"pass"` (never `"round"`) for automatic acceptance runs, and `"hand"` for judging cards. Never use `"round"` / `"rounds"` in visible UI text.
- Judging tally (`"18 of 20 right"`) must state that it measures automatic acceptance, never grade the owner, and never auto-change the automatic level.
- Copy of GigRadar shows **one** top banner (`"Make it my own"`), never repeated copy notices per card.
- Credential `Number` on `Type a certificate` is kept private and never echoed in lists, alerts, receipts, or logs.
