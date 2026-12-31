# Source of the drawing "one opened page with its margin"

| File | What it is |
| --- | --- |
| `graph.js` | `Graph`: the made-up career as one graph. Jobs, 14 projects, clients, certificates, sources, the words each source has for a line. Every page is read out of it, so a job, its project and a technology never say different things |
| `page.js` | `Page`: the page. `make(key)` gives what stands on it (blocks, lines, numbers), `open(key, options)` the element with all it does, `Page.Paper` the paper from the right |
| `page.css` | its style: two columns from 47 rem of the page itself, one column below |
| `timeline.js`, `timeline.css` | puts the page under its row on the drawn timeline |
| `record.js`, `record.css` | the 320 px piece beside Record's Certificates |
| `card.html` | the page with ticks, for brief F |
| `build.mjs` | makes `../page.html` (out of career-years' `drawn.html`), `../record.html` (out of real-twin's) and `../card.html` |
| `shoot.mjs` | pictures and checks: `pictures`, `widths`, `behaviour`, or all without a word (about two minutes, one browser) |
| `measure.mjs` | contrast, read from the page |

Run `node build.mjs` first. It needs the repo's `node_modules`, and the drawings of `career-marks`, `career-years` and `real-twin` beside it.

## Keys of a page

`job:<job>`, `role:<role>@<job>`, `project:<project>`, `client:<client>@<job>`, `tech:<technology>`, `tech:<technology>@<its use>` (one use: the words of its bar in the head), `cert:<certificate>`, `held:` (no name).

## `Page.open(key, options)`

| Option | Does |
| --- | --- |
| `level` | heading level of the title; blocks are one deeper, groups two. 4 on the timeline, 2 on the job card |
| `card` | the job card: a tick before each line without a yes, except where sources disagree, and "Your yes" among the jump links. Not on a page followed from it |
| `ticked` | called with `{ on, all, hid }` after every change: ticked, all ticks, ticked but closed now |
| `close: false` | no Close, for the job card |
| `copy` | a twin that is a copy of GigRadar: opens everything, changes nothing |
| `error`, `loading`, `ready` | the first page only; `ready`: after how many ms a loading page is there |
| `top()` | where fixed things at the top of the window end |

It gives `el`, `title()`, `go(key, from)`, `up()`, `refit()`, `all(block, open)`, `line(id)`, `entry(source)`, `number(line, source)`, `light(line)`, `tally()` and `model`. Call `refit()` after the element is put in, moved or gets another width.
