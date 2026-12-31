// "What you worked with": the bars, the rows, the thin line of a phone. One name on the page: Bars. It needs marks.js before it.
//   use:   { id, name, job, project?, from, to, state, sources, differ? }, a piece of the kind "technology" for Marks.explainWords
//   skill: { id, name, uses: [use], talks? }
// All of it makes text and numbers from what it is given; nothing here looks at the page.
globalThis.Bars = (() => {
  const { start, end, ends, mark, drawn, shown, filled, key, counts, partsHtml, STATES } = globalThis.Marks;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const HIGH = 9, laneHigh = (rem = 16) => Math.max(28, rem + 4); // px: the bar; one lane of a row, which grows with the mark. What can be pressed is 26 high
  /** The uses that are drawn: never one that is held, or that the owner said no to. The heading still counts what is held. */
  const drawable = (uses) => uses.filter(shown).map(filled).filter((u) => u.from);
  const stop = (d, now) => (d === "going" ? now : end(d));

  /**
   * From where to where, in years. a to firm and hard to b are not agreed or only a year: drawn dashed. firm to hard is whole.
   * A use that a source denies is dashed all along.
   */
  function range(u, now) {
    const at = (d, f) => (u.differ?.what === d ? u.differ.values.map((v) => f(v.value)) : [f(u[d])]), going = ends(u).every((v) => v === "going");
    if (!u.to) return { a: Math.min(...at("from", start)), open: true };
    const from = at("from", start), to = ends(u).map((v) => stop(v, now)), year = (d) => u.differ?.what !== d && u[d].length === 4;
    const a = Math.min(...from), b = Math.max(...to);
    if (u.differ?.what === "use") return { a, firm: b, hard: b, b, going: false };
    const firm = Math.max(...from) + (year("from") ? 1 : 0), hard = going ? now : Math.min(...to) - (year("to") ? 1 : 0);
    return hard <= firm ? { a, firm: b, hard: b, b, going: false } : { a, firm, hard, b, going };
  }

  /** The bars of a job (or its roles) that a use took its years from: those that share its years, without one that lies inside another. */
  function covering(roles, u, now) {
    const span = (r) => { const q = range(filled(r), now); return [q.a, q.b ?? q.a + 1 / 12]; }, [a, b] = span(u), hit = roles.filter((r) => { const [c, d] = span(r); return c < b && d > a; });
    const top = hit.filter((r) => !hit.some((q) => q !== r && span(q)[0] <= span(r)[0] && span(q)[1] >= span(r)[1] && (span(q)[1] - span(q)[0] > span(r)[1] - span(r)[0]))), whole = u.project ? top.filter((r) => span(r)[0] <= a && span(r)[1] >= b) : [];
    return whole.length ? whole.slice(0, 1) : top;
  }

  /** Where each bar of a row stands. x(years) gives px. A mark needs its room before its bar; if the bar before is in the way, a second lane. */
  function layout(uses, { x, now, rem = 16 }) {
    const lanes = [], high = laneHigh(rem);
    return drawable(uses).sort((p, q) => start(p.from) - start(q.from)).map((u) => {
      const r = range(u, now), a = x(r.a), b = r.open ? a + 44 : Math.max(x(r.b), a + 6), shape = STATES[drawn(u)].shape, slot = shape ? rem + 4 : 0, spare = Math.max(0, 24 - slot - (b - a)) / 2;
      const left = a - slot - spare, right = b + spare; let lane = lanes.findIndex((e) => left >= e + (slot ? 4 : -0.5)); if (lane < 0) lane = lanes.length; lanes[lane] = right;
      return { u, r, a, b, shape, left, right, lane, high };
    });
  }

  /** One bar: a button with its mark in it, right before the shape. */
  function bar(l, { x }) {
    const { u, r, a, b, left } = l, n = (v) => v.toFixed(1), part = (c, p, q) => (q - p > 0.5 ? `<span class="s ${c}" style="left:${n(p - left)}px;width:${n(q - p)}px"></span>` : ""), kind = u.project ? "thin" : "from-job";
    const tip = (p, q) => { const w = q - p; return `<svg class="tip use-tip${u.project ? " is-full" : ""}" style="left:${n(p - left)}px" width="${n(w)}" height="${HIGH}" aria-hidden="true"><path d="M3 .75H${n(w - 6)}L${n(w - 1)} 4.5L${n(w - 6)} 8.25H3Q.75 8.25 .75 6V3Q.75 .75 3 .75Z"/></svg>`; };
    const shape = r.open ? part("open", a, b) : `${part("fuzzy thin", a, x(r.firm))}${r.going ? tip(x(r.firm), b) : part(kind, x(r.firm), x(r.hard) <= x(r.firm) ? x(r.firm) : Math.max(x(r.hard), x(r.firm) + 4))}${part("fuzzy thin", x(r.hard), x(r.b))}`;
    return `<button type="button" class="it use" data-explain="${esc(u.id)}" aria-expanded="false" style="left:${n(left)}px;top:${l.lane * l.high + 1}px;width:${n(l.right - left)}px">${l.shape ? mark(drawn(u), { alone: true, quiet: true }) : ""}${shape}</button>`;
  }

  /** A row: the skill's name, which is a button for the whole skill, and a bar for each work. */
  function row(skill, scale) {
    const all = layout(skill.uses, scale), lanes = Math.max(1, ...all.map((l) => l.lane + 1));
    return `<li class="row"><h3 class="nm"><button type="button" class="skill" data-explain="${esc(skill.id)}" aria-expanded="false"><b>${esc(skill.name)}</b></button></h3><div class="plot"><div class="lanes" style="height:${lanes * laneHigh(scale.rem)}px">${all.map((l) => bar(l, scale)).join("")}</div></div></li>`;
  }

  const statesIn = (skills, on) => [...new Set(skills.flatMap((s) => s.uses).filter(shown).map((u) => drawn(u, on)))];
  /** The heading with its counts, and the key right under it: the same at every width. on: "chart" or "page" (the list). */
  function heading(skills, { on = "chart", title = "What you worked with" } = {}) {
    const uses = skills.flatMap((s) => s.uses), bars = drawable(uses), shapes = on === "chart" && bars.length ? `<ul class="mk-key bars-key" aria-label="What the bars mean">${bars.some((u) => u.project) ? '<li><i class="thin"></i><span>Dates of a project</span></li>' : ""}${bars.some((u) => !u.project) ? '<li><i class="from-job"></i><span>Years of the job it was used in</span></li>' : ""}</ul>` : "";
    return `<div class="know-head"><h2><span>${esc(title)}</span></h2><p>${partsHtml(counts(uses, { on }).map((q) => ({ text: q.text })))}</p>${key(statesIn(skills, on))}${shapes}</div>`;
  }
  /** The skills that have a row. One whose every use is held or denied has none, or its name would give it away; a talk about it is a reason of its own. */
  const rows = (skills) => skills.filter((s) => !s.uses.length || s.talks || s.uses.some(shown));
  /** The whole group on a chart; only the heading when all there is to say is how many are held, and nothing when there is not even that. scale: { x, now, rem } */
  const group = (skills, scale, options) => {
    const list = rows(skills).map((s) => row(s, scale)).join("");
    return list || counts(skills.flatMap((s) => s.uses)).length ? `<section class="know">${heading(skills, options)}${list && `<ul>${list}</ul>`}</section>` : "";
  };

  /** The thin line of a phone: a picture of the years; the words stand beside it. from, now: the ends of the line, in years. */
  function strip(uses, { from, now }) {
    const pc = (t) => ((t - from) / (now - from)) * 100, part = (c, p, q, less = 1) => (q > p ? `<i class="${c}" style="left:${pc(p).toFixed(2)}%;width:calc(${(pc(q) - pc(p)).toFixed(2)}% - ${less}px)"></i>` : "");
    return `<div class="strip use-strip" aria-hidden="true">${drawable(uses).map((u) => { const r = range(u, now), kind = u.project ? "thin" : "from-job"; return r.open ? `<i class="open" style="left:${pc(r.a).toFixed(2)}%"></i>` : `${part("fuzzy", r.a, r.firm)}${part(kind, r.firm, r.hard, r.going ? 8 : 1)}${part("fuzzy", r.hard, r.b)}${r.going ? `<svg class="${u.project ? "is-full" : ""}" width="9" height="10"><path d="M0 .75H3L8 5L3 9.25H0"/></svg>` : ""}`; }).join("")}</div>`;
  }

  return { range, covering, layout, bar, row, rows, heading, group, strip };
})();
