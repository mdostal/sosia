// The page with its margin, widened (rt-79, PANT-4874, Brief E: .pHive/design/career-page).
// Built in-memory from the app's own Page, SourcePanel, route and styles, served under SAFETY_HEADERS.
// Every person, firm, product and paper here is made up.
import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { build } from "vite";

import { SAFETY_HEADERS } from "../../src/app/http.ts";
import { still } from "./fixture.ts";
import { OPENED_FIXTURES } from "./page/fixtures.ts";

const HARNESS = fileURLToPath(new URL("./page/", import.meta.url));
const TYPES: Record<string, string> = {
  html: "text/html",
  js: "text/javascript",
  css: "text/css",
  woff2: "font/woff2",
  woff: "font/woff",
  svg: "image/svg+xml",
};

interface ShowOptions {
  open: string;
  query?: string;
  failOnce?: boolean;
  delayMs?: number;
}

const test = base.extend<{ show: (opts: ShowOptions) => Promise<void> }, { files: Map<string, string | Uint8Array> }>({
  files: [
    async ({}, use) => {
      const made = await build({
        root: HARNESS,
        configFile: false,
        logLevel: "error",
        build: { write: false, assetsInlineLimit: 0 },
      });
      const files = new Map<string, string | Uint8Array>();
      for (const one of [made].flat()) {
        if ("output" in one) {
          for (const file of one.output) {
            files.set(`/${file.fileName}`, file.type === "chunk" ? file.code : file.source);
          }
        }
      }
      await use(files);
    },
    { scope: "worker" },
  ],
  show: async ({ page, files }, use) => {
    let failRemaining = 0;
    let delayMs = 0;

    await page.route("http://page.test/**", async (route) => {
      const url = new URL(route.request().url());
      const where = url.pathname;

      if (where.startsWith("/api/opened/")) {
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
        if (failRemaining > 0) {
          failRemaining -= 1;
          return route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: { code: "internal", message: "boom" } }),
          });
        }
        const link = decodeURIComponent(where.slice("/api/opened/".length));
        const found = OPENED_FIXTURES[link];
        if (!found) {
          return route.fulfill({
            status: 404,
            contentType: "application/json",
            body: JSON.stringify({ error: { code: "not_found", message: "not found" } }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(found),
        });
      }

      if (where === "/api/open") {
        const docLink = url.searchParams.get("link") ?? "";
        const m = /^sosia:document\/(\d+)(?:#line=(\d+))?$/.exec(docLink);
        const docNum = m ? Number(m[1]) : 1;
        const atLine = m?.[2] ? Number(m[2]) : 10;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            link: docLink,
            name: `career-notes-${docNum}.txt`,
            date: "2024-03-10",
            lineCount: 64,
            lines: [
              { line: atLine - 1, text: "Context line before the claim.", here: false },
              { line: atLine, text: `Made-up passage ${docNum} describing work on Larkspur Maps and Orderbase.`, here: true },
              { line: atLine + 1, text: "Context line after the claim.", here: false },
            ],
          }),
        });
      }

      if (where.startsWith("/api/papers/")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ state: "open", name: "career-notes-2.txt" }),
        });
      }

      const file = files.get(where === "/" ? "/index.html" : where);
      if (file === undefined) return route.fulfill({ status: 404, body: "" });
      return route.fulfill({
        body: typeof file === "string" ? file : Buffer.from(file),
        contentType: TYPES[where.split(".").at(-1)!] ?? "text/html",
        headers: SAFETY_HEADERS,
      });
    });

    const refused: string[] = [];
    page.on("console", (m) => {
      if (/Content Security Policy/.test(m.text())) refused.push(m.text());
    });

    await use(async ({ open, query = "", failOnce = false, delayMs: delay = 0 }) => {
      failRemaining = failOnce ? 1 : 0;
      delayMs = delay;
      const qs = query ? `?${query}` : "";
      const hash = `#/timeline?open=${encodeURIComponent(open)}`;
      await page.goto(`http://page.test/${qs}${hash}`);
      await page.evaluate(() => document.fonts.ready);
    });

    expect(refused, "zero CSP violations").toEqual([]);
  },
});

test.use({ viewport: { width: 1440, height: 900 } });

async function expectNoOverflow(page: Page, label: string) {
  await still(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow (${label})`).toBeLessThanOrEqual(0);
}

test("full Larkspur Maps at 1440: head order, 5+All 14 left, 5+All 11 right, 3+4 refs, nested under, claim-link edge, margin unfold & SourcePanel Escape", async ({
  page,
  show,
}) => {
  await show({ open: "sosia:fact/1" });

  const article = page.locator("article.opened.pg");
  await expect(article.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();

  // Head order: name -> when -> how sure (explainWords).
  const headOrder = await article.locator("header.pg-head").evaluate((head) => {
    const h = head.querySelector(".pg-title")!.getBoundingClientRect();
    const w = head.querySelector(".pg-when")!.getBoundingClientRect();
    const s = head.querySelector(".pg-sure")!.getBoundingClientRect();
    return {
      titleAboveWhen: h.bottom <= w.top + 2,
      whenAboveSure: w.bottom <= s.top + 2,
      whenText: head.querySelector(".pg-when")!.textContent ?? "",
      sureText: head.querySelector(".pg-sure")!.textContent ?? "",
    };
  });
  expect(headOrder.titleAboveWhen).toBe(true);
  expect(headOrder.whenAboveSure).toBe(true);
  expect(headOrder.whenText).toContain("2019 to 2024");
  expect(headOrder.sureText).toContain("taken in automatically");

  // Side-by-side two columns at 1440.
  const cols = await article.evaluate((el) => {
    const claims = el.querySelector(".pg-claims")!.getBoundingClientRect();
    const margin = el.querySelector(".pg-margin")!.getBoundingClientRect();
    return { claimsRight: claims.right, marginLeft: margin.left, claimsWidth: claims.width, marginWidth: margin.width };
  });
  expect(cols.marginLeft).toBeGreaterThanOrEqual(cols.claimsRight - 1);
  expect(cols.claimsWidth).toBeGreaterThan(500);
  expect(cols.marginWidth).toBeGreaterThan(260);

  // Left: 5 projects + "All 14"; nested under Orderbase (SQL, Tansy & Rook, waiting result not a link).
  const projectsSec = article.locator("section.pg-sec").filter({ has: page.getByRole("heading", { name: /^Projects\s+14$/ }) });
  await expect(projectsSec.getByRole("link", { name: "Orderbase" })).toBeVisible();
  await expect(projectsSec.getByRole("link", { name: "Atlas module 5" })).toBeVisible();
  await expect(projectsSec.getByRole("link", { name: "Atlas module 6" })).toHaveCount(0);
  await expect(projectsSec.getByRole("link", { name: "SQL" })).toBeVisible();
  await expect(projectsSec.getByRole("link", { name: "Tansy & Rook" })).toBeVisible();
  await expect(projectsSec.getByText("Cut route lookup time in half")).toBeVisible();
  await expect(projectsSec.getByRole("link", { name: "Cut route lookup time in half" })).toHaveCount(0);

  // Pressing "All 14" shows the rest in place and moves focus to Atlas module 6 (first new line).
  await projectsSec.getByRole("button", { name: "All 14" }).click();
  await expect(projectsSec.getByRole("link", { name: "Atlas module 6" })).toBeFocused();
  await expect(projectsSec.getByRole("link", { name: "Atlas module 14" })).toBeVisible();

  // Right: 5 sources + "All 11" + held count outside <ol>.
  const margin = article.getByRole("region", { name: "Where it is written (11) — Larkspur Maps" });
  await expect(margin.locator("li.pg-src")).toHaveCount(5);
  await expect(margin.locator(".pg-held")).toContainText("1 held piece, not shown.");
  await margin.getByRole("button", { name: "All 11" }).click();
  await expect(margin.locator("li.pg-src")).toHaveCount(11);
  await expect(margin.getByRole("button", { name: /6\s*career-notes-6\.txt/ })).toBeFocused();

  // Line with 7 sources: 3 numbers + "+4"; clicking "+4" reveals 4..7 and moves focus to 4.
  const orderbaseItem = projectsSec.locator("li.pg-line").filter({ has: page.getByRole("link", { name: "Orderbase" }) }).first();
  const orderbaseRow = orderbaseItem.locator(":scope > .pg-row");
  const moreRefs = orderbaseRow.getByRole("button", { name: "+4 more sources" });
  await expect(moreRefs).toHaveText("+4");
  await moreRefs.click();
  await expect(orderbaseRow.getByRole("button", { name: /Source 4,/ })).toBeFocused();
  await expect(orderbaseRow.getByRole("button", { name: /Source 7,/ })).toBeVisible();

  // Hovering/focusing line draws straight maroon edge (claim-link, .pg-tie.is-linked).
  await orderbaseRow.getByRole("link", { name: "Orderbase" }).hover();
  const tie = article.locator(".pg-tie.mo-tie");
  await expect(tie).toHaveClass(/is-linked/);
  const tieBox = (await tie.boundingBox())!;
  expect(tieBox.height).toBeGreaterThanOrEqual(3);

  // Pressing number 2 unfolds source 2 in margin; "Open the paper" opens SourcePanel at line 20; Escape closes panel first, words second.
  const ref2 = orderbaseRow.getByRole("button", { name: /Source 2, .*, says no/ });
  await ref2.click();
  await expect(margin).toContainText("Made-up passage 2 describing work on Larkspur Maps and Orderbase.");
  const openPaper = margin.getByRole("button", { name: "Open the paper" });
  await expect(openPaper).toBeVisible();
  await openPaper.click();

  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  const highlightedLine = panel.locator("ol.doc-at li.here");
  await expect(highlightedLine).toHaveAttribute("value", "20");
  await expect(highlightedLine).toHaveAttribute("aria-current", "true");

  // First Escape closes SourcePanel and returns focus to "Open the paper"; margin words remain unfolded.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(openPaper).toBeFocused();
  await expect(margin).toContainText("Made-up passage 2 describing work on Larkspur Maps and Orderbase.");

  // Second Escape closes unfolded words and restores focus to number 2.
  await page.keyboard.press("Escape");
  await expect(margin).not.toContainText("Made-up passage 2 describing work on Larkspur Maps and Orderbase.");
  await expect(ref2).toBeFocused();
});

test("1099px and 320px piece (narrow): single column, pressing number 2 opens directly under the line and NOT at the end", async ({
  page,
  show,
}) => {
  for (const scenario of [
    { name: "1099px window", width: 1099, query: "" },
    { name: "320px piece on 1440px window", width: 1440, query: "narrow=1" },
  ]) {
    await page.setViewportSize({ width: scenario.width, height: 900 });
    await show({ open: "sosia:fact/1", query: scenario.query });

    const article = page.locator("article.opened.pg");
    await expect(article.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();

    // Verify single column: margin sits below claims.
    const pos = await article.evaluate((el) => {
      const claims = el.querySelector(".pg-claims")!.getBoundingClientRect();
      const margin = el.querySelector(".pg-margin")!.getBoundingClientRect();
      return { claimsBottom: claims.bottom, marginTop: margin.top };
    });
    expect(pos.marginTop, scenario.name).toBeGreaterThanOrEqual(pos.claimsBottom - 2);

    const orderbaseItem = article.locator("li.pg-line").filter({ has: page.getByRole("link", { name: "Orderbase" }) }).first();
    const ref2 = orderbaseItem.locator(":scope > .pg-row").getByRole("button", { name: /Source 2,/ });
    await ref2.click();

    // Source opens directly under Orderbase (.pg-inline-src), NOT in the margin at the end.
    const inline = orderbaseItem.locator(":scope > .pg-inline-src");
    await expect(inline, scenario.name).toBeVisible();
    await expect(inline).toContainText("Made-up passage 2 describing work on Larkspur Maps and Orderbase.");
    await expect(ref2).toBeFocused();

    const margin = article.getByRole("region", { name: "Where it is written (11) — Larkspur Maps" });
    await expect(margin).not.toContainText("Made-up passage 2 describing work on Larkspur Maps and Orderbase.");

    await expectNoOverflow(page, scenario.name);
  }
});

test("navigation: Orderbase -> Back and browser Back restore scroll, focus on Orderbase, and expanded lists; direct URL offers no Back", async ({
  page,
  show,
}) => {
  // Direct URL opened directly -> page is there and Back is NOT offered.
  await show({ open: "sosia:fact/100" });
  await expect(page.getByRole("heading", { level: 2, name: "Orderbase" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Back/ })).toHaveCount(0);

  // Open Larkspur Maps with a tall spacer above so scrolling is real and measurable.
  await show({ open: "sosia:fact/1", query: "spacer=1" });
  await expect(page.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();
  await page.getByRole("button", { name: "All 14" }).click();
  await expect(page.getByRole("link", { name: "Atlas module 14" })).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 320));
  const beforeScroll = await page.evaluate(() => Math.round(window.scrollY));
  expect(beforeScroll).toBeGreaterThanOrEqual(280);

  // Click Orderbase -> address changes to #/timeline?open=sosia%3Afact%2F100, Back button appears.
  await page.getByRole("link", { name: "Orderbase" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Orderbase" })).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe("#/timeline?open=sosia%3Afact%2F100");
  const backBtn = page.getByRole("button", { name: "Back to Larkspur Maps" });
  await expect(backBtn).toBeVisible();

  // Click Back -> returns to Larkspur Maps, scroll restored, focus on Orderbase, All 14 intact.
  await backBtn.click();
  await expect(page.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Orderbase" })).toBeFocused();
  await expect(page.getByRole("link", { name: "Atlas module 14" })).toBeVisible();
  const afterBackScroll = await page.evaluate(() => Math.round(window.scrollY));
  expect(Math.abs(afterBackScroll - beforeScroll)).toBeLessThanOrEqual(8);

  // Click Orderbase again, then use browser Back -> same restoration.
  await page.getByRole("link", { name: "Orderbase" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Orderbase" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Orderbase" })).toBeFocused();
  const afterBrowserBackScroll = await page.evaluate(() => Math.round(window.scrollY));
  expect(Math.abs(afterBrowserBackScroll - beforeScroll)).toBeLessThanOrEqual(8);
});

test("every required state & piece kind: few, nothing under it, owner-only, waiting, auto, says no, held, conflict, loading, error+Try again, mirror, and all 5 kinds", async ({
  page,
  show,
}) => {
  // 1. Few (1 role, 1 source)
  await show({ open: "sosia:fact/2" });
  await expect(page.getByRole("heading", { level: 2, name: "Quill Kilns" })).toBeVisible();
  await expect(page.getByText("Kiln technician")).toBeVisible();
  await expect(page.locator("li.pg-src")).toHaveCount(1);

  // 2. Nothing under it (no project named)
  await show({ open: "sosia:fact/3" });
  await expect(page.getByRole("heading", { level: 2, name: "Moorhen Press" })).toBeVisible();
  await expect(page.getByText(/No source names a project here/)).toBeVisible();

  // 3. Only the owner's own word (no project, no paper -> no empty margin)
  await show({ open: "sosia:fact/4" });
  await expect(page.getByRole("heading", { level: 2, name: "Alder Studio" })).toBeVisible();
  await expect(page.getByText(/No source names a project here/)).toBeVisible();
  await expect(page.locator(".pg-sure")).toHaveText(/only your own word/i);
  await expect(page.locator(".pg-margin")).toHaveCount(0);

  // 4. Waiting
  await show({ open: "sosia:fact/5" });
  await expect(page.getByRole("heading", { level: 2, name: "Cinder Dock" })).toBeVisible();
  await expect(page.locator(".pg-sure")).toContainText(/waits for your yes/i);

  // 5. Taken in automatically
  await show({ open: "sosia:fact/6" });
  await expect(page.getByRole("heading", { level: 2, name: "Harbour timetable" })).toBeVisible();
  await expect(page.locator(".pg-sure")).toContainText(/taken in automatically/i);

  // 6. A source that says no (cross SVG + Says no pill)
  await show({ open: "sosia:fact/7" });
  await expect(page.getByRole("heading", { level: 2, name: "Night dispatch" })).toBeVisible();
  await expect(page.locator(".pg-ref-x").first()).toBeVisible();
  await expect(page.locator(".pg-src-no")).toContainText("Says no");

  // 7. Held sources, only counted
  await show({ open: "sosia:fact/8" });
  await expect(page.getByRole("heading", { level: 2, name: "River Ledger" })).toBeVisible();
  await expect(page.locator(".pg-held")).toContainText("2 held pieces, not shown.");

  // 8. Conflict on top (directly under head before claims & margin) — zero "undefined" and zero "0 sources say so"
  await show({ open: "sosia:fact/9" });
  await expect(page.getByRole("heading", { level: 2, name: "Bramblewick Cycles" })).toBeVisible();
  const conflictOrder = await page.locator("article.opened.pg").evaluate((el) => {
    const head = el.querySelector("header.pg-head")!.getBoundingClientRect();
    const conflict = el.querySelector("section.pg-conflict")!.getBoundingClientRect();
    const cols = el.querySelector(".pg-cols")!.getBoundingClientRect();
    return { underHead: conflict.top >= head.bottom - 1, beforeCols: conflict.bottom <= cols.top + 2 };
  });
  expect(conflictOrder.underHead).toBe(true);
  expect(conflictOrder.beforeCols).toBe(true);
  await expect(page.locator(".pg-when")).toContainText("2016 or 2017 to 2019");
  await expect(page.locator(".pg-head")).not.toContainText(/undefined/i);
  await expect(page.locator(".pg-conflict")).toContainText("2016 to 2019");
  await expect(page.locator(".pg-conflict")).toContainText("2017 to 2019");
  await expect(page.locator(".pg-conflict")).not.toContainText(/0 sources say so/i);

  // Additional conflict kinds: employer_spelling (with choice:"other"), which_stay, one_or_two, full-range dates
  for (const [link, expectedTitle] of [
    ["sosia:fact/11", "Gullwing Ferries or Gullwing Ferry Co"],
    ["sosia:fact/12", "SQL"],
    ["sosia:fact/13", "Workshop manager"],
    ["sosia:fact/14", "Bramblewick Cycles"],
  ] as const) {
    await show({ open: link });
    await expect(page.getByRole("heading", { level: 2, name: expectedTitle })).toBeVisible();
    await expect(page.locator(".pg-head")).not.toContainText(/undefined/i);
    await expect(page.locator(".pg-conflict")).not.toContainText(/undefined/i);
    await expect(page.locator(".pg-conflict")).not.toContainText(/0 sources say so/i);
  }

  // 9. Loading state (brief delay shows status message)
  await show({ open: "sosia:fact/2", query: "case=loading", delayMs: 350 });
  await expect(page.getByRole("status")).toContainText("Reading where it is written");
  await expect(page.getByRole("heading", { level: 2, name: "Quill Kilns" })).toBeVisible();

  // 10. Error with Try again -> recovers cleanly
  await show({ open: "sosia:fact/2", query: "case=error", failOnce: true });
  const alert = page.getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("Nothing was changed");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Quill Kilns" })).toBeVisible();

  // 11. Mirror copy of GigRadar (opens read-only and explains why nothing can be changed)
  await show({ open: "sosia:fact/5", query: "mirror=1" });
  await expect(page.getByText(/copy of what GigRadar holds/)).toBeVisible();
  await expect(page.locator(".pg-sure")).toContainText("not yet, you have not said yes");

  // 12. Remaining piece kinds: project, client, technology, certificate
  for (const [link, title, heading] of [
    ["sosia:fact/100", "Orderbase", /^Where it belongs/],
    ["sosia:fact/302", "Tansy & Rook", /^What you did for them/],
    ["sosia:fact/301", "SQL", /^Where you used it/],
    ["sosia:fact/50", "Harbour Safety Level 2", /^What it says/],
  ] as const) {
    await show({ open: link });
    await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3, name: heading })).toBeVisible();
  }
});

test("keyboard-only walkthrough and reduced motion", async ({ page, show }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await show({ open: "sosia:fact/1" });
  await expect(page.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();

  // Reduced motion uses the 120ms reduced token from motion.css (minified as .12s by Vite).
  const reducedMs = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--mo-quick").trim());
  expect(reducedMs).toMatch(/^(120ms|0?\.12s)$/);

  // Tab from start through controls in reading order: Close -> Senior software developer -> source refs -> Orderbase.
  const seenLabels: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? el.getAttribute("aria-label") || el.textContent?.trim() || el.tagName : "";
    });
    seenLabels.push(info);
    if (info === "Orderbase") break;
  }
  expect(seenLabels).toContain("Close");
  expect(seenLabels).toContain("Orderbase");

  // Press Enter on Orderbase -> navigates to Orderbase; Escape invokes Back -> returns with focus on Orderbase.
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "Orderbase" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Orderbase" })).toBeFocused();
});

test("viewports (1440, 1100, 390, 320), 200% text, 44px touch targets, and strict axe-core zero violations in light and dark", async ({
  page,
  show,
}) => {
  // Check overflow at 1440, 1100, 390, 320 and touch targets at 390 & 320.
  await show({ open: "sosia:fact/1" });
  for (const width of [1440, 1100, 390, 320] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();
    await expectNoOverflow(page, `${width}px`);

    if (width <= 390) {
      const targets = [
        page.getByRole("button", { name: "Close", exact: true }),
        page.getByRole("link", { name: "Orderbase" }),
        page.locator("button.pg-ref").first(),
        page.getByRole("button", { name: "All 14" }),
      ];
      for (const target of targets) {
        const box = (await target.boundingBox())!;
        expect(box.height, `44px target height at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(box.width, `44px target width at ${width}px`).toBeGreaterThanOrEqual(44);
      }
    }
  }

  // 200% text zoom at 1440 and 390: zero horizontal overflow and single-column fallback.
  for (const width of [1440, 390] as const) {
    await page.setViewportSize({ width, height: 900 });
    await show({ open: "sosia:fact/1", query: "text=200" });
    await expect(page.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();
    await expectNoOverflow(page, `${width}px at 200% text`);
  }

  // Strict axe-core (zero violations) in light and dark themes across key states.
  for (const theme of ["light", "dark"] as const) {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const open of ["sosia:fact/1", "sosia:fact/9", "sosia:fact/4", "sosia:fact/7"] as const) {
      await show({ open, query: `theme=${theme}` });
      await expect(page.locator("article.opened.pg h2.pg-title")).toBeVisible();
      // The title stands there while the page still opens; what fades in comes with the lines.
      await expect(page.locator("article.opened.pg .pg-cols")).toBeVisible();
      if (open === "sosia:fact/1") {
        // Also unfold source 2 so unfolded quote & actions are audited in both themes.
        await page
          .locator("li.pg-line")
          .filter({ has: page.getByRole("link", { name: "Orderbase" }) })
          .first()
          .locator(":scope > .pg-row")
          .getByRole("button", { name: /Source 2,/ })
          .click();
      }
      await still(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(
        violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join()}`),
        `axe violations for ${open} in ${theme}`,
      ).toEqual([]);
    }
  }
});

test("Back and browser Back to a project inside 'All 14' (Atlas module 8) restores both focus and unclamped scroll position", async ({
  page,
  show,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await show({ open: "sosia:fact/1", query: "spacer=1" });
  await expect(page.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();

  await page.getByRole("button", { name: "All 14" }).click();
  const atlas8 = page.getByRole("link", { name: "Atlas module 8" });
  await expect(atlas8).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 700));
  const beforeScroll = await page.evaluate(() => Math.round(window.scrollY));
  expect(beforeScroll).toBeGreaterThanOrEqual(680);

  // Navigate to Atlas module 8 (project #8, sosia:fact/107) and return via Back button.
  await atlas8.click();
  await expect(page.getByRole("heading", { level: 2, name: "Atlas module 8" })).toBeVisible();
  await page.getByRole("button", { name: "Back to Larkspur Maps" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();
  await expect(page.locator('a[data-link="sosia:fact/107"]')).toBeFocused();
  const afterBackScroll = await page.evaluate(() => Math.round(window.scrollY));
  expect(Math.abs(afterBackScroll - beforeScroll)).toBeLessThanOrEqual(8);

  // Navigate to Atlas module 8 again and return via browser Back.
  await page.locator('a[data-link="sosia:fact/107"]').click();
  await expect(page.getByRole("heading", { level: 2, name: "Atlas module 8" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 2, name: "Larkspur Maps" })).toBeVisible();
  await expect(page.locator('a[data-link="sosia:fact/107"]')).toBeFocused();
  const afterBrowserBackScroll = await page.evaluate(() => Math.round(window.scrollY));
  expect(Math.abs(afterBrowserBackScroll - beforeScroll)).toBeLessThanOrEqual(8);
});

test("linked piece names draw a single underline (no stacked .mo-line linear-gradient)", async ({ page, show }) => {
  await show({ open: "sosia:fact/1" });
  for (const width of [1440, 390] as const) {
    await page.setViewportSize({ width, height: 900 });
    const link = page.getByRole("link", { name: "Orderbase" });
    await expect(link).toBeVisible();
    const styles = await link.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        textDecorationLine: cs.textDecorationLine,
        backgroundImage: cs.backgroundImage,
        hasMoLine: el.classList.contains("mo-line"),
      };
    });
    expect(styles.hasMoLine, `no mo-line at ${width}px`).toBe(false);
    expect(styles.textDecorationLine, `text-decoration underline at ${width}px`).toContain("underline");
    expect(styles.backgroundImage, `no background gradient underline at ${width}px`).toBe("none");
  }
});

test("resizing 1440 -> 1000 -> 1440 reconciles open line source placement, aria-controls target, and A30 focus", async ({
  page,
  show,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await show({ open: "sosia:fact/1" });

  const article = page.locator("article.opened.pg");
  const orderbaseItem = article.locator("li.pg-line").filter({ has: page.getByRole("link", { name: "Orderbase" }) }).first();
  const orderbaseRow = orderbaseItem.locator(":scope > .pg-row");
  const margin = article.getByRole("region", { name: "Where it is written (11) — Larkspur Maps" });

  // Open source 2 at 1440px (two columns -> margin).
  const ref2 = orderbaseRow.getByRole("button", { name: /Source 2,/ });
  await ref2.click();
  await expect(margin).toContainText("Made-up passage 2 describing work on Larkspur Maps and Orderbase.");
  await expect(orderbaseItem.locator(":scope > .pg-inline-src")).toHaveCount(0);
  const wideTarget1 = await ref2.evaluate((btn) => {
    const id = btn.getAttribute("aria-controls") ?? "";
    const target = id ? document.getElementById(id) : null;
    return { expanded: btn.getAttribute("aria-expanded"), id, exists: Boolean(target), hidden: target?.hidden ?? true };
  });
  expect(wideTarget1.expanded).toBe("true");
  expect(wideTarget1.id).toContain("-src-body-2");
  expect(wideTarget1.exists).toBe(true);
  expect(wideTarget1.hidden).toBe(false);

  // Resize 1440 -> 1000 (single column -> moves inline directly under Orderbase, focus moves to ref2).
  await page.setViewportSize({ width: 1000, height: 900 });
  const inlineBox = orderbaseItem.locator(":scope > .pg-inline-src");
  await expect(inlineBox).toBeVisible();
  await expect(inlineBox).toContainText("Made-up passage 2 describing work on Larkspur Maps and Orderbase.");
  await expect(margin).not.toContainText("Made-up passage 2 describing work on Larkspur Maps and Orderbase.");
  await expect(ref2).toBeFocused();
  const narrowTarget = await ref2.evaluate((btn) => {
    const id = btn.getAttribute("aria-controls") ?? "";
    const target = id ? document.getElementById(id) : null;
    return { expanded: btn.getAttribute("aria-expanded"), id, exists: Boolean(target), hidden: target?.hidden ?? true };
  });
  expect(narrowTarget.expanded).toBe("true");
  expect(narrowTarget.id).toContain("-inline-");
  expect(narrowTarget.exists).toBe(true);
  expect(narrowTarget.hidden).toBe(false);

  // Resize 1000 -> 1440 (two columns -> moves back to margin, focus moves to margin source 2 button).
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(inlineBox).toHaveCount(0);
  await expect(margin).toContainText("Made-up passage 2 describing work on Larkspur Maps and Orderbase.");
  await expect(margin.getByRole("button", { name: /2\s*career-notes-2\.txt/ })).toBeFocused();
  const wideTarget2 = await ref2.evaluate((btn) => {
    const id = btn.getAttribute("aria-controls") ?? "";
    const target = id ? document.getElementById(id) : null;
    return { expanded: btn.getAttribute("aria-expanded"), id, exists: Boolean(target), hidden: target?.hidden ?? true };
  });
  expect(wideTarget2.expanded).toBe("true");
  expect(wideTarget2.id).toContain("-src-body-2");
  expect(wideTarget2.exists).toBe(true);
  expect(wideTarget2.hidden).toBe(false);

  // Also test opening source 7 (beyond #5 / behind "All 11") at 1000px and resizing 1000 -> 1440.
  await page.setViewportSize({ width: 1000, height: 900 });
  await orderbaseRow.getByRole("button", { name: "+4 more sources" }).click();
  const ref7 = orderbaseRow.getByRole("button", { name: /Source 7,/ });
  await ref7.click();
  await expect(inlineBox).toContainText("Made-up passage 7 describing work on Larkspur Maps and Orderbase.");

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(inlineBox).toHaveCount(0);
  await expect(margin.locator("li.pg-src")).toHaveCount(11);
  await expect(margin).toContainText("Made-up passage 7 describing work on Larkspur Maps and Orderbase.");
  await expect(margin.getByRole("button", { name: /7\s*career-notes-7\.txt/ })).toBeFocused();
  const wideTarget7 = await ref7.evaluate((btn) => {
    const id = btn.getAttribute("aria-controls") ?? "";
    const target = id ? document.getElementById(id) : null;
    return { expanded: btn.getAttribute("aria-expanded"), id, exists: Boolean(target), hidden: target?.hidden ?? true };
  });
  expect(wideTarget7.expanded).toBe("true");
  expect(wideTarget7.id).toContain("-src-body-7");
  expect(wideTarget7.exists).toBe(true);
  expect(wideTarget7.hidden).toBe(false);
});
