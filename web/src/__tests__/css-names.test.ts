// A size or colour name that does not exist is dropped by the browser without a word, and the gap is gone.
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const SRC = path.join(import.meta.dirname, "..");

test("every name app.css uses without a fallback is defined somewhere", () => {
  const files = (fs.readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.(css|tsx?)$/.test(f) && !f.includes("__tests__"));
  const all = files.map((f) => fs.readFileSync(path.join(SRC, f), "utf8")).join("\n");
  const defined = new Set([...all.matchAll(/(--[a-z0-9-]+)["']?\]?\s*:/g)].map((m) => m[1]));
  for (const m of all.matchAll(/setProperty\(\s*["'](--[a-z0-9-]+)/g)) defined.add(m[1]);
  const used = [...fs.readFileSync(path.join(SRC, "app.css"), "utf8").matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]);
  expect(used.length).toBeGreaterThan(100);
  expect([...new Set(used)].filter((name) => !defined.has(name))).toEqual([]);
});
