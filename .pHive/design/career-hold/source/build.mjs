// Makes add.html, states.html, settings.html and gone-back.html, one folder up. Each opens from disk.
// Run from anywhere, after npm install: node .pHive/design/career-hold/source/build.mjs
import fs from "node:fs";
import path from "node:path";
import { brand, write } from "../../career-marks/source/shell.mjs";

const here = import.meta.dirname, read = (f) => fs.readFileSync(path.join(here, f), "utf8");
// Settings as approved: its style and its groups come from the approved file, so a change there comes here too.
const approved = fs.readFileSync(path.join(here, "../../real-twin/source/settings.html"), "utf8");
const cut = (a, b) => { const i = approved.indexOf(a), k = approved.indexOf(b, i); if (i < 0 || k < 0) throw new Error(`The approved Settings has no "${a}"`); return approved.slice(i, k); };
for (const name of ["add", "states", "settings", "gone-back"]) {
  const src = read(`${name}.html`), [, a, b] = /<!-- (?:sheet|screen): (.+?)(?: \| (.+?))? -->/.exec(src);
  const part = (tag) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(src)[1];
  let css = `${read("hold.css")}\n${part("style")}`, js = `${read("hold.js")}\n${part("script")}`;
  if (name === "settings") { css = `${/<style>([\s\S]*?)<\/style>/.exec(approved)[1]}\n${css}`; js = js.replace("/*APPROVED*/", () => cut("const G =", "document.getElementById")); }
  if (name === "settings" || name === "gone-back") js = `${read("back.js")}\n${js}`;
  write(path.join(here, "..", `${name}.html`), { title: b ?? a, current: b ? a : null, css, js, body: part("main").replace('id="brand"></div>', () => `id="brand">${brand()}</div>`), from: `source/${name}.html` });
}
console.log("drawn");
