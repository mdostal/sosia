# Read my papers

Brief C of the career plan. It stands on brief A (`../career-marks/`) and brief I (`../career-hold/`). rt-74 builds the reading, rt-70 the pages of a website, rt-73 does the work in the server. One rendition, `v1`. Everybody and everything in it is made up.

**The test.** The owner said: "I'm not going to go through a thousand freaking items and click yes on them." So: one press starts it, it runs by itself, it says how far it is and what it found, and at the end only what the sources disagree about asks for an answer. Before the press it says how many papers go to their Claude, and which do not.

**How it was made:** Frame0, openai-image and mermaid are not there, so those steps did not run. The pictures are HTML rendered by headless Chromium, as in briefs A and I. The approved drawing is unchanged.

## 1. Where it stands

On Add, under the box for files and the ways to add, before Held papers. At 1440 the sources are on the left and the reading on the right; at 390 the reading comes first, and it is first in the page's order at every width. While it reads, Stop stays in sight on the phone, above the bottom bar, wherever the page is. In a window lower than 480 px it stands in the text.

What a number or a line opens (a list of papers, the pages of a website) stands under both, one at a time, at full width.

**The numbers add up.** 142 papers have not been read: 131 go, 4 are held, 7 are close versions. So it runs from "Paper 1 of 131" to "131 papers are read". The stories write "Paper 38 of 142" as the form of the sentence; the second number is always what goes, `read + left` of rt-73, or the count would stop before its end. "Paper 38" is the one being read, so 37 are done and the bar stands at 37. "Stopped after 38" means that 38 are done.

## 2. The reading

| State | What stands there | Button |
| --- | --- | --- |
| before | "142 papers have not been read for where things belong." **131 go** to your Claude, with their whole text. **4 are held** and do not go. **7 are close versions** of a longer one: offered, not read. | **Read my papers** |
| not started | the same, and "**The reading did not start.** Nothing was sent, and nothing was changed." | Try again |
| another model | "131 go to the model on this computer"; "Their text stays on this computer." | as before |
| new papers later | "7 new papers have not been read for where things belong." | Read my papers |
| running | "Paper 38 of 131", its name, the bar, "About 2 hours left, going by the papers so far.", "Found so far: 6 jobs, 41 technologies", Which papers | Stop |
| running, under five papers | "How long it takes can be said after five papers." | Stop |
| after a restart | running, and "Sosia was closed and opened again. The reading went on by itself." | Stop |
| not stopped | running, and "**Not stopped.** It is still reading. Press Stop again." | Stop |
| stopped by the owner | "Stopped after 38 of 131 papers"; what was found is kept; "You stopped it, so it waits for you, also when Sosia starts again." | Go on |
| the plan's limit | "Waiting: the plan of your Claude is used up for now"; what is kept; "Sosia tries one paper every hour, next at 15:10. When that works, it goes on by itself." | Go on now, Stop trying |
| not signed in | "Not finished: your Claude is not signed in"; what is kept; where to sign in | Go on |
| offline | "Not finished: Sosia cannot reach your Claude"; what is kept; look at the connection | Go on |
| no model, before | "142 papers wait, but nobody is chosen to read them"; nothing was sent | Choose in Settings |
| no model, later | "Not finished: nobody is chosen to read"; what is kept | Choose in Settings |
| finished | the receipt, below | none |
| some not read | "Finished: 128 of 131 papers are read", the receipt, **3 could not be read** | in the list: Read these 3 again |
| nothing to read | "All 142 are read." | none |
| no papers at all | "There is nothing to read yet." | none |
| first look going on | "142 papers can be read soon": Sosia looks at each on this computer first (D69) | none |
| copy of GigRadar | "Reading waits: this twin is a copy", why, and where to make it your own. The sources are shown | none |
| being fetched, not fetched | "Opening…"; "Sosia could not look at your papers", nothing was changed | none; Try again |

Only "Finished" has no bar. Every state that is not the end starts with Waiting, Stopped or Not finished, and keeps the bar where it is.

**The receipt** has three links: "214 lines taken in automatically", "5 questions", "180 with one source so far". Under it: "Only the questions ask for you: your sources disagree there. The rest you can look at, or leave." Then what was not read: could not be read, held, close versions. While passes are shut the first line is not there; never "0 lines".

**The lists.** One list with a filter: Going, Held, Close versions, Could not be read. A number in the card opens it at its filter. Going is in the order of reading: about work first. Each line has the sentence and the button of brief I (`Hold.does`, `Hold.button`). Holding one lowers the number that goes at once, in the card, in the filter and in Held papers; the line stays where it is, so it can be let go again. Ten at a time, with a field to find a paper by its name.

- Close versions: "**Offered, not read.** Close to resume-2024.docx, which is longer.", **Read this one too**. Before and while it reads, it joins the others and can be left out again. After the end it is read by itself.
- Could not be read: each with its reason, and one button for all of them.

## 3. What is in

Resumes, LinkedIn export, your website, certificates, what you said, notes and other papers. Each says how many are in, read and not read. A kind that is missing says "not added yet", with Add. LinkedIn's export is "taken in line by line": the model does not read it. Small lines say why something was not read (close versions, held).

A certificate with no paper: "Harbour safety: The certificate itself is not on file. Add the paper." Its paper is held: "held, not shown". More than three: three, then "Show 5 more" as in the lists (not drawn).

## 4. Home

One line under the title: while it reads, while it waits (limit, not signed in, offline, no model), and the receipt with its three links until it is closed. Nothing when the owner stopped it: they know. The rest of Home is the approved one.

## 5. The pages of a website

It opens from the line "Your website". Until rt-70 the button is not there (`before-website`): "4 pages in, none read. Add another page by its address."; that sentence stays beside the button later.

| State | What stands there |
| --- | --- |
| address | one field; "Sosia looks one step further on the same site, never on another, and lists 60 pages at most." |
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
| some failed | "8 taken. 1 could not be read:", each with its reason; Try again where that can help |
| taken | "12 taken. They are on file now, but not read for where things belong.", Go to Read my papers |
| copy of GigRadar | opens and says why it cannot take pages |

The button to take them stays in sight under the list. Addresses are never cut: they go on in a second line.

## 6. Movement

`papers-read` is new in `motion.yaml`: the bar goes on by one paper and only when it is done; another state fades in. The rest is `row-open`, `note-saved` and `error`. No new class. The line on Home does not move.

## 7. Keys and screen reader

- Start: the focus goes to Stop. Stop: to Go on. The end: to the title, if the focus was in the card. A failure: it stays on the button.
- A number opens its list: the focus goes to the list's title; Escape and Close bring it back to the number. The website: to the field, the line that says what is happening, the list's title, the result; Escape brings it back to its button.
- Each paper that is done is not said. Start, stop and the end are, and at most every 30 seconds how far it is.
- One press counts once: the second half of a double click never presses Stop.
- Nothing with the focus stands under Stop, the bar or the button that takes the pages.

## 8. For the builders

**rt-74**
- `GET /api/reading` needs, beside the state: the kinds with in, read, not read; the name of the paper being read (not in `reading.json`, which holds no names); what was found so far; when it tries again; that it went on by itself; the reasons of what could not be read; the name of the chosen model and whether it runs on this computer.
- `stopped` in `ReadingState` is Sosia's own sentence. The page needs the cause as a code too: not signed in, offline and no model have different words and buttons.
- Three papers are read at a time (`AT_ONCE`). The name shown is the one that was begun first. Stop ends all three; they are asked again later.
- "Read this one too" and "Read these 3 again" need a way to name papers in `POST /api/reading/start`; the story has none.
- The receipt on Home needs to know that it was closed.
- "Add the paper" and "Add" open the choice of files; "Add something you said" goes to Just talk.

**rt-73**
- "Stop trying" at the limit is `stopReading`: `byOwner` becomes true and the hourly try ends.

**rt-70**
- A page can go to another site only when it is taken. Then it stands under what was not taken, with no Try again.

## 9. Gates

The owner gave a standing yes for what the drawing lacks (D8), so the design agent chose at each gate.

| Gate | Chosen |
| --- | --- |
| Where to run | in this thread (`sequential`): one topic |
| Constraint passes | not run: the story's call does not ask for them |
| Which rendition | `v1`, the only one |
