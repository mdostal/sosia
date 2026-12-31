# The pieces for the next drawings (briefs B to F)

Take them over by import. Do not copy them: a word or a shape changed here must change everywhere.

| File | What it is |
| --- | --- |
| `shell.mjs` | makes a page that opens from disk: tokens, movement, fonts, logo, menu, the approved style, and the four files below |
| `marks.js`, `marks.css` | `Marks`: marks, key, words, counts, box, years-from |
| `bars.js`, `bars.css` | `Bars`: heading with counts and key, rows, bars with lanes, the thin line of a phone. They stand on the approved timeline's style (`timelineParts().css`) |
| `build.mjs`, `shoot.mjs`, `measure.mjs` | this folder's own pages, pictures, checks and contrast |

`shoot.mjs` runs every example below, so they work as written.

## A page of your own

```js
// node: .pHive/design/career-years/source/build.mjs
import { page, timelineParts, write } from "../../career-marks/source/shell.mjs";
const { css } = timelineParts();
const html = page({ title: "Timeline", current: "Timeline", css, js: "", body: '<div id="page"></div>', from: "source/years.html" });
// write("years.html", { ... }) takes the same and makes the file
```

`current` is the menu's page; without it there is no menu. On the page are also `esc`, `icon`, `ask` (the address), `NYET`. `timelineParts()` gives the approved timeline's style, its made-up life, and `frame()`, `lay()`, `ribbon()`, `phone()`. They want two functions of yours: `chartMark(piece)` after a label on the chart, `listMark(piece)` after a line in the list. See `explain.html`.

## A mark

```js
Marks.mark("auto");                                  // the pill "Taken in"
Marks.mark("auto", { alone: true });                 // the half square, 16 px, named "Taken in automatically"
Marks.mark("waiting", { alone: true, quiet: true }); // the drawing only: its words are in the button's name
Marks.mark("auto", { alone: true, onTwin: true });   // on a teal fill, in Talk
Marks.key(["auto", "waiting"]);                      // the key, one entry for each shape that is on the screen
```

States: `yes`, `auto`, `waiting`, `conflict`, `disagree`, `saysno`, `youno`, `held`, `one`. `yes` and `one` are words, and nothing alone.

**Mark the use, not the name.** On the chart: the shape alone, before the bar of a technology, after the label of anything else. In a list or a table: the pill.

**One source so far** is `one`. On the chart it is drawn with "?" and its box says "waits for your yes", because a bar without a mark means the owner's yes. In lists, tables and on pages it is soft words, with no pill, and it is never a task or a badge. The functions below do this by themselves.

## The words

```js
const p = { kind: "technology", name: "Orderbase", job: "Corrigan & Vale Print", from: "2009-03", to: "2012-08", state: "auto", sources: 2 };
Marks.explainWords(p);                  // { name, when, whenParts, sure, parts, press, spoken: { name, more } }, in the words of a page
Marks.explainWords(p, { on: "chart" }); // in the words of the box
Marks.headHtml(p, { id: "page-h" });    // the first three lines of an opened page
Marks.markFor(p);                       // its pill or soft words after a line in a list; "" for the owner's yes
Marks.yourYes(p);                       // the column "Your yes": "Not yet" in soft words, then the pill "Taken in"
Marks.counts([p, p]);                   // [{ state: "auto", text: "2 taken in automatically" }]
```

Never write such a sentence yourself, and never hand one in. When sources disagree, give the values and who says them:

```js
const perl = { kind: "technology", name: "Perl", job: "Corrigan & Vale Print", from: "2010", to: "2012-07", differ: { what: "from", values: [{ value: "2010", sources: 1 }, { value: "2011", sources: 1 }] } };
const dispute = { kind: "technology", name: "Perl", job: "Larkspur Maps", from: "2012-09", to: "2018-02", differ: { what: "use", yes: 2, no: 1 } };
Marks.explainWords(perl).when;    // "2010 or 2011 to 2012, from your time at Corrigan & Vale Print"
Marks.explainWords(dispute).sure; // "Sources disagree: 2 say you used it there, 1 says no"
const still = { ...p, differ: { what: "to", values: [{ value: "2018-02", sources: 1 }, { value: "going", sources: 2 }] } };
Marks.explainWords(still).when;   // "2009 to 2018, or still going, from your time at Corrigan & Vale Print"
```

A piece that is `held`, or has the owner's `yes` or `youno`, is settled: a `differ` left on it is not shown. To ask again, give it another state. So while a year is still open the piece must not be `yes`, and the year that the owner picks is written into the piece (`from`, `to`, `at`).

Kinds: `job`, `role`, `project`, `client`, `result`, `technology` (one use), `skill` (all its uses), `certificate`, `school`, `talk`. The comment above `explainWords` lists what each takes.

## The bars

```js
const skills = [{ kind: "skill", id: "skill-perl", name: "Perl", uses: [{ ...perl, id: "perl" }, { ...dispute, id: "perl-2" }] }];
const x = (year) => (year - 2008) * 40;                              // your scale, in px
const group = Bars.group(skills, { x, now: 2027, rem: 16 });         // heading, counts, key and rows, for a chart
const list = Bars.heading(skills, { on: "page" }) + Bars.strip(skills[0].uses, { from: 2008, now: 2027 }); // for a phone
```

`rem` is the size of the root's text, so the room of a mark grows with it. A bar whose mark would touch the bar before it goes to a second lane.

A use that is held, or that the owner said no to, has no bar and no line, and gives the whole skill no job and no year: it is only counted. `Bars` and `explainWords` do this by themselves. When you go through `uses` yourself, take `skill.uses.filter(Marks.shown)`, and `Bars.rows(skills)` for the skills that have a row at all.

## The box and the line

```js
const root = document.createElement("div"), openId = null; root.innerHTML = `<div style="position:relative" class="tl"><b data-job style="display:block">Software developer</b>${group}</div>`; document.body.append(root);
const pieces = new Map(skills.flatMap((s) => [[s.id, s], ...s.uses.map((u) => [u.id, u])]));
for (const b of root.querySelectorAll("[data-explain]")) Marks.describe(b, pieces.get(b.dataset.explain)); // its name and its description
const why = Marks.explain(root, { piece: (id) => pieces.get(id), outline: (id) => [], avoid: (id) => [], kept: () => openId, top: () => 30 });
const at = (el) => el.getBoundingClientRect(), bar = root.querySelector('[data-explain="perl"]');
Marks.drawYears(root.firstChild, Marks.yearsLines([at(root.querySelector("[data-job]"))], at(bar)), { play: true }); // measure before the page is put in
why.light();              // after a page was opened or closed
Marks.focusQuietly(bar);  // after Close or Escape
why.stop();               // before the chart is drawn again
```

- Each bar is a `button` with `data-explain="<id>"`. In a list whose buttons hold all the words, pass `{ ownName: true }` to `describe`.
- `outline` gives the shapes of the job (or the drawn project) the years come from: `Bars.covering(roles, use, now)` finds the roles. The box never lies on them. `avoid` gives the name and the other bars of the same skill: the box keeps off them while there is room. While a page is open the outline is that page's.
- Your own Escape listens on `document`, not in the capture phase. It leaves a key alone when `event.defaultPrevented` is true, and closes the page only when the focus is in the page or on the bar that opened it.
- The opened page needs `scroll-margin-top` as high as the fixed row of years, or a long page hides its title behind it. And a redraw puts the focus back (`focusPlace` in `explain.html`).
- When a press closes one page and opens another, scroll by what the pressed bar has moved. `explain.html` shows it.
- The job's own box (`kind: "job"`) and a result's have words here but no place on this chart yet: a job's name still unfolds its row. Briefs B and E place them.

| Brief | Takes |
| --- | --- |
| B years | `Bars`, marks, `describe`, `explain`. Not `drawYears`: slice 1 does without the line |
| C reading | `counts`, the pill in the receipt |
| D automatic | the pill, `explainWords`, `yourYes`, the key |
| E page | `headHtml`, a mark on each line, `yearsLines`, `drawYears`, `focusQuietly` |
| F questions | "Which one?", "Says no", "You said no", `differ`, `headHtml` |

## What not to do

- No half square where a tick box stands (job card, voice ticks), and no button around it.
- No mark on what has the owner's yes, and none before a skill's name.
- Never "confirmed", "accepted", "agreed" or "yes" for what was taken in automatically. No tick, no mustard.
- No link or button in the box, no `title`, no second box.
- No box under 1100 px or on touch. The opened page says it.
- No name, date or word of a held piece.
- Nothing in a mark moves, and no movement when a line is taken in automatically.
