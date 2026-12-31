// Ask my twin (ap-31) on the site's own server: a whole chat with the
// keyboard alone, roles a screen reader reads, and axe in light and dark.
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import AxeBuilder from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";

const SERVE = fileURLToPath(new URL("./site-serve.ts", import.meta.url));

const test = base.extend<{ site: string }>({
  site: async ({}, use) => {
    const child: ChildProcess = spawn(process.execPath, ["--no-warnings", SERVE], { stdio: ["ignore", "pipe", "inherit"] });
    const line = await new Promise<string>((resolve, reject) => {
      createInterface({ input: child.stdout! }).once("line", resolve);
      child.once("exit", (code) => reject(new Error(`site-serve.ts ended with ${code}`)));
    });
    await use((JSON.parse(line) as { url: string }).url);
    await new Promise<void>((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once("exit", () => resolve());
      child.kill("SIGTERM");
    });
  },
});

test("a whole chat with the keyboard alone: ask, open a source, let me check, write to the owner", async ({ page, site }) => {
  await page.goto(site);
  await expect(page.getByText(/digital twin, not me/).first()).toBeVisible();
  await expect(page.getByText(/I can read these chats/)).toBeVisible();

  // The skip link is the first stop and lands on the question.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /Skip to/ })).toBeFocused();
  await page.keyboard.press("Enter");
  const question = page.getByRole("textbox", { name: "Ask something" });
  await expect(question).toBeFocused();

  await page.keyboard.type("Do you know glazes?");
  await page.keyboard.press("Enter");
  const log = page.getByRole("log");
  await expect(log).toContainText("I ran forty glaze test tiles");
  await expect(question).toBeFocused();

  // The source opens from the keyboard, and Escape brings focus back.
  const source = log.getByRole("button", { name: /Glaze test tiles/ });
  await source.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("region", { name: /Glaze test tiles/ });
  await expect(panel).toBeVisible();
  await expect(panel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(source).toBeFocused();

  // Not on file: let me check, never no, and the message form from the keyboard.
  await question.focus();
  await page.keyboard.type("Do you cast bronze?");
  await page.keyboard.press("Enter");
  await expect(log).toContainText("Let me check");
  const write = log.getByRole("button", { name: "Write to the real me" }).last();
  await write.focus();
  await page.keyboard.press("Enter");
  const form = page.getByRole("region", { name: "Write to the real me" });
  await expect(form).toBeFocused();
  // Tab walks the form in order: name, how to reach, message, send.
  await page.keyboard.press("Tab");
  await expect(page.getByLabel(/Your name/)).toBeFocused();
  await page.keyboard.type("Sam");
  await page.keyboard.press("Tab");
  await page.keyboard.type("sam@example.invalid");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Your message")).toBeFocused();
  await page.keyboard.type("Could we talk about a bronze piece?");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Send to me" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#message-status")).toHaveText(/Sent/);
});

test("asked whether it is a person, it says it is a digital twin", async ({ page, site }) => {
  await page.goto(site);
  const question = page.getByRole("textbox", { name: "Ask something" });
  await question.fill("Am I talking to a real person?");
  await question.press("Enter");
  await expect(page.getByRole("log")).toContainText("digital twin");
});

for (const scheme of ["light", "dark"] as const) {
  test(`axe finds nothing serious on the site, ${scheme}`, async ({ page, site }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(site);
    const question = page.getByRole("textbox", { name: "Ask something" });
    await question.fill("Do you know glazes?");
    await question.press("Enter");
    await expect(page.getByRole("log")).toContainText("glaze test tiles");
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });
}
