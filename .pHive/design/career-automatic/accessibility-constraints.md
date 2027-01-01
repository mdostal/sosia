# Accessibility constraints — Career automatic acceptance (Brief D)

*Standard:* WCAG 2.2 AA across light, dark, `200%` text, WCAG 1.4.12 wide text spacing, `320 px` to `1440 px` widths, and Windows High Contrast (`forced-colors: active`).
*Verification:* `source/measure.mjs` (33/33 contrast pairs pass) and `source/shoot.mjs` (`axe-core` WCAG 2.1/2.2 AA, 245/245 checks pass).

## Semantics & ARIA
- **Waiting tabs:** `role="tablist"` with `role="tab"`, `aria-selected`, `aria-controls`, roving `tabindex` (`0` on selected, `-1` on unselected), and matching `role="tabpanel"` with `aria-labelledby`.
  - `For you` badge includes visually hidden context (`", 6 waiting for your yes"`).
  - `Taken in automatically` tab carries no badge and no alert count.
- **Jobs list:**
  - Desktop (`>= 1100 px`): picked job uses `aria-current="true"`; clicking moves focus to the right-hand job heading (`tabindex="-1"`).
  - Narrow / few (`<= 1099 px`): job button uses `aria-expanded="true|false"`; `aria-label` reads `"<Name>, <N> lines, at least 2 sources each"`.
- **Settings switch (`#automatic`):**
  - On/off control uses `role="switch"`, `aria-checked="true|false"`, and `aria-labelledby`.
  - Careful / Wide choices use `role="radiogroup"` and `role="radio"` with `aria-checked` (`aria-disabled="true"` when switch is off).
- **Progress & live announcements:**
  - Long undo renders a native `<progress class="vh" max="1000" value="400">` alongside the visual bar (`aria-hidden="true"`).
  - Polite status region (`role="status"`, `aria-live="polite"`) announces undo, take-again, switch toggles, and pass/filter changes.
  - Failures (`undo-failed`, `settings-failed`) render inline `role="alert"` directly under the affected line or switch.

## Keyboard & focus management
- `ArrowLeft` / `ArrowRight` / `Home` / `End` switch between `For you` and `Taken in automatically`.
- `Escape` closes the open paper drawer (returning focus to the `Open the paper` button), closes an inline expanded job on narrow viewports (returning focus to that job button), and cancels an open `Undo all` inline ask (returning focus to `Undo all`).
- Clicking `Undo` on a line moves focus to that line's `Take it in again` button; clicking `Take it in again` returns focus to `Undo`.
- Clicking the Settings switch keeps focus on the switch button.
- Every interactive focus target shows a clear `:focus-visible` ring (`>= 2 px` offset, `3 px solid Highlight` in `forced-colors: active`).

## Target sizes & reflow
- Touch / narrow viewports (`< 1100 px`): every visible button and link measures at least `44 × 44 px` (including `Undo`, `Take it in again`, `Undo this job`, `Undo this pass`, `Settings`, `See what was taken in`, source links, and Home notice actions).
- Desktop (`>= 1100 px`): every visible button and link measures at least `24 × 24 px`; primary action buttons remain `44 px` tall.
- Zero horizontal scroll (`scrollWidth <= innerWidth`) and zero text clipping at `320 px`, `390 px`, `1100 px`, `1280 px`, `1440 px`, `200%` text size, and WCAG 1.4.12 text spacing.

## Forced colours (`@media (forced-colors: active)`)
- All panel, card, tab, alert, switch, pill, and progress borders explicitly map to `CanvasText` (active tab accent, selected job edge, active switch thumb, and progress bar fill map to `Highlight`).
- `<mark>` highlights inside unfolded quotes and the side paper drawer map to `background: Canvas; color: CanvasText; text-decoration-color: CanvasText` so highlighted words never vanish against system colours.
- Focus rings force `outline: 3px solid Highlight; outline-offset: 2px`.
