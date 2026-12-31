// Contrast of the pairs this drawing adds or changes, read from the page as it is drawn and checked against web/src/tokens.css.
// Run after build.mjs: node .pHive/design/career-years/source/measure.mjs
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const here = import.meta.dirname, css = fs.readFileSync(path.resolve(here, "../../../../web/src/tokens.css"), "utf8");
const block = (sel) => Object.fromEntries([...css.slice(css.indexOf(sel)).split("}")[0].matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
const T = { light: block(':root, [data-theme="light"]'), dark: block('\n[data-theme="dark"]') }, rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (c) => { const [r, g, b] = c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }, mix = (a, b, k) => a.map((v, i) => v * k + b[i] * (1 - k));
// what, front, ground, needed, address, element, its property, strength of the front
const PAIRS = [
  ["Name of a technology", "ink", "paper", 4.5, "state=full", ".know2 .nm b", "color"],
  ["Counts, key, second line in a list", "soft", "paper", 4.5, "state=full", ".yu-head .cnt", "color"],
  ["Outline of a bar", "edge", "paper", 3, "state=full", ".it.use .from-job", "borderTopColor"],
  ["Filled bar", "edge", "paper", 3, "state=full", ".it.use .thin:not(.fuzzy)", "backgroundColor"],
  ["Dashes of a disputed part", "edge", "paper", 3, "state=disputed", ".it.use .fuzzy", "borderTopColor"],
  ["Pressed bar", "ink", "paper", 3, "state=full&press=orderbase", ".it.use[aria-expanded=true] .from-job", "borderTopColor"],
  ["Outline of the job", "ink", "paper", 3, "state=full&press=orderbase", ".job.is-source", "stroke"],
  ["Heading and names of the talks", "soft", "paper", 4.5, "state=full", null],
  ["Ribbon of a talk, at .65", "twin-text", "paper", 3, "state=full", ".tl-ribbon", "fill", 0.65],
  ["A dot of a talk on its ring of paper", "ink", "paper", 3, "state=full", ".tl-dot", "fill"],
  ["That ring on the ribbon", "twin-text", "paper", 3, "state=full", null, null, 0.65],
  ["Outline of a picked ribbon", "ink", "paper", 3, "state=full", null],
  ["Number of a tray", "ink", "paper", 4.5, "state=full&tray=untied", ".tray .n", "color"],
  ["Outline of its search field", "edge", "paper", 3, "state=full&tray=untied", ".tr input", "borderTopColor"],
  ["“Open” in a tray", "source", "paper", 4.5, "state=full&tray=untied", ".tr [data-open]", null],
  ["Panel: words", "ink", "lift", 4.5, "state=full&press=orderbase", ".source h2", "color"],
  ["Panel: soft words", "soft", "lift", 4.5, "state=full&press=orderbase", null],
  ["Panel: link to a paper, and its edge", "source", "lift", 4.5, "state=full&press=orderbase", ".source .from1 a", "color"],
  ["Panel: marked words", "ink", "source-pale", 4.5, "state=full&press=orderbase", ".source mark", "color"],
  ["Warning that this is a copy", "ink", "lift", 4.5, "state=copy", ".warn", "color"],
];
const browser = await chromium.launch(), f = (v) => (Math.floor(v * 100) / 100).toFixed(2); let bad = 0; const seen = {};
for (const theme of ["light", "dark"]) { const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  for (const at of new Set(PAIRS.map((p) => p[4]))) { await page.goto(`file://${path.resolve(here, "..")}/today.html?${at}&theme=${theme}`); await page.waitForFunction(() => document.body.dataset.ready === "1");
    seen[`${theme} ${at}`] = await page.evaluate((list) => list.map(([sel, prop]) => { if (!sel || !prop) return null; const el = document.querySelector(sel); return el ? getComputedStyle(el)[prop].match(/[\d.]+/g).slice(0, 3).map(Number) : "missing"; }), PAIRS.filter((p) => p[4] === at).map((p) => [p[5], p[6]])); }
  await page.close(); }
await browser.close();
console.log("| Pair | Light | Dark | Needed |\n| --- | --- | --- | --- |");
for (const p of PAIRS) { const [what, a, b, need, at, sel, prop, k = 1] = p, i = PAIRS.filter((q) => q[4] === at).indexOf(p);
  const v = ["light", "dark"].map((t) => { const paper = rgb(T[t].paper), dots = what.startsWith("Its dots"), front = dots ? rgb(T[t][a]) : mix(rgb(T[t][a]), rgb(T[t][b]), k), ground = dots ? mix(rgb(T[t][b]), paper, k) : rgb(T[t][b]), r = ratio(front, ground), d = seen[`${t} ${at}`][i];
    if (r < need) { bad++; console.error(`too low: ${what}, ${t}: ${f(r)}`); } if (d === "missing" || (d && d.some((n, j) => Math.abs(n - rgb(T[t][a])[j]) > 1))) { bad++; console.error(`page differs: ${what}, ${t}: ${d} not ${rgb(T[t][a])}`); } return f(r); });
  console.log(`| ${what} | ${v[0]} | ${v[1]} | ${need} |`); }
console.log(bad ? `${bad} to look at` : "all pass, and the page shows the tokens"); process.exitCode = bad ? 1 : 0;
