// The notice of a new release, in the built window: it fits, it is readable, and its press asks for the restart.
import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";

import { openWindow, test } from "./fixture.ts";

for (const [name, scheme, width] of [["light", "light", 1280], ["dark", "dark", 1280], ["phone", "light", 390]] as const) {
  test(`the notice of a ready release, ${name}`, async ({ page, serve }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 800 });
    const sent: unknown[] = [];
    await page.route("**/api/update", (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { present: true, update: { state: "ready", version: "9.0.0" } } });
    });
    await openWindow(page, await serve("demo"));
    const notice = page.getByRole("region", { name: "Update" });
    await expect(notice).toContainText("Update available: Sosia 9.0.0 is ready.");
    expect((await new AxeBuilder({ page }).include(".update-note").analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/update-${name}.png` });
    await notice.getByRole("button", { name: "Restart now" }).click();
    await expect(notice).toContainText("Restarting Sosia…");
    await expect.poll(() => sent).toContainEqual({ restart: true });
  });
}
