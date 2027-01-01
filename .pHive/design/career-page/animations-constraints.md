# Animation constraints: one opened page with its margin

Builds on `accessibility-constraints.md` ("A" and its number), `../career-marks/animations-constraints.md` ("M") and `../career-years/animations-constraints.md`. A design-level pass: no browser was used.

**Verdict: no new entry in `motion.yaml`, and no change to it or to `motion.css`.** Every movement here has an entry. What is special to this page (one edge to many sources, no new drawing from line to line, forced colours) is how `claim-link` is built; a second entry would say the same twice. It belongs in the page's own CSS and script.

| Moment | Entry | What is seen |
| --- | --- | --- |
| pointing at or focus on a line, number or source | `claim-link` | tint, thicker line, maroon edge, 160 ms |
| page opens; a source unfolds; All 14, All 11, "+4" | `row-open` | only the new part fades in, 160 ms |
| Open the paper | `source-open` | 28 px from the right, 420 ms; exact words marked 180 ms later |
| another name; Back | `page-change` | the content fades in, 160 ms; the frame stays |
| press on a technology | `years-from` | the ink line, 420 ms, while the page fades in |
| loading words; error; saved | `mo-appear`; `error`; `note-saved` | words fade in, 160 ms |
| the owner's yes on the job card | `waiting-yes` | once, where the answer buttons were |

## The edge (`claim-link`, two columns)
1. At rest the edge MUST be one straight 1 px line, as high as the claims and sources. It never moves or bends. The lit part (`mo-tie`, 3 px) lies on top of it, centred.
2. Lit parts, all in the same frame, no stagger: the line's tint and its 3 px bottom line, the numbers that count, the edge, the sources. The bottom line MUST reach the edge, so the eye goes along it, then up or down.
3. `mo-claim` goes on the row (claim to numbers), not on the words and not around nested parts. At rest its maroon line is 0 px high: 43 maroon lines would be noise and look like links.
4. **One line with three sources: one edge, not three.** It runs from the line to the farthest source above and the farthest below. A source it passes that does not count stays unlit. A lit source's tint touches the edge; an unlit one keeps its gap. So a source box stands 6 px from the edge (the spread of `mo-noted`), and 12 px or more from the next box.
5. The edge MUST be drawn from where the pointer or focus is: at most two `mo-tie` pieces, one down and one up (`is-up`), meeting at the row's bottom line without overlap. From a source it starts at its button and runs to the farthest lines that rest on it.
6. **One number:** its line stays lit, but only that number, its source and the edge between them. Nothing for the other numbers.
7. **From line to line:** only the first edge is drawn. While one is lit, or up to 120 ms after, the next is whole at its new place at once (no transition for that frame). It never slides. Rows touch, so the edge does not blink between them.
8. **Leaving:** the transitions run back, 160 ms, and can turn round halfway. Nothing waits for them.
9. **No wait before the first.** It adds no words and covers nothing, so it needs no 120 ms rest as `explain` does.
10. **Pointer and focus disagree:** the last one used decides. A pointer that lies still while the page changes or scrolls under it does not light anything new.
11. **Source out of view:** the edge goes to its true place and the window cuts it. No scrolling, no arrow. Closed under "All 11": the edge ends at that button, which is lit like a source.
12. Measure when shown, and again in the same frame after unfolding, "+4", All 11, a new width or text size, and on scroll if the margin is sticky. A measured change is set at once, never drawn again.
13. The margin SHOULD be sticky where A50 allows it: with 130 lines the sources stay beside the claims. If unfolding makes it too tall, it stops being sticky in that same frame, with the opened source in view. The claims move 0 px.
14. A line with no source (own word, waiting) MUST NOT draw an edge. A source that says no uses the same edge and time; its cross and words say no. Held: nothing lights.
15. **One column: no edge** (`claim-link` says so). Focus or a mouse lights the row only. The unfolded words carry a standing 3 px maroon left border, so proof hangs on the same line there too. It fades in with them and is not drawn.
16. **Forced colours: `mo-tie` alone is not enough.** It is a background, which becomes `Canvas` and vanishes. Give it a real border (CSS below). Rows and sources keep a border's room at rest, set to `Canvas` in forced colours: a `transparent` border would show on every line.

## A source unfolds (`row-open`)
17. Only its words fade in. Its button, number and arrow do not; the arrow turns at once. The words are already marked: `mo-exact` belongs to the paper.
18. The entries below are at their new place in the first frame. The one open before closes at once in that frame. The pressed number or entry stays under the pointer, 0 px (correct the scroll in the same frame, A29).
19. Two columns: the claims MUST NOT move when the margin gets taller. If the entry must be brought into view, scroll at once and only as far as needed. SHOULD keep the pressed line in view too.
20. One column: the lines below move at once; the line and its numbers stay.

## Open the paper (`source-open`)
21. It lies over the page. The page, margin and chart MUST keep their size at every width, 1100 px too (today's `main:has(.source)` makes room: do not carry that over).
22. `mo-exact` starts when the words are there, not before. If the paper is slow, its frame and name come at once and point 35 holds inside it.
23. A second paper while one is open: the words change and are marked again; the panel does not come again. Closing: gone at once, its backdrop too.
24. On a phone it is the same: 28 px, not a full-width slide. A backdrop fades, 160 ms.

## The page opens, another name, Back
25. **The frame (outline, ground, Close) is there at once.** `mo-appear` goes on the text inside the title and on the blocks, never on the `section` or the focused title: a fading parent makes the focus ring fade.
26. The pressed bar stays at the same height on the screen, also when a page above it closes. Correct the scroll first, then measure for `years-from`.
27. **Another name:** the row, its bar, the frame, Close and the page's top edge stay. Old content is gone at once; title and blocks fade in together. Nothing comes from the side, forward or back.
28. **Height:** until the new content is there, the content area keeps its old height; then it takes the new one at once. So the rows below move once, not twice.
29. **Back:** the same fade. Scroll place, "All 14" and "+4" are there in the first frame (A33) and do not play. No edge is drawn by the focus that comes back; it is lit whole.

## `years-from` with the page
30. Same frame, no chain (M10): the page fades 160 ms, the line is drawn 420 ms. Use `drawYears(..., { play: true })` only for the press.
31. Focus on the title uses `preventScroll`. If the title is out of view, scroll at once, then measure. If the job's bar is then out of view: no line.
32. The line ends at the technology's bar and MUST NOT enter the page. It is 2 px ink; the edge is 3 px maroon. Only one of them is drawn at a time: opening a page lights no line.
33. Another name, Close or Escape on the page: line gone at once. The outline goes to the new page's job, at once. Back: whole or left out, never drawn.

## All 14, All 11, "+4"
34. Only the new entries fade, in one wrapper, no stagger. Button and earlier entries move 0 px. Closing is at once. "+4": the first number stands where the button was; the fade is on the digits, so the ring is there at once.

## Loading and error
35. Title, Back and Close at once. After 240 ms "Reading where it is written" fades in where the content will be. No spinner, grey lines, shimmer or `model-wait`. Ready sooner: the words never show and the page has one fade.
36. Error: the message fades in once, where the content would be. No shaking. Try again: `aria-disabled` at once, "Trying again" after 240 ms, same button width. Failed again: no second fade, only said again.
37. If only one source fails, only that source changes; the edge to it still works.

## The job card (F)
38. A tick is there at once, on and off. No `mo-tick`, no tint of its own, no counts that roll. "Tick all" changes all in one frame.
39. The yes plays `waiting-yes` once for the card, never per line. Marks taken in automatically never move (M20). Not saved: the ticks stay as the owner set them, with `note-saved`'s alert.
40. 130 lines: "All 43" fades 31 lines as one wrapper. No fade on scrolling, no `will-change` on rows. Lighting reads only the first and last row it needs. Jump links scroll at once.
41. A fixed bar of answers does not slide in, hide on scroll or fade.

## What MUST NOT move
42. Claims, numbers and ticks under the pointer; the pressed bar; the chart; Close and Back; the focus ring; marks, conflict, waiting and held; the resting edge. No conflict or "says no" plays to be noticed.

## Less motion
43. The same classes do it: the edge is whole and fades in 120 ms, words fade 120 ms, the paper fades in place with its words marked, the years line fades. Points 7, 12 and 18 are the same. The 240 ms wait stays: it is not motion.
44. The last frame MUST be the same as with full motion.

## CSS for the page (names are proposals; loaded after `motion.css`)
```css
:where(.pg-row).mo-claim { background-size: 100% 0; } /* rest; hover and is-linked still win */
.pg-row, .pg-src { border: 2px solid transparent; }
.pg-tie { width: 0; background: none; border-left: 3px solid var(--source); } /* with .mo-tie */
.pg-tie.is-moved { transition: none; } /* from line to line; take it off in the next frame */
@media (forced-colors: active) {
  .pg-row, .pg-src { border-color: Canvas; }
  .pg-edge { border-color: CanvasText; }
  .pg-row.is-linked, .pg-src.is-linked, .pg-tie { border-color: Highlight; }
}
```
## To test
45. Line with sources 1, 3 and 4: one unbroken edge, source 2 unlit. Sweep ten lines: one drawing. At 80 ms the first edge is part drawn (full) or whole and faint (less).
46. Unfold source 1 with source 4 lit: the edge's end is right in the next frame. Pressed thing and claims: 0 px.
47. During every fade the next Tab, click or key works, and the focus ring is at full strength in its first frame.
48. Forced colours: at rest no line is boxed; lit, the row, edge and source are.
