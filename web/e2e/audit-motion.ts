// Motion, measured in the running window (ap-34). Ariadne cannot grade motion yet (ariadne#56), so
// this plays every moment of .pHive/brand/motion.yaml in the real app, on the made-up demo twin, and
// reads what the browser really does: each animation's length and delay, and how far it travels or
// grows, sampled frame by frame. It does so at 1440 and 390 wide, with full motion, with the computer
// asking for less, with the Settings switch on "reduce", and with "full" overriding the computer.
// Never a real twin: it starts web/e2e/audit-serve.ts, which makes its own home in a temp folder.
// Run as: node web/e2e/audit-motion.ts <out.json>   (also prints a markdown table)
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? "motion.json";

/** What motion.yaml asks for, per class that plays: full motion, then less motion. Distances in px, at 1440. */
type Want = { ms: number; delay?: number; px?: number; scale?: [number, number]; lessMs: number; lessDelay?: number };
const WANT: Record<string, { moment: string; want: Want; vw?: number; settle?: number }> = {
  "mo-appear": { moment: "page-change, answer-stream, error", want: { ms: 160, px: 0, lessMs: 120 } },
  "mo-meet": { moment: "work-join, waiting-yes, add-drop, round-end", want: { ms: 520, px: 44, lessMs: 120 }, vw: 0.08, settle: 4 },
  "mo-meet-first": { moment: "first-run", want: { ms: 900, px: 80, lessMs: 120 }, vw: 0.12, settle: 4 },
  "mo-tick": { moment: "waiting-yes, round-end", want: { ms: 420, delay: 286, px: 0, lessMs: 120, lessDelay: 66 } },
  "mo-pop": { moment: "timeline-pick, first-run", want: { ms: 420, px: 0, scale: [0.6, 1.15], lessMs: 120 } },
  "mo-claim-drawn": { moment: "answer-checked", want: { ms: 420, px: 0, lessMs: 120 } },
  "mo-note": { moment: "answer-checked", want: { ms: 420, px: 12, lessMs: 120 } },
  "mo-source": { moment: "source-open", want: { ms: 420, px: 28, lessMs: 120 } },
  "mo-exact": { moment: "source-open", want: { ms: 420, delay: 180, px: 0, lessMs: 120, lessDelay: 0 } },
  "mo-closer": { moment: "timeline-zoom", want: { ms: 600, px: 0, scale: [0.74, 1], lessMs: 120 } },
  "mo-further": { moment: "timeline-zoom", want: { ms: 600, px: 0, scale: [1, 1.26], lessMs: 120 } },
  "mo-pin": { moment: "timeline-pick", want: { ms: 420, px: 0, lessMs: 120 } },
  "mo-map-picked": { moment: "map-focus", want: { ms: 420, px: 0, scale: [0.95, 1.04], lessMs: 120 } },
  "mo-map-line": { moment: "map-focus", want: { ms: 600, px: 0, lessMs: 120 } },
  "mo-turn": { moment: "theme-switch", want: { ms: 600, px: 0, lessMs: 120 } },
  "mo-wait": { moment: "model-wait", want: { ms: 160, delay: 240, px: 0, lessMs: 120, lessDelay: 240 } },
  "mo-wait-twin": { moment: "model-wait", want: { ms: 2600, delay: 240, px: 5, lessMs: 0 } },
};
/** Moments moved by a transition or by Deck.tsx from the tokens: the tokens they read. */
const TOKENS: Record<string, { moment: string; full: string; less: string }> = {
  "--mo-touch": { moment: "controls (a press)", full: "80ms", less: "0ms" },
  "--mo-quick": { moment: "claim-link, controls, add-drop while held, card-throw next card", full: "160ms", less: "120ms" },
  "--mo-open": { moment: "card-back, card-later, card-swap", full: "420ms", less: "120ms" },
  "--mo-press": { moment: "controls (a press)", full: "0.97", less: "1" },
  "--mo-tilt": { moment: "card-throw", full: "6deg", less: "0deg" },
  "--mo-step": { moment: "card-throw (the next card)", full: "min(80px, 12vw)", less: "0px" },
  "--mo-settle": { moment: "card-back", full: "4px", less: "0px" },
};

type Mode = "full" | "computer-asks-less" | "switch-reduce" | "full-overrides-computer";
const MODES: Mode[] = ["full", "computer-asks-less", "switch-reduce", "full-overrides-computer"];
const lessMode = (m: Mode) => m === "computer-asks-less" || m === "switch-reduce";

const server = spawn(process.execPath, ["--no-warnings", path.join(here, "audit-serve.ts"), "motion-code"], { stdio: ["ignore", "pipe", "inherit"] });
const started: { url: string; start: string } = await new Promise((resolve, reject) => {
  let buf = "";
  server.stdout.on("data", (d: Buffer) => {
    buf += d.toString();
    const line = buf.split("\n").find((l) => l.startsWith("{"));
    if (line) resolve(JSON.parse(line));
  });
  server.on("exit", (c) => reject(new Error(`audit-serve ended (${c})`)));
});

const browser = await chromium.launch({ args: ["--disable-gpu"] });
const rows: Record<string, unknown>[] = [];
const tokenRows: Record<string, unknown>[] = [];
try {
  for (const width of [1440, 390]) {
    for (const mode of MODES) {
      const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 }, reducedMotion: mode === "full" ? "no-preference" : mode === "switch-reduce" ? "no-preference" : "reduce" });
      await page.goto(started.start);
      await page.waitForSelector("main");
      await page.evaluate((m) => {
        if (m === "switch-reduce") document.documentElement.dataset.motion = "reduce";
        else if (m === "full-overrides-computer") document.documentElement.dataset.motion = "full";
        else delete document.documentElement.dataset.motion;
      }, mode);
      for (const [cls] of Object.entries(WANT)) {
        const got = await page.evaluate(async (c) => {
          const el = document.createElement("div");
          el.textContent = "Made-up words";
          el.style.cssText = "position:fixed;left:200px;top:200px;width:120px;height:40px;background:var(--paper, #fff)";
          el.className = c;
          document.querySelector("main")!.appendChild(el);
          const anims = el.getAnimations();
          if (anims.length === 0) { el.remove(); return { plays: false }; }
          const a = anims[0];
          const t = a.effect!.getComputedTiming();
          const ms = Number(t.duration) || 0;
          const delay = t.delay ?? 0;
          a.pause();
          const base = el.getBoundingClientRect();
          let px = 0, sMin = 1, sMax = 1;
          for (let i = 0; i <= 60; i++) {
            a.currentTime = delay + (ms * i) / 60;
            const r = el.getBoundingClientRect();
            const sx = r.width / 120, sy = r.height / 40;
            // Travel is how far the middle goes; growing around the middle is not travel.
            const dx = Math.abs(r.left + r.width / 2 - (base.left + base.width / 2));
            const dy = Math.abs(r.top + r.height / 2 - (base.top + base.height / 2));
            px = Math.max(px, dx, dy);
            sMin = Math.min(sMin, sx, sy); sMax = Math.max(sMax, sx, sy);
          }
          el.remove();
          return { plays: true, ms, delay, iterations: t.iterations, px: Math.round(px * 10) / 10, scale: [Math.round(sMin * 100) / 100, Math.round(sMax * 100) / 100] };
        }, cls);
        rows.push({ width, mode, cls, ...got });
      }
      const toks = await page.evaluate((names) => names.map((n) => [n, getComputedStyle(document.documentElement).getPropertyValue(n).trim()]), Object.keys(TOKENS));
      for (const [n, v] of toks) tokenRows.push({ width, mode, token: n, value: v });
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.kill("SIGTERM");
}

/** Judge each row against motion.yaml: time and distance kept; with less motion, nothing travels or grows. */
const verdicts = rows.map((r: any) => {
  const w = WANT[r.cls];
  const less = lessMode(r.mode);
  const fails: string[] = [];
  if (less) {
    if (w.want.lessMs === 0) { if (r.plays) fails.push("still plays"); }
    else {
      if (!r.plays) fails.push("does not play");
      else {
        if (Math.abs(r.ms - w.want.lessMs) > 1) fails.push(`${r.ms} ms, wants ${w.want.lessMs}`);
        if (w.want.lessDelay !== undefined && Math.abs(r.delay - w.want.lessDelay) > 1) fails.push(`delay ${r.delay}, wants ${w.want.lessDelay}`);
        if (r.px > 0.5) fails.push(`travels ${r.px} px`);
        if (r.scale[0] < 0.995 || r.scale[1] > 1.005) fails.push(`grows ${r.scale.join("-")}`);
      }
    }
  } else {
    if (!r.plays) fails.push("does not play");
    else {
      if (Math.abs(r.ms - w.want.ms) > 1) fails.push(`${r.ms} ms, wants ${w.want.ms}`);
      if (w.want.delay !== undefined && Math.abs(r.delay - w.want.delay) > 1) fails.push(`delay ${r.delay}, wants ${w.want.delay}`);
      const wantPx = (w.vw ? Math.min(w.want.px!, w.vw * r.width) : w.want.px!) + (w.settle ?? 0); // the span it covers: its gap, plus the 4 px it goes on past its place
      // The twin's half travels its gap and settles 4 px past its place; a source or note travels its own distance.
      if (wantPx > 0 && (r.px < wantPx - 1 || r.px > wantPx + 1)) fails.push(`travels ${r.px} px, wants ${wantPx}`);
      if (wantPx === 0 && !w.want.scale && r.px > 0.5) fails.push(`travels ${r.px} px, wants none`);
      if (w.want.scale && (Math.abs(r.scale[0] - w.want.scale[0]) > 0.02 || Math.abs(r.scale[1] - w.want.scale[1]) > 0.02)) fails.push(`scale ${r.scale.join("-")}, wants ${w.want.scale.join("-")}`);
    }
  }
  return { ...r, moment: w.moment, ok: fails.length === 0, why: fails.join("; ") };
});
/** Equal as CSS values: '.16s' is '160ms', '.97' is '0.97'; anything else is compared as written. */
function sameValue(got: string, want: string): boolean {
  const n = (v: string) => {
    const m = /^(-?[\d.]+)(ms|s|px|deg)?$/.exec(v.trim());
    if (!m) return v.replace(/\s/g, "");
    const x = Number(m[1]) * (m[2] === "s" ? 1000 : 1);
    return `${Math.round(x * 1000) / 1000}${m[2] === "s" ? "ms" : m[2] ?? ""}`;
  };
  return n(got) === n(want);
}
const tokenVerdicts = tokenRows.map((t: any) => {
  const want = lessMode(t.mode) ? TOKENS[t.token].less : TOKENS[t.token].full;
  return { ...t, moment: TOKENS[t.token].moment, want, ok: sameValue(t.value, want) };
});
fs.writeFileSync(out, JSON.stringify({ measuredAt: new Date().toISOString(), animations: verdicts, tokens: tokenVerdicts }, null, 2));
const bad = [...verdicts, ...tokenVerdicts].filter((v) => !v.ok);
console.log(`| width | mode | class | moment | ms | delay | travel px | scale | ok |\n|---|---|---|---|---|---|---|---|---|`);
for (const v of verdicts) console.log(`| ${v.width} | ${v.mode} | ${v.cls} | ${v.moment} | ${v.plays ? v.ms : "none"} | ${v.plays ? v.delay : ""} | ${v.plays ? v.px : ""} | ${v.plays ? v.scale.join("-") : ""} | ${v.ok ? "yes" : "NO: " + v.why} |`);
console.log(`\n${verdicts.length} animation checks, ${tokenVerdicts.length} token checks, ${bad.length} failing`);
for (const b of bad) console.log("FAIL", JSON.stringify(b));
process.exit(bad.length ? 1 : 0);
