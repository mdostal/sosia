// The served window for e2e: serve.ts on a made-up twin, the test's own child.
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { test as base, type Page } from "@playwright/test";

import type { Scenario } from "./serve.ts";

export interface Served {
  url: string;
  code: string;
  typed: string;
  /** Where the made-up twin is put when the window asks to look at it. */
  demoHome: string;
  /** "journey" only: the stand-in reader's address, in OpenAI's format. */
  readerAddress?: string;
  /** "release-d" only: expected number of free non-close papers read on the rich career. */
  expectedRead?: number;
  /** The website scenarios only: the server, for a test that stops it, and what it then leaves behind. */
  pid?: number;
  folders?: string[];
  /** "own" and "own-asked": where the made-up GigRadar and the twin are. */
  gigradar?: { source: string; gigradar: string; home: string };
  /** Each piece's address: by its name for "pieces", "places" and "questions", by its kind and case for "held-everywhere". */
  links?: Record<string, string>;
}

const SERVE = fileURLToPath(new URL("./serve.ts", import.meta.url));

/** Starts serve.ts for one scenario; the test's own child, stopped after it. */
export const test = base.extend<{ serve: (scenario: Scenario) => Promise<Served> }>({
  serve: async ({}, use) => {
    const children: ChildProcess[] = [];
    await use(async (scenario) => {
      const child = spawn(process.execPath, ["--no-warnings", SERVE, scenario], { stdio: ["ignore", "pipe", "inherit"] });
      children.push(child);
      const line = await new Promise<string>((resolve, reject) => {
        createInterface({ input: child.stdout! }).once("line", resolve);
        child.once("exit", (code) => reject(new Error(`serve.ts ${scenario} ended with ${code}`)));
      });
      return JSON.parse(line) as Served;
    });
    await Promise.all(
      children.map(
        (child) =>
          new Promise<void>((resolve) => {
            if (child.exitCode !== null || child.signalCode !== null) return resolve();
            child.once("exit", () => resolve());
            child.kill("SIGTERM");
          }),
      ),
    );
  },
});

export async function openWindow(page: Page, served: Served): Promise<void> {
  await page.goto(`${served.url}#${served.code}`);
}


/**
 * Wait until nothing is still fading or sliding in, so axe measures the colours as they end up. A page that is still
 * opening fades in only when it has come, so that comes first; one a test holds back on purpose is not waited for long.
 */
export async function still(page: Page): Promise<void> {
  await page.locator(".pg-wait").first().waitFor({ state: "hidden", timeout: 3_000 }).catch(() => undefined);
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
}
