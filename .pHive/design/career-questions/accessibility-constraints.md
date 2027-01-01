# Accessibility constraints: job card and questions

Target: WCAG 2.1 AA, plus 2.2 AA where named. A design-level pass checked in Chromium with `axe-core` and Playwright. `../career-marks/accessibility-constraints.md`, `../career-years/accessibility-constraints.md`, and `../career-page/accessibility-constraints.md` stay in force; only what is new or refined for brief F is listed here.

## Structure and landmarks
1. On Waiting, the page title is `h1` (`"Waiting for your yes"`). Each job card is a `<section>` named by its `h2` (`aria-labelledby`), using `Page` with `level: 2`, blocks `h3`, groups/years `h4`.
2. On an opened timeline page, the question block stands directly under the head (`h5`), before all claim blocks. On Home, `"Your sources disagree"` is an `h2` section in the right column at 1440 and directly after `"Try a question"` at 390, with each question as an `h3` (or `h3` inside `<article>`). When no question is open on Home, the section and heading are absent from the DOM.
3. DOM and Tab order MUST match visual reading order at every width: card title, metadata, jump links (when 25+ lines), claim blocks & inline questions, sources margin, card footer (`Yes to N lines` and count), then the next card, then `"That is enough for now"` / `"Next three"`.
4. At most three job cards are shown at a time in Waiting (and three questions on Home). `"Next three"` loads the next batch in place and moves focus to the first new card's heading.

## The job card and ticks
5. Every undisputed line without the owner's yes starts ticked, including lines with a single source (D64). A line with one source MUST say `"one source so far"` in visible text (never colour or icon alone).
6. A disputed line on a card MUST NOT have a checkbox. In place of the tick sits the inline question block (or a direct link/expansion into the question) so the owner cannot accidentally accept a contradiction.
7. Each checkbox is a native `<input type="checkbox">` named by the claim and its dates via `aria-labelledby`. Its `<label>` contains only the checkbox (never links, numbers, or buttons).
8. Unticking a project unticks its nested technologies and results and announces politely: `"Left out, with N lines under it."` Visible text under the project says `"Left out, with what stands under it."` Ticking a child re-ticks the project only.
9. The card's footer carries the mustard Yes button (`Yes to N lines`) and a polite status sentence (`aria-describedby` on the button): `"N of M ticked"` (and `", K of them not shown now"` when closed lists hold ticked lines). When 0 lines are ticked, the button says `"Nothing ticked"` (`aria-disabled="true"` or disabled) and explains how to tick lines.
10. A `"Developer"` / `"Senior software developer"` pair (D84) is ONE ticked line (`Senior software developer`) with `"Also written as: Developer"` in visible soft text and both wordings under its sources. It is NOT a question.
11. The giver's card (`Ostler & Finch`, `Guild of Small Forges`) lists certificates with what they show underneath; `"No employer named"` lists untied roles, projects, technologies, and certificates with a plain subtitle explaining why no employer is named.

## The block "Which one is right?" (all three places)
12. One component serves three places: on the job card, under the head of an opened page, and on Home.
13. Container width controls layout (`@container q (min-width: 40rem)`): both sides stand beside each other at 1440 on cards and opened pages, and stack one below the other at 390 and inside Home's 380 px column.
14. **Neither side is preselected.** No radio is checked by default, no side carries mustard fill or a stronger border beforehand, and the source count (`"1 source says so"`, `"2 sources say so"`) is plain soft text, never a badge or recommendation.
15. Each side shows in reading order:
    - its proposed value (bold)
    - its count of distinct sources (`"N source(s) say(s) so"`)
    - for each source: its page number (when on a page/card), its exact words in a `<blockquote>` with `<mark>` on the decisive words, and a maroon button/link to open the paper (`"Open the paper, <name>, <place>"` for screen readers, visible `<name>, <place>`).
16. **All six question types** MUST present clear, specific answer buttons plus `"I don't know"` and `"Later"`:
    - *Two years (e.g. 2018 vs 2019):* `2018`, `2019`, `Something else`, `I don't know`, `Later`
    - *One or two jobs (D84 — Software engineer / Mechanical engineer; Team lead / Team assistant; Junior developer / Senior developer):* `Only "<A>"`, `Only "<B>"`, `Both, they were two jobs`, `Something else`, `I don't know`, `Later`
    - *Two spellings of an employer:* `Same employer: "<A>"`, `Same employer: "<B>"`, `Two different employers`, `Something else`, `I don't know`, `Later`
    - *A source that says no:* `Yes, I used it there`, `No, I did not use it there`, `I don't know`, `Later`
    - *Unsure certificate version:* `Version 4`, `Version 5`, `Something else`, `I don't know`, `Later`
    - *Which stay?:* `<Stay 1 dates>`, `<Stay 2 dates>`, `Both stays`, `I don't know`, `Later`
17. Answer buttons are grouped with `role="group"` and named by the question heading (`aria-labelledby`). Primary choices are plain outlined buttons (ink on lift, `edge` border), never mustard, so no side is favoured before a choice. `"I don't know"` and `"Later"` sit in a quieter secondary row or clearly separated after the factual choices, still at full 44 px height and AA contrast.
18. Pressing `"Something else"` opens an inline form inside the question block (`row-open`) and moves focus to its `<input>`. The input has a visible `<label>` and hint (e.g. `"A year is enough, such as 2018"`), a mustard `Save` button, and a plain `Cancel` button. Escape inside the form closes the form and returns focus to `"Something else"`. Submitting an empty value shows an inline error tied with `aria-describedby` and keeps focus in the input.
19. Pressing `"Open the paper"` opens the source panel (`source-open`) at the exact line without losing any ticks or typed text in the card/question. Escape closes the paper and returns focus to `"Open the paper"`.

## States, receipts, Undo, and errors
20. **Saved (card or question):** The card/question stays in its place in the list (nothing collapses under the pointer). The twin's half joins the owner's (`waiting-yes`), showing what was saved, how many unticked lines still wait (if any), an `Undo` button, and the visible sentence `"Undo is here until you leave this page"`. Focus moves to the receipt heading/region (`tabindex="-1"`), never to the next card's Yes button (prevents accidental double-Enter).
21. **I don't know:** Receipt states clearly that what both sources share is kept and Sosia will not ask again unless a new source speaks, with `Undo` and `"Undo is here until you leave this page"`. Focus moves to the receipt.
22. **Later:** Receipt states that the question was moved to the end and will come up after the others, with `Undo`. Focus moves to the receipt.
23. **Undone:** Pressing `Undo` restores the exact prior card or question (preserving prior ticks/choices), announces `"Undone. Everything is back as it was."` in a polite status region, and moves focus back to the card/question heading.
24. **Not saved:** `role="alert"` inline where the receipt would stand, in `--stopped` (`#963405` light / `#ffab85` dark) with a cross mark and words: `"Sosia could not save this just now. Nothing was changed."` All ticks and any typed `"Something else"` text remain untouched. Offers `Try again` (keeps focus on retry).
25. **Half done:** Unsaved ticks and answered questions on a card show a calm status note (`"Saved on this computer as you go. Your ticks stay if you close Sosia."`) and keep exact counts on the Yes button.
26. **Line changed meanwhile:** When saving finds a line changed since the card opened, all unchanged ticked lines save normally, while the changed line remains open with a clear inline notice (`role="status"` / visible badge): `"This line is new, look again"`, and focus moves to that notice/line so the owner reviews it before saying yes.
27. **Three done:** After three cards (or three questions on Home), a quiet end block stands with `"That is enough for now"` (heading/message) and `"Next three"` button (plus how many more wait). Focus moves to `"That is enough for now"`.
28. **Nothing to ask:** Waiting shows `"Nothing asks for you."` followed by `"180 lines have one source so far"` as a plain link (`color: var(--twin-text)` or `var(--ink)`, underlined, no pill, no badge, no mustard).
29. **More than 10 questions on Home:** Shows `"10 that matter most. The other differences stand at their jobs."` in plain soft text under the heading, with no badge or task count.

## 130-line card saved in parts (D78)
30. Cards over 100 lines group projects by year (each with `"N of M ticked"`), provide jump links at the top (so title -> sources or Yes is <= 10 Tabs), and save in sequential parts, ends first.
31. While saving, a native `<progress>` (named by the status sentence above it) advances only when a part commits (`"Saving part 2 of 4: 60 of 130 lines saved"`).
32. **Stopped at 60 of 130:** Shows a clear alert/status region: `"60 of 130 lines are saved. 70 are not saved yet."`, explains that what was saved stays saved and nothing was lost, and provides `"Go on with the remaining 70"` (mustard button) plus `"Stop for now"` (plain button). Focus moves to the status heading or `"Go on with the remaining 70"`.

## From a `?` on the timeline to its card
33. On the timeline, pressing a `?` bar opens its panel/page without the release-(b) sentence (`"cannot take your answer yet"` MUST NOT appear). A clear link `"Answer on the card"` (`#/waiting?card=s41`) leads to Waiting.
34. Opening `#/waiting?card=s41` places that card first (even if not in the top 3), adds a subtle `"Opened from your timeline"` context note with a `"Back to timeline"` link, and focuses the card's title (`tabindex="-1"`).
35. If `s41` was answered meanwhile, Waiting shows a polite status notice at the top (`"This was already answered. Here are the cards still waiting."`) with focus on the notice, followed by the normal Waiting cards.

## Copy of GigRadar
36. On a mirror/copy of GigRadar, Waiting, Page, and Home open every card, source, and question in full, render zero write buttons (no Yes, no answer buttons, no ticks), and state once in plain words why nothing can be changed, with a link to `"Make it my own"`.

## Targets, reflow, contrast, forced colours
37. Every button, link, checkbox label, and source number is at least `44 x 44 px` below `1100 px` and for coarse pointers. At `1100 px` and above with a fine pointer, all action buttons (Yes, answer choices, Undo, Try again, Next three, Open the paper, Go on) remain `>= 44 px` tall; inline ticks, inline name links, and source numbers are `>= 24 x 24 px` with no overlap (WCAG 2.5.8).
38. At `320 px`, `390 px`, `1100 px`, `1280 px`, `1440 px`, `200%` text size, and WCAG 1.4.12 text spacing, nothing overflows horizontally or clips text. Long names and file paths wrap (`overflow-wrap: anywhere`).
39. On phones (`<= 760 px`), `scroll-padding-bottom: 77px` keeps focused elements above the fixed bottom bar.
40. Every text/background pair meets `>= 4.5:1` and every UI boundary/outline meets `>= 3:1` in both light and dark themes, using only tokens from `.pHive/brand/brand-system.yaml` / `web/src/tokens.css`:
    - Primary text `ink` on `lift` (`16.54` / `13.38`) and on `paper` (`15.08` / `15.19`)
    - Soft metadata `soft` on `lift` (`7.26` / `7.56`) and on `paper` (`6.62` / `8.58`)
    - Source links & numbers `source` on `lift` (`7.93` / `7.51`)
    - Mustard Yes/Save `on_you` on `you` (`9.44` / `9.00`)
    - Joined receipt / taken-in `twin_text` on `twin_field` (`6.94` / `8.10`) and `ink` on `twin_field` (`12.92` / `11.90`)
    - Done badge `done` on `done_pale` (`5.85` / `7.99`)
    - Alert/error `stopped` on `lift` (`7.52` / `8.55`) and `stopped` on `stopped_pale` (`6.11` / `7.86`)
    - Waiting/conflict pill `ink` on `you_pale` (`14.26` / `11.34`)
    - Controls & checkboxes `edge` on `lift` (`4.33` / `4.51`)
41. In `forced-colors: active`, checkboxes fall back to `appearance: auto`, question cards and joined receipts use real `CanvasText` borders, lit edges use `Highlight`, and focus rings remain `3px solid`.
42. No duplicate `id` attributes exist across multiple cards or questions on the same screen. Every card and question gets a unique prefix.
43. Keyboard users can answer a full card, open and close a source, answer a question (including `"Something else"`), and Undo without a mouse.
44. Double-clicking or double-pressing Enter on Yes or an answer button cannot double-submit or trigger the next card's button.
45. All text uses at least `13px` (`--min-text`), with lining tabular numerals on counts and years.
46. Status announcements use one pre-mounted polite live region (`role="status"`) and errors use `role="alert"`.
47. Focus rings (`3px solid var(--ink)`, `outline-offset: 2px`) are never clipped by card containers.
48. `"Which one is right?"` questions never use `role="alert"` — they are calm decisions, not errors.
49. Held sources inside a card are counted quietly (`"1 held source, not shown. Look under Held"`) with zero names or snippets in the DOM.
50. Every `"Open the paper"` button inside a question names its paper and place so adjacent buttons are distinguishable in a screen reader's button list.
51. When a question is answered on a card, the card's line updates in place to show the answered value and receipt without resetting other ticks on the card.
52. All sample data uses strictly made-up names only.
