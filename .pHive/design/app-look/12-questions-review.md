# Design review: 12-questions (story so-24)

Run by hand after plugin-hive `design-review` (accessibility, motion, design critique, synthesis), 2026-12-29.
Read: `12-questions.html`, its six pictures, so-24 "The screen", `brand-system.yaml`, `motion.yaml`, `brief.md`, `8-waiting.html`, `5-add.html`.

## Verdict: NEEDS CHANGES (small)

No blockers. The layout, states and copy cover almost everything the story asks for. Four major points should be fixed before the owner is asked to accept, because visual-qa will later measure the build against this drawing.

Covered: depth guessed and changeable (top line and "Before the start"), the mid-career chapters in planChapters order with done/now/next, "3 of 6" matches the 4 x 1.5 budget, the chapter intro, a labelled follow-up, the conflict as two choices plus typing, skip question / skip chapter / wrap up / take back, suggestions with Yes / No / Later on the screen and "Nothing is true until you say so", no model with naming the thing, held (dashed, word, sign), paused resume, taken back, wrap-up count linking to Waiting, mirror refusal, past GigRadar interviews read only, typing only. Question in the twin's colours, answer in the owner's, a suggestion not filled in the owner's colour and without tick or half.

## Contrast (WCAG 2, from the html's variables)

| Pair | Light | Dark |
| --- | --- | --- |
| Question and intro: twin-text on twin-field | 6.95 | 8.11 |
| Answer, paused card: on-you-field on you-pale | 14.27 | 11.34 |
| Body: ink on paper | 15.08 | 15.20 |
| Small, labels, past list: soft on paper | 6.62 | 8.59 |
| Roles done: done on paper | 6.55 | 10.44 |
| Yes: on-you on you | 9.45 | 9.01 |
| Textarea text: ink on lift | 16.54 | 13.39 |
| "Taken back" chip: soft on lift | 7.27 | 7.57 |
| Dashed outlines / textarea edge (3:1 needed) | 3.95 / 4.33 | 5.13 / 4.52 |
| Passage line in the answer: source on you-pale | 6.89 | 6.47 |
| Current-question rule: twin on twin-field (3:1 needed) | 6.95 | **2.20** |

All text passes AA. Smallest text is the 13 px label; all controls are 44 px or have a 44 px area.

## Findings

1. **major, brand/a11y: the passage is marked by colour alone.** `mark.src` (html line 35) is an underline that differs from the links' underline (`.lk`) only in colour and 0.5 px. "PID controller" in the answer and in the second suggestion reads as a link to anyone who cannot tell maroon from ink. Fix: mark the exact words as `1-talk` does, with `source-pale` behind them (`.q em`), and keep the maroon line only as the extra cue; no underline that looks like `.lk`.

2. **major, story/motion: the state after a yes on this screen is not drawn.** so-24 and `motion.yaml` (suggestion-arrives, waiting-yes) say a yes here is waiting-yes: the twin's half meets the owner's words, tick, receipt with Undo, focus on the receipt. The drawing shows only waiting suggestions, so visual-qa has nothing to check "only then does the twin's half meet" against, and the contrast between suggested and accepted is not visible. Fix: add one row in the yes'd state (and one after No: words only, no half) in the thread or under "Also on this screen".

3. **major, accessibility: the next question is not announced and focus is unplanned.** Only `.sg` has `aria-live`; the thread has none. After "Answer" a screen-reader user hears suggestions but not the next question. Fix: thread as `role="log"` (or a polite live region that announces each finished question once, as answer-stream says), focus stays in the textarea after Answer, and suggestions announce one short sentence ("Two suggestions from this answer") rather than the whole block with its buttons.

4. **major, consistency: Add's entry contradicts this screen.** `5-add.html` "Answer questions: Six are waiting. About three minutes." Interviews are 5, 20 or 45 minutes, and "six" is the Waiting count, not questions. Fix in `5-add.html`: e.g. "Sosia asks about your career. About 20 minutes; stop when you like." and, when one is paused, "You stopped in Key projects."

5. minor, a11y: in dark the 4 px rule that marks the current question (`.qa.now`, line 31) is 2.20:1 and is the only thing that tells it from earlier questions. Use `--twin-text` for the rule in dark, or add "Now" to its "Sosia asks" line.

6. minor, a11y: four buttons read "Yes" / "No". Give each an accessible name with its suggestion ("Yes: You know PID control").

7. minor, a11y: placeholder colour is left to the browser (light Chrome about 4.6:1, other browsers lower; not verified per browser). Set `::placeholder{color:var(--soft)}`.

8. minor, type: brand weights say a question somebody asked is Alegreya italic, and Alegreya is for "a question". The questions are Alegreya Sans upright (`.qa .q`). Either set them in the serif, or record the decision that code-worded questions are the program's voice (8-waiting sets its questions in the serif).

9. minor, waiting sign: the brief says waiting has `?`. The suggestion rows have none. Put the `.qm` sign from 8-waiting before "From this answer", once for the group.

10. minor, story: an answer taken back whose suggestion already had a yes must offer takeBack (ap-23). Add one line to the taken-back state: "You said yes to one suggestion from it. Take that back too?" with a button.

11. minor, figures: "3 of 6", "18 answers", "9 answers" should use lining tabular figures (brand typography); `.past li span` and `.chap small` do not set them. Also "3 of 6" alone is unclear: "question 3 of 6".

12. minor, phone: the no-model and mirror icons wrap onto their own line (`.plain` flex-wrap); keep the icon with the first word. The phone pictures catch the fixed bottom bar halfway down the page, over the current question; render them with the bar at the bottom or hidden so the reference shows the question.

13. minor, mustard: "Go on" on the paused card uses the Yes style. Mustard is "what waits for you", so it is defensible, but 8-waiting keeps `.btn.yes` for Yes only. Owner decision; otherwise a plain `.btn`.

## Needs a human decision

8 (question typeface) and 13 (Go on in mustard). Everything else is a drawing fix.

## Fixed after review

- Major 1: `mark.src` now has `source-pale` behind the exact words; the maroon line stays as a second cue.
- Major 2: added the "After a yes, and after a no" state (tick, "On file", Undo; "Not kept", Undo; focus note).
- Major 3: the thread is a polite `role="log"`; the suggestion block announces one sentence ("2 suggestions"); the note says focus stays in the answer box.
- Major 4: `5-add.html` "Answer questions" now reads "Sosia asks about your career. 5, 20 or 45 minutes, and you can stop any time." (pictures re-shot).
- Minor: the current-question line uses `twin-text` (readable in dark); Yes/No carry accessible names naming their suggestion.
- Left for the owner: question typeface (italic serif vs upright sans) and whether "Go on" keeps the mustard yes style. The other minors are carried to visual-qa.
