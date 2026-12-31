// The marks, their words and the explanation box (rt-49), as drawn in .pHive/design/career-marks.
// No screen has them yet, so they stand on a test page of their own (e2e/marks/), built here from the
// app's own parts and styles and served under the app's own content policy. Everything on it is made up.
import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { build } from "vite";

import { SAFETY_HEADERS } from "../../src/app/http.ts";
import { still } from "./fixture.ts";

const PAGE = fileURLToPath(new URL("./marks/", import.meta.url));
const TYPES: Record<string, string> = { html: "text/html", js: "text/javascript", css: "text/css", woff2: "font/woff2", woff: "font/woff", svg: "image/svg+xml" };

const test = base.extend<{ show: (ask: string) => Promise<void> }, { files: Map<string, string | Uint8Array> }>({
  files: [
    async ({}, use) => {
      const made = await build({ root: PAGE, configFile: false, logLevel: "error", build: { write: false, assetsInlineLimit: 0 } });
      const files = new Map<string, string | Uint8Array>();
      for (const one of [made].flat()) if ("output" in one) for (const file of one.output) files.set(`/${file.fileName}`, file.type === "chunk" ? file.code : file.source);
      await use(files);
    },
    { scope: "worker" },
  ],
  show: async ({ page, files }, use) => {
    await page.route("http://marks.test/**", (route) => {
      const where = new URL(route.request().url()).pathname;
      // The page's source is not what is tested: the panel says it could not open it.
      if (where.startsWith("/api/")) return route.fulfill({ status: 500, json: { error: "internal" } });
      const file = files.get(where === "/" ? "/index.html" : where);
      if (file === undefined) return route.fulfill({ status: 404, body: "" });
      return route.fulfill({ body: typeof file === "string" ? file : Buffer.from(file), contentType: TYPES[where.split(".").at(-1)!] ?? "text/html", headers: SAFETY_HEADERS });
    });
    const refused: string[] = [];
    page.on("console", (m) => /Content Security Policy/.test(m.text()) && refused.push(m.text()));
    await use(async (ask) => {
      await page.goto(`http://marks.test/?${ask}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeAttached();
      await page.evaluate(() => document.fonts.ready);
    });
    expect(refused).toEqual([]);
  },
});
test.use({ viewport: { width: 1440, height: 900 } });

const box = (page: Page) => page.locator(".explain");
const bar = (page: Page, id: string) => page.locator(`[data-explain="${id}"]`);
const place = async (one: Locator) => {
  const r = (await one.boundingBox())!;
  return { left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height };
};
/** With the keys, from the start of the page. */
async function tabTo(page: Page, id: string) {
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press("Tab");
    if (await bar(page, id).evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`Tab does not reach ${id}`);
}
const animations = (one: Locator) => one.evaluate((el) => el.getAnimations().map((a) => ({ name: (a as CSSAnimation).animationName, ms: a.effect!.getTiming().duration })));

for (const theme of ["light", "dark"] as const) {
  test(`the six marks have a shape and a word, as a pill and alone at 16 px, ${theme}`, async ({ page, show }) => {
    await show(`part=set&theme=${theme}`);
    const pictures = new Map<string, string>();
    for (const [state, name] of [["auto", "Taken in automatically"], ["waiting", "Not yet"], ["conflict", "Which one?"], ["saysno", "Says no"], ["youno", "You said no"], ["held", "Held"]] as const) {
      const line = page.locator(`[data-state="${state}"]`);
      await expect(line.locator(".mk")).toContainText(name === "Taken in automatically" ? "Taken in" : name);
      const alone = line.getByRole("img", { name, exact: true });
      expect(await alone.boundingBox()).toMatchObject({ width: 16, height: 16 });
      pictures.set(state, await alone.locator("svg").evaluate((el) => el.innerHTML));
    }
    // Shapes differ by their drawing; two of the same shape differ by their words, above.
    expect(new Set(pictures.values()).size).toBe(4);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join()}`)).toEqual([]);
  });
}

test("in grey the four shapes are still far apart", async ({ page, show }) => {
  await show("part=set");
  const shots: Buffer[] = [];
  for (const shape of ["half", "ask", "cross", "held"]) shots.push(await page.locator(`.t-grey .mk-alone.mk-${shape}`).first().screenshot());
  const different = await page.evaluate(async (all) => {
    const grey = await Promise.all(all.map(async (data) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "image/png" }));
      const context = new OffscreenCanvas(16, 16).getContext("2d")!;
      context.drawImage(image, 0, 0);
      return Array.from({ length: 256 }, (_, i) => context.getImageData(i % 16, i >> 4, 1, 1).data[0]!);
    }));
    return grey.flatMap((a, i) => grey.slice(i + 1).map((b) => a.filter((v, k) => Math.abs(v - b[k]!) > 48).length / 256));
  }, shots.map((shot) => shot.toString("base64")));
  for (const share of different) expect(share).toBeGreaterThan(0.2);
});

for (const theme of ["light", "dark"] as const) {
  test(`with the keys the box opens at each edge, with four lines and inside the window, ${theme}`, async ({ page, show }) => {
    await show(`part=edges&theme=${theme}`);
    for (const id of ["top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"]) {
      await page.keyboard.press("Tab");
      await expect(bar(page, id)).toBeFocused();
      await expect(box(page)).toHaveCount(1);
      await expect(box(page).locator("p")).toHaveCount(4);
      const [b, own] = [await place(box(page)), await place(bar(page, id))];
      // The page really has it at that edge.
      if (id.includes("right")) expect(own.right).toBe(1436);
      if (id.includes("left")) expect(own.left).toBe(0);
      if (id.includes("bottom")) expect(own.bottom).toBe(896);
      expect(b.left, id).toBeGreaterThanOrEqual(8);
      expect(b.right, id).toBeLessThanOrEqual(1432);
      expect(b.top, id).toBeGreaterThanOrEqual(34);
      expect(b.bottom, id).toBeLessThanOrEqual(892);
      // Beside it: 7 px, clear of the focus ring.
      if (id.includes("right")) await expect.poll(async () => Math.abs(own.left - (await place(box(page))).right - 7)).toBeLessThan(1.5);
      expect(b.left >= own.right || b.right <= own.left || b.top >= own.bottom || b.bottom <= own.top, `${id} is not covered`).toBe(true);
    }
  });
}

for (const [name, width, ask] of [["at 1100", 1100, ""], ["with text at 200 %", 1440, "&text=200"]] as const) {
  test(`the box stays inside the window ${name}`, async ({ page, show }) => {
    await page.setViewportSize({ width, height: 900 });
    await show(`part=edges${ask}`);
    for (const id of ["top-left", "top-right", "left", "right", "bottom-left", "bottom-right"]) {
      await bar(page, id).focus();
      await expect(box(page), id).toHaveCount(1);
      const b = await place(box(page));
      expect(Math.min(b.left, b.top - 26, width - b.right, 900 - b.bottom), id).toBeGreaterThanOrEqual(8);
      // Nothing in it is cut or runs out of it.
      for (const line of await box(page).locator("p").all()) {
        const p = await place(line);
        expect(p.right <= b.right && p.bottom <= b.bottom && (await line.evaluate((el) => el.scrollWidth <= el.clientWidth)), id).toBe(true);
      }
    }
  });
}

test("Tab goes on from bar to bar: the boxes swap at once, and the last one goes", async ({ page, show }) => {
  await show("part=chart");
  await tabTo(page, "developer");
  await expect(box(page).locator(".ex-name")).toHaveText("Software developer");
  await expect(box(page)).toHaveClass(/mo-appear/);
  for (const [id, name] of [["senior", "Senior software developer"], ["orderbase", "Orderbase"], ["orderbase-2", "Orderbase"], ["perl", "Perl"], ["sql", "SQL"], ["route", "Route planner kit"]] as const) {
    await page.keyboard.press("Tab");
    await expect(bar(page, id)).toBeFocused();
    // Read at once: no gap, no fade.
    expect(await box(page).evaluateAll((all) => all.map((el) => [el.querySelector(".ex-name")!.textContent, el.classList.contains("mo-appear")]))).toEqual([[name, false]]);
  }
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "After" })).toBeFocused();
  await expect(box(page)).toHaveCount(0);
});

test("one held source beside two others: it counts the two and says one is held", async ({ page, show }) => {
  await show("part=chart");
  await tabTo(page, "sql");
  await expect(box(page).locator("p").nth(2)).toHaveText(/^\s*2 sources say you used it there ·\s+taken in automatically · 1 held source, not shown$/);
  await show("part=box");
  await expect(page.locator("main")).toContainText("A held piece");
  await expect(page.locator("main")).not.toContainText("Hidden Lantern");
});

test("the pointer: a rest raises the box, a sweep does not, and the box can be reached", async ({ page, show }) => {
  await show("part=chart");
  const own = await place(bar(page, "orderbase"));
  const y = (own.top + own.bottom) / 2;
  // On and off again within the 120 ms, by the page's own clock.
  await page.evaluate(() => {
    const el = document.querySelector('[data-explain="orderbase"]')!;
    const point = (type: string) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "mouse", clientX: 400, clientY: 300 }));
    point("pointerover");
    point("pointerout");
  });
  await page.waitForTimeout(250);
  await expect(box(page)).toHaveCount(0);

  await page.mouse.move(own.left + 30, y);
  await expect(box(page).locator(".ex-name")).toHaveText("Orderbase");
  // The job its years come from is outlined, in HTML and in SVG, and nothing moved for it.
  await expect(bar(page, "developer").locator("i")).toHaveCSS("outline-width", "2px");
  await expect(page.locator('[data-shape="developer"]')).toHaveCSS("stroke-width", "2px");
  // The box keeps off the job, off the skill's name and off its other bar.
  const there = await place(box(page));
  for (const one of [bar(page, "developer"), bar(page, "orderbase-2"), page.locator(".t-name", { hasText: "Orderbase" })]) {
    const o = await place(one);
    expect(there.left >= o.right || there.right <= o.left || there.top >= o.bottom - 3 || there.bottom <= o.top + 3).toBe(true);
  }
  // Across the gap and into the box: it stays.
  const b = await place(box(page));
  await page.mouse.move(b.left + 20, b.top + 20, { steps: 12 });
  await page.waitForTimeout(250);
  await expect(box(page).locator(".ex-name")).toHaveText("Orderbase");
  await page.mouse.move(5, 5);
  await expect(box(page)).toHaveCount(0);
  await expect(page.locator("[data-lit]")).toHaveCount(0);
});

test("a press closes the box and opens the page, whose head says the same words; Close brings the focus back with no box", async ({ page, show }) => {
  await show("part=chart");
  for (const id of ["developer", "orderbase", "perl", "sql", "route"]) {
    await bar(page, id).focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(box(page)).toHaveCount(1);
    const words = await box(page).locator("p").allTextContents();
    await page.keyboard.press("Enter");
    await expect(box(page)).toHaveCount(0);
    const panel = page.getByRole("complementary", { name: "Source" });
    const title = panel.getByRole("heading", { level: 2 });
    await expect(title).toBeFocused();
    await expect(title).toHaveCSS("outline-width", "3px");
    expect([await title.textContent(), ...(await panel.locator(".ex-head p").allTextContents())]).toEqual(words.slice(0, 3));
    await expect(bar(page, id)).toHaveAttribute("aria-expanded", "true");
    await panel.getByRole("button", { name: "Close" }).click();
    await expect(bar(page, id)).toBeFocused();
    await expect(box(page)).toHaveCount(0);
  }
});

test("Escape closes the box first, and only then the source panel behind it", async ({ page, show }) => {
  await show("part=chart");
  await bar(page, "orderbase").click();
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  await page.getByRole("button", { name: "Before" }).focus();
  await page.keyboard.press("Tab");
  await expect(box(page).locator(".ex-name")).toHaveText("Software developer");
  await page.keyboard.press("Escape");
  await expect(box(page)).toHaveCount(0);
  await expect(panel).toBeVisible();
  await expect(bar(page, "developer")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
});

for (const width of [390, 320, 1099]) {
  test(`at ${width} wide no box opens, and the press opens the page`, async ({ page, show }) => {
    await page.setViewportSize({ width, height: 844 });
    await show("part=chart");
    await tabTo(page, "orderbase");
    await page.waitForTimeout(250);
    await expect(box(page)).toHaveCount(0);
    await bar(page, "orderbase").hover();
    await page.waitForTimeout(250);
    await expect(box(page)).toHaveCount(0);
    const close = page.getByRole("button", { name: "Close" });
    expect((await bar(page, "orderbase").boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 2, name: "Orderbase" })).toBeFocused();
    await still(page);
    const wide = await page.evaluate(() => [...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().right > innerWidth + 0.5 && !el.closest(".visually-hidden")).map((el) => `${el.tagName}.${el.className}`));
    expect(wide).toEqual([]);
    expect((await close.boundingBox())!.height).toBeLessThan(50); // its word on one line
  });
}

test("a touch never raises the box", async ({ browser, files }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.route("http://marks.test/**", (route) => {
    const where = new URL(route.request().url()).pathname;
    const file = files.get(where === "/" ? "/index.html" : where);
    return file === undefined ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ body: typeof file === "string" ? file : Buffer.from(file), contentType: TYPES[where.split(".").at(-1)!] ?? "text/html" });
  });
  await page.goto("http://marks.test/?part=chart");
  await bar(page, "orderbase").tap();
  await expect(page.getByRole("heading", { level: 2, name: "Orderbase" })).toBeVisible();
  await page.waitForTimeout(250);
  await expect(box(page)).toHaveCount(0);
  await context.close();
});

test("the box fades in and moves nothing, and the line of years is drawn down from its job", async ({ page, show }) => {
  await show("part=chart");
  await tabTo(page, "orderbase");
  await page.keyboard.press("Shift+Tab");
  await page.getByRole("button", { name: "Before" }).focus();
  await bar(page, "orderbase").focus();
  expect(await animations(box(page))).toEqual([{ name: "mo-appear", ms: 160 }]);
  await page.keyboard.press("Enter");
  const line = page.locator(".years-line");
  await expect(line).toHaveCount(1);
  // Half way it is half drawn: before the cure of mo-pin it was hidden there, and then whole at once.
  const cut = await line.evaluate((el) => {
    const [a] = el.getAnimations();
    a!.pause();
    return [100, 210, 419].map((ms) => {
      a!.currentTime = ms;
      return getComputedStyle(el).clipPath;
    });
  });
  const shares = cut.map((clip) => Number(/([\d.]+)%/.exec(clip)?.[1] ?? 0));
  expect(shares[0]).toBeGreaterThan(shares[1]!);
  expect(shares[1]).toBeGreaterThan(shares[2]!);
  expect(shares[0]).toBeLessThan(100);
  expect(shares[2]).toBeLessThan(2);
  const [l, job, own] = [await place(line), await place(bar(page, "developer").locator("i")), await place(bar(page, "orderbase").locator("i"))];
  expect(Math.abs(l.top - job.bottom)).toBeLessThan(1);
  expect(Math.abs(l.bottom - own.top)).toBeLessThan(1);
});

test("with less motion the box and the line are there without movement", async ({ page, show }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await show("part=chart");
  await tabTo(page, "orderbase");
  await page.getByRole("button", { name: "Before" }).focus();
  await bar(page, "orderbase").focus();
  const first = await box(page).evaluate((el) => {
    const [a] = el.getAnimations();
    a!.pause();
    return [0, 60, 119].map((ms) => {
      a!.currentTime = ms;
      const { transform, translate, scale } = getComputedStyle(el);
      return [transform, translate, scale, el.getBoundingClientRect().top].join();
    });
  });
  expect(new Set(first).size).toBe(1);
  expect(await animations(box(page))).toEqual([{ name: "mo-appear", ms: 120 }]);
  await page.keyboard.press("Enter");
  const line = await page.locator(".years-line").evaluate((el) => {
    const [a] = el.getAnimations();
    a!.pause();
    a!.currentTime = 40;
    return getComputedStyle(el).clipPath;
  });
  expect(line).toMatch(/^inset\(0(px|%)?( 0(px|%)?)*\)$/);
});

for (const [app, system] of [["light", "light"], ["dark", "light"], ["light", "dark"]] as const) {
  test(`in a contrast theme (${system}) with the app in ${app}: lines CanvasText, open parts Canvas, no shadow, the pressed one in Highlight`, async ({ page, show }) => {
    await page.emulateMedia({ forcedColors: "active", colorScheme: system });
    await show(`part=chart&theme=${app}`);
    const colour = (name: string) => page.evaluate((value) => {
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.color = value;
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    }, name);
    const [line, open, picked] = [await colour("CanvasText"), await colour("Canvas"), await colour("Highlight")];
    await tabTo(page, "orderbase");
    await expect(box(page)).toHaveCSS("border-top-color", line);
    await expect(box(page)).toHaveCSS("background-color", open);
    await expect(box(page)).toHaveCSS("color", line);
    await expect(box(page)).toHaveCSS("box-shadow", "none");
    await expect(page.locator('[data-shape="developer"]')).toHaveCSS("stroke", line);
    await expect(bar(page, "developer").locator("i")).toHaveCSS("outline-color", line);
    const drawnIn = (shape: string) => page.locator(`.t-chart .mk-${shape}`).first().locator("svg > *").first();
    expect(await drawnIn("half").evaluate((el) => getComputedStyle(el).fill)).toBe(line);
    expect(await drawnIn("ask").evaluate((el) => [getComputedStyle(el).stroke, getComputedStyle(el).fill])).toEqual([line, open]);
    await bar(page, "orderbase").click();
    await expect(bar(page, "orderbase")).toHaveCSS("outline-color", picked);
    await expect(bar(page, "orderbase")).toHaveCSS("outline-style", "solid");
    await expect(bar(page, "perl")).toHaveCSS("outline-style", "none");
    await expect(page.locator(".years-line")).toHaveCSS("border-left-color", line);
    await show(`part=set&theme=${app}`);
    for (const pill of await page.locator(".mk").all()) {
      await expect(pill).toHaveCSS("border-top-color", line);
      await expect(pill).toHaveCSS("background-color", open);
    }
  });
}

test("where nobody can answer, a waiting line says not yet, and never that it waits", async ({ page, show }) => {
  await show("part=chart&cannot");
  await tabTo(page, "route");
  await expect(box(page)).toContainText("1 source so far · not yet, you have not said yes");
  await expect(bar(page, "route")).toHaveAccessibleName(/not yet, you have not said yes$/);
  await expect(page.locator("body")).not.toContainText(/wait/i);
});

for (const [name, width, theme] of [["wide", 1440, "light"], ["wide", 1440, "dark"], ["narrow", 390, "light"], ["narrow", 390, "dark"]] as const) {
  test(`passes axe, ${name}, ${theme}, with a page open`, async ({ page, show }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const part of ["box", "chart"]) {
      await show(`part=${part}&theme=${theme}`);
      if (part === "chart") await bar(page, "orderbase").click();
      if (part === "chart" && width === 1440) {
        await page.getByRole("button", { name: "Before" }).focus();
        await page.keyboard.press("Tab");
        await expect(box(page)).toHaveCount(1);
      }
      await still(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join()}`), part).toEqual([]);
    }
  });
}
