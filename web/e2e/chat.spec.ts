// Talking to the twin (story ap-17), on a made-up twin with a scripted model (serve.ts "chat").
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

async function talkTo(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Talk" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Talk to your twin" })).toBeVisible();
}

async function ask(page: Page, question: string): Promise<void> {
  await page.getByRole("textbox", { name: "Ask your twin" }).fill(question);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
}

test("a claim the twin can prove opens its source beside the answer, in one press", async ({ page, serve }) => {
  await openWindow(page, await serve("chat"));
  await talkTo(page);
  await ask(page, "What do I write every day?");
  const answer = page.getByRole("article", { name: /Answer to/ });
  await expect(answer).toHaveAttribute("aria-busy", "false");

  let steps = 0;
  await answer.getByRole("button", { name: /They write TypeScript every day/ }).click();
  steps += 1;
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("TypeScript");
  console.log(`chat.steps_to_a_source = ${steps}`);
  expect(steps).toBe(1);

  // The claim without a good link: between daggers, and it says why in words.
  const bad = answer.locator(".claim-bad");
  await expect(bad).toHaveText(/^†\s*They are faster than most builders\.\s*†$/);
  await expect(answer.getByText(/Not from your twin: /)).toBeVisible();
  // What was sent, and to whom.
  await expect(answer.getByText(/passages? from your twin (was|were) sent to made-up-large:8b on this computer/)).toBeVisible();

  await still(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("an answer still coming says it is not checked yet, and can be stopped", async ({ page, serve }) => {
  await openWindow(page, await serve("chat"));
  await talkTo(page);
  await ask(page, "Please wait for this one");
  const answer = page.getByRole("article", { name: /Answer to/ });
  await expect(answer).toContainText("Part of the answer.");
  await expect(answer.getByText("Not checked yet.")).toBeVisible();
  await expect(answer).toHaveAttribute("aria-busy", "true");
  await expect(page.getByTestId("announce")).toHaveText("");

  await page.getByRole("button", { name: "Stop" }).click();
  await expect(answer.getByText("Stopped. What came is kept.")).toBeVisible();
  await expect(answer).toContainText("Part of the answer.");
  await expect(page.getByTestId("announce")).toContainText("Part of the answer.");
});

test("an outside picture is never loaded and an outside link opens only after its address is shown", async ({ page, serve }) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("http://127.0.0.1")) outside.push(request.url());
  });
  await openWindow(page, await serve("chat"));
  await talkTo(page);
  await ask(page, "What is in the shop?");
  const answer = page.getByRole("article", { name: /Answer to/ });
  await expect(answer).toHaveAttribute("aria-busy", "false");

  await expect(answer.locator("img")).toHaveCount(0);
  await expect(answer.locator('a[href^="https://shop.example"]')).toHaveCount(0);
  await expect(answer.getByText(/A picture, not loaded/)).toBeVisible();
  await answer.getByRole("button", { name: "Show the address of the shop" }).click();
  await expect(answer.getByText("https://shop.example/frames")).toBeVisible();
  const open = answer.getByRole("link", { name: /Open https:\/\/shop\.example\/frames/ });
  await expect(open).toHaveAttribute("href", "https://shop.example/frames");
  await expect(open).toHaveAttribute("rel", /noopener/);
  expect(outside).toEqual([]);
});

test("with no model chosen, the chat leads to settings and to search", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await talkTo(page);
  await expect(page.getByRole("textbox", { name: "Ask your twin" })).toHaveCount(0);
  await page.getByRole("link", { name: /Search your record/ }).click();
  await expect(page).toHaveURL(/#\/record$/);
  await page.getByRole("link", { name: "Talk" }).click();
  await page.getByRole("link", { name: /Choose a model/ }).click();
  await expect(page).toHaveURL(/#\/settings#who$/);
  await still(page);
});
