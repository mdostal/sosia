// The pictures v1-<what>-<width>-<theme>.png, and a check of every drawing: names cut off, pieces on top of each other,
// small targets, sideways scrolling, and axe-core's contrast rule. Run: node .../source/shoot.mjs <folder> [only this what]
// WIDTHS=1100,1920 takes other widths, to a folder of your own.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium } from "playwright";

const here = path.resolve(import.meta.dirname, "..");
const out = path.resolve(process.argv[2] ?? here), only = process.argv[3];
const axe = fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
fs.mkdirSync(out, { recursive: true });
/** what, file, question, widths, whole page or the first view */
const SHOTS = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "shots.json"), "utf8"));
const browser = await chromium.launch();
let bad = 0;
const jobs = SHOTS.filter((s) => !only || s.what.startsWith(only)).flatMap(({ what, file, q = "", widths = [1440, 390], full = true, themes = ["light", "dark"] }) =>
  (process.env.WIDTHS?.split(",").map(Number) ?? widths).flatMap((width) => themes.map((theme) => ({ what, file, q, full, width, theme }))));
const lines = [];
/** Four pages at a time: quick, and light on a busy computer. */
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { what, file, q, full, width, theme } = job;
    const page = await browser.newPage({ viewport: { width, height: width <= 760 ? 844 : 900 }, reducedMotion: "reduce", deviceScaleFactor: 1 });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`file://${here}/${file}.html?theme=${theme}${q}`);
    await page.waitForFunction(() => document.body.dataset.ready === "1");
    await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important}" }); // at rest, as it stays
    await page.evaluate(axe);
    const found = await page.evaluate(async (phone) => {
      const say = [], seen = (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest(".vh");
      const name = (el) => (el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 40);
      if (document.documentElement.scrollWidth > innerWidth) say.push(`sideways: ${document.documentElement.scrollWidth}`);
      for (const el of document.querySelectorAll("main *")) { const s = getComputedStyle(el); if (seen(el) && s.overflow !== "visible" && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && !el.dataset.clamp && !el.matches("textarea,select,input,.vh")) say.push(`cut: ${name(el)}`); }
      for (const el of document.querySelectorAll("button, a, input, select")) { if (!seen(el)) continue; const r = el.getBoundingClientRect(); const min = phone ? 44 : 24; if (r.width < min - 0.5 || r.height < min - 0.5) say.push(`small ${Math.round(r.width)}x${Math.round(r.height)}: ${name(el)}`); }
      const words = [...document.querySelectorAll(".it .t, .it .end, .axis b, .key span, .t-check")].filter(seen).map((el) => [el, el.getBoundingClientRect()]);
      for (let i = 0; i < words.length; i++) { const [a, r] = words[i]; if (r.left < 0 || r.right > innerWidth) say.push(`outside: ${name(a)}`); for (let k = i + 1; k < words.length; k++) { const [b, s] = words[k]; if (a.className.includes("now") || b.className.includes("now")) continue; if (Math.min(r.right, s.right) - Math.max(r.left, s.left) > 1 && Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 6) say.push(`over: ${name(a)} / ${name(b)}`); } }
      for (const it of [...document.querySelectorAll(".it")].filter(seen)) { const t = it.querySelector(".t.out"); if (!t) continue; const r = t.getBoundingClientRect(); for (const sh of document.querySelectorAll(".it .shape, .it .pt")) { if (!seen(sh)) continue; const q = sh.getBoundingClientRect(); if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 3) say.push(`name on a bar: ${name(t)}`); } }
      const run = await axe.run(document, { runOnly: ["color-contrast", "button-name", "link-name", "aria-allowed-attr", "aria-valid-attr-value", "list", "listitem", "heading-order", "label", "nested-interactive"] });
      for (const v of run.violations) for (const n of v.nodes) say.push(`${v.id}: ${n.target} ${n.any[0]?.data?.contrastRatio ?? ""}`);
      return { say, tall: document.documentElement.scrollHeight, unsure: run.incomplete.reduce((n, r) => n + r.nodes.length, 0) };
    }, width <= 760);
    // The bar at the bottom of a phone belongs at the end of the whole page, not across the middle of it.
    if (full) await page.setViewportSize({ width, height: found.tall });
    const to = `v1-${what}-${width}-${theme}.png`;
    await page.screenshot({ path: path.join(out, to), fullPage: full });
    bad += found.say.length + errors.length;
    lines.push(`${to} ${found.tall}px${found.unsure ? `, axe unsure ${found.unsure}` : ""}${[...errors, ...found.say].map((s) => `\n    ${s}`).join("")}`);
    await page.close();
  }
}));
await browser.close();
console.log(lines.sort().join("\n"));
console.log(bad ? `${bad} to look at` : "nothing cut, covered, too small or too faint");
