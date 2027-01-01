// Makes marks.html, explain.html and edges.html, one folder up. Each opens from disk.
// Run from anywhere, after npm install: node .pHive/design/career-marks/source/build.mjs
import fs from "node:fs";
import path from "node:path";
import { timelineParts, write } from "./shell.mjs";

const here = import.meta.dirname;
for (const name of ["marks", "explain", "edges"]) {
  const src = fs.readFileSync(path.join(here, `${name}.html`), "utf8"), [, a, b] = /<!-- sheet: (.+?)(?: \| (.+?))? -->/.exec(src);
  const part = (tag) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(src)[1];
  let css = part("style"), js = part("script");
  if (name === "explain") { const t = timelineParts(); css = `${t.css}\n${css}`; js = js.replace("/*TIMELINE*/", () => t.chart).replace("/*PHONE*/", () => t.phone); }
  write(path.join(here, "..", `${name}.html`), { title: b ?? a, current: b ? a : null, css, js, body: part("main"), from: `source/${name}.html` });
}
console.log("drawn");
