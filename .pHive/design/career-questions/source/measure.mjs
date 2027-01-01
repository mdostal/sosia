// Contrast of every pair in career-questions, read from the rendered DOM;
// every colour must also be a token of web/src/tokens.css.
// Run after build.mjs: node .pHive/design/career-questions/source/measure.mjs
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
  return 0.2126 * r + 0.7152 * g + 0.7152 * 0 + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

// [label, minRatio, url, selector, cssProp, overrideGroundToken]
const PAIRS = [
  ["Question heading", 4.5, "waiting.html?state=q-years", ".qb-h", "color"],
  ["Question outline", 3, "waiting.html?state=q-years", ".qb", "borderTopColor"],
  ["Side value", 4.5, "waiting.html?state=q-years", ".qb-val", "color"],
  ["Distinct source count", 4.5, "waiting.html?state=q-years", ".qb-cnt", "color"],
  ["Source exact quote", 4.5, "waiting.html?state=q-years", ".qb-q blockquote", "color"],
  ["Highlighted exact words", 4.5, "waiting.html?state=q-years", ".qb-q mark", "color", "source-pale"],
  ["Open the paper link", 4.5, "waiting.html?state=q-years", ".qb-q .lk.src", "color"],
  ["Side choice button text", 4.5, "waiting.html?state=q-years", ".qb-row-main .btn", "color"],
  ["Side choice button outline", 3, "waiting.html?state=q-years", ".qb-row-main .btn", "borderTopColor"],
  ["I don't know / Later text", 4.5, "waiting.html?state=q-years", ".qb-meta-btn", "color"],
  ["I don't know / Later outline", 3, "waiting.html?state=q-years", ".qb-meta-btn", "borderTopColor"],
  ["One source so far label", 4.5, "waiting.html?state=q-years", ".jc-one", "color"],
  ["Checkbox outline", 3, "waiting.html?state=q-years", ".pg-tick input", "borderTopColor"],
  ["Primary Yes button text", 4.5, "waiting.html?state=q-years", "[data-card-yes]", "color"],
  ["Something else input text", 4.5, "waiting.html?state=something-else", ".qb-other input", "color"],
  ["Something else input outline", 3, "waiting.html?state=something-else", ".qb-other input", "borderTopColor"],
  ["Joined receipt (owner half)", 4.5, "waiting.html?state=saved", ".jc-join-you .jc-join-h", "color", "you-pale"],
  ["Joined receipt (twin half)", 4.5, "waiting.html?state=saved", ".jc-join-twin .jc-join-h", "color", "twin-field"],
  ["Joined receipt tick stroke", 3, "waiting.html?state=saved", ".jc-join-tick", "stroke", "twin-field"],
  ["Quiet receipt (I don't know)", 4.5, "waiting.html?state=dont-know", ".jc-quiet-h", "color"],
  ["Quiet receipt subtext", 4.5, "waiting.html?state=dont-know", ".jc-quiet-sub", "color"],
  ["Not saved alert title", 4.5, "waiting.html?state=not-saved", ".jc-err-title", "color", "stopped-pale"],
  ["Not saved alert outline", 3, "waiting.html?state=not-saved", ".jc-err", "borderLeftColor"],
  ["Line changed notice", 4.5, "waiting.html?state=line-changed", ".jc-new strong", "color", "you-pale"],
  ["130-line stopped title", 4.5, "waiting.html?state=card-130-stopped", ".jc-parts.stopped .jc-parts-h", "color", "stopped-pale"],
  ["130-line progress fill", 3, "waiting.html?state=card-130-stopped", ".jc-bar-fill", "backgroundColor", "lift"],
  ["Nothing asks for you link", 4.5, "waiting.html?state=nothing", ".wait-nothing .plain-link", "color"],
  ["Timeline ? callout text", 4.5, "timeline.html?state=open", ".tl-lead p", "color", "you-pale"],
  ["Timeline ? bar text", 4.5, "timeline.html?state=open", ".tl-track .seg.is-wait", "color", "you-pale"],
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
            if (prop === "backgroundColor") {
              let p2 = el.parentElement;
              while (p2 && rgb(getComputedStyle(p2).backgroundColor)[3] === 0) p2 = p2.parentElement;
              return [rgb(getComputedStyle(el).backgroundColor).slice(0, 3), rgb(getComputedStyle(p2).backgroundColor).slice(0, 3)];
            }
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
console.log(bad ? `${bad} to look at` : "all pass, and every colour is a token");
process.exitCode = bad ? 1 : 0;
