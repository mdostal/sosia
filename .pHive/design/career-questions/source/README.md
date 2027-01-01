# Career questions — source

Standalone HTML drawings for brief F (`rt-36-brief-f-job-card-and-questions`, `PANT-4825`):
- `waiting.html` — Job cards in Waiting, all 6 question kinds, giver & no-employer cards, 130-line saving in parts, and all card/Waiting states.
- `page.html` — The same `"Which one is right?"` block directly under the head of an opened timeline page.
- `home.html` — The same `"Which one is right?"` block on Home (right column at 1440px, directly after `"Try a question"` at 390px).
- `timeline.html` — Way from a `?` on the timeline to its card (`Answer on the card`, never `"cannot take your answer yet"`), plus after-Yes state with `?` gone.

## Commands (Node 24)

```bash
export PATH="$HOME/.nvm/versions/node/v24.18.1/bin:$PATH"
node .pHive/design/career-questions/source/build.mjs
node .pHive/design/career-questions/source/measure.mjs
node .pHive/design/career-questions/source/shoot.mjs
```

Everything is built from `web/src/tokens.css`, `.pHive/brand/motion.css`, `.pHive/design/career-marks/source/shell.mjs`, and `.pHive/design/career-page/source/page.css` without modifying them. All names, firms, projects, and papers are strictly made up.
