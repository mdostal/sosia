# Accessibility constraints: holding a paper, and the way back

Target: WCAG 2.1 AA, plus 2.2 AA where named. Ratios are computed from `web/src/tokens.css`, light / dark, rounded down. The marks, their names, the ring and forced colours: see `../career-marks/accessibility-constraints.md`, points 1, 5, 7, 8, 27 and 30. They hold here and are not repeated.

## The hold control
1. One real `button`. Its words change: "Hold this paper", then "Let it go". Never also `aria-pressed`: a changing name plus a pressed state says it twice, or the wrong way round (4.1.2).
2. In a list, the name carries the paper: "Hold this paper: timetable-notes.txt", "Let it go: timetable-notes.txt". The visible words come first (2.5.3). In the opened paper the panel must show the paper's name; its title today is only "Source".
3. Hold and Let it go are one control in one place, so the focus stays on it after the press. "Read it for me" goes away on a held paper: put it after the hold control, or keep its space, so the button does not move under the finger.
4. While saving, the button keeps its place and focus: `aria-disabled` and "Holding…" / "Letting go…", a second press does nothing. Not `disabled`, which drops the focus.
5. What holding does is written beside the control before the press, tied by `aria-describedby`; never in a tooltip. In a list say it once above the list, not in every row.
6. The result is said once, politely, by one `role="status"` line that is on the page from the start (`note-saved`): "Held: timetable-notes.txt. You held it." The pill and the reason in the row are plain text, not live (4.1.3).
7. The paper can stand in Added lately and in the held list at once. Both rows change; only the pressed one speaks and keeps the focus.

## The rows
8. Each list is a `ul` under a real heading, with the count in the heading's text: "Held papers, 40". Order in a row: name, state, reason, button. At 320 px and 200% text they stack; nothing is cut, long file names wrap (1.4.10).
9. Every state has its own words, not only a pill or a colour (1.4.1): "Not looked at yet", "Held" plus the reason, "Not sure" plus what the owner can do. "Free" needs words where the state matters.
10. "Goes to your Claude" / "Does not go to your Claude, held": both in full words, on each row, in the same place. Never only a tick, a grey row or a missing row. A held row keeps full-strength text; no opacity.
11. Not looked at yet: no "Read it for me", and a sentence why. Not a greyed button. The hold control still works there, if the story allows it; if not, say so in words.

## Let it go, in the held list
12. Preferred: the row stays where it is until the list is opened again. It says "Let go" and its button becomes "Hold this paper". The focus stays, a slip is put right at once, and the count falls to 39.
13. If the drawing takes the row away instead: focus to "Let it go" of the next row, else of the one before, else the list's heading (`tabindex="-1"`). Never to the page's top. The status line names the paper that went.
14. The last one let go: the "none held" sentence takes the list's place. With point 13, the heading stays and has the focus.

## Ten at a time
15. A button, "Show 10 more", with "10 of 40 shown" beside it. New rows come under the old ones; no loading by scrolling. Focus goes to the first new row's name (`tabindex="-1"`), so the reader starts there, not below the new rows.
16. After the last ten the button goes and "40 of 40 shown" stays; focus as in 15. If loading fails, the shown rows stay, the focus stays on the button, and the message stands beside it.

## The first look, 38 of 142
17. The number on the page may change often, but it is not in a live region. A separate polite line speaks at the start, at most once every 30 seconds while it changes, and at the end: "Sosia has looked at all 142 papers." Never every paper.
18. If a bar is drawn: `<progress>` with a name, the numbers in text beside it. Bar shape in `twin-text` (8.10 / 10.34 on `paper`), not `line` (1.45 / 1.72). No endless movement.
19. The end of the look does not move the focus, reorder the list under it or open anything (3.2). New reasons fill in place.

## The way back in Settings
20. The report is a heading, then a real list: one line per kind, number and word together ("3 yeses", "2 papers held since then"). Zero is written, not left out. Then what stays forgotten, what is kept aside, and the version. All before the button in reading order. Opening the report puts the focus on its heading.
21. The confirm is a **plain group in the page, not `alertdialog`**: it does not block the page, so do not claim it does. `role="group"`, `aria-labelledby` its question, `aria-describedby` one short sentence of what is lost. No trap, no veil. (`BackUp` uses `alertdialog` today without moving the focus: do not copy it.)
22. Cancel is first in the page's order and in sight, and gets the focus when the question opens. Second: "Go back to before the update", never just "Yes" or "OK". Both 44 px high, 8 px apart, also stacked at 320 px. An Enter still held down from opening must not press anything.
23. Cancel or Escape closes the question and puts the focus back on the button that opened it; "nothing changed" needs no alert. Escape works only while the focus is inside. The opening button must still be there.
24. Running, no cancel: both buttons go, the focus moves to one line with `tabindex="-1"`: "Going back. This cannot be stopped now. Keep Sosia open." Say before the press that it cannot be stopped. If it lasts, speak again at most every 30 seconds. No countdown, no spinner alone.
25. On another device: one plain sentence saying where it can be done. No greyed button, no alert. Nothing to go back to: the same, plain text.

## The closing page
26. A new page, not a dialog: one `main`, one `h1` ("Your twin is as it was before the update"), the window title changed to match (2.4.2; today it is always "Sosia"), `lang` kept. No menu, no skip link to nothing. Focus to the `h1` once, on arriving and after a restart; not again on a redraw.
27. Say the still state in words: the twin is safe, this version leaves it alone, then the steps in order (`ol`): close Sosia, install version 0.x. The version is text that can be selected. Do not draw dead buttons: "Update again" is the only control. Say beside it what it does. While it runs, as in 24; if it fails, as in 28; when done, focus to the `h1` of the page that opens. Another device: the same page, one line, no button.

## Failure, targets, colour
28. A failure stands where the result would be: `role="alert"`, a cross and a word, what happened, what is unchanged ("The paper is not held", "Your twin is as it is now"), then "Try again" with the paper's name in its name. The first button goes back to its old words. Focus stays on it if it is there; if it went (24), focus to "Try again". Trying again clears the message first, so the same words are heard again. After a failed way back, "Try again" opens the question again, not the swap.
29. Buttons at least 44 x 44 px, at every width: these are not bars, the 24 px limit is not for them. "Let it go" as a text link (`.lk`) has the height; check the width, and 8 px between neighbours. Escape in the opened paper closes one thing per press (career-marks 19). In a copy of GigRadar: no hold button; one sentence why, readable without focus.
30. Measured pairs, all enough (text 4.5, shapes 3):

| Pair | on `paper` | on `lift` | Use |
| --- | --- | --- | --- |
| `ink` | 15.08 / 15.19 | 16.54 / 13.38 | text, buttons, way back, closing page |
| `soft` | 6.62 / 8.58 | 7.26 / 7.56 | Held pill and its dashes, reasons |
| `edge` | 3.95 / 5.12 | 4.33 / 4.51 | button and confirm outlines |
| `stopped` | 6.86 / 9.71 | 7.52 / 8.55 | failure only |
| `done` | 6.55 / 10.43 | 7.18 / 9.19 | saved |

**Fail:** `line` as the only outline (1.45 / 1.72 on `paper`), and a `twin` fill without an outline in dark (2.80 on `paper`, 2.47 on `lift`). `on-twin` words on it are fine (8.46 / 6.06). The way back uses `ink` and `edge`: no `stopped`, no mustard, also not in the confirm.
