// The pictures of the "before" audit, and the layout numbers Ariadne does not measure: how much of the window
// is used, how long the lines are, and which names on the timeline's bars do not fit. It also runs axe-core's
// colour-contrast rule on every screen, as Ariadne skips states it cannot open by address (the cards). Made-up demo twin only:
// it starts web/e2e/audit-serve.ts --faults once per way of answering.
// Run as: node look.ts <folder for PNGs> <layout.json>   (after npm run build:web)
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { chromium, type Page } from "playwright";

const [shots = "shots", out = "layout.json"] = process.argv.slice(2);
fs.mkdirSync(shots, { recursive: true });
const serve = path.resolve(import.meta.dirname, "../../../web/e2e/audit-serve.ts");
const axeSource = fs.readFileSync(createRequire(path.resolve(import.meta.dirname, "../../../web/e2e/audit-contrast.ts")).resolve("axe-core/axe.min.js"), "utf8");
const children: ChildProcess[] = [];
const start = (way: string) =>
  new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, ["--no-warnings", serve, "look-code", "--faults", "--way", way], { stdio: ["ignore", "pipe", "inherit"] });
    children.push(child);
    child.stdout!.once("data", (d: Buffer) => resolve((JSON.parse(d.toString()) as { start: string }).start));
    child.once("exit", (c) => reject(new Error(`audit-serve ended (${c})`)));
  });

const SCREENS = [
  ["hand", "home", "#/"],
  ["hand", "timeline", "#/timeline"],
  ["hand", "record", "#/record"],
  ["hand", "settings", "#/settings"],
  ["hand", "voice-hand", "#/voice"],
  ["both", "voice-both", "#/voice"],
  ["one", "voice-one", "#/voice"],
] as const;

function measure() {
  const main = document.querySelector("main")!;
  const w = document.documentElement.clientWidth;
  const seen = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 2;
  // The ink: text as drawn, controls and pictures; not the empty boxes around them.
  let left = Infinity, right = 0;
  const lines: { chars: number; px: number; lines: number; text: string }[] = [];
  const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  const blocks = new Set<Element>();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement!;
    if (!n.textContent!.trim() || !seen(el) || el.closest("svg, .tl-table")) continue;
    let block: Element = el;
    while (getComputedStyle(block).display.startsWith("inline")) block = block.parentElement!;
    blocks.add(block);
  }
  for (const block of blocks) {
    const range = document.createRange();
    range.selectNodeContents(block);
    const rects = [...range.getClientRects()].filter((r) => r.width > 2);
    if (!rects.length) continue;
    const l = Math.min(...rects.map((r) => r.left)), r = Math.max(...rects.map((x) => x.right));
    const tops = [...new Set(rects.map((x) => Math.round(x.top / 8)))].length;
    const text = (block as HTMLElement).innerText.trim().replace(/\s+/g, " ");
    if (["P", "LI", "DD", "FIGCAPTION"].includes(block.tagName) && tops > 1) lines.push({ chars: Math.round(text.length / tops), px: Math.round(r - l), lines: tops, text: text.slice(0, 80) });
    left = Math.min(left, l); right = Math.max(right, r);
  }
  for (const el of main.querySelectorAll("svg, button, input, select, img")) {
    if (!seen(el) || el.closest(".tl-table")) continue;
    const b = el.getBoundingClientRect();
    left = Math.min(left, b.left); right = Math.max(right, b.right);
  }
  const bars = [...document.querySelectorAll<SVGGElement>(".tl-chart .tl-bar")].map((g) => {
    const box = g.querySelector("rect.job")!.getBoundingClientRect();
    const name = g.querySelector<SVGTextElement>(".tl-job-name")!;
    const text = name.getBoundingClientRect();
    return { name: name.textContent!, barPx: Math.round(box.width), namePx: Math.round(text.width), shown: Math.max(0, Math.min(1, (box.right - text.left) / text.width)), openEnd: g.classList.contains("tl-open"), textPx: Math.round(text.height) };
  });
  const sentence = [...main.querySelectorAll<HTMLElement>("p.soft")].find((p) => p.innerText.includes("has no date, so it is not drawn"));
  return {
    window: w,
    contentLeft: Math.round(left),
    contentRight: Math.round(right),
    emptyRight: Math.round(w - right),
    emptyShare: Math.round(((w - right) / w) * 100),
    overflowX: document.documentElement.scrollWidth - w,
    pageScreens: Math.round((document.documentElement.scrollHeight / innerHeight) * 10) / 10,
    longestLines: lines.sort((a, b) => b.chars - a.chars).slice(0, 5),
    ...(bars.length ? { bars } : {}),
    ...(sentence ? { undatedSentence: { chars: sentence.innerText.length, y: Math.round(sentence.getBoundingClientRect().top), text: sentence.innerText } } : {}),
    running: document.getAnimations().filter((a) => a.playState === "running").map((a) => (a as CSSAnimation).animationName ?? "script"),
  };
}

async function contrast(source: string) {
  const w = window as any;
  if (!w.axe) (0, eval)(source);
  const res = await w.axe.run(document, { runOnly: { type: "rule", values: ["color-contrast"] }, resultTypes: ["violations", "incomplete", "passes"] });
  const nodes = (list: any[]) => list.flatMap((x) => x.nodes);
  return {
    checked: nodes(res.passes).length + nodes(res.violations).length,
    failures: nodes(res.violations).map((n) => ({ target: String(n.target), ratio: n.any?.[0]?.data?.contrastRatio })),
    review: nodes(res.incomplete).map((n) => String(n.target)),
  };
}

const rows: Record<string, unknown>[] = [];
const settle = (page: Page) => page.waitForTimeout(900);
const browser = await chromium.launch({ args: ["--disable-gpu"] });
try {
  const starts = Object.fromEntries(await Promise.all(["hand", "both", "one"].map(async (way) => [way, await start(way)] as const)));
  const looks = [
    { width: 1440, theme: "light", motion: "no-preference" },
    { width: 1440, theme: "dark", motion: "no-preference" },
    { width: 390, theme: "light", motion: "no-preference" },
    { width: 390, theme: "dark", motion: "no-preference" },
    { width: 1440, theme: "light", motion: "reduce" },
  ] as const;
  for (const look of looks) {
    const tag = `${look.width}-${look.theme}${look.motion === "reduce" ? "-reduced" : ""}`;
    for (const way of ["hand", "both", "one"] as const) {
      const page = await browser.newPage({ viewport: { width: look.width, height: look.width === 390 ? 844 : 900 }, hasTouch: look.width === 390, colorScheme: look.theme, reducedMotion: look.motion });
      await page.goto(starts[way]!);
      await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
      const keep = async (screen: string) => {
        await settle(page);
        rows.push({ screen, ...look, ...(await page.evaluate(measure)), contrast: await page.evaluate(contrast, axeSource) });
        await page.screenshot({ path: path.join(shots, `${screen}-${tag}.png`), fullPage: true });
      };
      for (const [of, screen, hash] of SCREENS) {
        if (of !== way) continue;
        await page.evaluate((h) => { location.hash = h; }, hash);
        await page.waitForSelector("main h1");
        if (hash === "#/voice") await page.waitForSelector("#vc-card");
        if (screen === "timeline") await page.waitForSelector(".timeline");
        await keep(screen);
        if (screen === "timeline" && look.width === 390) {
          await page.getByRole("button", { name: "Chart", exact: true }).or(page.getByRole("tab", { name: "Chart", exact: true })).click();
          await keep("timeline-chart");
        }
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
  for (const child of children) child.removeAllListeners("exit").kill("SIGTERM");
}
fs.writeFileSync(out, `${JSON.stringify(rows, null, 1)}\n`);
for (const r of rows as any[]) console.log(`${r.screen} ${r.width} ${r.theme} ${r.motion}: content ${r.contentLeft}-${r.contentRight}, empty right ${r.emptyShare}%, overflow ${r.overflowX}, ${r.pageScreens} screens, longest line ${r.longestLines[0]?.chars ?? "-"} chars, cut names ${(r.bars ?? []).filter((b: any) => b.shown < 1).length}/${(r.bars ?? []).length}, contrast ${r.contrast.failures.length} of ${r.contrast.checked} fail, ${r.contrast.review.length} to review, running ${r.running.join(",") || "none"}`);
