// Measures exact computed foreground/ground contrast ratios across all 4 Brief H drawings
// (settings.html, home.html, forms.html, judge.html) in light and dark mode, verifies
// zero bespoke hex colours in source files, and resolves every measured colour back to its
// exact token name in web/src/tokens.css so docs can never mislabel a surface or ink token.
//
// Run after build.mjs:
//   node .pHive/design/career-forms/source/measure.mjs
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const here = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(here, "../../..");
const tokensPath = path.join(repoRoot, "web/src/tokens.css");
const tokensCss = fs.readFileSync(tokensPath, "utf8");

// 1. Parse exact light and dark token hex tables from web/src/tokens.css
function parseTokens(css) {
  const light = {};
  const dark = {};
  const darkSplit = css.split(/@media\s*\(\s*prefers-color-scheme:\s*dark\s*\)/);
  const extract = (block, out) => {
    for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\b/g)) {
      out[m[1]] = m[2].toLowerCase();
    }
  };
  extract(darkSplit[0] || "", light);
  Object.assign(dark, light);
  if (darkSplit[1]) extract(darkSplit[1], dark);
  return { light, dark };
}

const TOKEN_MAPS = parseTokens(tokensCss);

// 2. Verify zero bespoke hex/rgb/hsl colour literals in Brief H source files
const SOURCE_FILES = ["forms.css", "settings.js", "home.js", "forms.js", "judge.js"];
const bespokeHits = [];
for (const f of SOURCE_FILES) {
  const full = path.join(import.meta.dirname, f);
  const text = fs.readFileSync(full, "utf8");
  text.split("\n").forEach((line, idx) => {
    // Strip URL fragments like href="#/waiting", href="#own-records", id="...", and CSS ID selectors like #page
    const cleaned = line
      .replace(/\/\*.*?\*\//g, "")
      .replace(/href="[^"]*"/g, "")
      .replace(/#[a-zA-Z_-][a-zA-Z0-9_-]*/g, "")
      .replace(/#\/[a-zA-Z0-9_/-]*/g, "");
    if (/(#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\()/i.test(cleaned)) {
      bespokeHits.push(`${f}:${idx + 1}: ${line.trim()}`);
    }
  });
}

if (bespokeHits.length) {
  console.error("BESPOKE COLOUR LITERALS FOUND:");
  bespokeHits.forEach((h) => console.error("  " + h));
  process.exit(1);
}
console.log("ok   zero bespoke hex/rgb/hsl literals across career-forms source files");

// 3. Colour helpers
function rgbToHex(rgb) {
  const m = rgb && rgb.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)/);
  if (!m) return null;
  if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
  const h = (n) => Number(n).toString(16).padStart(2, "0");
  return `#${h(m[1])}${h(m[2])}${h(m[3])}`;
}

function lum(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function tokenNamesFor(hex, map) {
  const names = Object.entries(map)
    .filter(([, v]) => v === hex)
    .map(([k]) => k);
  return names.length ? names.join(" / ") : `UNKNOWN(${hex})`;
}

// 4. DOM pairs to measure across all 4 drawings
const PAIRS = [
  { label: "Body heading on page paper", file: "settings.html?group=who&voice=in-use&base=ready", sel: "h1", prop: "color", min: 4.5 },
  { label: "Soft lead text on card surface", file: "settings.html?group=who&voice=in-use&base=ready", sel: ".cf-card .cf-lead", prop: "color", min: 4.5 },
  { label: "Card heading on card surface", file: "settings.html?group=who&voice=in-use&base=ready", sel: ".cf-card h2", prop: "color", min: 4.5 },
  { label: "Active group rail link on lift", file: "settings.html?group=who&voice=in-use&base=ready", sel: '.groups a[aria-current="page"] b', prop: "color", min: 4.5 },
  { label: "Inactive group rail link on paper", file: "settings.html?group=who&voice=in-use&base=ready", sel: ".groups a:not([aria-current]) b", prop: "color", min: 4.5 },
  { label: "Done status text on done-pale", file: "settings.html?group=records", sel: ".cf-status.is-done-text .cf-status-head", prop: "color", min: 4.5 },
  { label: "Ready badge text on done-pale", file: "settings.html?group=who&voice=in-use&base=ready", sel: ".mark.ok", prop: "color", min: 4.5 },
  { label: "Checking step active text on lift", file: "settings.html?group=who&voice=checking&base=ready", sel: ".cf-steps li.is-now", prop: "color", min: 4.5 },
  { label: "Twin progress bar fill on lift", file: "settings.html?group=who&voice=none&base=fetching", sel: ".cf-bar-fill", prop: "backgroundColor", bgSel: ".cf-bar-wrap", min: 3.0 },
  { label: "Refused alert text on stopped-pale", file: "settings.html?group=who&voice=refused&base=ready", sel: ".cf-alert p", prop: "color", min: 4.5 },
  { label: "Forgotten note text on you-pale", file: "settings.html?group=who&voice=forgotten&base=ready", sel: ".cf-status.is-note .cf-status-head", prop: "color", min: 4.5 },
  { label: "Twin primary button text on twin", file: "settings.html?group=who&voice=none&base=absent", sel: ".btn.tw", prop: "color", min: 4.5 },
  { label: "Owner primary button text on you", file: "settings.html?group=records&mode=copy", sel: ".cf-card .btn.yes", prop: "color", min: 4.5 },
  { label: "Copy banner link on lift", file: "settings.html?group=who&mode=copy", sel: ".cf-banner .lk", prop: "color", min: 4.5 },
  { label: "Local-only note text on paper", file: "settings.html?group=see&mode=paired", sel: ".cf-local-only", prop: "color", min: 4.5 },
  { label: "Search building line on lift (Home)", file: "home.html?search=building", sel: ".home-search-line", prop: "color", min: 4.5 },
  { label: "Search building link on lift (Home)", file: "home.html?search=building", sel: ".home-search-line .lk", prop: "color", min: 4.5 },
  { label: "Untied badge text on you-pale", file: "forms.html?form=say-where&state=open", sel: ".cf-mark-warn", prop: "color", min: 4.5 },
  { label: "Input border on lift", file: "forms.html?form=cert&state=empty", sel: "#cert-name", prop: "borderTopColor", min: 3.0 },
  { label: "Field error text on lift", file: "forms.html?form=cert&state=not-saved", sel: ".cf-field-err", prop: "color", min: 4.5 },
  { label: "Your own word badge on paper", file: "forms.html?form=cert&state=saved", sel: ".cf-mark-word", prop: "color", min: 4.5 },
  { label: "Join side card heading on paper", file: "forms.html?form=join&state=compare", sel: ".join-side h4", prop: "color", min: 4.5 },
  { label: "Taken-in-auto badge on twin-field", file: "judge.html?state=line", sel: ".cf-mark-twin", prop: "color", min: 4.5 },
  { label: "Source link on judge card", file: "judge.html?state=line", sel: ".jg-srcs .lk.src", prop: "color", min: 4.5 },
  { label: "Reason chip text on lift", file: "judge.html?state=wrong", sel: '.jg-reason[aria-checked="true"]', prop: "color", min: 4.5 },
  { label: "Kept-as-changed notice on you-pale", file: "judge.html?state=changed", sel: ".jg-wrong-box.is-changed h2", prop: "color", min: 4.5 },
];

const browser = await chromium.launch();
const results = [];
let failures = 0;

for (const scheme of ["light", "dark"]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  const cache = new Map();

  for (const p of PAIRS) {
    if (!cache.has(p.file)) {
      await page.goto(`file://${here}/${p.file}`);
      await page.waitForFunction(() => document.querySelector("#page")?.children.length > 0, null, { timeout: 10000 });
      cache.set(p.file, true);
    } else {
      await page.goto(`file://${here}/${p.file}`);
      await page.waitForFunction(() => document.querySelector("#page")?.children.length > 0, null, { timeout: 10000 });
    }

    const got = await page.evaluate(({ sel, prop, bgSel }) => {
      const el = document.querySelector(sel);
      if (!el) return { missing: sel };
      const cs = getComputedStyle(el);
      const fg = cs[prop];
      let bgNode = bgSel ? document.querySelector(bgSel) : el;
      let bg = null;
      while (bgNode && bgNode.nodeType === 1) {
        const c = getComputedStyle(bgNode).backgroundColor;
        if (c && c !== "rgba(0, 0, 0, 0)" && c !== "transparent") {
          bg = c;
          break;
        }
        bgNode = bgNode.parentElement;
      }
      return { fg, bg };
    }, p);

    if (got.missing) {
      failures++;
      results.push({ scheme, label: p.label, error: `selector not found: ${got.missing}` });
      continue;
    }

    const fgHex = rgbToHex(got.fg);
    const bgHex = rgbToHex(got.bg);
    const r = fgHex && bgHex ? ratio(fgHex, bgHex) : 0;
    const map = TOKEN_MAPS[scheme];
    const fgTok = fgHex ? tokenNamesFor(fgHex, map) : "NONE";
    const bgTok = bgHex ? tokenNamesFor(bgHex, map) : "NONE";
    const unknown = fgTok.startsWith("UNKNOWN") || bgTok.startsWith("UNKNOWN");
    const ok = r >= p.min && !unknown;
    if (!ok) failures++;
    results.push({ scheme, label: p.label, fgHex, bgHex, fgTok, bgTok, ratio: r, min: p.min, ok, unknown });
  }
  await ctx.close();
}

await browser.close();

// Print summary table grouped by pair (light & dark side by side)
console.log("\n| Element | FG token | BG token | Light | Dark | Min | Result |");
console.log("| --- | --- | --- | ---: | ---: | ---: | --- |");
for (const p of PAIRS) {
  const L = results.find((x) => x.scheme === "light" && x.label === p.label);
  const D = results.find((x) => x.scheme === "dark" && x.label === p.label);
  if (L?.error || D?.error) {
    console.log(`| ${p.label} | ERR | ERR | ${L?.error || ""} | ${D?.error || ""} | ${p.min}:1 | FAIL |`);
    continue;
  }
  const fgLabel = L.fgTok === D.fgTok ? L.fgTok : `${L.fgTok} / ${D.fgTok}`;
  const bgLabel = L.bgTok === D.bgTok ? L.bgTok : `${L.bgTok} / ${D.bgTok}`;
  const ok = L.ok && D.ok;
  console.log(`| ${p.label} | \`${fgLabel}\` | \`${bgLabel}\` | ${L.ratio.toFixed(2)}:1 | ${D.ratio.toFixed(2)}:1 | ${p.min}:1 | ${ok ? "PASS" : "FAIL"} |`);
}

console.log(`\nmeasure.mjs: ${results.length} pairs checked (${PAIRS.length} × light/dark), ${failures} failure(s).`);
if (failures) process.exit(1);
