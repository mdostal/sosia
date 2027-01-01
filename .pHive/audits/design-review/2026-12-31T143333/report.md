## Work Report: Design Review — 2026-12-31T143333

**Reviewed:** `.pHive/design/career-reading/`: brief, `add.html`, `home.html`, `source/`, the `v1` pictures (light and dark, 390 and 1440); `papers-read` in `.pHive/brand/motion.yaml`
**Artifact target:** design
**Round:** first
**Request:** `rt-33-brief-c-read-my-papers`, for the builders of rt-74, rt-70 and rt-73
**Merged from:** accessibility (step 1), motion (step 2), design (step 3, this reviewer). Everybody and everything named here is made up.
**Not under review:** career-hold, the box for files, the ways to add, the rest of Home.

## Findings

Files are under `.pHive/design/career-reading/` unless a path is given. "a1" is finding 1 of the accessibility critique, "m1" of the motion critique, "d" is new in step 3. Ranked within each group.

### Blocking

- `source/add.html:held(), the lists` — **B1.** A double press on Hold undoes itself. Enter twice, 120 ms apart, on "Hold this paper: resume-2024.docx" leaves it going to the owner's Claude (pressed again in step 3: same result). This button decides what leaves the computer. (a1) [severity: blocking] [domain: accessibility]
  *Settle:* a rest of 400 ms per line after hold, let go, read this one too and leave it out, as career-hold has. Check: two presses 120 ms apart count once, for each of the four.

- `source/reading.js:said(), source/add.html:change()` — **B2.** When the reading stops by itself, the owner is not told. At the limit, not signed in, offline and no model: nothing is said and the focus on Stop falls to the page body. On the phone the bar with Stop vanishes, the new words stand about 850 px out of sight, and the page moves under the finger. A failed Stop has the same fault: its message is out of sight. (a2, a7, m1) [severity: blocking] [domain: accessibility]
  *Settle:* one sentence per cause in `said()`. The focus goes to the title only if it was in the card. On the phone the bar stays; see "Contradictions settled". Check at 390, scrolled to Held papers: the new words are inside the window, what is in view does not move, and the status is not empty.

- `source/add.html:takeThem(), too(), held(), brief.md:2 and 5` — **B3.** After the end, new papers have no way to be read. In `?state=done`: take 2 pages, press "Go to Read my papers". The card says "Finished: 131 papers are read" and has no button, while the source line says "2 not read". The same in `nothing`: "All 142 are read." Let go of a held paper after the end: its line says "Goes to your Claude", but nothing goes and nothing can be pressed. Adding pages after the first reading is the usual order, and rt-70 asks that the page "offers to read them". The right card exists (`fresh`), but nothing leads to it, and the brief has no rule for when it comes. (d) [severity: blocking] [domain: design]
  *Settle:* one rule in brief 2: as soon as something can go after the end, the card is "2 new papers have not been read…" with Read my papers, and the last receipt stays under it as one line with its links. Draw it, and lead there from pages taken, a paper let go, and a file dropped. Check all three from `done` and `nothing`.

### Significant

- `source/website.js:looking, taking, brief.md:5` — **S1.** "You may leave this page and come back" and "It goes on" promise what is neither drawn nor planned. Closed while it looks, the result is dropped; closed while it takes, it ends without a word. In rt-69 both are one request with one answer: there is no route that says how far it is, or that gives the list again. So "Taking page 4 of 12" cannot be known either. rt-70 does ask to let the owner leave. (a10, d) [severity: significant] [domain: design]
  *Settle:* draw the line "Your website" for "Looking…", "12 pages found, choose" and "Taking pages"; the button opens where it was. Write in brief 8 for rt-69: a state that can be asked for (looking, list, taking n of m, result). Until rt-69 has it, the words are "Keep this page open".

- `source/reading.js:CARD, brief.md:2 and 8` — **S2.** Causes that stop a reading are missing. `src/material/read-all.ts` also stops at `bad_key`, `model_not_running`, `unknown_model`, `unsafe_tools`, and after three failures in a row. The only card near them says "Look at the connection to the internet", which is wrong for "the model on this computer", a model this drawing itself offers. (d) [severity: significant] [domain: design]
  *Settle:* draw two more: "Not finished: the model on this computer is not running", with what to do, and a general "Not finished: the reading stopped", with Sosia's own sentence from `stopped`, what is kept, Go on and Choose in Settings. A table in brief 8 gives every code its card.

- `source/data.js:HAVE, fresh, source/add.html:heldPart()` — **S3.** Numbers and words that do not agree. (d) [severity: significant] [domain: design]
  1. "Lathe safety: held, not shown" says that its paper is held. The four held papers are all notes, and none is that certificate.
  2. `fresh`: notes are "117 in, 106 read, 11 not read". 6 go and 1 is held; the 4 held before are gone from every list, and "Held papers" says 1.
  3. `few`, hold the first paper: the card says "1 is held", the part below says "None is held."
  4. `done`, let one go: the card still says "4 held papers were not read", the part below says 3. `stopped` and `offline`: the card keeps the old total (a13).
  5. `running`, take pages: "of 131" stays until the next paper is done (m5).
  *Settle:* one of the four held papers is the certificate for Lathe safety, counted under Certificates. In `fresh`, 5 are held and the card says that 4 of them were held before. Card, filter, sources and Held papers are drawn from the same numbers after every press. A check adds them up in every state and after each press.

- `source/reading.js:receipt(), done-shut` — **S4.** The end no longer says what was found. While it runs: "6 jobs, 41 technologies". At the end only what was done with it. While passes are shut it is worse: the first line is gone, nothing says that what was found waits, and "Only the questions ask for you" reads as if all else were settled. (d) [severity: significant] [domain: design]
  *Settle:* under the title: "Found: 9 jobs, 63 technologies." While passes are shut one more sentence: "What was found waits with `?`. One yes on a job's card takes that job; there is no hurry." The three links stay as the story has them.

- `source/add.html:drawList(), drawSite(), tick(), change()` — **S5.** Whole parts are drawn anew where one thing changed. So the focus is lost in "What is in" at each finished paper and in an open list at the end; title, Close, field and typed words fade out and in at every filter and step; what takes the focus starts invisible; ten more papers come without their fade; an open list still says "Being read now" two papers later; old errors play again. (a3, a4, a14, m3, m4, m6, m7, m8) [severity: significant] [domain: motion]
  *Settle:* change words, numbers and rows in place. `mo-appear` on a whole part only when it first opens, later only on what is new; titles, field and status line outside it. In `papers-read`: "and the title at the end" beside Stop and Go on. Check: focus in the sources, the search field and Close, one paper done, then the end; the same element has the focus.

- `source/add.html:sum(), tabs(), source/reading.js:ways()` — **S6.** The first paper held moves the button by 86 px (1440) and 104 px (390). On the phone a second press on the same spot held another paper. The rest of B1 does not catch it. (m2) [severity: significant] [domain: motion]
  *Settle:* filters and the line for held papers are there from the start, also with 0; the pressed line keeps its place in the window. Check with `few`.

- `source/add.html:find(), takeThem(), keydown` — **S7.** The website takes the focus from wherever the owner is, and a second or held Enter goes through to the next thing: an empty address is sent, a stopped search starts again, a closed list opens. (a5, a9) [severity: significant] [domain: accessibility]
  *Settle:* move the focus only if it is still in that part, otherwise only say it. One rest of 400 ms after every press that moves the focus, also for the form.

- `source/reading.css:.stopbar, .take` — **S8.** With text at 200 % on the phone, the bar with Stop covers "Take 12 pages". (a8) [severity: significant] [domain: accessibility]
  *Settle:* both rows in one stack at the bottom; the words of the bar on one line, and if they do not fit, the row to take pages stands in the text. Check with `running` and the list together at 390, text at 200 %.

- `source/reading.js:LISTS without a model` — **S9.** With nobody chosen, the card says "nobody is chosen to read", but its list says "Goes to your Claude." on every line, and "The text of these goes to your Claude". That is a statement about where private text goes, and it is not known yet. This card also leaves out how many would go and how many are held. (d) [severity: significant] [domain: design]
  *Settle:* "Would go to the one you choose." in the list, and the three lines with numbers on the card, as in `before`.

- `brief.md:7, source/add.html:tick()` — **S10.** "At most every 30 seconds how far it is" is promised and not drawn. (a6) [severity: significant] [domain: accessibility]
  *Settle:* every tenth of the way instead: "Paper 53 of 131." Draw it, and change brief 7. Every 30 seconds for hours is too much.

- `source/add.html:sum(), progress()` — **S11.** The bar moves when no paper is done, and goes back when papers are added. The criterion says: only when a paper is done. (m5) [severity: significant] [domain: motion]
  *Settle:* another total sets bar and number at once, with no transition, and `papers-read` says so. A bar that stands further left with a larger total is true; moving there is not.

- `source/reading.css:.athome.ask` — **S12.** On Home, "What to do" stands in 27 px Alegreya beside a sentence of 17 px, in three of the eight states and both sizes. The class `ask` also belongs to the approved "Try a question" and brings its type along. (d) [severity: significant] [domain: design]
  *Settle:* another class name. Check: every link in the line has the size of the sentence.

- `source/reading.css:.field` — **S13.** The example `https://` in the address field is about 3.4 to 1 in the dark. (a11) [severity: significant] [domain: accessibility]
  *Settle:* `::placeholder{color:var(--soft);opacity:1}`, 7.57 to 1.

### Cosmetic

- `source/reading.js:going, brief.md:2` — **C1.** Nothing says how papers that failed count while it runs. If they stay in `left`, "Paper N" falls behind and the bar cannot reach its end. (d) [severity: cosmetic] [domain: design]
  *Settle:* brief 2 and 8: N counts read and failed; "2 could not be read so far" stands under what was found.
- `brief.md:2, the receipt` — **C2.** Not said: whether 214, 5 and 180 are of this reading or of all (6 new papers show the same numbers), and what stands there between the last paper and the end of the pass that makes them. (d) [severity: cosmetic] [domain: design]
  *Settle:* of this reading; until the pass has ended: "131 papers are read. Sosia is putting together what was found."
- `source/reading.js:before` — **C3.** "It can take hours" also for 3 papers and for 1. (d) [severity: cosmetic] [domain: design]
  *Settle:* only from 20 papers on; below: "You may leave this page, and stop when you like."
- `source/reading.js:ways()` — **C4.** Papers not looked at yet have no line, though rt-73 counts them apart (4 held, 2 not looked at). Then the numbers do not add up. (d) [severity: cosmetic] [domain: design]
  *Settle:* a fourth line, only when there are any: "2 wait: Sosia looks at them first."
- `source/website.js:done` — **C5.** In `some`, "They are on file now" follows the list of what was not taken, so it seems to speak of those. (d) [severity: cosmetic] [domain: design]
  *Settle:* say it right after "9 taken.", then what was not taken.
- `source/add.html:keydown` — **C6.** Escape works from anywhere and moves the focus. (a12) [severity: cosmetic] [domain: accessibility]
  *Settle:* only from inside the part; in a filled search field the first Escape clears.
- `source/reading.css:.now, .do` — **C7.** The bar and the button change place between states, a long name moves what is below, and the button in a line changes its size. (m9, m10, m11) [severity: cosmetic] [domain: motion]
  *Settle:* room for two lines of a name in every state with a bar; one width for the words of a button; the button at the top of its line.
- `source/reading.css:.tabs, .lk` — **C8.** Filters and number links do not answer the pointer. (m12) [severity: cosmetic] [domain: motion]
  *Settle:* `mo-press` on the filters, a thicker underline on `.lk`. If the approved base lacks it, note it there and leave it here.
- `brief.md:4` — **C9.** Where the links on Home land is not said. At 390 the card begins at 691 px of 844, so the top of Add shows almost nothing of it. (d) [severity: cosmetic] [domain: design]
  *Settle:* "They land on Read my papers, its title at the top of the window and with the focus."

### Contradictions settled

- **The phone's bar.** Motion wants it in every state, accessibility finds it covers things. It stays while the reading runs, and stays when that changes while the page is open: words and one button ("Waiting at 38 of 131", Go on now). At the end: "131 papers are read", See what was found, until pressed. If the page is opened later in a state that is stopped or finished, there is no bar: the owner knows, as brief 4 says of Home. "Stop trying" is only in the card. S8 must hold in all of them.
- **B1 and S6** are two faults. The rest per line does not replace the fixed place, nor the other way round.
- **Said every 30 seconds** (brief) or every tenth (accessibility): every tenth.
- **The bar going back:** the new share is true and stays; only the movement goes (S11).

### "Paper 38 of 131" or "38 of 142"

**The brief is right.** 142 is what has not been read; 131 is what goes. With 142 the count would end at 131 of 142 and a finished reading would look broken off. `read + left` in rt-73 gives 131 as well. The brief says so openly, and the card before the start explains the difference. "Stopped after 37" after a press at "Paper 38" is right too: 37 are done. What must follow is outside this drawing: the words in rt-33, rt-74 and part 1.3 (see Remaining Issues).

### The acceptance criteria of rt-33

| # | Criterion | Result |
| --- | --- | --- |
| 1 | before: how many go, how many are held, the list with both buttons | drawn; open: B1, S6, S9 |
| 2 | running: count, bar, found so far, Stop, time after five | met with 131 for 142 as judged above; open: S11 |
| 3 | limit, no model, not reachable: cause, what is kept, what to do; none looks like the end | met in the pictures; open: B2 when it happens, S2 for the other causes |
| 4 | the longest is read, the others offered, a way to read one | met; the route is missing, see Remaining Issues |
| 5 | website: list, 60, one page, no text, some failed, another host, taken | all seven drawn; open: B3, S1 |
| 6 | 390: the reading first, Stop above the bottom bar | met; open: S8 with large text |
| 7 | index entry, every path exists | met: 240 paths, none missing |
| 8 | motion.yaml only added to, each with less motion | met: no line removed; S5 and S11 add words to `papers-read` |
| 9 | design review has run, no blocking finding open | not met: 3 open |
| 10 | only made-up names | met; `scripts/check-public` and `scripts/check-tokens` pass |

### Checked and found good

- **One start.** One yellow button in the card, nothing to tick, no yes for a paper. The number that goes, the 4 held and the 7 close versions stand above the button. That is what the owner asked for.
- **No false end in the pictures.** Only "Finished" has no bar. Stopped, Waiting and Not finished each say so in the first word, in light and dark, at both sizes.
- **Not too much for one page.** The card has one task, the sources are quiet lines, and only one list or website is open at a time. Held papers stand twice (list and approved part); acceptable, if they agree (S3).
- **Brand.** Tokens, type and marks as approved; yellow only for the press to make; the cross with words, never colour alone. The one exception is S12.
- No sideways scrolling at 320 and 1100 in `before`, `done-failed` and `limit`.

## Changes Made

None. This review writes only this report.

## Remaining Issues

For the planner, not for the drawing:

- **Stories:** "Paper 38 of 142" becomes "38 of 131" in rt-33, rt-74 and part 1.3. "Given Stop at 38" in rt-74 becomes "given Stop when 38 are done".
- **rt-74:** no way to name papers in `POST /api/reading/start`, needed for "Read this one too" and "Read these 3 again". Brief 8 says so; the story must take it in, or the two buttons cannot be built.
- **rt-73:** a code for the cause beside `stopped` (S2), and how failed papers count (C1).
- **rt-69:** a state that can be asked for (S1).

No question to the owner is needed.

Not judged: a real phone, real screen readers, Safari and Firefox.

## Summary

The approach is right, and close to the owner's words: one press, plain numbers before it, an honest bar, and only the questions ask for something. Every state of the call is drawn, and no still picture looks like an end that is not. The faults are in what happens between the pictures: a double press lets a paper go out, a reading that stops by itself tells nobody, and after the end new papers find no button. 3 blocking, 13 significant, 9 cosmetic. None needs another layout. Suggested order: B1 to B3, then S5 and S3, which share one cause (parts drawn anew from different numbers), then the rest. The second round needs only the changed states and the checks named here.

## Verdict

needs_revision
