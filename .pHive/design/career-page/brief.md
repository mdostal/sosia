# The page with its margin

Brief E of the career plan (`.pHive/epics/real-twin/docs/career-ui-review.md`, parts 2, 3 and 5; `career-ui-plan-review.md` wins where they differ). One rendition, now `v2`; `v1` went through the design review and is replaced. Status: **approved** by the second pass (`.pHive/audits/design-review/2026-12-31T192400/report.md`). It stands on brief A (`.pHive/design/career-marks/`, the marks) and brief B (`.pHive/design/career-years/`, the rows). The approved drawing (`.pHive/design/real-twin/`) is unchanged. Everybody and everything in it is made up.

**The test:** the owner opens a job and sees which projects were there, what was underneath, and where each of it is written. The same from a project and from a technology. The owner's words: "this needs to be able to pull up which projects, what was underneath, what the sources were".

**How it was made:** Frame0 is not installed, so that step did not run. The pictures are HTML rendered by headless Chromium.

## What the review changed

The first pass (`.pHive/audits/design-review/2026-12-31T143900/report.md`) found 3 blocking, 21 significant and 14 cosmetic things. The layout stayed. The ids are those of the three critiques.

| Before | Now | Finding |
| --- | --- | --- |
| on a phone the focus went behind the bar at the bottom | it stops above it | A1 |
| most words of a source named the job, not the project, client or date that the line claims | every number's words say what its line claims; a check reads all 545 | D1, D2, D11 |
| the yes button counted the ticks of another page | ticks stand only on the card itself, and it counts only those | A3 |
| "All 11" moved the focus and opened the technologies | it does only its own work | A2 |
| a pressed number could open behind the bar, or take its line out of the window | the words open where line and source are in sight together | A4, A6 |
| Escape, Close and Back could end on something out of sight | what gets the focus is always in view | A5 |
| a source showed one of its 16 lines | it names all of them, each with its words | A7 |
| a card of 130 lines had one list with 129 lines behind one button | the projects stand in years, each with its number of ticks | A8, D8 |
| after scrolling the edge no longer met its source | it is measured again at every scroll | M1 |
| two lines could shine; the open words lit 13 lines | one line at a time, and the words keep theirs | M2, M3, M9 |
| a second number under an open paper seemed to do nothing | the paper changes with it | M4 |
| a new width played the page again and lost the place | nothing plays, the line stays in view | M5 |
| a pressed bar jumped 300 px, and its line of years began nowhere | the page moves only as far as its head needs; the years are measured after that | M6 |
| a double click went two pages deep; "Try again" changed its width; the title faded twice | mended | M7, M10, M11 |
| "2 sources agree" about two different projects | a client with several projects is counted by project | D3 |
| what waits on one source did not say so | it does | D4 |
| the quotes about Perl were about the project | they are about Perl | D5 |
| a project left out kept its technologies ticked | see section 10 | D6 |
| no way from a client to its job, or to a role | both are links | D7 |
| one certificate had a yes in the table and none on its page; talk was called "your own word" | mended | D9, D10 |
| no sign of which bar was pressed; five rows before the first claim on a phone | an ink line; the links share one row | D13, D14 |
| words run together when read aloud; no page in a number's name; and other small things | done | A9 to A13, M8, D12, D15 |

## The idea

Left: what is claimed. Right: where it is written. Between them one straight edge. Every line ends in small numbers, and the same numbers stand before the sources. Point at a line and the edge between it and its sources turns maroon.

## The files

| Page | Shows | Address |
| --- | --- | --- |
| `page.html` | the page under its row on the drawn timeline. **rt-79, rt-80, rt-81 build this** | `?press=job:Larkspur`, `project:Print orders`, `client:Tansy %26 Rook`, `tech:Orderbase` (the whole technology), `orderbase-2` (one bar), `perl`, `perl-2`, `cert:Brazing level 2`; `&row=Larkspur` opens a row first; `&follow=<key>\|<key>` follows names; `&whole=projects,src`; `&line=<name>&point`; `&line=<name>&src=<source>`; `&state=nothing`, `own`, `held`, `error` (`&stuck`: it fails again), `loading` (`&ready`: then it is there), `copy`; `&text=200` |
| `record.html` | the same page as the 320 px piece beside Certificates. **rt-82** | `?piece=<certificate>` or `held`; `&line=&src=` |
| `card.html` | the same page with ticks. **rt-36 and rt-18 start here** | `?lines=130`; `&whole=`, `&line=`, `&src=` |

All take `&theme=dark` and `&motion=reduce`. Pictures: `v2-<what>-<1440 or 390>-<light or dark>.png`. How to rebuild: `source/README.md`.

| State asked for | Picture |
| --- | --- |
| full: 14 projects, 11 sources | `full`, `full-all` (all shown), `full-320` |
| few | `few` |
| nothing under it | `nothing` |
| own word only | `own` |
| waiting | `waiting` |
| taken in | `taken-in` |
| a source that says no | `says-no` |
| held | `held`, `record-held` |
| conflict on top | `conflict` |
| error | `error` |
| the five kinds | `full`, `project`, `client`, `technology`, `certificate`; one that no job ties: `untied` |
| pointing at a line | `point`, `point-used`, `point-1100` |
| a source unfolded: from a number; from the source itself; its paper | `unfolded`, `unfolded-320`; `source`; `paper` |
| another name followed, with Back | `followed`, `followed-twice` |
| `years-from` after a press on a technology | `years` |
| the 320 px piece | `record`, `record-unfolded` |
| ticks; 130 lines | `card`, `card-130` |
| also | `loading`, `copy`, `full-text200`, `point-forced` (contrast theme) |

## 1. Layout

- The page opens directly under the pressed row and moves the rows below down. On the wide timeline it keeps the whole width, so the years over it stay where they are.
- **From 47 rem of its own width:** claims, edge, sources (35.5 %, at least 17 rem). **Narrower:** one column, sources last. It asks the page, not the window.
- The sources stay in view while the claims scroll, as long as the whole margin fits in the window. Otherwise they scroll along. The margin never has a scroll bar of its own.
- Head, always in this order: **name, when, how sure.** They are the words of the box from brief A. A conflict stands directly under them.
- Then what the owner can do: "Answer on the card", "Undo what was taken in". Each only when there is something to answer or undo.
- From 25 lines a row of jump links. On a phone only Projects and Where it is written (and Your yes on the card).

## 2. What stands on which page

| Page | Blocks, in order |
| --- | --- |
| job | Roles; Projects, newest first; Used there, project not named; For whom; Certificates |
| project | Where it belongs; For whom; What you used; What came of it |
| client | Where: the job, and your freelance work if they were a client there too; What you did for them |
| technology | **turned around:** "Where you used it, in 2 jobs", then a block for each work, oldest first, with the project it was used on; certificates that show it; "Also came up in 5 talks", closed |
| certificate | What it says (earned, ran out, number, giver); What it shows that you know |
| role | What it says; The job; Your other roles there |

- Under a project: "used" and its technologies, "result" and what came of it. That is what was underneath.
- "Used there, project not named" means that a source names the job, not the project. It does not mean there was none.
- Five projects, then **All 14**. Five sources, then **All 11**; six are shown whole. The rest opens under the button; nothing above it moves.
- An empty block is not there. A page with nothing under it says: "No source names a project here, or what you worked with. That does not mean there was none."
- More than twenty projects stand in years, the newest open: "2024 · 4 projects". "All 43" opens every year.
- A bar of a technology opens the technology's page with the words of that bar in its head, and an ink line at its row. The name opens the whole.
- The head of a client with several projects counts them ("1 waits for you · 1 with one source so far"). Two sources that speak of different projects do not agree with each other.

## 3. A line

**Tick (only on the card), claim, dates, how sure, numbers.**

| How sure | Looks |
| --- | --- |
| your yes | "Yes", soft words |
| taken in automatically | half square |
| waits | `?`, and "One source so far" when it is only one |
| sources differ | a pill: "Which one?" or "Sources disagree" |
| one source, nothing decided | "One source so far", soft words after the claim |
| only your own word | "Only your own word"; no number |

The third line of the head has the shapes with their words, so no key is needed. On a job its counts add up to the lines of the page: 3 + 23 + 8 + 7 = 41. A technology counts its uses, a client its projects. "One source so far" there counts lines that nobody has decided about and that do not wait. A line that waits can rest on one source too; it is counted once, as waiting.

## 4. Numbers and sources

- Numbers belong to the page and start at 1 with its first line. Three at most, then "+1", "+4": pressed, the others take its place.
- Bold and maroon, with a gap. A source that says no has a small cross at its number.
- **A pressed number opens its words where line and source are in sight together.** In two columns that is the margin, and "To the line" leads back. Under the line itself, with a maroon border and the source's number and name: in one column; when the margin is too tall to stand still; when the source is closed under "All 11".
- Unfolded: the words, the exact ones marked, page and line it is for, **Open the paper**. The paper comes from the right and lies over the page. With the paper open, another number changes it.
- **Pressed at the source itself:** the same, and under it "What it says here": all its lines, five and then All 16. Each shows its own words.
- **The words must say what the line claims:** the name, and with it the project, client, job or dates that stand there. A source that names only the job does not tie a technology to a project; then it stands under "Used there, project not named".
- Each source says what it is and how many lines here rest on it. A denying one has the pill "Says no" and to which line.
- One source is open at a time. In a conflict both sides show their words at once.
- **Held:** "1 held source, not shown. Look under Held." No name, no number, no gap in the numbers. A held piece has the title "A held piece".

## 5. A conflict

Under the head: the question ("Which one is right?", "Did you use it there?"), both values, how many sources say each, and their words. Below them a dashed line and a sentence stand for the answers. **They are brief F.** Sosia never picks a side by the number of sources.

## 6. Following names

- Underlined names lead on: job, project, client, technology, certificate, role. The content changes inside the same frame. **Back to Larkspur Maps** stands over the title and brings everything back as it was: lists that were open, place, focus.
- The browser's Back does the same (rt-79; not drawn, the page has no addresses here).

## 7. Movement

Nothing new. `motion.yaml` has it all, each with its less-motion form.

| Moment | Entry |
| --- | --- |
| pointing at a line, a number or a source | `claim-link` |
| page opens, source unfolds, All 14, +4 | `row-open` |
| Open the paper | `source-open` |
| another name, Back | `page-change` |
| press on a technology | `years-from` |
| error; saved on the card | `error`; `note-saved`, `waiting-yes` |

- One line with four sources: one edge from the line to the farthest one, not four lines. From line to line it is there at once.
- The open words light only their own line. The source's own button lights all its lines.
- The edge and the margin follow the page when it scrolls, without playing.
- Only words fade, never what has the focus. Nothing plays again when the chart is drawn anew or the window gets another width, and the line in view stays in view.
- What is pressed moves only when what it opened, or what gets the focus, would be out of view, and then as little as possible. The bar of the pressed technology and of its job stay in the window.
- `source-open` in `motion.yaml` still says that a pressed number comes from the right. Here only the paper does. rt-79 adds that sentence when it builds.

## 8. Keyboard and screen reader

- Order: Back, title, Close, links, conflict, claims, sources. The same at every width.
- Focus goes to the title on opening and following; back to the name on Back; to the bar on Close.
- Escape takes one step: box, paper, source, followed page, page.
- What gets the focus is always in view: under the years and over the bar at the bottom of a phone.
- A number is named "Source 2, resume-2018.pdf, page 1", and ", says no" where it does. A line is a list item with no name of its own.
- Focus on a name or a number lights the same edge as pointing.
- Targets: 24 px or more on a wide window, 44 px up to 1099 px and for touch. There the numbers take a row of their own when they do not fit beside the words.
- In a contrast theme the edge, the lit line and the lit sources are real borders in `Highlight`.

## 9. Contrast, measured

From the page as drawn; every colour is also a token.

| Pair | Light | Dark | Needed |
| --- | --- | --- | --- |
| Name of a line | 16.54 | 13.38 | 4.5 |
| When, one source so far, what a source is | 7.26 | 7.56 | 4.5 |
| “Yes” before the numbers | 7.26 | 7.56 | 4.5 |
| A number | 7.93 | 7.51 | 4.5 |
| Link in the head | 8.89 | 9.11 | 4.5 |
| Line between the two columns | 4.33 | 4.51 | 3 |
| Pointed at: name | 12.57 | 11.96 | 4.5 |
| Pointed at: soft words | 5.52 | 6.76 | 4.5 |
| Pointed at: a number and its outline | 6.03 | 6.71 | 4.5 |
| Pointed at: a source, soft words | 5.52 | 6.76 | 4.5 |
| The maroon edge | 7.93 | 7.51 | 3 |
| Words of a source | 16.54 | 13.38 | 4.5 |
| The exact words | 12.57 | 11.96 | 4.5 |
| Open the paper | 6.03 | 7.51 | 4.5 |
| Conflict: a side | 16.54 | 13.38 | 4.5 |
| Conflict: its outline | 16.54 | 13.38 | 3 |
| Error | 7.52 | 8.55 | 4.5 |
| Outline of a tick | 16.54 | 13.38 | 3 |

## Checks

345 checks, all good, about two minutes with one browser: every picture; 320, 390, 1100, 1280 and 1440 wide; text at 200 %; forced colours; axe-core; nothing cut, too small or on each other; mouse, keys and focus; one or more for each finding of the review; and the words of all 545 numbers against their lines. They are in `source/shoot.mjs`.

## 10. What each story takes

| Story | Takes |
| --- | --- |
| **rt-36 (brief F)** | `card.html` and `Page.open(..., { card: true, close: false, level: 2, ticked })`. A tick stands before every line without a yes, also before one taken in and one with a single source; every undisputed line starts ticked. **A line whose sources disagree has no tick:** it needs an answer. The place of the answers is `.pg-stand`; the place of the yes is the block `Your yes` at the end. More than twenty projects stand in years with "12 of 12 ticked": a year is the part that can be saved by itself; F says how |
| rt-18 | builds the page as its own part, `Page.tsx`, first for the card: head, blocks, line, numbers, margin |
| rt-79 | widens it: following names, Back, addresses, the paper; needs for each line its state, sources and place in each source; for each source which lines it denies |
| rt-80 | the job on the drawn timeline: the employer's name is a button that opens row and page together |
| rt-81 | project, client, technology, certificate, role |
| rt-82 | the 320 px piece beside Record: same part, no other style |

**Decided here for the card (brief F and rt-18 keep it or say why not)**

- **One claim, one tick.** A page followed from the card has no ticks. The number on the yes button is always the whole card, also what is closed now, and a sentence before it says how many that is.
- **A project that is left out takes along what stands under it:** "Left out, with what stands under it." Ticked again, all is as it was. A tick under it brings the project back, and only itself.
- **A client's tick** means: they were your client there. It goes when all the projects it is known from are left out, and comes back with them. While one of them stays, its line names only that one.
- Left out is not "no". What becomes of a line without a tick is brief F's to say.

**Words the program must have:** "One source so far", "Only your own word", "Used there, project not named", "N held sources, not shown", "Says no to N lines".

## Did not run

Frame0 (no `.f0` file); the image tool of the design skill; a real screen reader; a real phone; Windows with a real contrast theme; people.

## Open points

1. **At 200 % text the approved table of Record is wider than a window of 1100 px.** That is the approved drawing, not this page; rt-82 has to mend it.
2. **"Look under Held", "Add a paper", "Tell your twin about it", "Say where you used it", "Answer on the card", "Undo what was taken in"** lead to pages that are not part of this drawing.
3. **The owner has not seen what leaving out a project does** (section 10). It decides what one yes takes, so brief F should show it.
4. **Counts for "sources agree"** follow A: a source and its copy count once. The drawing has no copies.

## Gates

The owner approved the look and gave a standing yes for what the drawing lacks (D8), so the design agent chose at each gate and did not wait.

| Gate | Chosen | Why |
| --- | --- | --- |
| Where to run | in this thread, one step after another (`sequential`) | one topic, nothing to run beside it |
| Before drawing | both constraint passes ran and were followed | asked for with `--include-constraints` |
| 1. Which rendition | `v2`, the only one that stands | the review asked for changes within the same layout |
| 1. Marks as shapes on lines, words in the head | yes | part 3: no pill on each line |
| 1. Employer names become buttons | yes | the owner asks "from a job"; the drawing had no way to open one |
| 2. The brief | signed off, then sent to the design review | it answers parts 2, 3 and 5 |
