# UI review of the delivery plan (ui-designer, step 9b)

31 December 2026. It checks the [structured outline](career-structured-outline.md) (as committed in 0b4cc53) with D19 to D78 against my [first review](career-ui-review.md), the [vertical plan](career-vertical-plan.md) and today's screens. Read only: no app was run, no twin opened. The outline is not edited here. "P" numbers are the findings at the end.

## 1. What held, what bent, what got lost

**Held:** the states and marks (D19), the job card in slice 1 (D22), a tree with sources on each line (D45), the narrow conflict (D30), the row limits, one use per stay, no pass before its screen (D57), the tab "Taken in automatically". Ticking one-source lines (D64) overrules my text on purpose; that is fine, because the line says so.

**Bent or lost in the outline:**
- **The design stories.** rt-30 to rt-38 are not in it: no id, no release, no order. The story files are written from this document (P1).
- **What a screen story must say.** States, 390, keys, less motion and marks are named for no screen story as a rule. rt-44, 55, 18, 28 and 74 have one or two sentences (P2; the text is in part 3).
- **D22, second half.** "Ties *and one-source lines* never count in the badge or stand as rows of their own." rt-46b takes only ties out of `countWaiting` and `listWaiting`. From (c) on, the same job and project would stand on a card *and* as a row, and count twice (P3).
- **What the box and a press need.** `Span` has no source count and no link to the paper. The box's third line ("1 source so far") and the press ("where it is written") cannot be built from it. A waiting tie has no edge to open, and `OPENS` in `Waiting.tsx` knows no suggestion link (P4).
- **One group per skill.** A skill with a tie leaves "What came up". The outline only says the new group ignores `SHOWN = 5`; today's five ribbons, picked by talk, would repeat the same skills below it (P5).
- **"Opens on pointing, focus and press"** (rt-49). Brief A is drawn and says otherwise: a press *closes* the box and opens the page, whose first three lines are the same words. Below 1100 px there is no box. In slice 1 the page is today's source panel, so its head must take `explainWords` (P6).
- **What brief A found in the app:** Held becomes a lying dashed pill (today's square is too near the half square), both crosses in ink, Escape in `SourcePanel` obeys `defaultPrevented`, `.mo-pin` gets its end value. rt-49 names none of it (P6).
- **The page with its margin** is built twice: inside `JobCard.tsx` at (c) and as `Page.tsx` in V11 (P7).

## 2. Is each brief before its screen?

| Screen story | Brief, drawn by | In time | Gap |
| --- | --- | --- | --- |
| rt-49, 50 | A (rt-30), B (rt-31) | yes, (b) | A is drawn on branch `career-design`; it and its two `motion.yaml` entries must reach dev first |
| rt-05; rt-79, 80, 81; rt-82, 16 | B; A, E; G (rt-37) | yes | |
| rt-44, 55 | I (rt-32) | yes, (b) | text in part 5; it also takes the first start |
| rt-18 | A, E (rt-35), F (rt-36) | yes, (c) | F's text lacks the giver's card, "No employer named", "which stay?" and a card over 100 lines |
| rt-28a, 28b | A, D (rt-34) | yes, (d) | D's text still says "round" |
| rt-74 | C (rt-33), after I | yes, (d) | C's text says "stopped" after a restart; D27 goes on by itself. Close versions and the plan's limit are missing |
| rt-70 | C | **not drawn** | C does not mention the site's list of pages (D32). It is after (d), so there is time (P8) |
| typed certificate (rt-71) | none | **no brief, no window file, no screen story** | a route without a form (P8) |
| rt-83; 85, 86, 87 | F; H (rt-38) | yes | rt-07 and rt-12 are in the approved drawing |
| rt-93, 97, 99 | H | only if H draws them first | H's text has the Search block but not the voice file or "this voice was turned off" (P9) |
| rt-98 | none | **no brief** | a reply worded by another model, plain one press away, is new in Talk (P9) |

## 3. The rule each screen story carries

Put this in 2.0 of the outline, and the states below in each story's criteria:

> Drawn by brief X; compared with it by `/plugin-hive:visual-qa`. At 1440 and 390, light and dark, checked at 320 and 1100, text at 200 %. Every state of its row in Playwright. All of it with keys: order, Enter, Escape, where the focus goes after an action; 44 px targets (24 for bars on a wide window). Movement only from `motion.yaml`, with its less-motion form tested. Words from the one words module; marks as shape and word, never colour alone. Error: what happened, that nothing was changed, Try again. A copy of GigRadar, and a paired device where a route works at this computer only: it opens, and says why it cannot write.

| Story | States it must name |
| --- | --- |
| rt-44 | nothing to go back to; report; asked; running; done (part 5); failed, twin as before; another device |
| rt-49 | six marks in a pill and alone; box at each edge; one held source beside others; held itself |
| rt-50 | full, few, empty before a paper, empty after, all waiting, disputed years, some without years, copy, error |
| rt-05 | none, few, over 10, search from 20, a piece without a reason must not occur |
| rt-55 | not looked at, looking, free, held by the owner, held by words, unsure, not saved |
| rt-18 | full, one source, disputed, giver, "No employer named", which stay, half done, line changed, over 100 lines, saved, undone, not saved, nothing to ask |
| rt-28a | none, few, many, undone, again with what was left out, kept because of a later yes, undo of 1,000 stopped half way, failed |
| rt-28b | on, off, `careful`, `wide` with its number, notice, notice answered |
| rt-70 | list, list cut at 60, one page, no text without scripts, some failed, another host refused, taken |
| rt-74 | ten of 1.3, but: goes on by itself after a restart; the limit; close versions "offered, not read"; no model chosen (409); hold from the list |
| rt-79 to 81 | brief E's ten, each kind of piece, Back, address opened directly |
| rt-82 | full, 50 and more, empty, empty filter, nothing found, no piece open |
| rt-83, 85, 86, 87 | none, three, done, later; say where: saved, not saved, undone; join: both lists first, undone; under five lines, end of a hand, "wrong" on a line the owner changed since; every old address of Settings lands |
| rt-93, 97 | off and why, being built with a count, on; no file, checked, refused with the reason, in use, turned off by a forget |
| rt-98 | plain first, worded, one paragraph left plain, plain on request, voice off, too slow, stopped |

## 4. What the owner sees at each release that is odd

**Release (b).** All ties wait and none can be answered, not even with a no. The outline says this only in the changelog (rt-60); it must stand on the screen, in rt-50.

| Odd | The screen says | Story |
| --- | --- | --- |
| a `?` on everything, no Yes anywhere | under the group's heading: "Sosia found these in your papers. `?` means: not yet, you have not said yes. This version cannot take your answer yet." No number that looks like a task | rt-50 |
| a wrong one | in the panel: "Is this wrong? Hold the paper, and what was found in it goes from here." Holding is the one way out at (b) | rt-50, rt-55 |
| no trays: ties without years are drawn nowhere | one line under the group, when there are any: "12 more belong to a job whose years are not on file, so they are not drawn." It opens their names in place, ten at a time | rt-50 |
| "Read it for me" finds ties, and the answer counts only suggestions | "3 suggestions wait for you. 14 places where you used something are on the timeline, with `?`" | rt-55 (`Add.tsx`), numbers from rt-58 |
| the empty group | the button says "Read a paper", not "Read my papers", and leads to Add | rt-50 |
| "Read it for me" on a held paper, or one not looked at | the button is not there; "Held: …" or "Sosia is still looking at your papers, 38 of 142" is | rt-55 |
| dozens of papers held by words at the first start | a count on Add with a list, reason, and Let it go. D74 leaves only the opened paper, so the owner would have to open each to find one wrongly held | rt-55 (P10) |
| employers made by the upgrade | they must not raise the badge. A test: badge before and after the upgrade is the same | rt-41 |

**Release (c).** One yes works; the way there and back must be clear.
- A `?` bar or its panel leads to its job card. The card needs an address, also for a job that is not among the three shown (rt-18, P11). The sentence of (b), "cannot take your answer yet", goes; a test looks for it.
- What stands on a card is not a row as well (P3). A plain skill without a tie stays a row. Undo stays on the card, and the receipt says "Undo is here until you leave this page": no list of the owner's own yeses exists.
- If the trays are not in (c), the line about undrawn ones stays. Let rt-05 go with (c): one yes makes facts without a date, and today's sentence of names under the chart grows at exactly that point (P12).

**Release (d).** The owner is asked to test, so whatever is missing must be said, once each:
- *Reading list:* "Your website: 4 pages in. Add another page by its address." No button for a page list before rt-70.
- *Certificate:* "The certificate itself is not on file. Add the paper." No "type it in" before its form.
- *Two spellings* are two rows. A changelog line is not enough: rt-77's note to the owner names it, or it comes back as a fault.
- *Accepted:* pointing explains technologies but not today's job bars (D46; the same note names it), and Settings has one more section in its long column; `#automatic` must land.

## 5. Brief I (after A, before C), and additions to the others

```
# I. Holding a paper, and the way back after an upgrade (slice 1, before release b; after A)
/plugin-hive:design "design two small things inside the approved look. FIRST, holding a paper: the control Hold this paper and Let it go on an opened paper (today's source panel) and on its line in Added lately on Add; the count of held papers on Add with their list, each with its reason in plain words (you held it; it looks like health, legal or tax; it seems to be about someone else; Sosia is not sure), ten at a time; and the same line as it will stand in the list before Read my papers: goes to your Claude, or does not. Say what holding does: not read, not searched, nothing from it is shown or used; what was found in it goes, and comes back when it is let go. States: not looked at yet, the first look after the update (38 of 142, reading waits), free, held by the owner, held by its words, unsure, let go, not saved, none held, 40 held, a copy of GigRadar. SECOND, the way back in Settings, under Your records, at this computer only: Go back to how it was before the update, with what would be lost (yeses, things added, papers held since then, places where something was used, what was taken in automatically), that forgotten things stay forgotten, that today's twin is kept aside, and which version to install. States: nothing to go back to, the report, asked once in the page with Cancel first, running, done, failed with the twin as it is now, on another device (one line, no button). After done, the whole window is one page: Your twin is as it was before the update; close Sosia and install version 0.x, this version leaves the twin alone until the owner asks for the update; no menu, no other button that works except Update again. Going back is not an error and not mustard; Held is the dashed pill of career-marks. Use note-saved, row-open and error of motion.yaml; no new movement; Focus after each action. Follow D48, D53, D66 and D69 in .pHive/epics/real-twin/docs/career-request.md, part 5 of career-ui-review.md and part 4 of career-ui-plan-review.md there" --topic career-hold --include-constraints
```

Add to the end of the text in quotes, before it is given out (where they differ from the first review, these win):
- **B:** "Two more states: release b, where nothing can be answered, with its sentence, and without trays, with the line of undrawn ones; words in part 4 of career-ui-plan-review.md."
- **C:** "It goes on by itself after a restart unless the owner stopped it; states for the plan's limit, no model chosen, and close versions offered, not read; the list of career-hold before the start. Also the pages of a website: one address, its list to tick, 60 at most, a page without text, some failed, taken."
- **D:** "Say pass, never round. Show what Take it in again left out and why, an undo stopped half way, and lines that rest on one source now."
- **F:** "Every undisputed line starts ticked, one with a single source says so. Also the card of a giver of certificates, the card No employer named, the question Which stay?, a card of 130 lines saved in parts and stopped at 60, and the way from a ? on the timeline to its card."
- **H:** "Draw first: the Search block, and the voice in Who thinks: no file, being checked, refused and why, in use and what it was trained on, turned off because something was forgotten. Also a certificate typed by the owner."

```
# J. A reply in the owner's own words (voice; after A, before rt-98)
/plugin-hive:design "design a reply in Talk that the owner's Claude thought and their own voice worded: which of the two is seen while it arrives, the line that says who worded it, Show it plain and back at one press, a paragraph that stayed plain and why, copying what is shown. The claims, numbers and margin stay as they are. States: plain first, worded, one paragraph plain, all plain, voice off, turned off by a forget, too slow, stopped, error. Follow answer-stream and answer-checked in motion.yaml and part 5 of .pHive/epics/real-twin/docs/career-ui-review.md" --topic career-voice-reply
```

## VERDICT: flag

- **P1** The outline has no design stories: add rt-30 to rt-38 with releases, (b) A, B, I; (c) E, F; (d) C, D; slice 2 G, H; voice J.
- **P2** Add the rule of part 3 to 2.0, and its states to each screen story.
- **P3** One-source lines and lines on a card still stand as rows and count in the badge from (c) on; D22 says neither.
- **P4** `Span` needs the count of sources and a link to the paper, for waiting ties too, or the box and the press at (b) cannot be built.
- **P5** A skill with a tie must leave "What came up"; put it in rt-50.
- **P6** rt-49 follows the finished brief A: a press closes the box and opens the page; no box under 1100; Held, crosses, Escape and `.mo-pin` corrected.
- **P7** rt-18 builds the page with its margin as its own part, `Page.tsx`; rt-79 widens it.
- **P8** Without a drawing: the website's page list (add to C) and the typed certificate (add to H, and give it a screen story).
- **P9** Without a drawing: the worded reply, rt-98 (brief J); the voice file and a voice turned off (add to H).
- **P10** (b) needs the held papers listed on Add, not only on the opened paper; this widens D74 and is the planner's to decide.
- **P11** At (b) the screen itself says a tie cannot be answered; at (c) a `?` leads to its card.
- **P12** rt-05 goes out with (c), not (d).

**SCALE_CALL: pre-exec** (`ui:major`), as before: ten briefs now. P4 (rt-48) and the badge test (rt-41) touch data stories before (b), P3 one before (c) (rt-63); no freeze of format 10 is affected.
