// Contrast of every pair in career-record, read from the rendered DOM;
// every colour must also be a token of web/src/tokens.css.
// Run after build.mjs: node .pHive/design/career-record/source/measure.mjs
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const here = import.meta.dirname;
const css = fs.readFileSync(path.resolve(here, "../../../../web/src/tokens.css"), "utf8");
const block = (sel) =>
  [...css.slice(css.indexOf(sel)).split("}")[0].matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [
    m[1],
    [1, 3, 5].map((i) => parseInt(m[2].slice(i, i + 2), 16)),
  ]);
const T = {
  light: block(':root, [data-theme="light"]'),
  dark: block('\n[data-theme="dark"]'),
};
const lum = (c) => {
  const [r, g, b] = c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

// [label, minRatio, url, selector, cssProp, overrideGroundToken]
const PAIRS = [
  ["Page heading", 4.5, "record.html?tab=jobs", "#rec-h", "color", "paper"],
  ["Search input text", 4.5, "record.html?tab=jobs", "#rec-q", "color", "lift"],
  ["Search input border", 3, "record.html?tab=jobs", "#rec-q", "borderTopColor", "paper"],
  ["Active tab text", 4.5, "record.html?tab=jobs", ".rec-tab[aria-selected='true']", "color", "lift"],
  ["Active tab border", 3, "record.html?tab=jobs", ".rec-tab[aria-selected='true']", "borderTopColor", "paper"],
  ["Inactive tab text", 4.5, "record.html?tab=jobs", ".rec-tab[aria-selected='false']", "color", "lift"],
  ["Inactive tab border", 3, "record.html?tab=jobs", ".rec-tab[aria-selected='false']", "borderTopColor", "paper"],
  ["Filter chip text (off)", 4.5, "record.html?tab=jobs", ".rec-filter[aria-pressed='false']", "color", "lift"],
  ["Filter chip border (on)", 3, "record.html?tab=jobs&filter=auto", ".rec-filter[aria-pressed='true']", "borderTopColor", "paper"],
  ["Filter chip text (on)", 4.5, "record.html?tab=jobs&filter=auto", ".rec-filter[aria-pressed='true']", "color", "lift"],
  ["Table column header", 4.5, "record.html?tab=jobs", ".rec-table thead th", "color", "paper"],
  ["Row name button text", 4.5, "record.html?tab=jobs", ".rec-row-name", "color", "paper"],
  ["Row subtitle text", 4.5, "record.html?tab=jobs", ".rec-row-sub", "color", "paper"],
  ["Table cell body text", 4.5, "record.html?tab=jobs", ".rec-table tbody td", "color", "paper"],
  ["Your yes: Taken in text", 4.5, "record.html?tab=jobs", ".rec-yes-cell .mk.mk-half", "color", "twin-field"],
  ["Your yes: Taken in border", 3, "record.html?tab=jobs", ".rec-yes-cell .mk.mk-half", "borderTopColor", "twin-field"],
  ["Your yes: Yes text", 4.5, "record.html?tab=jobs", ".rec-yes-cell .mk-plain:not(.soft)", "color", "paper"],
  ["Your yes: Not yet / One source text", 4.5, "record.html?tab=jobs", ".rec-yes-cell .mk-plain.soft", "color", "paper"],
  ["Your yes: Which one? text", 4.5, "record.html?tab=certificates", ".rec-yes-cell .mk.mk-ask", "color", "you-pale"],
  ["Giver group header name", 4.5, "record.html?tab=certificates", ".rec-group-name", "color", "paper"],
  ["Giver group count", 4.5, "record.html?tab=certificates", ".rec-group-count", "color", "paper"],
  ["Certificate ran-out badge text", 4.5, "record.html?tab=certificates", ".mark.past", "color", "paper"],
  ["Certificate ran-out open diamond", 3, "record.html?tab=certificates", ".rec-dia", "borderTopColor", "paper"],
  ["Certificate version unsure text", 4.5, "record.html?tab=certificates", ".rec-version-unsure", "color", "paper"],
  ["Certificate not-on-file note", 4.5, "record.html?tab=certificates", ".rec-no-paper-note", "color", "paper"],
  ["Split list selected row text", 4.5, "record.html?tab=jobs&open=job-larkspur", ".rec-list-btn[aria-current='true'] .rec-list-name", "color", "lift"],
  ["Split list selected row bar", 3, "record.html?tab=jobs&open=job-larkspur", ".rec-list-btn[aria-current='true']", "borderLeftColor", "lift"],
  ["Opened page source link", 4.5, "record.html?tab=jobs&open=job-larkspur", ".opened.pg .pg-src", "color", "paper"],
  ["Opened page maroon edge", 3, "record.html?tab=jobs&open=job-larkspur", ".opened.pg", "borderLeftColor", "paper"],
  ["Opened cert Add it link", 4.5, "record.html?tab=certificates&open=cert-wheel-truing", "[data-add-cert]", "color", "paper"],
  ["Copy of GigRadar banner text", 4.5, "record.html?tab=jobs&state=copy", ".rec-copy", "color", "lift"],
  ["Copy of GigRadar Make it my own link", 4.5, "record.html?tab=jobs&state=copy", ".rec-copy .lk", "color", "lift"],
  ["Error alert heading", 4.5, "record.html?tab=jobs&state=error", ".rec-err-head", "color", "stopped-pale"],
  ["Error alert border", 3, "record.html?tab=jobs&state=error", ".rec-err", "borderLeftColor", "paper"],
];

const browser = await chromium.launch();
const f = (v) => (Math.floor(v * 100) / 100).toFixed(2);
const seen = {};
let bad = 0;

await Promise.all(
  ["light", "dark"].map(async (theme) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    for (const at of new Set(PAIRS.map((p) => p[2]))) {
      const sep = at.includes("?") ? "&" : "?";
      await page.goto(`file://${path.resolve(here, "..")}/${at}${sep}theme=${theme}`);
      await page.waitForFunction(() => document.body.dataset.ready === "1");
      for (const p of PAIRS.filter((q) => q[2] === at)) {
        seen[theme + p[0]] = await page.evaluate(
          ([sel, prop]) => {
            const rgb = (s) => s.match(/[\d.]+/g).map(Number);
            const el = document.querySelector(sel);
            if (!el) return null;
            let g = el;
            while (g.parentElement && rgb(getComputedStyle(g).backgroundColor)[3] === 0) g = g.parentElement;
            return [rgb(getComputedStyle(el)[prop]).slice(0, 3), rgb(getComputedStyle(g).backgroundColor).slice(0, 3)];
          },
          [p[3], p[4]]
        );
      }
    }
    await page.close();
  })
);
await browser.close();

console.log("| Pair | Light | Dark | Needed |\n| --- | --- | --- | --- |");
for (const [what, need, , , , ground] of PAIRS) {
  const v = ["light", "dark"].map((t) => {
    const s = seen[t + what];
    if (!s) {
      bad++;
      console.error(`not on the page: ${what}, ${t}`);
      return "?";
    }
    const back = ground ? T[t].find(([n]) => n === ground)[1] : s[1];
    const r = ratio(s[0], back);
    for (const c of [s[0], back]) {
      if (!T[t].some(([, x]) => x.every((n, i) => Math.abs(n - c[i]) <= 1))) {
        bad++;
        console.error(`no token: ${what}, ${t}: ${c}`);
      }
    }
    if (r < need) {
      bad++;
      console.error(`too low: ${what}, ${t}: ${f(r)} (need ${need})`);
    }
    return f(r);
  });
  console.log(`| ${what} | ${v[0]} | ${v[1]} | ${need} |`);
}
console.log(bad ? `${bad} to look at` : `all ${PAIRS.length} pass, and every colour is a token`);
process.exitCode = bad ? 1 : 0;
