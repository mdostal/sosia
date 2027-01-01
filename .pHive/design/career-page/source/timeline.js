// ---- the page itself (brief E). It is put in by the build, before the aliases of the approved script.
const KEY = new Map(), STATE = ask.get("state") ?? ""; // a bar, a name or a point → the page it opens
for (const j of state.d.jobs) {
  const id = `job${j.i}`, g = Graph.G.jobs.get(j.name); KEY.set(id, `job:${j.name}`); pieces.set(id, Page.make(`job:${j.name}`).piece);
  for (const r of j.roles) { const q = g.roles.find((x) => x.name === r.t); KEY.set(r.id, `role:${r.t}@${j.name}`); Object.assign(pieces.get(r.id), { state: q.state, sources: q.src.length }); }
  for (const k of j.kids) { const name = k.t.replace(/^For /, ""), key = k.kind === "client" ? `client:${name}@${j.name}` : `project:${name}`; KEY.set(k.id, key); pieces.set(k.id, Page.make(key).piece); }
}
for (const k of KNOW) { KEY.set(k.id, `tech:${k.name}`); for (const u of k.uses) KEY.set(u.id, `tech:${k.name}@${u.id}`); }
for (const l of state.d.learned) if (Graph.CERTS[l.t]) { KEY.set(l.id, `cert:${l.t}`); pieces.set(l.id, Page.make(`cert:${l.t}`).piece); }
for (const [t, s] of Graph.G.skills) for (const th of state.d.themes) if (th.t === t) for (const m of th.ms) KEY.set(m.id, `tech:${t}`);
/** Names of the addresses: job=Larkspur, or a piece by its own name. */
const named = (q) => { if (q === null) return null; const j = /^job:(.*)$/.exec(q); if (j) return `job${state.d.jobs.findIndex((x) => x.name.startsWith(j[1]))}`; for (const [id, key] of KEY) if (key === q || key.split("@")[0] === q) return id; return q; };

{ const id = named(ask.get("press")), k = KNOW.find((q) => q.id === id || q.uses.some((u) => u.id === id)); if (k && Group.pick(KNOW, NOW, innerWidth >= 1100 ? Group.WIDE : Group.PHONE).rest.includes(k)) state.all = true; } // a technology that is not among the first rows
/** Where the years end that stay at the top of the window. */
function yearsEnd() { const y = pageEl.querySelector(".axis, .scale")?.getBoundingClientRect(); return y ? Math.max(0, Math.min(y.bottom, y.height)) : 0; }
/** After a press: only as much of the page comes into view as its head needs, and never so much that the pressed bar, or the bar its years come from, goes out of it. */
function reveal(id) {
  const r = now.el.getBoundingClientRect(), low = innerHeight - (innerWidth <= 760 ? 74 : 12), top = yearsEnd() + 8, up = [barOf(id), ...(wide() ? outline(id) : [])].filter(Boolean).map((b) => b.getBoundingClientRect().top - top).filter((y) => y >= 0);
  const d = Math.min(r.top + Math.min(r.height, 240) - low, ...up); if (d > 0) scrollBy({ top: d, behavior: "instant" });
}
/** A new width: the line that was at the top of the window is there again. */
let kept = null; const spots = () => [...(now?.el.isConnected ? now.el.querySelectorAll(".pg-line, .pg-sb, .ex-head") : []), ...pageEl.querySelectorAll("[data-pick]")];
function hold() { if (innerWidth !== was) return; const top = yearsEnd(), e = document.activeElement, ok = (x) => { const r = x.getBoundingClientRect(); return r.height && r.top >= top && r.bottom <= innerHeight; }, x = (now?.el.contains(e) && ok(e) ? e : null) ?? now?.el.querySelector(".pg-line.is-linked") ?? spots().find(ok); kept = x && { x, pick: x.dataset.pick, y: x.getBoundingClientRect().top }; }
function again1() { const x = kept && (kept.x.isConnected ? kept.x : barOf(kept.pick ?? "")); if (x?.getBoundingClientRect().height) scrollBy({ top: x.getBoundingClientRect().top - kept.y, behavior: "instant" }); }
for (const k of ["scroll", "focusin", "pointerover", "click"]) addEventListener(k, () => requestAnimationFrame(hold), { passive: true });
let keptFocus = null, now = null; // the open page. It stays the same element when the chart is drawn again
function mount(had) {
  for (const b of pageEl.querySelectorAll(".emp")) b.removeAttribute("aria-label"); // its own text is its name
  const slot = pageEl.querySelector("[data-slot]"); if (!slot) return; const id = slot.dataset.slot, first = now?.for !== id;
  if (first) { now = Page.open(KEY.get(id) ?? "held:", { top: yearsEnd, ready: ask.has("ready") ? 900 : 0, copy: STATE === "copy", error: STATE === "error", stuck: ask.has("stuck"), loading: STATE === "loading", fade: state.fresh === id, make: MORE, moved: (m) => { Marks.clearYears(pageEl.querySelector(".tl") ?? pageEl); why?.light(); } }); now.for = id; } else now.quiet(); // drawn again: nothing plays twice
  slot.replaceWith(now.el); now.want = now.refit(had);
}
const MORE = {}; // what a state of the drawing changes on a page
if (STATE === "held") MORE["job:Bramblewick Cycles"] = { held: 2 };

/** An employer: row and page together. A second press closes both. */
document.getElementById("page").addEventListener("click", (e) => {
  const b = e.target.closest('[data-pick^="job"]'); if (!b) return; e.stopImmediatePropagation(); const id = b.dataset.pick, i = +id.slice(3), top = () => barOf(id).getBoundingClientRect().top, y = top(), was = state.pick === id;
  if (state.pick !== null) shut(); now = null; if (was) state.open.delete(i); else { if (wide()) state.open.add(i); state.pick = state.fresh = id; }
  draw(); scrollBy({ top: top() - y, behavior: "instant" }); if (was) return Marks.focusQuietly(barOf(id)); now.title().focus({ preventScroll: true }); reveal(id);
}, true);
/** The state in the address: names followed, lines shown, a source unfolded, a line pointed at. */
function arrive() {
  if (now && STATE !== "error" && STATE !== "loading") {
    for (const k of (ask.get("follow") ?? "").split("|").filter(Boolean)) now.go(k, [...now.el.querySelectorAll("a[data-to]")].find((a) => a.dataset.to === k));
    for (const id of (ask.get("whole") ?? "").split(",").filter(Boolean)) now.all(id, true);
    const find = (q) => now.model.lines.find((l) => l.name === q || l.say === q), src = ask.get("src"), at = ask.get("line"), l = at && find(at), n = l && src && now.number(l.id, src);
    if (n) n.click(); else if (src) now.entry(src).querySelector(".pg-sb").click(); if (ask.has("point") && l) now.light(now.line(l.id));
    now.el.querySelectorAll(".mo-appear").forEach((e) => e.classList.remove("mo-appear")); document.activeElement?.blur?.();
  }
  document.body.dataset.ready = "1";
}
