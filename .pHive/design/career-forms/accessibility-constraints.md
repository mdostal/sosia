# Accessibility Constraints — Brief H (`career-forms`)

Standard: **WCAG 2.2 Level AA**, verified across `320px`, `390px`, `1100px`, `1280px`, `1440px`, `200%` text size, WCAG 1.4.12 text spacing, `prefers-color-scheme: light | dark`, `prefers-reduced-motion: reduce`, and `forced-colors: active` (Windows High Contrast).

## 1. Keyboard navigation & focus management

- **Reading order:** Every interactive control is reachable by `Tab` / `Shift+Tab` in visual reading order; no positive `tabindex`.
- **Settings five groups (`settings.html`):**
  - Group rail links use `aria-current="page"` on the active group.
  - On phone (`<= 760px`), opening a group moves focus to the group `<h1>`; pressing `← Settings` returns focus to the previously opened group link.
  - Landing via any old address (`#who`, `#your-sides`, `#cards-shown`, `#who-may-see`, `#public-copy`, `#neighbours`, `#automatic`, `#back-up`, `#automatic-backups`, `#updates`, `#opening-again`, `#light-and-dark`) opens its group and moves focus to the section `<h2>` (`tabindex="-1"`).
- **Small forms (`forms.html`):**
  - Opening a form sets `aria-expanded="true"` on the opener and moves focus to the form `<h3>` (`tabindex="-1"`).
  - Saving moves focus to the receipt heading (`#sw-rcpt`, `#join-rcpt`, `#cert-rcpt`); pressing `Undo` moves focus to the undone receipt.
  - Validation errors keep all typed/chosen values, set `aria-invalid="true"` + `aria-describedby` on the offending input, and announce via `role="alert"`.
  - `Escape` closes one layer at a time and restores focus to the opener button.
- **Judging (`judge.html`):**
  - `#jg-card` is focusable (`tabindex="0"`) with `aria-labelledby` and `aria-describedby`.
  - Arrow keys (`→` Right, `←` Wrong, `↑` Not sure, `↓` Later) fire **only** when focus is inside `#jg-card` and outside `.jg-reasons`.
  - Inside `.jg-reasons` (`role="radiogroup"`), arrow keys move roving `tabindex` between the 6 optional reason radios (`role="radio"`, `aria-checked`) and **never** throw a card.
  - `Ctrl Z` / `Cmd Z` undoes the last rating and returns focus to `#jg-card`.
  - `Escape` closes expanded source quotes first; a second `Escape` closes the wrong/reasons box back to `#jg-card`.

## 2. Target sizes (WCAG 2.5.8 & mobile ergonomics)

- **Narrow / touch (`< 1100px`, including `390px` and `320px`):** Every visible button, link, input, tab, radio row, and reason chip is at least **`44 × 44 px`**.
- **Wide desktop (`>= 1100px`):** Primary controls and form inputs remain `>= 40–44 px`; compact inline links (`.lk`, `.lk.src`) are at least **`24 × 24 px`**.

## 3. Marks, colour, and Windows High Contrast (`forced-colors: active`)

- **Never colour alone:** Every state mark combines shape/icon + plain wording (`✓ In use`, `✓ Ready`, `✓ Careful`, `✗ Wrong file`, `! Not tied to any work`, `○ your own word`, `Taken in automatically`).
- **Progress bars:** Pair visual `.cf-bar-wrap` (`aria-hidden="true"`) with a visually hidden native `<progress value max aria-label>` inside `role="status"`.
- **Forced colours (`@media (forced-colors: active)`):**
  - All cards, banners, status boxes, alerts, forms, comparison panels, inputs, Judge cards, and reason chips enforce explicit `CanvasText` borders on `Canvas`.
  - Selected states (active group rail link, pressed option, checked Join name, checked Judge reason) use `Highlight` border.
  - Progress bar fill uses `background: Highlight; forced-color-adjust: none;`.
  - `<mark>` renders with `CanvasText` text and underline (`text-decoration-color: CanvasText`).
  - `:focus-visible` renders a `3px solid Highlight` outline with `2px` offset.

## 4. Privacy & error rules

- Failed saves and joins always state what happened, reassure that nothing changed, preserve user input/selection, and offer `Try again`.
- The certificate `Number` input has `autocomplete="off"`, explains it stays private on this computer, and is **never** echoed in error text, receipts, lists, or logs.
