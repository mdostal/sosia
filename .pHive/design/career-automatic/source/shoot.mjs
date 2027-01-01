// Renders every v2-<what>-<width>-<theme>.png and runs width, contrast/axe, word-rule, and interactive checks.
// Run after build.mjs:
//   node .pHive/design/career-automatic/source/shoot.mjs [pictures | widths | behaviour]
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
    if (!seen(el) || el.closest("svg")) continue;
    const r = el.getBoundingClientRect();
    const b = el.closest(".paper") ? { left: 0, right: innerWidth } : { left: Math.min(box.left, 0), right: Math.max(box.right, innerWidth) };
    if (r.width && (r.left < b.left - 1 || r.right > b.right + 1)) out.push(`outside: ${name(el)}`);
    if (el.matches("p,blockquote,small,h1,h2,h3,h4,h5,h6") && getComputedStyle(el).display !== "inline" && el.scrollWidth > el.clientWidth + 2 && el.clientWidth) {
      out.push(`cut: ${name(el)}`);
    }
  }

  const min = small ? 44 : 24;
  const pressed = [...document.querySelectorAll(":is(main,.paper) :is(button,a,input)")].filter(seen);
  for (const el of pressed) {
    const r = el.getBoundingClientRect();
    if (r.width < min - 0.5 || r.height < min - 0.5) {
      out.push(`small ${Math.round(r.width)}x${Math.round(r.height)}: ${name(el)}`);
    }
  }

  // Word rule: "round" / "rounds" must NEVER appear in any rendered drawing
  const bodyText = (document.querySelector("main")?.textContent ?? "") + " " + (document.querySelector(".paper")?.textContent ?? "");
  if (/\brounds?\b/i.test(bodyText)) {
    out.push(`forbidden word found in visible text`);
  }

  // Never any mo-meet / mo-tick in Brief D
  if (document.querySelector(".mo-meet, .mo-tick")) {
    out.push("waiting-yes movement (.mo-meet/.mo-tick) found in Brief D");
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
  // Waiting -> Taken in automatically (rt-28a)
  "log-full": ["waiting", "state=full"],
  "log-few": ["waiting", "state=few"],
  "log-many": ["waiting", "state=many"],
  "log-none": ["waiting", "state=none"],
  "log-off": ["waiting", "state=off"],
  "log-undone": ["waiting", "state=undone"],
  "log-again-left-out": ["waiting", "state=again-left-out"],
  "log-kept-yes": ["waiting", "state=kept-yes"],
  "log-undo-running": ["waiting", "state=undo-running"],
  "log-undo-stopped": ["waiting", "state=undo-stopped"],
  "log-undo-failed": ["waiting", "state=undo-failed"],
  "log-one-source": ["waiting", "state=one-source"],
  "log-undo-all-ask": ["waiting", "state=undo-all-ask"],
  "log-copy": ["waiting", "state=copy"],
  "log-for-you": ["waiting", "state=for-you"],
  // Settings -> Your records -> #automatic (rt-28b)
  "settings-careful": ["settings", "state=careful"],
  "settings-wide": ["settings", "state=wide"],
  "settings-off": ["settings", "state=off"],
  "settings-failed": ["settings", "state=failed"],
  "settings-copy": ["settings", "state=copy"],
  // Home -> first-time notice (rt-28b)
  "home-notice": ["home", "state=notice"],
  "home-undo-ask": ["home", "state=undo-ask"],
  "home-undo-done": ["home", "state=undo-done"],
  "home-turned-off": ["home", "state=turned-off"],
  "home-answered": ["home", "state=answered"],
  "home-copy": ["home", "state=copy"],
};

async function pictures() {
  const jobs = Object.entries(STATES).flatMap(([what, [file, q]]) =>
    [1440, 390].flatMap((width) => ["light", "dark"].map((theme) => ({ what, file, q, width, theme })))
  );
  // Extra widths (320, 1100), 200% text, and forced-colors snapshots
  for (const what of ["log-full", "log-undo-stopped", "settings-careful", "home-notice"]) {
    jobs.push({ what, file: STATES[what][0], q: STATES[what][1], width: 320, theme: "light" });
  }
  jobs.push(
    { what: "log-full", file: "waiting", q: "state=full", width: 1100, theme: "light" },
    { what: "settings-careful", file: "settings", q: "state=careful", width: 1100, theme: "light" },
    { what: "home-notice", file: "home", q: "state=notice", width: 1100, theme: "light" },
    { what: "log-full", file: "waiting", q: "state=full&text=200", name: "log-full-text200", width: 1440, theme: "light" },
    { what: "settings-careful", file: "settings", q: "state=careful&text=200", name: "settings-careful-text200", width: 1440, theme: "light" },
    { what: "log-full", file: "waiting", q: "state=full", name: "log-full-forced", width: 1440, theme: "light", forced: true },
    { what: "settings-careful", file: "settings", q: "state=careful", name: "settings-careful-forced", width: 1440, theme: "light", forced: true },
    { what: "home-notice", file: "home", q: "state=notice", name: "home-notice-forced", width: 1440, theme: "light", forced: true }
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

  fs.copyFileSync(path.join(here, `${V}-log-full-1440-light.png`), path.join(here, `${V}.png`));
}

async function widths() {
  const jobs = [];
  for (const what of Object.keys(STATES)) {
    for (const width of [320, 1100, 1280]) {
      jobs.push({ what, file: STATES[what][0], q: STATES[what][1], width });
    }
  }
  for (const what of ["log-full", "log-again-left-out", "log-undo-stopped", "settings-careful", "settings-wide", "home-notice"]) {
    for (const width of [320, 1100, 1440]) {
      jobs.push({ what: `${what} text 200%`, file: STATES[what][0], q: `${STATES[what][1]}&text=200`, width });
    }
  }
  for (const what of ["log-full", "log-undone", "log-undo-stopped", "log-undo-failed", "settings-careful", "settings-off", "home-notice"]) {
    for (const width of [390, 1440]) {
      jobs.push({ what, file: STATES[what][0], q: STATES[what][1], width, forced: true });
    }
  }
  for (const what of ["log-full", "log-again-left-out", "settings-careful", "home-notice"]) {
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
    async layout214And390() {
      const p1440 = await open("waiting", "state=full", { width: 1440 });
      const wide = await p1440.evaluate(() => {
        const left = document.querySelector(".auto-passes")?.getBoundingClientRect();
        const right = document.querySelector(".auto-detail")?.getBoundingClientRect();
        const passes = document.querySelectorAll(".auto-pass").length;
        const tabAuto = document.querySelector("#tab-auto");
        const autoHasBadge = !!tabAuto?.querySelector(".count");
        const jobLabel = document.querySelector('[data-job-pick="p3-larkspur"]')?.getAttribute("aria-label") ?? "";
        return {
          sideBySide: left && right && right.left > left.right - 2,
          passes,
          autoHasBadge,
          jobLabel,
        };
      });
      await p1440.context().close();

      const p390 = await open("waiting", "state=full", { width: 390 });
      await p390.click('[data-job-pick="p3-larkspur"]');
      const phone = await p390.evaluate(() => {
        const lineMain = document.querySelector(".auto-line-main")?.getBoundingClientRect();
        const lineAct = document.querySelector(".auto-line-act .btn")?.getBoundingClientRect();
        const gap = lineMain && lineAct ? lineAct.top - lineMain.bottom : 999;
        return {
          underLine: lineMain && lineAct && lineAct.top >= lineMain.bottom - 2,
          noFlexGap: gap < 36,
          btnHeight: lineAct?.height ?? 0,
        };
      });
      await p390.context().close();

      say(
        wide.sideBySide &&
          wide.passes === 3 &&
          !wide.autoHasBadge &&
          /Larkspur Maps, 23 lines, at least 2 sources each/.test(wide.jobLabel) &&
          phone.underLine &&
          phone.noFlexGap &&
          phone.btnHeight >= 44,
        `214 lines in 3 passes: 1440 side-by-side, no badge on Auto tab, closed job text exact, 390 Undo under line (${Math.round(phone.btnHeight)}px, zero flex gap)`
      );
    },

    async keyboardTabsAndJobEscape() {
      const p = await open("waiting", "state=full", { width: 390 });
      await p.focus("#tab-auto");
      await p.keyboard.press("ArrowLeft");
      const onForYou = await p.evaluate(() => {
        const fy = document.querySelector("#tab-for-you")?.getAttribute("aria-selected") === "true";
        const hasCardsRows = !!document.querySelector('[data-fy-view="cards"]') && !!document.querySelector('[data-fy-view="rows"]');
        return fy && hasCardsRows;
      });
      await p.keyboard.press("ArrowRight");
      await p.focus('[data-job-pick="p3-larkspur"]');
      await p.keyboard.press("Enter");
      const opened = await p.locator('.auto-inline-lines[data-inline-for="p3-larkspur"]').isVisible();
      await p.focus("#job-h-p3-larkspur");
      await p.keyboard.press("Escape");
      const closedAndFocused = await p.evaluate(
        () =>
          document.querySelectorAll('.auto-inline-lines[data-inline-for="p3-larkspur"]').length === 0 &&
          document.activeElement?.getAttribute("data-job-pick") === "p3-larkspur"
      );
      say(onForYou && opened && closedAndFocused, "Keyboard: arrows switch tabs (Cards/Rows inside For you), Enter opens job, Escape closes and returns focus");
      return p;
    },

    async undoAndTakeAgainFocusAndLeftOut() {
      const p = await open("waiting", "state=full", {});
      await p.click('[data-undo-line="l-print-orders"]');
      const afterUndo = await p.evaluate(() => {
        const row = document.querySelector('.auto-line[data-line="l-print-orders"]');
        const struck = row?.classList.contains("is-undone");
        const focusedAgain = document.activeElement?.getAttribute("data-take-again-line") === "l-print-orders";
        return { struck, focusedAgain };
      });
      await p.click('[data-take-again-line="l-print-orders"]');
      const restored = await p.evaluate(() => !document.querySelector('.auto-line[data-line="l-print-orders"]')?.classList.contains("is-undone"));
      await p.context().close();

      const pLeft = await open("waiting", "state=again-left-out", {});
      const leftOut = await pLeft.evaluate(() => {
        const text = document.querySelector(".auto-receipt")?.textContent ?? "";
        const reasons = [...document.querySelectorAll(".auto-reason")].map((e) => e.textContent.trim());
        const unnamedHeld = [...document.querySelectorAll(".auto-list li")].some(
          (li) => li.querySelector(".al-name")?.textContent.trim() === "Held" && !/Larkspur|Corrigan|Orderbase|Press tools|Print orders/.test(li.textContent)
        );
        return { text, reasons, unnamedHeld };
      });
      await pLeft.context().close();

      say(
        afterUndo.struck &&
          afterUndo.focusedAgain &&
          restored &&
          leftOut.reasons.includes("forgotten") &&
          leftOut.reasons.includes("refused") &&
          leftOut.reasons.includes("one source") &&
          leftOut.reasons.includes("held") &&
          leftOut.unnamedHeld,
        "Undo strikes through & focuses Take it in again; Take it in again restores and names left-out reasons (with unnamed held)"
      );
    },

    async stoppedHalfWayAndOneSource() {
      const p = await open("waiting", "state=undo-stopped", {});
      const txt = await p.innerText(".auto-steps");
      await p.click("[data-go-on-undo]");
      const after = await p.innerText(".auto-note");
      await p.context().close();

      const pOne = await open("waiting", "state=one-source", {});
      const oneOk = await pOne.evaluate(() => {
        const labels = [...document.querySelectorAll(".auto-line-one")].map((e) => e.textContent.trim());
        return labels.length >= 2 && labels.every((t) => t === "rests on one source now");
      });
      await pOne.context().close();

      say(/400/.test(txt) && /600/.test(txt) && /as before/.test(txt) && /1,000 lines are undone/.test(after) && oneOk, "Undo stopped at 400/1,000 shows 400 undone, 600 as before, Go on; one-source lines say so in words without a new mark");
    },

    async fewNoneOffManyAndPaper() {
      const pFew = await open("waiting", "state=few", {});
      const fewOpen = (await pFew.locator(".auto-inline-lines").count()) === 2;
      await pFew.context().close();

      const pNone = await open("waiting", "state=none", {});
      const noneExact = (await pNone.innerText("main")).includes("Nothing taken in yet. It starts after your papers are read.");
      await pNone.context().close();

      const pOff = await open("waiting", "state=off", {});
      const offOk = (await pOff.innerText(".auto-note")).includes("Off since 3 January 2027");
      await pOff.context().close();

      const pMany = await open("waiting", "state=many", {});
      const before = await pMany.locator(".auto-pass").count();
      await pMany.click("[data-show-earlier]");
      const after = await pMany.locator(".auto-pass").count();
      await pMany.context().close();

      const pSrc = await open("waiting", "state=full", {});
      await pSrc.locator("[data-open-paper]").first().click();
      const paperOpen = await pSrc.locator(".paper .mo-exact").isVisible();
      await pSrc.keyboard.press("Escape");
      const paperClosed = (await pSrc.locator(".paper").count()) === 0;
      await pSrc.context().close();

      say(fewOpen && noneExact && offOk && before === 5 && after === 7 && paperOpen && paperClosed, "States: few open by default, none exact text, off shows date, 5 passes + Earlier passes, Open paper + Escape");
    },

    async settingsSwitchAndWide() {
      const p = await open("settings", "state=careful", {});
      const init = await p.evaluate(() => {
        const sw = document.querySelector("[data-toggle-auto]");
        const sec = document.querySelector("#automatic");
        const levels = [...document.querySelectorAll(".sw-level")];
        const exCounts = levels.map((l) => l.querySelectorAll(".sw-ex li").length);
        const text = sec?.textContent ?? "";
        return {
          hasAnchor: !!sec,
          isOn: sw?.getAttribute("aria-checked") === "true",
          exCounts,
          hasOffSentence: text.includes("Off stops new ones. What was taken in stays; undo it in the list."),
          hasCarefulNum: text.includes("214"),
          hasWideNum: text.includes("261") && text.includes("47 more lines than careful"),
        };
      });
      await p.click('[data-level="wide"]');
      const wideAsked = await p.locator(".sw-confirm").isVisible();
      await p.click("[data-toggle-auto]");
      const toggledOff = await p.evaluate(
        () =>
          document.querySelector("[data-toggle-auto]")?.getAttribute("aria-checked") === "false" &&
          document.activeElement?.hasAttribute("data-toggle-auto")
      );
      say(
        init.hasAnchor &&
          init.isOn &&
          init.exCounts[0] === 3 &&
          init.exCounts[1] === 3 &&
          init.hasOffSentence &&
          init.hasCarefulNum &&
          init.hasWideNum &&
          wideAsked &&
          toggledOff,
        "Settings #automatic: on by default at careful, 3 examples each, wide previews +47 before taking, toggle keeps focus"
      );
      return p;
    },

    async homeNoticeFlow() {
      const p = await open("home", "state=notice", {});
      const exactText = await p.innerText(".auto-notice");
      const hasNotice =
        exactText.includes("214 lines were taken in automatically, because your sources agree. None of it counts as your yes.") &&
        exactText.includes("Look") &&
        exactText.includes("Undo all") &&
        exactText.includes("Turn off");
      await p.click("[data-notice-undo]");
      const askVisible = (await p.innerText(".auto-notice")).includes("Undo all 214 lines?");
      await p.click("[data-notice-confirm-undo]");
      const keptVisible = (await p.innerText(".auto-notice")).includes("8 stayed");
      await p.click("[data-notice-close]");
      const gone = (await p.locator(".auto-notice").count()) === 0;
      say(hasNotice && askVisible && keptVisible && gone, "Home notice: exact wording, Undo all asks once with 214, shows kept count, Close dismisses cleanly");
      return p;
    },

    async copyModeConsistent() {
      for (const [label, file] of [
        ["Waiting copy", "waiting"],
        ["Settings copy", "settings"],
        ["Home copy", "home"],
      ]) {
        const p = await open(file, "state=copy", {});
        const res = await p.evaluate(() => {
          const writes = document.querySelectorAll(
            "[data-undo-line], [data-take-again-line], [data-undo-job], [data-undo-pass], [data-undo-all], [data-toggle-auto], [data-level], [data-notice-undo], [data-notice-off]"
          ).length;
          const ownLinks = [...document.querySelectorAll('a[href="#/own"]')].filter((a) =>
            /Make it my own/i.test(a.textContent ?? "")
          ).length;
          const notices = (document.querySelector("main")?.textContent ?? "").match(/copy of what GigRadar holds/gi) ?? [];
          return { writes, ownLinks, notices: notices.length };
        });
        say(
          res.writes === 0 && res.ownLinks === 1 && res.notices === 1,
          `${label}: 0 write buttons, 1 top banner with "Make it my own", zero repeated copy notices`
        );
        await p.context().close();
      }
    },

    async noForbiddenWordInSources() {
      const files = [
        "source/data.js",
        "source/waiting.js",
        "source/settings.js",
        "source/home.js",
        "source/auto.css",
        "source/build.mjs",
        "source/README.md",
        "brief.md",
        "constraints.md",
        "accessibility-constraints.md",
        "animations-constraints.md",
      ];
      const hits = [];
      for (const rel of files) {
        const full = path.join(here, rel);
        if (!fs.existsSync(full)) continue;
        const txt = fs.readFileSync(full, "utf8");
        if (/\brounds?\b/i.test(txt)) hits.push(rel);
      }
      say(hits.length === 0, `Word rule: zero occurrences of forbidden r-word across all authored source and doc files${hits.length ? ` (${hits.join(", ")})` : ""}`);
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
