// Makes record.html one folder up. Opens directly from disk with real tokens, fonts, logo, Marks (Brief A), and Page (Brief E).
// Run from anywhere after npm ci: node .pHive/design/career-record/source/build.mjs
import fs from "node:fs";
import path from "node:path";
import { page } from "../../career-marks/source/shell.mjs";

const here = import.meta.dirname;
const root = path.resolve(here, "../../../..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const own = (f) => fs.readFileSync(path.join(here, f), "utf8");
const save = (name, html) => fs.writeFileSync(path.join(here, "..", name), html);

/** The approved made-up jobs (`FULL`) from real-twin/source/timeline.html, without the timeline drawing around them. */
function jobsOf() {
  const t = read(".pHive/design/real-twin/source/timeline.html");
  const a = t.indexOf("const R = (t, from, to");
  const b = t.indexOf("const FEW =");
  if (a < 0 || b < 0) throw new Error("Could not extract FULL jobs from real-twin/source/timeline.html");
  return `${t.slice(a, b)}\nglobalThis.FULL = FULL;`;
}

const css = [
  read(".pHive/design/career-page/source/page.css"),
  own("record.css"),
].join("\n");

const js = [
  read(".pHive/design/career-years/source/life.js"),
  jobsOf(),
  read(".pHive/design/career-page/source/graph.js"),
  own("data.js"),
  read(".pHive/design/career-page/source/page.js"),
  own("record.js"),
].join("\n");

save(
  "record.html",
  page({
    title: "Everything on file — Record — Sosia",
    current: "Record",
    css,
    js,
    body: `<div id="page"></div>`,
    from: "source/record.js",
  })
);

console.log("career-record built: record.html");
