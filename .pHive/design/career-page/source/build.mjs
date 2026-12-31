// Makes page.html, record.html and card.html, one folder up. Each opens from disk.
// Run from anywhere, after npm install: node .pHive/design/career-page/source/build.mjs
import fs from "node:fs";
import path from "node:path";
import { page } from "../../career-marks/source/shell.mjs";

const here = import.meta.dirname, root = path.resolve(here, "../../../.."), read = (f) => fs.readFileSync(path.join(root, f), "utf8"), own = (f) => fs.readFileSync(path.join(here, f), "utf8");
const part = (src, tag) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(src)[1];
const swap = (text, old, now) => { if (text.split(old).length !== 2) throw new Error(`Looked for once, found ${text.split(old).length - 1} times: ${old.slice(0, 80)}`); return text.replace(old, () => now); };
const save = (name, html) => fs.writeFileSync(path.join(here, "..", name), html), PIECES = `${own("graph.js")}\n${own("page.js")}`;

// ---- 1. page.html: the page under its row on the drawn timeline. That is career-years' drawn.html, with the page in the place of its stand-in.
{
  let html = read(".pHive/design/career-years/drawn.html"); const cut = html.lastIndexOf("<script>"); let js = html.slice(cut); html = html.slice(0, cut);
  html = swap(html, "</style>", `${own("page.css")}\n${own("timeline.css")}</style>`); html = html.replace(/<!-- Made by a build[^>]*-->/, "<!-- Made by a build from source/build.mjs, out of career-years/drawn.html. Change it there. Everybody and everything in it is made up. -->");
  js = swap(js, "document.body.dataset.ready = \"1\";", "arrive();");
  js = swap(js, 'const press = real(ask.get("press"))', 'const press = real(named(ask.get("press")))');
  js = swap(js, "// ---- what you worked with. Made up", `Graph.prepare(Life, FULL, { state: ask.get("state") ?? "" }); if (ask.has("text")) document.documentElement.style.fontSize = \`\${ask.get("text")}%\`;\n// ---- what you worked with. Made up`);
  js = swap(js, "const ALIAS = {", `${own("timeline.js")}\nconst ALIAS = {`);
  js = swap(js, /function source\(p\) \{[\s\S]*?\n\}/.exec(js)[0], 'function source(p) { return `<div data-slot="${p.id}"></div>`; }');
  js = swap(js, "li.after(row); b.setAttribute", "li.after(row); mount(keptFocus); b.setAttribute");
  js = swap(js, "  if (held) Marks.focusQuietly(pageEl.querySelector(held));", "  mount(keptFocus); if (keptFocus) (now?.want ?? keptFocus).focus({ preventScroll: true }); else if (held) Marks.focusQuietly(pageEl.querySelector(held));");
  js = swap(js, "why?.stop(); why = null; const held = focusPlace();", "why?.stop(); why = null; keptFocus = now && now.el.contains(document.activeElement) ? document.activeElement : null; const held = keptFocus ? null : focusPlace();");
  js = js.replaceAll('document.getElementById("page-h")', "now.title()");
  // Nothing scrolls farther than it must, the years are measured after that, and what gets the focus back is in sight.
  js = swap(js, "  if (play) years(id, true); // measured before the page is there; the page does not wait for it\n", ""); js = swap(js, 'row.querySelector(".opened").scrollIntoView({ block: "nearest" }); }', "reveal(id); years(id, true); }"); js = swap(js, 'h.closest(".opened").scrollIntoView({ block: "nearest" });', "reveal(id);");
  js = swap(js, "const back = (id) => Marks.focusQuietly(barOf(id));", "const back = (id) => { Marks.focusQuietly(barOf(id)); const r = barOf(id).getBoundingClientRect(), top = yearsEnd() + 8, low = innerHeight - (innerWidth <= 760 ? 74 : 12); if (r.top < top || r.bottom > low) scrollBy({ top: r.top < top ? r.top - top : r.bottom - low, behavior: \"instant\" }); };");
  js = swap(js, "seen = near; draw(); if (held && seen)", "seen = near; draw(); again1(); if (held && seen)");
  // The employer's name opens its row and its page together, on the chart and in the list.
  const name = js.match(/\$\{has \? `<button type="button" data-row="\$\{j\.i\}" aria-expanded="\$\{on\}">\$\{icon\("open"\)\}\$\{name\}<\/button>` : `<span class="fix">\$\{name\}<\/span>`\}/)[0];
  js = swap(js, name, '<button type="button" class="emp${on ? " on" : ""}" data-pick="job${j.i}" aria-expanded="${state.pick === `job${j.i}`}">${icon("open")}${name}</button>');
  js = swap(js, '<div class="emh"><h3>${esc(j.name)}</h3>', '<div class="emh"><h3><button type="button" class="emp" data-pick="job${j.i}" aria-expanded="${state.pick === `job${j.i}`}">${esc(j.name)}</button></h3>');
  js = swap(js, '</span></button>` : ""}</div>${strip(j)}', '</span></button>` : ""}</div>${strip(j)}${state.pick === `job${j.i}` ? source({ id: `job${j.i}` }) : ""}');
  js = swap(js, "return [c && plural(c", "return [j.undated && !c ? plural(p + j.undated, \"project\", \"projects\") : c && plural(c"); js = swap(js, ', p && plural(p, "project", "projects")]', ', !j.undated && p && plural(p, "project", "projects")]');
  save("page.html", `${html}<script>${PIECES}</script>\n${js}`);
}

// ---- 2. record.html: the same page in the 320 px piece of Certificates. The approved Record, with its piece filled.
{
  const src = read(".pHive/design/real-twin/source/record.html"); let js = part(src, "script"); js = swap(js, /const panel = `[\s\S]*?<\/aside>`;/.exec(js)[0], 'const pick = ask.get("piece") ?? "Brazing level 2", panel = `<aside class="panel" data-slot></aside>`;');
  js = js.replaceAll('n === "Brazing level 2"', "n === pick").replaceAll('c[0] === "Brazing level 2"', "c[0] === pick"); js = swap(js, 'document.fonts.ready.then(() => (document.body.dataset.ready = "1"));', own("record.js"));
  save("record.html", page({ title: "Record", current: "Record", css: `${part(src, "style")}\n${own("page.css")}\n${own("record.css")}`, js: `${/const Life|globalThis\.Life/.test("") ? "" : read(".pHive/design/career-years/source/life.js")}\n${jobsOf()}\n${PIECES}\nGraph.prepare(Life, FULL);\n${js}`, body: part(src, "main"), from: "source/build.mjs, out of real-twin/source/record.html" }));
}
/** The approved made-up jobs, as `FULL`, without the drawing around them. */
function jobsOf() { const t = read(".pHive/design/real-twin/source/timeline.html"), a = t.indexOf("const R = (t, from, to"), b = t.indexOf("const FEW ="); return t.slice(a, b); }

// ---- 3. card.html: what the job card of brief F stands on: the same page with a tick before each line that waits, and a job with 130 lines.
{
  const src = own("card.html");
  save("card.html", page({ title: "Waiting", current: "Waiting", css: `${part(src, "style")}\n${own("page.css")}`, js: `${read(".pHive/design/career-years/source/life.js")}\n${jobsOf()}\n${PIECES}\n${part(src, "script")}`, body: part(src, "main"), from: "source/card.html" }));
}
console.log("drawn");
