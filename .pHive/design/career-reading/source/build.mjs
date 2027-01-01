// Makes add.html and home.html, one folder up. Each opens from disk.
// Run from anywhere, after npm install: node .pHive/design/career-reading/source/build.mjs
import fs from "node:fs";
import path from "node:path";
import { write } from "../../career-marks/source/shell.mjs";

const here = import.meta.dirname, read = (f) => fs.readFileSync(path.join(here, f), "utf8"), part = (src, tag) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(src)[1];
// Holding a paper is brief I's; Home is the approved one. A change there comes here too.
const hold = (f) => read(`../../career-hold/source/${f}`), approved = read("../../real-twin/source/home.html");
for (const name of ["add", "home"]) {
  const src = read(`${name}.html`), [, title, current] = /<!-- screen: (.+?) \| (.+?) -->/.exec(src), home = name === "home";
  write(path.join(here, "..", `${name}.html`), {
    title: current, current: home ? "Home" : current, body: part(src, "main"), from: `source/${name}.html`,
    css: [home ? part(approved, "style") : "", hold("hold.css"), read("reading.css"), part(src, "style")].join("\n"),
    js: [hold("hold.js"), read("reading.js"), read("website.js"), read("data.js"), part(src, "script").replace("/*APPROVED*/", () => part(approved, "script"))].join("\n"),
  });
}
console.log("drawn");
