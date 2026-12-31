// The pictures v1-<what>-<width>-<theme>.png and every check. After build.mjs, from anywhere:
//   node .../source/shoot.mjs [pictures | widths | behaviour] [folder for the pictures]     without a word: all of it
// pictures   also looks for cut words, small targets, sideways scrolling, and runs axe-core
// widths     the same looks at 320, 1100 and 1280, and at 200 % text, 200 % zoom and forced colours. No pictures kept
// behaviour  every press, with mouse and keys: what is said, where the focus is, what moves, does the button stay in its place
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium } from "playwright";

const VERSION = "v1", here = path.resolve(import.meta.dirname, ".."), only = process.argv[2], out = path.resolve(process.argv[3] ?? here);
if (only && !["pictures", "widths", "behaviour"].includes(only)) { console.error(`No such part: ${only}`); process.exit(2); }
const axe = fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const browser = await chromium.launch(), lines = []; let bad = 0;
const say = (ok, what) => { if (!ok) bad++; lines.push(`${ok ? "ok  " : "BAD "} ${what}`); };
const open = async (file, q, { width = 1440, height = width <= 760 ? 844 : 900, ...more } = {}) => {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", ...more }), page = await context.newPage(); page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => say(false, `${file}?${q}: ${e.message}`));
  await page.goto(`file://${here}/${file}.html?${q}`); await page.waitForFunction(() => document.body.dataset.ready === "1"); return page;
};
const pool = async (jobs, work, n = 6) => { jobs = [...jobs]; await Promise.all(Array.from({ length: n }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) { try { await work(j); } catch (e) { say(false, `${typeof j === "function" ? "a part" : JSON.stringify(j)}: ${e.message.split("\n")[0]}`); } } })); };
/** what, file, question, and presses to do first */
const SHOTS = [
  ["states", "states", ""],
  ["add-some", "add", "state=some"], ["add-none", "add", "state=none"], ["add-forty", "add", "state=forty"], ["add-forty-more", "add", "state=forty", ["[data-more]"]], ["add-look", "add", "state=look"], ["add-look-stopped", "add", "state=look-stopped"], ["add-mirror", "add", "state=mirror"],
  ["add-held-now", "add", "state=some", ['[data-row="added-timetable"] [data-hold]']], ["add-let-go", "add", "state=some", ['[data-row="held-resume"] [data-hold]']], ["add-not-saved", "add", "state=some&fail=1", ['[data-row="held-scan4"] [data-hold]']],
  ["paper-free", "add", "open=timetable&as=free"], ["paper-not-looked", "add", "state=look&open=timetable&as=unlooked"], ["paper-held-owner", "add", "open=timetable&as=held"], ["paper-held-words", "add", "open=timetable&as=health"], ["paper-unsure", "add", "open=resume"],
  ["paper-someone", "add", "open=timetable&as=someone"], ["paper-shown", "add", "open=timetable&as=unsure", ["[data-show]"]], ["paper-let-go", "add", "open=timetable&as=unsure", [".panel [data-hold]"]], ["paper-not-saved", "add", "open=timetable&as=free&fail=1", [".panel [data-hold]"]], ["paper-from-quote", "add", "open=timetable&as=free&from=quote"], ["paper-from-quote-held", "add", "open=timetable&as=free&from=quote", [".panel [data-hold]"]], ["paper-mirror", "add", "state=mirror&open=timetable"],
  ...["offer", "report", "few", "asked", "running", "failed", "none", "device", "mirror"].map((s) => [`back-${s}`, "settings", `state=${s}`]),
  ["back-done", "gone-back", "state=done"], ["back-again", "gone-back", "state=again"], ["back-again-failed", "gone-back", "state=again-failed"], ["back-done-device", "gone-back", "state=device"],
].map(([what, file, q, press = []]) => ({ what, file, q, press }));
/** Runs in the page: what is cut, small, sideways or faint. */
async function look([, forced]) {
  const say = [], seen = (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest(".vh"), name = (el) => (el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 44);
  if (document.documentElement.scrollWidth > innerWidth) say.push(`sideways: ${document.documentElement.scrollWidth}`);
  for (const el of document.querySelectorAll("main *, .panel, .panel *")) { if (!seen(el) || el.closest("svg")) continue; const s = getComputedStyle(el), r = el.getBoundingClientRect(); if (el.scrollWidth > el.clientWidth + 1 && s.display !== "inline" && !el.querySelector(".vh")) say.push(`wider than its room: ${name(el)}`); if (r.right > innerWidth + 0.5 || r.left < -0.5) say.push(`outside: ${name(el)}`); }
  for (const el of document.querySelectorAll("main button, main .lk, .panel button")) { if (!seen(el)) continue; const r = el.getBoundingClientRect(); if (r.width < 43.5 || r.height < 43.5) say.push(`small ${Math.round(r.width)}x${Math.round(r.height)}: ${name(el)}`); }
  const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); for (const i of new Set(ids.filter((x, k) => ids.indexOf(x) !== k))) say.push(`id twice: ${i}`);
  const run = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }, rules: { "color-contrast": { enabled: !forced } } });
  for (const v of run.violations) for (const n of v.nodes) say.push(`${v.id}: ${n.target} ${n.any[0]?.data?.contrastRatio ?? ""}`);
  return { say: [...new Set(say)], unsure: run.incomplete.reduce((n, r) => n + r.nodes.length, 0) };
}
const inspect = async (page, what, forced = false) => { await page.evaluate(axe); const f = await page.evaluate(look, [0, forced]); say(!f.say.length, `${what}${f.unsure ? `, axe unsure ${f.unsure}` : ""}${f.say.map((s) => `\n       ${s}`).join("")}`); };
const press = async (page, list) => { for (const s of list) { await page.locator(s).first().click(); await page.waitForTimeout(260); } await page.mouse.move(2, 2); };

async function pictures() {
  fs.mkdirSync(out, { recursive: true });
  await pool(SHOTS.flatMap((s) => [1440, 390].flatMap((width) => ["light", "dark"].map((theme) => ({ ...s, width, theme })))), async (j) => {
    const page = await open(j.file, `theme=${j.theme}&${j.q}`, { width: j.width }), to = `${VERSION}-${j.what}-${j.width}-${j.theme}.png`; await press(page, j.press); await page.waitForTimeout(160); await inspect(page, to);
    // The opened paper lies on the window, so its picture is as high as the paper is. The rest: the whole page.
    const tall = await page.evaluate(() => { const p = document.querySelector(".panel"), bar = innerWidth <= 760 && p ? 62 : 0; return p ? p.scrollHeight + bar : document.documentElement.scrollHeight; });
    await page.setViewportSize({ width: j.width, height: Math.max(tall, j.width <= 760 ? 844 : 900) }); await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: path.join(out, to) }); await page.context().close();
  });
}
async function widths() {
  const each = [[320], [1100], [1280], [1440, "text"], [390, "text"], [720, "zoom"], [1440, "forced"]];
  await pool(SHOTS.flatMap((s) => each.map(([width, how]) => ({ ...s, width, how }))), async (j) => {
    const page = await open(j.file, `theme=light&${j.q}`, { width: j.width, ...(j.how === "forced" ? { forcedColors: "active" } : {}), ...(j.how === "zoom" ? { height: 450 } : {}) }); if (j.how === "text") await page.addStyleTag({ content: "html{font-size:200%!important}" });
    await press(page, j.press); await inspect(page, `${j.what} at ${j.width}${j.how ? `, ${j.how}` : ""}`, j.how === "forced"); if (process.env.KEEP) await page.screenshot({ path: path.join(process.env.KEEP, `${j.what}-${j.width}-${j.how ?? ""}.png`), fullPage: true }); await page.context().close();
  });
}
async function behaviour() {
  const focus = (p) => p.evaluate(() => document.activeElement.textContent.trim()), box = (p, s) => p.locator(s).first().evaluate((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10).join(); }), said = (p, id = "says") => p.locator(`#${id}`).textContent(), wait = (p, ms = 200) => p.waitForTimeout(ms);
  const is = (got, want, what) => say(got === want, `${what}${got === want ? "" : `: "${got}", not "${want}"`}`);
  const same = (got, want, what) => say(got.split(",").every((v, i) => Math.abs(v - want.split(",")[i]) <= 1), `${what}: ${want} then ${got}`);
  const moves = (p) => p.evaluate(() => { window.moved = new Set(); addEventListener("animationstart", (e) => window.moved.add(e.animationName), true); });
  const parts = [], part = (work) => parts.push(work);
  for (const width of [1440, 390, 320]) for (const [name, s, q] of [["a line, hold", '[data-row="added-timetable"]', ""], ["a line, let go", '[data-row="added-resume"]', ""], ["the held list, let go", '[data-row="held-resume"]', ""], ["the opened paper, hold", ".panel", "&open=timetable&as=free"], ["the opened paper, let go", ".panel", "&open=timetable&as=unsure"]]) part(async () => {
    const p = await open("add", `state=some${q}`, { width, reducedMotion: "no-preference" }), b = `${s} [data-hold]`; await p.locator(b).scrollIntoViewIfNeeded(); await moves(p); const was = await box(p, b), words = await p.locator(b).textContent();
    await p.locator(b).focus(); await p.keyboard.press("Enter"); await wait(p); const hold = words.startsWith("Hold");
    same(await box(p, b), was, `${name} at ${width}: the button keeps its place and size`); say((await focus(p)).startsWith(hold ? "Let it go: " : "Hold this paper: "), `${name} at ${width}: the focus stays on it, with its new words`); say((await said(p)).startsWith(hold ? "Held: " : "Let go: "), `${name} at ${width}: said once: ${await said(p)}`);
    is([...await p.evaluate(() => [...window.moved])].join(), "mo-appear", `${name} at ${width}: only mo-appear moves`); if (s !== ".panel") is(await p.locator(`${s} button`, { hasText: "Read it for me" }).count(), hold || s.includes("held-") ? 0 : 1, `${name} at ${width}: ${hold ? "no" : "back:"} Read it for me`);
    await p.context().close();
  });
  part(async () => { const p = await open("add", "state=some&fail=1"), s = '[data-row="held-scan4"]'; const was = await box(p, `${s} [data-hold]`); await p.locator(`${s} [data-hold]`).click(); await wait(p); same(await box(p, `${s} [data-hold]`), was, "not saved: the button keeps its place"); say((await said(p, "fails")).includes("still held, and nothing was changed"), "not saved: said as an alert"); say(await p.locator(`${s} [data-again]`).isVisible(), "not saved: Try again"); await p.locator(`${s} [data-again]`).click(); await wait(p); say((await focus(p)).startsWith("Hold this paper") && !(await p.locator(".nosave").count()), "Try again: saved, the message goes, the focus is on the button"); await p.context().close(); });
  part(async () => { const p = await open("add", "state=some"); is(await p.locator("#held").textContent(), "Held papers, 7", "the count"); await p.locator('[data-row="held-resume"] [data-hold]').click(); await wait(p); is(await p.locator("#held").textContent(), "Held papers, 6", "the count after one let go"); is(await p.locator(".held-rows li").count(), 7, "the row stays"); say((await p.locator('[data-row="added-resume"]').textContent()).includes("Read it for me"), "the same paper under Added lately changes too"); await p.context().close(); });
  part(async () => { const p = await open("add", "state=forty"); await p.locator('[data-open="u1"]').focus(); await p.keyboard.press("Enter"); is(await focus(p), "Source", "a name in the held list opens the paper"); is(await p.locator(".panel h3").first().textContent(), "scan-011.txt", "the right one"); await p.locator(".panel [data-hold]").click(); await wait(p); say((await p.locator('[data-row="held-u1"]').textContent()).includes("Let go."), "its line in the list changes too"); await p.keyboard.press("Escape"); is(await focus(p), "scan-011.txt", "Escape: the focus is back on its name"); await p.context().close(); });
  part(async () => { const p = await open("add", "state=forty"); await p.locator("[data-more]").scrollIntoViewIfNeeded(); const m = await p.locator("[data-more]").boundingBox(); await p.mouse.dblclick(m.x + 20, m.y + 20); await wait(p); is(await p.locator(".held-rows li").count(), 20, "ten more, also on a double click"); is(await p.locator("#held").textContent(), "Held papers, 40", "a double click on it lets nothing go"); await p.locator("[data-more]").focus(); await p.keyboard.press("Enter"); await wait(p); is(await focus(p), await p.locator(".held-rows b a").nth(20).textContent(), "the focus is on the first new name"); await p.locator("[data-more]").click(); await wait(p); is(await p.locator("[data-more]").count(), 0, "after the last ten the button is gone"); await p.context().close(); });
  part(async () => { const p = await open("add", "open=timetable&as=free&slow=1"), b = ".panel [data-hold]", was = await box(p, b); await p.locator(b).click(); await wait(p, 100); say((await p.locator(b).textContent()).startsWith("Hold this paper"), "no other words before 240 ms"); await wait(p, 400); say((await p.locator(b).textContent()).startsWith("Holding…"), "Holding… when it takes longer"); same(await box(p, b), was, "and it keeps its size"); await p.context().close(); });
  part(async () => { const p = await open("add", "open=timetable&as=unsure"); await p.locator("[data-show]").click(); say((await focus(p)).startsWith("Shown to you only"), "Show it to me: the focus is on the note"); await p.keyboard.press("Escape"); is(await p.locator(".panel").count(), 0, "Escape closes the paper"); await p.context().close(); });
  for (const width of [1440, 390]) part(async () => { const p = await open("settings", "", { width, reducedMotion: "no-preference" }); await moves(p); const d = (x) => `[data-do="${x}"]`; await p.locator(d("open")).focus(); const at = await box(p, d("open")); await p.keyboard.press("Enter"); await wait(p); is(await focus(p), "What you would lose", `the report at ${width}: the focus is on its heading`);
    await p.locator(d("ask")).focus(); await p.keyboard.press("Enter"); await wait(p); is(await focus(p), "Cancel", `asked at ${width}: Cancel has the focus`); const c = await p.evaluate(() => { const [a, b] = ["cancel", "go"].map((x) => document.querySelector(`[data-do="${x}"]`)); return !!(a.compareDocumentPosition(b) & 4); }); say(c, "Cancel is first");
    await p.keyboard.press("Escape"); is(await focus(p), "Go back", "Escape: the question goes, the focus is back"); await p.keyboard.press("Enter"); await p.keyboard.press("Enter"); is(await focus(p), "Go back", "Cancel: the same"); await p.keyboard.press("Enter"); await p.keyboard.press("Tab"); await p.keyboard.press("Enter"); say((await focus(p)).startsWith("Going back."), "running: the focus is on the line"); is(await p.locator(`${d("go")}, ${d("cancel")}`).count(), 0, "running: no button to press"); is([...await p.evaluate(() => [...window.moved])].join(), "mo-appear", "only mo-appear moved");
    await p.waitForURL(/gone-back/); await p.waitForFunction(() => document.body.dataset.ready); is(await focus(p), "Your twin is as it was before the update", "done: the focus is on the title"); is(await p.title(), "Your twin is as it was before the update", "and the window has its name"); is(await p.locator("button, a").count(), 1, "one button and no link"); is(await p.locator("nav").count(), 0, "no menu"); void at; await p.context().close(); });
  part(async () => { const p = await open("settings", "state=asked&fail=1"); await p.locator('[data-do="go"]').click(); await p.waitForSelector(".box[role=alert]"); is(await focus(p), "Try again", "failed: the focus is on Try again"); await p.keyboard.press("Enter"); is(await focus(p), "Cancel", "Try again asks again"); await p.context().close(); });
  part(async () => { const p = await open("gone-back", "fail=1"); await p.locator("#again").click(); say((await focus(p)).startsWith("Updating"), "Update again: the focus is on the line"); await p.waitForSelector(".box[role=alert]"); is(await focus(p), "Update again", "it failed: the button is back and has the focus"); await p.context().close(); });
  await pool(parts, (work) => work(), 5);
}
for (const [name, run] of Object.entries({ pictures, widths, behaviour })) if (!only || only === name) await run();
await browser.close(); console.log(lines.filter((l) => process.env.ALL || l.startsWith("BAD")).join("\n")); console.log(`${lines.length} looks, ${bad ? `${bad} to look at` : "all good"}`); process.exitCode = bad ? 1 : 0;
