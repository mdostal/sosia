// Review by talking and full stops (PANT-4816): a full stop strictly inside a known name is kept
// with it ("Node.js"); every other one splits. In doubt an item waits. Made-up names only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { suggest, type Change } from "../record.ts";
import { readBack } from "../review.ts";

let root: string;
let open: DatabaseSync[] = [];
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-full-stops-"));
});
afterEach(() => {
  for (const db of open.splice(0)) db.close();
  fs.rmSync(root, { recursive: true, force: true });
});

/** A twin with one talk over these names, and what an answer to it would store. */
function talk(mode: "level" | "yes", names: readonly string[]): (answer: string) => Record<string, string> {
  const home = path.join(root, `twin-${open.length}`);
  makeDemo({ home, mode: "own" });
  for (const name of names) {
    const change: Change = mode === "level" ? { do: "level", kind: "skill", name, level: "intermediate" } : { do: "fact", kind: "project", name };
    expect(suggest(home, { source: `https://notes.example/${encodeURIComponent(name)}`, change, passage: `${name} came up.` }, { now: "2026-07-01T10:00:00.000Z" })).toBe("added");
  }
  const db = openTwin(home);
  open.push(db);
  return (answer) => Object.fromEntries(readBack(db, answer).store.map((item) => [item.name, (item.level ?? item.answer)!]));
}

type Cases = ReadonlyArray<readonly [string, Record<string, string>]>;
const check = (stored: (answer: string) => Record<string, string>, cases: Cases) => {
  for (const [answer, expected] of cases) expect.soft(stored(answer), answer).toEqual(expected);
};

describe("a full stop strictly inside a known name", () => {
  it("stays with the name", () => {
    const skills = talk("level", ["Node.js", "ASP.NET", "St. Alder", "Harbour Suite 8.1", "J. R. Alder", "v2.1.3", "Rust"]);
    check(skills, [
      ["Node.js intermediate, ASP.NET advanced. The rest basic.", { "Node.js": "intermediate", "ASP.NET": "advanced", "St. Alder": "entry", "Harbour Suite 8.1": "entry", "J. R. Alder": "entry", "v2.1.3": "entry", Rust: "entry" }],
      ["st. alder expert, HARBOUR SUITE 8.1 basic, J. R. Alder advanced, V2.1.3 expert", { "St. Alder": "expert", "Harbour Suite 8.1": "entry", "J. R. Alder": "advanced", "v2.1.3": "expert" }],
      ["I am expert at Node.js. Rust is basic.", { "Node.js": "expert", Rust: "entry" }],
      ['"Node.js expert." Skip Rust', { "Node.js": "expert" }],
      ["Node.js expert.Rust", { "Node.js": "expert" }],
      ["MyNode.js expert", {}],
      ["Node.jsx expert", {}],
      [`${".".repeat(3980)}x Node.js expert`, { "Node.js": "expert" }],
    ]);
  });
});

describe("the review's examples", () => {
  it("never carries a value over a sentence end", () => {
    check(talk("level", ["Rust", "Zig"]), [
      ...["(Rust entry.) Skip Zig", '"Rust entry." Skip Zig', "[Rust entry.] Skip Zig", "Rust entry.Skip Zig", "Rust entry.Zig later", "Rust entry.Zig", "Rust entry? Skip Zig", "Rust entry... Skip Zig"].map((a) => [a, { Rust: "entry" }] as const),
      ...["Rust entry.Zig expert", "(Rust entry.) Zig expert", '"Rust entry." Zig expert', "Rust entry? Zig expert!"].map((a) => [a, { Rust: "entry", Zig: "expert" }] as const),
      ["Go expert.Rust", {}],
      // The same fault without any full stop in a name, on origin/dev too.
      ["Rust. no, Zig expert", { Zig: "expert" }],
      ["Rust, no, Zig expert", { Zig: "expert" }],
      ["Rust. never used. Zig expert", { Zig: "expert" }],
      ["Rust, I hardly know it, the rest basic", { Zig: "entry" }],
    ]);
    check(talk("yes", ["Bridge survey", "Shop lead"]), [
      ['"Bridge survey yes." Shop lead later', { "Bridge survey": "yes" }],
      ["Bridge survey no.Skip Shop lead", { "Bridge survey": "no" }],
      ["Bridge survey. wasn't me. Shop lead yes", { "Shop lead": "yes" }],
    ]);
  });

  it("does not protect a trailing full stop: the name waits, also from 'the rest'", () => {
    check(talk("level", ["Ph.D.", "Alder Inc.", "Rust"]), [
      ...["Ph.D. no, Rust expert", "Ph.D. never used. Rust expert", "Ph.D. I don't use. Rust expert", "Ph.D. not at all, Rust expert"].map((a) => [a, { Rust: "expert" }] as const),
      ["Alder Inc. I hardly know. Rust is basic.", { Rust: "entry" }],
      ["Ph.D. no. the rest basic", { "Alder Inc.": "entry", Rust: "entry" }],
      ["Ph.D. never did it. All the rest basic.", { "Alder Inc.": "entry", Rust: "entry" }],
      ["I hardly know Alder Inc. at basic level", {}],
      ["Skip Alder Inc. The rest basic", { "Ph.D.": "entry", Rust: "entry" }],
    ]);
    check(talk("level", ["А.Б.", "Rust"]), [["А.Б. never used. Rust basic", { Rust: "entry" }]]);
    const places = talk("yes", ["St. Alder", "Alder Inc.", "J. R. Alder", "A.B.", "Shop lead"]);
    check(places, [
      ["St. Alder yes, the rest no", { "St. Alder": "yes", "Alder Inc.": "no", "J. R. Alder": "no", "A.B.": "no", "Shop lead": "no" }],
      ["J. R. Alder yes. Shop lead no.", { "J. R. Alder": "yes", "Shop lead": "no" }],
    ]);
    // A cut name may make the rest of the answer unclear, but is never given anything.
    for (const answer of ["Alder Inc. is not my company, Shop lead yes", "Alder Inc. wasn't me, Shop lead yes", "Alder Inc. didn't happen, Shop lead yes", "A.B. wasn't me, Shop lead yes", "Yes to A.B. Skip Shop lead", "Yes to Alder Inc. Skip Shop lead", '"Yes to Alder Inc." Skip Shop lead']) {
      const got = places(answer);
      expect.soft(Object.keys(got).filter((name) => name !== "Shop lead"), answer).toEqual([]);
      expect.soft(got["Shop lead"], answer).toBe(answer.endsWith("Shop lead yes") ? "yes" : undefined);
    }
  });

  it("does not protect a leading full stop", () => {
    check(talk("level", ["Rust", ".NET", "C++"]), [
      ...["(Rust entry).NET", '"Rust entry".NET', "“Rust entry”.NET", "[Rust entry].NET", "Rust (entry).NET", "(Rust entry).NET later"].map((a) => [a, { Rust: "entry" }] as const),
      ["(Go expert).NET", {}],
      ["(C++ expert).NET", { "C++": "expert" }],
      ["Expert in C++.NET", { "C++": "expert" }],
    ]);
    check(talk("yes", ["Bridge survey", ".NET"]), [
      ["(Bridge survey yes).NET", { "Bridge survey": "yes" }],
      ['"Bridge survey yes".NET', { "Bridge survey": "yes" }],
      ["(Bridge survey no).NET later", { "Bridge survey": "no" }],
    ]);
  });
});

describe("skip, later and not now", () => {
  it("leave the name waiting for good, and close what waited for a value", () => {
    check(talk("level", ["Rust", "Zig", "Go"]), [
      ...["Skip Rust, Zig expert", "Rust later. Zig expert", "Rust not now, Zig expert", "Rust. Later. Zig expert", "Rust, skip, Zig expert", "Rust. not now. Zig expert"].map((a) => [a, { Zig: "expert" }] as const),
      ["Skip Rust, the rest basic", { Zig: "entry", Go: "entry" }],
      ["Rust later, all basic", { Zig: "entry", Go: "entry" }],
      ["Skipping Rust. Rust expert. Zig basic", { Zig: "entry" }],
      ["Rust expert later, Zig basic", { Zig: "entry" }],
      // Who a value beside "later" is for cannot be told, so nothing else is taken from it.
      ["Zig expert, the rest basic later", { Zig: "expert" }],
      // Names listed with no word between them go on sharing the value.
      ["Rust and Zig expert", { Rust: "expert", Zig: "expert" }],
      ["Rust, Zig: expert", { Rust: "expert", Zig: "expert" }],
      ["Rust. Zig. expert", { Rust: "expert", Zig: "expert" }],
    ]);
    check(talk("yes", ["Bridge survey", "Shop lead"]), [
      ["Skip Bridge survey, Shop lead yes", { "Shop lead": "yes" }],
      ["Bridge survey later. Yes to all", { "Shop lead": "yes" }],
      ["Bridge survey, not now, Shop lead no", { "Shop lead": "no" }],
    ]);
  });
});

// Generated answers, each built from clauses, against a plain rule of what may be stored. The rule
// reads the clauses, not the text, and uses nothing from review.ts.
type Clause = { name?: string; value?: string; closes?: boolean; rest?: boolean; text: string };

function mayStore(clauses: readonly Clause[]): (name: string) => Set<string> {
  const own = new Map<string, Set<string>>(), written = new Set<string>(), closed = new Set<string>(), rest = new Set<string>();
  let pending: string[] = [];
  for (const { name, value, closes, rest: theRest } of clauses) {
    if (name) written.add(name);
    const these = name ? [...pending, name] : pending;
    // A negation without a value, "skip", "later" and "not now" close: nothing is taken for these, then or afterwards.
    if (closes) {
      for (const one of these) closed.add(one);
      pending = [];
    } else if (value) {
      for (const one of these) own.set(one, (own.get(one) ?? new Set<string>()).add(value));
      if (theRest) rest.add(value);
      pending = [];
    } else pending = these; // A name alone waits for the value that follows: "Rust, Zig: expert".
  }
  return (name) => (closed.has(name) ? new Set() : new Set([...(own.get(name) ?? []), ...(written.has(name) ? [] : rest)]));
}

const VALUES = { level: [["expert", "expert"], ["advanced", "advanced"], ["intermediate", "intermediate"], ["basic", "entry"]], yes: [["yes", "yes"], ["no", "no"]] } as const;
const NEGATIONS = { level: ["no", "never used", "wasn't me", "I hardly know it"], yes: ["wasn't me", "didn't happen", "is not my company"] } as const;
const LATER = ["later", "skip", "not now"] as const;
const JOINS = [", ", ". ", "; ", ".", "? ", "... ", "\n"];
const WRAPS = [["", ""], ["", ""], ["", ""], ["(", ")"], ['"', '"'], ["[", "]"], ["(", ".)"], ['"', '."']] as const;

describe("generated answers", () => {
  it.each([
    ["level", ["Node.js", "ASP.NET", "St. Alder", ".NET", "Alder Inc.", "Ph.D.", "Rust", "Zig"]],
    ["yes", ["Harbour Suite 8.1", "St. Alder", "Alder Inc.", ".NET", "Bridge survey", "Shop lead"]],
  ] as const)("never store a %s that the item's own sentence does not give", (mode, names) => {
    const stored = talk(mode, names);
    let seed = 4816;
    const pick = <T>(list: readonly T[]): T => list[(seed = (seed * 48271) % 2147483647) % list.length]!;
    const clause = (): Clause => {
      const name = pick(names), [word, value] = pick<readonly [string, string]>(VALUES[mode]), negation = pick(NEGATIONS[mode]);
      const later = pick(LATER);
      return pick<Clause>([
        { name, value, text: `${name} ${word}` },
        { name, value, text: `${name} ${word}` },
        { name, text: name },
        { name, closes: true, text: pick([`${name} ${later}`, `${later} ${name}`]) },
        { name, closes: true, text: `${name} ${negation}` },
        { name, closes: true, text: `${name} ${word} ${later}` },
        { value, text: word },
        { closes: true, text: negation },
        { closes: true, text: later },
        { value, rest: true, text: `the rest ${word}` },
        { closes: true, text: `the rest ${later}` },
      ]);
    };
    let count = 0;
    const seen = new Set<string>();
    for (let n = 0; n < 300; n++) {
      const clauses = Array.from({ length: pick([1, 2, 3, 4]) }, clause);
      const answer = clauses.map(({ text }, i) => {
        const [before, after] = pick(WRAPS);
        return `${before}${text}${after}${i < clauses.length - 1 ? pick(JOINS) : pick(["", "."])}`;
      }).join("");
      const allowed = mayStore(clauses);
      for (const [name, value] of Object.entries(stored(answer))) {
        expect([...allowed(name)], `${JSON.stringify(answer)} stored ${name}: ${value}`).toContain(value);
        count++;
        seen.add(name);
      }
    }
    // The rule only bounds what is stored, so see that much is stored at all.
    expect(count).toBeGreaterThan(150);
    expect([...seen]).toEqual(expect.arrayContaining(names.filter((name) => !name.startsWith(".") && !name.endsWith("."))));
  });
});
