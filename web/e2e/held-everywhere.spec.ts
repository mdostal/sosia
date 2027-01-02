// What only a held paper says, in the real window (PANT-5088): the source panel of each kind of fact and the cards in
// Waiting, wide and on a phone, on a made-up twin. The list of every route and tool is src/__tests__/held-walk.test.ts.
import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";

import { SECRET } from "../../src/__tests__/held-walk-twin.ts";
import { openWindow, still, test } from "./fixture.ts";

for (const width of [1440, 390]) {
  test(`the source panel says not shown, and nothing of the held paper, at ${width}`, async ({ page, serve }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    const served = await serve("held-everywhere");
    await openWindow(page, served);
    await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
    const facts = Object.entries(served.links!).filter(([name]) => / (?:mixed|oldyes)$/.test(name) || (name.endsWith(" kept") && `${name.split(" ")[0]} dropped` in served.links!));
    expect(facts.length).toBeGreaterThan(30);
    for (const [name, link] of facts) {
      await page.goto(`${new URL(served.url).origin}/#/record?open=${encodeURIComponent(link)}`);
      const panel = page.getByRole("complementary", { name: "Source" });
      await expect(panel.getByText("One of its sources is held. What only that source says is not shown."), name).toBeVisible();
      const words = await panel.innerText();
      expect(words, name).not.toMatch(SECRET);
      expect(words, name).not.toMatch(/not on file/i);
      if (name === "certification mixed") {
        await expect(panel).toContainText("Giver: Not shown · Number: Not shown · Earned date not shown · Expiry not shown");
        await still(page);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/panel-${width}.png` });
      }
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
    }
  });

  test(`the cards in Waiting say not shown, and nothing of the held paper, at ${width}`, async ({ page, serve }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    const served = await serve("held-everywhere");
    await openWindow(page, served);
    await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
    await page.goto(`${new URL(served.url).origin}/#/waiting`);
    await expect(page.getByRole("heading", { level: 1, name: /wait for your yes/ })).toBeVisible();
    const main = page.locator("main"), more = page.getByRole("button", { name: /^Show more|^Show the next/ });
    await still(page);
    let all = await main.innerText();
    for (let i = 0; i < 12 && (await more.count()); i += 1) {
      await more.first().click();
      await still(page);
      all += await main.innerText();
    }
    expect(all).not.toMatch(SECRET);
    await expect(main).toContainText("On file, with years that are not shown");
    await expect(main).toContainText("On file: not shown.");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) {
      await page.getByText("On file: not shown.").first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.SHOTS}/waiting-${width}.png` });
    }
  });
}
