// The pictures v2-<what>-<width>-<theme>.png, and a check of every drawing: names cut off or covered, bars on top of each
// other, small targets, sideways scrolling, answers under the phone's bar, and axe-core. Run: node .../source/shoot.mjs <folder> [only this what]
// WIDTHS=320,1100 takes other widths and SPACING=1 the wider text spacing of WCAG 1.4.12; both to a folder of your own.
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
    if (process.env.SPACING) { await page.addStyleTag({ content: "*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}" }); await page.evaluate(() => typeof draw === "function" && draw()); }
    await page.evaluate(axe);
    const found = await page.evaluate(async ([phone, spaced]) => {
      const say = [], seen = (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest(".vh");
      const name = (el) => (el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 40);
      if (document.documentElement.scrollWidth > innerWidth) say.push(`sideways: ${document.documentElement.scrollWidth}`);
      for (const el of document.querySelectorAll("main *")) { const s = getComputedStyle(el); if (seen(el) && s.overflow !== "visible" && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && !el.dataset.clamp && !el.matches("textarea,select,input,.vh")) say.push(`cut: ${name(el)}`); }
      for (const el of document.querySelectorAll("button, a, input, select")) { if (!seen(el)) continue; const r = (el.type === "radio" ? el.closest("label") : el).getBoundingClientRect(); const min = phone ? 44 : 24; if (r.width < min - 0.5 || r.height < min - 0.5) say.push(`small ${Math.round(r.width)}x${Math.round(r.height)}: ${name(el)}`); }
      const meet = (r, q, dx, dy) => Math.min(r.right, q.right) - Math.max(r.left, q.left) > dx && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > dy;
      const parts = [...document.querySelectorAll(".it, .dot, .axis b:not(.now), .key > span")].filter(seen).map((el) => [el, el.getBoundingClientRect()]);
      for (const [el, r] of parts) { if (r.left < 0 || r.right > innerWidth + 0.5) say.push(`outside: ${name(el)}`); const t = el.querySelector(".t"); if (t && (t.scrollWidth > t.clientWidth + 1 || t.getBoundingClientRect().bottom > r.bottom + 1.5)) say.push(`name wider than its room: ${name(el)}`); }
      for (let i = 0; i < parts.length; i++) for (let k = i + 1; k < parts.length; k++) if (parts[i][0].parentElement === parts[k][0].parentElement && meet(parts[i][1], parts[k][1], 1, 1)) say.push(`over: ${name(parts[i][0])} / ${name(parts[k][0])}`);
      const under = document.querySelector(".under"); if (phone && innerWidth >= 360 && under && !spaced && under.getBoundingClientRect().bottom > innerHeight - 62) say.push(`below the first view: ${Math.round(under.getBoundingClientRect().bottom)}`);
      const run = await axe.run(document, { runOnly: ["color-contrast", "button-name", "link-name", "aria-allowed-attr", "aria-valid-attr-value", "list", "listitem", "heading-order", "label", "nested-interactive"] });
      for (const v of run.violations) for (const n of v.nodes) say.push(`${v.id}: ${n.target} ${n.any[0]?.data?.contrastRatio ?? ""}`);
      return { say, tall: document.documentElement.scrollHeight, unsure: run.incomplete.reduce((n, r) => n + r.nodes.length, 0) };
    }, [width <= 760, !!process.env.SPACING]);
    // The bar at the bottom of a phone belongs at the end of the whole page, not across the middle of it.
    if (full) await page.setViewportSize({ width, height: found.tall });
    const to = `v2-${what}-${width}-${theme}.png`;
    await page.screenshot({ path: path.join(out, to), fullPage: full });
    bad += found.say.length + errors.length;
    lines.push(`${to} ${found.tall}px${found.unsure ? `, axe unsure ${found.unsure}` : ""}${[...errors, ...found.say].map((s) => `\n    ${s}`).join("")}`);
    await page.close();
  }
}));
await browser.close();
console.log(lines.sort().join("\n"));
console.log(bad ? `${bad} to look at` : "nothing cut, covered, too small or too faint");
