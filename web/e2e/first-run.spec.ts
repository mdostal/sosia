// First run (ap-02) in the built window on the real server: a clean, made-up computer each time.
import fs from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

const twinMade = (page: Page) => expect(page.getByRole("region", { name: "Empty" })).toBeVisible();

/** The film starts once the window has loaded and asked the server; on a busy computer that takes more than 5 s (PANT-4121). */
const filmStarts = async (page: Page) => {
  const film = page.getByRole("region", { name: "The opening", exact: true });
  await expect(film).toBeVisible({ timeout: 20_000 });
  return film;
};

test("a clean computer: the film, the name, one empty twin — with the keyboard alone, in 3 screens", async ({ page, serve }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  const served = await serve("first");
  await openWindow(page, served);
  // first_run.screens: every screen seen until the twin exists.
  const screens: string[] = [];

  // 1. The opening film, Skip focused from the first frame.
  const film = await filmStarts(page);
  screens.push("opening");
  await expect(page.getByRole("button", { name: "Skip" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(film).toBeHidden();

  // 2. First run: only a name is asked.
  const name = page.getByLabel("What are you called?");
  await expect(name).toBeVisible();
  screens.push("first run");
  await expect(page.getByRole("textbox")).toHaveCount(1);
  await still(page);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  // Keyboard only: tab to the name, type it, tab to Make my twin, press it.
  await name.focus();
  await page.keyboard.type("Robin Vale");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Make my twin" })).toBeFocused();
  await page.keyboard.press("Enter");

  // 3. The twin: one, empty, and what can be done next.
  await twinMade(page);
  screens.push("your twin");
  await expect(page.getByRole("list", { name: "What you can do next" })).toContainText("sosia import gigradar");
  expect(screens.length).toBeLessThanOrEqual(3);
  expect(problems).toEqual([]);

  // A later start opens the twin at once: no film, no first run.
  await page.reload();
  await expect(page.getByRole("region", { name: "Empty" })).toBeVisible();
  await expect(page.getByRole("region", { name: "The opening", exact: true })).toHaveCount(0);
});

test("the made-up twin can be looked at and left; first run is back and its folder is gone", async ({ page, serve }) => {
  const served = await serve("none");
  await openWindow(page, served);
  await expect(page.getByRole("region", { name: "The opening", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Look at a made-up one first" }).click();
  const bar = page.getByRole("region", { name: "Made-up twin" });
  await expect(bar).toBeVisible();
  await expect(page.getByRole("list", { name: "In your twin" })).toContainText(/\d+\s*facts/);
  expect(fs.existsSync(served.demoHome)).toBe(true);
  await bar.getByRole("button", { name: /Leave it/ }).click();
  await expect(page.getByLabel("What are you called?")).toBeVisible();
  await expect(bar).toBeHidden();
  expect(fs.existsSync(served.demoHome)).toBe(false);
});

test("a twin already there opens at once", async ({ page, serve }) => {
  await openWindow(page, await serve("empty"));
  await twinMade(page);
  await expect(page.getByLabel("What are you called?")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "The opening", exact: true })).toHaveCount(0);
});

test("an empty twin offers a question to try and first steps; the question opens Talk, not sent (PANT-4409)", async ({ page, serve }) => {
  await openWindow(page, await serve("empty"));
  await twinMade(page);
  const steps = page.getByRole("list", { name: "First steps" });
  await expect(steps.getByRole("link", { name: "Add a file" })).toHaveAttribute("href", "#/add");
  await expect(steps.getByRole("link", { name: "Ask your twin something" })).toBeVisible();
  await page.getByRole("region", { name: "Try a question" }).getByRole("link").click();
  // The empty twin has no model yet: Talk says the question needs one, and asks nothing.
  await expect(page.getByText("To ask “What am I best at, and what shows it?”, your twin needs a model first.")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
});

test("with less motion the film is not played and the logo stands there", async ({ page, serve }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openWindow(page, await serve("first"));
  await expect(page.getByLabel("What are you called?")).toBeVisible();
  await expect(page.getByRole("region", { name: "The opening", exact: true })).toHaveCount(0);
  await expect(page.getByAltText(/Two people face each other/).first()).toBeVisible();
});

test("the film ends at once on a press, and plays again from Settings", async ({ page, serve }) => {
  // The whole first run and then Settings in one test: on a busy computer that takes more than 30 s (PANT-4300).
  test.slow();
  await openWindow(page, await serve("first"));
  const film = await filmStarts(page);
  await film.click({ position: { x: 20, y: 20 } });
  await expect(film).toBeHidden();
  await page.getByLabel("What are you called?").fill("Robin Vale");
  await page.getByRole("button", { name: "Make my twin" }).click();
  await twinMade(page);
  await page.goto(new URL("#/settings", page.url()).toString());
  // Settings shows the button once it has asked the server what is on this computer, which is slow on a busy one.
  const again = page.getByRole("button", { name: "Play the opening again" });
  await expect(again).toBeVisible({ timeout: 20_000 });
  await again.click();
  await expect(film).toBeVisible();
  await page.keyboard.press("x");
  await expect(film).toBeHidden();
  await expect(again).toBeFocused();
});

test("desktop refuses a wrong choice, opens a twin in place and saves independent switches", async ({ page, serve }) => {
  const served = await serve("desktop");
  await openWindow(page, served);
  const pick = page.getByRole("button", { name: "Use a twin on this computer" });
  await pick.click();
  await expect(page.getByRole("alert")).toContainText("twin.db");
  await pick.click();
  await twinMade(page);
  await page.goto(served.url + "#/settings");
  const section = page.getByRole("region", { name: "On this computer" });
  await expect(section).toContainText("/Robin");
  const login = section.getByRole("switch", { name: "Start at login" });
  const background = section.getByRole("switch", { name: /Keep running/ });
  await expect(login).not.toBeChecked();
  await expect(background).not.toBeChecked();
  await login.click();
  await expect(login).toBeChecked();
  await background.click();
  await expect(background).toBeChecked();
  await login.click();
  await expect(login).not.toBeChecked();
  await page.reload();
  await expect(background).toBeChecked();
  await expect(login).not.toBeChecked();
});
