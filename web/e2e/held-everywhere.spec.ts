// What only a held paper says, in the real window (PANT-5088): the drawn page of each kind of fact and the cards in
// Waiting, wide and on a phone, on a made-up twin. The list of every route and tool is src/__tests__/held-walk.test.ts.
import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";

import { SECRET } from "../../src/__tests__/held-walk-twin.ts";
import { openWindow, still, test } from "./fixture.ts";

for (const width of [1440, 390]) {
  test(`the drawn page says not shown, and nothing of the held paper, at ${width}`, async ({ page, serve }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    const served = await serve("held-everywhere");
    await openWindow(page, served);
    await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
    const facts = Object.entries(served.links!).filter(([name]) => / (?:mixed|oldyes)$/.test(name) || (name.endsWith(" kept") && `${name.split(" ")[0]} dropped` in served.links!));
    expect(facts.length).toBeGreaterThan(30);
    for (const [name, link] of facts) {
      await page.goto(`${new URL(served.url).origin}/#/record?open=${encodeURIComponent(link)}`);
      // The drawn page, and no panel beside it (finding 2 of the visual check).
      const panel = page.locator("article.opened.pg");
      await expect(panel.getByText(/not shown/i).first(), name).toBeVisible();
      await expect(panel.locator(".pg-wait"), name).toHaveCount(0);
      const words = await panel.innerText();
      expect(words, name).not.toMatch(SECRET);
      // Two things are truly not there, and may be said: the role that was joined has no employer, and no held paper here
      // could be the certificate itself (src/certificate-row.ts). Of everything else a held paper may say it.
      const said = words.replace("The certificate itself is not on file.", "").replace(name === "role kept" ? "employer not on file" : "\0", "");
      expect(said, name).not.toMatch(/not on file/i);
      if (name === "certification mixed") {
        await expect(panel).toContainText(/Number\s+Not shown/);
        await expect(panel).toContainText(/Given by\s+Not shown/);
        await still(page);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/panel-${width}.png` });
      }
      // Escape on a role's page goes back to its employer's: Close closes both.
      await panel.getByRole("button", { name: "Close", exact: true }).click();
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
