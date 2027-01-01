# Holding a paper, and the way back

Brief I of the career plan. It comes after brief A (`../career-marks/`) and before brief C. rt-55 builds the first part, rt-44 the second. One rendition, now `v2`: the first design review changed it, section 8. Everybody and everything in it is made up.

**The tests.** *Holding:* the owner finds a paper that was held by mistake, looks at it and lets it go, without asking what holding means. *The way back:* the owner knows what they would lose before anything happens, and what to install afterwards.

**How it was made:** Frame0, openai-image and mermaid are not there, so those steps did not run. The pictures are HTML rendered by headless Chromium, as in brief A. The approved drawing is unchanged.

## 1. Holding a paper

**One button, three places, the same words.** They come from one file, `source/hold.js`.

| State | On its line under Added lately | In the list before Read my papers | On the opened paper | Button |
| --- | --- | --- | --- | --- |
| not looked at yet | Not looked at yet | **Does not go yet.** Sosia has not looked at it. | Sosia has not looked at this paper yet. It is not read before that. | Hold this paper |
| free | what stands there today | **Goes to your Claude.** | Your twin uses this paper. | Hold this paper |
| held by you | Held pill, "You held it." | **Does not go to your Claude.** + the same | the same | Let it go |
| held by its words | Held pill, "It looks like health, legal or tax." | the same | the same | Let it go |
| about someone else | Held pill, "It seems to be about someone else." | the same | the same | Let it go |
| not sure | Held pill, "Sosia is not sure, so it is held." | the same | the same | Let it go |
| let go, just now | Let go. Your twin may use it again. | **Goes to your Claude.** | as on its line | Hold this paper |
| being saved, over 240 ms | unchanged | unchanged | unchanged | Holding… / Letting go… |
| not saved | unchanged; under it: cross, "**Not saved.** It is not held (or: It is still held), and nothing was changed." | the same | the same | as before, and Try again |

What holding does, once per place: "A held paper is not read and not searched, and nothing from it is shown or used. What was found in it goes, and comes back when you let it go." The opened paper adds: "What your Claude has read before cannot be called back." Under Added lately, where most holding is done, it is short: "Hold a paper, and your twin leaves it alone until you let it go." Each button is tied to its sentence (`aria-describedby`).

- `health`, `legal` and `tax` have one sentence. It names no illness and quotes nothing.
- "Read it for me" is not there on a held paper or one not looked at; "Read and mark" is not there on a held one. The hold button comes first in the row, so it stays where it is when the others go.
- A paper not looked at can be held already.
- The button is as wide as the longest of its words and keeps the focus. A line let go stays in its list until Add is left: its button puts it back.
- **One press counts once.** A key held down and the second half of a double click do nothing, and a saved line takes no press for 400 ms. The room of "Not saved" and of the buttons that go stays until another line is pressed; then the window moves with the page, so nothing slides under the pointer.

**The held list on Add** stands after the ways to add and before the setup parts, above Added lately. After the update, dozens of papers can be held by their words, and this is where the owner finds the wrong ones.

- The count is in the heading: "Held papers, 40". It changes at once.
- **The name opens the paper,** here and under Added lately. "scan-011.txt" does not say whether to let it go.
- No Held pill on each line: the heading says it. The pill stands where held and free papers are mixed.
- **Order: not sure, about someone else, health, legal or tax, held by you.** The ones Sosia is least sure of are the ones the owner may want back.
- Ten at a time: "Show 10 more", "10 of 40 shown". The focus goes to the first new name.
- A paper held further down the page changes the count at once and gets its line here the next time Add is opened, so nothing is pushed down.
- None held: "None is held. Hold one on its line under Added lately, or when you open it."
- Being fetched: "Opening…". Could not be fetched: "**Sosia could not list the held papers.** They are still held, and nothing was changed.", Try again. Never a zero. When it comes after that, the focus goes to the heading and the count is said.
- A copy of GigRadar: no button to hold a paper anywhere, one sentence, and the way to Settings, Your records.

**The first look after the update.** Under the heading "Held papers, 3 so far": "Sosia is still looking at your papers, 38 of 142.", a bar, and "It holds what looks private, on this computer, before anything more is read. No paper is read before Sosia has looked at it. You need not wait here." Stopped: "Sosia looked at 38 of 142 papers. It goes on when Sosia starts again." Nothing found yet: the same, and "None is held so far."

**The opened paper.** The part "Holding this paper" comes after its words and before "Who may see it". Held, its words are not shown. "Show it to me" shows them with "Shown to you only. It is still held: it stays out of every answer.", as a held recording does today (D48). When it is held their room stays, and when it is let go they come back at a press ("Show its words"), so holding and letting go never move the button; asking for the words does. Opened from a quoted passage, the part is called "Holding the paper it comes from" and names the paper. Under 1100 px the paper lies over the page, and the page behind it cannot be reached (`inert`). Between 761 and 1099 px a part of it can still be seen: it is pale, and a press on it closes the paper.

## 2. The way back, in Settings, Your records

Under Back up and move, with the heading "Before the last update".

| State | What stands there |
| --- | --- |
| offered | which Sosia changed the twin and when; "Sosia first shows you what you would lose. This is about the update only, not about going back to the copy from GigRadar."; the button **Go back to how it was before the update** |
| counting | "Counting what you would lose. Nothing is changed." |
| could not count | "**Sosia could not count what you would lose,** so it does not offer to go back. Nothing was changed." **Try again**. No report, no zeros, no Go back |
| the report | opens under it; see below; then **Go back** |
| asked | in the page, under that button: "Go back to how it was before 4 January 2027? You lose what came after the update. Once it has begun it cannot be stopped." **Cancel** (first, has the focus), **Go back to before the update**. Escape is Cancel |
| running | "Going back. This cannot be stopped now. Keep Sosia open." No button |
| failed | "**Sosia could not go back.**", why, "Your twin is as it is now, and nothing was changed.", **Try again**, which asks again |
| nothing to go back to | "There is nothing to go back to. No twin from before an update is kept here." |
| another device | "Going back to how it was before the update is done at the computer Sosia runs on." |
| a copy of GigRadar | one line, no button |

**The report** has one line for each kind. Zero is written ("No held papers").

1. yeses you gave
2. things taken in automatically
3. places where you used something. "Counted in the two lines above, too."
4. papers you added
5. held papers (D81). "The older Sosia does not know about holding. It may read them and show what is in them."

Under the list: "Lost too, but not counted: noes you gave, recordings you added or held, and anything else you changed."

What stays: what was forgotten stays forgotten; today's twin is kept aside. Then: the version to install, and that this version leaves the twin alone.

**After it: the whole window is one page** (`gone-back.html`), with no menu. "Your twin is as it was before the update. This version of Sosia leaves it alone until you ask for the update." Close Sosia; install version 0.13.0, with the address as text; open it again. Then "Update again", the only thing that can be pressed, with what it does not bring back. It runs, or fails with the twin as it was. On another device: the title and one line.

Going back is ink on paper: not mustard, and not the red-brown of errors. Only a failure is.

## 3. Movement

Only `note-saved`, `row-open` and `error`, each with a line `on_holding` in `motion.yaml`. The count, the pill, the bar, running and the closing page do not move. No new class.

## 4. Keys and screen reader

- The button's name has the paper: "Let it go: scan-004.txt". The result is said once, politely; not saved is an alert.
- Focus: hold and let go, on the button. Nothing with the focus stands under the phone's bar (`scroll-padding-bottom`); the question and a failure are scrolled into view whole, and when the window is too small for that, the button with the focus is. A line that was not saved scrolls its message into view. Ten more, on the first new name. An opened paper, on its title; closed, back on the name. The report, on its heading. Asked, on Cancel; Cancel and Escape, back. Running, on the line. Failed, on Try again. Done, on the title; the window's title changes too.
- 38 of 142 is said at the start, at most every 30 seconds, and at the end.

## 5. The files

`add.html`, `states.html`, `settings.html`, `gone-back.html` open from disk and work when pressed; addresses in `source/README.md`. Pictures: `v2-<what>-<1440 or 390>-<light or dark>.png`. `source/shoot.mjs` makes them and runs every check: 164 pictures looked over (cut words, targets of 44 px, sideways scrolling, axe-core), 287 more at 320, 1100, 1280, text at 200 %, zoom at 200 %, forced colours, and 167 looks at the presses. All good.

## 6. For the builders

**rt-55**
- `GET /api/papers/held` must give the order above, and its cursor must follow it. The story names the route without an order.
- **"Show it to me" is part of rt-55 and may not be left out.** At this release it is the only way to judge a paper Sosia was not sure about. It needs the owner's own read of a held paper, like `show=1` for a recording; neither rt-54a nor rt-55 names such a route. Never for a program or another person.
- After a reading, one sentence with both numbers: "3 suggestions wait for you. 14 places where you used something are on the timeline, with `?`." It is the sentence of rt-55 and stands where the result of a reading stands today; it is not drawn here.
- The status lines stand outside `main`, because `main` is `inert` under an open paper on a small window.
- Every line of Added lately needs the hold of its paper; `AddedDocument` has none today. Holding an original holds its copies too, so their lines change with it.
- The hold wins over "Who may see it": a held paper is shown to nobody, also when Public is chosen. The sentence of the hold part says so; the choice stays as it is for later.
- A failed "Show 10 more" keeps the lines and says so under the button, with the words of "could not list". Not drawn.
- Names in both lists are links to `?open=`. Escape in the panel puts the focus back on the name.
- The part of the opened paper appears wherever the panel's source is a document, also for a quoted passage (`sourceOf`).
- `Marks.tsx`: Held must be the short dashed pill (brief A).
- `look.going` false while `looked < all` is the state "stopped".

**rt-44**
- `lost.yeses` of rt-43 counts every accepted suggestion, also the automatic ones. What was taken in automatically is never called a yes, so show `yeses - automatic`. `ties` overlaps with both; its small line says so.
- Noes, and recordings added or held, are not in rt-43's `lost`. The line "Lost too, but not counted" is needed until they are; then each gets its own line in the list.
- If the counts cannot be had, going back is not offered.
- The day in the text is the stamp of the snapshot; the version is `installVersion`.
- Settings has no groups yet at release (b): there it is a section of its own just before Automatic backups, with the same heading.
- After going back, the page stands for every address, also after a restart. After Update again: the window as before, focus on its title.

## 7. Gates

The owner gave a standing yes for what the drawing lacks (D8), so the design agent chose at each gate.

| Gate | Chosen |
| --- | --- |
| Where to run | in this thread (`sequential`): one topic, nothing beside it |
| Before drawing | both constraint passes ran; where the drawing differs, `constraints.md` says why |
| Which rendition | `v2`, the only one. `v1` is in the history of this branch |

## 8. What the first review changed

Report: `.pHive/audits/design-review/2026-12-31T132136/report.md`, by three reviewers who did not draw it: 2 blocking, 12 significant, 10 cosmetic.

| Finding | Answer |
| --- | --- |
| B1 focus under the phone's bar | Fixed, and checked at every press and Tab |
| B2 the list of losses is not complete | "papers you added"; the line of what is not counted; the question no longer says "listed above" |
| S1 judging a paper needs "Show it to me" | It may not be left out: section 6 |
| S2 "waits for you" asks for an answer that is not there | The words ask for nothing now. One button stays; there is no "Keep it held" |
| S3 sentences that are not always true | "Your twin may use it again."; "before anything more is read" |
| S4 two ways back side by side | One sentence says which this is |
| S5 fetching and failing not drawn | Four states added |
| S6 a double press counts twice | One press counts once |
| S7, S8, S9 page behind, names, what holding does | `inert`; names are links and get the focus back; `aria-describedby` and a short line |
| S10, S11, S12 fades | Focus outside the fade; only changed words fade; question and failures fade |
| C1 three buttons called Go back | Kept: the first name is fixed by the call, "Go back" by rt-44 |
| C2 what was read before | One sentence on the opened paper |
| C3 to C10 | Done; C3 in section 6 |

**The second review** found all of these resolved. New, and fixed: a message of "Not saved" out of sight at the window's edge; Cancel half under the bar in a very small window or with large text; the paper that covers only a part of the page from 761 to 1099 px; the focus when the window gets narrow; a held key on "Update again"; the room at the end of the page; old words flashing while saving; "Not saved" standing twice; "Show 10 more" wiping it; the hidden focus of "Show its words"; "Try again" of the list, which did nothing.

It ended with **approved** and five small notes, all taken: the first look with nothing held yet, a sentence on the closing page that was wrong a day later, two notes for rt-55, and two words of this brief. Report: `.pHive/audits/design-review/2026-12-31T134852/report.md`.

**Found by looking at the pictures afterwards, and fixed:** a strip of the page behind under an opened paper on a phone; "Going back." without its frame; the copy of GigRadar with "Your twin holds its own records" above it.

**Not done:** Frame0, openai-image and mermaid; a real screen reader; a real phone; trying it with people. The tab bar of the shell runs off the edge at 320 with text at 200 %: that is the shell's, not this drawing's.
