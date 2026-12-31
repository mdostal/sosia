// The look and the movement come from the brand files, and nothing loads from outside.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const web = path.resolve(import.meta.dirname, "../..");
const repo = path.resolve(web, "..");
const read = (p: string) => fs.readFileSync(p, "utf8");
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "__tests__" ? [] : walk(path.join(dir, e.name))) : [path.join(dir, e.name)]));
const src = walk(path.join(web, "src"));
const ofType = (ext: string) => src.filter((f) => f.endsWith(ext));

describe("the window's look", () => {
  it("takes its movement from the brand's motion.css, unchanged", () => {
    expect(read(path.join(web, "src/motion.css"))).toBe(read(path.join(repo, ".pHive/brand/motion.css")));
  });

  it("takes its logo and icon from the brand, unchanged", () => {
    const pairs: Array<[string, string]> = [
      ["src/parts/logo-color.svg", ".pHive/brand/logo/color/logo-color.svg"],
      ["src/parts/logo-color-dark.svg", ".pHive/brand/logo/color/logo-color-dark.svg"],
      ["src/favicon.svg", ".pHive/brand/logo/favicon/favicon.svg"],
    ];
    for (const [copy, master] of pairs) expect(read(path.join(web, copy)), copy).toBe(read(path.join(repo, master)));
  });

  it("shows a suggestion from an answer as words that appear, never as a yes", () => {
    const yaml = read(path.join(repo, ".pHive", "brand", "motion.yaml"));
    const moment = (id: string) => yaml.split(/^  - id: /m).find((part) => part.startsWith(`${id}\n`)) ?? "";
    expect(moment("suggestion-arrives")).toMatch(/^    class: mo-appear$/m);
    expect(moment("suggestion-arrives")).toMatch(/No half, no tick.*mo-still/);
    expect(moment("waiting-yes")).toMatch(/^    trigger: "Yes"$/m);
    expect(moment("waiting-yes")).toMatch(/class: \[mo-meet, mo-tick\]/);
  });

  it("moves nothing outside motion.css", () => {
    for (const file of ofType(".css").filter((f) => !f.endsWith("motion.css"))) {
      expect(read(file), file).not.toMatch(/transition|animation|@keyframes/);
    }
    // The one exception motion.yaml names: `opening` is the brand's film.js, "driven by requestAnimationFrame. Not in motion.css".
    // And card-throw: a card held in the hand, "Deck.tsx, element.animate". Both ask for less motion.
    const film = path.join(web, "src", "parts", "Opening.tsx");
    const deck = path.join(web, "src", "parts", "Deck.tsx");
    for (const file of [...ofType(".tsx"), ...ofType(".ts")].filter((f) => f !== film && f !== deck)) expect(read(file), file).not.toMatch(/\.animate\(|requestAnimationFrame/);
    expect(read(film)).toMatch(/lessMotion\(\)/);
    expect(read(deck)).toMatch(/lessMotion\(\)/);
    const yaml = read(path.join(repo, ".pHive", "brand", "motion.yaml"));
    expect(yaml).toMatch(/- id: card-throw[\s\S]*?build: "Deck\.tsx, element\.animate/);
  });

  it("writes no inline style, which the window's CSP would refuse", () => {
    for (const file of ofType(".tsx")) expect(read(file), file).not.toMatch(/\bstyle=|dangerouslySetInnerHTML|innerHTML/);
    expect(read(path.join(web, "index.html"))).not.toMatch(/<style|style=|<script>(?!\s*<\/script>)/);
  });

  it("sets no text under 13 px", () => {
    for (const file of ofType(".css")) {
      for (const m of read(file).matchAll(/font-size:\s*([\d.]+)(px|rem|em)/g)) {
        const px = m[2] === "px" ? Number(m[1]) : Number(m[1]) * 16;
        expect(px, `${file}: ${m[0]}`).toBeGreaterThanOrEqual(13);
      }
    }
  });

  it("loads nothing from outside", () => {
    for (const file of [...src, path.join(web, "index.html")]) {
      const text = read(file).replace(/xmlns(:\w+)?="http:\/\/www\.w3\.org\/[^"]*"/g, "");
      expect(text, file).not.toMatch(/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}\//i);
      expect(text, file).not.toMatch(/@import\s+url\(\s*["']?https?:/);
    }
  });
});
