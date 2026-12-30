// Cards you can open are outlined at least 3:1 in light and in dark (PANT-4406, brand-system.yaml colors.rules).
// Read from the files the window loads: tokens.css for the colours, app.css for which colour each card draws.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = path.resolve(import.meta.dirname, "..");
const tokens = fs.readFileSync(path.join(src, "tokens.css"), "utf8");
const app = fs.readFileSync(path.join(src, "app.css"), "utf8");

/** Each card that opens something when pressed, by the rule that draws its outline. */
const OPENERS = [".home .homecard", ".row-button", ".view"];

function block(head: string): Record<string, string> {
  const at = tokens.indexOf(`${head} {`);
  expect(at, `${head} in tokens.css`).toBeGreaterThan(-1);
  const body = tokens.slice(at, tokens.indexOf("}", at));
  return Object.fromEntries([...body.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
}

const THEMES = {
  light: block(':root, [data-theme="light"]'),
  "dark (chosen)": block('[data-theme="dark"]'),
  "dark (as the computer is)": block(':root:not([data-theme="light"])'),
};

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const hi = Math.max(luminance(a), luminance(b));
  const lo = Math.min(luminance(a), luminance(b));
  return (hi + 0.05) / (lo + 0.05);
}

function border(selector: string): string {
  const at = app.indexOf(`\n${selector} {`);
  expect(at, `${selector} in app.css`).toBeGreaterThan(-1);
  const body = app.slice(at, app.indexOf("}", at));
  const found = /\bborder(?:-color)?:\s*([^;]+);/.exec(body);
  expect(found, `${selector} has an outline`).not.toBeNull();
  return found![1]!;
}

describe("outlines of cards you can open", () => {
  it.each(Object.entries(THEMES))("edge is at least 3:1 on paper and on lift, %s", (_name, colours) => {
    expect(contrast(colours.edge!, colours.paper!)).toBeGreaterThanOrEqual(3);
    expect(contrast(colours.edge!, colours.lift!)).toBeGreaterThanOrEqual(3);
  });

  it.each(OPENERS)("%s is outlined in edge, not line", (selector) => {
    expect(border(selector)).toMatch(/var\(--edge\)/);
  });

  it("line alone would not do, so it stays for cards that only show", () => {
    for (const colours of Object.values(THEMES)) expect(contrast(colours.line!, colours.lift!)).toBeLessThan(3);
  });
});
