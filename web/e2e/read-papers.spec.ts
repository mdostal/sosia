// Read my papers on Add and Home (rt-74 / PANT-4869) against the real server and a stand-in reader.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

async function openAdd(page: Page) {
  await page.getByRole("navigation").getByRole("link", { name: "Add" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Give your twin something to learn from" })).toBeVisible();
}

async function openHome(page: Page) {
  await page.getByRole("navigation").getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your twin" })).toBeVisible();
}

test("before start: shows counts, certs without leaking held names, close versions, Escape, and holding drops count", async ({ page, serve }) => {
  await openWindow(page, await serve("reading"));
  await openAdd(page);

  const section = page.getByRole("region", { name: "Read my papers" });
  await expect(section.getByRole("heading", { name: "Read 4 papers" })).toBeVisible();
  // Local stand-in address must say "the model on this computer", never "your Claude".
  await expect(section).toContainText("the model on this computer");
  await expect(section).not.toContainText("your Claude");

  // Held paper names and secret words must never appear inside Read my papers.
  await expect(section).not.toContainText("nadia-private-diary.txt");
  await expect(section).not.toContainText("kiln-inspection-cert.pdf");
  await expect(section).not.toContainText("SECRET_HELD_WORD_42");
  await expect(section).not.toContainText("SECRET_CERT_WORD_99");

  // What is in: certificates missing/held + site note + no pre-rt-70/rt-103 buttons.
  await expect(section).toContainText("Harbour safety");
  await expect(section).toContainText("The certificate itself is not on file.");
  await expect(section).toContainText("Kiln inspection");
  await expect(section).toContainText("held, not shown");
  await expect(section).toContainText("Add another page by its address.");
  await expect(section.getByRole("button", { name: /Find its pages/i })).toHaveCount(0);
  await expect(section.getByRole("button", { name: /Type it in/i })).toHaveCount(0);

  // Open the paper list, inspect Close versions, hold one paper from Going, then close with Escape.
  const seeBtn = section.getByRole("button", { name: "See which papers" });
  await seeBtn.click();
  const underHeading = section.getByRole("heading", { name: "Which papers are read" });
  await expect(underHeading).toBeVisible();
  await expect(underHeading).toBeFocused();

  await section.getByRole("button", { name: /^Close versions/i }).click();
  await expect(section).toContainText("nadia-resume-short.txt");
  await expect(section).toContainText("Offered, not read. Close to nadia-resume-2025.txt, which is longer.");

  await section.getByRole("button", { name: /^Going/i }).click();
  await section.getByRole("button", { name: "Hold this paper: glaze-notes.txt" }).click();
  await expect(section.getByRole("heading", { name: "Read 3 papers" })).toBeVisible();

  await section.getByRole("button", { name: /^Held \(/i }).click();
  await expect(section).toContainText("held, not shown");

  await page.keyboard.press("Escape");
  await expect(underHeading).toHaveCount(0);
  await expect(seeBtn).toBeFocused();
});

test("keyboard flow: start -> Home status -> deep link back -> Stop -> Go on -> receipt without 0 lines -> Home receipt Close", async ({ page, serve }) => {
  await openWindow(page, await serve("reading"));
  await openAdd(page);

  const section = page.getByRole("region", { name: "Read my papers" });
  const startBtn = section.getByRole("button", { name: "Read my papers" });
  await expect(startBtn).toBeVisible();

  // Keyboard activation moves focus to Stop.
  await startBtn.focus();
  await page.keyboard.press("Enter");
  const stopBtn = section.getByRole("button", { name: "Stop" });
  await expect(section.getByRole("heading", { name: /Reading paper \d+ of 4/ })).toBeVisible();
  await expect(stopBtn).toBeFocused();
  await expect(section.getByRole("progressbar")).toBeVisible();

  // Leave Add for Home while reading runs: Home shows one-line status linking to #/add?read=1.
  await openHome(page);
  const homeLine = page.getByRole("region", { name: "Reading your papers" });
  await expect(homeLine).toBeVisible();
  const seeReading = homeLine.getByRole("link", { name: "See reading" });
  await expect(seeReading).toHaveAttribute("href", "#/add?read=1");

  // Click See reading -> lands on Add with #read-now focused.
  await seeReading.click();
  await expect(section.locator("#read-now")).toBeFocused();

  // Stop reading -> focus moves to Go on; Home hides status when stopped by owner.
  await section.getByRole("button", { name: "Stop" }).click();
  await expect(section.getByRole("heading", { name: /Stopped at paper \d+ of 4/ })).toBeVisible();
  const goOnBtn = section.getByRole("button", { name: "Go on" });
  await expect(goOnBtn).toBeFocused();

  await openHome(page);
  await expect(page.getByRole("region", { name: "Reading your papers" })).toHaveCount(0);

  // Return to Add, press Go on -> finishes with receipt (passes shut: never "0 lines").
  await openAdd(page);
  await section.getByRole("button", { name: "Go on" }).click();
  await expect(section.getByRole("heading", { name: "All 4 papers are read" })).toBeVisible({ timeout: 15_000 });
  await expect(section).not.toContainText(/0 lines|taken in automatically/i);
  await expect(section.getByRole("link", { name: /open questions waiting for you/i })).toHaveAttribute("href", "#/waiting");
  await expect(section.getByRole("link", { name: /facts with one source so far/i })).toHaveAttribute("href", "#/record?view=facts&sort=proof");

  // Home shows finished receipt until closed, and stays closed on reload.
  await openHome(page);
  const doneLine = page.getByRole("region", { name: "Reading finished" });
  await expect(doneLine).toBeVisible();
  await expect(doneLine).not.toContainText(/0 lines|taken in/i);
  await doneLine.getByRole("button", { name: "Close" }).click();
  await expect(doneLine).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Your twin" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Reading finished" })).toHaveCount(0);
});

test("phone 390px: reading card above What is in, sticky Stop bar sits above bottom nav without overlap, no overflow at 320px/1100px/200% text", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWindow(page, await serve("reading"));
  await openAdd(page);

  const section = page.getByRole("region", { name: "Read my papers" });
  await expect(section.getByRole("heading", { name: "Read 4 papers" })).toBeVisible();

  // Reading card sits above What is in on mobile.
  const nowBox = await section.locator(".now").boundingBox();
  const kindsBox = await section.locator(".kinds").boundingBox();
  expect(nowBox).not.toBeNull();
  expect(kindsBox).not.toBeNull();
  expect(nowBox!.y).toBeLessThan(kindsBox!.y);

  // Start reading and check sticky Stop bar above bottom nav (.bar) with zero overlap.
  await section.getByRole("button", { name: "Read my papers" }).click();
  await expect(section.getByRole("heading", { name: /Reading paper \d+ of 4/ })).toBeVisible();

  const stopbar = page.locator(".rp-stopbar");
  await expect(stopbar).toBeVisible();
  const stopBox = await stopbar.boundingBox();
  const navBox = await page.locator("nav.bar").boundingBox();
  expect(stopBox).not.toBeNull();
  expect(navBox).not.toBeNull();
  expect(stopBox!.y + stopBox!.height).toBeLessThanOrEqual(navBox!.y + 2);

  // Stop so it doesn't keep polling while we check widths.
  await stopbar.getByRole("button", { name: "Stop" }).click();
  await expect(section.getByRole("heading", { name: /Stopped at paper/ })).toBeVisible();

  // No horizontal overflow at 390, 320, 1100, and 200% text size.
  for (const width of [390, 320, 1100]) {
    await page.setViewportSize({ width, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `overflow at ${width}px`).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const overflow200 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow200).toBeLessThanOrEqual(1);
});

test("mirror mode shows mirror notice and no reading or holding controls", async ({ page, serve }) => {
  await openWindow(page, await serve("mirror"));
  await openAdd(page);

  const section = page.getByRole("region", { name: "Read my papers" });
  await expect(section.getByRole("heading", { name: "Your twin is a copy from GigRadar." })).toBeVisible();
  await expect(section.getByRole("button", { name: "Read my papers" })).toHaveCount(0);
  await expect(section.getByRole("button", { name: "Hold" })).toHaveCount(0);
});

for (const scheme of ["light", "dark"] as const) {
  test(`axe finds nothing serious on Read my papers (${scheme}, reduced motion)`, async ({ page, serve }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await openWindow(page, await serve("reading"));
    await openAdd(page);
    const section = page.getByRole("region", { name: "Read my papers" });
    await expect(section.getByRole("heading", { name: "Read 4 papers" })).toBeVisible();
    await section.getByRole("button", { name: "See which papers" }).click();
    await expect(section.getByRole("heading", { name: "Which papers are read" })).toBeVisible();
    await still(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}
