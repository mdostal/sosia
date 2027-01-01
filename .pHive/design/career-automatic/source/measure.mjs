// Contrast of every pair in career-automatic, read from the rendered DOM;
// every colour must also be a token of web/src/tokens.css.
// Run after build.mjs: node .pHive/design/career-automatic/source/measure.mjs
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
  ["Active tab text", 4.5, "waiting.html?state=full", ".wait-tab[aria-selected='true']", "color", "lift"],
  ["Inactive tab text", 4.5, "waiting.html?state=full", ".wait-tab[aria-selected='false']", "color", "paper"],
  ["For you count badge", 4.5, "waiting.html?state=full", ".wait-tab .count", "color", "you"],
  ["Taken in pill text", 4.5, "waiting.html?state=full", ".auto-line .mk.mk-half", "color", "twin-field"],
  ["Taken in half-square outline", 3, "waiting.html?state=full", ".auto-line .mk.mk-half", "borderTopColor", "twin-field"],
  ["Line claim title", 4.5, "waiting.html?state=full", ".auto-line-title", "color", "lift"],
  ["Line dates & metadata", 4.5, "waiting.html?state=full", ".auto-line-when", "color", "lift"],
  ["Source opener link", 4.5, "waiting.html?state=full", ".auto-line-srcbtn", "color", "lift"],
  ["Unfolded source quote", 4.5, "waiting.html?state=full", ".auto-srcs blockquote", "color", "paper"],
  ["Highlighted exact words", 4.5, "waiting.html?state=full", ".auto-srcs mark", "color", "source-pale"],
  ["Open the paper link", 4.5, "waiting.html?state=full", ".auto-srcs .as-paper", "color", "paper"],
  ["Rests on one source now text", 4.5, "waiting.html?state=one-source", ".auto-line-one", "color", "lift"],
  ["Plain Undo button text", 4.5, "waiting.html?state=full", ".auto-line-act .btn", "color", "lift"],
  ["Plain Undo button outline", 3, "waiting.html?state=full", ".auto-line-act .btn", "borderTopColor", "lift"],
  ["Undone struck-through title", 4.5, "waiting.html?state=undone", ".auto-line.is-undone .auto-line-title", "color", "lift"],
  ["Held undone line note", 4.5, "waiting.html?state=undone", ".auto-line-held", "color", "lift"],
  ["Left-out reason pill", 4.5, "waiting.html?state=again-left-out", ".auto-reason", "color", "paper"],
  ["Left-out reason outline", 3, "waiting.html?state=again-left-out", ".auto-reason", "borderTopColor", "lift"],
  ["Kept confirmed label", 4.5, "waiting.html?state=kept-yes", ".auto-line-kept", "color", "lift"],
  ["Stopped undo title", 4.5, "waiting.html?state=undo-stopped", ".auto-steps.is-stopped h3", "color", "stopped-pale"],
  ["Undo progress bar fill", 3, "waiting.html?state=undo-stopped", ".auto-bar-fill", "backgroundColor", "lift"],
  ["Undo failed alert title", 4.5, "waiting.html?state=undo-failed", ".auto-err .ae-title", "color", "stopped-pale"],
  ["Undo failed alert border", 3, "waiting.html?state=undo-failed", ".auto-err", "borderLeftColor", "lift"],
  ["Switch button on text", 4.5, "settings.html?state=careful", ".sw-btn[aria-checked='true']", "color", "twin-field"],
  ["Switch thumb on track", 3, "settings.html?state=careful", ".sw-btn[aria-checked='true'] .sw-thumb", "backgroundColor", "lift"],
  ["Switch button off text", 4.5, "settings.html?state=off", ".sw-btn[aria-checked='false']", "color", "lift"],
  ["Level card outline", 3, "settings.html?state=careful", ".sw-level[aria-checked='false']", "borderTopColor", "lift"],
  ["Level number text", 4.5, "settings.html?state=careful", ".sw-level-num", "color", "lift"],
  ["Wide more-lines pill", 4.5, "settings.html?state=wide", ".sw-level-more", "color", "twin-field"],
  ["Wide apply twin button", 4.5, "settings.html?state=wide", "[data-apply-wide]", "color", "twin"],
  ["Home notice action link", 4.5, "home.html?state=notice", ".auto-notice-acts .lk", "color", "lift"],
  ["Home notice Turn off link", 4.5, "home.html?state=notice", ".auto-notice-acts .lk.quiet", "color", "lift"],
  ["Home notice Close button", 4.5, "home.html?state=notice", ".auto-notice-close", "color", "lift"],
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
console.log(bad ? `${bad} to look at` : `all ${PAIRS.length} pass, and every colour is a token`);
process.exitCode = bad ? 1 : 0;
