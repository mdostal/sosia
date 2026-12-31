// The pictures v2-<what>-<width>-<theme>.png and every check. Run from anywhere, after build.mjs:
//   node .../source/shoot.mjs [pictures | widths | behaviour | shapes | readme] [folder for the pictures]      without a word: all of it
// pictures   also looks for cut or covered words, small targets, sideways scrolling, faint text (axe-core)
// widths     the same looks at 320, 1100, 1280; 200 % text; 200 % zoom; wide text spacing; forced colours. No pictures kept
// behaviour  the box and years-from, with a real mouse, keys and touch
// readme     do the examples in README.md run
// shapes     are the marks told apart at 16 px, in grey, with forced colours and at 200 %; is Not yet as approved
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium } from "playwright";

const here = path.resolve(import.meta.dirname, ".."), only = process.argv[2], out = path.resolve(process.argv[3] ?? here);
const axe = fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
if (only && !["pictures", "widths", "behaviour", "shapes", "readme"].includes(only)) { console.error(`No such part: ${only}`); process.exit(2); } // else nothing would run, and it would say all good
const browser = await chromium.launch(), lines = []; let bad = 0;
const say = (ok, what) => { if (!ok) bad++; lines.push(`${ok ? "ok  " : "BAD "} ${what}`); };
const url = (file, q = "") => `file://${here}/${file}.html?${q}`;
const open = async (file, q, { width = 1440, height = width <= 760 ? 844 : 900, ...more } = {}) => {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", ...more }), page = await context.newPage();
  page.on("pageerror", (e) => say(false, `${file}?${q}: ${e.message}`));
  await page.goto(url(file, q)); await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 10000 }); return page;
};
const pool = async (jobs, work, n = 6) => { jobs = [...jobs]; await Promise.all(Array.from({ length: n }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) { try { await work(j); } catch (e) { say(false, `${JSON.stringify(j)}: ${e.message.split("\n")[0]}`); } } })); };

/** Runs in the page. What is cut, covered, small, sideways or faint. */
async function look([phone, forced]) {
  const say = [], seen = (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest(".vh"), name = (el) => (el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 44);
  if (document.documentElement.scrollWidth > innerWidth) say.push(`sideways: ${document.documentElement.scrollWidth}`);
  for (const el of document.querySelectorAll("main *, .explain, .explain *")) { const s = getComputedStyle(el); if (seen(el) && s.overflow !== "visible" && !el.closest("svg") && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) say.push(`cut: ${name(el)}`); }
  for (const el of document.querySelectorAll("button, main a")) { if (!seen(el)) continue; const r = el.getBoundingClientRect(), min = phone ? 44 : 24; if (r.width < min - 0.5 || r.height < min - 0.5) say.push(`small ${Math.round(r.width)}x${Math.round(r.height)}: ${name(el)}`); }
  for (const el of document.querySelectorAll(".mk, .explain, .explain p, .mk-key li, .ex-head p, .ex-head h3")) { if (!seen(el)) continue; const r = el.getBoundingClientRect(); if (r.left < -0.5 || r.right > innerWidth + 0.5) say.push(`outside: ${name(el)}`); if (!el.matches(".explain") && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).display !== "inline") say.push(`wider than its room: ${name(el)}`); }
  for (const box of document.querySelectorAll("body > .explain")) { if (!seen(box)) continue; for (const o of document.querySelectorAll("body > .explain")) { if (o === box || !seen(o)) continue; const a = box.getBoundingClientRect(), b = o.getBoundingClientRect(); if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) say.push(`two boxes meet: ${name(box)}`); } }
  const run = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }, rules: { "color-contrast": { enabled: !forced } } }); // the forced palette is the computer's, and axe reads the page's own colours under it
  for (const v of run.violations) for (const n of v.nodes) say.push(`${v.id}: ${n.target} ${n.any[0]?.data?.contrastRatio ?? ""}`);
  return { say: [...new Set(say)], unsure: run.incomplete.reduce((n, r) => n + r.nodes.length, 0) };
}
const inspect = async (page, what, { phone = false, forced = false } = {}) => { await page.evaluate(axe); const f = await page.evaluate(look, [phone, forced]); say(!f.say.length, `${what}${f.unsure ? `, axe unsure ${f.unsure}` : ""}${f.say.map((s) => `\n       ${s}`).join("")}`); };
/** The place in the window where a bar can be pointed at: in its shape, or on the point. */
const spot = (page, id) => page.evaluate((id) => { const b = barOf(real(id)), r = (b.querySelector(".pt, .s, .tip, i") ?? b).getBoundingClientRect(); return { x: r.left + Math.min(r.width / 2, 60), y: r.top + r.height / 2 }; }, id);
const middle = (page, id) => page.evaluate((id) => { barOf(real(id)).scrollIntoView({ block: "center" }); }, id);
const shown = (page) => page.evaluate(() => { const b = [...document.querySelectorAll("body > .explain")].filter((x) => !x.hidden); return b.length ? b.map((x) => x.querySelector(".ex-name").textContent).join("|") : null; });
const pause = (page, ms) => page.waitForTimeout(ms);

async function pictures() {
  fs.mkdirSync(out, { recursive: true });
  const both = (what, file, q, widths, more = {}) => widths.flatMap((width) => (more.themes ?? ["light", "dark"]).map((theme) => ({ what, file, q, width, theme, ...more })));
  const jobs = [
    ...both("set", "marks", "part=set", [1440, 390], { full: true }), ...both("box-states", "marks", "part=box", [1440, 390], { full: true }),
    ...["role", "project", "technology", "certificate", "talk"].flatMap((k) => both(`point-${k}`, "explain", "", [1440], { point: k })),
    ...both("point-skill", "explain", "", [1440], { point: "skill-orderbase" }), ...both("point-conflict", "explain", "", [1440], { point: "perl", themes: ["light"] }), ...both("point-disagree", "explain", "", [1440], { point: "perl-2", themes: ["dark"] }), ...both("focus-technology", "explain", "at=technology&by=focus", [1440], { center: "technology" }),
    ...both("edges", "edges", "", [1440, 390]), ...both("edges-text200", "edges", "text=200", [1440], { themes: ["light"] }),
    ...both("pressed", "explain", "", [1440, 390], { press: "technology" }),
    ...both("pressed-skill", "explain", "", [1440, 390], { press: "skill-perl", themes: ["light"] }),
    { what: "years-full-100ms", file: "explain", q: "", width: 1440, theme: "light", press: "technology", motion: "no-preference", at: 100 }, { what: "years-less-60ms", file: "explain", q: "", width: 1440, theme: "light", press: "technology", at: 60 },
  ];
  await pool(jobs, async (j) => {
    const page = await open(j.file, `theme=${j.theme}&${j.q}`, { width: j.width, reducedMotion: j.motion ?? "reduce" }), to = `v2-${j.what}-${j.width}-${j.theme}.png`, phone = j.width <= 760;
    if (j.point) { await middle(page, j.point); const p = await spot(page, j.point); await page.mouse.move(p.x - 30, p.y - 60); await page.mouse.move(p.x, p.y); await pause(page, 420); if (!(await shown(page))) say(false, `${to}: no box`); }
    if (j.center) await middle(page, j.center);
    if (j.press) {
      await middle(page, j.press); if (!j.at) await page.evaluate((id) => { barOf(real(id)).click(); }, j.press);
      if (j.at) await page.evaluate((t) => { barOf("orderbase").click(); for (const a of document.getAnimations()) { a.pause(); a.currentTime = t; } }, j.at); else { await page.mouse.move(2, 2); await pause(page, 300); }
      if (phone) await page.evaluate(() => { document.querySelector(".opened").scrollIntoView({ block: "center" }); });
    }
    if (!j.at) await pause(page, 200);
    if (!j.at) await inspect(page, to, { phone: phone && j.file !== "edges" });
    if (j.full) await page.setViewportSize({ width: j.width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
    await page.screenshot({ path: path.join(out, to), fullPage: !!j.full }); await page.context().close();
  });
  // One picture for the skill: the set, and a box where it is used.
  const set = await open("marks", "theme=light&part=set", { width: 1440, height: 1600 }), a = (await set.screenshot({ clip: { x: 120, y: 60, width: 1200, height: 1352 } })).toString("base64");
  const ex = await open("explain", "theme=light", { width: 1440, height: 900 }); await middle(ex, "technology"); const p = await spot(ex, "technology"); await ex.mouse.move(p.x, p.y); await pause(ex, 420);
  const clip = await ex.evaluate(() => { const row = (t) => [...document.querySelectorAll("li.row")].find((l) => l.textContent.includes(t)).getBoundingClientRect().top; return { x: 200, y: row("Corrigan") - 2, width: 1220, height: row("School and") - row("Corrigan") + 3 }; });
  const b = (await ex.screenshot({ clip })).toString("base64");
  await set.setViewportSize({ width: 1280, height: 900 }); await set.setContent(`<body style="margin:0;background:#f2f5f4;padding:0 40px 40px;width:1200px"><img style="display:block;width:1200px" src="data:image/png;base64,${a}"><img style="display:block;width:1200px;margin-top:24px" src="data:image/png;base64,${b}">`);
  await set.screenshot({ path: path.join(out, "v2.png"), fullPage: true }); await set.context().close(); await ex.context().close();
}

async function widths() {
  const SPACE = "*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}";
  const jobs = [];
  for (const width of [320, 1100, 1280]) for (const theme of ["light", "dark"]) jobs.push({ file: "marks", width, theme }, { file: "explain", width, theme, q: width === 320 ? "press=technology" : "at=technology" });
  for (const width of [1440, 390, 320]) jobs.push({ file: "marks", width, text: 200 }, { file: "marks", width, space: true });
  for (const width of [390, 320]) jobs.push({ file: "explain", width, text: 200, q: "press=technology" }, { file: "explain", width, space: true, q: "press=technology" });
  jobs.push({ file: "explain", width: 1440, text: 200, q: "press=technology", soft: true }, { file: "explain", width: 1440, space: true, q: "at=technology" });
  for (const q of ["text=200", "spacing=1", "text=200&spacing=1"]) jobs.push({ file: "edges", width: 1440, q }); for (const q of ["", "spacing=1"]) jobs.push({ file: "edges", width: 320, q });
  jobs.push({ file: "marks", width: 720, height: 450, zoom: true }, { file: "explain", width: 720, height: 450, zoom: true, q: "press=technology" });
  for (const [file, q, width] of [["marks", "", 1440], ["explain", "at=technology", 1440], ["edges", "", 1440]]) for (const theme of ["light", "dark"]) jobs.push({ file, q, width, theme, forced: true });
  await pool(jobs, async (j) => {
    const page = await open(j.file, `theme=${j.theme ?? "light"}&${j.q ?? ""}`, { width: j.width, height: j.height, deviceScaleFactor: j.zoom ? 2 : 1, forcedColors: j.forced ? "active" : "none", colorScheme: j.theme ?? "light" });
    if (j.text) await page.evaluate((t) => { document.documentElement.style.fontSize = `${t}%`; if (typeof draw === "function") draw(); }, j.text);
    if (j.space) { await page.addStyleTag({ content: SPACE }); await page.evaluate(() => { if (typeof draw === "function") draw(); if (typeof why !== "undefined" && why) why.show("orderbase"); }); }
    await pause(page, 180);
    const what = [j.file, j.q, j.width, j.theme, j.text && "200 % text", j.zoom && "200 % zoom", j.space && "wide spacing", j.forced && "forced colours"].filter(Boolean).join(" ");
    await inspect(page, what, { phone: j.width <= 760 && !j.zoom && j.file !== "edges", forced: !!j.forced }); await page.context().close();
  });
}

async function behaviour() {
  const B = async (name, options, work) => { const page = await open("explain", options.q ?? "", { reducedMotion: "no-preference", ...options }); try { await work(page, (ok, what, more = "") => say(ok, `${what}${ok && !more ? "" : ` (${more})`}`)); } catch (e) { say(false, `${name}: ${e.message.split("\n")[0]}`); } await page.context().close(); };
  const at = async (page, id) => { const p = await spot(page, id); await page.mouse.move(p.x, p.y); return p; };
  const jobs = [
    ["pointing", {}, async (page, t) => {
      await middle(page, "sql");
      await page.evaluate(() => { window.seen = 0; new MutationObserver(() => { if (!document.querySelector("body > .explain").hidden) window.seen++; }).observe(document.querySelector("body > .explain"), { attributes: true, childList: true }); });
      const a = await spot(page, "press-tools"), z = await spot(page, "typescript");
      // On a busy computer the mouse itself can stop for 120 ms, and then a box is right. So only sweeps without such a stop count.
      await page.evaluate(() => { window.moves = []; addEventListener("pointermove", () => window.moves.push(performance.now()), true); });
      let clean = 0, raised = 0, tries = 0;
      while (clean < 3 && tries++ < 40) { await page.evaluate(() => { window.moves = []; window.seen = 0; }); await page.mouse.move(a.x, a.y - 30); await page.mouse.move(z.x + 60, z.y + 20, { steps: 24 }); await page.mouse.move(5, 5); const r = await page.evaluate(() => [Math.max(...window.moves.slice(1).map((t, i) => t - window.moves[i])), window.seen]); await pause(page, 260); if (r[0] < 100) { clean++; raised += r[1]; } }
      t(clean === 3 && raised === 0, "a sweep over the rows, three times, raises no box", `${clean} sweeps without a stop, of ${tries}; boxes ${raised}`);
      const p = await at(page, "orderbase"); const lit = await page.evaluate(() => document.querySelectorAll(".is-source").length); await pause(page, 60); t(lit === 1 && (await shown(page)) === null, "the job's outline is there at once, the box not yet after 60 ms");
      await pause(page, 160); t((await shown(page)) === "Orderbase", "120 ms of rest raises the box"); t(await page.evaluate(() => document.querySelector("body > .explain").classList.contains("mo-appear")), "the first box fades in");
      const under = await page.locator("body > .explain").boundingBox(); await page.mouse.move(under.x + 40, under.y + 30, { steps: 12 }); await pause(page, 320); t(under.y > p.y && (await shown(page)) === "Orderbase", "with another bar of the skill in the row the box stands under it; the pointer goes down into it, and it stays", `${Math.round(under.y - p.y)} px lower`);
      await page.mouse.move(5, 5); await pause(page, 200); const s = await at(page, "press-tools"); await pause(page, 220); const box = await page.locator("body > .explain").boundingBox(); await page.mouse.move(box.x + 40, s.y, { steps: 12 }); await pause(page, 320); t(box.x > s.x + 16 && (await shown(page)) === "Press tools", "the pointer goes along the bar into the box beside it, and the box stays");
      await page.mouse.move(5, 5); await pause(page, 200); await at(page, "orderbase"); await pause(page, 220);
      await page.mouse.move(p.x, p.y); await pause(page, 60); await at(page, "press-tools"); await pause(page, 60); t((await shown(page)) === "Orderbase", "over the next bar the old box waits"); await pause(page, 150);
      t((await shown(page)) === "Press tools" && !(await page.evaluate(() => document.querySelector("body > .explain").classList.contains("mo-appear"))), "then the next one takes its place, with no fade, and there is one box");
      await page.mouse.move(5, 5); await pause(page, 60); const still = await shown(page); await pause(page, 160); t(still === "Press tools" && (await shown(page)) === null, "gone 120 ms after the pointer has left");
      await at(page, "orderbase"); await pause(page, 220); await page.keyboard.press("Escape"); const off = await shown(page); await pause(page, 260); t(off === null && (await shown(page)) === null, "Escape takes it away while the pointer rests there, and it stays away");
      await page.mouse.move(5, 5); await pause(page, 40); await at(page, "orderbase"); await pause(page, 220); t((await shown(page)) === "Orderbase", "leaving and coming back raises it again");
    }],
    ["keys", {}, async (page, t) => {
      await middle(page, "orderbase"); await page.evaluate(() => barOf("skill-orderbase").focus()); await page.keyboard.press("Tab"); t((await shown(page)) === "Orderbase", "Tab raises the box at once");
      await page.keyboard.press("Enter"); await pause(page, 40); t((await shown(page)) === null && (await page.evaluate(() => document.activeElement.id)) === "page-h", "Enter closes the box, opens the page, and its title has the focus");
      t(await page.evaluate(() => document.querySelectorAll(".years-line").length === 1), "Enter draws the line, as a click does");
      await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); t(await page.evaluate(() => document.activeElement.dataset.explain === "orderbase-2" && !!document.querySelector(".opened")), "Escape on another bar leaves the page open"); await page.keyboard.press("Shift+Tab"); const again = await shown(page); await page.keyboard.press("Escape"); const one = [await shown(page), await page.evaluate(() => !!document.querySelector(".opened"))]; await page.keyboard.press("Escape"); const two = await page.evaluate(() => !!document.querySelector(".opened"));
      t(again === "Orderbase" && one[0] === null && one[1] && !two, "Escape closes the box first, then the page", `${again}, ${one}, ${two}`);
      await pause(page, 260); t((await page.evaluate(() => document.activeElement.dataset.explain)) === "orderbase" && (await shown(page)) === null, "the focus is back on the bar and raises no box");
      t(await page.evaluate(() => !document.querySelector(".years-line, .is-source")), "line and outline are gone with the page");
      await page.evaluate(() => { const d = document.querySelectorAll("[data-dot]"); d[0].focus(); }); await page.keyboard.press("ArrowRight"); t((await page.evaluate(() => document.activeElement.getAttribute("aria-label"))).startsWith("Brazing, Feb 2019, moment 2 of 5") && (await shown(page)) === "Brazing", "the arrows step through the moments, and the box goes with them");
    }],
    ["close", {}, async (page, t) => { await middle(page, "orderbase"); await at(page, "orderbase"); await pause(page, 200); await page.mouse.down(); await page.mouse.up(); await pause(page, 300); t((await shown(page)) === null, "after a press the box stays away though the pointer still rests there"); await page.locator("[data-close]").click(); await pause(page, 260); t((await shown(page)) === null, "Close puts the focus back and raises no box"); }],
    ["touch", { width: 1280, hasTouch: true }, async (page, t) => { await middle(page, "orderbase"); const p = await spot(page, "orderbase"); await page.touchscreen.tap(p.x, p.y); await pause(page, 300); t((await shown(page)) === null && (await page.evaluate(() => !!document.querySelector(".opened"))), "a touch raises no box; one tap opens the page"); }],
    ["phone", { width: 390, hasTouch: true, isMobile: true }, async (page, t) => { await page.evaluate(() => barOf("orderbase").focus()); const words = await page.evaluate(() => { barOf("orderbase").click(); const w = Marks.explainWords(pieces.get("orderbase")); return [[...document.querySelectorAll(".ex-head > *")].map((e) => e.textContent.replace(/\s+/g, " ").trim()).join("|"), [w.name, w.when, w.sure].join("|")]; }); t((await shown(page)) === null && words[0] === words[1], "on a phone there is no box, and the opened head has the same three lines", words[0]); }],
    ["line full", {}, async (page, t) => { await middle(page, "orderbase"); await page.locator('[data-explain="orderbase"]').click(); const g = await page.evaluate(() => { const l = document.querySelector(".years-line"), a = l.getAnimations()[0]; a.pause(); a.currentTime = 100; const s = getComputedStyle(l), r = [s.clipPath, s.opacity]; a.currentTime = 419; return [...r, getComputedStyle(l).clipPath, a.effect.getTiming().duration, document.activeElement.id]; }); const left = +/inset\(0(?:px|%)? 0(?:px|%)? ([\d.]+)%/.exec(g[0])?.[1]; t(left > 5 && left < 98 && g[1] === "1", "full motion: at 100 ms the line is part drawn and solid", `${g[0]}, opacity ${g[1]}, ${g[3]} ms`); t(g[4] === "page-h", "the page and the focus do not wait for it"); }],
    ["line less", { reducedMotion: "reduce" }, async (page, t) => { await middle(page, "orderbase"); const g = await page.evaluate(() => { barOf("orderbase").click(); const l = document.querySelector(".years-line"), a = l.getAnimations()[0]; a.pause(); a.currentTime = 40; const s = getComputedStyle(l); return [s.clipPath, +s.opacity, a.effect.getTiming().duration]; }); t(/inset\(0(px|%)?( 0(px|%)?)*\)/.test(g[0]) && g[1] > 0 && g[1] < 1, "less motion: at 40 ms the line is whole and faint", `${g[0]}, opacity ${g[1].toFixed(2)}, ${g[2]} ms`); }],
    ["line rules", { height: 1400 }, async (page, t) => {
      const n = () => page.evaluate(() => document.querySelectorAll(".years-line").length);
      await middle(page, "sql"); await page.evaluate(() => barOf("sql").click()); const twoJobs = await n(); await page.evaluate(() => barOf("orderbase-2").click()); const project = await n(); t(twoJobs === 2 && project === 0, "two jobs: two lines; the dates of a project: none", `${twoJobs}, ${project}`);
      await page.setViewportSize({ width: 1440, height: 420 }); await page.evaluate(() => { const b = barOf("typescript"); shut(); scrollTo(0, b.getBoundingClientRect().top + scrollY - 200); b.click(); }); t((await n()) === 0, "the job is out of view: no line");
      const pure = await page.evaluate(() => { const r = (left, right, top) => ({ left, right, top, bottom: top + 10 }); return [Marks.yearsFrom(r(0, 100, 50), r(50, 150, 0)), Marks.yearsFrom(r(0, 40, 0), r(50, 90, 50)), Marks.yearsFrom(r(0, 100, 0), r(50, 150, 50))]; }); t(pure[0] === null && pure[1] === null && pure[2].left === 74 && pure[2].height === 40, "the job below, or no shared years: no line");
    }],
    ["layout", {}, async (page, t) => { const d = await page.evaluate(() => { const all = () => JSON.stringify([...document.querySelectorAll("#page *")].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })); const a = all(); for (const id of ["orderbase", "typescript-2", "sql"]) for (const s of outline(id)) s.classList.add("is-source"); return [a === all(), document.querySelectorAll(".is-source").length]; }); t(d[0] && d[1] === 4, "the job's outline changes no size and no place"); }],
    ["sound", {}, async (page, t) => {
      const d = await page.evaluate(() => ["orderbase", "orderbase-2", "perl", "perl-2", "sql", "skill-orderbase"].map((id) => { const b = barOf(id); return `${b.getAttribute("aria-label")} / ${document.getElementById(b.getAttribute("aria-describedby")).textContent}`; }));
      const want = ["Orderbase, 2009 to 2012, from your time at Corrigan & Vale Print, taken in automatically / 2 sources say you used it there", "Orderbase, Feb 2016 to Aug 2017, on Print orders at Larkspur Maps, waits for your yes / 1 source so far", "Perl, 2010 or 2011 to Jul 2012, on Print queue at Corrigan & Vale Print, which one? / 1 source says 2010, 1 says 2011", "Perl, perhaps at Larkspur Maps, 2012 to 2018, sources disagree / 2 say you used it there, 1 says no", "SQL, 2012 to 2018, from your time at Larkspur Maps, waits for your yes / 1 source so far", "Orderbase, 2009 to 2012 and 2016 to 2017, at Corrigan & Vale Print and Larkspur Maps / 1 taken in automatically · 1 waits for you"];
      t(d.every((x, i) => x === want[i]), "name and description say each thing once, and both sides of a dispute", d.join("\n         "));
      const twice = await page.evaluate(() => [...document.querySelectorAll("[data-explain]")].map((b) => b.getAttribute("aria-label")).filter((n) => { const p = n.toLowerCase().split(", "); return new Set(p).size !== p.length || /,\s*,|  /.test(n); })); t(!twice.length, "no name says a part twice", twice.join(" | "));
    }],
    // the way to the next skill, straight down, and a press there
    ["down", {}, async (page, t) => {
      for (const [a, b, name] of [["press-tools", "orderbase", "Orderbase"], ["orderbase", "perl", "Perl"], ["orderbase-2", "typescript", "TypeScript"], ["skill-press-tools", "skill-orderbase", "Orderbase"]]) {
        await middle(page, a); await page.mouse.move(5, 5); await pause(page, 200); const p = await spot(page, a), q = await spot(page, b), x = b === "perl" ? p.x + 40 : p.x; await page.mouse.move(x, p.y); await pause(page, 260); const first = await shown(page);
        await page.mouse.move(x, q.y, { steps: 6 }); await pause(page, 320); const next = await shown(page); let opened = true;
        await page.mouse.down(); await page.mouse.up(); await pause(page, 60); opened = await page.evaluate((id) => state.pick === id, b); t(first !== null && next === name && opened, `from ${a} straight down to ${b}: its box, and a press there opens it`, `${first}, ${next}, ${opened}`); await page.evaluate(() => { shut(); });
      }
      for (const [a, b] of [["Senior software developer", "Software developer"], ["Print orders", "Map tile service"], ["Wheel truing", "Web accessibility"]]) { // roles, projects and points
        const r = await page.evaluate(([a, b]) => { const f = (n) => idOf(n, n === "Software developer" ? "Larkspur Maps" : undefined), A = f(a), B = f(b); barOf(A).scrollIntoView({ block: "center" }); const s = (id) => { const e = barOf(id), r = e.getBoundingClientRect(), c = (e.querySelector(".pt, .s, .tip") ?? e).getBoundingClientRect(); return { l: r.left, r: r.right, y: c.top + c.height / 2 }; }, p = s(A), q = s(B); return { x: (Math.max(p.l, q.l) + Math.min(p.r, q.r)) / 2, over: Math.min(p.r, q.r) - Math.max(p.l, q.l), y0: p.y, y1: q.y, B }; }, [a, b]);
        if (r.over < 6) { say(true, `${a} and ${b} have no way straight down`); continue; }
        await page.mouse.move(5, 5); await pause(page, 200); await page.mouse.move(r.x, r.y0); await pause(page, 260); const first = await shown(page); await page.mouse.move(r.x, r.y1, { steps: 6 }); await pause(page, 320); t(first !== null && (await shown(page)) === b, `from ${a} straight to ${b}: its box`, `${first}, ${await shown(page)}`);
      }
    }],
    ["whole skill", {}, async (page, t) => {
      await middle(page, "skill-orderbase"); await at(page, "skill-orderbase"); await pause(page, 260); const w = await page.evaluate(() => [document.querySelector("body > .explain").innerText.replace(/\s+/g, " "), document.querySelectorAll(".is-source").length]); t(w[0].includes("2009 to 2012 and 2016 to 2017") && w[0].endsWith("Press: where you used it") && w[1] === 2, "a skill's name has a box for the whole skill, and its two jobs are outlined", w.join(", "));
      await page.mouse.down(); await page.mouse.up(); await pause(page, 60); t(await page.evaluate(() => state.pick === "skill-orderbase" && document.getElementById("page-h").textContent === "Orderbase" && !document.querySelector(".years-line")), "a press opens the page of the whole skill, with no line");
    }],
    ["project closed", {}, async (page, t) => { await middle(page, "perl"); const d = await page.evaluate(() => { const n = (id) => outline(id).map((e) => e.closest("[data-explain]").getAttribute("aria-label").split(",")[0]).join(); return [n("perl"), n("orderbase-2")]; }); t(d[0] === "Software developer" && d[1] === "Print orders", "a project in a closed row outlines its job; in an open row, itself", d.join(", ")); }],
    ["outline stays", {}, async (page, t) => {
      await middle(page, "sql"); const which = () => page.evaluate(() => [...document.querySelectorAll(".is-source")].map((e) => e.closest("[data-explain]").dataset.explain).join()); await page.evaluate(() => barOf("orderbase").click()); const a = await which(), s = await spot(page, "sql"); await page.mouse.move(s.x, s.y); await pause(page, 30); const b = await which(); await pause(page, 260); const c = await which(), up = await shown(page); await page.mouse.move(5, 5); await pause(page, 200); t(a !== "" && a === b && b === c && (await which()) === a && up === "SQL", "while a page is open its job keeps the outline, also when another bar is pointed at", `${a}, ${b}, ${c}, ${up}`);
    }],
    ["keys swap", {}, async (page, t) => {
      await middle(page, "sql"); await page.evaluate(() => { barOf("skill-press-tools").focus({ focusVisible: true }); window.gone = 0; const x = document.querySelector("body > .explain"); new MutationObserver(() => { if (x.hidden) window.gone++; }).observe(x, { attributes: true }); });
      await page.keyboard.press("Tab"); const r = []; for (let i = 0; i < 6; i++) { await page.keyboard.press("Tab"); r.push(await page.evaluate(() => { const x = document.querySelector("body > .explain"); return !x.hidden && !x.classList.contains("mo-appear") && x.getAnimations().length === 0; })); } t(r.every(Boolean) && (await page.evaluate(() => window.gone)) === 0, "from bar to bar with the keys: the box swaps, with no fade and no gap");
    }],
    ["label seen", {}, async (page, t) => { await middle(page, "orderbase"); await at(page, "orderbase"); await pause(page, 260); const d = await page.evaluate(() => { const l = outline("orderbase")[0].closest("[data-explain]").querySelector(".t"), r = l.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === l; }); t(d, "the outlined job still shows its name"); }],
    ["title ring", {}, async (page, t) => { await middle(page, "orderbase"); await page.evaluate(() => barOf("skill-orderbase").focus()); await page.keyboard.press("Tab"); await page.keyboard.press("Enter"); const o = await page.evaluate(() => { const s = getComputedStyle(document.getElementById("page-h")); return [s.outlineStyle, s.outlineWidth]; }); t(o[0] === "solid" && parseFloat(o[1]) >= 3, "opened with the keys, the page's title shows the focus ring", o.join(" ")); const w = await page.evaluate(() => getComputedStyle(outline("orderbase")[0], "::after").borderTopWidth); t(w === "2px", "the job's outline is 2 px, the focus ring 3", w); }],
    ["counts", {}, async (page, t) => { const d = await page.evaluate(() => { const n = (s) => document.querySelectorAll(`.know .it.use .mk-${s}`).length; return [document.querySelector(".know-head > p").textContent, `${n("half")} taken in automatically · ${n("ask")} wait for you`, document.querySelector(".know-head h2").textContent, !!document.querySelector(".know-head h2 ~ .mk-key"), document.querySelectorAll(".know-head .mk-ask").length]; }); t(d[0] === d[1] && d[3] && d[4] === 1, "the heading counts what is drawn, and the key stands under it with one ?", d.join(" | ")); const m = await page.evaluate(() => [...document.querySelectorAll("[data-explain]")].filter((b) => { const p = pieces.get(b.dataset.explain), s = Marks.drawn(p), want = p.kind === "skill" || !s ? null : Marks.STATES[s].shape; const has = b.querySelector(".mk-half") ? "half" : b.querySelector(".mk-ask") ? "ask" : null; return want !== has; }).map((b) => b.dataset.explain)); t(!m.length, "every bar and label on the chart has the mark of its own piece, and no other", m.join()); }],
    ...[1440, 390].map((width) => [`no jump ${width}`, { width, height: 1000 }, async (page, t) => {
      const d = await page.evaluate(async () => { const id = "sql", out = []; for (const first of ["press-tools", "skill-orderbase"]) { if (state.pick) shut(); barOf(first).click(); barOf(id).scrollIntoView({ block: "center" }); await new Promise((r) => setTimeout(r, 80)); const a = barOf(id).getBoundingClientRect().top; barOf(id).click(); await new Promise((r) => setTimeout(r, 120)); out.push(Math.round((barOf(id).getBoundingClientRect().top - a) * 10) / 10); shut(); } return out; }); t(d.every((v) => Math.abs(v) <= 1), `${width}: a bar that is pressed while a page is open above it does not move`, `${d.join(", ")} px`);
    }]),
    // what the drawing does not reach: every dispute, and what is held or denied
    ["words", {}, async (page, t) => {
      const d = await page.evaluate(() => {
        const go = { what: "to", values: [{ value: "2018-02", sources: 1 }, { value: "going", sources: 2 }] }, no = { what: "use", yes: 2, no: 1 }, w = (p) => { const x = Marks.explainWords(p, { on: "chart" }); return `${x.when} | ${x.sure}`; };
        const T = { kind: "technology", name: "X", job: "Larkspur Maps", from: "2012-09" }, u = (job, from, to, o = { state: "yes" }) => ({ kind: "technology", name: "X", id: job, job, from, to, ...o }), skill = (...uses) => ({ kind: "skill", id: "s", name: "X", uses }), H = { state: "held" }, N = { state: "youno" }, D = { differ: no };
        const scale = { x: (y) => (y - 2008) * 40, now: 2027, rem: 16 }, hidden = skill(u("A", "2012", "2014"), u("Secret", "2016", "2017", H), u("Denied", "2018", "2019", N)), draw = (s) => Bars.group([s], scale) + Bars.strip(s.uses, { from: 2008, now: 2027 });
        const all = ["role", "project", "client", "result", "certificate", "school", "job"].map((kind) => w({ kind, name: "N", who: "W", job: "J", project: "P", from: "2012", to: "2014", at: "2023-11", differ: no, sources: 3, lines: [{ state: "yes" }] }));
        const both = (state) => ({ ...u("Secret", "2016", "2017", { state, differ: no, sources: 3 }) }), old = ["held", "youno", "yes"].map((s) => [w(both(s)), Marks.stateOf(both(s)), draw(skill(both(s))), w(skill(u("A", "2012", "2014"), both(s)))]);
        return { old: old.map((o) => [o[0], o[1], /Secret|it use/.test(o[2]), o[3]].join(" ; ")), oldBad: old.some((o) => /perhaps|disagree|waits/i.test(o.join())) || /Secret|2016/.test(old[0].join()) || /Secret|2016/.test(old[1].slice(2).join()) || /<h3|<ul/.test(old[0][2]) || !/1 held/.test(old[0][2]) || /<h2|<h3|it use/.test(old[1][2]) || !/it use/.test(old[2][2]), open: Bars.covering([{ id: "r", from: "2012-05", to: null }], { from: "2012-05", to: null }, 2027).length, spoken: Marks.explainWords({ kind: "role", name: "N", who: "W", from: "2012-05", to: "2014-02", differ: no }, { on: "chart", seen: ["N", "May 2012 to Feb 2014"] }).spoken.name, ends: ["2018-02", "going", null].map((to) => w({ ...T, to, differ: go })), nan: ["2018-02", "going", null].some((to) => /NaN|Infinity/.test(draw(skill({ ...T, id: "a", to, differ: go })))), all, hidden: w(hidden), leak: /Secret|Denied|2016|2018/.test(w(hidden) + draw(hidden)), bars: (draw(hidden).match(/class="it use"/g) ?? []).length, only: draw(skill(u("Secret", "2016", "2017", H))).includes("<h3"),
          long: [skill(u("A", "2009", "2010"), u("B", "2012", "2013", D), u("C", "2015", "going"), u("E", "2016", "2017")), skill(u("A", "2009", "2010"), u("B", "2012", "2013"), u("C", "2015", "2018", { differ: go }), u("E", "2016", "2017")), skill(u("A", "2009", "2010", D), u("B", "2012", "2013", D), u("C", "2015", "2016", D)), skill(u("A", "2009", "2010"), u("B", "2012", null), u("C", "2015", "2016"))].map((s) => w(s).split(" | ")[0]), result: w({ kind: "result", name: "r", job: "J", state: "auto", sources: 2 }).split(" | ")[0], month: w({ kind: "certificate", who: "W", at: "2023-10", differ: { what: "at", values: [{ value: "2023-10", sources: 1 }, { value: "2023-11", sources: 1 }] } }).split(" | ")[0] };
      });
      const end = "2012 to 2018, or still going, from your time at Larkspur Maps | Which one? 1 source says Feb 2018, 2 say it is still going";
      t(d.ends.every((x) => x === end) && !d.nan, "an end in dispute with still going: both sides, whatever the piece itself says, and a bar with numbers", d.ends.join(" / "));
      t(d.all.every((x) => /^Perhaps .*\| Sources disagree: 2 say it is so, 1 says no/.test(x)) && d.all.at(-1).endsWith("you said yes to 1"), "a yes or no in dispute says perhaps, for every kind; a job says its own dispute first", d.all.join(" / "));
      t(d.hidden === "2012 to 2014, at A | You said yes to 1 · 1 held · you said no to 1" && !d.leak && d.bars === 1 && !d.only, "a skill gives no name, year or bar of a use that is held or denied, only a count", `${d.hidden}; ${d.bars} bar`);
      t(d.long.join("/") === "In 3 jobs, perhaps in 1 more, first in 2009 and still in use/In 4 jobs, first in 2009, last in 2018, or still in use/Perhaps in 3 jobs, first in 2009, last in 2016/In 3 jobs, first in 2009, last known in 2016", "a skill in many jobs: what is denied is perhaps, and the end is the latest end", d.long.join(" / "));
      t(!d.oldBad, "held, or the owner's own answer, comes before a dispute that is left on the piece", d.old.join(" / "));
      t(d.open === 1 && d.spoken === "N, May 2012 to Feb 2014, perhaps, at W, sources disagree", "a job without an end is found, and a spoken name says disputed dates once", `${d.open}, ${d.spoken}`);
      t(d.result === "At J" && d.month === "Earned Oct 2023 or Nov 2023, from W", "a result without a project, and two months in dispute", `${d.result} / ${d.month}`);
    }],
    // along the row, to the other bar of the same skill
    ...[1100, 1440, 1920].map((width) => [`along ${width}`, { width }, async (page, t) => {
      for (const [a, b] of [["orderbase", "orderbase-2"], ["perl", "perl-2"], ["typescript", "typescript-2"], ["typescript-2", "typescript"]]) {
        await middle(page, a); await page.mouse.move(5, 5); await pause(page, 200); const p = await spot(page, a), q = await spot(page, b); await page.mouse.move(p.x, p.y); await pause(page, 260); const first = await page.evaluate(() => document.querySelector("body > .explain .ex-name")?.textContent);
        await page.mouse.move(q.x, q.y, { steps: 6 }); await pause(page, 320); await page.mouse.down(); await page.mouse.up(); await pause(page, 60); const got = await page.evaluate(() => state.pick); t(!!first && got === b, `${width}: from ${a} straight along to ${b}, and a press opens it`, `${first}, ${got}`); await page.evaluate(() => { shut(); });
      }
    }]),
    // a page taller than the window: its title stands under the fixed years
    ...[["1440", { height: 700 }], ["390", { width: 390, height: 700 }], ["320 at 400 % zoom", { width: 320, height: 256 }], ["320, text 200 %", { width: 320, height: 568, text: 200 }]].map(([what, { text, ...o }]) => [`tall ${what}`, o, async (page, t) => {
      await page.addStyleTag({ content: ".opened{min-height:1600px}" }); if (text) await page.evaluate((v) => { document.documentElement.style.fontSize = `${v}%`; draw(); }, text);
      const r = await page.evaluate(async () => { const out = []; for (const id of ["orderbase", "sql", "skill-perl"]) { barOf(id).scrollIntoView({ block: "center" }); barOf(id).click(); await new Promise((r) => setTimeout(r, 60)); const h = document.getElementById("page-h").getBoundingClientRect(), y = document.querySelector(".axis, .scale").getBoundingClientRect().bottom; out.push(Math.round(h.top - y)); shut(); } return out; });
      t(r.every((v) => v >= 3), `${what}: a page taller than the window shows its title and its ring under the years`, `${r.join(", ")} px`);
    }]),
    ["resize", {}, async (page, t) => {
      const on = () => page.evaluate(() => { const e = document.activeElement; return e.id || e.dataset.explain || e.tagName; });
      await page.evaluate(() => barOf("sql").focus()); await page.setViewportSize({ width: 1200, height: 900 }); await pause(page, 80); const a = await on(); await page.setViewportSize({ width: 720, height: 450 }); await pause(page, 80); const b = await on(); await page.evaluate(() => barOf("sql").click()); await page.setViewportSize({ width: 1440, height: 900 }); await pause(page, 80); const c = await on(); t(a === "sql" && b === "sql" && c === "page-h", "a new width, as by zooming, keeps the focus where it was", `${a}, ${b}, ${c}`);
      const r = await page.evaluate(() => { const q = document.activeElement.getBoundingClientRect(); return [q.top, q.bottom, axisEnd()].map(Math.round); }); t(r[0] >= r[2] && r[1] <= 900, "and in sight", r.join(", "));
      const low = []; for (const id of ["sql", "skill-perl", "typescript-2"]) { await page.setViewportSize({ width: 1440, height: 900 }); await pause(page, 60); await middle(page, id); await page.evaluate((id) => { barOf(id).focus({ preventScroll: true }); }, id); await pause(page, 60); await page.setViewportSize({ width: 720, height: 450 }); await pause(page, 80); low.push(await page.evaluate(() => { const q = document.activeElement.getBoundingClientRect(); return q.top >= document.querySelector(".scale").getBoundingClientRect().bottom - 1 && q.bottom <= innerHeight - 70; })); } t(low.every(Boolean), "under 1100 too, above the menu at the bottom", low.join());
      await page.evaluate(() => { barOf("orderbase").focus({ preventScroll: true }); scrollTo(0, document.documentElement.scrollHeight); }); await pause(page, 80); const y0 = await page.evaluate(() => [scrollY, document.activeElement.getBoundingClientRect().bottom]); await page.setViewportSize({ width: 700, height: 450 }); await pause(page, 80); const y1 = await page.evaluate(() => scrollY); t(y0[1] < 0 && Math.abs(y1 - y0[0]) < 60, "a focus that was scrolled away does not pull the page back", `${y0.map(Math.round).join(", ")}, ${Math.round(y1)}`);
    }],
    ["marks apart", {}, async (page, t) => {
      const r = await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; draw(); const m = [...document.querySelectorAll(".know .it.use .mk-alone")].map((e) => e.getBoundingClientRect()); let least = Infinity; m.forEach((a, i) => m.slice(i + 1).forEach((b) => { if (a.left < b.right && b.left < a.right) least = Math.min(least, Math.max(b.top - a.bottom, a.top - b.bottom)); })); return least; }); t(r >= 2, "text at 200 %: two marks over each other do not touch", `${r.toFixed(1)} px`);
    }],
    ["phone parts", { width: 390, hasTouch: true, isMobile: true }, async (page, t) => { const d = await page.evaluate(() => { barOf("perl").click(); const b = barOf("perl"); return [b.getAttribute("aria-controls"), !!document.getElementById("opened"), document.querySelector(".know-head > p").textContent, document.querySelectorAll('.know2 [data-explain="sql"] .mk').length, document.querySelector('.know2 [data-explain="sql"] small').textContent]; }); t(d[0] === "opened" && d[1], "in the list the open line names its page (aria-controls)"); t(d[3] === 0 && d[4].endsWith("One source so far"), "in the list one source so far is soft words and no pill", d.slice(2).join(" | ")); }],
  ];
  // Every bar, its box by focus, in several windows: inside, 8 px free, not over its bar, not over the years, no more than one.
  for (const [width, height] of [[1100, 700], [1280, 520], [1440, 900], [1920, 1080]]) jobs.push([`all ${width}`, { width, height, reducedMotion: "reduce" }, async (page, t) => {
    const r = await page.evaluate(() => { let n = 0, none = 0; const bad = [], side = {}; for (const b of document.querySelectorAll("[data-explain]")) for (const block of ["start", "center", "end"]) { document.activeElement.blur(); b.scrollIntoView({ block }); b.focus({ preventScroll: true }); const box = document.querySelector("body > .explain"); if (box.hidden) { none++; bad.push(`no box ${block} ${b.dataset.explain}`); continue; } n++; side[box.dataset.side] = (side[box.dataset.side] ?? 0) + 1; const a = box.getBoundingClientRect(), c = b.getBoundingClientRect(); if (a.left < 7.9 || a.top < 7.9 || a.right > document.documentElement.clientWidth - 7.9 || a.bottom > innerHeight - 7.9 || a.top < axisEnd()) bad.push(`outside ${b.dataset.explain}`); const over = (c) => a.left < c.right - 0.5 && a.right > c.left + 0.5 && a.top < c.bottom - 0.5 && a.bottom > c.top + 0.5; if (over(c)) bad.push(`over ${b.dataset.explain}`); if (outline(b.dataset.explain).some((e) => over(e.getBoundingClientRect()))) bad.push(`over the job of ${b.dataset.explain}`); } return { n, none, bad, side }; });
    t(!r.bad.length && r.none === 0, `${width} x ${height}: ${r.n} boxes inside the window and beside their bars`, `${JSON.stringify(r.side)}, not shown ${r.none} ${r.bad}`);
  }]);
  await pool(jobs, ([name, options, work]) => B(name, options, work));
}

async function shapes() {
  const NAMES = ["auto", "waiting", "saysno", "held"];
  for (const [theme, forced] of [["light"], ["dark"], ["light", true], ["dark", true]]) for (const size of [16, 32]) {
    const page = await open("marks", `theme=${theme}`, { width: 800, forcedColors: forced ? "active" : "none", colorScheme: theme });
    await page.evaluate(([n, size]) => { document.documentElement.style.fontSize = `${size}px`; document.body.innerHTML = `<div id="z" style="display:flex;gap:16px;padding:16px;width:max-content;background:var(--paper);filter:grayscale(1)">${n.map((s) => Marks.mark(s, { alone: true })).join("")}</div>`; }, [NAMES, size]);
    const shots = []; for (const el of await page.locator("#z .mk-alone").all()) shots.push((await el.screenshot()).toString("base64"));
    const r = await page.evaluate(async (shots) => {
      const px = []; for (const s of shots) { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext("2d"); c.drawImage(i, 0, 0); const d = c.getImageData(0, 0, i.width, i.height).data; px.push(Array.from({ length: d.length / 4 }, (_, k) => d[k * 4])); }
      const ground = px[0][0], far = Math.max(...px.flat().map((v) => Math.abs(v - ground))), on = px.map((p) => p.map((v) => Math.abs(v - ground) / far)), w = Math.sqrt(px[0].length);
      const share = (p, f) => { const q = p.filter((_, k) => f(k % w)); return q.reduce((a, b) => a + b, 0) / q.length; };
      return { differ: on.slice(1).map((p) => p.filter((v, k) => Math.abs(v - on[0][k]) > 0.4).length / p.length), left: on.map((p) => share(p, (x) => x < w / 2)), right: on.map((p) => share(p, (x) => x >= w / 2)), tones: new Set(px[0]).size, w };
    }, shots);
    const pc = (v) => `${Math.round(v * 100)} %`;
    say(Math.min(...r.differ) > 0.25 && r.right[0] - r.left[0] > 0.2, `${size} px, grey, ${theme}${forced ? ", forced colours" : ""}: the half square differs from ? in ${pc(r.differ[0])}, the cross ${pc(r.differ[1])}, Held ${pc(r.differ[2])} of its pixels; inked left ${pc(r.left[0])}, right ${pc(r.right[0])} (Held ${pc(r.left[3])}, ${pc(r.right[3])}); tones in it ${r.tones}`);
    await page.context().close();
  }
  for (const theme of ["light", "dark"]) { // the pill of the approved drawing against ours
    const page = await open("marks", `theme=${theme}`, { width: 800 }), shot = async (html) => { await page.evaluate((h) => { document.body.innerHTML = `<div id="z" style="padding:12px;width:120px">${h}</div>`; }, html); return page.locator("#z").screenshot(); };
    const a = await shot('<span class="nyet"><span aria-hidden="true">?</span> Not yet</span>'), b = await shot(await page.evaluate(() => Marks.mark("waiting"))); say(a.equals(b), `Not yet is the approved pill, pixel for pixel, ${theme}`); await page.context().close();
  }
}

/** The examples in README.md, run one after another as they are written. */
async function readme() {
  const blocks = [...fs.readFileSync(path.join(import.meta.dirname, "README.md"), "utf8").matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]), node = blocks.filter((b) => b.startsWith("// node")), rest = blocks.filter((b) => !b.startsWith("// node"));
  const { page: make, timelineParts } = await import("./shell.mjs"), html = new Function("page", "timelineParts", `${node[0].replace(/^import .*$/m, "")}; return html;`)(make, timelineParts);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), page = await context.newPage(); page.on("pageerror", (e) => say(false, `README: ${e.message}`)); await page.setContent(html);
  const r = await page.evaluate((code) => new Function(`${code}\nreturn { still: Marks.explainWords(still).when, perl: Marks.explainWords(perl).when, dispute: Marks.explainWords(dispute).sure, counts: Marks.counts([p, p])[0].text, bars: root.querySelectorAll(".it.use").length, line: root.querySelectorAll(".years-line").length, strip: list.includes("strip") };`)(), rest.join("\n"));
  say(r.still === "2009 to 2018, or still going, from your time at Corrigan & Vale Print" && r.perl === "2010 or 2011 to 2012, from your time at Corrigan & Vale Print" && r.dispute === "Sources disagree: 2 say you used it there, 1 says no" && r.counts === "2 taken in automatically" && r.bars === 2 && r.line === 1 && r.strip, `the ${blocks.length} examples of README.md run and give what they say`); if (bad) lines.push(JSON.stringify(r)); await context.close();
}

const parts = { pictures, widths, behaviour, shapes, readme };
for (const [name, run] of Object.entries(parts)) if (!only || only === name) { lines.push(`\n${name}`); const from = lines.length; await run(); const mine = lines.splice(from).sort((a, b) => (name === "behaviour" || name === "shapes" ? 0 : a.localeCompare(b))); lines.push(...mine); }
await browser.close();
if (!lines.length) say(false, "nothing was checked");
console.log(lines.join("\n")); console.log(bad ? `\n${bad} to look at` : "\nall good");
process.exitCode = bad ? 1 : 0;
