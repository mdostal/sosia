# The timeline and the cards before the rebuild (rt-01, PANT-4664)

Measured on 2026-12-30, on the app as it is on `dev` at `2da7cc6` (0.7.2). No screen was changed. Everybody and everything in the pictures is made up: it is the demo twin with `makeDemo({ faults: true })`, which has the faults the owner met. rt-05, rt-07 and the later timeline work are compared with this folder.

0.7.3 reached `dev` while this was being measured. It reads dates written as text and says "Title, Employer", so it already changes parts of findings 1, 6 and 7. Nothing here was measured on 0.7.3.

**In one line:** the colours pass, but the timeline does not tell the life. It draws 3 of 10 roles and 7 code folders, names no employer, and leaves the right side of the window empty.

"Ariadne" marks what the tool measured. "Layout" marks numbers from `look.ts`, which reads the same screens in a browser. "Seen" marks what a reader sees in the pictures: a judgement, not a measurement. Unless a finding says otherwise, it is the same in light and dark.

## Findings, worst first

### 1. A stranger cannot tell what this person did
Timeline, 1440 and 390, both themes. Seen, with counts from the layout.
- 11 bars are drawn: 3 roles, 1 project and 7 code folders such as `tube-miter-core`. Nothing on a bar says which is which.
- 7 of the 10 roles are missing from the chart. Three of those have both dates on file as text ("Mar 2009" to "Aug 2012"), a fourth ("Jan 2021" to "Present") too, but the app does not read them.
- No employer is named anywhere on the screen. "Consultant", held at two employers, is only a word in a sentence.
- "What you did" and "What came up" are not explained.

[wide, light](pictures/timeline-1440-light.webp), [wide, dark](pictures/timeline-1440-dark.webp)

### 2. On a phone, the chart's row names do not stand at their rows
Timeline, chart view, 390, both themes. Seen; the cause is in the code.
The names drift further down with each row. "SQL" stands about 44 px below its own line, a whole row. The column with the names is sized for an 800 px chart, but the chart is drawn 720 px wide: in `web/src/app.css` the later `.tl-chart { min-width: 720px }` (line 1088) overrides the phone's 800 px (line 1070).

[phone, light](pictures/timeline-chart-390-light.webp), [phone, dark](pictures/timeline-chart-390-dark.webp)

### 3. On a phone, the chart opens on the oldest years and says it opens on the newest
Timeline, chart view, 390, both themes. Seen and layout.
The text says "It opens on the newest"; the chart shows 2010 to 2016. The layout measured it at its far left end after Chart was pressed. The scroll to the end depends on the scale and the years only (`Timeline.tsx`, the effect on `scroller`), so it does not run when the list, a phone's first view, changes to the chart.

Same pictures as 2.

### 4. Everything is pushed to the left on a wide window
All screens, 1440, both themes. Layout.

| Screen | Content ends at | Empty on the right |
|---|---|---|
| Settings | 768 px | 672 px, 47% |
| Voice cards, all three ways | 1091 px | 349 px, 24% |
| Timeline, Home, Record | 1124 px | 316 px, 22% |

`main` stops at 980 px and stays left. The timeline cuts names for want of width (finding 5) beside 316 empty pixels. On Settings a single 576 px column runs to 4 screens. The cards' right column holds only one sentence until there are answers.

[Settings](pictures/settings-1440-light.webp), [cards](pictures/voice-hand-1440-light.webp)

### 5. Six of eleven bar names are cut off
Timeline, chart view, 1440 and 390, both themes. Layout.

| Name | Share that shows |
|---|---|
| react-spoke-calc | 5% |
| Interim operations lead for order systems and print automation | 6% |
| frame-geometry-wasm | 16% |
| jig-planner-cli | 53% |
| tube-miter-core | 86% |
| print-queue-worker | 96% |

They are cut in the middle of a letter, with no sign that there is more. The whole name is only in a hover title, which a phone does not have. Ariadne's `clipped-text` rule does not see this, as the names are cut by an SVG clip path.

### 6. What has no date becomes a sentence of names
Timeline, 1440 and 390, both themes. Layout.
One sentence of 274 characters holds twelve names, roles and code folders mixed: "Software developer, Senior software developer, Evening class teacher, Consultant, … dotfiles, tmp-cutlist-test-2." On a wide window it runs to 137 characters a line. Nothing in it can be opened or put right. On the phone's list it comes after about 4,400 px. Further down, a button says "28 pieces have no date", another number for something that sounds the same.

### 7. An end that is not on file looks like "still going"
Timeline and Record, 1440 and 390, both themes. Seen.
- On the timeline, "Workshop manager" runs from 2012 to the right edge, so two full roles seem to run side by side since 2018. Only a dashed outline hints that the end is unknown, and nothing explains the dashes.
- Record, Roles says "2012-05 – now" for it. Unknown is shown as a fact. The same table says "Not on file" for the four roles whose dates are there as text.

[Record, Roles](pictures/record-roles-1440-light.webp)

### 8. The cards ask about "you" and never about whom it is for
Voice cards, all three ways, 1440 and 390, both themes. Seen.
A message to a client reads "Hi there! 😊 Tiny delay on your frame … 🙏 … 🎨". The owner can say it is them or not, but not "fine for a friend, not for a client". Whom the card is for is small grey text, in one line with the instruction ("To a client, about a late frame. Swipe it up.").

[hand](pictures/voice-hand-1440-light.webp), [both](pictures/voice-both-1440-light.webp), [one](pictures/voice-one-1440-light.webp)

### 9. "Both on one card" shows one, and asks the opposite of its buttons
Voice cards, both on one card, 1440 and 390, both themes. Seen.
The question is "Which one is less like you?", and the two buttons say "Keep version 1" and "Keep version 2". A quick reader presses the wrong one. In spite of its name it shows one version at a time, also at 1440, where there is room for two side by side.

### 10. On a phone the timeline is a very long page that repeats itself
Timeline, list view, 390, both themes. Ariadne and layout.
Years take 4,975 px, 5.9 screens. The longest state Ariadne reached has 1,669 words, over its limit of 1,500 (`heavy-screen`). An open role comes back under every year: "Workshop manager from May 2012; the end is not on file" is repeated from 2025 down to 2012.

[phone list](pictures/timeline-390-light.webp)

### 11. More than half of the "What came up" rows are empty
Timeline, 1440 and 390, both themes. Seen.
Three of the five themes (Kubernetes, Perl, SQL) are bare lines, as their moments have no date. They take about 170 px of height at 1440. An empty row reads as "never came up"; it means "not known when".

### 12. The chart's text is very small on a phone
Timeline, chart view, 390, both themes. Layout.
Years and bar names are drawn at about 10.9 px, theme names at 11.7 px. The style sheet means them to be 12 px or more; finding 2 has the cause.

### 13. Small things to press
Ariadne, `target-size`, decisive.
- Settings, 1440 (12 findings) and 390 (8): links such as "Change your sides" are 17 px high, under 24.
- Timeline, chart view, 390: a moment is a target of 13 by 13 px.

### 14. The answers do not fit the first view of a phone
Voice cards, 390, both themes. Seen.
With both on one card the bar at the bottom covers part of "Neither", and "Later" is below it. With one card yes or no, "Sounds like me" takes half the width, breaks over two lines and has nothing beside it. Ariadne flags the overlaps as `fixed-overlay`, for a person to confirm. The page scrolls, so nothing is out of reach.

[both](pictures/voice-both-390-light.webp), [one](pictures/voice-one-390-dark.webp)

### 15. Settings is one long list
Settings, 1440 and 390, both themes. Ariadne and layout.
The highest complexity score of the screens in this audit: 38.1 at 1440 and 38.2 at 390 (55 counts as heavy). It is 4 screens long at 1440 and 5.1 at 390.

## What is good, and should stay so
- **Contrast:** no failure was found, see below.
- **No sideways scrolling** of the page on any screen measured.
- **Steps:** at 1440 the timeline, the cards, Record and Settings are each 1 step from Home. At 390 what sits under More takes one more; from the cards, Ariadne counted 3 to Settings. No dead ends.
- **Less motion:** nothing was running on any screen after it had settled, with or without it. With it, the hand of cards lies flat instead of tilted; the other six screens look exactly the same.

## Contrast numbers

| Measured by | What | Failures, light | Failures, dark | Not decided |
|---|---|---|---|---|
| Ariadne, 1440 and 390 | every state it could open again by address | 0 | 0 | listed as "Review" |
| axe-core in `look.ts` | the five screens and all three ways of the cards, 1440 and 390 | 0 | 0 | 0 to 44 pieces of text a screen |

The rule cannot judge text in a drawing, so **the chart's own text is not covered by these zeros**. Worked out from the colours in `web/src/tokens.css`:

| Chart part | Light | Dark | Needed |
|---|---|---|---|
| Bar names (ink on lift) | 16.5 | 13.4 | 4.5 |
| Years and labels (soft on paper) | 6.6 | 8.6 | 4.5 |
| Bar outline (edge on paper) | 4.0 | 5.1 | 3 |

Per screen: [ariadne/contrast.md](ariadne/contrast.md), [ariadne/contrast.json](ariadne/contrast.json), and `contrast` in [layout.json](layout.json).

## What Ariadne ran, and what it did not
Ariadne 0.3.1 at `a30376e`, its `origin/dev`: the checkout on this computer was behind and lacked the fix for addresses with `#/`. It ran `crawl`, `contrast`, `digest`, `measure`, `chart` and `check`, at 1440 x 900 and 390 x 844. The charts are not kept here.

| Run | States, 1440 / 390 | Mean complexity | Contrast failures | Dead ends |
|---|---|---|---|---|
| Home, Timeline, cards as a hand, Record, Settings | 22 / 22 | 24.6 / 22.2 | 0 | 0 |
| Timeline, deeper | 16 / 16 | 25.6 / 24.5 | 0 | 0 |
| Cards, both on one card | 20 / 20 | 24.3 / 22.0 | 0 | 0 |
| Cards, one card yes or no | 20 / 20 | 24.2 / 21.8 | 0 | 0 |

- **Every crawl stopped at its state limit**, so "no dead ends" holds for what it reached, not for the whole app. Neighbouring screens it passed through (Waiting, Talk) are in the counts.
- **Contrast skipped most states of the cards**, because it can only open again what has an address. axe-core in `look.ts` fills that gap for the first card.
- **No answer was ever saved.** Ariadne blocks everything that writes. So the "Not saved" message in its runs is not a fault, and the end of a round was not looked at.
- **Reduced motion:** Ariadne's crawl has no setting for it; only its contrast pass uses it. The reduced pass here is `look.ts`, at 1440 in light.
- **Motion is not graded by Ariadne:** its settings name `ariadne motion`, but this version has no such command. The repo's own `web/e2e/audit-motion.ts` ran instead, on the plain demo: 136 animation checks and 56 token checks, 0 failing.
- **The 30 judges and `ariadne judge` did not run.** This was one measuring pass. So whether a stranger understands the timeline (finding 1) is a reading of the pictures, not a panel's score.
- `clipped-text` also fired on the hand of cards. That is the card behind, covered on purpose, so it is not a finding.
- `excludeRoutes` does not see what comes after `#`. Other screens were kept out by the names of their links instead.

The twin measured here owns its records. The owner's is still a copy of GigRadar's and shows a notice above the timeline, which is not in these pictures.

## Run it again
`look.ts` writes PNG files; the pictures here were turned into WebP afterwards. `record-roles-1440-light.webp` was taken by hand. The states are capped in the three `*.config.json` files (22, 20 and 16), below `KIT_STATES`.

```sh
npm run build:web
export KIT=<ariadne-ui-overhaul>/kit KIT_SCRATCH=<scratch> ARIADNE_REPO=<ariadne> TMPDIR=<scratch>/tmp KIT_STATES=60
for run in timeline hand both one; do bash .pHive/audits/real-twin-before/run-pass.sh $run; done
python3 .pHive/audits/real-twin-before/collect.py $KIT_SCRATCH <out>
node .pHive/audits/real-twin-before/look.ts <pictures> <layout.json>
```
