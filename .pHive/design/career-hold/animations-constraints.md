# Holding a paper, and the way back: motion constraints
Builds on `accessibility-constraints.md` here ("a11y" below). Marks do not move, less motion and `motion.css`: see `../career-marks/animations-constraints.md`, points 19 to 21. All movement here is `mo-appear`: opacity, 160 ms, 120 ms with less motion, 0 px. No new class, token or CSS is needed.

## Which moment, for each change

| Change | Moves | At once, no movement |
| --- | --- | --- |
| Hold, Let it go | `note-saved`: the status line only | pill, reason, button words, "goes / does not go to your Claude", count |
| Not saved | `error`, in the pressed row or under the control | button and pill back to what they were |
| Show 10 more | `row-open`: the new rows, all together | "20 of 40 shown" |
| Show a held paper's words | `row-open`: the words | the button's words; hiding them again |
| The look: count, bar, reasons, its end | nothing | everything |
| The report opens | `row-open`: what is under its heading | the heading |
| Asked once | `row-open`: the question and its sentence | Cancel and the second button |
| Cancel, Escape | nothing | the question is gone |
| Running | nothing | the line takes the buttons' place |
| Failed | `error`, where the running line stood | the running line is gone |
| Done: the closing page | nothing | the whole page |
| Update again: running, failed, done | nothing, `error`, nothing | as above |
| Nothing to go back to, another device, a copy of GigRadar, none held | nothing | plain text |

Opening the paper itself is today's `source-open`, and a pressed button is today's `controls`. Both stay as they are.

## Holding
1. **One fade per press.** After Hold or Let it go only the status line has `mo-appear`. If the paper stands in two lists, both rows change at once, with no fade.
2. **The status line's place is always on the page,** with its height kept, so nothing makes room. The `role="status"` element stays; only the words inside are new and get the class. The message stays until the next one; it does not fade out.
3. **The button keeps its box.** Its width fits the longest of "Hold this paper", "Holding…", "Let it go", "Letting go…". Its left, top, width and height are the same before, during and after a press (text size unchanged).
4. **A quick save does not flicker.** `aria-disabled` comes at once; "Holding…" only if saving takes more than 240 ms (`patience`). No spinner. While `aria-disabled`, a press does not shrink the button.
5. **What changes stands beside or below the button, not above it.** Where the row stacks (320 px, 200% text) the reason is above: it keeps at least the height it had when pressed. The space of "Read it for me" is kept, or it comes after the hold control (a11y 3).
6. **Let it go: the row stays,** as in a11y 12. Do not draw a11y 13: the next "Let it go" would slide under the pointer, and a second click would let go of the wrong paper.
7. **A paper held in Added lately must not push that list down.** Put the held list below Added lately. If it stands above, only its count changes, and the new row is there the next time the list is opened.
8. **Not saved** stands under the button in the same row. Only the rows below take a new place, at once. No shaking; the row does not flash.
9. **Holding an opened paper** takes its words away at once. The panel does not close or slide, and the control stays where it was pressed.

## Ten at a time
10. The ten rows fade in as one, with no stagger. The rows above do not move and the scroll position is the same before and after. No smooth scrolling: focus with `preventScroll`, and scroll only if the first new name is out of view.
11. **What lands under the pointer must be harmless.** "Show 10 more" goes down and the first new row takes its place. Put it on the side of the names, never in the column of "Let it go". Test: a double click on it changes no paper.

## The first look, 38 of 142
12. The number changes at once, at most once a second, with figures of equal width (`tabular-nums`). It does not roll.
13. The bar jumps to its new value: no transition, so not `mo-progress`. `<progress>` always has a `value`; without one, browsers draw an endless movement. No stripes, no shine.
14. New reasons fill their place with no fade: 142 fades would be a flicker. A paper found held is added at the end of an open list, never above what is being read. At the end the words change and the bar's space stays until the page is left.

## The way back
15. **The report and the question open under the button that opened them,** and that button stays (a11y 23). So a double click never reaches "Go back to before the update".
16. **Focus is never inside a fade.** The report's heading, Cancel, the first new row's name and "Try again" are outside the element with `mo-appear`, or the ring fades in with it. Test: at 0 ms the ring is whole.
17. **Running:** the line is there at once, since focus goes to it. It takes the height the question had, so nothing below jumps. No bar, no spinner, no `model-wait`, no repeating movement; the words say it lasts. Nothing is held back to look longer.
18. **The closing page** replaces the window at once. No join, tick or theme edge: it is not a meeting. Nothing plays after a restart or a redraw.

## Text for `motion.yaml`
19. Add one key at the end of each entry, as `on_the_timeline` does in `source-open`. Nothing else in the file changes; `ariadne.past_the_limit` needs no line (160 ms, 0 px).

Under `note-saved`:
```yaml
    on_holding: >-
      Also after Hold this paper and Let it go: "Held" or "Let go" with the paper's name fades in on the status line, whose
      place is always kept. The pill, the reason, the count and the button's words change at once. The button keeps its place
      and size, and the focus. The row stays in its list. Not saved is error (career-hold).
```
Under `row-open`:
```yaml
    on_holding: >-
      Also ten more held papers (as one, no stagger), a held paper's words, the way back's report, and its question asked in
      the page. Here the focus moves, except for a paper's words: to the first new name, the report's heading, Cancel. What
      gets the focus is there at once, outside the fade. What was pressed and all above it stay; only Show 10 more goes down,
      below the new rows. The page does not scroll by itself (career-hold).
```
Under `error`:
```yaml
    on_holding: >-
      Also a paper that could not be held or let go: under the button, in its row, and the button's old words are back at once.
      Also a way back or an Update again that failed: where the running line stood. It says what is unchanged. The first look,
      running and the closing page have no movement (career-hold).
```

## To test
20. In full and less motion, press every control once and list `document.getAnimations()`. Apart from the press and pointing of `controls` and today's `source-open`, only `mo-appear` may be there, and none during the look, while running or on the closing page. Compare the pressed button's box before and after (points 3, 5, 7).
