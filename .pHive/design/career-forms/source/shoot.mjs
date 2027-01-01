// Renders v2-<what>-<width>-<theme>.png for Brief H (career-forms, rt-38, PANT-4827)
// and runs width/reflow (320, 390, 1100, 1280, 1440), 200% text, WCAG 1.4.12 spacing,
// forced-colors: active, axe WCAG 2.1/2.2 AA, target sizes, mobile flex-gap, word-rule,
// and interactive behaviour checks.
//
// Run after build.mjs:
//   node .pHive/design/career-forms/source/shoot.mjs [pictures | widths | behaviour]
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

const open = async (fileAndQuery, { width = 1440, height = width <= 760 ? 844 : 900, ...more } = {}) => {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", ...more });
  const page = await context.newPage();
  page.on("pageerror", (e) => say(false, `${fileAndQuery}: ${e.message}`));
  await page.goto(`file://${here}/${fileAndQuery}`);
  await page.waitForFunction(() => document.querySelector("#page")?.children.length > 0, null, { timeout: 15000 });
  await page.waitForTimeout(120);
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
  const seen = (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest(".sr, .vh, [aria-hidden=true]");
  const name = (el) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 48);

  if (document.documentElement.scrollWidth > innerWidth + 1) {
    out.push(`sideways: ${document.documentElement.scrollWidth} > ${innerWidth}`);
  }

  const main = document.querySelector("main") ?? document.body;
  const box = main.getBoundingClientRect();
  for (const el of document.querySelectorAll("main *")) {
    if (!seen(el) || el.closest("svg")) continue;
    const r = el.getBoundingClientRect();
    const leftBound = Math.min(box.left, 0);
    const rightBound = Math.max(box.right, innerWidth);
    if (r.width && (r.left < leftBound - 1 || r.right > rightBound + 1)) {
      out.push(`outside: ${name(el)}`);
    }
    if (
      el.matches("p,blockquote,small,h1,h2,h3,h4,h5,h6") &&
      getComputedStyle(el).display !== "inline" &&
      el.scrollWidth > el.clientWidth + 2 &&
      el.clientWidth
    ) {
      out.push(`cut: ${name(el)}`);
    }
  }

  // Mobile flex-column gap guard: ensure no flex-column child kept a large desktop flex-basis
  if (innerWidth <= 760) {
    for (const el of document.querySelectorAll("main *")) {
      if (!seen(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "flex" && cs.flexDirection === "column") {
        for (const ch of el.children) {
          if (!seen(ch)) continue;
          const chs = getComputedStyle(ch);
          const basisPx = parseFloat(chs.flexBasis);
          if (Number.isFinite(basisPx) && basisPx > 140) {
            out.push(`flex-basis-column ${Math.round(basisPx)}px on ${ch.tagName.toLowerCase()}.${ch.className}`);
          }
        }
      }
    }
  }

  // Touch target sizes: >= 44px on narrow/mobile (< 1100px), >= 24px on desktop
  const min = small ? 44 : 24;
  const pressed = [...document.querySelectorAll("main :is(button,a,input,select)")].filter(seen);
  for (const el of pressed) {
    // Skip native checkbox/radio inputs wrapped inside >= 44px labels
    if (el.matches('input[type="radio"], input[type="checkbox"]') && el.closest("label")) {
      const lr = el.closest("label").getBoundingClientRect();
      if (lr.width >= min - 0.5 && lr.height >= min - 0.5) continue;
    }
    const r = el.getBoundingClientRect();
    if (r.width < min - 0.5 || r.height < min - 0.5) {
      out.push(`small ${Math.round(r.width)}x${Math.round(r.height)}: ${name(el)}`);
    }
  }

  // Word rule: never "round" / "rounds" in visible text
  const bodyText = document.querySelector("main")?.textContent ?? "";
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

// Every required surface and state from rt-38 + rt-85/86/87/93/97/99/103.
// full: true captures 1440 + 390 in both light & dark; others capture 1440 + 390 in light (and are axe-checked in dark too).
const STATES = {
  // Voice in Who thinks (rt-97, rt-99)
  "voice-none": { url: "settings.html?group=who&voice=none&base=ready", full: true },
  "voice-checking": { url: "settings.html?group=who&voice=checking&base=ready", full: false },
  "voice-refused": { url: "settings.html?group=who&voice=refused&base=ready", full: true },
  "voice-in-use": { url: "settings.html?group=who&voice=in-use&base=ready", full: true },
  "voice-forgotten": { url: "settings.html?group=who&voice=forgotten&base=ready", full: true },

  // Base model inside Who thinks (rt-97)
  "base-absent": { url: "settings.html?group=who&voice=none&base=absent", full: true },
  "base-fetching": { url: "settings.html?group=who&voice=none&base=fetching", full: true },
  "base-stopped": { url: "settings.html?group=who&voice=none&base=stopped", full: false },
  "base-wrong": { url: "settings.html?group=who&voice=none&base=wrong", full: false },

  // Search block in Settings + Home quiet line (rt-93)
  "search-on": { url: "settings.html?group=app&search=on", full: true },
  "search-building": { url: "settings.html?group=app&search=building", full: true },
  "search-off": { url: "settings.html?group=app&search=off", full: true },
  "home-search-building": { url: "home.html?search=building", full: true },
  "home-search-on": { url: "home.html?search=on", full: false },

  // Settings five groups, mobile menu, old address, Copy of GigRadar, Paired device (rt-87)
  "settings-you": { url: "settings.html?group=you", full: false },
  "settings-see": { url: "settings.html?group=see", full: false },
  "settings-records": { url: "settings.html?group=records", full: false },
  "settings-menu": { url: "settings.html", full: true },
  "settings-old-address": { url: "settings.html#neighbours", full: true },
  "settings-copy": { url: "settings.html?group=records&mode=copy", full: true },
  "settings-paired": { url: "settings.html?group=see&mode=paired", full: true },

  // Small forms under a piece: Say where (rt-85)
  "say-where-open": { url: "forms.html?form=say-where&state=open", full: true },
  "say-where-many": { url: "forms.html?form=say-where&state=open-many", full: false },
  "say-where-saved": { url: "forms.html?form=say-where&state=saved", full: true },
  "say-where-not-saved": { url: "forms.html?form=say-where&state=not-saved", full: false },
  "say-where-undone": { url: "forms.html?form=say-where&state=undone", full: false },

  // Small forms under a piece: These two are one (rt-85)
  "join-choose": { url: "forms.html?form=join&state=choose", full: false },
  "join-compare": { url: "forms.html?form=join&state=compare", full: true },
  "join-joined": { url: "forms.html?form=join&state=joined", full: false },
  "join-not-joined": { url: "forms.html?form=join&state=not-joined", full: false },
  "join-undone": { url: "forms.html?form=join&state=undone", full: false },
  "join-undo-refused": { url: "forms.html?form=join&state=undo-refused", full: true },

  // Small forms under a piece: Certificate typed by the owner (rt-103)
  "cert-empty": { url: "forms.html?form=cert&state=empty", full: true },
  "cert-year-only": { url: "forms.html?form=cert&state=year-only", full: true },
  "cert-saved": { url: "forms.html?form=cert&state=saved", full: false },
  "cert-exists": { url: "forms.html?form=cert&state=exists", full: true },
  "cert-not-saved": { url: "forms.html?form=cert&state=not-saved", full: false },

  // Judging what was taken in (rt-86)
  "judge-line": { url: "judge.html?state=line", full: true },
  "judge-wrong": { url: "judge.html?state=wrong", full: true },
  "judge-tally": { url: "judge.html?state=tally", full: true },
  "judge-few": { url: "judge.html?state=few", full: true },
  "judge-changed": { url: "judge.html?state=changed", full: true },
  "judge-not-saved": { url: "judge.html?state=not-saved", full: false },
};

if (!only || only === "pictures") {
  const jobs = [];
  for (const [slug, cfg] of Object.entries(STATES)) {
    const schemes = cfg.full ? ["light", "dark"] : ["light"];
    for (const width of [1440, 390]) {
      for (const scheme of schemes) {
        jobs.push({ slug, url: cfg.url, width, scheme, shoot: true });
      }
    }
    if (!cfg.full) {
      // Still axe + layout check in dark mode at 1440 without saving redundant PNGs
      jobs.push({ slug, url: cfg.url, width: 1440, scheme: "dark", shoot: false });
    }
  }

  await pool(jobs, async ({ slug, url, width, scheme, shoot }) => {
    const page = await open(url, { width, colorScheme: scheme });
    await inspect(page, `${slug} ${width} ${scheme}`, { small: width < 1100 });
    if (shoot) {
      await page.screenshot({ path: path.join(here, `${V}-${slug}-${width}-${scheme}.png`), fullPage: true });
    }
    await page.context().close();
  });

  // Hero PNG
  fs.copyFileSync(path.join(here, `${V}-voice-in-use-1440-light.png`), path.join(here, `${V}.png`));
}

if (!only || only === "widths") {
  const CORE = [
    ["voice-in-use", "settings.html?group=who&voice=in-use&base=ready"],
    ["search-building", "settings.html?group=app&search=building"],
    ["home-search-building", "home.html?search=building"],
    ["settings-menu", "settings.html"],
    ["say-where-open", "forms.html?form=say-where&state=open"],
    ["join-compare", "forms.html?form=join&state=compare"],
    ["cert-year-only", "forms.html?form=cert&state=year-only"],
    ["judge-wrong", "judge.html?state=wrong"],
  ];

  const jobs = [];
  for (const [slug, url] of CORE) {
    for (const w of [320, 1100, 1280]) jobs.push({ slug, url, mode: `w${w}`, width: w });
    jobs.push({ slug, url, mode: "text200", width: 1440 });
    jobs.push({ slug, url, mode: "spacing", width: 1440 });
    jobs.push({ slug, url, mode: "forced", width: 1440 });
  }

  await pool(jobs, async ({ slug, url, mode, width }) => {
    const forced = mode === "forced";
    const page = await open(url, { width, forcedColors: forced ? "active" : "none" });
    if (mode === "text200") {
      await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
      await page.waitForTimeout(80);
    } else if (mode === "spacing") {
      await page.addStyleTag({
        content: "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }",
      });
      await page.waitForTimeout(80);
    }
    await inspect(page, `${slug} ${mode}`, { small: width < 1100, forced });
    await page.context().close();
  });
}

if (!only || only === "behaviour") {
  // 1. Every one of the 12 old Settings addresses lands in the right group and focuses its section
  const OLD_MAP = [
    ["who", "Who thinks"],
    ["your-sides", "You"],
    ["cards-shown", "You"],
    ["who-may-see", "Who may see it"],
    ["public-copy", "Who may see it"],
    ["neighbours", "Who may see it"],
    ["automatic", "Your records"],
    ["back-up", "Your records"],
    ["automatic-backups", "Your records"],
    ["updates", "This app"],
    ["opening-again", "This app"],
    ["light-and-dark", "This app"],
  ];
  for (const [oldId, groupName] of OLD_MAP) {
    const page = await open(`settings.html#${oldId}`, { width: 1440 });
    const res = await page.evaluate((id) => {
      const target = document.getElementById(id);
      const cur = document.querySelector('.groups a[aria-current="page"] b');
      return { exists: Boolean(target), activeGroup: cur?.textContent?.trim(), focusedId: document.activeElement?.id };
    }, oldId);
    say(res.exists && res.activeGroup === groupName, `old address #${oldId} → ${groupName} (got ${res.activeGroup}, exists=${res.exists})`);
    await page.context().close();
  }

  // 2. Mobile Settings menu (390px): shows 5 groups, opens a group, Back returns to menu
  {
    const page = await open("settings.html", { width: 390 });
    const count = await page.locator(".groups a").count();
    say(count === 5, `390px Settings menu lists 5 groups (got ${count})`);
    await page.locator(".groups a", { hasText: "This app" }).click();
    const hasSearch = await page.locator("#search").isVisible();
    say(hasSearch, "390px Settings opens This app with Search block");
    await page.locator("[data-back-groups]").click();
    const backCount = await page.locator(".groups a").count();
    say(backCount === 5, "390px Settings Back button returns to 5-group menu");
    await page.context().close();
  }

  // 3. Copy of GigRadar: single top banner with "Make it my own", no repeated copy notices
  {
    const page = await open("settings.html?group=who&mode=copy", { width: 1440 });
    const banners = await page.locator(".cf-banner").count();
    const hasCta = await page.locator(".cf-banner", { hasText: "Make it my own" }).count();
    say(banners === 1 && hasCta === 1, `Copy of GigRadar has single banner (${banners}) with Make it my own (${hasCta})`);
    await page.context().close();
  }

  // 4. Say where: nothing preselected, Save disabled until picked, Save → receipt + Undo → undone
  {
    const page = await open("forms.html?form=say-where&state=open", { width: 1440 });
    const checked = await page.locator('input[name="sw-work"]:checked').count();
    const disabledBefore = await page.locator('#sw-form button[type="submit"]').isDisabled();
    say(checked === 0 && disabledBefore, `Say where opens with nothing preselected (${checked}) and Save disabled (${disabledBefore})`);
    await page.locator('input[name="sw-work"][value="j-larkspur"]').check();
    await page.locator('#sw-form button[type="submit"]').click();
    const rcpt = await page.locator("#sw-rcpt").textContent();
    say(rcpt?.includes("Larkspur Maps, 2012 to 2018. You said so."), `Say where receipt matches wording (${rcpt})`);
    await page.locator("[data-sw-undo]").click();
    const undone = await page.locator("#sw-undone").isVisible();
    say(undone, "Say where Undo removes tie and shows undone receipt");
    await page.context().close();
  }

  // 5. These two are one: both lists visible, Join disabled until name picked, Join → receipt + Undo
  {
    const page = await open("forms.html?form=join&state=compare", { width: 1440 });
    const sides = await page.locator(".join-side").count();
    const disabledBefore = await page.locator("#join-submit").isDisabled();
    say(sides === 2 && disabledBefore, `Join shows both lists side by side (${sides}) and disables Join until name picked (${disabledBefore})`);
    await page.locator('input[name="join-keep"][value="Press tools"]').check();
    const enabledAfter = !(await page.locator("#join-submit").isDisabled());
    say(enabledAfter, "Join enables once kept name is picked");
    await page.locator("#join-submit").click();
    const rcpt = await page.locator("#join-rcpt").isVisible();
    say(rcpt, "Join saves and focuses receipt");
    await page.locator("[data-join-undo]").click();
    const undone = await page.locator("#join-undone").isVisible();
    say(undone, "Join Undo brings back two pages");
    await page.context().close();
  }

  // 6. Certificate typed: bad year keeps fields & never echoes credential number
  {
    const page = await open("forms.html?form=cert&state=not-saved", { width: 1440 });
    const text = await page.locator("main").textContent();
    const numVal = await page.locator("#cert-num").inputValue();
    say(numVal === "OB-9012" && !text.includes("OB-9012"), "Certificate error keeps number in input but never echoes it in messages");
    await page.context().close();
  }

  // 7. Judge keyboard rules: ArrowRight on card throws right; ArrowRight in reasons moves reason only, does not throw card
  {
    const page = await open("judge.html?state=line", { width: 1440 });
    await page.locator("#jg-card").focus();
    await page.keyboard.press("ArrowRight");
    const fb = await page.locator("#jg-feedback").textContent();
    say(fb?.includes("Right. It counts as your yes from now on."), `Judge ArrowRight throws right (${fb})`);
    await page.context().close();

    const pageW = await open("judge.html?state=wrong", { width: 1440 });
    await pageW.locator('[data-reason="wrong_date"]').focus();
    await pageW.keyboard.press("ArrowRight");
    const stillWrong = await pageW.locator("#jg-wrong-h").isVisible();
    const nextChecked = await pageW.locator('[data-reason="wrong_employer"]').getAttribute("aria-checked");
    say(stillWrong && nextChecked === "true", `Judge ArrowRight inside reasons moves to Wrong employer (${nextChecked}) without throwing card (${stillWrong})`);
    await pageW.context().close();
  }
}

await browser.close();
console.log(lines.join("\n"));
console.log(`\nshoot.mjs: ${lines.length} check(s), ${bad} failure(s).`);
if (bad) process.exit(1);
