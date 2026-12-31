## Measures: sosia-timeline / owner / mobile

- Snapshot: `sosia-timeline-owner-mobile-20261231T034037Z`
- Screens (states): 16; heavy: **2** (score >= 55 or a measure over its threshold)
- Flows: 1; found: 1; long: **0**
- Dead ends: 0
- UI laws: screens flagged **0**; long flows without progress shown: **0** (reported, not scored)
- Contrast themes: light, dark
- Weights: controls=3, controlsAboveFold=1, words=2, sections=1, fields=2, requiredFields=1, depth=1, modals=1, linksOut=0.5, contrastFailures=2

### Top 16 screens by complexity score

| # | Score | Route | Title / dialog | Controls (fold) | Words | Sections | Fields (req) | Depth | Modals | Links out | Contrast light | Contrast dark | Top contributors | Heavy |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 39.4 | `/#/waiting` | Sosia | 130 (13) | 1076 | 40 | 2 (2) | 1 | 0 | 3 | 0 | 0 | controls 14.2, words 8.9, sections 5.7 | **yes**: controls 130 >= 100 |
| 2 | 29.5 | `/#/timeline` | Sosia | 44 (8) | 757 | 33 | 1 (0) | 2 | 0 | 5 | 0 | 0 | controls 8.8, words 7.7, sections 5.6 |  |
| 3 | 29 | `/#/timeline` | Sosia | 17 (13) | 1669 | 61 | 1 (0) | 2 | 0 | 5 | 0 | 0 | words 10.1, sections 6.1, controls 4.6 | **yes**: words 1669 >= 1500 |
| 4 | 28.7 | `/#/record?view=facts` | Sosia | 62 (23) | 523 | 4 | 2 (0) | 1 | 0 | 4 | 0 | 0 | controls 10.5, words 6.4, fields 3.4 |  |
| 5 | 28.2 | `/#/timeline` | Sosia | 16 (13) | 651 | 33 | 1 (0) | 1 | 0 | 5 | n/a | n/a | words 8.3, sections 6.4, controls 5.1 |  |
| 6 | 26.4 | `/#/record?view=evidence` | Sosia | 52 (23) | 331 | 5 | 2 (0) | 1 | 0 | 3 | 0 | 0 | controls 9.6, words 4.9, fields 3.4 |  |
| 7 | 25.8 | `/#/timeline` | Sosia | 18 (13) | 726 | 26 | 1 (0) | 2 | 0 | 5 | 0 | 0 | words 7.6, sections 5.3, controls 4.8 |  |
| 8 | 25.8 | `/#/timeline` | Sosia | 17 (14) | 668 | 34 | 1 (0) | 2 | 0 | 5 | 0 | 0 | words 7.3, sections 5.6, controls 4.6 |  |
| 9 | 25.6 | `/#/timeline` | Sosia | 21 (16) | 399 | 5 | 1 (0) | 2 | 0 | 5 | n/a | n/a | words 6.4, controls 6.2, depth 3.2 |  |
| 10 | 23.8 | `/` | Sosia | 35 (13) | 229 | 8 | 0 (0) | 1 | 0 | 8 | n/a | n/a | controls 8.8, words 4.4, sections 4.0 |  |
| 11 | 21.8 | `/#/record` | Sosia | 32 (25) | 159 | 4 | 2 (0) | 1 | 0 | 3 | 0 | 0 | controls 7.2, controlsAboveFold 3.4, fields 3.4 |  |
| 12 | 21 | `/` | Sosia | 32 (3) | 244 | 9 | 0 (0) | 1 | 0 | 3 | n/a | n/a | controls 8.3, words 4.6, sections 4.2 |  |
| 13 | 19.2 | `/#/record?view=recordings` | Sosia | 22 (22) | 89 | 5 | 2 (0) | 1 | 0 | 3 | 0 | 0 | controls 5.6, fields 3.4, controlsAboveFold 3.2 |  |
| 14 | 18.4 | `/#/talk?ask=What%20am%20I%20best%20at%2C%20and%20what%20shows%20it%3F` | Sosia | 12 (12) | 143 | 6 | 3 (0) | 1 | 0 | 3 | 0 | 0 | fields 4.6, controls 3.4, sections 3.0 |  |
| 15 | 16.5 | `/` | Sosia | 30 (8) | 216 | 8 | 0 (0) | 0 | 0 | 3 | 0 | 0 | controls 6.9, words 3.7, sections 3.4 |  |
| 16 | 13.1 | `/#/voice` | Sosia | 13 (13) | 114 | 4 | 0 (0) | 1 | 0 | 3 | 0 | 0 | controls 3.7, controlsAboveFold 2.4, sections 2.3 |  |

### Flows

| Flow | Found | Steps | Clicks | Typing fields | Screens | Branches | Dead ends | Long | Progress | Path |
|---|---|---|---|---|---|---|---|---|---|---|
| open the timeline | yes | 1 | 1 | 0 | 2 | 9 | 0 |  | not needed (<= 3 steps) | click link "Timeline" |

### UI laws

Reported, not scored. Primary actions: filled actions in the first viewport at WCAG 3:1 or more against their surround (target 1); standout: the top one's ratio vs the next action's. Colours: the top three of the first viewport; accent: coloured clusters beyond the top two (flagged over 15%). docs/measures.md "UI laws".

| Route | Title / dialog | Theme | Primary actions | Standout | Top 3 colours | Accent | Flags |
|---|---|---|---|---|---|---|---|
| `/#/waiting` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/#/waiting` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |
| `/#/timeline` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/#/timeline` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |
| `/#/timeline` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/#/timeline` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |
| `/#/record?view=facts` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/#/record?view=facts` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |
| `/#/record?view=evidence` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/#/record?view=evidence` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |
| `/#/timeline` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/#/timeline` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |
| `/#/timeline` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/#/timeline` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |
| `/#/record` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/#/record` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |
| `/#/record?view=recordings` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/#/record?view=recordings` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |
| `/#/talk?ask=What%20am%20I%20best%20at%2C%20and%20what%20shows%20it%3F` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/#/talk?ask=What%20am%20I%20best%20at%2C%20and%20what%20shows%20it%3F` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |
| `/` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |
| `/#/voice` | Sosia | light | 0 |  | #f7f9f9 94%, #c5cdc9 1%, #16211d 1% | 0% |  |
| `/#/voice` | Sosia | dark | 0 |  | #111917 94%, #e7edea 1%, #3b2c08 1% | 0% |  |

### Contrast

- Coverage: light: 0 failing elements on 12 of 16 states (4 not audited); dark: 0 failing elements on 12 of 16 states (4 not audited)
- Audit status per theme: light:ok=12, dark:ok=12, light:skipped=4, dark:skipped=4
