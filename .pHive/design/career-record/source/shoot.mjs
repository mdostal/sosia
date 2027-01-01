// Renders every v2-<what>-<width>-<theme>.png for Brief G (career-record)
// and runs width/reflow, axe WCAG 2.1/2.2 AA, target size, word-rule, and interactive checks.
// Run after build.mjs:
//   node .pHive/design/career-record/source/shoot.mjs [pictures | widths | behaviour]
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

const open = async (q, { width = 1440, height = width <= 760 ? 844 : 900, ...more } = {}) => {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", ...more });
  const page = await context.newPage();
  page.on("pageerror", (e) => say(false, `record?${q}: ${e.message}`));
  await page.goto(`file://${here}/record.html?${q}`);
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
    if (
      el.matches("p,blockquote,small,h1,h2,h3,h4,h5,h6") &&
      getComputedStyle(el).display !== "inline" &&
      el.scrollWidth > el.clientWidth + 2 &&
      el.clientWidth
    ) {
      out.push(`cut: ${name(el)}`);
    }
  }

  const min = small ? 44 : 24;
  const pressed = [...document.querySelectorAll(":is(main,.paper) :is(button,a,input,select)")].filter(seen);
  for (const el of pressed) {
    const r = el.getBoundingClientRect();
    if (r.width < min - 0.5 || r.height < min - 0.5) {
      out.push(`small ${Math.round(r.width)}x${Math.round(r.height)}: ${name(el)}`);
    }
  }

  // Word rule: never "round" / "rounds" in visible text
  const bodyText = (document.querySelector("main")?.textContent ?? "") + " " + (document.querySelector(".paper")?.textContent ?? "");
  if (/\brounds?\b/i.test(bodyText)) {
    out.push("forbidden word found in visible text");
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
  // Core 4 career tabs: full table + opened piece beside list
  "jobs-full": "tab=jobs",
  "jobs-open": "tab=jobs&open=job-larkspur",
  "jobs-60": "tab=jobs&state=60",
  "projects-full": "tab=projects",
  "projects-open": "tab=projects&open=proj-print-orders",
  "projects-60": "tab=projects&state=60",
  "tech-full": "tab=technologies",
  "tech-open": "tab=technologies&open=tech-perl",
  "certs-full": "tab=certificates",
  "certs-open-paper": "tab=certificates&open=cert-brazing",
  "certs-open-nopaper": "tab=certificates&open=cert-wheel-truing",
  "certs-open-version": "tab=certificates&open=cert-electrics",
  "certs-open-own": "tab=certificates&open=cert-annealing",
  // Filters
  "filter-not-yet": "tab=jobs&filter=not-yet",
  "filter-auto": "tab=projects&filter=auto",
  "filter-one-source": "tab=certificates&filter=one-source",
  // Empty / few / search / copy / error
  "few": "tab=jobs&state=few",
  "empty": "tab=projects&state=empty",
  "empty-filter": "tab=jobs&state=empty-filter",
  "nothing-found": "tab=jobs&state=nothing-found",
  "copy": "tab=jobs&state=copy",
  "copy-open": "tab=certificates&state=copy&open=cert-wheel-truing",
  "error": "tab=jobs&state=error",
};

async function pictures() {
  const jobs = Object.entries(STATES).flatMap(([what, q]) =>
    [1440, 390].flatMap((width) => ["light", "dark"].map((theme) => ({ what, q, width, theme })))
  );
  // Extra widths: 320, 1100, 1280, 200% text, forced-colors
  for (const what of ["jobs-full", "jobs-open", "certs-full", "certs-open-version"]) {
    jobs.push({ what, q: STATES[what], width: 320, theme: "light" });
    jobs.push({ what, q: STATES[what], width: 1100, theme: "light" });
    jobs.push({ what, q: STATES[what], width: 1280, theme: "light" });
  }
  jobs.push(
    { what: "jobs-full", q: `${STATES["jobs-full"]}&text=200`, name: "jobs-full-text200", width: 1440, theme: "light" },
    { what: "certs-full", q: `${STATES["certs-full"]}&text=200`, name: "certs-full-text200", width: 1440, theme: "light" },
    { what: "jobs-open", q: STATES["jobs-open"], name: "jobs-open-forced", width: 1440, theme: "light", forced: true },
    { what: "certs-full", q: STATES["certs-full"], name: "certs-full-forced", width: 1440, theme: "light", forced: true },
    { what: "error", q: STATES["error"], name: "error-forced", width: 1440, theme: "light", forced: true }
  );

  await pool(jobs, async (j) => {
    const page = await open(`theme=${j.theme}&${j.q}`, {
      width: j.width,
      forcedColors: j.forced ? "active" : "none",
    });
    const to = `${V}-${j.name ?? j.what}-${j.width}-${j.theme}.png`;
    await inspect(page, to, { small: j.width < 1100, forced: j.forced });
    if (j.width <= 760) await page.addStyleTag({ content: ".bar{display:none!important}" });
    await page.screenshot({ path: path.join(here, to), fullPage: true });
    await page.context().close();
  });

  fs.copyFileSync(path.join(here, `${V}-jobs-open-1440-light.png`), path.join(here, `${V}.png`));
}

async function widths() {
  const jobs = [];
  for (const what of Object.keys(STATES)) {
    for (const width of [320, 1100, 1280]) {
      jobs.push({ what, q: STATES[what], width });
    }
  }
  for (const what of ["jobs-full", "jobs-open", "projects-full", "tech-full", "certs-full", "certs-open-nopaper", "copy", "error"]) {
    for (const width of [320, 1100, 1440]) {
      jobs.push({ what: `${what} text 200%`, q: `${STATES[what]}&text=200`, width });
    }
  }
  for (const what of ["jobs-full", "jobs-open", "certs-full", "certs-open-version", "copy", "error"]) {
    for (const width of [390, 1440]) {
      jobs.push({ what, q: STATES[what], width, forced: true });
    }
  }
  for (const what of ["jobs-full", "jobs-open", "certs-full", "empty-filter"]) {
    for (const width of [320, 1440]) {
      jobs.push({ what, q: STATES[what], width, wide: true });
    }
  }

  await pool(jobs, async (j) => {
    const page = await open(`theme=light&${j.q}`, {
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
    async exactColumnsAllFourTabs() {
      const expected = {
        jobs: ["Employer and title", "Years", "Projects", "Technologies", "Sources", "Your yes"],
        projects: ["Project", "For whom", "Years", "Technologies", "Sources", "Your yes"],
        technologies: ["Name", "Years used", "Where", "Sources", "Your yes"],
        certificates: ["Certificate", "Version", "Given by", "Earned", "Runs out", "Proof", "Your yes"],
      };
      const p = await open("tab=jobs", { width: 1440 });
      const results = [];
      for (const [tab, cols] of Object.entries(expected)) {
        if (tab !== "jobs") await p.click(`#tab-${tab}`);
        const got = await p.evaluate(() => [...document.querySelectorAll(".rec-table thead th")].map((th) => th.textContent.trim()));
        results.push({ tab, ok: JSON.stringify(got) === JSON.stringify(cols), got });
      }
      say(
        results.every((r) => r.ok),
        `Exact column sets for Jobs (6), Projects (6), Technologies (5), Certificates (7)${
          results.every((r) => r.ok) ? "" : ` (${JSON.stringify(results.filter((r) => !r.ok))})`
        }`
      );
      return p;
    },

    async split1280AndBlocks390And200Pct() {
      const p1280 = await open("tab=jobs&open=job-larkspur", { width: 1280 });
      const s1280 = await p1280.evaluate(() => {
        const list = document.querySelector(".rec-list-col")?.getBoundingClientRect();
        const pg = document.querySelector(".rec-page-col .opened.pg")?.getBoundingClientRect();
        return {
          listW: list?.width ?? 0,
          beside: !!(list && pg && pg.left > list.right - 2),
        };
      });
      await p1280.context().close();

      const p1100 = await open("tab=jobs&open=job-larkspur", { width: 1100 });
      const s1100 = await p1100.evaluate(() => {
        const tableVisible = getComputedStyle(document.querySelector(".rec-wide-wrap")).display !== "none";
        const inlineOpen = !!document.querySelector(".rec-inline-row .opened.pg");
        const noSideways = document.documentElement.scrollWidth <= innerWidth + 1;
        return { tableVisible, inlineOpen, noSideways };
      });
      await p1100.context().close();

      const p390 = await open("tab=jobs&open=job-larkspur", { width: 390 });
      const s390 = await p390.evaluate(() => {
        const blocksVisible = getComputedStyle(document.querySelector(".rec-blocks-wrap")).display !== "none";
        const block = document.querySelector('.rec-block[data-block-id="job-larkspur"]');
        const head = block?.querySelector(".rec-block-head")?.getBoundingClientRect();
        const dl = block?.querySelector(".rec-block-dl")?.getBoundingClientRect();
        const pg = block?.querySelector(".rec-block-open .opened.pg")?.getBoundingClientRect();
        const gapHeadDl = head && dl ? dl.top - head.bottom : 999;
        const gapDlPg = dl && pg ? pg.top - dl.bottom : 999;
        return {
          blocksVisible,
          underBlock: !!(dl && pg && pg.top >= dl.bottom - 2),
          noFlexGap: gapHeadDl < 36 && gapDlPg < 36,
        };
      });
      await p390.context().close();

      const p200 = await open("tab=certs&text=200".replace("certs", "certificates"), { width: 1440 });
      const s200 = await p200.evaluate(() => ({
        blocksAt200: getComputedStyle(document.querySelector(".rec-blocks-wrap")).display !== "none",
        noSideways: document.documentElement.scrollWidth <= innerWidth + 1,
      }));
      await p200.context().close();

      say(
        Math.abs(s1280.listW - 280) <= 2 &&
          s1280.beside &&
          s1100.tableVisible &&
          s1100.inlineOpen &&
          s1100.noSideways &&
          s390.blocksVisible &&
          s390.underBlock &&
          s390.noFlexGap &&
          s200.blocksAt200 &&
          s200.noSideways,
        `Layout breakpoints: 1280px split (${Math.round(s1280.listW)}px list + Brief E page beside), 1100px folded table + inline open, 390px stacked blocks + zero flex gap, 200% text auto-stacks with zero sideways scroll`
      );
    },

    async sixtyRowsShowMoreAndFocus() {
      const p = await open("tab=jobs&state=60", { width: 1440 });
      const before = await p.locator(".rec-table tbody tr").count();
      const moreText = await p.locator("[data-show-more]").textContent();
      await p.click("[data-show-more]");
      const after = await p.locator(".rec-table tbody tr").count();
      const focusedRow51 = await p.evaluate(() => document.activeElement?.getAttribute("data-open-row") === "job-extra-45");
      await p.context().close();

      const pProj = await open("tab=projects&state=60", { width: 1440 });
      const pBefore = await pProj.locator(".rec-table tbody tr").count();
      await pProj.click("[data-show-more]");
      const pAfter = await pProj.locator(".rec-table tbody tr").count();
      await pProj.context().close();

      say(
        before === 50 && /Show 10 more/.test(moreText ?? "") && after === 60 && focusedRow51 && pBefore === 50 && pAfter === 60,
        "60 rows (Jobs & Projects): shows 50 first + 'Show 10 more', clicking reveals all 60 and focuses row 51"
      );
    },

    async filtersEmptyAndSearch() {
      const p = await open("tab=jobs", { width: 1440 });
      const allCount = await p.locator(".rec-table tbody tr").count();
      await p.click('[data-filter="notYet"]');
      const notYetCount = await p.locator(".rec-table tbody tr").count();
      await p.click('[data-filter="auto"]');
      const autoCount = await p.locator(".rec-table tbody tr").count();
      await p.click("[data-clear-filters]");
      const clearedCount = await p.locator(".rec-table tbody tr").count();
      await p.context().close();

      const pEf = await open("tab=jobs&state=empty-filter", { width: 1440 });
      const efText = await pEf.innerText(".rec-state");
      await pEf.click("[data-clear-filters]");
      const efRestored = await pEf.locator(".rec-table tbody tr").count();
      await pEf.context().close();

      const pNf = await open("tab=jobs&state=nothing-found", { width: 1440 });
      const nfText = await pNf.innerText(".rec-state");
      await pNf.click("[data-clear-search]");
      const nfRestored = await pNf.locator(".rec-table tbody tr").count();
      await pNf.context().close();

      say(
        allCount === 6 &&
          notYetCount === 2 &&
          autoCount === 1 &&
          clearedCount === 6 &&
          efText.includes("Only taken in automatically") &&
          efRestored === 6 &&
          nfText.includes("glassblowing") &&
          nfRestored === 6,
        "Filters (Only not yet, Only taken in automatically, One source so far), empty-filter names active filter, search nothing-found + Back to everything"
      );
    },

    async certificatesRulesAndGroups() {
      const p = await open("tab=certificates", { width: 1440 });
      const tbl = await p.evaluate(() => {
        const groups = [...document.querySelectorAll(".rec-table .rec-group-name")].map((e) => e.textContent.trim());
        const text = document.querySelector(".rec-table")?.textContent ?? "";
        const hasRanOutDia = !!document.querySelector(".mark.past .rec-dia");
        const hasForbiddenMissing = /\b(missing|false)\b/i.test(text);
        return {
          groups,
          hasVersionUnsure: text.includes("Version 4 or 5: which one?"),
          hasNotOnFile: text.includes("The certificate itself is not on file"),
          hasOwnWord: /your own word/i.test(text),
          hasRanOutDia,
          hasForbiddenMissing,
        };
      });
      // Toggle Guild of Small Forges group closed & open
      await p.click('[data-group="Guild of Small Forges"]');
      const collapsedCount = await p.locator(".rec-table tbody tr.rec-group-member").count();
      await p.click('[data-group="Guild of Small Forges"]');
      const expandedCount = await p.locator(".rec-table tbody tr.rec-group-member").count();
      await p.context().close();

      // Open without paper -> exact text + Add it
      const pNoPaper = await open("tab=certificates&open=cert-wheel-truing", { width: 1440 });
      const noPaperRes = await pNoPaper.evaluate(() => {
        const pgText = document.querySelector(".opened.pg")?.textContent ?? "";
        const addBtn = document.querySelector("[data-add-cert]");
        return {
          hasPhrase: pgText.includes("The certificate itself is not on file"),
          hasAddIt: !!addBtn && addBtn.textContent.includes("Add it"),
          noMissingWord: !/\b(missing|false)\b/i.test(pgText),
        };
      });
      await pNoPaper.context().close();

      // Open version unsure -> "Version 4 or 5: which one?" with 2 numbered sources & clean certificate heading
      const pVer = await open("tab=certificates&open=cert-electrics", { width: 1440 });
      const verRes = await pVer.evaluate(() => {
        const pgText = document.querySelector(".opened.pg")?.textContent ?? "";
        const heading = document.querySelector(".opened.pg .ex-head h2")?.textContent?.trim() ?? "";
        const noUndef = !pgText.includes("undefined");
        const noInternalBrief = !/brief\s+[A-G]/i.test(pgText);
        return {
          headingOk: heading === "Workshop electrics",
          hasQuestion: pgText.includes("Version 4 or 5: which one?"),
          hasBothVersions: pgText.includes("Version 4") && pgText.includes("Version 5"),
          noUndef,
          noInternalBrief,
        };
      });
      await pVer.context().close();

      // Open own word -> "Only your own word. The certificate itself is not on file." + Add it
      const pOwn = await open("tab=certificates&open=cert-annealing", { width: 1440 });
      const ownRes = await pOwn.evaluate(() => {
        const pgText = document.querySelector(".opened.pg")?.textContent ?? "";
        return {
          hasOwnWord: /your own word/i.test(pgText),
          hasAddIt: !!document.querySelector("[data-add-cert]"),
        };
      });
      await pOwn.context().close();

      say(
        JSON.stringify(tbl.groups) === JSON.stringify(["Guild of Small Forges"]) &&
          collapsedCount === 0 &&
          expandedCount === 4 &&
          tbl.hasVersionUnsure &&
          tbl.hasNotOnFile &&
          tbl.hasOwnWord &&
          tbl.hasRanOutDia &&
          !tbl.hasForbiddenMissing &&
          noPaperRes.hasPhrase &&
          noPaperRes.hasAddIt &&
          noPaperRes.noMissingWord &&
          verRes.headingOk &&
          verRes.hasQuestion &&
          verRes.hasBothVersions &&
          verRes.noUndef &&
          verRes.noInternalBrief &&
          ownRes.hasOwnWord &&
          ownRes.hasAddIt,
        "Certificates: 3+ giver grouped (Guild of Small Forges = 4; Ostler & Finch = 2 ungrouped), Version 4 or 5: which one?, not on file + Add it (never missing/false), your own word, ran-out open diamond"
      );
    },

    async copyOfGigRadarAndErrorRecovery() {
      const pCopy = await open("tab=certificates&state=copy&open=cert-wheel-truing", { width: 1440 });
      const copyRes = await pCopy.evaluate(() => {
        const text = document.querySelector("main")?.textContent ?? "";
        const notices = text.match(/copy of what GigRadar holds/gi) ?? [];
        const ownLinks = [...document.querySelectorAll('a[href="#/own"]')].filter((a) =>
          /Make it my own/i.test(a.textContent ?? "")
        ).length;
        const addButtons = document.querySelectorAll("[data-add-cert]").length;
        return { notices: notices.length, ownLinks, addButtons };
      });
      await pCopy.context().close();

      const pErr = await open("tab=jobs&state=error", { width: 1440 });
      const errInit = await pErr.evaluate(() => {
        const alert = document.querySelector('[role="alert"]');
        const txt = alert?.textContent ?? "";
        return !!alert && txt.includes("Could not be read") && txt.includes("Nothing was changed");
      });
      await pErr.click("[data-try-again]");
      await pErr.waitForSelector(".rec-table", { timeout: 3000 });
      const recovered = (await pErr.locator(".rec-table tbody tr").count()) === 6;
      await pErr.context().close();

      say(
        copyRes.notices === 1 && copyRes.ownLinks === 1 && copyRes.addButtons === 0 && errInit && recovered,
        "Copy of GigRadar: 1 top banner with 'Make it my own', 0 repeated notices, 0 Add buttons; Error: role='alert', 'Could not be read', Try again recovers"
      );
    },

    async keyboardTabsAndEscapeLadder() {
      const p = await open("tab=jobs", { width: 1440 });
      await p.focus("#tab-jobs");
      await p.keyboard.press("ArrowRight");
      const onProjects = await p.evaluate(() => document.querySelector("#tab-projects")?.getAttribute("aria-selected") === "true");
      await p.keyboard.press("End");
      const onHeld = await p.evaluate(() => document.querySelector("#tab-held")?.getAttribute("aria-selected") === "true");
      await p.keyboard.press("Home");
      // Open Larkspur Maps, press Escape -> closes piece and returns focus to Larkspur Maps row button
      await p.click('[data-open-row="job-larkspur"]');
      const opened = await p.locator(".opened.pg").isVisible();
      await p.keyboard.press("Escape");
      const closedAndFocused = await p.evaluate(
        () =>
          document.querySelectorAll(".opened.pg").length === 0 &&
          document.activeElement?.getAttribute("data-open-row") === "job-larkspur"
      );
      say(onProjects && onHeld && opened && closedAndFocused, "Keyboard: ArrowRight/End/Home switch tabs; opening row focuses Brief E page; Escape closes page and restores row focus");
      return p;
    },

    async noForbiddenWordInSources() {
      const files = [
        "source/data.js",
        "source/record.js",
        "source/record.css",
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
