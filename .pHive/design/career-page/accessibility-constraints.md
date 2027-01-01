# Accessibility constraints: one opened page with its margin

Target: WCAG 2.1 AA, plus 2.2 AA where named. A design-level pass: no code was checked. `../career-marks/accessibility-constraints.md` (marks, box, Escape, `years-from`) and `../career-years/accessibility-constraints.md` stay in force; only what is new is here. "Two columns" and "one column" mean the width of the page itself, not of the window: the 320 px piece of certificates is one column on a wide window too.
## Structure
1. The page MUST be a `section` named by its title, directly after its row in the DOM. The bar that opened it has `aria-expanded="true"` and `aria-controls`. One page at a time.
2. Headings MUST go one level down from the row: chart group `h2`, employer or technology `h3`, page title `h4`, each block and "Where it is written" `h5`, a group inside a block `h6`. The level is a setting, so the job card can start elsewhere. Lines are never headings.
3. DOM and Tab order MUST be the same at every width: Back (if any), title, Close, when, how sure, conflict, claims, sources. CSS only puts the sources beside the claims.
4. When and how sure are text under the title and SHOULD be its `aria-describedby`, so a focused title says all three.
5. A block with nothing in it has no heading. A page with nothing under it says so in one sentence ("Nothing else on file"), never "none" or "no".
## A claim line
6. A line MUST be a list item, not a button and not focusable. A part of a project (technology, result) is a nested list, two levels at most.
7. Order in the line, seen and heard: **tick room (F), claim, dates, mark, numbers.** The half square MUST NOT stand before the claim: that is where the tick goes.
8. A name that can be followed is a link (each page has an address), underlined, in ink or `twin_text`, never maroon. A name with no page is plain text.
9. Marks alone are `role="img"` with their full words ("Taken in automatically"). The words "One source so far" and "only your own word" are written out. A line without a number MUST say why in words.
10. The line has no spoken summary of its own and no `aria-label`: its text is read as it stands.
## The numbers
11. A number is a button. Its name starts "Source 2, resume-2018.pdf, page 1"; for a source that denies the claim it ends ", says no". It has `aria-expanded`. No `title`, no `<sup>`.
12. A denying source's number MUST also look different: a cross beside it, not only another colour.
13. "+4" is a button named "+4 more sources". Pressed, the four numbers take its place and focus goes to the first of them. They stay until the page closes.
14. Numbers MUST be told from the soft dates beside them without colour: maroon against `soft` is 1.09 / 1.00. Use bold and an outline or a clear gap.
15. No number is skipped for a held source: a gap would give it away.
## Pointing, focus and tap (`claim-link`)
16. Pointing at a line, or focus on its name or tick, lights the line and **all** its sources, also those behind "+4". Pointing at or focus on one number lights that one source only.
17. The other way round, pointing at or focus on a source lights every line that rests on it.
18. It only tints and draws. It MUST NOT show new words, scroll, move anything, take focus or use up an Escape.
19. A lit source that is out of view, or closed under "All 11": the edge runs to the end of the margin in view, or to that button. It never points at nothing.
20. A tap on the empty part of a line may light it. Nothing may be reachable only that way. A click handler on the line MUST NOT catch presses on names, numbers, tick or selected text.
21. What the edge says is also in words: the number's name (11), and in an unfolded source "On 6 lines of this page" (SHOULD).
## Sources
22. "Where it is written" is an ordered list. Each entry is a button with `aria-expanded`: "1 Your profile on LinkedIn". Under it, when open: the exact words as a `blockquote`, then "Open the paper", named with its paper and page. No buttons inside the entry's button.
23. Exact words are marked with `mark`, and by an underline or bar as well as the tint.
24. "Says no" is a pill in the entry, in words, after the button and tied to it by `aria-describedby`.
25. One source is unfolded at a time. Exception: a conflict at the top shows the words of both sides itself, so nobody has to remember one.
26. Held: a sentence after the list, not an entry in it: "1 held source, not shown." No button, not counted in "All 11". Its name MUST NOT be in the DOM, an address or a hidden label. A held piece's page has the title "A held piece".
## A pressed number
27. **Two columns:** the source unfolds in the margin and focus goes to its entry button, brought into view. If it is under "All 11", that opens first. The unfolded words hold a button "To the line: Print orders", which returns to the number (touch screen readers have no Escape).
28. **One column:** the words open inside the same list item, right after the numbers. Focus stays on the number; the next thing read or tabbed to is the words. The list at the end does not unfold too, and no `id` exists twice.
29. A second press closes it and focus stays. The pressed thing MUST NOT move on the screen when another source closes above it.
30. If the width changes between one and two columns, the source stays open in its new place and focus goes to its button there.
## Back and Escape
31. Following a name replaces the content of the same `section`; the row's bar stays open. Focus goes to the new title, which is scrolled under the fixed years.
32. Back is a visible button that names its goal: "Back to Larkspur Maps". The browser's Back does the same.
33. Escape closes one thing per press: explanation box, paper, source words, followed page (one step back), page. It works only with focus in the page or on its bar, and leaves a handled key alone. Close always closes the whole page.

| After | Focus goes to |
| --- | --- |
| page opens, a name is followed | the title (`tabindex="-1"`, ring shown for keys) |
| Back, or Escape on a followed page | the link that was followed; if gone, the title. Scroll place, "All 14" and "+4" are as they were. A polite line: "Larkspur Maps" |
| Close, or Escape on the first page | the bar, without raising its box; if gone, the group's `h2` |
| Escape on source words | the number, or the entry button if it was opened there |
| closing the paper | "Open the paper" that opened it |
| "All 14", "All 11", open and closed | stays on the button; the rest is a second list right after it (sources: `start="6"`). `aria-expanded`, same words in both states |
| Try again | stays, `aria-disabled`, "Trying again". Worked: the title. Failed: stays, the alert is said again |

34. Up to 760 px the paper is a modal dialog. Wider, it MUST NOT hide the focused element: it goes when keys move the focus under it (2.4.11).
## States
35. **Conflict on top** has its own `h5` straight after the head, both values and who says them. It is not an alert. The disputed line below carries "Sources disagree" or "Which one?" in visible words, not only `?`.
36. **Error:** title, Back and Close stay. One `role="alert"` in the place of the content, with Try again. If only a source's words fail, the alert is in that source and the page stays.
37. **Loading:** title and focus are there at once. A polite status after 240 ms; nothing pushes the title away.
38. **Own word only:** no empty margin. One sentence: "Only your own word. No paper on file for this."
## The job card (F)
39. Keep a column before the claims from the start: 44 px on a phone, at least 24 on a wide window. Without ticks it is not drawn. It must not change the order in 7.
40. The tick is a native checkbox named by the claim and its dates (`aria-labelledby`). The `label` holds the box only, or plain text: never a link, number or button.
41. Tick outline `edge`, at least 1.5 px, with a real tick in it. The half square MUST NOT be used for "some ticked"; use a dash.
42. **130 lines:** groups with an `h6` and count ("Projects, 43"), 12 lines each, then "All 43". From 25 lines on, the head has visible jump links to each group, to the sources and to the answer buttons. Test: from the title to the sources in 10 keys or fewer.
43. No virtual list. What is open is wholly in the DOM, so search, reading and "list of 43" are right. Closed lines SHOULD be `hidden="until-found"`.
44. A closed group says "31 of 43 ticked". The yes button gives the full number, with "12 of them not shown now". A tick is never changed by closing, Back, Escape or a new width.
45. A fixed bar of answer buttons MUST NOT cover the focused line (`scroll-padding-bottom`), and is not fixed when it would take over a third of the height.
## Size and reflow
46. Phone or touch: every target 44 x 44, numbers too. Three numbers and "+4" are 176 px, so on a phone they take their own row under the claim. Test at 320 px with the tick column.
47. Wide window: numbers, names in a line and ticks at least 24 x 24, not overlapping (2.5.8). Close, Back, "All 14", "All 11", source entries, "Open the paper", Try again: 44 high everywhere. All text at least 13 px.
48. At 320 px, at 200 % text and at 400 % zoom nothing scrolls sideways or is cut (1.4.10, 1.4.4). Long names and file names wrap (`overflow-wrap: anywhere`). At 200 % text the page goes to one column when claims would fall under 30 characters.
49. With 1.4.12 spacing no line has a fixed height. The edge is measured again after a change of text size, width or an unfolded source.
50. The margin has no scroll area of its own. It MAY be sticky only while it is wholly in view.
## Contrast (light / dark, rounded down)
| Use | on `lift` | on `paper` | on the lit tint `source_pale` | Needs |
| --- | --- | --- | --- | --- |
| claim, `ink` | 16.54 / 13.38 | 15.08 / 15.19 | 12.57 / 11.96 | 4.5 |
| dates, `soft` | 7.26 / 7.56 | 6.62 / 8.58 | 5.52 / 6.76 | 4.5 |
| number, maroon edge, `source` | 7.93 / 7.51 | 7.23 / 8.52 | 6.03 / 6.71 | 4.5; edge 3 |
| half square, name link, `twin_text` | 8.89 / 9.11 | 8.10 / 10.34 | 6.76 / 8.15 | 4.5 |
| outlines, tick, `edge` | 4.33 / 4.51 | 3.95 / 5.12 | 3.29 / 4.03 | 3 |
| error, `stopped` | 7.52 / 8.55 | 6.86 / 9.71 | 5.72 / 7.65 | 4.5 |
| resting edge, `line` | **1.59 / 1.51** | **1.45 / 1.72** | **1.21 / 1.35** | decoration only |
| the tint itself | **1.31 / 1.11** | **1.19 / 1.26** | | never the only sign |

51. The lit state MUST show by a thicker line under the claim and a maroon edge of 3 px or more, not by the tint. `lift` on `paper` is 1.09 / 1.13, so the page needs an `edge` outline.
52. Links in a line need their underline: `twin_text` against `ink` is under 3 (1.86 / 1.46).
53. The focus ring is the shared 3 px ink. It MUST look different from "lit" and from "open", and is not clipped by the page's edge.
## Forced colours and less motion
54. `claim-link` uses background and shadow, which forced colours remove. The maroon edge MUST be a real border or SVG stroke: 1 px `CanvasText` at rest, 3 px `Highlight` when lit. The lit line and source get a real border too, with its room kept beforehand so nothing moves.
55. Less motion: the edge fades in whole, pages and words fade 120 ms, scrolling is instant. Focus never waits. `years-from` is not played again on Back.
