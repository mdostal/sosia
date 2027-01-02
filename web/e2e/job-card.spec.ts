// Job cards on Waiting (rt-18, Briefs E & F): all 13 states, deep links, mirror copy,
// keyboard-only flow, viewports/200% text/targets, light & dark, reduced motion, and strict axe-core.
// Made-up twins only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

async function openWaiting(page: Page, url: Parameters<typeof openWindow>[1], hash = "#/waiting"): Promise<void> {
  await openWindow(page, url);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
  await page.evaluate((target) => {
    window.location.hash = target;
  }, hash);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

function cardNamed(page: Page, name: string): Locator {
  return page.locator("article.jc-card").filter({ has: page.getByRole("heading", { level: 2, name, exact: true }) });
}

test("states: full, one source, disputed, which stay, giver, No employer named, saved, and undone (takes back ties and ends)", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWaiting(page, await serve("job-cards"));

  const section = page.getByRole("region", { name: "Job cards" });
  await expect(section.locator("article.jc-card")).toHaveCount(3);

  // 1. Full card (Gullwing Ferries): multiple sections, sources margin, one source unticked, disputed inline question.
  const gullwing = cardNamed(page, "Gullwing Ferries");
  await expect(gullwing).toBeVisible();
  await expect(gullwing.getByRole("checkbox", { name: "Systems developer" })).toBeChecked();
  await expect(gullwing.getByRole("checkbox", { name: "Ledgerline" })).toBeChecked();
  await expect(gullwing.getByRole("checkbox", { name: "Harbour timetable" })).toBeChecked();
  await expect(gullwing.getByRole("checkbox", { name: "North Bay Council" })).toBeChecked();

  // 2. One source: ticked by default (D64), says "one source so far".
  const oneSourceBox = gullwing.getByRole("checkbox", { name: "Cut boarding wait in half" });
  await expect(oneSourceBox).toBeChecked();
  await expect(gullwing).toContainText("one source so far");

  // 3. Disputed: inline dates question for Night dispatch lead; no checkbox.
  const disputedLine = gullwing.locator("li.pg-line").filter({ hasText: "Night dispatch lead" });
  await expect(disputedLine).toContainText("Your sources give different dates for this line.");
  await expect(disputedLine.getByRole("checkbox")).toHaveCount(0);
  await expect(disputedLine.getByRole("region", { name: /Which one is right\?/ })).toBeVisible();

  // Verify 2-column side-by-side .qb-sides layout at 1440px (Brief F).
  const sideBoxes1440 = await disputedLine.locator(".qb-side").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), top: Math.round(r.top) };
    }),
  );
  expect(sideBoxes1440.length).toBe(2);
  expect(sideBoxes1440[1]!.left).toBeGreaterThan(sideBoxes1440[0]!.left);
  expect(Math.abs(sideBoxes1440[1]!.top - sideBoxes1440[0]!.top)).toBeLessThan(8);

  // Sources margin: clicking [1] opens passage in margin; Open the paper opens SourcePanel; Escape restores focus.
  const firstRef = gullwing.locator("button.pg-ref").first();
  await firstRef.click();
  const openPaperBtn = gullwing.locator(".pg-margin").getByRole("button", { name: "Open the paper" }).first();
  await expect(openPaperBtn).toBeVisible();
  await openPaperBtn.click();
  const sourcePanel = page.getByRole("complementary", { name: "Source" });
  await expect(sourcePanel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sourcePanel).toBeHidden();
  await expect(openPaperBtn).toBeFocused();

  // 4. Which stay: Moorhen Press shows inline which_stay question for Inkpress.
  const moorhen = cardNamed(page, "Moorhen Press");
  await expect(moorhen).toBeVisible();
  await expect(moorhen).toContainText("This fits more than one stay at this employer. Which stay was it?");

  // 5. Giver: Harbour Guild stands as a certificate giver card with its certificate.
  const guild = cardNamed(page, "Harbour Guild");
  await expect(guild).toBeVisible();
  await expect(guild).toContainText("Certificate giver");
  await expect(guild).toContainText("Harbour Safety Level 2");

  // 6. Live refresh on answering disputed dates question (no page reload!) + Question Undo + Something else custom range.
  const yesBtn = gullwing.getByRole("button", { name: /^Yes to \d+ lines?$/ });
  const beforeYesText = (await yesBtn.textContent()) ?? "";
  const beforeCount = Number(beforeYesText.match(/\d+/)?.[0] ?? 0);
  expect(beforeCount).toBeGreaterThan(0);

  const chooseBtn = disputedLine.getByRole("button", { name: /^Choose / }).first();
  await expect(chooseBtn).toBeVisible();
  await chooseBtn.click();
  // Live refresh makes Night dispatch lead tickable & ticked, increments Yes count, AND keeps Question Undo receipt!
  await expect(disputedLine.getByRole("checkbox", { name: "Night dispatch lead" })).toBeChecked();
  await expect(gullwing.getByRole("button", { name: `Yes to ${beforeCount + 1} lines` })).toBeVisible();
  await expect(disputedLine.getByRole("button", { name: "Undo" })).toBeVisible();

  // Question Undo restores disputed dates question live without reload!
  await disputedLine.getByRole("button", { name: "Undo" }).click();
  await expect(disputedLine.getByRole("checkbox")).toHaveCount(0);
  await expect(disputedLine).toContainText("Undone. Everything is back as it was.");
  await expect(gullwing.getByRole("button", { name: `Yes to ${beforeCount} lines` })).toBeVisible();

  // Something else custom date range (2010–2013) saves directly and supports Undo cleanly!
  await disputedLine.getByRole("button", { name: "Something else" }).click();
  await disputedLine.getByLabel(/Other dates/i).fill("2010–2013");
  await disputedLine.getByRole("button", { name: "Save" }).click();
  // An answer and no yes: the line waits on, tickable, for theirs.
  await expect(gullwing).toContainText("Saved: 2010–2013");
  await expect(disputedLine.getByRole("checkbox", { name: "Night dispatch lead" })).toBeChecked();
  await gullwing.locator(".jc-unmatched-receipt, .jc-after").getByRole("button", { name: "Undo" }).first().click();
  await expect(disputedLine.getByRole("button", { name: /^Choose / }).first()).toBeVisible();

  // Re-answer via Choose so the card save includes Night dispatch lead too.
  await disputedLine.getByRole("button", { name: /^Choose / }).first().click();
  await expect(disputedLine.getByRole("checkbox", { name: "Night dispatch lead" })).toBeChecked();

  // 7. Saved: press Yes on Gullwing Ferries (saves role + tie + project + client + employer), focus moves to receipt.
  await gullwing.getByRole("button", { name: `Yes to ${beforeCount + 1} lines` }).click();
  const receiptHeading = page.getByRole("heading", { name: /Saved \d+ lines? for Gullwing Ferries\./ });
  await expect(receiptHeading).toBeVisible();
  await expect(receiptHeading).toBeFocused();
  const receiptCard = page.locator("article.jc-saved").filter({ has: receiptHeading });
  await expect(receiptCard).toContainText("Undo is here until you leave this page.");

  // 8. Undone: press Undo -> takes back ALL saved lines (including ties & ends), announces Undone, focuses card heading.
  await receiptCard.getByRole("button", { name: "Undo" }).click();
  await expect(gullwing).toContainText("Undone. Everything is back as it was.");
  await expect(gullwing.getByRole("heading", { level: 2, name: "Gullwing Ferries", exact: true })).toBeFocused();
  await expect(gullwing.getByRole("checkbox", { name: "Systems developer" })).toBeChecked();
  await expect(gullwing.getByRole("checkbox", { name: "Ledgerline" })).toBeChecked();

  // Verify on reload that the twin truly took back both ties AND ends (still waiting).
  await page.reload();
  const gullwingAfter = cardNamed(page, "Gullwing Ferries");
  await expect(gullwingAfter.getByRole("checkbox", { name: "Systems developer" })).toBeChecked();
  await expect(gullwingAfter.getByRole("checkbox", { name: "Ledgerline" })).toBeChecked();

  // 9. No employer named: Next three loads Larkspur Maps and No employer named.
  await page.getByRole("button", { name: "Next three" }).click();
  const noEmp = cardNamed(page, "No employer named");
  await expect(noEmp).toBeVisible();
  await expect(noEmp).toContainText("Open harbour almanac");
});

test("states: half done across reload, line changed (409), and not saved (Try again)", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWaiting(page, await serve("job-cards"));

  const gullwing = cardNamed(page, "Gullwing Ferries");
  const projectBox = gullwing.getByRole("checkbox", { name: "Harbour timetable" });
  await expect(projectBox).toBeChecked();
  await projectBox.uncheck();
  await expect(projectBox).not.toBeChecked();

  // Half done across reload: unticked line stays unticked and banner explains ticks were kept.
  await page.reload();
  const gullwingReloaded = cardNamed(page, "Gullwing Ferries");
  await expect(gullwingReloaded).toContainText("Your ticks from earlier are still here.");
  await expect(gullwingReloaded.getByRole("checkbox", { name: "Harbour timetable" })).not.toBeChecked();

  // Not saved: 500 error shows Try again and keeps ticks intact.
  await page.route("**/api/career-cards", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "internal", message: "boom" } }),
      });
      return;
    }
    await route.continue();
  });

  await gullwingReloaded.getByRole("button", { name: /^Yes to \d+ lines?$/ }).click();
  await expect(gullwingReloaded.getByRole("alert")).toContainText("Sosia could not save this just now. Nothing was changed.");
  await expect(gullwingReloaded.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(gullwingReloaded.getByRole("checkbox", { name: "Harbour timetable" })).not.toBeChecked();

  await page.unroute("**/api/career-cards");

  // Line changed: settle "North Bay Council" behind the scenes via the real API before clicking Try again.
  const changedKey = await page.evaluate(async () => {
    const key = sessionStorage.getItem("sosia-key") ?? "";
    const res = await fetch("/api/career-cards", { headers: { Authorization: `Bearer ${key}` } });
    const data = (await res.json()) as { cards: Array<{ employer: string; lines: Array<{ key: string; name: string }> }> };
    const card = data.cards.find((c) => c.employer === "Gullwing Ferries")!;
    const client = card.lines.find((l) => l.name === "North Bay Council")!;
    await fetch("/api/career-cards", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ lines: [{ key: client.key, yes: true }] }),
    });
    return client.key;
  });
  expect(changedKey).toBeTruthy();

  await gullwingReloaded.getByRole("button", { name: "Try again" }).click();
  await expect(gullwingReloaded).toContainText("This line is new, look again");
});

test("state: over 100 lines batches ends-first (100 saved, 30 fail) and recovers with Go on", async ({ page, serve }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWaiting(page, await serve("job-cards-130"));

  const card = cardNamed(page, "Bramblewick Cycles");
  await expect(card).toBeVisible();
  // A long card stands folded, and its yes covers only what is on the screen.
  await expect(card.getByRole("button", { name: "Yes to 10 lines" })).toBeVisible();
  await expect(card).toContainText("120 more are not shown, and not part of this yes.");
  await card.getByRole("button", { name: "Show all 130" }).click();
  await expect(card.getByRole("button", { name: "Yes to 130 lines" })).toBeVisible();

  let postCount = 0;
  await page.route("**/api/career-cards", async (route) => {
    if (route.request().method() === "POST") {
      postCount += 1;
      if (postCount === 2) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: { code: "internal", message: "stopped" } }),
        });
        return;
      }
    }
    await route.continue();
  });

  await card.getByRole("button", { name: "Yes to 130 lines" }).click();
  await expect(card.getByRole("alert")).toContainText("100 of 130 lines were saved. 30 could not be saved just now.", { timeout: 20_000 });
  const goOn = card.getByRole("button", { name: "Go on with the remaining 30" });
  await expect(goOn).toBeVisible();

  await page.unroute("**/api/career-cards");
  await goOn.click();
  const receiptHeading = page.getByRole("heading", { name: "Saved 130 lines for Bramblewick Cycles." });
  await expect(receiptHeading).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("article.jc-saved")).toContainText("Undo is here until you leave this page.");
});

test("state: nothing to ask shows Nothing asks for you. without legacy tabs or keys legend", async ({ page, serve }) => {
  await openWaiting(page, await serve("empty"));
  await expect(page.getByText("Nothing asks for you.")).toBeVisible();
  await expect(page.getByRole("group", { name: "Show as" })).toHaveCount(0);
  await expect(page.getByText(/Nothing here is true until you say so/)).toHaveCount(0);
});

test("deep links: #/waiting?card=s<id> puts a card outside the first three first with focus, and explains when already answered", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const served = await serve("job-cards");
  await openWaiting(page, served);

  // Confirm Larkspur Maps is NOT among the initial 3 cards.
  await expect(cardNamed(page, "Larkspur Maps")).toHaveCount(0);

  // Find Larkspur Maps' waiting suggestion id via POST /api/career-cards/next (outside the first three).
  const larkspurId = await page.evaluate(async () => {
    const key = sessionStorage.getItem("sosia-key") ?? "";
    const first = (await (await fetch("/api/career-cards", { headers: { Authorization: `Bearer ${key}` } })).json()) as {
      cards: Array<{ seen: string[] }>;
    };
    const seen = first.cards.flatMap((c) => c.seen);
    const next = (await (
      await fetch("/api/career-cards/next", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ seen }),
      })
    ).json()) as { cards: Array<{ employer: string; lines: Array<{ ids: number[] }> }> };
    const card = next.cards.find((c) => c.employer === "Larkspur Maps");
    return card?.lines[0]?.ids[0] ?? null;
  });
  expect(larkspurId).not.toBeNull();

  // Navigate directly to #/waiting?card=s<id> -> Larkspur Maps stands FIRST and has focus.
  await page.evaluate((id) => {
    window.location.hash = `#/waiting?card=s${id}`;
  }, larkspurId);

  const firstCard = page.locator("section.wait-cards article.jc-card").first();
  const larkspurHeading = firstCard.getByRole("heading", { level: 2, name: "Larkspur Maps", exact: true });
  await expect(larkspurHeading).toBeVisible();
  await expect(larkspurHeading).toBeFocused();
  await expect(firstCard).toContainText("Opened from your timeline");
  await expect(firstCard.getByRole("link", { name: "Back to timeline" })).toBeVisible();

  // Answer Larkspur Maps (already ticked under D64; press Yes).
  await expect(firstCard.getByRole("checkbox", { name: "Cartographer" })).toBeChecked();
  await firstCard.getByRole("button", { name: "Yes to 1 line" }).click();
  await expect(page.getByRole("heading", { name: "Saved 1 line for Larkspur Maps." })).toBeVisible();

  // Re-open the same deep link after it is answered -> explains it was answered meanwhile + shows other cards.
  await page.evaluate(() => {
    window.location.hash = "#/";
  });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate((id) => {
    window.location.hash = `#/waiting?card=s${id}`;
  }, larkspurId);
  const notice = page.getByText("This was already answered. Here are the cards still waiting.");
  await expect(notice).toBeVisible();
  await expect(notice).toBeFocused();
  await expect(cardNamed(page, "Gullwing Ferries")).toBeVisible();
});

test("mirror copy: Waiting opens cleanly, explains why it cannot write, and no card has a button", async ({ page, serve }) => {
  await openWaiting(page, await serve("waiting-mirror"));
  await expect(page.getByRole("region", { name: "GigRadar owns this" })).toBeVisible();
  await expect(page.locator("article.jc-card button")).toHaveCount(0);
  await expect(page.locator("article.jc-card input[type='checkbox']")).toHaveCount(0);
});

test("keyboard-only flow: tick, source panel open & Escape, question, Yes moves focus to receipt, Undo restores focus", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWaiting(page, await serve("job-cards"));

  const gullwing = cardNamed(page, "Gullwing Ferries");
  const projectBox = gullwing.getByRole("checkbox", { name: "Harbour timetable" });
  await projectBox.focus();
  await page.keyboard.press("Space");
  await expect(projectBox).not.toBeChecked();
  await page.keyboard.press("Space");
  await expect(projectBox).toBeChecked();

  // Tab to first source ref on a line, press Enter to unfold in margin, then open the paper and Escape back.
  const firstRef = gullwing.locator("button.pg-ref").first();
  await firstRef.focus();
  await page.keyboard.press("Enter");
  const openPaper = gullwing.getByRole("button", { name: "Open the paper" }).first();
  await openPaper.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(openPaper).toBeFocused();

  // Activate Yes with Enter -> focus moves to receipt heading.
  const yesBtn = gullwing.getByRole("button", { name: /^Yes to \d+ lines?$/ });
  await yesBtn.focus();
  await page.keyboard.press("Enter");
  const receiptHeading = page.getByRole("heading", { name: /Saved \d+ lines? for Gullwing Ferries\./ });
  await expect(receiptHeading).toBeVisible();
  await expect(receiptHeading).toBeFocused();

  // Activate Undo with Enter -> focus returns to card heading.
  const undoBtn = page.locator("article.jc-saved").getByRole("button", { name: "Undo" });
  await undoBtn.focus();
  await page.keyboard.press("Enter");
  await expect(gullwing.getByRole("heading", { level: 2, name: "Gullwing Ferries", exact: true })).toBeFocused();
});

test("layout, touch targets, 200% text, reduced motion, and strict axe-core (zero violations) in light and dark themes", async ({ page, serve }) => {
  const served = await serve("job-cards");
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWaiting(page, served);

  // Check overflow at 1440, 1100, 390, 320 and touch targets at 390.
  for (const width of [1440, 1100, 390, 320] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expect(cardNamed(page, "Gullwing Ferries")).toBeVisible();
    await still(page);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);

    if (width === 390) {
      const gullwing = cardNamed(page, "Gullwing Ferries");
      // Verify .qb-sides stacks into 1 column at 390px.
      const sideBoxes390 = await gullwing.locator(".qb-side").evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { left: Math.round(r.left), top: Math.round(r.top) };
        }),
      );
      expect(sideBoxes390.length).toBe(2);
      expect(sideBoxes390[1]!.top).toBeGreaterThan(sideBoxes390[0]!.top);
      const targets = [
        gullwing.locator(".jc-tick-wrap").first(),
        gullwing.locator("button.pg-ref").first(),
        gullwing.getByRole("button", { name: /^Yes to \d+ lines?$/ }),
        page.getByRole("button", { name: "That is enough for now" }),
        page.getByRole("button", { name: "Next three" }),
      ];
      for (const target of targets) {
        const box = (await target.boundingBox())!;
        expect(Math.max(box.width, box.height)).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    }
  }

  // 200% text size at 1440 and 390: zero horizontal overflow (set via CSSOM to respect strict CSP).
  for (const width of [1440, 390] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await expect(cardNamed(page, "Gullwing Ferries")).toBeVisible();
    await still(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `horizontal overflow at ${width}px with 200% text`).toBeLessThanOrEqual(0);
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });

  // Strict axe-core (ALL severities: zero violations) in BOTH light and dark modes + reduced motion.
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    const gullwing = cardNamed(page, "Gullwing Ferries");
    await expect(gullwing).toBeVisible();
    // Open a source passage so the unfolded margin is also audited by axe-core.
    await gullwing.locator("button.pg-ref").first().click();
    await still(page);

    const axe = await new AxeBuilder({ page }).analyze();
    expect(axe.violations, `axe violations in ${colorScheme} mode`).toEqual([]);
  }
});

test("a paper that could be one of several certificates: choose by keys, save, undo; narrow, wide, light and dark", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openWaiting(page, await serve("which-certificate"));
  const card = cardNamed(page, "Tidewell Institute"), asks = card.getByRole("group", { name: "Which certificate is this?" });
  await expect(asks.getByRole("radio")).toHaveCount(5);
  await expect(asks.getByRole("radio", { name: "Leave it waiting" })).toBeChecked();
  await expect(asks.getByRole("radio", { name: /look the same/ })).toHaveCount(2);

  for (const [colorScheme, width] of [["light", 1280], ["dark", 390], ["light", 320]] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 900 });
    await still(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    for (const label of await asks.locator("label").all()) expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    if (process.env.SOSIA_LOOK) await page.screenshot({ path: `${process.env.SOSIA_LOOK}/which-${colorScheme}-${width}.png`, fullPage: true });
  }

  await asks.getByRole("radio", { name: "Leave it waiting" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(asks.getByRole("radio", { name: /number HW-12/ })).toBeChecked();
  await card.getByRole("button", { name: "Yes to 1 line" }).click();
  await expect(page.getByText("Saved 1 line for Tidewell Institute.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(asks.getByRole("radio")).toHaveCount(5);
});
