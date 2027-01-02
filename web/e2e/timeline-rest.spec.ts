// The timeline at rest: what each job names, one bar for the same years, one line for a copy, large text. Made-up twins only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import type { Scenario } from "./serve.ts";
import { openWindow, still, test, type Served } from "./fixture.ts";

async function open(page: Page, serve: (s: Scenario) => Promise<Served>, scenario: Scenario, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  const served = await serve(scenario);
  await openWindow(page, served);
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
  await page.evaluate(() => (location.hash = "#/timeline"));
  await expect(page.getByRole("heading", { name: "Where you worked" })).toBeVisible();
  await expect(page.locator(".yu .skill").first()).toBeVisible();
}
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [1440, 390]) {
  test(`${width}: a project and a technology named in a job's row open under it; Back, Forward, reload and close keep the place`, async ({ page, serve }) => {
    await open(page, serve, "drawn-timeline", width);
    const row = page.locator("li[data-row-key]", { has: page.getByRole("heading", { level: 3, name: /Larkspur Maps/ }) });
    await expect(row.locator(".tl-holds-project")).toContainText(/and \d+ more/);
    const asked: string[] = [];
    page.on("request", (r) => void (/\/api\/opened\//.test(r.url()) && asked.push(r.url())));
    const project = row.getByRole("button", { name: /^Canal survey/ });
    const tech = row.locator(".tl-holds").getByRole("button", { name: /^Docklog/ });
    const title = page.locator("li[data-row-key] #tl-opened-page .pg-title");

    await project.press("Enter");
    await expect(title).toContainText("Canal survey");
    await expect(title).toBeFocused();
    expect(asked).toHaveLength(1);
    await page.keyboard.press("Escape");
    await expect(project).toBeFocused();

    await tech.press("Enter");
    await expect(row.locator("#tl-opened-page .pg-title")).toContainText("Docklog");
    await page.goBack();
    await expect(page.locator("#tl-opened-page")).toHaveCount(0);
    await expect(tech).toBeFocused();
    await page.goForward();
    await expect(row.locator("#tl-opened-page .pg-title")).toBeFocused();
    await page.goBack();
    await expect(tech).toBeFocused();
    await page.goForward();
    await page.reload();
    await expect(row.locator("#tl-opened-page .pg-title")).toContainText("Docklog");
  });

  for (const scenario of ["drawn-timeline", "long-life"] as const) {
    test(`${width}: each name that waits has its own mark, to the eye and when read out, and stands after the confirmed ones (${scenario})`, async ({ page, serve }) => {
      await open(page, serve, scenario, width);
      const lines = await page.locator(".tl-holds > p").evaluateAll((all) =>
        all.map((line) => ({
          loose: [...line.querySelectorAll(".mk, svg")].filter((mark) => !mark.closest(".tl-held")).length,
          names: [...line.querySelectorAll<HTMLElement>(".tl-held")].map((one) => ({
            marked: one.querySelector(".mk, svg") !== null,
            heard: /waits for your yes|not yet|taken in automatically|which one|disagree|one source/i.test(one.getAttribute("aria-label") ?? one.textContent ?? ""),
          })),
        })),
      );
      expect(lines.length).toBeGreaterThan(1);
      expect(lines.some((line) => line.names.some((one) => one.marked))).toBe(true);
      for (const { loose, names } of lines) {
        expect(loose).toBe(0);
        expect(names.map((one) => one.heard)).toEqual(names.map((one) => one.marked));
        expect(names.map((one) => one.marked)).toEqual([...names.map((one) => one.marked)].sort());
      }
    });
  }

  test(`${width}: a job's row says the same number of sources as the page it opens`, async ({ page, serve }) => {
    await open(page, serve, "drawn-timeline", width);
    const said = (text: string) => (/only your own word/i.test(text) ? "own word" : (/(\d+) sources?\b/.exec(text)?.[0] ?? "nothing"));
    const names = page.locator('[data-explain^="emp:"]');
    const count = await names.count();
    expect(count).toBe(5);
    for (let i = 0; i < count; i++) {
      const row = page.locator("li[data-row-key]").filter({ has: page.locator('[data-explain^="emp:"]') }).nth(i);
      const head = said(await row.locator(width === 1440 ? ".tl-emp small" : ".tl-emh").innerText());
      expect(head).not.toBe("nothing");
      await names.nth(i).press("Enter");
      const opened = row.locator("#tl-opened-page");
      await expect(opened.locator(".pg-cols")).toBeVisible();
      expect(said(await opened.locator(".pg-head").innerText()), await names.nth(i).innerText()).toBe(head);
      await page.keyboard.press("Escape");
    }
  });

  test(`${width}: from a shared bar, Back, Escape and Close return to that bar`, async ({ page, serve }) => {
    await open(page, serve, "drawn-timeline", width);
    const row = page.locator("section.yu li[data-row-key]", { has: page.getByRole("button", { name: /^Bindery/ }) });
    const bar = row.locator('[data-explain^="use:"]');
    const title = page.locator("#tl-opened-page .pg-title");
    const isBack = async () => {
      await expect(page.locator("#tl-opened-page")).toHaveCount(0);
      await expect(bar).toBeFocused();
      await expect(bar).toBeInViewport();
    };
    await bar.press("Enter");
    await expect(title).toBeFocused();
    await page.goBack();
    await isBack();
    await page.goForward();
    await expect(title).toBeFocused();
    await page.keyboard.press("Escape");
    await isBack();
    await bar.press("Enter");
    await expect(title).toBeFocused();
    await page.locator("#tl-opened-page").getByRole("button", { name: "Close" }).first().click();
    await isBack();
    await bar.press("Enter");
    await expect(title).toBeFocused();
    await page.reload();
    await expect(title).toBeFocused();
    await page.goBack();
    await isBack();
    // The same job opened by its own name goes back to that name.
    const name = page.locator('[data-explain^="emp:"]', { hasText: "Larkspur Maps" });
    await name.press("Enter");
    await expect(title).toBeFocused();
    await page.goBack();
    await expect(name).toBeFocused();
  });

  test(`${width}: a copy of GigRadar says so once`, async ({ page, serve }) => {
    await open(page, serve, "drawn-copy", width);
    await expect(page.getByRole("note", { name: "Copy of GigRadar" })).toHaveCount(1);
    expect((await page.locator("main").innerText()).match(/GigRadar/g)).toHaveLength(1);
    await expect(page.locator("main")).not.toContainText(/not come over|cannot answer|not answer here/);
  });

  test(`${width}: the key explains "?" only where one is on screen, and both axes end at today`, async ({ page, serve }) => {
    await open(page, serve, "drawn-timeline", width);
    const used = page.locator("section.yu");
    await expect(used.locator(".mk-ask")).toHaveCount(0);
    await expect(used).not.toContainText("waiting for your yes");
    await expect(page.locator("main").getByText("today", { exact: true })).toHaveCount(width === 1440 ? 1 : 2);
    if (width === 1440) await expect(used.locator('.yu-axis [data-label="today"]')).toHaveCount(1);
  });

  test(`${width}: technologies of the same job and years are one bar; the rest of the names unfold in place`, async ({ page, serve }) => {
    await open(page, serve, "drawn-timeline", width);
    const row = page.locator("section.yu li[data-row-key]", { has: page.getByRole("button", { name: /^Bindery/ }) });
    await expect(row.locator("button.skill")).toHaveCount(8);
    await row.getByRole("button", { name: "and 4 more" }).press("Enter");
    await expect(row.locator("button.skill")).toHaveCount(12);
    await expect(row.locator("button.skill").nth(8)).toBeFocused();
    if (width === 1440) await expect(row.locator("button.it.use")).toHaveCount(1);
    else expect((await row.innerText()).match(/2014 to 2018/g)).toHaveLength(1);
  });
}

test("390: an arrow for a job that goes on, a second lane for work at the same time, and no date or employer twice", async ({ page, serve }) => {
  await open(page, serve, "drawn-timeline", 390);
  const row = (name: RegExp) => page.locator("li.tl-em", { has: page.getByRole("heading", { level: 3, name }) });
  await expect(row(/Hollowbrook/).locator(".is-going")).toHaveCount(1);
  await expect(row(/Freelance/).locator(".is-going")).toHaveCount(0);
  const tops = await row(/Larkspur Maps/).locator(".tl-strip").first().evaluate((el) => new Set([...el.querySelectorAll("i, .is-going")].map((one) => Math.round(one.getBoundingClientRect().top))).size);
  expect(tops).toBe(2);
  expect((await row(/Freelance/).innerText()).match(/2019/g)).toHaveLength(1);
  expect((await row(/Hollowbrook/).innerText()).match(/Hollowbrook/g)).toHaveLength(1);
});

test("text at 200 %: every name stands in the firm part of its bar or beside it, and the menu keeps Timeline whole", async ({ page, serve }) => {
  await open(page, serve, "drawn-timeline", 1440);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
    window.dispatchEvent(new Event("resize"));
  });
  await page.waitForTimeout(200);
  await still(page);
  const wrong = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".tl-bar-label.is-in")].flatMap((label) => {
      const at = label.getBoundingClientRect();
      const bar = label.closest("button")!.querySelector(".tl-bar-solid, .tl-bar-tip")!.getBoundingClientRect();
      const inside = at.left >= bar.left - 1 && at.right <= bar.right + 1 && at.top >= bar.top - 2 && at.bottom <= bar.bottom + 2 && label.scrollWidth <= label.clientWidth + 1;
      return inside ? [] : [label.textContent];
    }),
  );
  expect(wrong).toEqual([]);
  const item = page.getByRole("link", { name: "Timeline", exact: true });
  expect(await item.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].filter((b) => b.width > 1).map((b) => Math.round(b.bottom / 20))).size; })).toBeLessThanOrEqual(1);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

for (const width of [1440, 1100, 390, 320]) {
  test(`${width}: a long life fits, and passes axe in light and dark, without movement`, async ({ page, serve }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, serve, "long-life", width);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await still(page);
      const found = await new AxeBuilder({ page }).include("main").analyze();
      expect(found.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => [v.id, v.nodes.slice(0, 3).map((n) => n.html)])).toEqual([]);
    }
    // Every name is big enough to press, or has room around it.
    await page.locator(".tl-held").first().click();
    await expect(page.locator("#tl-opened-page .pg-title")).toBeFocused();
    const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && Number(a.effect?.getTiming().duration) > 150).length);
    expect(moving).toBe(0);
  });
}
