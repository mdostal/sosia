// Holding a paper on Add and on the opened paper (rt-55, brief I), in the built window:
// keyboard-only flow with motion preferences, and every state across viewports, schemes and 200 % text.
// Every person, firm and paper here is made up.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

const FREE = { state: "free", by: "words", reason: null } as const;
const UNLOOKED = { state: "not_looked_at", by: null, reason: null } as const;
const OWNER = { state: "held", by: "owner", reason: "owner" } as const;
const WORDS = (reason: "health" | "legal" | "tax" | "someone_else" | "unsure") =>
  ({ state: "held", by: "words", reason }) as const;

const focusedText = (page: Page) => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");

async function openAdd(page: Page) {
  await page.getByRole("navigation").getByRole("link", { name: "Add" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Give your twin something to learn from" })).toBeVisible();
}

async function fine(page: Page, what: string, within: string): Promise<void> {
  await still(page);
  const sideways = await page
    .locator(`${within}, ${within} *`)
    .evaluateAll((all) =>
      all
        .filter((e) => {
          const style = getComputedStyle(e);
          if (style.position === "fixed" || e.classList.contains("visually-hidden")) return false;
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.right > innerWidth + 1;
        })
        .map((e) => `${e.tagName}.${e.className}:${Math.round(e.getBoundingClientRect().right)}>${innerWidth}`),
    );
  expect(sideways, `${what}: sideways`).toEqual([]);

  const small = await page
    .locator(`${within} button`)
    .evaluateAll((all) =>
      all
        .filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.height < 44 || r.width < 44);
        })
        .map((b) => `${b.textContent?.trim()} (${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)})`),
    );
  expect(small, `${what}: small targets`).toEqual([]);

  const cut = await page
    .locator(`${within} :is(p, li, h1, h2, h3, button)`)
    .evaluateAll((all) =>
      all
        .filter((e) => {
          if (e.classList.contains("visually-hidden")) return false;
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && e.scrollWidth > e.clientWidth + 1;
        })
        .map((e) => `${e.tagName}:${e.textContent?.trim().slice(0, 40)}`),
    );
  expect(cut, `${what}: cut words`).toEqual([]);

  const { violations } = await new AxeBuilder({ page }).include(within).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical" || v.impact === "moderate");
  expect(
    serious.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
    `${what}: axe`,
  ).toEqual([]);

  const covered = await page.evaluate(() => {
    const e = document.activeElement as HTMLElement | null;
    if (!e || e === document.body || e.id === "main") return null;
    const box = e.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) return null;
    const bar = document.querySelector(".bar")?.getBoundingClientRect().top ?? innerHeight;
    return box.top >= -1 && box.bottom <= bar + 1 ? null : `${e.textContent?.trim()}: ${box.top} to ${box.bottom}, bar at ${bar}`;
  });
  expect(covered, `${what}: focus out of sight`).toBeNull();
}

const shot = async (page: Page, name: string, fullPage = true) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
};

for (const motion of ["no-preference", "reduce"] as const) {
  test(`real server keyboard flow: hold, open held paper, Show it to me, let go, Escape, motion ${motion}`, async ({ page, serve }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await openWindow(page, await serve("demo"));
    await openAdd(page);

    await page.getByLabel("Choose files").setInputFiles([
      {
        name: "timetable-notes.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("North Pier winter ferry timetable\nBus 14 leaves depot at 06:10\n"),
      },
      {
        name: "clinic-visit-2025.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Patient: Marlo Quill\nDiagnosis: seasonal allergy\nLab results: hemoglobin 14 g/dL\n"),
      },
    ]);

    const heldSection = page.locator("section.heldlist");
    await expect(heldSection.getByRole("heading", { name: "Held papers, 1" })).toBeVisible();
    await expect(heldSection).toContainText("clinic-visit-2025.txt");
    await expect(heldSection).toContainText("It looks like health, legal or tax.");

    // Track animations started by holding timetable-notes.txt via keyboard Enter.
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __seen?: string[] }).__seen = seen;
      document.addEventListener("animationstart", (e) => seen.push(e.animationName));
    });

    const holdTimetable = page.getByRole("button", { name: "Hold this paper: timetable-notes.txt" });
    await holdTimetable.focus();
    await page.keyboard.press("Enter");

    const letGoTimetable = page.getByRole("button", { name: "Let it go: timetable-notes.txt" });
    await expect(letGoTimetable).toBeVisible();
    await expect(letGoTimetable).toBeFocused();
    await expect(heldSection.getByRole("heading", { name: "Held papers, 2" })).toBeVisible();

    const timetableRow = page.getByRole("list", { name: "Added lately" }).locator("li").filter({ hasText: "timetable-notes.txt" });
    await expect(timetableRow).toContainText("You held it.");
    await expect(timetableRow.getByRole("button", { name: "Read it for me" })).toHaveCount(0);
    await expect(timetableRow.getByRole("button", { name: "Read and mark" })).toHaveCount(0);

    await expect.poll(() => page.evaluate(() => (window as unknown as { __seen?: string[] }).__seen ?? [])).toContain("mo-appear");
    const started = await page.evaluate(() => (window as unknown as { __seen?: string[] }).__seen ?? []);
    expect(started.every((name) => name === "mo-appear")).toBe(true);
    expect(await timetableRow.locator(".mo-appear").first().evaluate((e) => getComputedStyle(e).animationDuration)).toBe(
      motion === "reduce" ? "0.12s" : "0.16s",
    );

    // Open clinic-visit-2025.txt via keyboard Enter on its link in Held papers.
    const clinicLink = heldSection.getByRole("link", { name: "clinic-visit-2025.txt" });
    await clinicLink.focus();
    await page.keyboard.press("Enter");

    const panel = page.locator("aside.source");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("heading", { level: 2 })).toBeFocused();
    await expect(panel).toContainText("Its words are not shown here.");
    await expect(panel).toContainText("It looks like health, legal or tax.");

    // Show it to me locally: focuses the banner and reveals the lines.
    const showBtn = panel.getByRole("button", { name: "Show it to me: clinic-visit-2025.txt" });
    await showBtn.focus();
    await page.keyboard.press("Enter");
    await expect(panel.locator(".held-note")).toBeVisible();
    await expect(panel.locator(".held-note")).toBeFocused();
    await expect(panel).toContainText("Diagnosis: seasonal allergy");

    // Let it go from the panel, then close with Escape -> focus returns to clinic-visit-2025.txt link.
    const panelLetGo = panel.getByRole("button", { name: "Let it go: clinic-visit-2025.txt" });
    await panelLetGo.focus();
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("button", { name: "Show its words" })).toBeVisible();
    await expect(heldSection.getByRole("heading", { name: "Held papers, 1" })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(clinicLink).toBeFocused();
  });
}

test("under 1100 px (900 px) opening a paper makes main inert and pale, and clicking the veil closes it", async ({ page, serve }) => {
  await page.setViewportSize({ width: 900, height: 820 });
  await openWindow(page, await serve("demo"));
  await openAdd(page);

  await page.getByLabel("Choose files").setInputFiles([
    { name: "timetable-notes.txt", mimeType: "text/plain", buffer: Buffer.from("Line one\nLine two\n") },
  ]);
  const link = page.getByRole("list", { name: "Added lately" }).getByRole("link", { name: "timetable-notes.txt" });
  await link.click();

  await expect(page.locator("aside.source")).toBeVisible();
  expect(await page.locator("#main").evaluate((el) => (el as HTMLElement).inert)).toBe(true);
  expect(await page.locator("#main").evaluate((el) => getComputedStyle(el).opacity)).toBe("0.35");

  // Click the visible left side of the veil to close the paper.
  await page.locator(".paper-veil").click({ position: { x: 40, y: 120 } });
  await expect(page.locator("aside.source")).toHaveCount(0);
  expect(await page.locator("#main").evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  await expect(link).toBeFocused();
});

// Mocked payloads for checking every Brief I state across viewports, schemes and 200 % text.
const HELD_SOME = [
  { link: "sosia:document/101", name: "old-resume.docx", ...WORDS("unsure") },
  { link: "sosia:document/102", name: "committee-letter.pdf", ...WORDS("unsure") },
  { link: "sosia:document/103", name: "reference-for-robin-vale.docx", ...WORDS("someone_else") },
  { link: "sosia:document/104", name: "scan-004.txt", ...WORDS("health") },
  { link: "sosia:document/105", name: "year-end-form-2025.pdf", ...WORDS("tax") },
  { link: "sosia:document/106", name: "workshop-lease.pdf", ...WORDS("legal") },
  { link: "sosia:document/107", name: "ideas-for-the-shop.txt", ...OWNER },
];
const HELD_40 = Array.from({ length: 40 }, (_, i) => ({
  link: `sosia:document/${200 + i}`,
  name: i < 5 ? `unsure-note-${String(i + 1).padStart(2, "0")}.txt` : i < 12 ? `letter-robin-${i}.docx` : `scan-${String(i + 1).padStart(3, "0")}.txt`,
  ...(i < 5 ? WORDS("unsure") : i < 12 ? WORDS("someone_else") : i < 32 ? WORDS("tax") : OWNER),
}));

const ADDED_SOME = [
  { kind: "document", link: "sosia:document/108", id: 108, name: "timetable-notes.txt", addedAt: "2026-07-01T10:00:00Z", note: null, lineCount: 12, held: null, hold: FREE, suggestions: { waiting: 0, kept: 0 }, onTheMap: ["Timetables"] },
  { kind: "document", link: "sosia:document/109", id: 109, name: "offer-letter.txt", addedAt: "2026-07-01T09:50:00Z", note: null, lineCount: 18, held: null, hold: UNLOOKED, suggestions: { waiting: 0, kept: 0 }, onTheMap: [] },
  { kind: "document", link: "sosia:document/101", id: 101, name: null, addedAt: "2026-07-01T09:40:00Z", note: null, lineCount: 46, held: "may be private", hold: WORDS("unsure"), suggestions: { waiting: 0, kept: 0 }, onTheMap: [] },
  { kind: "document", link: "sosia:document/104", id: 104, name: null, addedAt: "2026-07-01T09:30:00Z", note: null, lineCount: 31, held: "may be private", hold: WORDS("health"), suggestions: { waiting: 0, kept: 0 }, onTheMap: [] },
  { kind: "document", link: "sosia:document/107", id: 107, name: null, addedAt: "2026-07-01T09:20:00Z", note: null, lineCount: 9, held: "held by the owner", hold: OWNER, suggestions: { waiting: 0, kept: 0 }, onTheMap: [] },
];

type Mode =
  | "some"
  | "look"
  | "look-stopped"
  | "none"
  | "forty"
  | "not-saved"
  | "list-failed"
  | "let-go"
  | "mirror"
  | "paper-held"
  | "paper-shown"
  | "paper-remote"
  | "paper-quote";

const SIZES = [
  ...[1440, 390].flatMap((width) => (["light", "dark"] as const).map((scheme) => ({ width, scheme, text: 100 }))),
  { width: 320, scheme: "light" as const, text: 100 },
  { width: 1100, scheme: "dark" as const, text: 100 },
  { width: 1440, scheme: "light" as const, text: 200 },
  { width: 390, scheme: "light" as const, text: 200 },
];

for (const { width, scheme, text } of SIZES) {
  test(`every state, ${width} ${scheme}, text ${text} %`, async ({ page, serve }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    let mode: Mode = "some";

    await page.route("**/api/status", async (route) => {
      if (mode !== "mirror") return route.continue();
      const response = await route.fetch();
      const body = (await response.json()) as { twin?: Record<string, unknown> };
      if (body.twin) body.twin.mode = "mirror";
      return route.fulfill({ response, json: body });
    });
    await page.route("**/api/intake", (route) => route.fulfill({ status: 200, json: { folders: [], refuse: [] } }));
    await page.route("**/api/added*", (route) => {
      if (mode === "mirror" || mode === "none") {
        return route.fulfill({ status: 200, json: { items: [ADDED_SOME[0]] } });
      }
      return route.fulfill({ status: 200, json: { items: ADDED_SOME } });
    });
    await page.route("**/api/papers/held*", (route) => {
      const url = new URL(route.request().url());
      const after = url.searchParams.get("after");
      if (mode === "list-failed") {
        return route.fulfill({ status: 500, json: { error: { code: "internal", message: "Could not read." } } });
      }
      if (mode === "look") {
        return route.fulfill({ status: 200, json: { look: { going: true, looked: 38, all: 142 }, held: 3, items: HELD_SOME.slice(2, 5), next: null } });
      }
      if (mode === "look-stopped") {
        return route.fulfill({ status: 200, json: { look: { going: false, looked: 38, all: 142 }, held: 0, items: [], next: null } });
      }
      if (mode === "none" || mode === "mirror") {
        return route.fulfill({ status: 200, json: { look: { going: false, looked: 10, all: 10 }, held: 0, items: [], next: null } });
      }
      if (mode === "forty") {
        const pageItems = after ? HELD_40.slice(10, 20) : HELD_40.slice(0, 10);
        return route.fulfill({
          status: 200,
          json: { look: { going: false, looked: 40, all: 40 }, held: 40, items: pageItems, next: after ? "2.219" : "1.209" },
        });
      }
      return route.fulfill({ status: 200, json: { look: { going: false, looked: 12, all: 12 }, held: HELD_SOME.length, items: HELD_SOME, next: null } });
    });
    await page.route("**/api/papers/hold*", (route) => {
      if (route.request().method() === "POST") {
        if (mode === "not-saved") return route.fulfill({ status: 500, json: { error: { code: "internal", message: "Disk busy." } } });
        return route.fulfill({ status: 200, json: { link: "sosia:document/108", held: "held by the owner" } });
      }
      const url = new URL(route.request().url());
      const id = Number(url.searchParams.get("document"));
      if (id === 108) {
        return route.fulfill({ status: 200, json: { link: "sosia:document/108", name: "timetable-notes.txt", ...FREE } });
      }
      return route.fulfill({ status: 200, json: { link: `sosia:document/${id}`, name: "scan-004.txt", ...WORDS("health") } });
    });
    await page.route("**/api/papers/release", (route) => {
      if (mode === "not-saved") return route.fulfill({ status: 500, json: { error: { code: "internal", message: "Disk busy." } } });
      return route.fulfill({ status: 200, json: { link: "sosia:document/104", held: null } });
    });
    await page.route("**/api/papers/show*", (route) => {
      if (mode === "paper-remote") {
        return route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "Showing a held paper's words is done at the computer Sosia runs on." } } });
      }
      return route.fulfill({
        status: 200,
        json: {
          link: "sosia:document/104",
          name: "scan-004.txt",
          date: "2026-07-01T09:30:00Z",
          held: "may be private",
          hold: WORDS("health"),
          note: null,
          lineCount: 3,
          lines: [
            { link: "sosia:document/104#line=1", line: 1, here: false, text: "Clinic visit summary for Marlo Quill" },
            { link: "sosia:document/104#line=2", line: 2, here: false, text: "Routine check at Harbour Lane Clinic" },
            { link: "sosia:document/104#line=3", line: 3, here: false, text: "Follow-up in six months" },
          ],
        },
      });
    });
    await page.route("**/api/open*", (route) => {
      const link = new URL(route.request().url()).searchParams.get("link") ?? "";
      if (link.startsWith("sosia:evidence/")) {
        return route.fulfill({
          status: 200,
          json: {
            link,
            held: null,
            evidence: { source: "sosia:document/108#line=2", source_kind: "document", passage: "Bus 14 leaves the depot at 06:10" },
          },
        });
      }
      return route.fulfill({ status: 200, json: { link, visibility: "private", date: "2026-07-01T09:30:00Z", held: "may be private" } });
    });
    await page.route("**/api/seen*", (route) => route.fulfill({ status: 404, json: {} }));
    await page.route("**/api/sides/piece*", (route) => route.fulfill({ status: 404, json: {} }));

    const served = await serve("demo");
    await openWindow(page, served);
    // Open Add while wide so the one-time code is traded and kept in sessionStorage before any resize or reload.
    await openAdd(page);
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });

    const visitAdd = async (nextMode: Mode) => {
      mode = nextMode;
      await page.goto(`${served.url}#/add`);
      await page.reload();
      if (text !== 100) {
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}%`;
        }, text);
      }
      await expect(page.getByRole("heading", { level: 1, name: "Give your twin something to learn from" })).toBeVisible();
    };

    const tag = `${width}-${scheme}${text === 100 ? "" : `-t${text}`}`;
    const fullCheck = width === 1440 || width === 390 || width === 320 || width === 1100;

    // 1. Some held + mixed Added lately
    await visitAdd("some");
    await expect(page.getByRole("heading", { name: "Held papers, 7" })).toBeVisible();
    await fine(page, `some ${tag}`, ".heldlist");
    await fine(page, `added-some ${tag}`, ".added");
    if (fullCheck) await shot(page, `add-some-${tag}`);

    // 2. First look going (38 of 142)
    await visitAdd("look");
    await expect(page.getByRole("heading", { name: "Held papers, 3 so far" })).toBeVisible();
    await fine(page, `look ${tag}`, ".heldlist");
    if (text === 100 && (width === 1440 || width === 390)) await shot(page, `add-look-${tag}`);

    // 3. First look stopped
    await visitAdd("look-stopped");
    await expect(page.getByText("None is held so far.")).toBeVisible();
    await fine(page, `look-stopped ${tag}`, ".heldlist");

    // 4. None held
    await visitAdd("none");
    await expect(page.getByText(/None is held\./)).toBeVisible();
    await fine(page, `none ${tag}`, ".heldlist");

    // 5. 40 held + pagination + focus on first new name
    await visitAdd("forty");
    await expect(page.getByRole("heading", { name: "Held papers, 40" })).toBeVisible();
    await expect(page.getByText("10 of 40 shown")).toBeVisible();
    await page.getByRole("button", { name: "Show 10 more" }).click();
    await expect(page.getByText("20 of 40 shown")).toBeVisible();
    expect(await focusedText(page)).toBe(HELD_40[10]!.name);
    await fine(page, `forty ${tag}`, ".heldlist");

    // 6. Not saved
    await visitAdd("not-saved");
    await page.getByRole("button", { name: "Let it go: scan-004.txt" }).first().click();
    await expect(page.locator(".heldlist .nosave")).toBeVisible();
    await fine(page, `not-saved ${tag}`, ".heldlist");
    if (text === 100 && width === 1440 && scheme === "light") await shot(page, `add-not-saved-${tag}`);

    // 7. List failed
    await visitAdd("list-failed");
    await expect(page.locator(".heldlist .nosave")).toBeVisible();
    await fine(page, `list-failed ${tag}`, ".heldlist");

    // 8. Let go (stays in list)
    await visitAdd("let-go");
    await page.getByRole("button", { name: "Let it go: scan-004.txt" }).first().click();
    await expect(page.locator(".heldlist").getByText("Let go. Your twin may use it again.")).toBeVisible();
    await fine(page, `let-go ${tag}`, ".heldlist");

    // 9. Mirror (copy of GigRadar)
    await visitAdd("mirror");
    await expect(page.locator(".heldlist")).toContainText("copy of what GigRadar holds");
    await expect(page.getByRole("button", { name: /Hold this paper|Let it go/ })).toHaveCount(0);
    await fine(page, `mirror ${tag}`, ".heldlist");

    // 10. Opened held paper + Show it to me + paired-device 403
    await visitAdd("paper-held");
    await page.locator(".heldlist").getByRole("link", { name: "scan-004.txt" }).click();
    await expect(page.locator("aside.source")).toBeVisible();
    await expect(page.locator("aside.source")).toContainText("Its words are not shown here.");
    await fine(page, `paper-held ${tag}`, "aside.source");
    if (fullCheck) await shot(page, `paper-held-${tag}`, false);

    mode = "paper-shown";
    await page.locator("aside.source").getByRole("button", { name: "Show it to me: scan-004.txt" }).click();
    await expect(page.locator("aside.source .held-note")).toBeVisible();
    await fine(page, `paper-shown ${tag}`, "aside.source");
    if (text === 100 && (width === 1440 || width === 390)) await shot(page, `paper-shown-${tag}`, false);

    await visitAdd("paper-remote");
    await page.locator(".heldlist").getByRole("link", { name: "scan-004.txt" }).click();
    await page.locator("aside.source").getByRole("button", { name: "Show it to me: scan-004.txt" }).click();
    await expect(page.locator("aside.source")).toContainText("done at the computer Sosia runs on.");
    await fine(page, `paper-remote ${tag}`, "aside.source");

    // 11. Quoted passage on Record ("Holding the paper it comes from")
    if (text === 100 && (width === 1440 || width === 390)) {
      mode = "paper-quote";
      await page.goto(`${served.url}#/record?open=${encodeURIComponent("sosia:evidence/7")}`);
      await page.reload();
      await expect(page.locator("aside.source").getByRole("heading", { name: "Holding the paper it comes from" })).toBeVisible();
      await fine(page, `paper-quote ${tag}`, "aside.source");
      await shot(page, `paper-quote-${tag}`, false);
    }
  });
}
