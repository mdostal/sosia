// Contrast of every new pair: worked out from web/src/tokens.css, and read again from the page as it is drawn.
// Run after build.mjs: node .pHive/design/career-marks/source/measure.mjs
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const here = import.meta.dirname, css = fs.readFileSync(path.resolve(here, "../../../../web/src/tokens.css"), "utf8");
const block = (sel) => Object.fromEntries([...css.slice(css.indexOf(sel)).split("}")[0].matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
const T = { light: block(':root, [data-theme="light"]'), dark: block('\n[data-theme="dark"]') };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (c) => { const [r, g, b] = c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
// what it is, front, ground, needed, and where to read it: element, the colour to read, element of the ground
const PAIRS = [
  ["Taken in: word, shape and outline on its pill", "twin-text", "twin-field", 4.5, ".g-paper .mk-half", "color", ".g-paper .mk-half"],
  ["Half square on the page", "twin-text", "paper", 3, ".g-paper .mk-alone.mk-half", "color", ".g-paper"],
  ["Half square on lift: box, opened page", "twin-text", "lift", 3, ".g-lift .mk-alone.mk-half", "color", ".g-lift"],
  ["Half square on the twin’s pale half", "twin-text", "twin-field", 3, ".g-tf .mk-alone.mk-half", "color", ".g-tf"],
  ["Half square on what waits", "twin-text", "you-pale", 3, ".g-yp .mk-alone.mk-half", "color", ".g-yp"],
  ["Half square in Talk", "on-twin", "twin", 3, ".g-tw .mk-alone.mk-half", "color", ".g-tw"],
  ["Not yet, Which one?: word and outline", "ink", "you-pale", 4.5, ".g-paper .mk-ask", "color", ".g-paper .mk-ask"],
  ["“?” alone: its outline on the page", "ink", "paper", 3, ".g-paper .mk-alone.mk-ask", "color", ".g-paper"],
  ["“?” alone, in Talk", "on-twin", "twin", 3, ".g-tw .mk-alone.mk-ask", "color", ".g-tw"],
  ["Says no, You said no: word and cross", "ink", "lift", 4.5, ".g-paper .mk-cross", "color", ".g-paper .mk-cross"],
  ["their outline on the page", "edge", "paper", 3, ".g-paper .mk-cross", "borderTopColor", ".g-paper"],
  ["their outline on lift", "edge", "lift", 3, ".g-lift .mk-cross", "borderTopColor", ".g-lift"],
  ["their outline on the twin’s pale half", "edge", "twin-field", 3, ".g-tf .mk-cross", "borderTopColor", ".g-tf"],
  ["their outline on what waits", "edge", "you-pale", 3, ".g-yp .mk-cross", "borderTopColor", ".g-yp"],
  ["Held: word and dashes on the page", "soft", "paper", 4.5, ".g-paper .mk-held", "color", ".g-paper"],
  ["Held on lift", "soft", "lift", 4.5, ".g-lift .mk-held", "color", ".g-lift"],
  ["Held on what waits", "soft", "you-pale", 4.5, ".g-yp .mk-held", "color", ".g-yp"],
  ["The box: its text", "ink", "lift", 4.5, ".boxes .explain", "color", ".boxes .explain"],
  ["The box: what a press does", "soft", "lift", 4.5, ".boxes .ex-press", "color", ".boxes .explain"],
  ["The box: its outline on the page", "edge", "paper", 3, ".boxes .explain", "borderTopColor", ".sheet"],
];
const LINE = [["Years-from, and the job’s outline, on the page", "ink", "paper", 3], ["Outline-only bar on the page", "edge", "paper", 3]];
const browser = await chromium.launch(), seen = {};
for (const theme of ["light", "dark"]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); await page.goto(`file://${path.resolve(here, "..")}/marks.html?theme=${theme}`); await page.waitForFunction(() => document.body.dataset.ready === "1");
  seen[theme] = await page.evaluate((pairs) => pairs.map(([, , , , a, prop, b]) => { const num = (s) => s.match(/\d+/g).slice(0, 3).map(Number); let g = document.querySelector(b); while (g && /rgba\(0, 0, 0, 0\)/.test(getComputedStyle(g).backgroundColor)) g = g.parentElement; return [num(getComputedStyle(document.querySelector(a))[prop]), num(getComputedStyle(g ?? document.body).backgroundColor)]; }), PAIRS);
  const el = page.locator(".g-paper .mk-alone.mk-half"); await el.scrollIntoViewIfNeeded(); const shot = (await el.screenshot()).toString("base64"); // and from the pixels: the solid half, the open half
  seen[theme].px = await page.evaluate(async (s) => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = new OffscreenCanvas(16, 16).getContext("2d"); c.drawImage(i, 0, 0); return [[11, 8], [5, 8]].map(([x, y]) => [...c.getImageData(x, y, 1, 1).data].slice(0, 3)); }, shot);
  await page.close();
}
await browser.close();
const f = (v) => (Math.floor(v * 100) / 100).toFixed(2); let bad = 0;
console.log("| Pair | Light | Dark | Needed |\n| --- | --- | --- | --- |");
[...PAIRS, ...LINE].forEach(([what, a, b, need], i) => { const v = ["light", "dark"].map((t) => { const r = ratio(rgb(T[t][a]), rgb(T[t][b])), d = seen[t][i]; if (r < need || (i < PAIRS.length && Math.abs(ratio(...d) - r) > 0.01)) { bad++; console.error(`look at: ${what}, ${t}: tokens ${f(r)}, page ${i < PAIRS.length ? f(ratio(...d)) : "-"}`); } return f(r); }); console.log(`| ${what} (${a} on ${b}) | ${v[0]} | ${v[1]} | ${need} |`); });
for (const t of ["light", "dark"]) console.log(`half square, from its pixels, ${t}: ${f(ratio(...seen[t].px))}`);
console.log(bad ? `${bad} to look at` : "all pass, and the page shows the tokens' numbers"); process.exitCode = bad ? 1 : 0;
