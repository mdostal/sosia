# Accessibility constraints: voice cards

Target: WCAG 2.1 AA, plus 2.2 AA where named. Ratios are computed from `web/src/tokens.css`, light / dark, rounded down.

## Answering
1. Draw a labelled button for every gesture, always visible, in the same place on every card: each answer, Later, Swap, Fix it, Undo, Earlier answers. Swiping is the extra way, never the only one (2.5.1, 2.5.7).
2. Buttons say the answer in words ("Sounds like me", "Not me", "Later"), and name what they do, not a direction. Visible words and spoken name match (2.5.3).
3. Left to right, buttons sit on the side their swipe goes. While dragging, the coming answer appears as a word plus a sign, not as a tint alone (1.4.1).
4. A drag answers only on release past a clear threshold. Bringing the card back, or Escape, cancels (2.5.2). A trackpad swipe gives one answer at most, its glide included, and never triggers the browser's Back.
5. A vertical finger movement on the message scrolls. Throw up (v1 Later, v3 "this one is me") starts from a drawn handle or header, not from the text.
6. No shake, long press, double tap or two-finger gesture. No answer counts down or times out (2.2.1).

## Keys
7. Tab order: card, open/close message, Swap, Fix it, answers, Later, Undo, Earlier answers. Never a trap (2.1.2, 2.4.3).
8. Arrow keys work only while focus is inside the deck, never in the Fix it field. A held-down key counts once.

| Key | v1 | v2 | v3 |
| --- | --- | --- | --- |
| Left / Right | Not me / Sounds like me | show version 1 / 2, no answer | bring version 1 / 2 forward, no answer |
| Up | Later | Later | choose the front version |
| Enter, Space | the focused button only | same | same |
| Ctrl/Cmd+Z | undo, outside a text field | same | same |

9. When the message is open, Up and Down scroll it; the Up answer is then only on its button. Show this in the key hint.
10. No single-letter shortcuts (2.1.4). Show the keys once in small text under the deck, not only in a tooltip.
11. Screen readers take the arrow keys for themselves, so the whole round must work with Tab and Enter alone. Do not use `role="application"`.
12. In v2 "throw away the one less like me" is easy to get backwards. Label the button by its result: "Keep version 1", "Keep version 2".

## Focus after a card leaves
13. Focus goes to the next card itself (`tabindex="-1"`, named by its question and "Card 2 of 5"), never to an answer button. So a second Enter cannot answer an unread card (same rule as `waiting-yes` in motion.yaml).
14. Focus moves at once, before the throw ends. The leaving card is `inert` and hidden from screen readers from the moment of the answer.
15. Undo: the card comes back with its earlier answer shown, and focus goes to that card. Undo stays in place when nothing can be undone, with `aria-disabled` and a word.
16. Swap keeps focus on Swap. Opening the message keeps focus on its button.
17. Fix it: focus goes into the field; Save and Cancel are buttons; both return focus to the card. Escape cancels, but asks first if words were changed. No swiping while editing.
18. End of the round: focus goes to its heading. After a reload, open on the saved card without announcing old answers.
19. Focus ring: the shared 3 px ink outline, 3 px outside the control, so it lies on card or page: 16.54 / 13.38 on `lift`, 15.08 / 15.19 on `paper`. Never inside a mustard fill (dark 1.55) or teal fill (light 1.86). Card edges must not clip it.
20. On a phone, neither the bottom bar nor a fixed answer row may cover the focused control or the last line of the message (2.4.11).

## Announcements (4.1.3)
21. One polite live region for the deck, outside the cards and present from the start. The deck itself is not live, or every card is read twice.
22. One short sentence each time: "Saved: not me." "Later. It comes back." "Undone." "Version 2 shown." Say "Saved" only once it is saved.
23. If saving fails, use `role="alert"` with text that stays: what failed, that the answer is kept on screen, and a Try again button. Sign and word, in `stopped`.
24. Never announce drag progress. The round-end reward is real text, not only a picture or movement.
25. The source stays secret to the ear too: names, alt text and announcements say only "Version 1" and "Version 2", and never that a card is a test.

## Structure and ARIA
26. The screen has one `h1`. The question on the card is the `h2`. The deck is a named `section`; the card is an `article` or `role="group"` named by the question.
27. The message is real, selectable text in a `blockquote`, with its situation ("A reply to a client") before it in reading order. Selecting text with the mouse must not throw the card: drag from the card's header or margin.
28. Only the top card exists for screen readers and Tab. Cards underneath are `aria-hidden` drawings with no text.
29. The card is not one big button, since it holds buttons. Tapping it may open the message, but a real "Show all" button with `aria-expanded` does it too.
30. v2 and v3: a `radiogroup` "Which version is shown" with "Version 1" and "Version 2", or one Swap button plus the live line. Showing a version is not choosing it; the word "shown" must be visible. The hidden side is also hidden from screen readers.
31. v3: the back card shows enough edge for a 44 px target with "Version 2" on it, and is never readable only by overlap.
32. Earlier answers is a plain list: message start, your answer in words, a Change button named with its message.
33. Fix it has a visible label ("How would you say it?"), filled with the version shown; hint and error are tied to the field (3.3.1, 3.3.2).
34. "Card 2 of 5" is text. Dots beside it are decoration. No total of what waits.
35. The Home card has a heading and one link, not a small deck that can be swiped.

## Size and reading
36. Every target is at least 44 x 44 px, 8 px apart; answer buttons better 56 px high. This includes Undo, Show all and the back card's edge.
37. Message text `text-base` (21 px), line height 1.5 or more, at most about 65 characters a line. Nothing under 13 px.
38. Works at 320 px wide and at 200% text without sideways scrolling; the card grows and buttons wrap (1.4.4, 1.4.10). No fixed card height that cuts text (1.4.12). Works upright and sideways (1.3.4).
39. When a message is cut, "Show all" says so in words. A fade alone is not enough, and no half-faded line may need reading.

## Contrast

| Pair | Light | Dark | Use |
| --- | --- | --- | --- |
| `ink` on `lift` | 16.54 | 13.38 | message |
| `soft` on `lift` | 7.26 | 7.56 | situation, hints |
| `on-you` on `you` | 9.44 | 9.00 | your answer button |
| `on-twin` on `twin` | 8.46 | 6.06 | twin's button |
| `twin-text` on `lift` | 8.89 | 9.11 | twin's colour as text |
| `done` on `lift` | 7.18 | 9.19 | saved, with tick |
| `stopped` on `lift` | 7.52 | 8.55 | errors only |
| `edge` on `lift` / on `paper` | 4.33 / 3.95 | 4.51 / 5.12 | outlines |
| `you` on `lift` / on `paper` | 1.73 / 1.58 | 8.62 / 9.79 | fails 3:1 in light |
| `twin` on `lift` / on `paper` | 8.89 / 8.10 | 2.47 / 2.80 | fails 3:1 in dark |
| `line` on `lift` / on `paper` | 1.59 / 1.45 | 1.51 / 1.72 | decoration only |
| `lift` on `paper` | 1.09 | 1.13 | card edge invisible |

40. Give the card, the back card and every filled button a 1 px `edge` outline. A shadow or `line` alone does not show them. Mustard is never text or a lone sign on light.
41. "Not me" is a normal answer: ink on `lift` with an `edge` outline, not `stopped`. Maroon is only for sources. The two versions look the same: no colour that hints at a winner.
42. Signs and words shown while dragging sit on their own solid patch, not see-through over the message. Do not dim text with opacity; use `soft`.
43. In forced colours, borders, focus and the shown version stay visible.

## Movement
44. With less motion: no throw, tilt, flip or fan. The card is replaced with a 120 ms fade; dragging moves it flat, without rotation. Test the computer's setting and `data-motion="reduce"`.
45. Input never waits for a movement. The reward plays once, does not flash or loop, and ends in under 5 seconds (2.2.2, 2.3.1).
46. Decision needed: motion.yaml says "There are no exit animations". The throw needs its own entry there before it is drawn as final.
