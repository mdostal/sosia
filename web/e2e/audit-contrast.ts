// Contrast on every screen (ap-34). Ariadne checks contrast only on states it can open again by
// their URL, so screens it reached by a click (Add, Record and its tabs, the Map on a phone) were
// skipped (ariadne PANT-4396). This opens every route of the window and every Record view, in light
// and dark, at 1440 and 390 wide, and runs axe-core's colour-contrast rule on each.
// Never a real twin: it starts web/e2e/audit-serve.ts, which makes its own home in a temp folder.
// Run as: node web/e2e/audit-contrast.ts <out.json>   (also prints a markdown table)
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium, type Page } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? "contrast.json";
const axeSource = fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

const ROUTES = ["#/", "#/talk", "#/timeline", "#/record", "#/record?open=sosia%3Afact%2F3", "#/map", "#/add", "#/waiting", "#/voice", "#/settings", "#/settings?group=who", "#/settings?group=you", "#/settings?group=see", "#/settings?group=records", "#/settings?group=app", "#/sides", "#/seen", "#/public", "#/neighbours", "#/recording/1"];

const server = spawn(process.execPath, ["--no-warnings", path.join(here, "audit-serve.ts"), "contrast-code"], { stdio: ["ignore", "pipe", "inherit"] });
const started: { url: string; start: string } = await new Promise((resolve, reject) => {
  let buf = "";
  server.stdout.on("data", (d: Buffer) => {
    buf += d.toString();
    const line = buf.split("\n").find((l) => l.startsWith("{"));
    if (line) resolve(JSON.parse(line));
  });
  server.on("exit", (c) => reject(new Error(`audit-serve ended (${c})`)));
});

type Row = { width: number; theme: string; screen: string; nodes: number; failures: { target: string; ratio: string; html: string }[]; review: number };
const rows: Row[] = [];

async function check(page: Page, width: number, theme: string, screen: string) {
  await page.waitForTimeout(700); // let the page-change moment settle
  const r = await page.evaluate(async (src) => {
    if (!(window as any).axe) (0, eval)(src);
    const res = await (window as any).axe.run(document, { runOnly: { type: "rule", values: ["color-contrast"] }, resultTypes: ["violations", "incomplete", "passes"] });
    const v = res.violations.flatMap((x: any) => x.nodes);
    return {
      nodes: v.length + res.passes.flatMap((x: any) => x.nodes).length,
      failures: v.map((n: any) => ({ target: String(n.target), ratio: String(n.any?.[0]?.data?.contrastRatio ?? ""), html: String(n.html).slice(0, 120) })),
      review: res.incomplete.flatMap((x: any) => x.nodes).length,
    };
  }, axeSource);
  rows.push({ width, theme, screen, ...r });
}

const browser = await chromium.launch({ args: ["--disable-gpu"] });
try {
  for (const width of [1440, 390]) {
    for (const theme of ["light", "dark"]) {
      const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: theme as "light" | "dark", reducedMotion: "reduce" });
      await page.goto(started.start);
      await page.waitForSelector("main");
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      for (const route of ROUTES) {
        await page.evaluate((h) => { location.hash = h; }, route);
        await page.waitForSelector("main h1");
        await check(page, width, theme, route);
        if (route === "#/record") {
          const tabs = page.locator(".views button");
          const n = await tabs.count();
          for (let i = 1; i < n; i++) {
            const name = (await tabs.nth(i).innerText()).trim();
            await tabs.nth(i).click();
            await check(page, width, theme, `#/record (view ${name})`);
          }
        }
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.kill("SIGTERM");
}

fs.writeFileSync(out, JSON.stringify({ rule: "axe-core color-contrast (WCAG AA)", rows }, null, 1));
const fails = rows.reduce((s, r) => s + r.failures.length, 0);
console.log("| width | theme | screen | text checked | failures | needs review |\n|---|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.width} | ${r.theme} | ${r.screen} | ${r.nodes} | ${r.failures.length} | ${r.review} |`);
console.log(`\n${rows.length} screens checked, ${fails} contrast failures`);
for (const r of rows) for (const f of r.failures) console.log(`- ${r.width} ${r.theme} ${r.screen}: ${f.target} ${f.ratio}`);
