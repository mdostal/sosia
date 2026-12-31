## Measures: sosia-timeline / owner / desktop

- Snapshot: `sosia-timeline-owner-desktop-20261231T033724Z`
- Screens (states): 16; heavy: **1** (score >= 55 or a measure over its threshold)
- Flows: 1; found: 1; long: **0**
- Dead ends: 0
- UI laws: screens flagged **0**; long flows without progress shown: **0** (reported, not scored)
- Contrast themes: light, dark
- Weights: controls=3, controlsAboveFold=1, words=2, sections=1, fields=2, requiredFields=1, depth=1, modals=1, linksOut=0.5, contrastFailures=2

### Top 16 screens by complexity score

| # | Score | Route | Title / dialog | Controls (fold) | Words | Sections | Fields (req) | Depth | Modals | Links out | Contrast light | Contrast dark | Top contributors | Heavy |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 41 | `/#/waiting` | Sosia | 134 (20) | 1073 | 40 | 2 (2) | 1 | 0 | 8 | 0 | 0 | controls 14.3, words 8.8, sections 5.7 | **yes**: controls 134 >= 100 |
| 2 | 32.8 | `/#/timeline` | Sosia | 22 (17) | 726 | 26 | 1 (0) | 3 | 0 | 10 | n/a | n/a | words 8.8, controls 6.4, sections 6.1 |  |
| 3 | 31.5 | `/#/timeline` | Sosia | 20 (17) | 651 | 33 | 1 (0) | 2 | 0 | 10 | n/a | n/a | words 8.3, sections 6.4, controls 6.0 |  |
| 4 | 29.9 | `/#/record?view=facts` | Sosia | 66 (34) | 520 | 3 | 2 (0) | 1 | 0 | 9 | 0 | 0 | controls 10.8, words 6.4, controlsAboveFold 4.0 |  |
| 5 | 28.3 | `/#/timeline` | Sosia | 20 (17) | 714 | 24 | 1 (0) | 4 | 0 | 10 | 0 | 0 | words 7.5, controls 5.2, sections 5.2 |  |
| 6 | 28.1 | `/#/timeline` | Sosia | 27 (26) | 360 | 5 | 1 (0) | 2 | 0 | 10 | n/a | n/a | controls 7.4, words 6.0, controlsAboveFold 4.1 |  |
| 7 | 27.7 | `/#/record?view=evidence` | Sosia | 56 (31) | 328 | 4 | 2 (0) | 1 | 0 | 8 | 0 | 0 | controls 10.0, words 4.9, controlsAboveFold 3.8 |  |
| 8 | 26.8 | `/#/timeline` | Sosia | 25 (24) | 719 | 5 | 1 (0) | 3 | 0 | 10 | 0 | 0 | words 7.5, controls 6.1, depth 3.4 |  |
| 9 | 26.3 | `/#/timeline` | Sosia | 25 (22) | 375 | 5 | 1 (0) | 1 | 0 | 10 | n/a | n/a | controls 7.1, words 6.2, controlsAboveFold 3.7 |  |
| 10 | 25.2 | `/#/timeline` | Sosia | 28 (24) | 394 | 5 | 1 (0) | 3 | 0 | 10 | 0 | 0 | controls 6.6, words 5.5, depth 3.4 |  |
| 11 | 24.1 | `/` | Sosia | 36 (13) | 241 | 8 | 0 (0) | 1 | 0 | 8 | n/a | n/a | controls 9.0, words 4.6, sections 4.0 |  |
| 12 | 23.3 | `/#/record` | Sosia | 36 (36) | 156 | 3 | 2 (0) | 1 | 0 | 8 | 0 | 0 | controls 7.8, controlsAboveFold 4.1, fields 3.4 |  |
| 13 | 20.5 | `/#/record?view=recordings` | Sosia | 26 (26) | 86 | 4 | 2 (0) | 1 | 0 | 8 | 0 | 0 | controls 6.3, controlsAboveFold 3.5, fields 3.4 |  |
| 14 | 18.2 | `/` | Sosia | 34 (13) | 213 | 7 | 0 (0) | 0 | 0 | 8 | 0 | 0 | controls 7.5, words 3.6, sections 3.2 |  |
| 15 | 15.5 | `/#/voice` | Sosia | 17 (17) | 137 | 4 | 0 (0) | 1 | 0 | 8 | 0 | 0 | controls 4.6, controlsAboveFold 2.8, words 2.6 |  |
| 16 | 10 | `/#/talk?ask=What%20am%20I%20best%20at%2C%20and%20what%20shows%20it%3F` | Sosia | 10 (10) | 21 | 2 | 0 (0) | 1 | 0 | 8 | 0 | 0 | controls 3.0, controlsAboveFold 2.0, depth 1.7 |  |

### Flows

| Flow | Found | Steps | Clicks | Typing fields | Screens | Branches | Dead ends | Long | Progress | Path |
|---|---|---|---|---|---|---|---|---|---|---|
| open the timeline | yes | 1 | 1 | 0 | 2 | 8 | 0 |  | not needed (<= 3 steps) | click link "Timeline" |

### UI laws

Reported, not scored. Primary actions: filled actions in the first viewport at WCAG 3:1 or more against their surround (target 1); standout: the top one's ratio vs the next action's. Colours: the top three of the first viewport; accent: coloured clusters beyond the top two (flagged over 15%). docs/measures.md "UI laws".

| Route | Title / dialog | Theme | Primary actions | Standout | Top 3 colours | Accent | Flags |
|---|---|---|---|---|---|---|---|
| `/#/waiting` | Sosia | light | 0 |  | #f4f6f5 98% | 0% |  |
| `/#/waiting` | Sosia | dark | 0 |  | #111917 98% | 0% |  |
| `/#/record?view=facts` | Sosia | light | 0 |  | #f4f6f5 98% | 0% |  |
| `/#/record?view=facts` | Sosia | dark | 0 |  | #111917 98% | 0% |  |
| `/#/timeline` | Sosia | light | 0 |  | #f4f6f5 98% | 0% |  |
| `/#/timeline` | Sosia | dark | 0 |  | #111917 98% | 0% |  |
| `/#/record?view=evidence` | Sosia | light | 0 |  | #f4f6f5 98% | 0% |  |
| `/#/record?view=evidence` | Sosia | dark | 0 |  | #111917 98% | 0% |  |
| `/#/timeline` | Sosia | light | 0 |  | #f4f6f5 98% | 0% |  |
| `/#/timeline` | Sosia | dark | 0 |  | #111917 98% | 0% |  |
| `/#/timeline` | Sosia | light | 0 |  | #f4f6f5 98% | 0% |  |
| `/#/timeline` | Sosia | dark | 0 |  | #111917 98% | 0% |  |
| `/#/record` | Sosia | light | 0 |  | #f4f6f5 98% | 0% |  |
| `/#/record` | Sosia | dark | 0 |  | #111917 98% | 0% |  |
| `/#/record?view=recordings` | Sosia | light | 0 |  | #f4f6f5 98% | 0% |  |
| `/#/record?view=recordings` | Sosia | dark | 0 |  | #111917 98% | 0% |  |
| `/` | Sosia | light | 0 |  | #f4f6f5 98% | 0% |  |
| `/` | Sosia | dark | 0 |  | #111917 98% | 0% |  |
| `/#/voice` | Sosia | light | 0 |  | #f4f6f5 98% | 0% |  |
| `/#/voice` | Sosia | dark | 0 |  | #111917 98% | 0% |  |
| `/#/talk?ask=What%20am%20I%20best%20at%2C%20and%20what%20shows%20it%3F` | Sosia | light | 0 |  | #f4f6f5 98% | 0% |  |
| `/#/talk?ask=What%20am%20I%20best%20at%2C%20and%20what%20shows%20it%3F` | Sosia | dark | 0 |  | #111917 98% | 0% |  |

### Contrast

- Coverage: light: 0 failing elements on 11 of 16 states (5 not audited); dark: 0 failing elements on 11 of 16 states (5 not audited)
- Audit status per theme: light:ok=11, dark:ok=11, light:skipped=5, dark:skipped=5
