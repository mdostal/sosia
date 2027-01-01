# Accessibility constraints — Career record (Brief G)

*Standard:* WCAG 2.2 AA across light, dark, `200%` text, WCAG 1.4.12 wide text spacing, `320 px` to `1440 px` widths, and Windows High Contrast (`forced-colors: active`).
*Verification:* `source/measure.mjs` (34/34 contrast pairs pass; 100% tokens from `web/src/tokens.css`) and `source/shoot.mjs` (`axe-core` WCAG 2.1/2.2 AA, 230/230 checks pass).

## Semantics & ARIA
- **Record tabs:** `role="tablist"` (`aria-label="Show"`) with `role="tab"`, `aria-selected`, `aria-controls`, roving `tabindex` (`0` on selected, `-1` on unselected), and matching `role="tabpanel"` with `aria-labelledby`.
- **Filters:** `role="group"` (`aria-label="Filter <tab>"`) containing native `<button aria-pressed="true|false">` toggle chips (`Only not yet`, `Only taken in automatically`, `One source so far`).
- **Tables (`>= 1100 px`):** Native `<table>` with `<thead>`, `<th scope="col">`, and `<th scope="row">` containing the row opener `<button aria-expanded="true|false">`. Active row carries `aria-current="true"`. Distinct source counts include visually hidden units (`<span class="vh"> distinct sources</span>`).
- **Certificate giver groups (`>= 3`):** Collapsible `<button aria-expanded="true|false">` spanning the table or heading the block group.
- **Stacked blocks (`< 1100 px` and `<= 50rem` container):** `<article class="rec-block">` with `<dl>` term/value pairs and `<button aria-expanded="true|false">`.
- **Copy banner & error alerts:** Copy banner uses `role="note"` once at the top of Record. Read failures use `role="alert"` (`Could not be read`, `Try again`). Dynamic state updates (tab switch, filter toggle, `Show more`, open/close, `Add it`) announce via a single polite status region (`role="status"`, `aria-live="polite"`).

## Keyboard & focus management
- **Tabs:** `ArrowLeft` / `ArrowRight` / `Home` / `End` switch Record tabs and focus the newly selected tab.
- **Opening a piece:** Clicking or activating a row/block button mounts the Brief E opened page and moves focus to its `<h2>` heading (`tabindex="-1"`).
- **Escape ladder:**
  1. Open paper drawer closes first (returning focus to `Open the paper`).
  2. Unfolded source quote closes next (returning focus to its source button).
  3. Followed nested page returns one level (returning focus to the link that opened it).
  4. Root opened piece closes and restores focus to its originating row/list/block button.
- **`Show N more`:** Appends remaining rows and moves focus to the first newly revealed row (row 51).
- **Visible focus:** Every interactive element maintains a visible `:focus-visible` ring (`>= 2 px` offset; `3 px solid Highlight` in `forced-colors: active`).

## Target sizes & reflow
- **Touch / narrow viewports (`< 1100 px`):** Every visible button, link, input, and select measures at least `44 × 44 px` (including tabs, filter chips, `Clear filter`, `Make it my own`, `Add it`, row/block buttons, giver group headers, and Brief E controls).
- **Desktop (`>= 1100 px`):** Every visible interactive target measures at least `24 × 24 px`; primary buttons, tabs, filters, inputs, and row openers remain `>= 44 px` tall.
- **Reflow & text spacing:** Zero horizontal scroll (`scrollWidth <= innerWidth`) and zero text clipping at `320 px`, `390 px`, `1100 px`, `1280 px`, `1440 px`, `200%` text size (via `@container rec (max-width: 50rem)`), and WCAG 1.4.12 text spacing (`line-height: 1.5`, `letter-spacing: 0.12em`, `word-spacing: 0.16em`, `margin-bottom: 2em`).

## Forced colours (`@media (forced-colors: active)`)
- `.rec-copy`, `.rec-tab`, `.rec-filter`, `.rec-block`, `.rec-state`, `.rec-err`, and `.rec-block-group-head` borders map explicitly to `CanvasText`.
- Active tab, active filter, selected split-list row, active table row bar, and opened block accent map explicitly to `Highlight`.
- `.rec-dia` (certificate ran-out open diamond) maps border to `CanvasText`.
- `.rec-err` and `.rec-err-head` reset to `Canvas` / `CanvasText`.
- `<mark>` highlights inside Brief E quotes and the paper drawer map to `background: Canvas; color: CanvasText; text-decoration-color: CanvasText`.
- `:focus-visible` forces `outline: 3px solid Highlight; outline-offset: 2px`.
