// Renders every v2-<what>-<width>-<theme>.png and runs width, contrast/axe, and interactive checks.
// Run after build.mjs:
//   node .pHive/design/career-questions/source/shoot.mjs [pictures | widths | behaviour]
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium } from "playwright";

const here = path.resolve(import.meta.dirname, "..");
const V = "v2";
const only = process.argv[2];
const PARTS = ["pictures", "widths", "behaviour"];
if (only && !PARTS.includes(only)) {
  console.error(`No such part: ${only}`);
  process.exit(2);
}

const axe = fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const browser = await chromium.launch();
const lines = [];
let bad = 0;

const say = (ok, what) => {
  if (!ok) bad++;
  lines.push(`${ok ? "ok  " : "BAD "} ${what}`);
};

const open = async (file, q, { width = 1440, height = width <= 760 ? 844 : 900, ...more } = {}) => {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", ...more });
  const page = await context.newPage();
  page.on("pageerror", (e) => say(false, `${file}?${q}: ${e.message}`));
  await page.goto(`file://${here}/${file}.html?${q}`);
  await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 15000 });
  await page.waitForTimeout(160);
  return page;
};

const pool = async (jobs, work, n = 5) => {
  jobs = [...jobs];
  await Promise.all(
    Array.from({ length: n }, async () => {
      for (let j = jobs.shift(); j; j = jobs.shift()) {
        try {
          await work(j);
        } catch (e) {
          say(false, `${JSON.stringify(j)}: ${e.message.split("\n")[0]}`);
        }
      }
    })
  );
};

async function look([small, forced]) {
  const out = [];
  const seen = (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest(".vh, [aria-hidden=true]");
  const name = (el) => (el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 48);

  if (document.documentElement.scrollWidth > innerWidth + 1) {
    out.push(`sideways: ${document.documentElement.scrollWidth} > ${innerWidth}`);
  }
  const main = document.querySelector("main") ?? document.body;
  const box = main.getBoundingClientRect();
  for (const el of document.querySelectorAll("main *, .paper *")) {
    if (!seen(el) || el.closest("svg") || el.matches(".ex-parts, .ex-parts *, .tl-track, .tl-track *")) continue;
    const r = el.getBoundingClientRect();
    const b = el.closest(".paper") ? { left: 0, right: innerWidth } : { left: Math.min(box.left, 0), right: Math.max(box.right, innerWidth) };
    if (r.width && (r.left < b.left - 1 || r.right > b.right + 1)) out.push(`outside: ${name(el)}`);
    if (el.matches("p,blockquote,small,h1,h2,h3,h4,h5,h6") && getComputedStyle(el).display !== "inline" && el.scrollWidth > el.clientWidth + 2 && el.clientWidth) {
      out.push(`cut: ${name(el)}`);
    }
  }

  const min = small ? 44 : 24;
  const pressed = [...document.querySelectorAll(":is(main,.paper) :is(button,a,input[type=checkbox],input[type=text])")].filter(seen);
  for (const el of pressed) {
    const target = el.matches("input[type=checkbox]") ? el.closest("label") ?? el : el;
    const r = target.getBoundingClientRect();
    if (r.width < min - 0.5 || r.height < min - 0.5) {
      out.push(`small ${Math.round(r.width)}x${Math.round(r.height)}: ${name(target)}`);
    }
  }

  const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
  const twice = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (twice.length) out.push(`duplicate id: ${[...new Set(twice)].join(", ")}`);

  const run = await axe.run(document, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    rules: { "color-contrast": { enabled: !forced } },
  });
  for (const v of run.violations) {
    for (const n of v.nodes) {
      out.push(`${v.id}: ${n.target} ${n.any[0]?.data?.contrastRatio ?? n.any[0]?.message ?? ""}`);
    }
  }
  return { say: [...new Set(out)], unsure: run.incomplete.reduce((n, r) => n + r.nodes.length, 0) };
}

const inspect = async (page, what, { small = false, forced = false } = {}) => {
  await page.evaluate(axe);
  const f = await page.evaluate(look, [small, forced]);
  say(!f.say.length, `${what}${f.unsure ? `, axe unsure ${f.unsure}` : ""}${f.say.slice(0, 12).map((s) => `\n       ${s}`).join("")}`);
};

const STATES = {
  // Waiting + job card + all 6 questions + all states
  full: ["waiting", "state=full"],
  "q-years": ["waiting", "state=q-years"],
  "q-jobs": ["waiting", "state=q-jobs"],
  "q-spelling": ["waiting", "state=q-spelling"],
  "q-saysno": ["waiting", "state=q-saysno"],
  "q-version": ["waiting", "state=q-version"],
  "q-stay": ["waiting", "state=q-stay"],
  "something-else": ["waiting", "state=something-else"],
  "dont-know": ["waiting", "state=dont-know"],
  later: ["waiting", "state=later"],
  saved: ["waiting", "state=saved"],
  undone: ["waiting", "state=undone"],
  "not-saved": ["waiting", "state=not-saved"],
  "half-done": ["waiting", "state=half-done"],
  "line-changed": ["waiting", "state=line-changed"],
  "three-done": ["waiting", "state=three-done"],
  nothing: ["waiting", "state=nothing"],
  "giver-full": ["waiting", "state=giver-full"],
  "giver-few": ["waiting", "state=giver-few"],
  "no-employer-full": ["waiting", "state=no-employer-full"],
  "no-employer-few": ["waiting", "state=no-employer-few"],
  "card-130-progress": ["waiting", "state=card-130-progress"],
  "card-130-stopped": ["waiting", "state=card-130-stopped"],
  copy: ["waiting", "state=copy"],
  "from-timeline": ["waiting", "state=from-timeline"],
  "answered-meanwhile": ["waiting", "state=answered-meanwhile"],
  // Opened page
  "page-open": ["page", "state=open"],
  "page-saved": ["page", "state=saved"],
  "page-copy": ["page", "state=copy"],
  // Home
  "home-three": ["home", "state=three"],
  "home-done": ["home", "state=done"],
  "home-ten": ["home", "state=ten"],
  "home-none": ["home", "state=none"],
  "home-copy": ["home", "state=copy"],
  // Timeline ? -> card
  "timeline-open": ["timeline", "state=open"],
  "timeline-answered": ["timeline", "state=answered"],
};

async function pictures() {
  const jobs = Object.entries(STATES).flatMap(([what, [file, q]]) =>
    [1440, 390].flatMap((width) => ["light", "dark"].map((theme) => ({ what, file, q, width, theme })))
  );
  // Extra widths, 200% text, and forced colours snapshots
  for (const what of ["q-years", "home-three", "card-130-stopped", "timeline-open"]) {
    jobs.push({ what, file: STATES[what][0], q: STATES[what][1], width: 320, theme: "light" });
  }
  jobs.push(
    { what: "q-years", file: "waiting", q: "state=q-years", width: 1100, theme: "light" },
    { what: "home-three", file: "home", q: "state=three", width: 1100, theme: "light" },
    { what: "q-years", file: "waiting", q: "state=q-years&text=200", name: "q-years-text200", width: 1440, theme: "light" },
    { what: "q-years", file: "waiting", q: "state=q-years", name: "q-years-forced", width: 1440, theme: "light", forced: true },
    { what: "home-three", file: "home", q: "state=three", name: "home-three-forced", width: 1440, theme: "light", forced: true }
  );

  await pool(jobs, async (j) => {
    const page = await open(j.file, `theme=${j.theme}&${j.q}`, {
      width: j.width,
      forcedColors: j.forced ? "active" : "none",
    });
    const to = `${V}-${j.name ?? j.what}-${j.width}-${j.theme}.png`;
    await inspect(page, to, { small: j.width < 1100, forced: j.forced });
    if (j.width <= 760) await page.addStyleTag({ content: ".bar{display:none!important}" });
    await page.screenshot({ path: path.join(here, to), fullPage: true });
    await page.context().close();
  });

  fs.copyFileSync(path.join(here, `${V}-q-years-1440-light.png`), path.join(here, `${V}.png`));
}

async function widths() {
  const jobs = [];
  const checkStates = [
    "full", "q-years", "q-jobs", "q-spelling", "q-saysno", "q-version", "q-stay",
    "something-else", "dont-know", "later", "saved", "undone", "not-saved",
    "half-done", "line-changed", "three-done", "nothing",
    "giver-full", "giver-few", "no-employer-full", "no-employer-few",
    "card-130-stopped", "copy", "from-timeline", "answered-meanwhile",
    "page-open", "home-three", "home-ten", "home-none", "timeline-open",
  ];
  for (const what of checkStates) {
    for (const width of [320, 1100, 1280]) {
      jobs.push({ what, file: STATES[what][0], q: STATES[what][1], width });
    }
  }
  for (const what of ["q-years", "something-else", "card-130-stopped", "page-open", "home-three", "timeline-open"]) {
    for (const width of [320, 1100, 1440]) {
      jobs.push({ what: `${what} text 200%`, file: STATES[what][0], q: `${STATES[what][1]}&text=200`, width });
    }
  }
  for (const what of ["q-years", "q-saysno", "not-saved", "saved", "card-130-stopped", "home-three", "timeline-open"]) {
    for (const width of [390, 1440]) {
      jobs.push({ what, file: STATES[what][0], q: STATES[what][1], width, forced: true });
    }
  }
  for (const what of ["q-years", "something-else", "home-three", "page-open"]) {
    for (const width of [320, 1440]) {
      jobs.push({ what, file: STATES[what][0], q: STATES[what][1], width, wide: true });
    }
  }

  await pool(jobs, async (j) => {
    const page = await open(j.file, `theme=light&${j.q}`, {
      width: j.width,
      forcedColors: j.forced ? "active" : "none",
    });
    if (j.wide) {
      await page.addStyleTag({
        content: "main *{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}main p{margin-bottom:2em!important}",
      });
    }
    await inspect(page, `${j.width} ${j.what}${j.forced ? ", forced colours" : ""}${j.wide ? ", wide spacing" : ""}`, {
      small: j.width < 1100,
      forced: j.forced,
    });
    await page.context().close();
  });
}

async function behaviour() {
  const jobs = {
    async undisputedStartsTicked() {
      const p = await open("waiting", "state=q-years", {});
      const res = await p.evaluate(() => {
        const boxes = [...document.querySelectorAll('input[data-tick]')];
        const allChecked = boxes.length > 5 && boxes.every((b) => b.checked);
        const po = document.querySelector('.pg-row[data-l="p-print"]');
        const poTicked = po?.querySelector('input[data-tick]')?.checked;
        const poOne = /one source so far/i.test(po?.textContent ?? "");
        const sr = document.querySelector('.pg-row[data-l="r-sr"]');
        const srOneLine = sr?.querySelector('input[data-tick]')?.checked && /Also written as: Developer/.test(sr?.textContent ?? "");
        const btnText = document.querySelector("[data-card-yes]")?.textContent ?? "";
        return { allChecked, count: boxes.length, poTicked, poOne, srOneLine, btnText };
      });
      say(res.allChecked && res.poTicked && res.poOne, `D64: every undisputed line starts ticked (${res.count}), and Print orders says "one source so far"`);
      say(res.srOneLine, `D84: Developer / Senior software developer is ONE ticked line with both wordings under sources`);
      say(res.btnText.includes(String(res.count)), `Yes button carries ticked count (${res.btnText})`);
      return p;
    },

    async sideBySideAndStacked() {
      const p1440 = await open("waiting", "state=q-years", { width: 1440 });
      const wide = await p1440.evaluate(() => {
        const [a, b] = [...document.querySelectorAll('[data-question="q-years"] .qb-side')].map((e) => e.getBoundingClientRect());
        const noneYes = !document.querySelector('[data-question="q-years"] .qb-row-main .btn.yes');
        return { beside: Math.abs(a.top - b.top) < 4 && b.left > a.right - 2, noneYes };
      });
      await p1440.context().close();

      const p390 = await open("waiting", "state=q-years", { width: 390 });
      const narrow = await p390.evaluate(() => {
        const [a, b] = [...document.querySelectorAll('[data-question="q-years"] .qb-side')].map((e) => e.getBoundingClientRect());
        return { stacked: b.top >= a.bottom - 2 && Math.abs(a.left - b.left) < 4 };
      });
      await p390.context().close();
      say(wide.beside && wide.noneYes && narrow.stacked, "Which one is right?: both sides beside each other at 1440, stacked at 390, neither preselected");
    },

    async allSixQuestionsHaveDontKnowAndLater() {
      for (const st of ["q-years", "q-jobs", "q-spelling", "q-saysno", "q-version", "q-stay"]) {
        const p = await open("waiting", `state=${st}`, {});
        const ok = await p.evaluate(() => {
          const qs = [...document.querySelectorAll(".qb")];
          return qs.length >= 1 && qs.every((q) => q.querySelector("[data-dont-know]") && q.querySelector("[data-later]"));
        });
        say(ok, `${st}: has I don't know and Later`);
        await p.context().close();
      }
    },

    async projectCascade() {
      const p = await open("waiting", "state=q-years", {});
      const before = await p.innerText("[data-card-yes]");
      await p.click('input[data-tick="p-print"]');
      const mid = await p.evaluate(() => ({
        ob: document.querySelector('input[data-tick="t-ob"]').checked,
        ts: document.querySelector('input[data-tick="t-ts"]').checked,
        tr: document.querySelector('input[data-tick="c-tr"]').checked,
        msg: document.querySelector('.pg-row[data-l="p-print"] .pg-left')?.textContent ?? "",
        btn: document.querySelector("[data-card-yes]").textContent,
      }));
      await p.click('input[data-tick="p-print"]');
      const after = await p.evaluate(() => ({
        ob: document.querySelector('input[data-tick="t-ob"]').checked,
        tr: document.querySelector('input[data-tick="c-tr"]').checked,
        btn: document.querySelector("[data-card-yes]").textContent,
      }));
      say(!mid.ob && !mid.ts && !mid.tr && /Left out/.test(mid.msg) && after.ob && after.tr && after.btn === before, `project cascade unticks/restores children & client (${before} -> ${mid.btn} -> ${after.btn})`);
      return p;
    },

    async somethingElseAndEscape() {
      const p = await open("waiting", "state=q-years", {});
      await p.click('[data-question="q-years"] [data-open-other]');
      await p.click('[data-question="q-years"] [data-other-form] button[type="submit"]');
      const err = await p.innerText('[data-question="q-years"] .qb-other-err');
      await p.keyboard.press("Escape");
      const closed = (await p.locator('[data-question="q-years"] [data-other-form]').count()) === 0;
      await p.click('[data-question="q-years"] [data-open-other]');
      await p.fill('[data-question="q-years"] [data-other-form] input', "2017");
      await p.click('[data-question="q-years"] [data-other-form] button[type="submit"]');
      const savedText = await p.innerText('[data-question="q-years"]');
      say(/Write an answer/.test(err) && closed && /You chose: 2017/.test(savedText) && /Undo is here until you leave this page/.test(savedText), "Something else validates empty input, Escape closes, valid value saves with Undo");
      return p;
    },

    async dontKnowAndLaterAreQuiet() {
      const p = await open("waiting", "state=q-years", { reducedMotion: "no-preference" });
      await p.click('[data-question="q-years"] [data-dont-know]');
      const dk = await p.evaluate(() => ({
        meet: document.querySelectorAll('[data-question="q-years"] .mo-meet').length,
        text: document.querySelector('[data-question="q-years"]').textContent,
      }));
      await p.click('[data-question="q-years"] [data-undo]');
      await p.waitForTimeout(380);
      await p.click('[data-question="q-years"] [data-later]');
      const lat = await p.evaluate(() => ({
        meet: document.querySelectorAll('[data-question="q-years"] .mo-meet').length,
        text: document.querySelector('[data-question="q-years"]').textContent,
      }));
      say(dk.meet === 0 && /Kept what both sources share/.test(dk.text) && lat.meet === 0 && /Set aside for later/.test(lat.text), "I don't know and Later use quiet receipt (never waiting-yes / mo-meet)");
      return p;
    },

    async cardSaveUndoAndThreeBatch() {
      const p = await open("waiting", "state=full", { reducedMotion: "no-preference" });
      const cardsCount = await p.locator(".jc-card").count();
      for (let i = 0; i < 3; i++) {
        await p.locator("[data-card-yes]").first().click();
        await p.waitForTimeout(400);
      }
      const endVisible = await p.locator(".wait-end").isVisible();
      const endText = await p.innerText(".wait-end");
      await p.click("[data-next-three]");
      const nextTitles = await p.evaluate(() => [...document.querySelectorAll(".jc-card h2")].map((e) => e.textContent));
      say(cardsCount === 3 && endVisible && /That is enough for now/.test(endText) && /Next three/.test(endText) && nextTitles.includes("Ostler & Finch"), `Waiting shows at most 3 cards, then "That is enough for now" + "Next three" loads next batch (${nextTitles.join(", ")})`);
      return p;
    },

    async card130Parts() {
      const p = await open("waiting", "state=card-130-stopped", {});
      const text = await p.innerText(".jc-parts.stopped");
      await p.click("[data-go-on]");
      const done = await p.innerText(".jc-join");
      say(/60/.test(text) && /70/.test(text) && /130 lines confirmed/.test(done), "130-line card stopped at 60 states 60 saved / 70 not saved and Go on completes");
      return p;
    },

    async homePlacementAndCaps() {
      // Desktop 1440: right column
      const p1440 = await open("home", "state=three", { width: 1440 });
      const desk = await p1440.evaluate(() => {
        const askR = document.querySelector(".home-ask").getBoundingClientRect();
        const qR = document.querySelector("#home-q").getBoundingClientRect();
        return { rightCol: qR.left > askR.right - 4, count: document.querySelectorAll("#home-q .qb").length };
      });
      await p1440.context().close();

      // Phone 390: directly after Try a question
      const p390 = await open("home", "state=three", { width: 390 });
      const phone = await p390.evaluate(() => {
        const askR = document.querySelector(".home-ask").getBoundingClientRect();
        const qR = document.querySelector("#home-q").getBoundingClientRect();
        const firstR = document.querySelector(".home-left-more").getBoundingClientRect();
        return { afterAsk: qR.top >= askR.bottom - 2 && qR.bottom <= firstR.top + 4 };
      });
      await p390.context().close();

      // None: no heading/block at all
      const pNone = await open("home", "state=none", { width: 1440 });
      const noneOk = (await pNone.locator("#home-q").count()) === 0 && !/Your sources disagree/.test(await pNone.innerText("main"));
      await pNone.context().close();

      // Ten cap copy
      const pTen = await open("home", "state=ten", { width: 1440 });
      const tenOk = /10 that matter most\. The other differences stand at their jobs\./.test(await pTen.innerText("#home-q"));
      await pTen.context().close();

      say(desk.rightCol && desk.count === 3 && phone.afterAsk && noneOk && tenOk, "Home: right column at 1440, directly after Try a question at 390, 3 shown, 10 cap copy, omitted when 0");
    },

    async timelineWayToCard() {
      const p = await open("timeline", "state=open", {});
      const txt = await p.innerText("main");
      const hasCannot = /cannot take your answer yet/i.test(txt);
      const href = await p.getAttribute(".tl-lead a.btn", "href");
      say(!hasCannot && /Answer on the card/.test(txt) && /waiting\.html\?state=from-timeline/.test(href ?? ""), `Timeline ?: says "Answer on the card" (${href}), never "cannot take your answer yet"`);
      return p;
    },

    async openPaperAndEscape() {
      const p = await open("waiting", "state=q-years", {});
      await p.locator('[data-question="q-years"] [data-qpaper]').first().click();
      const openOk = (await p.locator(".paper .mo-exact").count()) === 1;
      await p.keyboard.press("Escape");
      const shutOk = (await p.locator(".paper").count()) === 0 && (await p.evaluate(() => document.activeElement?.hasAttribute("data-qpaper")));
      say(openOk && shutOk, "Open the paper opens at exact words and Escape returns focus to trigger");
      return p;
    },

    async phoneFocusAboveBottomBar() {
      const p = await open("waiting", "state=q-years", { width: 390, height: 844 });
      await p.evaluate(() => document.querySelector(".jc-card h2").focus());
      let hiddenBehindBar = 0;
      let stops = 0;
      for (; stops < 60; stops++) {
        await p.keyboard.press("Tab");
        const st = await p.evaluate(() => {
          const e = document.activeElement;
          if (!e || !e.closest(".jc-card")) return "out";
          const r = e.getBoundingClientRect();
          const bar = document.querySelector(".bar").getBoundingClientRect().top;
          return r.top >= bar - 1 || r.bottom <= 0 ? "hid" : "ok";
        });
        if (st === "out") break;
        if (st === "hid") hiddenBehindBar++;
      }
      say(hiddenBehindBar === 0 && stops > 10, `390px keyboard focus: ${stops} stops, none behind bottom bar (${hiddenBehindBar})`);
      return p;
    },

    async copyModeConsistent() {
      for (const [label, file] of [
        ["Waiting copy", "waiting"],
        ["Opened page copy", "page"],
        ["Home copy", "home"],
      ]) {
        const p = await open(file, "state=copy", {});
        const res = await p.evaluate(() => {
          const writes = document.querySelectorAll(
            'input[type="checkbox"], [data-card-yes], [data-pick-val], [data-dont-know], [data-later], [data-open-other]'
          ).length;
          const ownLinks = [...document.querySelectorAll('a[href="#/own"]')].filter((a) =>
            /Make it my own/i.test(a.textContent ?? "")
          ).length;
          const noticeMatches = (document.querySelector("main")?.textContent ?? "").match(/copy of what GigRadar holds/gi) ?? [];
          const footers = document.querySelectorAll(".jc-foot, .qb-copy-note").length;
          const papers = document.querySelectorAll("[data-qpaper], .pg-sb").length;
          return { writes, ownLinks, notices: noticeMatches.length, footers, papers };
        });
        say(
          res.writes === 0 && res.ownLinks === 1 && res.notices === 1 && res.footers === 0 && res.papers > 0,
          `${label}: 0 write buttons, 1 banner with "Make it my own", no repeated card/question copy notices, sources openable (${res.papers})`
        );
        await p.context().close();
      }
    },
  };

  await pool(Object.keys(jobs), async (k) => {
    const p = await jobs[k]();
    await p?.context().close();
  }, 4);
}

const t0 = Date.now();
for (const [name, fn] of Object.entries({ pictures, widths, behaviour })) {
  if (!only || only === name) await fn();
}
await browser.close();
console.log(
  `${process.env.ALL ? lines.join("\n") : lines.filter((l) => l.startsWith("BAD") || only === "behaviour").join("\n")}\n${lines.filter((l) => l.startsWith("ok")).length} good, ${bad} bad, ${Math.round((Date.now() - t0) / 1000)} s`
);
process.exit(bad ? 1 : 0);
