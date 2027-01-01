# Read my papers

Brief C of the career plan. It stands on brief A (`../career-marks/`) and brief I (`../career-hold/`). rt-74 builds the reading, rt-70 the pages of a website, rt-73 does the work in the server. One rendition, now `v2`: the first design review changed it, section 10. Status: **approved** by the second pass (`.pHive/audits/design-review/2026-12-31T192500/report.md`). Everybody and everything in it is made up.

**The test.** The owner said: "I'm not going to go through a thousand freaking items and click yes on them." So: one press starts it, it runs by itself, it says how far it is and what it found, and at the end only what the sources disagree about asks for an answer. Before the press it says how many papers go to their Claude, and which do not.

**How it was made:** Frame0, openai-image and mermaid are not there, so those steps did not run. The pictures are HTML rendered by headless Chromium, as in briefs A and I. The approved drawing is unchanged.

## 1. Where it stands

On Add, under the box for files and the ways to add, before Held papers. At 1440 the sources are on the left and the reading on the right; at 390 the reading comes first, and it is first in the page's order at every width. While it reads, Stop stays in sight on the phone, above the bottom bar, wherever the page is. When the state changes while the page is open, that bar stays and changes its words and its button ("Waiting at 38 of 131", Go on now; "131 papers are read", See what was found), so nothing in view moves and the news is seen. Opened later in a state that is not running, there is no such bar: the button stands in the card. In a window lower than 480 px it always does.

What a number or a line opens (a list of papers, the pages of a website) stands under both, one at a time, at full width.

**The numbers add up.** 142 papers have not been read: 131 go, 4 are held, 7 are close versions. So it runs from "Paper 1 of 131" to "131 papers are read". The stories write "Paper 38 of 142" as the form of the sentence; the second number is always what goes, `read + left` of rt-73, or the count would stop before its end. "Paper 38" is the one being read, so 37 are done and the bar stands at 37. "Stopped after 38" means that 38 are done. A paper that could not be read counts as done, or the bar could not reach its end.

**After the end, more papers.** As soon as something can go again (pages taken, a file dropped, a held paper let go, a close version asked for), the card is "2 more papers have not been read for where things belong." with **Read my papers**, and the last receipt stands under it as one line with its links. That reading counts for itself: "Paper 1 of 2". If nothing can go any more, the receipt is back.

## 2. The reading

| State | What stands there | Button |
| --- | --- | --- |
| before | "142 papers have not been read for where things belong." **131 go** to your Claude, with their whole text. **4 are held** and do not go. **7 are close versions** of a longer one: offered, not read. | **Read my papers** |
| not started | the same, and "**The reading did not start.** Nothing was sent, and nothing was changed." | Try again |
| another model | "131 go to the model on this computer"; "Their text stays on this computer." | as before |
| some not looked at yet | one line more: "2 wait: Sosia looks at them first." | as before |
| more papers after the end | "6 more papers have not been read for where things belong.", the last receipt in one line | Read my papers |
| running | "Paper 38 of 131", its name, the bar, "About 2 hours left, going by the papers so far.", "Found so far: 6 jobs, 41 technologies", Which papers | Stop |
| running, some not read | "1 paper could not be read so far." | Stop |
| running, under five papers | "How long it takes can be said after five papers." | Stop |
| after a restart | running, and "Sosia was closed and opened again. The reading went on by itself." | Stop |
| not stopped | running, and "**Not stopped.** It is still reading. Press Stop again." | Stop |
| stopped by the owner | "Stopped after 38 of 131 papers"; what was found is kept; "You stopped it, so it waits for you, also when Sosia starts again." | Go on |
| the plan's limit | "Waiting: the plan of your Claude is used up for now"; what is kept; "Sosia tries one paper every hour, next at 15:10. When that works, it goes on by itself." | Go on now, Stop trying |
| not signed in | "Not finished: your Claude is not signed in"; what is kept; where to sign in | Go on |
| offline | "Not finished: Sosia cannot reach your Claude"; what is kept; look at the connection | Go on |
| a model on this computer is off | "Not finished: the model on this computer is not running"; start it there | Go on |
| any other cause | "Not finished: the reading stopped"; Sosia's own sentence; what is kept | Go on, Choose in Settings |
| no model, before | "142 papers wait, but nobody is chosen to read"; the three numbers, "131 would go to the one you choose"; nothing was sent | Choose in Settings |
| no model, later | "Not finished: nobody is chosen to read"; what is kept | Choose in Settings |
| all read, being put together | "131 papers are read. Now Sosia puts together what was found"; on this computer, a few minutes | none |
| finished | the receipt, below | none |
| some not read | "Finished: 128 of 131 papers are read", the receipt, **3 could not be read** | in the list: Read these 3 again |
| nothing to read | "All 142 are read." | none |
| no papers at all | "There is nothing to read yet." | none |
| first look going on | "142 papers can be read soon": Sosia looks at each on this computer first (D69) | none |
| copy of GigRadar | "Reading waits: this twin is a copy", why, and where to make it your own. The sources are shown | none |
| being fetched, not fetched | "Opening…"; "Sosia could not look at your papers", nothing was changed | none; Try again |

"It can take hours" stands there from 20 papers on. The line for held papers is always there ("None is held."), and so are the filters Going and Held: the first paper held moves nothing.

Only "Finished" has no bar. Every state that is not the end starts with Waiting, Stopped or Not finished, and keeps the bar where it is.

**The receipt** is about this reading. "Found: 9 jobs, 63 technologies.", then three links: "214 lines taken in automatically", "5 questions", "180 with one source so far". Under it: "Only the questions ask for you: your sources disagree there. The rest you can look at, or leave." Then what was not read: could not be read, held, close versions. With no question: "Nothing asks for you." While passes are shut the first line is not there, never "0 lines", and the sentence is "What was found waits with ?. One yes on the card of a job takes that job. There is no hurry."

**The lists.** One list with a filter: Going, Held, Close versions, Could not be read. A number in the card opens it at its filter. Going is in the order of reading: about work first. Each line has the sentence and the button of brief I (`Hold.does`, `Hold.button`); with nobody chosen, "Would go to the one you choose." Holding one lowers the number that goes at once, in the card, in the filter and in Held papers; the line stays where it is, so it can be let go again. Ten at a time, with a field to find a paper by its name.

- Close versions: "**Offered, not read.** Close to resume-2024.docx, which is longer.", **Read this one too**. It joins the others and can be left out again. After the end it is one more paper to read.
- Could not be read: each with its reason, and one button for all of them.

## 3. What is in

Resumes, LinkedIn export, your website, certificates, what you said, notes and other papers. Each says how many are in, read and not read. A kind that is missing says "not added yet", with Add. LinkedIn's export is "taken in line by line": the model does not read it. Small lines say why something was not read (close versions, held).

A certificate with no paper: "Harbour safety: The certificate itself is not on file. Add the paper." Its paper is held: "held, not shown". More than three: three, then "Show 5 more" as in the lists (not drawn).

## 4. Home

One line under the title: while it reads, while it waits (limit, not signed in, offline, no model), and the receipt with its three links until it is closed. Nothing when the owner stopped it: they know. Its links land on Read my papers, the title of the card at the top of the window and with the focus. The rest of Home is the approved one.

## 5. The pages of a website

It opens from the line "Your website". Until rt-70 the button is not there (`before-website`): "4 pages in, none read. Add another page by its address."; that sentence stays beside the button later.

| State | What stands there |
| --- | --- |
| address | one field; "Sosia looks one step further on the same site, never on another, and lists 60 pages at most." |
| closed meanwhile | it goes on. The line "Your website" says how far: "Looking for the pages of marlo.example.", "12 pages found. Tick the ones you want.", "Taking page 4 of 12.", "9 taken, 1 not."; its button is **Open** and leads to where it was |
| looking | "Looking for the pages of marlo.example. This may take some minutes. You may leave this page and come back.", Stop looking |
| list | "12 pages on marlo.example. Tick the ones about your work.", title and address, all ticked, **Take 12 pages**, All, None |
| on file already | says so, not ticked |
| nothing ticked | "Take no page", "Tick the pages you want." |
| cut at 60 | "There are more than 60. These are the first 60; add others by their address." |
| one page | "One page on marlo.example", **Take 1 page**, no All and None |
| no text without scripts | "This page shows nothing without scripts. Save it and add the file." |
| leads to another site | "Not opened. marlo.example leads to another site, robins-shop.example." |
| not reached, no address | what is wrong, nothing was taken; the field keeps what was typed |
| taking | "Taking page 4 of 12. You may leave this page. It goes on." |
| some failed | "8 taken." with the way to have them read, then "1 could not be read:" ("were not taken", when one leads to another site), each with its reason; Try again where that can help |
| taken | "12 taken. They are on file now, but not read for where things belong.", Go to Read my papers |
| copy of GigRadar | opens and says why it cannot take pages |

The button to take them stays in sight under the list. Addresses are never cut: they go on in a second line.

## 6. Movement

`papers-read` is new in `motion.yaml`: the bar goes on by one paper and only when it is done; the words of another state fade in. With another total (one held, pages taken) bar and number are at their new place at once. The rest is `row-open`, `note-saved` and `error`. No new class. The line on Home does not move.

**Nothing is drawn anew where one thing changed.** Titles, filters, fields, Close and what was typed stay the same elements; only what is new fades. When the card grows, the pressed line, or what is in view, keeps its place in the window.

## 7. Keys and screen reader

- Start: the focus goes to Stop. Stop: to Go on. A failure: it stays on the button.
- It ends or stops by itself: said once, with the cause and that what was found is kept. If the focus was in the card it goes to the title; elsewhere it stays where it is, also in an open list and while papers get done. On the phone the bar's button keeps it.
- How far it is, is said at every tenth of the way, not at each paper.
- A number opens its list: the focus goes to the list's title; Escape and Close bring it back to the number. The website: to the field, the line that says what is happening, the list's title, the result, but only if the focus is still in that part; else it is only said. Escape brings it back to its button.
- Escape works inside the opened part only. In a filled search field it clears the field first.
- One press counts once: the second half of a double click, a held key, or a second Enter within 400 ms does nothing, neither on the same button nor on what stands there next.
- Nothing with the focus stands under Stop, the bar or the button that takes the pages. With text at 200 % on the phone that button stands in the text.

## 8. For the builders

**rt-74**
- `GET /api/reading` needs, beside the state: the kinds with in, read, not read; the name of the paper being read (not in `reading.json`, which holds no names); what was found so far; when it tries again; that it went on by itself; the reasons of what could not be read; the name of the chosen model and whether it runs on this computer.
- `stopped` in `ReadingState` is Sosia's own sentence. The page needs the cause as a code too (rt-73):

| Code of `ModelError` | Card |
| --- | --- |
| `too_many` | the plan's limit |
| `not_signed_in` | not signed in |
| `offline` | offline |
| `model_not_running` | a model on this computer is off |
| `no_model` | no model |
| `bad_key`, `unknown_model`, `unsafe_tools`, `failed`, three failures in a row | any other cause, with Sosia's sentence |

- `POST /api/reading/start` when it was stopped and when more papers came is the same call; the count for this reading alone (`Paper 1 of 2`) must come from the server.
- Three papers are read at a time (`AT_ONCE`). The name shown is the one that was begun first. Stop ends all three; they are asked again later.
- **"Read this one too" and "Read these 3 again" cannot be built with the routes as planned.** They need a way to name papers in `POST /api/reading/start`; the story has none.
- The receipt on Home needs to know that it was closed.
- "Add the paper" and "Add" open the choice of files; "Add something you said" goes to Just talk.

**rt-73**
- A paper that could not be read counts as done in `read + left`, and its number is given out beside it.
- "Stop trying" at the limit is `stopReading`: `byOwner` becomes true and the hourly try ends.

**rt-70 and rt-69**
- "You may leave this page", "Taking page 4 of 12" and Open need a state that can be asked for: looking, the list, taking n of m, the result. rt-69 has two calls with one answer each. Until it has such a state, the words are "Keep this page open" and "Taking 12 pages", and closing the part asks nothing and stops nothing.
- A page can go to another site only when it is taken. Then it stands under what was not taken, with no Try again.

## 9. Gates

The owner gave a standing yes for what the drawing lacks (D8), so the design agent chose at each gate.

| Gate | Chosen |
| --- | --- |
| Where to run | in this thread (`sequential`): one topic |
| Constraint passes | not run: the story's call does not ask for them |
| Which rendition | `v2`, the only one. `v1` is in the history of this branch |

## 10. What the first review changed

Report: `.pHive/audits/design-review/2026-12-31T143333/report.md`, by three reviewers who did not draw it: 3 blocking, 13 significant, 9 cosmetic. "Paper 38 of 131" was judged right. Second pass: `.pHive/audits/design-review/2026-12-31T192500/report.md` (**approved**, 0 blocking, 0 significant, 0 cosmetic).

| Finding | Answer |
| --- | --- |
| B1 a double press on Hold undid itself | 400 ms of rest for each line, for all four buttons |
| B2 nothing said when it stops by itself | One sentence for each cause; on the phone the bar stays and says it |
| B3 no way to read what comes after the end | "2 more papers have not been read", section 2 |
| S1 leaving the website's part | It goes on, and its line says how far. What rt-69 lacks is in section 8 |
| S2 causes without a card | Two more cards, and the table in section 8 |
| S3 numbers that did not agree | Every number is counted from one list of papers; a check adds them up in every state |
| S4 the end did not say what was found | It does; with passes shut it says what waits |
| S5 to S7 redrawn parts, moved buttons, taken focus | Sections 6 and 7 |
| S8 to S13 | Done; S10 is said at every tenth |
| C1 to C9 | Done. C7: a line's button has one width, the bar stands right under the title in every state; the title may take two lines |
