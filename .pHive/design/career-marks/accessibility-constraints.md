# Accessibility constraints: career marks and the explanation box

Target: WCAG 2.1 AA, plus 2.2 AA where named. Ratios are computed from `brand-system.yaml`, light / dark, rounded down.

## The marks
1. Each state differs by shape or word, not colour (1.4.1). Alone, "Not yet" and "Which one?" are both `?`, and both "no" marks are `✕`. So alone they always have their words in the name, in the box and on the opened page, and the key explains each shape.
2. The half square can read as a half-ticked checkbox. Never put it where a tick box stands (job card, voice ticks). Draw square corners, no box-like button around it, and always a key.
3. Draw it 14 to 16 px inside a 16 px space, outline 1.5 to 2 px, right half solid to the middle. It does not mirror, turn or animate. It must still be square and half at 200% text (size it in `em`).
4. Draw it as SVG in `currentColor` (or with borders), never as a background gradient: forced colours and printing drop backgrounds, and it would turn into an empty square.
5. Held alone has no drawn shape yet. The brief asks for one. Make it dashed and clearly not a square (a short wide dashed pill), so it is not taken for the half square. Test all marks side by side in grey, at 16 px, light and dark.
6. "Says no" and "You said no" are ink on `lift` with `edge`. Today's `.mark.no` is the error colour (`stopped`), so this needs its own variant.
7. A mark is text, not a control: no hover-only meaning, no `title`, no target of its own. If one is ever pressable, it follows point 25.

## Naming (1.1.1, 4.1.2, 2.5.3)
8. Pill: the shape is `aria-hidden`; the word names it. "Taken in" carries hidden " automatically", so the visible words begin the spoken ones.
9. Square alone, not in a control: `role="img"`, name "Taken in automatically". Same for `?` ("Not yet" or "Which one?") and `✕` ("Says no" / "You said no"). On opened pages every line's square is named, not only the head.
10. Square alone inside or before a bar: the mark's words are part of that button's name, once per row, and the drawing is hidden. Never a second image read beside the button.

## The box: pattern
11. It is a tooltip, not a dialog: `role="tooltip"`, tied to the bar by `aria-describedby`. Nothing in it can be pressed or focused. No links, no "more". Anything to press belongs on the opened page. It never takes focus.
12. Nobody hears things twice. The button's name is what is drawn: name, years, where they come from ("Orderbase, 2009 to 2012, from your time at …"). The description holds only what the name lacks: how sure, and the number of sources.
13. Line 4 ("Press: where it is written") is visible only. `aria-expanded` already says it can be opened. While the page is open it reads "Press: close".
14. So the box is not one blob wired whole to `aria-describedby`. Keep the description in the page at all times (hidden), and keep the floating box out of reading order, so it is not read again while browsing.
15. The bar is a real `button` with `aria-expanded` and `aria-controls`; Enter and Space open and close. One page at a time, so all other bars say closed. Focus goes to the page title; Close returns it to the bar.

## The box: behaviour (1.4.13)
16. Dismissible: Escape hides it without moving pointer or focus, also when it came by pointing and focus is elsewhere. It stays hidden until pointer or focus leaves that bar and comes back.
17. Hoverable: the pointer can cross from bar to box. No gap, or an unseen bridge, and a short grace before closing. "Gone at once" means no fade out, not gone while the pointer is on its way.
18. Persistent: it stays until pointer and focus have left, or Escape. No time limit. One box at a time; the newest point or focus wins.
19. Escape closes one thing per press, in this order: box, paper panel from the right, unfolded source, page. The box handler stops the key there. Today's `SourcePanel` listens on the whole document and closes on any Escape: it must ignore a handled one.
20. Focus put back on the bar by the program (after Escape or Close) does not raise the box. Else it covers the chart and takes the next Escape.
21. A press closes the box as the page opens. Touch never raises it: one tap opens the page, no long press. The page's first lines say all four things.

## Placing and reading
22. Below if there is room, else above; slide sideways to stay 8 px inside the window at all four edges and under the fixed year row. Never over its own bar, the focused control or the year row's labels needed to read it (2.4.11). Draw all corners.
23. Width at most `min(20rem, 100vw - 16px)`; height free. At 200% text and with 1.4.12 spacing (line 1.5, paragraph 2x, letters .12em, words .16em) it wraps, grows and flips; nothing cut, no ellipsis, no scrolling inside. Check 320 px and a long employer name.
24. Text at least 13 px, in this order: name, when and from what, how sure, what a press does. `ink` on `lift`; `soft` for line 4 only if wanted (7.26 / 7.56).

## Targets and keys
25. Bars, points and dots: 44 px on a phone; on a wide window at least 24 x 24 (2.5.8, owner's limit), for the thin project bar and the 16 px diamond too. The visible shape may stay small.
26. Dots closer than 24 px are one target; arrows step through. The box follows the chosen moment, and each step is heard: "2 of 5, …", once, by a changed name or one polite line.
27. Tab goes row by row. Pointing and focus give the same words and the same thicker job outline (2.1.1). The ring is the shared 3 px ink, apart from that outline, so focus, "open" and "years from here" do not look alike.

## Contrast
| Half square in `twin_text` on | Light | Dark | Needs 3 |
| --- | --- | --- | --- |
| `paper` | 8.10 | 10.34 | pass |
| `lift` | 8.89 | 9.11 | pass |
| `twin_field` | 6.94 | 8.10 | pass |
| `you_pale` | 7.72 | 7.84 | pass |

Outline, solid half and open half all use these pairs (the open half shows the ground).

| Other pair | Light | Dark | Use |
| --- | --- | --- | --- |
| `twin_text` on `twin` | 1.00 | 3.68 | **fails light** |
| `on_twin` on `twin` | 8.46 | 6.06 | square beside a note number in chat |
| `twin_text` on `you` | 5.11 | 1.05 | **fails dark** |
| `ink` on `you_pale` | 14.36 | 11.52 | Not yet, Which one? |
| `soft` on `paper` / `lift` | 6.62 / 7.26 | 8.58 / 7.56 | Held |
| `ink` on `lift` | 16.54 | 13.38 | box text, the two "no" pills |
| `edge` on `paper` / `lift` / `twin_field` | 3.95 / 4.33 / 3.38 | 5.12 / 4.51 / 4.01 | box and "no" outlines |
| `lift` on `paper` | 1.09 | 1.13 | box edge invisible alone |

28. On a twin fill (chat) draw the square in `on_twin`; never on a mustard fill in `twin_text`.
29. The box gets a 1 px `edge` outline; a shadow is not enough. The pale fills of pills (1.0 to 1.3 on the page) are never the only sign.

## Forced colours and movement
30. Box, pills and job outline keep real borders (`CanvasText`); the thicker outline differs by width. Square, `?`, `✕` and the `years-from` line use `CanvasText`. No `forced-color-adjust: none` on the marks.
31. `explain`: opacity only, 0 px, 160 ms in (120 ms with less motion), gone at once. Escape and focus do not wait for it.
32. `years-from`: decoration, `aria-hidden`; the words carry the meaning. With less motion (computer setting and `data-motion="reduce"`) the line is whole and fades in, 120 ms. It never delays the page or focus, plays once, only after a press (2.3.3 in spirit).

## Structure
33. Draw the key as a list of shape plus words, in text. Rows are lists with the employer or group as heading; marks never replace a heading or a word in a table column ("Your yes: Not yet, taken in automatically").
