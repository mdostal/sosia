# Waiting: rows and keys (PANT-4398)

Source: the accepted `app-look` drawing `8-waiting.html` and its tokens. Found by the judges in PANT-3877 pass 3 (cohorts 2 and 5): Waiting is one tall card per item (about 2900 px at 1440 and 3100 px at 390 for 11 items), with no keyboard triage. Run as `/plugin-hive:design` inline (sequential mode, no Frame0 here, so the wireframe is text: `wireframe.txt`). Constraint pass off.

## Not in this design: one yes for many

The ticket also asks for "Yes to all ready". ap-23 says *DO NOT offer a button that says yes to everything*, and `web/e2e/waiting.spec.ts` checks that no such button exists. That rule came from the owner. Whether a confirmed yes to several breaks it is the owner's decision, so it is not drawn here and goes to its own ticket.

## Layout

- **One line above the list:** a two-way switch, *Cards* and *Rows* (`role="group"` named "Show as", two buttons with `aria-pressed`). Cards is the drawing as it is. The choice is kept on this computer (`localStorage`, `sosia.waiting.view`).
- **The keys, written out:** one line under the switch, in `--soft` at `--text-sm`: "Keys: J and K move · Y yes · N no · C change it first · U take it back". Each key is a `kbd` with a `--line` outline. Not shown on a mirror, which has no buttons.
- **Rows:** the same items in the same order, with less around them.
  - No card box: a row is a `--line` rule under it, `--space-2` up and down, instead of a bordered card with `--space-4` padding and a gap.
  - Line one: the name (`h2` at `--text-base`, bold), then the meta in `--soft` on the same line where it fits ("Suggested · skill · 3 Dec").
  - Line two: the words it was read from, in full, wrapping (ap-23 keeps the passage beside the suggestion; ap-34 allows no cut-off text). "Where it comes from" stays.
  - The buttons stand at the right end of the row when wide, under the words on a phone (760 px or less).
  - "Nothing is true until you say so." is said once above the list, not on every row.
  - A dispute keeps its two sides side by side; that is the decision itself.
- **The buttons in both views** carry their key: a small `kbd` after the word ("Yes Y"), hidden from screen readers (`aria-hidden`); the key is in `aria-keyshortcuts`, so the button's name stays "Yes".

## Interactions

- The keys work while the focus is inside the list, never elsewhere (WCAG 2.1.4: a one-key shortcut that is active only on focus). They do nothing while typing in "Change it first", or with Ctrl, Alt or Meta held.
- **J** or **↓** goes to the next item, **K** or **↑** to the one before. The focus lands on the item's first button, or on the item itself when it has none.
- **Y** says yes, **N** no, **C** opens "Change it first", **U** takes a yes back: on the item the focus is in, only when that item has that button. A dispute has no Y or N: the owner picks a side with Tab and Enter.
- After a yes or a no the focus goes on to the next item that waits, as it does now. When nothing waits it goes to the page title.
- The say-yes path is unchanged: the menu link to Waiting is still one step, and the Yes button is still the first button of each item.

## Accessibility

- The view switch is two real buttons with `aria-pressed`; the list keeps its name "Waiting for your yes".
- `aria-keyshortcuts` on every button that has a key; the written-out keys line is plain text, so it is read too.
- Every button stays at least 44 px (`--min-target`); `kbd` text is at least 13 px (`--text-xs`).
- Contrast: only existing tokens (`--ink`, `--soft`, `--line`, `--lift`), already checked in light and dark.

## Motion

None new. Decisions keep the existing `mo-appear`. `.pHive/brand/motion.yaml` is unchanged.
