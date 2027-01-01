# Work Report: Design Review — 2026-12-31T132136

**Reviewed:** `.pHive/design/career-hold/`: brief, constraints, the four pages, the `v1` pictures, light and dark, at 390 and 1440
**Artifact target:** design
**Request:** `rt-32-brief-i-hold-and-way-back`, for the builders of rt-55 and rt-44
**Merged from:** accessibility (A1 to A9), motion (M1 to M9), design (this reviewer). The numbers in brackets say where a finding comes from. The first two were taken over as reported and not measured again.

## Findings

Files are under `.pHive/design/career-hold/`.

### Blocking
- `settings.html:the question, and Try again after a failure` — **B1.** On a phone (390x844 and 320x568) these buttons get the focus under the tab bar, so the owner cannot see what Enter will press. At 1440 the lower edge of the question is cut too. On Add at 390, Tab also lands under the bar. (A1, A2) [blocking] [accessibility]
- `source/back.js:report and question` — **B2.** The list of what would be lost is not complete, but the question says "You lose what is listed above". Also lost, and in no line: the noes given since the update (they are only in `suggestions`, so those things would wait again), recordings added since, and recordings held since. rt-43 counts only yeses, documents, ties, automatic ones and held papers, and `added` is documents only, while the line says "things you added". The brief's own test for the way back is that the owner knows what they would lose. (new) [blocking] [design]

### Significant
- `add.html:the opened paper` and `brief.md:6, rt-55` — **S1.** Finding a wrongly held paper rests on "Show it to me": "scan-011.txt, Sosia is not sure" cannot be judged otherwise. But rt-54a and rt-55 have no route for the owner's own read of a held paper, and the brief lets the builder leave the button out, "nothing else changes". Without it the name opens a panel that says only "Its words are not shown here", and the first test of the brief fails. (new) [significant] [design]
- `source/hold.js:unsure` — **S2.** "Sosia is not sure, so it waits for you" asks for a decision, but only one answer exists: Let it go. An owner who agrees with the hold cannot say so. The paper stays first in the list with the same sentence for good, and a list of 40 never gets shorter for its real purpose. Today the only way is to let it go and hold it again, which frees a private paper for a moment. (new) [significant] [design]
- `source/hold.js:BACK` and `add.html:the first look` — **S3.** Some sentences are not always true. "What was found in it is back" is said for papers that were never read, so nothing was found; most papers held at the first look or when added are like that. It is also wrong where a passage quotes a held recording too: that stays hidden (rt-54a). And "before anything is read" is wrong for papers read before the update. (new) [significant] [design]
- `settings.html:Your records` — **S4.** Two ways back stand side by side: "Going back. You can go back until 13 January 2027 ... Go back to the copy" and "Before the last update. You can go back ...". Nothing says how they differ, and both speak of a list of losses. The owner can take the wrong one. (new) [significant] [design]
- `add.html:held list` and `settings.html:report` — **S5.** Two things that come from the server have no drawing for "being fetched" and "could not be fetched": the held list, and the way back with its counts. If the counts fail, no report may stand there with zeros, and going back may not be offered. The question's "Try again" does not cover this. (new) [significant] [design]
- `add.html, states.html, settings.html:pressing twice or holding a key` — **S6.** One press can count as more. Enter held down flips the hold about 19 times a second; a double click on Hold undoes it; a double click on Try again takes the message away, things slide, and the second click holds another paper; a double click on Cancel asks again, and on the opener opens and shuts the report. (A4, M1, M2, M3) [significant] [accessibility, motion]
- `add.html:the opened paper on a phone` — **S7.** The paper covers the page, but the page behind it can still be reached with keys and a screen reader. (A3) [significant] [accessibility]
- `add.html:Escape, and opening a free paper` — **S8.** Escape on a paper opened from Added lately puts the focus on the body. How a free paper is opened is not drawn: its name is plain text there, while the page says "or when you open it". (A6, seen in the pictures too) [significant] [accessibility]
- `source/hold.js:button` — **S9.** What holding does is not tied to the button. On Add it stands two sections above Added lately, where most holding is done. (A5) [significant] [accessibility]
- `add.html:Show its words` — **S10.** The focus goes inside the part that fades in, against `row-open` in `motion.yaml`. (M6) [significant] [motion]
- `source/hold.js:panel` — **S11.** Words that did not change fade in again on "slow" and on "failed". (M4) [significant] [motion]
- `settings.html, gone-back.html:question and failures` — **S12.** They do not fade in, though `motion.yaml` says they do. (M5) [significant] [motion]

### Cosmetic
- `settings.html:the three buttons` — **C1.** "Go back to how it was before the update" only opens the report, "Go back" only asks, and "Go back to before the update" does it. The first sounds the most final. The sentence above it helps, so this is not alarming, only more words than needed. The first name is fixed by the request. (new) [cosmetic] [design]
- `source/hold.js:held papers already read` — **C2.** Holding does not call back what an earlier reading already sent to the owner's Claude. The page is silent on it, and an owner who holds a tax paper may think it does. (new) [cosmetic] [design]
- `brief.md:1 and 6, rt-55` — **C3.** Two things for rt-55 are missing or loose: the sentence with both numbers after a reading ("3 suggestions wait for you. 14 places ...") is not drawn or named, and the order of the held list is only in the brief, while the story's route does not give one. (new) [cosmetic] [design]
- `add.html:opened from a passage, held` — **C4.** The panel then reads "Evidence. Its words are not shown here." and gives the name of the paper only further down, so "its" has nothing to point to. (new) [cosmetic] [design]
- `add.html:panel` — **C5.** A screen reader hears only "Source" when a paper opens. (A7) [cosmetic] [accessibility]
- `add.html:Added lately` — **C6.** "Read and mark" and "Read it for me" repeat without the name of the paper. (A8) [cosmetic] [accessibility]
- `add.html:Who may see it` — **C7.** The middle radio is smaller than the others. The pictures show it at 1440 too, not only at 390. (A9) [cosmetic] [accessibility]
- `source/add.html:redraw` — **C8.** The button is replaced twice per press, so its outline blinks. (M7) [cosmetic] [motion]
- `settings.html:running` — **C9.** Running is shorter than the question, so the page jumps. (M8) [cosmetic] [motion]
- `settings.html:report` — **C10.** The report fades in when the page loads with it open. (M9) [cosmetic] [motion]

## Changes Made

None.

## Remaining Issues

What to do, in this order.

1. **B1.** Give the page the `scroll-padding-bottom` the app has (`web/src/app.css:1608`). Scroll the whole question, or the whole failure with its button, into view, not only the focused button. Let `shoot.mjs` check after each press and each Tab that nothing covers the focused element.
2. **B2.** Write under the list what is not counted: "Also lost, and not counted here: the noes you gave, and recordings you added or held." Call the fourth line "papers you added". Change the question to "You lose what came after the update." Better still, let rt-43 count noes and recordings; note that for its builder. The sentence is needed until then.
3. **S1.** Say in the brief that the owner's own read of a held paper belongs to rt-55 and may not be left out: at this release it is the way to judge a paper. Name the route it needs.
4. **S2.** On a paper held by its words, offer "Keep it held" beside Let it go, at least on the opened paper. It writes the owner's hold (`holdPaper`, `by: owner`), the line then says "You held it" and moves to the end the next time. If one button must stay the only one, change the words to "Sosia is not sure, so it holds it", which asks for nothing.
5. **S3.** Say "Let go. Your twin may use it again." in every case, or name what is back only when something is. Change `on_holding` in `motion.yaml` with it. In the first look, say "before anything more is read".
6. **S4.** One sentence in the new part, for example: "This is about the update of Sosia, not about the copy from GigRadar." The approved part stays as it is.
7. **S5.** Draw both: "Opening…", and "Sosia could not list the held papers. Nothing was changed." with Try again. For the way back: "Sosia could not work out what you would lose, so it does not offer to go back." with Try again.
8. **S6.** Ignore a repeated key. After a press, take no second one on the same spot for a moment, also when another button has come to stand there. Keep the message and its room until the new answer is there.
9. **S7, S8, S9.** Make the page inert under a paper that covers it, with the status lines outside it. Make the name under Added lately the link that opens the paper, and give it the focus back. Tie the sentence to the button with `aria-describedby`, and repeat it in short above Added lately. Note all three for rt-55.
10. **S10, S11, S12.** Put the focus on something outside the fade. Fade only words that changed. Fade the question and the failures, or change `motion.yaml`.
11. **C1 to C10** can go in the same round. For C2, one sentence is enough: "What was read before you held it cannot be called back." For C4, put the name of the paper first.

**Questions for a person:** none has to be answered first. S2 adds a button to "one button, three places"; the standing yes (D8) covers it.

**Checked and right:** every state of the request is there. The held list comes above Added lately, with the unsure ones first. Reasons are plain and quote nothing. Let it go can be taken back on the same spot. "Read it for me" is gone where it must be. `yeses - automatic` fits rt-43. Cancel comes first. Going back is neither mustard nor the colour of errors, and Held is the dashed pill. The closing page has one button that works. Light and dark read equally well at both widths.

## Summary

The drawing is calm, short and inside the approved look, and all the states that were asked for are there. The approach is right and nothing has to be drawn anew. Two things must change before it is built: the focus hidden under the tab bar at the one step that cannot be stopped, and a list of losses that leaves out noes and recordings while the question says it is complete. After those, the most useful changes are for the owner with 40 held papers: they must be able to look inside one, and to say "keep it". The rest is care with double presses, focus and fades.

## Verdict

needs_revision
