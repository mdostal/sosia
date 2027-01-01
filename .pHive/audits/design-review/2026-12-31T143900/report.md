# Design review: career-page, rendition v1

## Work Report: Design Review, 2026-12-31T143900

Target: design. Reviewed: `.pHive/design/career-page/` (`brief.md`, `page.html`, `card.html`, `record.html`, `source/`, the pictures), rendition v1, as committed in `f19f44c`. Everybody in it is made up.

| Step | Who | Ran | Came back with |
| --- | --- | --- | --- |
| 1 | accessibility-specialist | yes | 1 blocking, 7 significant, 5 cosmetic (A1 to A13) |
| 2 | animations-specialist | yes | 7 significant, 4 cosmetic (M1 to M11) |
| 3 | ui-designer, critique | yes | 10 significant, 5 cosmetic (D1 to D15) |
| 4 | ui-designer, synthesis | yes | this report |

**3 blocking, 21 significant, 14 cosmetic. Verdict: needs_revision.** The layout stays. No finding asks for a new one.

The 39 findings of the steps became 38: A8 and D8 are one. Two that the steps called significant are blocking here (A3 and D1); the reasons are under "Where the critics differed". Step 4 tested nothing again.

## Findings

Ids in brackets are from steps 1 to 3. Files are under `.pHive/design/career-page/`. `L` means `page.html?theme=light&press=job:Larkspur`. "Who" says whose it is:

- **drawing**: a fault of the drawing, to be fixed there.
- **brief**: a decision or a sentence to write down. The change named here is the advice.
- **builder**: the story that builds it must be told, because it would copy the fault.

### Blocking

- **B1** [A1] `L, card.html at 390 and 320:fixed bottom bar` - tabbing forward, focus goes behind the bar (61 px, top at 783 of 844), so neither the item nor its ring is seen. Wholly hidden: `L` 7 of 103 stops, `L&whole=projects,src` 13 of 145, `card.html` 16 of 126, `card.html?lines=130` 8 of 73; at 320 x 256 (400 % zoom), `L&whole=projects,src` 21 of 145. "Answer on the job card" and ticks are among them. Shift+Tab is clean. WCAG 2.4.7 and 2.4.11, constraint 45. [severity: blocking] [domain: accessibility] [who: drawing; builder: rt-18, rt-79]
  Change: `html { scroll-padding-bottom: <height of the bar + 16 px> }` wherever the bar is fixed. With 77 px, `L` at 390 went from 7 to 0. Add a check that tabs through and tests what lies on top of the focused item.
- **B2** [D1] `L&whole=projects:technologies and results under a project; source/graph.js:words()` - the page promises that a number leads to the words that prove the line. Of 11 technology lines under Larkspur's projects, only Orderbase has a sentence that names its project. Labelforge under "Print orders" shows "Larkspur Maps: Labelforge, with a team of four." The result "map tiles ready in two minutes" shows a note of something to do. The exact months of "Route sheets" and other projects stand in none of their quotes. By the page's own rule such lines belong under "Used there, project not named". Perl is the reverse: it stands there, and its quote names the street index. [severity: blocking] [domain: design] [who: drawing; builder: rt-79]
  Change: write a real sentence for every line on the Larkspur page, naming the project, client, result or date it claims. For Perl and SQL change the quote, not the place, so the 41 lines and their counts stay. Write into the brief: a tie to a project needs a source that names the project.
- **B3** [A3] `card.html at 1440:.pg-yes; source/card.html:count()` - the yes button can show a wrong number. Follow "Print orders", untick one line there, press Escape: it says "5 of 6 ticked. Yes to 5 lines" while 37 of 37 are ticked, until the next click. The followed page has 6 ticks of its own that are not tied to the same lines on the card. This is the number the owner says yes to. [severity: blocking] [domain: accessibility, design] [who: drawing; brief, for brief F]
  Change: count only the card's own page, and count again on every return, Escape included. Show no ticks on a followed page, only the state of each line. Write into section 10: one claim has one tick, and it is on the card.

### Significant

**What is said, and how sure**

- **S1** [D2] `page.html?press=role:Software developer&row=Larkspur, number 2; certificates; source/page.js:jobLine()` - "The job" always quotes the job's first role: a role that ended in 2014 is proved by "Interim operations lead…" from 2017. "Map drafting" has the same quote. "Given by: Ostler & Finch" is proved by "Given by, Web accessibility." and by "Map drafting: Given by, with a team of four." First aid shows only "Earned". [severity: significant] [domain: design] [who: drawing]
  Change: pass the role or the certificate to `jobLine()`. Give each certificate line words that hold its value. Mend with B2.
- **S2** [D3] `v1-client-*, L&follow=client:Applecart Deliveries%40Larkspur Maps; source/page.js:together()` - "2 sources agree" at Applecart, but Station maps and Price labels rest on one different source each. Tansy & Rook says "4 sources agree": two for one project, two for another. "Some time in 2014" leaves out that Price labels has no date. [severity: significant] [domain: design] [who: drawing; builder: rt-81]
  Change: with several projects, count lines as a job's head does ("1 waits for you · 1 with one source so far") and add "one project without dates".
- **S3** [D4] `card.html, L:Orderbase, Barcode readers, React, Street index, Price labels, Old map scans; source/page.js:lineHtml()` - a waiting line with one source does not say so. Orderbase shows "? 6" and no words; its own page says "1 source so far · waits for your yes". On the card these lines start ticked. [severity: significant] [domain: design] [who: drawing]
  Change: write "One source so far" on every line without a yes that has one source. The head goes on counting them once, as waiting.
- **S4** [D5] `page.html?press=perl, v1-conflict-*` - the dispute about Perl is really about the project. The quote for 2011 is "The queue was begun in 2011, in Perl", yet Print queue shows "Apr 2010 to Jul 2012 · You said yes · 2 sources agree" with that same letter as one of the two. "It began in 2010" does not say what began. [severity: significant] [domain: design] [who: drawing]
  Change: keep the dispute on Perl. Make the two quotes about Perl only ("I moved the queue to Perl in 2010" against "in 2011"), give Print queue its own sentence for its dates, and write "Perl on Print queue began in 2010".
- **S5** [D9] `record.html?piece=Web accessibility` - the table says "Yes", the page beside it "taken in automatically". Those two mean opposite things. [severity: significant] [domain: design] [who: drawing]
  Change: the approved table stays. Set this certificate to `yes` in `source/graph.js`, and take another for the picture `untied`.
- **S6** [D10] `page.html?press=tech:Welding, the same for Kubernetes` - "Only your own word. No paper on file for this." The owner never said yes to it; it came up in 4 talks. "Not tied to any work" stands twice. [severity: significant] [domain: design] [who: drawing]
  Change: "Only your own word" only where there is a yes. Here: "No paper on file names it." Say "Not tied to any work" once.

**The yes on the card**

- **S7** [D6] `card.html:Print orders` - unticking a project leaves 36 of 37 lines ticked: Orderbase, Labelforge, Barcode readers, the result, and "Tansy & Rook for Print orders and Proof viewer". The owner would say yes to what was used on a project he left out. [severity: significant] [domain: design] [who: brief, before brief F; then the drawing]
  Change: unticking a project unticks what is under it, with one line that says so; ticking it brings them back as they were. A client of two projects stays ticked for the other one, and its line then names only that one.
- **S8** [A8, D8] `card.html?lines=130; .pg-yes, "All 43"; brief.md:10` - 129 lines are ticked and 114 of them are in one closed list. The sentence before the button says so, but the button says only "Yes to 129 lines" and the list only "All 43" (constraint 44). Opened, the card is 14,529 px high at 390, about 17 screens, and 6,064 px at 1440. 86 of 130 lines put mark and numbers on a second row although they fit, about 3,800 px in all. The brief promises groups, "so 130 lines can be shown and saved in parts", but 129 lines are in one group. [severity: significant] [domain: accessibility, design] [who: drawing; brief]
  Change: on the card of a long job, split the projects into groups of about ten, newest first, each with its count ("31 of 43 ticked"). Tie the sentence to the button with `aria-describedby`. Use the second row only when the words do not fit. Brief F decides how a part is saved; say so in section 10.

**Ways on**

- **S9** [A7] `L:source 3, "Your profile on LinkedIn · 16 lines here", at 390 and 1180 touch` - a tap opens the words of one line and one "To the line". No line lights up. A screen reader gets the same. The other 15 can be found only by reading every number. [severity: significant] [domain: accessibility] [who: drawing]
  Change: in a source opened from the list, add its lines as links ("Also for: …"), five and then "All 16".
- **S10** [D7, third point of D12] `v1-client-*, client:Nettlebed Farm%40Larkspur Maps; L:Roles; brief.md:2, 6` - a client at Larkspur Maps has no way to Larkspur Maps; only Freelance clients have the block "Where", and it stands last, though the brief's table puts it first. The three roles on the job page are not links, though section 6 says role names lead on. [severity: significant] [domain: design] [who: drawing]
  Change: "Where: Larkspur Maps" on every client page, first, as in the table. Make role names links.

**Where the screen and the focus go**

- **S11** [A2] `L:[data-all="src"]; page.html:2211` - "All 11" throws focus to "All 14 under Projects"; at 390 the page jumps from 4212 to 2377. The page's two buttons also open and close "All 34 technologies" further down (height 3224 to 4544). The reverse fails too. The cause is the outer handler for any `data-all`. The author's check measures the button, not the focus. `card.html` is right. [severity: significant] [domain: accessibility] [who: drawing]
  Change: give the page's buttons their own attribute (`data-pg-all`). Check that focus stays and `state.all` does not change.
- **S12** [A4] `L at 390:number 1 on "Print orders"` - with the number at 700 px, its words open at 783 to 913, wholly behind the bar. At 600 px, 30 of 130 px are covered. By touch and by key it looks as if nothing happened. [severity: significant] [domain: accessibility] [who: drawing]
  Change: scroll just enough to show the words above the bar, never so far that the number leaves the top. `nearest()` already does this for two columns.
- **S13** [A5] `source/page.js:keydown; page.html:closing` - Escape or Close puts focus on something off the screen: the number at -82 and source 4 at 2482 (390), Larkspur's bar at -389 (1440) and -877 (390). After Close on Orderbase at 390 the bar is at -15, with 8 of 9 test points under the years. [severity: significant] [domain: accessibility] [who: drawing]
  Change: after every return of focus, bring the item into view between the years and the bottom bar, at every width. Once "To the line" was used, Escape returns to the line, not to the list.
- **S14** [A6] `L&whole=projects,src at 1440 x 900:number 3 on "Nettlebed Farm"` - with all 11 sources open, the page scrolls 778 px and the line goes from 400 to 1178, out of the window. Claim and source are never seen together. With five sources the line does not move (also at 1280 x 720 and 1100 x 700). [severity: significant] [domain: accessibility] [who: drawing; brief, sections 1 and 4]
  Change: when the margin does not fit the window, open the words under the line, as in one column. Measure after S16, which gives the margin about 90 px more.
- **S15** [M6] `page.html?theme=light:first bar of Orderbase, 1440 x 900; openPage()` - the pressed bar jumps from 600 to 297 (303 px); from 450 it jumps 153, from 700 it jumps 403. The years line was measured before the jump. It then begins at -7, above the years, and its job is out of sight. At 1200 px high it works. The brief says "What is pressed does not move"; constraint 31 says no line if the job is out of view. [severity: significant] [domain: motion] [who: drawing; brief, section 7]
  Change: scroll only as far as the title and first lines need, and stop before the job's bar leaves. Then measure. If the job is still out of view, draw no line.

**The edge between line and source**

- **S16** [M1] `L at 1440 x 900, card.html?lines=130; source/page.js:draw(), size()` - after scrolling with the pointer on a line, the maroon edge no longer reaches its source: after 240 px its top is at -23 and the middle of source 1 at 182 (before: 217 and 219). On the card 11 against 63. It stays wrong until another line is pointed at. The margin also hangs about 90 px too low, because `--top` is measured too early. Constraint 12. [severity: significant] [domain: motion] [who: drawing]
  Change: call `size()` once per frame on scroll and set the edge without playing it. Tried on `L`: the edge stayed within 2 px.
- **S17** [M2] `L at 1440:.mo-claim:hover beside light()` - pointer on "Print orders" (1 and 2), focus on "Route sheets" (3 and 4): both lines are lit, but only sources 3 and 4. So "Print orders" seems to come from 3 and 4. After following a name under a resting pointer, "Labelforge" lights up with no edge and no source. Constraint 10. [severity: significant] [domain: motion] [who: drawing]
  Change: take tint and thick line off `.pg-line:hover:not(.is-linked)`, so only the script lights a line.
- **S18** [M3] `L at 1440:number 1 on "Print orders"; source/page.js:light()` - going from the number to its words loses the line. One line and an edge of 251 px become 13 lines, 798 px and 6 side lines, just while the owner reads the proof for one. Closing the paper draws it all again. [severity: significant] [domain: motion] [who: drawing]
  Change: inside `.pg-words` light only the line they were opened for, with its number and source. All lines of a source belong to the source's own button.
- **S19** [M4] `L at 1440:paper open, then number 3 of "Route sheets"` - the new words open under the paper (978 against 960 px). The paper still shows the old file, while "Route sheets" is lit, and focus is on a covered button. [severity: significant] [domain: motion, accessibility] [who: drawing]
  Change: the open paper changes to that source and line and marks the words again. The panel does not come in again (constraint 23). Focus goes to the paper's title, never to something the paper covers.

**Playing again, and pressing twice**

- **S20** [M5] `source/timeline.js:mount(); page.html:resize` - a window 10 px narrower, or a tray opened below, fades the whole page again, nine animations at once. `row-open` forbids that. Scrolling is lost too: from 1440 to 1430 the scroll goes from 682 to 0 and the line from 432 to 1114; from 1440 to 1000 it lands at -1624. [severity: significant] [domain: motion] [who: drawing]
  Change: call `quietFade` before the page is put back. On resize, keep a visible line in its place in the same frame. The same fade after "All 14" goes away with S11.
- **S21** [M7] `L:"Print orders"; source/page.js:go()` - a double click (120, 200 or 300 ms) goes two pages deep and ends on Labelforge. On "+1" it also opens source 4. [severity: significant] [domain: motion] [who: drawing]
  Change: ignore a click with `event.detail` above 1 on names and "+1". Single clicks and keys stay instant.

### Cosmetic

- **C1** [A9] `page.html?press=client:Hobnail Bakery&row=Freelance; card.html:Map drafting` - words run together when read aloud: "Feb 2018Only your own word", "Ostler & FinchOne source so far". The second is also the name of a tick. [severity: cosmetic] [domain: accessibility] [who: drawing]
  Change: a visually hidden comma and space beside the hidden dot. It stays when C14 drops the dot.
- **C2** [A10] `all numbers; brief.md:8` - a number is named "Source 1, resume-2018.pdf"; the brief and constraint 11 promise the page too. [severity: cosmetic] [domain: accessibility] [who: drawing]
  Change: add the place, already known for "Open the paper".
- **C3** [A11] `.ex-head, every page` - the title gets focus, but its description is empty (constraint 4, a SHOULD). [severity: cosmetic] [domain: accessibility] [who: drawing]
  Change: `aria-describedby` to the two sentences, when and how sure.
- **C4** [A12] `source/page.js:say()` - the live region arrives already holding its text, so the first message after Back may not be spoken. Not confirmed with a real screen reader. [severity: cosmetic] [domain: accessibility] [who: drawing]
  Change: have the empty region there from the start and change only its text.
- **C5** [A13] `L at 1440:Open the paper, Shift+Tab` - focus lands on "Not tied to any work", scrolled from 487 to 2324. Escape and Close are right. [severity: cosmetic] [domain: accessibility] [who: drawing]
  Change: Shift+Tab from the start of the paper goes back to "Open the paper".
- **C6** [M8] `L:Orderbase, number 6, Enter; source/page.js:openWords()` - when "All 11" was closed, focus is on a source at opacity 0, then 0.46 after about 60 ms, full after about 170 ms. Constraint 47 wants the ring whole in its first frame. [severity: cosmetic] [domain: motion, accessibility] [who: drawing]
  Change: when a press opens the list, show it at once and fade only the words.
- **C7** [M9] `L at 1440:Tab between numbers, Enter on "+1"` - the old edge runs back beside the new one for 160 to 195 ms. After leaving a line and returning within 60 ms, two show for about 100 ms. [severity: cosmetic] [domain: motion] [who: drawing]
  Change: in `focusout`, do nothing if `relatedTarget` is another line or source. In `light()`, remove edges still running back.
- **C8** [M10] `L&state=error&stuck` - "Try again" goes from 97 to 119 and back to 97 px (constraint 36). [severity: cosmetic] [domain: motion] [who: drawing]
  Change: give it the width of its longer text from the start.
- **C9** [M11] `L&state=error:Try again succeeds; source/page.js:show()` - the title and both sentences were there and fade a second time. The step from loading to ready is not drawn. [severity: cosmetic] [domain: motion] [who: drawing; builder: rt-79]
  Change: keep the head and fade only what is new. Draw loading to ready once.
- **C10** [D11] `L, page.html?press=perl-2; source/graph.js` - quotes name more than the lines count. The resume names PostgreSQL and Git, which do not list it. SQL says "One source so far", while old-resume.docx names it too. cv-2016.pdf names Print orders and Tansy & Rook but counts only for Orderbase. print-orders-plan.docx is no source for Print orders. [severity: cosmetic] [domain: design] [who: drawing]
  Change: bring the source lists in line with the quotes, together with B2. Then check the counts in head and brief again.
- **C11** [D12] `brief.md:2, 3` - two sentences do not match the drawing. "Its counts add up to the lines of the page" holds for the job (41), not for a technology: Orderbase counts 2 and shows 3 lines. "Five sources, then All 11": with six, all six are shown. The third point of D12 is in S10. [severity: cosmetic] [domain: design] [who: brief]
  Change: correct both sentences.
- **C12** [D13] `page.html?press=orderbase-2, v1-waiting-*; source/page.js:lineHtml()` - the head speaks of Print orders, but the first block is Corrigan & Vale Print, and nothing shows which line was pressed. The class `here` has no style. [severity: cosmetic] [domain: design] [who: drawing]
  Change: a thicker line at its left, in ink, not maroon.
- **C13** [D14] `L at 390` - "Projects" begins about 640 px below the top of the page; the first screen ends just above "Roles". [severity: cosmetic] [domain: design] [who: drawing]
  Change: put the two links on one row, with shorter words if they do not fit. They stay before the claims, as section 8 says. Not tried.
- **C14** [D15] `v1-full-390, v1-card-390, 320; v1-own-*` - "· One source so far" begins a line with a loose dot. The gap after "Roles" is about 31 px, the others 18. "Only your own word" stands three times on a small page. [severity: cosmetic] [domain: design] [who: drawing]
  Change: drop the dot when the words wrap, even out the gap, say the sentence once at the end.

### Outside this drawing, not counted

- The paper's title has the focus while the panel fades in, so its ring is at 0 in the first frame. That is `source-open` as approved.
- The approved Record table is too wide at 200 % text and 1100 px. It is open point 1 of the brief, for rt-82.
- axe: `role="dialog"` on an `aside` for the paper on a phone. Minor; use a `div`.

## Acceptance criteria (rt-35)

From step 3, with what the other steps change.

| Criterion | Result | Note |
| --- | --- | --- |
| 14 projects, 11 sources at 1440 | met | claims left, sources right; "All 14" and "All 11" lead to the rest. See S11, S14 |
| One column at 390 and 320, a number opens under its line | met | see S12 |
| Ten states, light and dark, 390 and 1440 | met | all are there |
| Back says where it leads | met | "Back to Larkspur Maps", "Back to Print orders" |
| The maroon edge joins line and source | met at rest only | `v1-point-1440`, `v1-point-1100`; fails after scrolling (S16) |
| `career-page` in the index, every path exists | met | 129 paths, none missing |
| `motion.yaml`: only additions | met | 36 lines added against `origin/dev`, none removed; none by this brief's own commit |
| Review file beside it, no blocking finding open | **not met** | this is the file; B1, B2 and B3 are open. The index's `review:` still points to `brief.md` |
| Only made-up names | met | in all that was viewed and in the page text |

**What brief F needs:** ticks, a line taken in, one with a yes, one whose sources disagree and held sources are there. A waiting line with one source does not say so (S3). 130 lines are drawn but hard to use (S8). What one tick takes is not settled (B3, S7).

## Where the critics differed

| Question | Chosen | Not chosen |
| --- | --- | --- |
| Quotes that do not name the project (B2): how heavy | blocking. The test of the brief is "where each of it is written", and 10 of 11 technology lines fail it | significant (step 3) |
| Wrong number on the yes button (B3): how heavy | blocking. Nothing becomes true without the owner's yes, so its number must be right. In S7 the number is right and only the rule is missing, so S7 stays significant | significant (step 1) |
| Ticks on a followed page (B3) | none there | one tick state shared by all pages: one more place to change the number unseen |
| "What is pressed does not move" (M6) against scrolling to it (A4, A5) | one rule for S12, S13 and S15: nothing scrolls unless the thing just opened or the focus would be out of view; then the least that shows it. Put it into section 7 | the sentence as it stands, which the drawing already breaks |
| Does a pressed line stay still? Step 2 measured 0 px, step 1 measured 778 | both are right: 0 px while the margin fits, 778 with all 11 open (S14) | |
| Does "All 14" stay still? Step 2 says 0 px | for the button at that press, yes. "All 11" still moves focus and page (S11) | |
| Is focus ever hidden at 1440? Step 1 found none | none while tabbing. A mouse press with the paper open does it (S19) | |
| Words when the margin is too tall (S14) | under the line. That form exists, and the line stays | placing the source level with its line |
| Which lines a source lights (S9, S18) | its own button: all, and named as links. Its opened words: one | all lines in both |
| Another number while the paper is open (S19) | change the paper | close it: the owner would have to open it again |
| Perl and SQL (B2) | change the quote | move them to Street index: that changes the counts of the page |
| The dispute about Perl (S4) | stays on Perl | moving it to the project, which already has a yes |
| "Where" on a client page (D7, D12) | first, as in the table; a project's page also starts with where it belongs | changing the table to the drawing |
| 130 lines (S8) | draw the groups here, leave saving to brief F | taking the claim out |
| The two links on a phone (C13) | one row before the claims, so the reading order is the same at every width | after the claims |

## Recommended Changes

1. Make every number lead to words that prove its line, and every "how sure" true: B2, S1 to S6, C10.
2. Settle what one yes takes, in writing, before brief F: B3, S7, S8.
3. Mend everything that scrolls together, then measure once: B1, S12 to S16, S20.
4. Mend the edge and the paper: S16 to S19, C5, C7.
5. Then S9 to S11, S21 and the rest of the cosmetic ones.
6. Correct the brief: sections 1 and 4 (S14), 2 and 3 (C11), 7 (the rule about scrolling), 10 (B2, B3, S7, S8).
7. Redraw the pictures and run the checks again. Add checks for B1, B3, S11, S13, S16 and S20. Point the index's `review:` to the review.

## What held up

- The layout answers the owner's question from a job, a project and a technology. The eye meets the name, then the counts, then the projects.
- The 41 lines of Larkspur, its head and the "lines here" of every source add up. Every name on 131 pages leads somewhere.
- The quotes for Print orders, Senior software developer, Orderbase and Brazing level 2 say what their lines claim.
- Unknown is never "no". Held pieces show no name, no number and no gap. In a conflict neither side is preselected.
- No keyboard traps, a 3 px ring on every stop, headings without gaps, no target under 44 px at 1180 touch, forced colours, no sideways scrolling at the four widths measured. axe had one minor remark.
- The first edge takes about 160 ms, and a sweep over 21 lines draws once. The pressed line moved 0 px with the margin in view. Back restores the place to the pixel. Less motion is right everywhere it was compared.
- 130 lines: lighting a line cost 1.4 ms (median), 4.5 ms at most.
- Type, marks and colours follow the approved look in both themes. No finding needs a change to `motion.yaml`.

## Changes Made

None. This is a review.

## Remaining Issues

- Decisions for the brief, each with advice above: B3, S7, S8, S14 and the rule about scrolling. The standing yes for what the drawing lacks covers them. S7 decides what one yes takes, so brief F should show it to the owner.
- Not checked: a real screen reader, a real phone or slower machine, Safari and Firefox, Windows with a real contrast theme, people. The browser's own Back, the step from loading to ready, and saving on the card are not drawn. The brief's contrast table was not measured again; axe found no contrast fault in six states. The author's 293 checks were not run again. Not each of the 121 pictures was viewed on its own.
- To look at after the redraw: whether "One source so far" on more lines (S3) keeps the page calm, and whether the edge still reads well when words open under the line on a wide window (S14).

## Summary

The structure is right: claims left, sources right, a number between them, and one column on a phone. It is not ready to build. Most quotes under a project do not prove their line, the yes button can show a wrong number, and on a phone focus goes behind the bottom bar. All three can be mended within this layout. Most of the rest is about where the screen and the focus go after an action, and about an edge that loses its source once the reader scrolls. What one yes takes must be in writing before brief F starts.

## Verdict

needs_revision
