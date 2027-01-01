// Makes today.html and drawn.html, one folder up. Each opens from disk.
// Run from anywhere, after npm install: node .pHive/design/career-years/source/build.mjs
import fs from "node:fs";
import path from "node:path";
import { page, timelineParts } from "../../career-marks/source/shell.mjs";

const here = import.meta.dirname, root = path.resolve(here, "../../../.."), read = (f) => fs.readFileSync(path.join(root, f), "utf8"), own = (f) => fs.readFileSync(path.join(here, f), "utf8");
const part = (src, tag) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(src)[1];
const swap = (text, old, now) => { if (text.split(old).length !== 2) throw new Error(`Looked for once, found ${text.split(old).length - 1} times: ${old.slice(0, 70)}`); return text.replace(old, () => now); };
const t = timelineParts(), pieces = `${own("life.js")}\n${own("group.js")}`;

// ---- 1. Today's timeline: the app's own style, not the shell of the approved drawing. What is taken from the approved drawing holds only inside the group and the trays.
{
  const RESET = "h2,h3,p,ul,dl,dd{margin:0;padding:0}ul{list-style:none}small{font-size:var(--text-xs)}button{font:inherit;color:inherit;cursor:pointer}";
  const css = `@scope (.yu, .tr){${RESET}\n${t.css}\n${read(".pHive/design/career-marks/source/bars.css")}\n${own("group.css")}}\n.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}\n${own("today.css")}`, src = own("today.html");
  let html = page({ title: "Timeline", current: null, css: "/*OWN*/", js: `${pieces}\n${part(src, "script")}`, body: part(src, "main"), from: "source/today.html" });
  const nav = ["Home", "Talk", "Timeline", "Record", "Map", "Add", "Waiting", "How you sound", "Settings"], a = (n, x = "") => `<a href="#"${n === "Timeline" ? ' aria-current="page"' : ""}>${x && n === "Timeline" ? x : ""}${n}</a>`;
  const b64 = (n) => `data:image/svg+xml;base64,${fs.readFileSync(path.join(root, `.pHive/brand/logo/color/${n}.svg`)).toString("base64")}`, brand = `<div class="brand"><img class="logo logo-light" src="${b64("logo-color")}" alt="" width="56" height="56"><img class="logo logo-dark" src="${b64("logo-color-dark")}" alt="" width="56" height="56"><span class="name">Sosia</span></div>`;
  html = swap(html, '<div class="sheet">', `<div class="frame"><header class="side top p-only">${brand}</header><nav class="side w-only" aria-label="Sosia">${brand}<ul class="nav">${nav.map((n) => `<li>${a(n, '<span class="pilcrow" aria-hidden="true">¶</span>')}</li>`).join("")}</ul></nav>`);
  html = swap(html, "</main></div>", `</main><nav class="bar p-only" aria-label="Sosia">${["Talk", "Timeline", "Map", "Add"].map((n) => a(n)).join("")}<details><summary>More</summary></details></nav></div>`);
  // Where nobody can answer, brief A's words say "not yet" instead of "waits for your yes". The app's own words module gets the same choice (rt-49).
  html = swap(html, 'state("waits for your yes")', 'state(globalThis.NOTYET ?? "waits for your yes")'); html = swap(html, '`${n.waiting} ${n.waiting === 1 ? "waits" : "wait"} for you`', '`${n.waiting} ${globalThis.NOTYET ? "without your yes so far" : n.waiting === 1 ? "waits for you" : "wait for you"}`');
  // The approved shell's style goes; the app's own comes in its place. The app gives .frame-phone from its script: the same at 760 px here.
  const shared = read(".pHive/design/real-twin/source/shared.css"), bars = read(".pHive/design/career-marks/source/bars.css");
  html = swap(html, shared, `${read("web/src/app.css")}\n.p-only{display:none!important}@media(max-width:760px){.p-only{display:flex!important}.bar.p-only{display:grid!important}.w-only{display:none!important}}`); html = swap(html, `${bars}\n/*OWN*/`, css);
  html = swap(html, "<body>\n", '<body>\n<script>{const f=()=>document.querySelector(".frame")?.classList.toggle("frame-phone",innerWidth<=760);addEventListener("DOMContentLoaded",f);addEventListener("resize",f)}</script>\n');
  fs.writeFileSync(path.join(here, "..", "today.html"), html);
}

// ---- 2. The same rows in the approved, drawn timeline (slice 2). It is career-marks' own page with the 34 technologies, the row rule, the talks and the trays put in.
{
  const src = read(".pHive/design/career-marks/source/explain.html"); let js = part(src, "script").replace("/*TIMELINE*/", () => t.chart).replace("/*PHONE*/", () => t.phone);
  const known = /const KNOW = \[[\s\S]*?\n\]\.map\(.*\n/.exec(js); if (!known) throw new Error("career-marks has no KNOW"); js = swap(js, known[0], "const KNOW = Life.FULL, TRAYS1 = { undated: Life.UNDATED, untied: Life.UNTIED, repos: Life.REPOS, moments: Life.MOMENTS, momentCount: Life.MOMENT_COUNT };\n");
  js = swap(js, 'state.d = ready({ ...FULL, themes: FULL.themes.filter((t) => t.t === "Brazing") });', 'state.d = ready({ ...FULL, themes: Life.TALKS }); state.all = ask.has("all"); state.fresh1 = false; const ui = { open: new Set((ask.get("tray") ?? "").split(",").filter(Boolean)), full: new Set(), q: {}, fresh: null, freshFrom: null };');
  js = swap(js, 'state.open = new Set([state.d.jobs.findIndex((j) => j.name === "Larkspur Maps")]);', 'state.open = new Set((ask.get("row") ?? "").split(",").filter(Boolean).map((n) => state.d.jobs.findIndex((j) => j.name.startsWith(n))));');
  // School and certificates stay right under the employers, as approved; the group comes after them, and then the talks: the same neighbours as on today's timeline.
  js = swap(js, "${Bars.group(KNOW, { x: (t) => px(Math.min(Math.max(t, win.a), win.b)), now: NOW, rem: parseFloat(getComputedStyle(document.documentElement).fontSize) })}\n", "\n");
  js = swap(js, '<h2 class="sect"><span>What came up in your recordings and files</span></h2>', '<div class="yu">${worked(win, px)}</div><h2 class="sect came"><span>What came up in talks, not tied to any work</span></h2>');
  js = swap(js, "/** Under 1100 px: the approved list", `function worked(win, px) { const scale = { x: (t) => px(Math.min(Math.max(t, win.a), win.b)), now: NOW, rem: parseFloat(getComputedStyle(document.documentElement).fontSize), a: win.a, b: win.b }, p = Group.pick(KNOW, NOW, Group.WIDE);
  return \`\${Group.heading(KNOW, { held: 2 })}<ul class="know know2" aria-labelledby="yu-h">\${Group.rows(p.first, scale).html}</ul>\${Group.all(p.all, state.all)}<div id="yu-rest"\${state.all ? "" : " hidden"}>\${state.all ? \`<ul class="know know2" aria-label="The other \${p.rest.length}, oldest first">\${Group.rows(p.rest, scale, { fresh: state.fresh1 }).html}</ul>\${Group.fewer}\` : ""}</div>\`; }
/** Under 1100 px: the approved list`);
  const oldPart = /  const use = \(u\) => \{ const \[when[\s\S]*?\n  const part = .*\n/.exec(js); if (!oldPart) throw new Error("career-marks' list has changed");
  js = swap(js, oldPart[0], '  const part = `<div class="yu yu-list">${Group.list(KNOW, { from: at.from, now: at.now, open: state.all, fresh: state.fresh1, picked: state.pick, release: { held: 2 } })}</div>`;\n');
  js = swap(js, 'return phone(d).replace("<h2>School and certificates</h2>", `${part}<h2>School and certificates</h2>`);', `return phone(d).replace("<h2>What came up</h2><p class=\\"soft sm\\">In your recordings and files.</p>", \`\${part}<h2>What came up in talks</h2><p class="soft sm">Not tied to any work.</p>\`);`);
  // A page under a use in the list: it is put in after the list is drawn, under the button that opened it.
  js = swap(js, '<div class="ruler" aria-hidden="true"></div>`;', '<div class="ruler" aria-hidden="true"></div>${Group.trays(TRAYS1, ui)}`; if (!wide() && barOf(state.pick)?.closest(".yu-items")) under();');
  js += `
function under() { const b = barOf(state.pick), at = b.closest("h3") ?? b; at.insertAdjacentHTML("afterend", source({ id: state.pick })); }
pageEl.addEventListener("click", (e) => { const b = e.target.closest("button"), y = scrollY; if (!b) return; const d = b.dataset, again = () => { draw(); scrollTo(0, y); };
  if ("all" in d || "fewer" in d) { state.all = "all" in d ? !state.all : false; state.fresh1 = state.all; again(); state.fresh1 = false; const a = pageEl.querySelector("[data-all]"); a.focus({ preventScroll: true }); a.scrollIntoView({ block: "nearest" }); }
  if (d.tray) { if (!ui.open.delete(d.tray)) { ui.open.add(d.tray); ui.fresh = d.tray; } again(); ui.fresh = null; pageEl.querySelector(\`[data-tray="\${d.tray}"]\`).focus({ preventScroll: true }); }
  if (d.full) { ui.full.add(d.full); ui.freshFrom = { id: d.full, n: Group.TEN }; again(); ui.freshFrom = null; pageEl.querySelectorAll(\`#tray-\${d.full} [data-open]\`)[Group.TEN]?.focus(); } });
pageEl.addEventListener("input", (e) => { const id = e.target.dataset?.q; if (!id) return; ui.q[id] = e.target.value; Group.search(TRAYS1, ui, id); });
`;
  const css = `${t.css}\n${part(src, "style")}\n${own("group.css")}\n.know2 .nm .skill{padding-left:20px}.yu .yu-all{padding-left:0}.sect.came{font-weight:400;color:var(--soft)}.yu-head{margin-top:6px;padding-top:12px;z-index:2;background:var(--paper)}.lk{cursor:pointer}`;
  fs.writeFileSync(path.join(here, "..", "drawn.html"), page({ title: "Timeline", current: "Timeline", css, js: `${pieces}\n${js}`, body: part(src, "main"), from: "source/build.mjs, out of career-marks/source/explain.html" }));
}
console.log("drawn");
