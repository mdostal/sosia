import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkContrast, compareCss, contrastRatio, fontFiles, toCss } from "../../scripts/tokens.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CHECK = path.join(ROOT, "scripts/check-tokens");
const JSON_FILE = ".pHive/brand/tokens.json";
const CSS_FILE = "web/src/tokens.css";
const MOTION_FILE = ".pHive/brand/motion.css";

const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
const tokens = () => JSON.parse(read(JSON_FILE));

describe("tokens.json and tokens.css", () => {
  it("agree as they are", () => {
    expect(compareCss(tokens(), read(CSS_FILE))).toEqual([]);
  });

  it("names a value that was changed in the css, and in which theme", () => {
    const css = read(CSS_FILE);
    const at = css.lastIndexOf("--paper: #111917");
    const problems = compareCss(tokens(), css.slice(0, at) + "--paper: #111918" + css.slice(at + "--paper: #111917".length));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/--paper .*data-theme="dark".*#111917.*#111918/);
  });

  it("names a value that was changed in the json", () => {
    const changed = tokens();
    changed["border-radius"].large.value = "15px";
    expect(compareCss(changed, read(CSS_FILE)).join("\n")).toMatch(/--radius-large .*15px.*14px/);
  });

  it("names a token that is missing, and one nobody asked for", () => {
    const css = toCss(tokens());
    expect(compareCss(tokens(), css.replace(/ *--min-target:.*\n/, "")).join("\n")).toMatch(/--min-target .*missing/);
    expect(compareCss(tokens(), css.replace(":root", ":root { --extra: 1px; }\n:root")).join("\n")).toMatch(/--extra .*not in tokens\.json/);
  });

  it("sees a second value for the same token, which would win in the browser", () => {
    const css = read(CSS_FILE).replace(/( *--ink: #16211d;)/, "$1\n  --ink: #000000;");
    expect(compareCss(tokens(), css).join("\n")).toMatch(/--ink .*#000000/);
  });
});

describe("the brand fonts", () => {
  it("name a file of their package for every face, and the window depends on that package", () => {
    const files = fontFiles(tokens());
    expect(new Set(files.map(({ face }) => face.family))).toEqual(new Set(["Alegreya", "Alegreya Sans"]));
    const web = JSON.parse(read("web/package.json"));
    for (const { face, url } of files) {
      expect(web.dependencies).toHaveProperty([face.package]);
      expect(fs.existsSync(path.join(ROOT, "node_modules", url)), url).toBe(true);
    }
  });

  it("are written into tokens.css as @font-face, served by the window itself", () => {
    const css = read(CSS_FILE);
    expect(css.match(/@font-face/g)).toHaveLength(fontFiles(tokens()).length);
    expect(css).toContain('src: url("@fontsource/alegreya/files/alegreya-latin-700-normal.woff2") format("woff2");');
    expect(css).not.toMatch(/url\(["']?(?:https?:)?\/\//);
  });
});

describe("contrast", () => {
  it("is computed as WCAG 2 does", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  it("passes as it is, in light and dark", () => {
    expect(checkContrast(tokens())).toEqual([]);
  });

  it("names the text, its ground and the theme when text is too faint", () => {
    const changed = tokens();
    changed.color.dark.soft.value = "#5f6d67";
    const problems = checkContrast(changed);
    expect(problems.join("\n")).toMatch(/dark: soft on paper .*4\.5/);
    expect(problems.join("\n")).not.toMatch(/light:/);
  });

  it("holds the outline of a control to 3, not 4.5", () => {
    const changed = tokens();
    changed.color.light.edge.value = "#9aa8a2";
    expect(checkContrast(changed).join("\n")).toMatch(/light: edge on paper .*needs 3/);
  });

  it("does not pass a pair it cannot measure", () => {
    const changed = tokens();
    delete changed.color.dark.done;
    changed.color.light.ink.value = "black";
    const problems = checkContrast(changed).join("\n");
    expect(problems).toMatch(/dark: done on paper/);
    expect(problems).toMatch(/light: ink on paper/);
    changed.$extensions.sosia.contrast = [];
    expect(checkContrast(changed)).not.toEqual([]);
  });
});

describe("scripts/check-tokens", () => {
  let dir: string;
  const run = (...args: string[]) => spawnSync(process.execPath, [CHECK, ...args], { cwd: dir, encoding: "utf8" });
  const edit = (file: string, from: string, to: string) => {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    expect(text).toContain(from);
    fs.writeFileSync(path.join(dir, file), text.replace(from, to));
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-tokens-"));
    for (const file of [JSON_FILE, CSS_FILE, MOTION_FILE]) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, file), path.join(dir, file));
    }
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("passes on what is in the repo", () => {
    const done = run();
    expect(done.stderr).toBe("");
    expect(done.stdout).toMatch(/check-tokens OK/);
    expect(done.status).toBe(0);
  });

  it("fails on a changed value, and --write mends the css", () => {
    edit(CSS_FILE, "--you: #f6bb35", "--you: #f6bb36");
    const failed = run();
    expect(failed.status).toBe(1);
    expect(failed.stderr).toMatch(/--you /);
    expect(run("--write").status).toBe(0);
    expect(run().status).toBe(0);
    expect(fs.readFileSync(path.join(dir, CSS_FILE), "utf8")).toBe(read(CSS_FILE));
  });

  it("fails on contrast that is too low, also with --write", () => {
    edit(JSON_FILE, "#4b5a54", "#8b9a94");
    const failed = run("--write");
    expect(failed.status).toBe(1);
    expect(failed.stderr).toMatch(/light: soft on paper/);
    expect(fs.readFileSync(path.join(dir, CSS_FILE), "utf8")).toBe(read(CSS_FILE));
  });

  it("fails when motion.css keeps another time than the tokens", () => {
    edit(MOTION_FILE, "--mo-quick: 160ms", "--mo-quick: 170ms");
    const failed = run();
    expect(failed.status).toBe(1);
    expect(failed.stderr).toMatch(/motion\.css: --mo-quick .*160ms.*170ms/);
  });
});
