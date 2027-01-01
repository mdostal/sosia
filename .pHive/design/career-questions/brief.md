# Job card and “Which one is right?” questions

Brief F of the career plan (`rt-36-brief-f-job-card-and-questions`, `PANT-4825`, `.pHive/epics/real-twin/docs/career-ui-review.md` parts 1.5, 4, and 5, `.pHive/epics/real-twin/docs/career-ui-plan-review.md` part 3, `rt-18-career-cards.yaml`, and `rt-83-questions-on-home.yaml`). Where the story call (`D64`) and part 1.5 differ, the call wins: every undisputed line starts ticked, and one with a single source starts ticked and says `"one source so far"`.

Rendition `v2`, **approved** by the design review (`.pHive/audits/design-review/2026-12-31T194146/report.md`). Stands on brief A (`.pHive/design/career-marks/`), brief B (`.pHive/design/career-years/`), and brief E (`.pHive/design/career-page/`). The approved drawing (`.pHive/design/real-twin/`), `src/`, and `web/` are untouched. Everybody and everything in it is made up (`Larkspur Maps`, `Corrigan & Vale Print`, `Orderbase`, `Press tools`, `Print orders`, `Tansy & Rook`, `Marlo Quill`, `Bramblewick Cycles`, `Ostler & Finch`, `Guild of Small Forges`, `Thistledown Tools`, `Nettlebed Farm`).

**How it was made:** Frame0 is not installed, so that step did not run. The drawings are standalone HTML rendered by headless Chromium via Playwright (`source/build.mjs`, `source/measure.mjs`, `source/shoot.mjs`).

## The files

| Page | Shows | Query parameters |
| --- | --- | --- |
| `waiting.html` | Job cards in Waiting, all 6 questions, giver & no-employer cards, 130-line saving in parts, and every card/Waiting state (**rt-18** builds this) | `?state=full`, `q-years`, `q-jobs`, `q-spelling`, `q-saysno`, `q-version`, `q-stay`, `something-else`, `dont-know`, `later`, `saved`, `undone`, `not-saved`, `half-done`, `line-changed`, `three-done`, `nothing`, `giver-full`, `giver-few`, `no-employer-full`, `no-employer-few`, `card-130-progress`, `card-130-stopped`, `copy`, `from-timeline`, `answered-meanwhile` |
| `page.html` | The exact same `"Which one is right?"` block directly under the head of an opened timeline page (**rt-18** / **rt-79**) | `?state=open`, `saysno`, `something-else`, `saved`, `dont-know`, `later`, `not-saved`, `copy` |
| `home.html` | The exact same `"Which one is right?"` block on Home: right column at 1440 px, directly after `"Try a question"` at 390 px (**rt-83** builds this) | `?state=three`, `done`, `ten`, `none`, `saved`, `later`, `not-saved`, `copy` |
| `timeline.html` | Way from a `?` on `"What you worked with"` to its card (`Answer on the card`, never `"cannot take your answer yet"`), and after Yes with `?` gone (**rt-18**) | `?state=open`, `answered` |

All four accept `&theme=dark`, `&motion=reduce`, and `&text=200`. Pictures are `v2-<state>-<width>-<theme>.png`. Hero summary: `v2.png` (copy of `v2-q-years-1440-light.png`). Rebuild instructions: `source/README.md`.

## States and pictures

| Surface / state | Pictures (`1440` & `390`, `light` & `dark` unless noted) |
| --- | --- |
| Waiting default (at most 3 cards) | `full` |
| Question 1: two years (`2018` vs `2019` for start at Larkspur Maps) | `q-years`, `q-years-320-light`, `q-years-1100-light`, `q-years-text200-1440-light`, `q-years-forced-1440-light` |
| Question 2: one job or two (`Software engineer`/`Mechanical engineer`, `Team lead`/`Team assistant`, `Junior developer`/`Senior developer`; NOT `Developer`/`Senior software developer`) | `q-jobs` |
| Question 3: two spellings of an employer (`Corrigan & Vale Print` vs `Corrigan and Vale Printing`) | `q-spelling` |
| Question 4: a source that says no (`Perl` at Larkspur Maps, `reference-letter.pdf` says no) | `q-saysno` |
| Question 5: an unsure certificate version (`Orderbase specialist`, Version 4 vs Version 5) | `q-version` |
| Question 6: `"Which stay?"` (`Press tools` at Corrigan & Vale Print, Mar 2009–Aug 2012 vs Mar 2018–Nov 2019) | `q-stay` |
| `"Something else"` open with text field | `something-else` |
| `"I don't know"` answered (quiet receipt, keeps what both share) | `dont-know` |
| `"Later"` answered (quiet receipt, moves to end) | `later` |
| Saved (joined `waiting-yes` receipt with `"Undo is here until you leave this page"` and `Undo`) | `saved` |
| Undone (everything back as it was) | `undone` |
| Not saved (error alert with `Try again`, keeping all ticks and choice) | `not-saved` |
| Half-done card kept on close | `half-done` |
| Line changed since opening (`"This line is new, look again"`) | `line-changed` |
| Three done (`"That is enough for now"` and `"Next three"`) | `three-done` |
| Nothing to ask (`"Nothing asks for you. 180 lines have one source so far"`, plain link) | `nothing` |
| Giver of certificates: full (`Ostler & Finch`) and few (`Guild of Small Forges`) | `giver-full`, `giver-few` |
| `"No employer named"`: full and few | `no-employer-full`, `no-employer-few` |
| 130-line card saving in parts, ends first: mid-save and stopped at 60 (`60` saved, `70` not saved, `Go on with the remaining 70`) | `card-130-progress`, `card-130-stopped`, `card-130-stopped-320-light` |
| Copy of GigRadar (read-only across Waiting, opened page, Home) | `copy`, `page-copy`, `home-copy` |
| Opened timeline page with `"Which one is right?"` under head | `page-open`, `page-saved`, `page-copy` |
| Home `"Your sources disagree"`: 3 open, 3 done, >10 cap (`"10 that matter most. The other differences stand at their jobs."`), 0 open (omitted) | `home-three`, `home-three-320-light`, `home-three-1100-light`, `home-three-forced-1440-light`, `home-done`, `home-ten`, `home-none` |
| Way from `?` on timeline to its card, after Yes (`?` gone), and already answered meanwhile | `timeline-open`, `timeline-open-320-light`, `timeline-answered`, `from-timeline`, `answered-meanwhile` |

## Builder notes for `rt-18` and `rt-83`

### 1. Job card in Waiting (`rt-18`)
- Built as `.opened.pg` from `career-page` with ticks before every undisputed line (`pg-view ticks`).
- **D64 starting ticks:** Every undisputed line starts ticked, including lines with a single source. Any line with one source explicitly says `"one source so far"` (e.g. `Print orders` on `Larkspur Maps`).
- **D84 one job or two:** Ask for different trades (`Software engineer` / `Mechanical engineer`), contrasting roles (`Team lead` / `Team assistant`), and conflicting ranks (`Junior developer` / `Senior developer`) in the same years. Do NOT ask for `Developer` and `Senior software developer`: show ONE ticked line (`Senior software developer`, `Also written as: Developer`) with both wordings under its sources.
- **Disputed lines:** Mount the shared `Question` component in place of a tick. Neither side is preselected.
- **Project untick cascade (Brief E §10):** Unticking a project unticks its `used` technologies, `result` lines, and clients tied only to that project, showing `"Left out, with what stands under it."` Re-ticking the project restores what it unticked; ticking one child re-ticks only the parent project.
- **Primary Yes button:** Carries the live count of ticked lines (`Yes to 13 lines`, or disabled `Nothing ticked` at 0). Unticked lines stay waiting without a no.
- **At most three cards:** Show at most 3 cards per batch; when all 3 are answered, show `"That is enough for now"` and `"Next three"`.
- **130-line card:** Group projects by year (newest first, `"Without dates"` last) with jump links and per-year tick counts. Over 100 lines saves in parts, ends first (roles and projects before technologies). If it stops partway (e.g. at 60 of 130), say plainly how many are saved (`60`), how many are not saved yet (`70`), and offer `Go on with the remaining 70`.
- **Line changed since opening:** Save unchanged lines and flag only the changed line inline with `"This line is new, look again."`
- **Nothing to ask:** Show `"Nothing asks for you."` and a plain link `"180 lines have one source so far"` (exact wording; hide Waiting count badge).
- **Way from timeline `?`:** Replace `"cannot take your answer yet"` on timeline `?` panels with `"Answer on the card"` pointing to the card in Waiting (with `"Opened from your timeline"` and `"Back to timeline"`). If the card was already answered meanwhile, show `"This was already answered. Here are the cards still waiting."` above the remaining cards.

### 2. Shared `"Which one is right?"` block (`rt-18` & `rt-83`)
- Drawn once (`source/question.js` + `.qb` in `source/questions.css`) and reused verbatim on job cards, opened timeline pages (directly under the head), and Home.
- Uses a CSS container query (`@container q (min-width: 38rem)`): both sides stand beside each other when the block is at least `38rem` wide (job card and opened page at `1440px`) and stack cleanly below each other in narrower containers (`390px`, `320px`, and the `380px` Home right column).
- Neither side is preselected (plain buttons, never mustard beforehand). Every question shows each side's value, distinct source count, exact words with Sosia maroon highlight (`--source-pale` / `--source`), `"Open the paper"` button opening the side paper viewer at the exact words, `"I don't know"`, and `"Later"`.
- **Motion:** Factual choice or card `Yes` plays `waiting-yes` (owner half `.mo-still` meets twin half `.mo-meet` + `.mo-tick`, `"Undo is here until you leave this page"`). `"I don't know"`, `"Later"`, and `Undo` play `note-saved` (quiet receipt, never `waiting-yes`). 130-line batch progress uses the new additive `card-parts` entry in `.pHive/brand/motion.yaml`.

### 3. Home block (`rt-83`)
- Heading: `"Your sources disagree"`. Placed in the right column at `>=1100px` and directly after `"Try a question"` at `<1100px` (DOM order matches mobile reading order with CSS grid placement on desktop and zero gaps).
- Shows up to 3 questions, then `"That is enough for now"` and `"Next three"`.
- When more than 10 questions are open, caps Home at 10 with `"10 that matter most. The other differences stand at their jobs."`
- When 0 questions are open, renders nothing at all (no heading, no empty box, no `"0 questions"` item under `"What is missing"`).

## Measured contrast (`source/measure.mjs`)

Every colour comes from `web/src/tokens.css`. All 29 pairs pass WCAG 2.2 AA (`4.5:1` text, `3.0:1` UI) in both light and dark themes:

| Pair | Light | Dark | Needed |
| --- | --- | --- | --- |
| Question heading | 16.54 | 13.38 | 4.5 |
| Question outline | 16.54 | 13.38 | 3 |
| Side value | 15.08 | 15.19 | 4.5 |
| Distinct source count | 6.62 | 8.58 | 4.5 |
| Source exact quote | 15.08 | 15.19 | 4.5 |
| Highlighted exact words | 12.57 | 11.96 | 4.5 |
| Open the paper link | 7.23 | 8.52 | 4.5 |
| Side choice button text | 16.54 | 13.38 | 4.5 |
| Side choice button outline | 4.33 | 4.51 | 3 |
| I don't know / Later text | 15.08 | 15.19 | 4.5 |
| I don't know / Later outline | 3.95 | 5.12 | 3 |
| One source so far label | 7.26 | 7.56 | 4.5 |
| Checkbox outline | 16.54 | 13.38 | 3 |
| Primary Yes button text | 9.44 | 9.00 | 4.5 |
| Something else input text | 16.54 | 13.38 | 4.5 |
| Something else input outline | 4.33 | 4.51 | 3 |
| Joined receipt (owner half) | 14.26 | 11.34 | 4.5 |
| Joined receipt (twin half) | 12.92 | 11.90 | 4.5 |
| Joined receipt tick stroke | 5.61 | 8.17 | 3 |
| Quiet receipt (I don't know) | 15.08 | 15.19 | 4.5 |
| Quiet receipt subtext | 6.62 | 8.58 | 4.5 |
| Not saved alert title | 6.11 | 7.86 | 4.5 |
| Not saved alert outline | 6.11 | 7.86 | 3 |
| Line changed notice | 14.36 | 11.52 | 4.5 |
| 130-line stopped title | 6.11 | 7.86 | 4.5 |
| 130-line progress fill | 8.89 | 9.11 | 3 |
| Nothing asks for you link | 8.89 | 9.11 | 4.5 |
| Timeline ? callout text | 14.26 | 11.34 | 4.5 |
| Timeline ? bar text | 14.26 | 11.34 | 4.5 |

## What did not run

- Frame0 is not installed (`*.f0` files not generated; standalone HTML + PNG exports used).
- Real screen readers (VoiceOver, NVDA, JAWS), physical phone hardware, Safari/Firefox, real Windows High Contrast OS mode, and human usability testing were not run; automated checks covered headless Chromium at `320`, `390`, `1100`, `1280`, `1440`, `200%` text, WCAG 1.4.12 text spacing, Chromium `forced-colors: active`, `prefers-reduced-motion: reduce`, and `axe-core` WCAG 2.1/2.2 AA (`305` checks, `0` violations).
