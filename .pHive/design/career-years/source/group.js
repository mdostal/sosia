// "What you worked with", its list form, and the trays. One name on the page: Group. It needs marks.js and bars.js of career-marks before it.
// All of it makes text from what it is given; nothing here looks at the page. The two drawings, today's timeline and the drawn one, use the same functions.
globalThis.Group = (() => {
  const { start, end, ends, drawn, shown, filled, STATES } = globalThis.Marks, M = globalThis.Marks, B = globalThis.Bars;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const arrow = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  const WIDE = 12, PHONE = 8, TEN = 10, SEARCH = 20;

  // ---- 1. Which rows stand there at first
  const begins = (s) => Math.min(...s.uses.filter(shown).map(filled).filter((u) => u.from).map((u) => start(u.from)));
  /** Years of use, each year once. Only for choosing rows: it is never shown, because nobody said it. */
  const yearsOf = (s, now) => { const y = new Set(); for (const u of s.uses.filter(shown).map(filled)) if (u.from) { const b = u.to === "going" ? now : u.to ? end(u.to) : start(u.from) + 1 / 12; for (let m = Math.round(start(u.from) * 12); m < Math.round(b * 12); m++) y.add(m); } return y.size; };
  /** The order on the screen: by first year, then by name. */
  const byStart = (skills) => skills.map((s) => [begins(s), s]).sort((a, b) => (a[0] === b[0] ? 0 : a[0] - b[0]) || a[1].name.localeCompare(b[1].name, "en")).map(([, s]) => s);
  /** First one for each dated job that has any, the job that began first going first: the one with most sources there. Then the most years of use. Shown by first year. */
  function pick(skills, now, n) {
    const all = B.rows(skills).filter((s) => s.uses.some((u) => shown(u) && filled(u).from)), byYear = (a, b) => begins(a) - begins(b) || a.name.localeCompare(b.name, "en"), jobs = new Map();
    for (const s of all) for (const u of s.uses.filter(shown).map(filled)) if (u.from) { const j = u.job || "freelance", t = start(u.from); if (!(jobs.get(j) <= t)) jobs.set(j, t); }
    const first = new Set(), says = (s, j) => Math.max(0, ...s.uses.filter((u) => shown(u) && filled(u).from && (u.job || "freelance") === j).map((u) => u.sources ?? (u.differ?.values ? u.differ.values.reduce((a, v) => a + v.sources, 0) : (u.differ?.yes ?? 0))));
    for (const [j] of [...jobs].sort((a, b) => a[1] - b[1])) { const best = all.filter((s) => says(s, j) > 0).sort((a, b) => says(b, j) - says(a, j) || yearsOf(b, now) - yearsOf(a, now) || a.name.localeCompare(b.name, "en"))[0]; if (best && first.size < n) first.add(best); }
    for (const s of [...all].sort((a, b) => yearsOf(b, now) - yearsOf(a, now) || begins(a) - begins(b))) if (first.size < n) first.add(s);
    return { all: all.length, first: [...first].sort(byYear), rest: all.filter((s) => !first.has(s)).sort(byYear) };
  }

  /** Still going: the arrow, on whole pixels and as thin as the outline of the other bars. */
  const TIP = '<svg class="use-tip" width="28" height="9" aria-hidden="true"><path d="M3 .5H22L27.5 4.5L22 8.5H3Q.5 8.5 .5 6V3Q.5 .5 3 .5Z"/></svg>';

  // ---- 2. The heading, its sentence, the key
  const asks = (s) => s.uses.some((u) => shown(u) && STATES[drawn(u)].shape === "ask"), takenIn = (s) => !asks(s) && s.uses.some((u) => u.state === "auto");
  const BEFORE = "Sosia found these in your papers. {?} means: not yet, you have not said yes. This version cannot take your answer yet.";
  const COPY = "You can look and open, but not answer here: this twin is still a copy of what GigRadar holds.";
  /** seen: only the uses that stand in this window, so that the key has no shape that is not there. In the list the words beside each line say what its shape means, so there is no key for the bars. */
  /** cannot: release (b), where nothing can be answered. No number there that looks like a task. copy: a copy of GigRadar. */
  function heading(skills, { cannot = false, copy = false, held = 0, list = false, seen = null } = {}) {
    const n = skills.length, w = skills.filter(asks).length, a = skills.filter(takenIn).length, y = n - w - a, blind = cannot || copy;
    const parts = blind ? [] : [w && `${w} ${w === 1 ? "waits" : "wait"} for your yes`, a && `${a} taken in automatically`, y && `${y} with your yes`].filter(Boolean);
    const says = [parts.length && `Of ${n}: ${parts.join(", ")}.`, held && `${held} ${parts.length ? "more " : ""}${held === 1 ? "is" : "are"} held, not shown.`, list && n > 1 && "Oldest first."].filter(Boolean).join(" ");
    const uses = seen ?? skills.flatMap((s) => s.uses).filter(shown).map(filled), drawnUses = uses.filter((u) => u.from), mine = uses.some((u) => drawn(u) === "yes"), states = [...new Set(uses.map((u) => drawn(u)))].filter((s) => !(cannot && STATES[s].shape === "ask"));
    const year = (u) => [u.from, u.to].some((d) => d?.length === 4), doubt = drawnUses.some((u) => u.differ), some = drawnUses.some(year);
    const shapes = [drawnUses.some((u) => !u.project && u.to) && ['<i class="from-job"></i>', "Years of the job you used it in"], drawnUses.some((u) => u.project && u.to) && ['<i class="thin"></i>', "Dates of a project"], (doubt || some) && ['<i class="fuzzy"></i>', doubt && some ? "Sources differ, or only the year is on file" : doubt ? "Your sources differ" : "Only the year is on file"], drawnUses.some((u) => u.to && ends(u).every((v) => v === "going")) && [TIP, "Still going"], drawnUses.some((u) => !u.to) && ['<i class="open"></i>', "End not on file"]].filter(Boolean);
    const say = cannot ? `<p class="say1">${BEFORE.replace("{?}", M.mark("waiting", { alone: true }).replace(/aria-label="[^"]*"/, 'aria-label="Question mark"'))}</p>` : copy ? `<p class="say1">${COPY}</p>` : "";
    // Where nothing can be answered, no word promises that it waits for an answer.
    let marks = M.key(states); if (copy) marks = marks.replace("Waits for you: your yes, or a choice between sources.", "Not yet: you have not said yes, or your sources differ."); const none = "<li class=\"no-mark\"><span>No mark: you said yes.</span></li>";
    if (mine) marks = marks ? marks.replace("</ul>", `${none}</ul>`) : `<ul class="mk-key" aria-label="What the marks mean">${none}</ul>`;
    return `<div class="yu-head"><h2 id="yu-h" tabindex="-1">What you worked with</h2>${says ? `<p class="cnt">${says}</p>` : ""}${say}<div class="keys">${marks}${list ? "" : `<ul class="mk-key bars-key" aria-label="What the bars mean">${shapes.map(([i, t]) => `<li>${i}<span>${t}</span></li>`).join("")}</ul>`}</div></div>`;
  }

  // ---- 3. Rows on a chart
  /** A use as it stands in a window of years. What goes on outside it has no end there: `cut` says on which side. A use outside is left out. */
  function clip(u, a, b, now) {
    const q = filled(u); if (!q.from) return null; const r = B.range(q, now), last = r.open ? r.a + 1 / 12 : r.b; if (last <= a || r.a >= b) return null;
    const iso = (t) => { const m = Math.round(t * 12); return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`; }, l = r.a < a - 1e-6, k = !r.open && r.b > b + 1e-6; if (!l && !k) return { u: q, cut: "" };
    const c = { ...q, state: drawn(q), differ: q.differ?.what === "use" ? q.differ : undefined }; if (l) c.from = iso(a); if (k) c.to = iso(b - 1 / 12);
    return { u: c, cut: `${l ? " cut-l" : ""}${k ? " cut-r" : ""}` };
  }
  /** One technology. A bar without a mark has your yes: if it stands right after a bar in another state, it gets a line of its own, or that bar's mark would seem to speak for both. */
  function row(skill, scale, fresh) {
    const lines = [], all = B.layout(skill.uses, scale); for (const l of all) { const st = drawn(l.u); let k = lines.findIndex((e) => l.left >= e.right + (l.shape ? 4 : e.state === st ? -0.5 : 20)); if (k < 0) k = lines.length; l.lane = k; lines[k] = { right: l.right, state: st }; }
    const high = all[0]?.high ?? 28, bars = all.map((l) => B.bar(l, scale)).join("").replace(/M3 \.75H([\d.]+)L([\d.]+) 4\.5L[\d.]+ 8\.25H3Q\.75 8\.25 \.75 6V3Q\.75 \.75 3 \.75Z/g, (_, p, q) => `M3 .5H${p}L${q} 4.5L${p} 8.5H3Q.5 8.5 .5 6V3Q.5 .5 3 .5Z`), f = fresh ? " mo-appear" : "";
    return `<li class="row"><h3 class="nm"><button type="button" class="skill" data-explain="${esc(skill.id)}" aria-expanded="false"><b${fresh ? ' class="mo-appear"' : ""}>${esc(skill.name)}</b></button></h3><div class="plot${f}"><div class="lanes" style="height:${Math.max(1, lines.length) * high}px">${bars}</div></div></li>`;
  }
  /** rows: skills. scale: { x, now, rem, a, b }: a and b are the ends of the window, in years. fresh: only a part that was just opened fades in. */
  function rows(skills, scale, { fresh = false } = {}) {
    skills = byStart(skills); const html = skills.map((s) => { const cuts = s.uses.filter(shown).map((u) => clip(u, scale.a, scale.b, scale.now)).filter(Boolean); if (!cuts.length) return ""; let h = row({ ...s, uses: cuts.map((c) => c.u) }, scale, fresh); for (const c of cuts) if (c.cut) h = h.replace(`class="it use" data-explain="${esc(c.u.id)}"`, `class="it use${c.cut}" data-explain="${esc(c.u.id)}"`); return h; });
    const gone = skills.filter((s, i) => !html[i]), open = gone.filter((s) => s.uses.some((u) => shown(u) && filled(u).from && !filled(u).to && start(filled(u).from) < scale.a));
    return { html: html.join(""), hidden: gone.length - open.length, unknown: open.map((s) => s.name) };
  }
  /** Under the rows of one year: what is not among them, and what nobody knows. Unknown is never no. */
  function others({ hidden, unknown }, label) {
    const names = unknown.length > 3 ? `${unknown.length} technologies` : unknown.length > 1 ? `${unknown.slice(0, -1).join(", ")} and ${unknown.at(-1)}` : unknown[0], text = [unknown.length && `${esc(names)} began before ${label}. Whether you still used ${unknown.length > 1 ? "them" : "it"} is not on file.`, hidden && `${hidden}${unknown.length ? " more" : ""} ${hidden === 1 ? "has" : "have"} no use on file in ${label}.`].filter(Boolean);
    return text.length ? `<p class="yu-others">${text.join(" ")}</p>` : "";
  }
  /** The button under the first rows. Its words stay the same; the arrow says open or closed. */
  const all = (n, open) => `<button type="button" class="yu-all" data-all aria-expanded="${open}" aria-controls="yu-rest">${arrow}<span>All ${n} technologies</span></button>`;
  const fewer = '<button type="button" class="lk" data-fewer>Close the list</button>';

  // ---- 4. The list: a phone, every window under 1100 px, and the view List
  function list(skills, { from, now, open = false, n = PHONE, fresh = false, picked = null, release = {}, year = null }) {
    // year: { a, b, label } in Months, on a wide window: only what was used then, all of it, and the line of years is that one year.
    const seen = (s) => s.uses.filter(shown).map((u) => clip(u, year.a, year.b, now)?.u).filter(Boolean), then = year && rows(skills, { a: year.a, b: year.b, now, x: (t) => t * 100 });
    if (year) { from = year.a; } const p = year ? { all: skills.length, first: byStart(skills.filter((s) => seen(s).length)), rest: [] } : pick(skills, now, n), up = (t) => t.charAt(0).toUpperCase() + t.slice(1), press = (id) => `data-explain="${esc(id)}" aria-expanded="${picked === id}"`;
    // A small shape before the line for what waits or was taken in; only a dispute has a pill: it is rare and says more than one word.
    const HEARD = (s) => ({ yes: "you said yes", auto: "taken in automatically", waiting: globalThis.NOTYET ?? "waits for your yes", one: globalThis.NOTYET ?? "waits for your yes" })[s] ?? STATES[s].word; // the same words as a bar on the chart
    const use = (u) => { const w = M.explainWords(u, { on: "chart" }), [when, ...rest] = w.whenParts, s = drawn(u), pill = ["conflict", "disagree"].includes(s); return `<li><button type="button" class="role" ${press(u.id)}><span class="m">${!pill && STATES[s].shape ? M.mark(s, { alone: true, quiet: true }) : ""}</span><span class="w"><span class="vh">${esc(u.name)}, </span><b>${esc(up(when))}</b><span class="vh">, </span><small>${esc(up(rest.join(", ")))}${pill ? ` ${M.mark(s)}` : `<span class="vh">, ${HEARD(s)}</span>`}</small></span></button></li>`; };
    /** The line of one year: a bar that goes on outside it is open at that side, as on the chart. */
    const yearStrip = (s) => `<div class="strip use-strip" aria-hidden="true">${s.uses.filter(shown).map((u) => clip(u, year.a, year.b, now)).filter(Boolean).map((c) => { const t = document.createElement("div"); t.innerHTML = B.strip([c.u], { from: year.a, now: year.b }); const k = t.firstElementChild.children; if (/cut-l/.test(c.cut)) k[0]?.classList.add("cut-l"); if (/cut-r/.test(c.cut)) k[k.length - 1]?.classList.add("cut-r"); return t.firstElementChild.innerHTML; }).join("")}</div>`;
    const item = (s, isNew) => `<li class="em"><div${isNew ? ' class="mo-appear"' : ""}><h3><button type="button" class="skill" ${press(s.id)}><b>${esc(s.name)}</b></button></h3><div class="u">${year ? yearStrip(s) : B.strip(s.uses, { from, now })}<ul>${s.uses.filter(shown).filter((u) => !year || clip(u, year.a, year.b, now)).map(filled).map(use).join("")}</ul></div></div></li>`;
    return `${heading(skills, { ...release, list: true, seen: year ? skills.flatMap(seen) : null })}<div class="scale" aria-hidden="true"><span>${year ? `Jan ${year.label}` : from}</span><span>${year ? `Dec ${year.label}` : "today"}</span></div><ul class="yu-items">${p.first.map((s) => item(s, false)).join("")}</ul>${p.rest.length ? `${all(p.all, open)}<div id="yu-rest"${open ? "" : " hidden"}>${open ? `<ul class="yu-items" aria-label="The other ${p.rest.length}, oldest first">${p.rest.map((s) => item(s, fresh)).join("")}</ul>${fewer}` : ""}</div>` : ""}${year ? others(then, year.label) : ""}`;
  }

  // ---- 5. Release (b): the line of those that have no place in the years
  function undrawn(items, { shown: n = 0, fresh = 0 } = {}) {
    if (!items.length) return ""; const one = items.length === 1, left = items.length - n;
    return `<div class="yu-undrawn"><p>${items.length} more ${one ? "belongs" : "belong"} to a job whose years are not on file, so ${one ? "it is" : "they are"} not drawn. <button type="button" class="lk" data-undrawn aria-expanded="${n > 0}" aria-controls="yu-names">${arrow}${one ? "Show its name" : "Show their names"}</button></p><div id="yu-names"${n ? "" : " hidden"}>${n ? `<ul class="names">${items.slice(0, n).map((u, i) => `<li><button type="button" class="nm1" data-explain="${esc(u.id)}" aria-expanded="false"><span${i >= fresh ? ' class="mo-appear"' : ""}><b>${esc(u.name)}</b> <small>used at ${esc(u.job)}</small></span></button></li>`).join("")}</ul><p role="status" class="${left > 0 ? "cnt" : "vh"}">${Math.min(n, items.length)} of ${items.length} shown</p>${left > 0 ? `<button type="button" class="btn mo-press" data-names>Show ${Math.min(TEN, left)} more</button>` : ""}` : ""}</div></div>`;
  }

  // ---- 6. The states without rows
  const blank = (words, more = "") => `<div class="yu-head"><h2 id="yu-h" tabindex="-1">What you worked with</h2></div><div class="yu-blank">${words.map((w) => `<p class="mo-appear">${w}</p>`).join("")}${more}</div>`;
  const STATE = {
    empty: () => blank(["No source says yet where you used what."], '<p><a class="btn mo-press" href="#/add">Read a paper</a></p>'),
    "empty-read": () => blank(["Your papers name no technology together with a job. That does not mean there was none."]),
    // The words fade, never the button: its focus ring is there at once.
    error: () => `<div class="yu-head"><h2 id="yu-h" tabindex="-1">What you worked with</h2></div><div class="yu-blank"><p role="alert" class="mo-appear">Sosia could not read this just now. Nothing was changed.</p><p><button type="button" class="btn mo-press" data-again>Try again</button></p></div>`,
    loading: () => `<div class="yu-head"><h2 id="yu-h" tabindex="-1">What you worked with</h2></div><p role="status" class="yu-wait mo-wait">Opening what you worked with…</p>`,
  };

  // ---- 7. The trays: what has no place in the years. They look as the three approved ones; the fourth is new
  /** tray: { id, name, pieces: [{ t, who, why, wait? }], count? }. ui: { open: Set, full: Set, q: { id: words }, fresh }. A tray that would be empty is not there. */
  function tray({ id, name, about, pieces, count = pieces.length, body }, ui) {
    if (!count) return ""; const on = ui.open.has(id);
    return `<div><h3><button type="button" data-tray="${id}" aria-expanded="${on}" aria-controls="tray-${id}">${arrow}<b>${name}</b><span class="n">${count}</span>${about ? `<span class="soft d">${about}</span>` : ""}</button></h3><div id="tray-${id}"${on ? "" : " hidden"}>${on ? `<div class="${ui.fresh === id ? "mo-appear" : ""}">${about ? `<p class="about1 soft">${about}</p>` : ""}${body ?? pieceList({ id, name, pieces, count }, ui)}</div>` : ""}</div></div>`;
  }
  const NONE = "Nothing here by that name. That does not mean you never used it.";
  function pieceList({ id, name, pieces, count }, ui, part = false) {
    const q = (ui.q[id] ?? "").trim().toLowerCase(), hit = pieces.map((p, i) => ({ ...p, i })).filter((p) => !q || `${p.t} ${p.who}`.toLowerCase().includes(q)), full = ui.full.has(id) || q, seen = full ? hit : hit.slice(0, TEN), left = (q ? hit.length : count) - seen.length;
    const isNew = (p) => (ui.freshFrom?.id === id && p.i >= ui.freshFrom.n ? "mo-appear" : ""); // on the words, never on the button: its focus ring is there at once
    const li = (p) => `<li><div class="p1"><div class="${isNew(p)}">${p.wait ? `${M.mark("waiting", { alone: true })} ` : ""}<b>${esc(p.t)}</b><small class="soft">${esc(p.who)}</small></div><small class="${p.quote ? "serif" : ""} ${isNew(p)}">${p.quote ? `“${esc(p.why)}”` : esc(p.why)}</small><div class="acts"><button type="button" class="lk src" data-open="${id}:${p.i}" aria-expanded="false"><span class="${isNew(p)}">Open<span class="vh"> ${esc(p.t)}</span></span></button></div></div></li>`;
    const status = q ? (hit.length ? `${hit.length} of ${count}` : NONE) : "", html = `<ul class="pieces">${seen.map(li).join("")}</ul>${left > 0 ? `<p class="morep"><button type="button" class="btn mo-press" data-full="${id}">Show all ${q ? hit.length : count}</button></p>` : ""}`;
    if (part) return { html, status };
    const find = count >= SEARCH && pieces.length === count ? `<div class="find1"><label for="q-${id}">Search in “${name}”</label><input type="search" id="q-${id}" data-q="${id}" value="${esc(ui.q[id] ?? "")}" autocomplete="off"><p role="status" class="soft">${status}</p></div>` : "";
    return `${find}<div data-list="${id}">${html}</div>`;
  }
  /** After each letter only the list and the words of the status change. The field and the status line stay the same elements, and the list is never lower than before the first letter. */
  function search(d, ui, id) {
    const field = document.getElementById(`q-${id}`), list = field.closest("[id^=tray-]").querySelector("[data-list]"), y = scrollY, p = pieceList({ ...trayOf(d).find((t) => t.id === id), count: d[id].length }, ui, true);
    if (ui.q[id] && !list.style.minHeight) list.style.minHeight = `${list.offsetHeight}px`; list.innerHTML = p.html; if (!ui.q[id]) list.style.minHeight = ""; scrollTo(0, y); field.parentElement.querySelector("[role=status]").textContent = p.status;
  }
  const trayOf = (d) => { const above = d.untied.filter((p) => p.above).length; return [
    { id: "work", name: "Work without dates", about: "No source gives their years.", pieces: d.undated },
    { id: "repos", name: "Projects known only from a repository", about: "Not shown above.", pieces: d.repos, body: `<ul class="repos">${d.repos.map(([t, y], i) => `<li><button type="button" data-open="repos:${i}" aria-expanded="false"><span>${esc(t)}</span><small>${y}</small></button></li>`).join("")}</ul>` },
    { id: "moments", name: "Moments without a date", about: "Things that came up, but not when.", count: d.momentCount, pieces: d.moments.map(([t, q]) => ({ t, who: "A moment in a talk", why: q, quote: true })) },
    { id: "untied", name: "Not tied to any work", about: `No source says where they belong.${above ? ` ${above} of them are also on your timeline.` : ""}`, pieces: d.untied },
  ]; };
  function trays(d, ui, { copy = false } = {}) {
    const all = trayOf(d).map((t) => tray(t, ui)).join("");
    return all && `<section class="off" aria-labelledby="off-h"><h2 id="off-h">Without a date or a job</h2>${copy ? '<p class="warn">You cannot give these a date or a job yet.</p>' : ""}<div class="tray">${all}</div></section>`;
  }

  return { WIDE, PHONE, TEN, SEARCH, pick, heading, clip, rows, byStart, others, all, fewer, list, undrawn, STATE, trays, trayOf, search, arrow, ends };
})();
