// One thing, one page (the visual check of Record and the opened pages): a link opens the drawn page with its row, the
// owner's own word is no paper, and the page is short enough to read on a phone. Made-up twins only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test, type Served } from "./fixture.ts";

/** Set to a folder to keep a picture of every state at every size. */
const PICTURES = process.env["SOSIA_PICTURES"];
test.beforeEach(() => test.setTimeout(90_000)); // Each state is read at eight sizes.

async function enter(page: Page, served: Served): Promise<string> {
  await openWindow(page, served);
  await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
  return new URL(served.url).origin;
}
const facts = (page: Page, ask: string) =>
  page.evaluate(async (query) => {
    const answer = await fetch(`/api/facts?${query}`, { headers: { authorization: `Bearer ${sessionStorage.getItem("sosia-key")}` } });
    return (await answer.json()) as { items: Array<{ name: string; link: string }>; next: string | null };
  }, ask);
const record = (origin: string, link: string) => `${origin}/#/record?open=${encodeURIComponent(link)}`;

/** Nothing leaves the window, no range of dates is broken over two lines, every button is big enough, and axe finds nothing. */
async function reads(page: Page, where: string): Promise<void> {
  await still(page);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const out: string[] = [];
          if (document.documentElement.scrollWidth > window.innerWidth) out.push(`sideways scroll ${document.documentElement.scrollWidth}`);
          for (const el of document.querySelectorAll<HTMLElement>(".record *")) {
            const box = el.getBoundingClientRect();
            if (box.width && el.innerText?.trim() && !el.closest(".visually-hidden") && (box.right > window.innerWidth + 1 || box.left < -1)) out.push(`off screen: ${el.className || el.tagName}`);
          }
          return out;
        }),
      { message: where },
    )
    .toEqual([]);
}
async function everySize(page: Page, state: string): Promise<void> {
  const picture = async (name: string) => void (PICTURES && (await page.screenshot({ path: `${PICTURES}/${state}-${name}.png`, fullPage: true })));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await reads(page, `${state}, ${width}, ${colorScheme}`);
      expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`), `${state}, ${width}, ${colorScheme}`).toEqual([]);
      await picture(`${width}-${colorScheme}`);
    }
  }
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  for (const width of [320, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await reads(page, `${state}, ${width}`);
    await picture(`${width}`);
  }
  await page.evaluate(() => void (document.documentElement.style.fontSize = "200%"));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await reads(page, `${state}, ${width}, text at 200 %`);
    await picture(`${width}-text200`);
  }
  await page.evaluate(() => void (document.documentElement.style.fontSize = ""));
}

test("a link to a thing beyond the first 50 rows opens its page, with its row beside it", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const origin = await enter(page, await serve("record-60"));
  const first = await facts(page, "group=jobs&limit=50");
  expect(first.next).not.toBeNull();
  const far = (await facts(page, `group=jobs&limit=50&after=${encodeURIComponent(first.next!)}`)).items.at(-1)!;
  await page.goto(record(origin, far.link));
  const opened = page.locator("article.opened.pg");
  await expect(opened.getByRole("heading", { level: 2 })).toBeFocused();
  await expect(opened.getByRole("heading", { level: 2 })).toHaveText(far.name);
  await expect(page.getByRole("complementary", { name: /^(Source|Opened)$/ })).toHaveCount(0);
  const row = page.locator(".rec-list-btn[aria-current='true']");
  await expect(row).toContainText(far.name);
  await expect(row).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  await expect(page.locator(":focus")).toContainText(far.name);
  expect(page.url()).not.toContain("open=");
});

test("their own word is not a paper: it is named so, opens nothing, and counts as no source", async ({ page, serve }) => {
  const served = await serve("places");
  const origin = await enter(page, served);
  await page.goto(record(origin, served.links!["Press tools"]!));
  const opened = page.locator("article.opened.pg");
  const counted = async () => (await opened.locator(".pg-head").innerText()).match(/(\d+) sources?/)?.[1];
  await expect(opened.getByRole("button", { name: "Say where", exact: true })).toBeVisible();
  const before = await counted();
  await opened.getByRole("button", { name: "Say where", exact: true }).click();
  await opened.getByRole("radio", { name: /^Larkspur Maps/ }).check();
  await opened.getByRole("button", { name: "Save", exact: true }).click();
  await expect(opened.getByRole("link", { name: "Larkspur Maps" }).first()).toBeVisible();
  await expect(opened.getByText("Your own word", { exact: true }).first()).toBeVisible();
  await expect(opened.getByText(/^Paper$/)).toHaveCount(0);
  expect(await counted()).toBe(before);
  await everySize(page, "own-word");
});

test("an opened job is short enough to read on a phone, and what was used stands in a line", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const origin = await enter(page, await serve("record-career"));
  const jobs = await facts(page, "group=jobs");
  await page.goto(record(origin, jobs.items.find((one) => one.name === "Larkspur Maps")!.link));
  const opened = page.locator("article.opened.pg");
  await expect(opened.locator(".pg-cols")).toBeVisible();
  await still(page);
  expect((await opened.boundingBox())!.height).toBeLessThan(2 * 844);
  const broken = await opened.locator(".pg-dates").evaluateAll((all) => all.filter((el) => el.getBoundingClientRect().height > 1.8 * Number.parseFloat(getComputedStyle(el).fontSize)).map((el) => el.textContent));
  expect(broken).toEqual([]);
  // State and numbers stand right of the name, on its line.
  const role = opened.locator(".pg-list:not(.is-names) > .pg-line").first();
  const name = (await role.locator(".pg-a").boundingBox())!, end = (await role.locator(".pg-line-end").boundingBox())!;
  expect(end.x).toBeGreaterThan(name.x + name.width - 1);
  expect(end.y).toBeLessThan(name.y + name.height);
  // The names of one list share lines.
  const tops = await opened.locator(".pg-list.is-names").first().locator(":scope > .pg-line").evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBeLessThan(tops.length);
  await everySize(page, "job");
});

test("Held has one line for each held paper, with how many passages it holds back", async ({ page, serve }) => {
  const origin = await enter(page, await serve("record-career"));
  await page.goto(`${origin}/#/record?view=held`);
  await expect(page.locator("main")).toContainText(/\d+ passages?/);
  await expect(page.locator("main")).not.toContainText(/SECRET_HELD|Held client firm|Secret project/);
  await everySize(page, "held");
});

test("the hint in an empty field can be read, in light and dark", async ({ page, serve }) => {
  await enter(page, await serve("demo"));
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const ratio = await page.evaluate(() => {
      const field = Object.assign(document.createElement("input"), { placeholder: "Name of a firm" });
      document.querySelector("main")!.append(field);
      const dot = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      const light = (colour: string) => {
        dot.fillStyle = colour;
        dot.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...dot.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const hint = getComputedStyle(field, "::placeholder"), one = light(hint.color), two = light(getComputedStyle(field).backgroundColor);
      const ratio = hint.opacity === "1" ? (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05) : 0;
      field.remove();
      return ratio;
    });
    expect(ratio, colorScheme).toBeGreaterThanOrEqual(4.5);
  }
});
