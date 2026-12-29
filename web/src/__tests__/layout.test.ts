import { describe, expect, it } from "vitest";
import { layout, MAX_WORDS, MIN_TARGET, NARROW, WIDE, type Word } from "../parts/layout.ts";

const NAMES = ["Welding", "TypeScript", "Frame geometry", "Kubernetes", "SQL", "Brazing", "Jig design", "Terraform", "Perl", "Tube bending", "Accounting", "Teaching", "Lathe work", "Python", "Customer calls", "Bookkeeping", "Rust", "Painting", "Wheel truing", "Fork alignment", "Writing", "Go", "Mentoring", "Hiring", "Budgets", "Testing", "CAD", "Sales", "Dropout design", "Steel", "Titanium", "Carbon layup", "Shop safety", "Supplier talks", "Shipping", "Pricing", "Photography", "Bash", "React", "Wheel building", "Extra one", "Extra two"];
const words: Word[] = NAMES.map((label, i) => ({ id: `w${i}`, label, weight: Math.max(1, 30 - i) }));

const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("layout", () => {
  it("gives the same places for the same words, whatever order they come in", () => {
    const one = layout(words, WIDE);
    const two = layout([...words].reverse(), WIDE);
    expect(two).toEqual(one);
  });

  for (const width of [WIDE, NARROW]) {
    it(`puts ${MAX_WORDS} words in ${width} wide with no two meeting and none outside`, () => {
      const out = layout(words, width);
      expect(out.words).toHaveLength(MAX_WORDS);
      for (const [i, a] of out.words.entries()) {
        expect(a.box.x).toBeGreaterThanOrEqual(0);
        expect(a.box.x + a.box.w).toBeLessThanOrEqual(width);
        expect(a.box.y).toBeGreaterThanOrEqual(0);
        expect(a.box.y + a.box.h).toBeLessThanOrEqual(out.height);
        expect(a.box.h).toBeGreaterThanOrEqual(MIN_TARGET);
        expect(a.w).toBeLessThanOrEqual(a.box.w);
        for (const b of out.words.slice(i + 1)) expect(overlap(a.box, b.box), `${a.id} and ${b.id}`).toBe(false);
      }
    });
  }

  it("draws a word that comes up more no smaller", () => {
    const out = layout(words, WIDE);
    const size = (id: string) => out.words.find((w) => w.id === id)!.fontSize;
    expect(size("w0")).toBeGreaterThan(size("w25"));
  });

  it("puts the picked word in the middle and its neighbours next", () => {
    const out = layout(words, WIDE, { centre: "w20", neighbours: ["w33"] });
    expect(out.words[0]!.id).toBe("w20");
    expect(out.words[1]!.id).toBe("w33");
    const first = layout(words, WIDE).words[0]!;
    expect(Math.abs(out.words[0]!.x - WIDE / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(first.x - WIDE / 2)).toBeLessThanOrEqual(1);
  });

  it("shrinks a name too long for the width", () => {
    const out = layout([{ id: "long", label: "A very long name for a skill that goes on and on", weight: 5 }], NARROW);
    expect(out.words[0]!.box.w).toBeLessThanOrEqual(NARROW - 16);
  });
});
