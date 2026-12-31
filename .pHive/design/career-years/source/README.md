# Source of the drawing "years of use and trays"

| File | What it is |
| --- | --- |
| `group.js`, `group.css` | `Group`: row rule, heading and key, rows, list, line of undrawn names, states, trays. Needs `marks.js` and `bars.js` of `../../career-marks/source/` |
| `life.js` | the made-up life: 34 technologies and the other states |
| `today.html`, `today.css` | today's timeline with the group in it. The style is the app's own `web/src/app.css` |
| `build.mjs` | makes `../today.html`, and `../drawn.html` out of career-marks' `explain.html` |
| `shoot.mjs` | pictures and checks: `pictures`, `widths`, `behaviour`, `review` (one check or more for each finding of the design review), or all without a word (about a minute, one browser) |
| `measure.mjs` | contrast |

Run `node build.mjs` first. It needs the repo's `node_modules`.
