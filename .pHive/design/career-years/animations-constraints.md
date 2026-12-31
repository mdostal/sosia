# "What you worked with" and the trays: motion constraints

Builds on `accessibility-constraints.md` ("A" and its number) and `../career-marks/animations-constraints.md`; the box, outline and marks are settled there. **Decide** marks a choice for the designer.

**Verdict: no new moment is needed.** Every movement here is one `motion.yaml` already has. Three of its entries need one more line, below. Motion helps in three places: the outline that names the job, the source that comes from the right, and the ribbons opening around the picked moment. The rest is a short fade.

| Moment | Entry | What is seen |
| --- | --- | --- |
| group after the first paper was read | `page-change` | coming back from Add, it is simply there |
| All 34 technologies; ten more names; a tray; Show all 43 | `row-open` | only the new part fades in, 160 ms |
| search in a tray | none | the list changes at once |
| bar pressed, source panel | `source-open` | the panel comes 28 px from the right, 420 ms |
| pointing at a bar, job outline | `explain` | outline at once, box after 120 ms of rest |
| Years, Months, Days | `timeline-zoom` | ribbons stretch, the new bars fade |
| Earlier, Later, Chart, List | `timeline-step` | the new bars fade |
| group loading; error; Try again | `mo-appear`, as `row-open`; `error` | words, then rows |

## The group arrives
1. **After reading a paper:** no "new" effect, no bars drawn one by one, no count rolling. If a later build adds rows while the timeline is open, the new rows fade once (`mo-appear`), all together.
2. **Loading alone:** the chart stands and works. Words come after 240 ms, `mo-appear`. No mark of two halves (`model-wait`): no model is asked. No spinner, grey rows or shimmer.
3. **Rows come in:** one fade for the whole group, 160 ms, no stagger. If the group is ready together with the chart, it has no fade of its own: the chart's covers it.
4. What stands below is at its new place at once. A theme or dot with focus stays at the same height on the screen (A31). Set the scroll in the same frame, never smoothly. Test in Safari as well.

## Opening more
5. **All 34 technologies:** the other 22 fade in together under the button (A11). The first 12 and the button move 0 px. Closing: gone at once.
6. **Ten at a time:** only the new ten fade; those already there do not play again.
7. **The focus ring never fades (`never_moves`).** Focus goes to the first new item (A34, A37), so put `mo-appear` on the text inside each new item, not on the item or list. The ring is at full strength in its first frame.
8. **A tray:** the arrow turns at once, the content fades. A tray that was already open does not play again on a redraw, a resize or a zoom.
9. **Name trap:** `show-all` in `motion.yaml` is for voice cards. "Show all 43" is `row-open`.
10. **Search:** no fade per letter; it would flicker. "Nothing here by that name" is there at once too. While the field is filled, the list keeps the height it had, so the field stays under the eyes. When it is emptied, that height goes at once.

## Bars and the source panel
11. **A bar does not shrink when pressed.** `mo-press` goes to 0.97: a bar 600 px long would lose 9 px at each end and show wrong years. Leave `mo-press` off bars. Pointing turns the bar's line to `ink` at once, as in brief A. Names and other buttons keep `mo-press`.
12. **Pressed:** its outline is there at once and stays while the panel is open. So does the outline of its job (`explain`). Both go at once on Close.
13. The jobs are SVG today. Their outline is a second shape on top, 2 px, shown or not. No transition on `stroke`.
14. **No line of years in this slice.** If the job is scrolled out of view, do not scroll to it; the words name it.
15. **Found, Decide: the chart jumps when a source opens.** From 1100 px `main:has(.source)` in `web/src/app.css` makes room for the panel, so by the CSS the chart goes from about 930 to 780 px at 1440, and at 1100 it falls under its 720 px and starts to slide sideways. The pressed bar jumps while the panel comes. `source-open` says that nothing beside it moves. Best: on the timeline the panel lies over the page and the chart keeps its size. The cost: it covers the newest years until Close (about 125 px of the chart at 1440, far more at 1100). If room is made instead, it happens at once, never as a slide.
16. **Found: a second bar pressed while the panel is open.** The panel stays and does not slide again; only its words change. But today focus moves to the title only the first time. It must move at each press.
17. The panel comes from the right at 1440. On a phone it is the same panel. Opening under the row belongs to the drawn timeline (slice 2), with `years-from`.

## Years, Months, Days
18. **Bars of this group fade in at their new place** (`mo-appear`, 160 ms), one fade for all. They never stretch: the years would be false on the way, and outlines and thick starts would bend. Only the ribbons stretch, 600 ms.
19. Names that stay do not fade. Names that go are gone at once; the line "29 have no use on file in 2016" is there at once.
20. **Found: today's job bars do not fade.** They jump, though `timeline-zoom` says they fade. Give both groups the same fade, or one half of the chart jumps while the other fades.
21. **Found: Earlier and Later play the last zoom again.** After Years to Months, each step stretches the ribbons for 600 ms, since the zoom class stays on and the group is made anew. Chart, List, Chart does it too. `timeline-step` allows only a fade: clear the class once it has played.
22. If bars are made anew to play the fade, Close must find its bar by link, not by the old element; else focus is lost. A bar that is gone: A23.
23. With two SVGs (A1), the ribbons, the picked dot and its line all stay in the lower one. The line never runs through the new rows.
24. A year row that sticks to the top has no movement or fading shadow of its own.

## Error and Try again
25. The message fades in where the rows would be (`error`). No shaking. The chart does not move or fade.
26. Try again: `aria-disabled` at once; "Trying again" after 240 ms, so a quick answer does not flash. The message stays until the result is there.
27. Worked: the message goes at once and the rows come as in point 3. Failed: the message does not fade again; it is only said again (A32).

## Less motion
28. The same classes do it: every fade is 120 ms, the panel fades in place, the ribbons fade and do not stretch. Points 7, 10 and 12 are the same.
29. The 240 ms wait and the 120 ms rest stay: they are not motion.
30. Draw one picture with `?motion=reduce`: group open, a tray open, a source open. Its last frame is the same as with full motion.

## Lines to add to `motion.yaml`
Under `row-open`, `source-open` and `timeline-zoom`, after `build`. No change to `motion.css`.
```yaml
    # row-open
    in_what_you_worked_with: "All 34 technologies, ten more names, and Show all in a tray are this too, not show-all. Only the new ones fade. Where focus goes to a new one, the class is on its text, so the focus ring is there at once (career-years)."
    # source-open
    on_todays_timeline: "Until the drawn timeline is built, a bar in What you worked with opens the panel from the right, as above. The chart keeps its size. A second bar changes the words; the panel does not come again (career-years)."
    # timeline-zoom
    in_what_you_worked_with: "Its bars fade in at their new place with mo-appear, all at once, like the bars of the jobs. Never stretched: on the way they would show wrong years (career-years)."
```

## To test
31. Nothing in the group runs longer than 160 ms; only the panel (420) and the ribbons (600) do. No class on a bar changes `transform`.
32. Press All 34, Months, Later, Try again: the pressed button stays under the pointer, 0 px.
33. During any fade, the next Tab, click or key works.
34. Open a source at 1100 and 1440: the pressed bar has the same place before and after (if point 15 is taken as advised).
