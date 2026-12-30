# Phone menu (PANT-4307)

Source: the accepted voice-cards design, rendition 3 (`.pHive/design/voice-cards/v3.html`, its `@media (max-width: 760px)` rules, and `v3-phone.png`). No new rendition was drawn: the phone menu is taken from v3 as it stands and applied to every screen.

## Layout at 760 px or less

- **Top line:** the logo (44 px) and the name Sosia, nothing else. No menu links up there.
- **Bar at the bottom:** fixed, full width, 60 px high plus the safe area, on `--lift` with a `--line` top edge. Five places in v3's proportions (`1fr 1.15fr .95fr .95fr 1.2fr`): Talk, Timeline, Map, Add, More.
- **More** opens a panel above the bar, at the right, 240 px wide, rows 48 px high: Home, Record, Waiting, How you sound (only when there are cards), Settings. More and the Waiting row carry the count of what waits for the owner's yes (`--you` on `--on-you`, the same pill as v3's `.count`).
- **The current screen:** in the bar, ink, bold, a 3 px ink line on top. When the current screen is under More, More itself is marked the same way, and the row inside carries the pilcrow and bold, as in the side menu.
- **The end of a page** is kept clear of the bar: the frame keeps the bar's height free at the bottom, and `scroll-padding-bottom` keeps focused things above it.

## Wide window

Unchanged: the 168 px side menu with every screen.

## Accessibility

- One navigation landmark named Sosia in both widths (the side menu when wide, the bar on a phone); the phone's top line is a `header`.
- More is a native `details`/`summary` disclosure: Enter or Space opens it, Escape closes it and puts focus back on More, a tap outside or a choice closes it.
- `aria-current="page"` on the current link, inside More too; More says "now on <screen>" to a screen reader, and the count says "N waiting for your yes".
- Forced colours: the current line uses `Highlight`.

## Motion

None. More opens in place; nothing slides, with or without less motion asked for. No new movement, so `.pHive/brand/motion.yaml` is unchanged.
