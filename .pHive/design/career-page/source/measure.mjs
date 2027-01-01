// Contrast of the pairs on the page, read from the page as it is drawn; every colour must also be a token of web/src/tokens.css.
// Run after build.mjs: node .pHive/design/career-page/source/measure.mjs
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const here = import.meta.dirname, css = fs.readFileSync(path.resolve(here, "../../../../web/src/tokens.css"), "utf8");
const block = (sel) => [...css.slice(css.indexOf(sel)).split("}")[0].matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1], [1, 3, 5].map((i) => parseInt(m[2].slice(i, i + 2), 16))]);
const T = { light: block(':root, [data-theme="light"]'), dark: block('\n[data-theme="dark"]') };
const lum = (c) => { const [r, g, b] = c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const FULL = "page.html?press=job:Larkspur", LIT = `${FULL}&line=Legend editor&point`, OPEN = `${FULL}&line=Print orders&src=cv18`;
// what, needed, address, element, property of the front, token of the ground when it is not what lies behind
const PAIRS = [
  ["Name of a line", 4.5, FULL, ".pg-row .pg-a.big", "color"], ["When, one source so far, what a source is", 4.5, FULL, ".pg-line .pg-when", "color"], ["“Yes” before the numbers", 4.5, FULL, ".pg-m .mk-plain", "color"],
  ["A number", 4.5, FULL, ".pg-n", "color"], ["Link in the head", 4.5, FULL, ".pg-do .lk", "color"], ["Line between the two columns", 3, FULL, ".pg-edge", "borderLeftColor"],
  ["Pointed at: name", 4.5, LIT, ".pg-line.is-linked .pg-a", "color", "source-pale"], ["Pointed at: soft words", 4.5, LIT, ".pg-line.is-linked .pg-when", "color", "source-pale"], ["Pointed at: a number and its outline", 4.5, LIT, ".pg-line.is-linked .pg-n", "color", "source-pale"], ["Pointed at: a source, soft words", 4.5, LIT, ".pg-src.is-linked small", "color", "source-pale"],
  ["The maroon edge", 3, LIT, ".pg-tie", "borderLeftColor", "lift"], ["Words of a source", 4.5, OPEN, ".pg-words blockquote", "color"], ["The exact words", 4.5, OPEN, ".pg-words mark", "color", "source-pale"], ["Open the paper", 4.5, OPEN, ".pg-act .lk", "color"],
  ["Conflict: a side", 4.5, "page.html?press=perl", ".pg-v", "color"], ["Conflict: its outline", 3, "page.html?press=perl", ".pg-conflict", "borderTopColor"],
  ["Error", 4.5, "page.html?press=orderbase&state=error", ".pg-bad", "color"], ["Outline of a tick", 3, "card.html?", ".pg-tick input", "borderTopColor"],
];
const browser = await chromium.launch(), f = (v) => (Math.floor(v * 100) / 100).toFixed(2), seen = {}; let bad = 0;
await Promise.all(["light", "dark"].map(async (theme) => { const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  for (const at of new Set(PAIRS.map((p) => p[2]))) { await page.goto(`file://${path.resolve(here, "..")}/${at}&theme=${theme}`); await page.waitForFunction(() => document.body.dataset.ready === "1");
    for (const p of PAIRS.filter((q) => q[2] === at)) seen[theme + p[0]] = await page.evaluate(([sel, prop]) => { const rgb = (s) => s.match(/[\d.]+/g).map(Number), el = document.querySelector(sel); if (!el) return null; let g = el; while (g.parentElement && rgb(getComputedStyle(g).backgroundColor)[3] === 0) g = g.parentElement; return [rgb(getComputedStyle(el)[prop]).slice(0, 3), rgb(getComputedStyle(g).backgroundColor).slice(0, 3)]; }, [p[3], p[4]]); } }));
await browser.close(); console.log("| Pair | Light | Dark | Needed |\n| --- | --- | --- | --- |");
for (const [what, need, , , , ground] of PAIRS) { const v = ["light", "dark"].map((t) => { const s = seen[t + what]; if (!s) { bad++; console.error(`not on the page: ${what}, ${t}`); return "?"; } const back = ground ? T[t].find(([n]) => n === ground)[1] : s[1], r = ratio(s[0], back);
    for (const c of [s[0], back]) if (!T[t].some(([, x]) => x.every((n, i) => Math.abs(n - c[i]) <= 1))) { bad++; console.error(`no token: ${what}, ${t}: ${c}`); } if (r < need) { bad++; console.error(`too low: ${what}, ${t}: ${f(r)}`); } return f(r); }); console.log(`| ${what} | ${v[0]} | ${v[1]} | ${need} |`); }
console.log(bad ? `${bad} to look at` : "all pass, and every colour is a token"); process.exitCode = bad ? 1 : 0;
