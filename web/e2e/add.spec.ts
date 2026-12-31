// The Add screen (ap-09) on the real server, against the made-up demo twin.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

async function openAdd(page: Page) {
  await page.getByRole("navigation").getByRole("link", { name: "Add" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Give your twin something to learn from" })).toBeVisible();
}

test("a file and a pasted transcript are added; Speaker 1 waits until the owner says that is them", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await openAdd(page);
  await page.getByLabel("Choose files").setInputFiles([
    { name: "kiln-notes.txt", mimeType: "text/plain", buffer: Buffer.from("I fire wood kilns.\nI teach glaze mixing.\n") },
    { name: "empty.txt", mimeType: "text/plain", buffer: Buffer.from("") },
  ]);
  const sent = page.getByRole("list", { name: "Files sent" });
  await expect(sent).toContainText("2 lines read");
  await expect(sent.getByRole("alert")).toContainText("Not added");

  const added = page.getByRole("list", { name: "Added lately" });
  await added.getByRole("button", { name: "Read and mark" }).click();
  await page.getByRole("checkbox", { name: "Line 2" }).check();
  await page.getByLabel("Line 2 shows the skill").fill("Glaze mixing");
  await page.getByRole("button", { name: "Suggest it" }).click();
  await expect(page.getByText("Suggested. It waits for your yes in Waiting.")).toBeVisible();

  await page.getByRole("button", { name: /Paste text/ }).click();
  await page.getByLabel("Its name").fill("studio call");
  await page.getByLabel(/A transcript/).check();
  await page.getByLabel("The text").fill("[00:01] Speaker 1: The glaze kiln needs a new element.\n[00:09] Speaker 2: I can order one.");
  await page.getByRole("button", { name: "Add it" }).click();
  // While it is held its title stays back too: it can be the private part.
  await expect(added).toContainText("A held recording");
  await expect(added).toContainText("Held");
  await expect(added).not.toContainText("studio call");
  await added.getByRole("button", { name: "Speaker 1: that is me" }).click();
  await expect(added.getByRole("button", { name: "Speaker 1 is not me" })).toBeVisible();
  await expect(added).toContainText("Searchable");
  await expect(added).toContainText("studio call");
});

for (const scheme of ["light", "dark"] as const) {
  test(`axe finds nothing serious on add, ${scheme}`, async ({ page, serve }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openWindow(page, await serve("demo"));
    await openAdd(page);
    await page.getByLabel("Choose files").setInputFiles([{ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("One line.\nAnother line.\n") }]);
    await expect(page.getByRole("list", { name: "Files sent" })).toContainText("2 lines read");
    await page.getByRole("list", { name: "Added lately" }).getByRole("button", { name: "Read and mark" }).click();
    await page.getByRole("checkbox", { name: "Line 1" }).check();
    await page.getByRole("button", { name: /Paste text/ }).click();
    await still(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}
