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

  // What is in: certificates missing/held + site note and its button + no pre-rt-103 buttons.
  await expect(section).toContainText("Harbour safety");
  await expect(section).toContainText("The certificate itself is not on file.");
  await expect(section).toContainText("Kiln inspection");
  await expect(section).toContainText("held, not shown");
  await expect(section).toContainText("Add another page by its address.");
  await expect(section.getByRole("button", { name: "Find its pages" }).or(section.getByRole("button", { name: "Find more pages" }))).toHaveCount(1);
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

  // Intercept close-version single read with HTTP 200 { ok: false, error } -> D79 alert, never marked "Read"
  await page.route("**/api/documents/*/read", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: false, error: { code: "no_model", message: "No model is chosen yet." } }),
    }),
  );
  await section.getByRole("button", { name: "Read this one" }).click();
  const closeAlert = section.locator("#under [role='alert']");
  await expect(closeAlert).toBeVisible();
  await expect(closeAlert).toContainText("No model is chosen yet.");
  await expect(closeAlert).toContainText("Nothing was changed.");
  await expect(closeAlert.getByRole("button", { name: /Try again/i })).toBeVisible();
  await expect(section.locator("#under").getByRole("button", { name: "Read", exact: true })).toHaveCount(0);
  await expect(section.locator("#under").getByRole("button", { name: "Read this one", exact: true })).toBeVisible();
  await page.unroute("**/api/documents/*/read");

  // Hold from Going: row stays mounted in place with "Let it go" focused, while card & Going count drop at once
  await section.getByRole("button", { name: /^Going/i }).click();
  await expect(section.getByRole("button", { name: "Going (4)" })).toBeVisible();
  await section.getByRole("button", { name: "Hold this paper: glaze-notes.txt" }).click();
  await expect(section.getByRole("heading", { name: "Read 3 papers" })).toBeVisible();
  await expect(section.getByRole("button", { name: "Going (3)" })).toBeVisible();
  const letGoInGoing = section.locator("#under").getByRole("button", { name: "Let it go: glaze-notes.txt" });
  await expect(letGoInGoing).toBeVisible();
  await expect(letGoInGoing).toBeFocused();

  // Switch to Held tab and release glaze-notes.txt (after 400ms per-paper hold cooldown):
  // row stays mounted in place with "Hold this paper" focused
  await section.getByRole("button", { name: /^Held \(/i }).click();
  await expect(section).toContainText("held, not shown");
  const releaseInHeld = section.locator("#under").getByRole("button", { name: "Let it go: glaze-notes.txt" });
  await expect(releaseInHeld).toBeVisible();
  await page.waitForTimeout(450);
  await releaseInHeld.click();
  const reholdInHeld = section.locator("#under").getByRole("button", { name: "Hold this paper: glaze-notes.txt" });
  await expect(reholdInHeld).toBeVisible();
  await expect(reholdInHeld).toBeFocused();
  await expect(section.getByRole("heading", { name: "Read 4 papers" })).toBeVisible();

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

  // Leave Add for Home while reading runs: Home shows one-line status linking to #/add?read=1 (without mo-appear).
  await openHome(page);
  const homeLine = page.getByRole("region", { name: "Reading your papers" });
  await expect(homeLine).toBeVisible();
  await expect(homeLine).not.toHaveClass(/\bmo-appear\b/);
  const seeReading = homeLine.getByRole("link", { name: "See reading" });
  await expect(seeReading).toHaveAttribute("href", "#/add?read=1");

  // Keyboard-activate See reading -> lands on Add with #read-now focused and visible focus ring.
  await seeReading.focus();
  await page.keyboard.press("Enter");
  const readNow = section.locator("#read-now");
  await expect(readNow).toBeFocused();
  const focusRing = await readNow.evaluate((el) => {
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(focusRing.style).not.toBe("none");
  expect(focusRing.width).toBeGreaterThanOrEqual(2);

  // Stop reading -> focus moves to Go on; Home hides status when stopped by owner.
  await section.getByRole("button", { name: "Stop" }).click();
  await expect(section.getByRole("heading", { name: /Stopped at paper \d+ of 4/ })).toBeVisible();
  const goOnBtn = section.getByRole("button", { name: "Go on" });
  await expect(goOnBtn).toBeFocused();

  await openHome(page);
  await expect(page.getByRole("region", { name: "Reading your papers" })).toHaveCount(0);

  // Return to Add, press Go on -> finishes with receipt (passes open: links to Taken in automatically) and Going (0).
  await openAdd(page);
  await section.getByRole("button", { name: "Go on" }).click();
  await expect(section.getByRole("heading", { name: "All 4 papers are read" })).toBeVisible({ timeout: 15_000 });
  await expect(section.getByRole("link", { name: /taken in automatically/i })).toHaveAttribute("href", "#/waiting?tab=auto");
  await expect(section.getByRole("link", { name: /open questions waiting for you/i })).toHaveAttribute("href", "#/waiting");
  await expect(section.getByRole("link", { name: /facts with one source so far/i })).toHaveAttribute("href", "#/record?view=facts&sort=proof");
  await section.getByRole("button", { name: "Which papers are read" }).click();
  await expect(section.getByRole("button", { name: "Going (0)" })).toBeVisible();

  // Home shows finished receipt (without mo-appear) until closed, and stays closed on reload.
  await openHome(page);
  const doneLine = page.getByRole("region", { name: "Reading finished" });
  await expect(doneLine).toBeVisible();
  await expect(doneLine).not.toHaveClass(/\bmo-appear\b/);
  await expect(doneLine.getByRole("link", { name: /taken in/i })).toHaveAttribute("href", "#/waiting?tab=auto");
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

  // Stop (after 400ms cooldown) so it doesn't keep polling while we check widths.
  await page.waitForTimeout(450);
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

test("all interactive buttons and links in .rp and .athome meet 44x44px touch targets at 1440px and 390px", async ({ page, serve }) => {
  const url = await serve("reading");
  await openWindow(page, url);

  async function checkTargets(selector: string, label: string) {
    const violations = await page.evaluate((sel) => {
      const root = document.querySelector(sel);
      if (!root) return [`missing root ${sel}`];
      const bad: string[] = [];
      for (const el of root.querySelectorAll<HTMLElement>("a, button")) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        if (rect.height < 43.5 || rect.width < 43.5) {
          bad.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim()}" => ${Math.round(rect.width)}x${Math.round(rect.height)}`);
        }
      }
      return bad;
    }, selector);
    expect(violations, `${label} touch target failures`).toEqual([]);
  }

  for (const vp of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(vp);
    await openAdd(page);
    const section = page.getByRole("region", { name: "Read my papers" });
    await expect(section.getByRole("heading", { name: "Read 4 papers" })).toBeVisible();
    await checkTargets(".rp", `Add .rp before list (${vp.width}px)`);

    // Open #under and verify Going, Held, and Close versions links/buttons
    await section.getByRole("button", { name: "See which papers" }).click();
    await expect(section.getByRole("heading", { name: "Which papers are read" })).toBeVisible();
    await checkTargets(".rp", `Add .rp Going tab (${vp.width}px)`);

    await section.getByRole("button", { name: /^Held \(/i }).click();
    await checkTargets(".rp", `Add .rp Held tab (${vp.width}px)`);

    await section.getByRole("button", { name: /^Close versions/i }).click();
    await checkTargets(".rp", `Add .rp Close versions tab (${vp.width}px)`);

    await section.getByRole("button", { name: "Close list" }).click();
  }

  // Start reading, then check .athome on Home at both 1440px and 390px
  await page.setViewportSize({ width: 1440, height: 900 });
  const section = page.getByRole("region", { name: "Read my papers" });
  await section.getByRole("button", { name: "Read my papers" }).click();
  await expect(section.getByRole("heading", { name: /Reading paper \d+ of 4/ })).toBeVisible();

  await openHome(page);
  await expect(page.getByRole("region", { name: "Reading your papers" })).toBeVisible();
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(vp);
    await checkTargets(".athome", `Home .athome (${vp.width}px)`);
  }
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
