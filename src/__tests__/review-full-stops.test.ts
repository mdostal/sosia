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
    // The split cuts these names, and they are still known by what is left of them.
    check(places, [
      ...["Alder Inc. is not my company, Shop lead yes", "Alder Inc. wasn't me, Shop lead yes", "Alder Inc. didn't happen, Shop lead yes", "A.B. wasn't me, Shop lead yes"].map((a) => [a, { "Shop lead": "yes" }] as const),
      ["Yes to A.B. Skip Shop lead", { "A.B.": "yes" }],
      ["Yes to Alder Inc. Skip Shop lead", { "Alder Inc.": "yes" }],
      ['"Yes to Alder Inc." Skip Shop lead', { "Alder Inc.": "yes" }],
    ]);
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

describe("a name takes the next value only when nothing but joining words stand between", () => {
  it("waits after words that were not understood", () => {
    const skills = talk("level", ["Rust", "Zig", "Go"]);
    check(skills, [
      ...["Rust I have only read about. Zig expert.", "Pass on Rust, Zig expert", "Leave Rust for now, Zig expert", "Rust can wait, Zig expert", "I have used Rust once, Zig expert", "Rust? Ask me another time. Zig expert", "Rust but Zig expert"].map((a) => [a, { Zig: "expert" }] as const),
      ["Zig expert. Rust I have only read about. The rest basic", { Zig: "expert", Go: "entry" }],
    ]);
  });
});

const LIST = ["Rust", "React", "Docker", "Kafka"];
const DOORS = ["Blue Lamp", "Green Door", "Red Barn", "Shop lead"];

describe("a value before a list", () => {
  it("goes to every name in the list", () => {
    const all = (value: string, ...names: string[]) => Object.fromEntries(names.map((name) => [name, value]));
    const three = { ...all("expert", "Rust", "React", "Docker"), Kafka: "entry" };
    check(talk("level", LIST), [
      ["Expert in Rust, React and Docker. Basic in Kafka.", three],
      ["Expert in Rust, React and Docker. Kafka is basic.", three],
      ["I'm an expert in Rust, React and Docker, and a beginner in Kafka.", three],
      ["Expert: Rust, React, Docker", all("expert", "Rust", "React", "Docker")],
      ["Definitely expert in Rust, React. The rest basic", { ...all("expert", "Rust", "React"), ...all("entry", "Docker", "Kafka") }],
      // A name with a value of its own after it: that wins, and the names between wait.
      ["Expert in Rust, React basic", { Rust: "expert", React: "entry" }],
      ["Expert in Rust, React, Docker basic", { Rust: "expert", Docker: "entry" }],
      ["Expert in Rust, React, basic", { Rust: "expert" }],
      // A value before a name is not the value of a name said before it.
      ["React. Expert in Rust.", { Rust: "expert" }],
      // Words that were not understood: the list is not taken, and takes nothing later.
      ["I have been an expert in Rust, React, Docker. Basic in Kafka", { Rust: "expert", Kafka: "entry" }],
    ]);
    check(talk("yes", DOORS), [
      ["Yes to Blue Lamp, Green Door and Red Barn. No to Shop lead.", { ...all("yes", "Blue Lamp", "Green Door", "Red Barn"), "Shop lead": "no" }],
      ["No to Blue Lamp, Green Door. Yes to Red Barn.", { ...all("no", "Blue Lamp", "Green Door"), "Red Barn": "yes" }],
      ["Yes, Blue Lamp and Green Door. No to Red Barn.", { ...all("yes", "Blue Lamp", "Green Door"), "Red Barn": "no" }],
      ["Yes, Blue Lamp. No, Green Door.", { "Blue Lamp": "yes", "Green Door": "no" }],
    ]);
    check(talk("yes", ["Alder Inc.", "Shop lead"]), [["Yes, Alder Inc. didn't happen. The rest no", { "Shop lead": "no" }]]);
    // A name's own dot does not end the list, and a name that cannot be placed does not either.
    check(talk("level", ["NET", ".NET", "Alder Inc.", "SOLID", "Rust"]), [
      ["advanced: .NET, Rust", { Rust: "advanced" }],
      ["expert, NET, Alder Inc., Rust", { "Alder Inc.": "expert", Rust: "expert" }],
      ["expert, Alder Inc. advanced", {}],
    ]);
    check(talk("yes", ["St. Alder", "Blue Lamp", "Green Door"]), [["Pass on St. Alder. Yes, Blue Lamp, Green Door.", { "Blue Lamp": "yes", "Green Door": "yes" }]]);
    check(talk("level", ["Rust", "Zig", "Go"]), [["Rust never used. Expert, Zig. Go basic", { Go: "entry" }]]);
    check(talk("level", [".NET", "Alder Inc.", "Zig", "Rust"]), [
      ["Zig. Expert in .NET.", {}],
      ["Zig. Expert: .NET.", {}],
      ["Expert in Alder Inc. and Rust. Zig basic", { "Alder Inc.": "expert", Rust: "expert", Zig: "entry" }],
      ["Expert, Alder Inc. I have only read about. Rust basic", { Rust: "entry" }],
    ]);
    check(talk("yes", ["NET", ".NET", "Shop lead"]), [["yes: NET, Shop lead. (no.)", { "Shop lead": "yes" }]]);
    check(talk("level", [".NET", "Rust", "Zig"]), [["expert: NET, Rust. Zig basic", { Rust: "expert", Zig: "entry" }]]);
    check(talk("level", ["BASIC", "Rust", "Zig"]), [["Basic in Rust, expert in Zig", { Rust: "entry", Zig: "expert" }]]);
    check(talk("yes", ["Red Barn", "Mr. Fox", "Atlas v2.0"]), [["yes to Red Barn, Mr. Fox. Atlas v2.0 no.", { "Red Barn": "yes", "Mr. Fox": "yes", "Atlas v2.0": "no" }]]);
  });
});

describe("a name asked about at the end of a list", () => {
  it("takes the answer that follows, not the value of the list", () => {
    const skills = talk("level", LIST), doors = talk("yes", DOORS);
    check(doors, [
      ["Yes to Blue Lamp, and Shop lead? No.", { "Blue Lamp": "yes", "Shop lead": "no" }],
      ["No to Blue Lamp, Shop lead? Yes.", { "Blue Lamp": "no", "Shop lead": "yes" }],
      ["Yes to Blue Lamp, Green Door, and Shop lead? No. Red Barn yes.", { "Blue Lamp": "yes", "Green Door": "yes", "Shop lead": "no", "Red Barn": "yes" }],
      ["Yes to Blue Lamp, Shop lead? I don't remember.", { "Blue Lamp": "yes" }],
      ["Yes to Blue Lamp, Shop lead? Skip.", { "Blue Lamp": "yes" }],
      ["Yes to Blue Lamp, Shop lead? Hmm. No.", { "Blue Lamp": "yes", "Shop lead": "no" }],
      ["Yes to Blue Lamp, Shop lead? Actually no.", { "Blue Lamp": "yes", "Shop lead": "no" }],
      ["Yes to Blue Lamp, Shop lead... The rest no.", { "Blue Lamp": "yes", "Shop lead": "yes", "Green Door": "no", "Red Barn": "no" }],
      ["Yes to Blue Lamp, Shop lead... Green Door no.", { "Blue Lamp": "yes", "Shop lead": "yes", "Green Door": "no" }],
      ["Yes to Blue Lamp, Shop lead...", { "Blue Lamp": "yes", "Shop lead": "yes" }],
    ]);
    check(skills, [
      ["I'm an expert in Rust, and Docker? Basic.", { Rust: "expert", Docker: "entry" }],
      ["Advanced Rust, Docker? Basic.", { Rust: "advanced", Docker: "entry" }],
      ["Expert in Rust, Docker... basic.", { Rust: "expert", Docker: "entry" }],
      ["Expert in Rust, Docker… basic.", { Rust: "expert", Docker: "entry" }],
      ["Expert in Rust, Docker? Never used it.", { Rust: "expert" }],
      ["Expert in Rust, Docker? Hmm. React basic.", { Rust: "expert", Docker: "expert", React: "entry" }],
    ]);
  });
});

describe("words after \"all\" or \"the rest\"", () => {
  it("do not cancel it, unless they take something out", () => {
    const every = (value: string) => ({ Rust: value, Zig: value, Go: value });
    check(talk("level", ["Rust", "Zig", "Go"]), [
      ["All basic, I just started.", every("entry")],
      ["All expert, I have done this for twenty years.", every("expert")],
      ["Rust expert, the rest basic. Good work.", { Rust: "expert", Zig: "entry", Go: "entry" }],
      ["All basic. Skip Quill.", {}],
      ["All basic except Quill", {}],
      ["All basic. I have not used them much.", {}],
      ["Good work. All basic.", {}],
    ]);
    check(talk("yes", ["Bridge survey", "Shop lead"]), [
      ["Yes to all, I did those.", { "Bridge survey": "yes", "Shop lead": "yes" }],
      ["Yes to all. Good work.", { "Bridge survey": "yes", "Shop lead": "yes" }],
      ["Yes to all, please.", { "Bridge survey": "yes", "Shop lead": "yes" }],
    ]);
  });
});

describe("a correction", () => {
  it("replaces the value just given, or leaves the item waiting", () => {
    check(talk("level", ["Rust", "Zig", "Go"]), [
      ...["no wait, advanced", "actually advanced", "no, sorry, advanced", "I mean advanced", "or rather advanced", "scratch that, advanced"].map((a) => [`Rust expert, ${a}`, { Rust: "advanced" }] as const),
      ["Rust and Zig expert, no wait, basic", { Rust: "entry", Zig: "entry" }],
      ["All basic, no wait, expert", { Rust: "expert", Zig: "expert", Go: "expert" }],
      ["Rust expert, no wait.", {}],
      ["Rust expert, actually I am not sure", {}],
      ["Rust expert, scratch that. Zig basic", { Zig: "entry" }],
      // No word of correction, and another value: which is meant cannot be told.
      ["Rust expert. Sorry, advanced.", {}],
      ["Actually, Rust is advanced", { Rust: "advanced" }],
      ["Rust, actually expert", { Rust: "expert" }],
    ]);
    check(talk("yes", ["Blue Lamp", "Green Door"]), [
      ["Blue Lamp yes, no wait, no.", { "Blue Lamp": "no" }],
      ["Blue Lamp? No, sorry.", { "Blue Lamp": "no" }],
    ]);
  });
});

describe("the read-back", () => {
  it("names every piece that was not understood or not placed, as the owner wrote it", () => {
    const home = path.join(root, "twin-said");
    makeDemo({ home, mode: "own" });
    for (const name of ["Rust", "Zig", "Go"]) suggest(home, { source: `https://notes.example/${name}`, change: { do: "level", kind: "skill", name, level: "intermediate" }, passage: `${name} came up.` });
    const db = openTwin(home);
    open.push(db);
    const said = (answer: string) => readBack(db, answer).said;
    for (const [answer, piece] of [["Quill expert, the rest basic", "Quill expert"], ["Mostly intermediate, the rest basic", "Mostly intermediate"], ["the fifth expert, the rest basic", "the fifth expert"]] as const) {
      expect.soft(said(answer), answer).toContain(`"The rest" was not taken, as this was not understood: "${piece}".`);
    }
    for (const [answer, piece] of [["Rust expert, skip Quill", "skip Quill"], ["Skip Quill. Expert.", "Skip Quill"], ["Rust I have only read about", "Rust I have only read about"], ["Zig expert. Splendid", "Splendid"]] as const) {
      expect.soft(said(answer), answer).toContain(`"${piece}"`);
      expect.soft(said(answer), answer).toContain("Not understood:");
    }
    for (const answer of ["Rust expert, the rest basic", "Zig I use daily, expert", "skip Rust, Zig expert"]) expect.soft(said(answer), answer).not.toMatch(/not understood/i);
  });
});

describe("a piece that is only a value", () => {
  it("belongs to the one name of the piece directly before it", () => {
    check(talk("level", ["Rust", "Zig", "Go"]), [
      ["Zig I use daily, expert", { Zig: "expert" }],
      ["Rust, I would say expert", { Rust: "expert" }],
      ["Rust is my main language. Expert.", { Rust: "expert" }],
      ["All expert apart from Go, which is basic", { Rust: "expert", Zig: "expert", Go: "entry" }],
      ["(Zig I use daily.) I'd say definitely at expert level", { Zig: "expert" }],
      ["Rust, Zig I use daily, so that's expert", { Zig: "expert" }],
      ["Rust, Zig, I would say expert", { Rust: "expert", Zig: "expert" }],
      // It names something, known or unknown.
      ["Rust I have only read about. Zig expert.", { Zig: "expert" }],
      ["Rust I have read about. Ziglang expert.", {}],
      ["Rust, I would say Zig expert", { Zig: "expert" }],
      ["Zig I use daily, all basic", { Rust: "entry", Go: "entry" }],
      // Two names, a negation, skip or later, or words between.
      ["Rust and Zig I use daily, expert", {}],
      ["Rust never used, expert", {}],
      ["Rust later, I would say expert", {}],
      ["Rust not now. Expert.", {}],
      ["Rust I use daily. Hmm, no idea. Expert.", {}],
      // A guess stays a guess.
      ["Rust, probably expert", {}],
      ["Zig I use daily, I guess expert", {}],
    ]);
    check(talk("yes", ["Bridge survey", "Shop lead"]), [
      ["Bridge survey I ran for a year, yes", { "Bridge survey": "yes" }],
      ["Bridge survey, I would say yes", { "Bridge survey": "yes" }],
    ]);
  });
});

describe("the longest known name wins, also cut at its first or last full stop", () => {
  it("never gives the shorter name its value", () => {
    check(talk("yes", ["Alder", "Alder Inc.", "Shop lead"]), [
      ["Alder Inc. yes", { "Alder Inc.": "yes" }],
      ["Yes to Alder Inc.", { "Alder Inc.": "yes" }],
      ["No to Alder Inc. Shop lead yes", { "Alder Inc.": "no", "Shop lead": "yes" }],
    ]);
    check(talk("level", ["Alder", "Alder Inc."]), [["Alder Inc. expert", { "Alder Inc.": "expert" }]]);
    // "NET" may be either: both wait. A name cut at its leading full stop never takes a value.
    check(talk("level", ["NET", ".NET", "Rust"]), [[".NET expert, Rust basic", { Rust: "entry" }]]);
    check(talk("level", [".NET", "Rust"]), [
      ["I am not a .NET expert", {}],
      [".NET expert, Rust basic", { Rust: "entry" }],
    ]);
  });
});

describe("the rest, when something was not understood", () => {
  it("does not cover a name that was skipped, however it was written", () => {
    check(talk("level", ["Ph.D.", ".NET", "Rust"]), [
      ...["Skip Ph.D, the rest basic", "Ph.D later. All the others basic"].map((a) => [a, { ".NET": "entry", Rust: "entry" }] as const),
      ["Skip NET, the rest basic", { "Ph.D.": "entry", Rust: "entry" }],
    ]);
    check(talk("yes", ["Alder Inc.", "Shop lead"]), [
      ["Skip Alder Inc, the rest yes", { "Shop lead": "yes" }],
      ["Alder Inc later, yes to the rest", { "Shop lead": "yes" }],
    ]);
  });

  it("stores nothing when a piece matched nothing, or several, and says which", () => {
    check(talk("level", ["Yahoo!", "Rust"]), [
      ["Skip Yahoo!, the rest basic", {}],
      ["Skip Rsut, the rest basic", {}],
      ["Quill later. All basic", {}],
      ["Rust, skip Rsut, the rest basic", {}],
    ]);
    const home = path.join(root, "twin-shared");
    makeDemo({ home, mode: "own" });
    for (const employer of ["Northwind", "Eastwind"]) suggest(home, { source: `https://notes.example/${employer}`, change: { do: "fact", kind: "project", name: "Kiln rebuild", employer }, passage: "Kiln rebuild came up." });
    suggest(home, { source: "https://notes.example/s", change: { do: "fact", kind: "project", name: "Shop lead" }, passage: "Shop lead came up." });
    const db = openTwin(home);
    open.push(db);
    const shown = readBack(db, "Skip Kiln rebuild, the rest yes");
    expect(shown.store).toEqual([]);
    expect(shown.said).toContain('"The rest" was not taken, as this was not understood: "Skip Kiln rebuild".');
  });
});

describe("a level word that is also a name", () => {
  it.each(["BASIC", "SOLID"])("%s is the name where a name stands, and the level after one", (name) => {
    const word = name.toLowerCase(), level = name === "BASIC" ? "entry" : "intermediate";
    check(talk("level", [name, "Rust", "Zig"]), [
      [`Rust ${word}, Zig expert`, { Rust: level, Zig: "expert" }],
      [`Rust: ${word}`, { Rust: level }],
      [`${name} expert, Rust ${word}`, { [name]: "expert", Rust: level }],
      [`Rust and ${name} expert`, { Rust: "expert", [name]: "expert" }],
      // Either: both wait.
      [`Rust, ${word}`, {}],
    ]);
  });
});

// Ordinary answers: what is stored, and what origin/dev stored where that is something else.
const ORDINARY: Record<"level" | "yes", ReadonlyArray<readonly [string, Record<string, string>, Record<string, string>?]>> = {
  level: [
  ["Rust and Zig expert, Go basic, the rest no", {"Rust": "expert", "Zig": "expert", "Go": "entry"}],
  ["Rust expert. Zig: basic.", {"Rust": "expert", "Zig": "entry"}],
  ["all intermediate", {"Rust": "intermediate", "Zig": "intermediate", "Go": "intermediate"}],
  ["All of them are intermediate.", {"Rust": "intermediate", "Zig": "intermediate", "Go": "intermediate"}],
  ["the first expert, the rest basic", {"Rust": "expert", "Zig": "entry", "Go": "entry"}],
  ["Rust expert, the others basic", {"Rust": "expert", "Zig": "entry", "Go": "entry"}],
  ["I know Rust very well", {}],
  ["Rust and Zig expert", {"Rust": "expert", "Zig": "expert"}],
  ["Rust, Zig: expert", {"Rust": "expert", "Zig": "expert"}],
  ["Rust, Zig and Go: advanced", {"Rust": "advanced", "Zig": "advanced", "Go": "advanced"}],
  ["Rust & Zig expert", {"Rust": "expert", "Zig": "expert"}],
  ["Rust or Zig, basic", {"Rust": "entry", "Zig": "entry"}],
  ["Rust - expert, Zig - basic", {"Rust": "expert", "Zig": "entry"}],
  ["Rust: expert; Zig: basic; Go: solid", {"Rust": "expert", "Zig": "entry", "Go": "intermediate"}],
  ["I'm an expert in Rust and basic in Zig", {}],
  ["I am advanced at Rust, intermediate at Go", {"Rust": "advanced", "Go": "intermediate"}],
  ["Rust is basic. Zig is strong.", {"Rust": "entry", "Zig": "advanced"}],
  ["Expert in Rust, a beginner in Go", {"Rust": "expert", "Go": "entry"}],
  ["Rust, Zig, both expert", {"Rust": "expert", "Zig": "expert"}],
  ["Rust and Go, I'm proficient in both", {"Rust": "advanced", "Go": "advanced"}],
  ["Rust expert but Zig basic", {"Rust": "expert", "Zig": "entry"}],
  ["All basic except Rust", {"Zig": "entry", "Go": "entry"}],
  ["All expert apart from Go, which is basic", {"Rust": "expert", "Zig": "expert", "Go": "entry"}],
  ["Rust expert, the rest I'd say basic", {"Rust": "expert", "Zig": "entry", "Go": "entry"}],
  ["Honestly, all intermediate", {"Rust": "intermediate", "Zig": "intermediate", "Go": "intermediate"}],
  ["All intermediate, thanks", {"Rust": "intermediate", "Zig": "intermediate", "Go": "intermediate"}],
  ["Rust expert, maybe Zig basic", {"Rust": "expert"}],
  ["Rust not expert, Zig basic", {"Zig": "entry"}],
  ["first expert, second basic, last solid", {"Rust": "expert", "Zig": "entry", "Go": "intermediate"}],
  ["both expert... no, all basic", {}],
  ["Rust expert and Zig too, Go a bit", {"Rust": "expert", "Zig": "expert", "Go": "entry"}],
  ["Zig I use daily, expert", {"Zig": "expert"}],
  ["Rust, I would say expert", {"Rust": "expert"}],
  ["Rust is what I am best at: expert", {"Rust": "expert"}],
  ["My Rust is strong and my Go is decent", {}],
  ["everything advanced", {"Rust": "advanced", "Zig": "advanced", "Go": "advanced"}],
  ["Rust expert\nZig basic\nGo okay", {"Rust": "expert", "Zig": "entry", "Go": "intermediate"}],
  ["Rust, expert. Zig, basic. Go, no idea.", {"Rust": "expert", "Zig": "entry"}],
  ["Rust expert, skip Zig, Go basic", {"Rust": "expert", "Go": "entry"}, {"Rust": "expert", "Zig": "entry", "Go": "entry"}],
  ["Rust is my main language. Expert.", {"Rust": "expert"}],
    ["Rust? Pretty advanced.", {"Rust": "advanced"}],
    ["Rust? Very strong.", {"Rust": "advanced"}],
    ["Rust? Just the basics.", {"Rust": "entry"}],
    ["Rust, only basic.", {"Rust": "entry"}],
    ["Rust? Still a beginner.", {"Rust": "entry"}],
    ["Rust? I think I'm advanced.", {"Rust": "advanced"}],
    ["Rust, I think expert.", {"Rust": "expert"}],
    ["Rust, hmm, basic.", {"Rust": "entry"}],
    ["Rust, let me think, basic.", {"Rust": "entry"}],
    ["Rust? Oh, expert.", {"Rust": "expert"}],
    ["Rust? Yes, expert.", {"Rust": "expert"}],
    ["Rust, of course, expert.", {"Rust": "expert"}],
    ["Rust? More like intermediate.", {"Rust": "intermediate"}],
    ["Rust, I'd call myself an expert.", {"Rust": "expert"}],
    ["Rust, now advanced.", {"Rust": "advanced"}],
    ["Rust? I know the basics.", {"Rust": "entry"}],
    ["All basic, I just started.", {"Rust": "entry", "Zig": "entry", "Go": "entry"}],
    ["All expert, I have done this for twenty years.", {"Rust": "expert", "Zig": "expert", "Go": "expert"}],
    ["Rust expert, the rest basic. I have not used them much.", {"Rust": "expert"}, {"Rust": "expert", "Zig": "entry", "Go": "entry"}],
    ["Rust expert, no wait, advanced.", {"Rust": "advanced"}, {"Rust": "expert"}],
    ["Rust expert, actually advanced.", {"Rust": "advanced"}, {"Rust": "expert"}],
    ["Rust expert. Sorry, advanced.", {}, {"Rust": "expert"}],
    ["Rust, really expert", {"Rust": "expert"}],
    ["Rust? Quite good, I'd say intermediate", {}, {"Rust": "intermediate"}],
    ["Rust, fairly advanced", {"Rust": "advanced"}],
    ["Rust? Absolutely expert.", {"Rust": "expert"}],
    ["Rust, for sure expert", {"Rust": "expert"}],
    ["Rust, I believe advanced", {"Rust": "advanced"}],
    ["Rust expert, Zig basic, Go too", {"Rust": "expert", "Zig": "entry"}],
    ["Rust? Beginner. Zig? Expert. Go? Solid.", {"Rust": "entry", "Zig": "expert", "Go": "intermediate"}],
    ["Rust: expert. Zig: basic. Go: intermediate.", {"Rust": "expert", "Zig": "entry", "Go": "intermediate"}],
    ["Expert in Rust and Zig. Basic in Go.", {"Rust": "expert", "Zig": "expert", "Go": "entry"}],
    ["I'm strong in Rust, Zig and Go.", {"Rust": "advanced", "Zig": "advanced", "Go": "advanced"}, {"Rust": "advanced"}],
    ["Basic: Go. Expert: Rust, Zig.", {"Rust": "expert", "Zig": "expert", "Go": "entry"}, {"Rust": "expert", "Go": "entry"}],
    ["Rust expert. Zig? Around intermediate.", {"Rust": "expert", "Zig": "intermediate"}],
    ["Rust is probably advanced", {}],
    ["Rust, I guess basic", {}],
    ["Rust maybe expert, Zig basic", {"Zig": "entry"}],
    ["Rust, no idea. Zig, expert.", {"Zig": "expert"}],
    ["I would call Rust expert", {"Rust": "expert"}],
    ["Rust at expert level", {"Rust": "expert"}],
    ["Zig, basic level, that's it", {"Zig": "entry"}],
    ["All expert, no wait, all basic", {"Rust": "entry", "Zig": "entry", "Go": "entry"}, {}],
    ["Rust basic, I mean expert", {"Rust": "expert"}, {"Rust": "entry"}],
    ["Rust, not expert", {}],
    ["Rust, never used it. Zig expert.", {"Zig": "expert"}, {"Rust": "expert", "Zig": "expert"}],
    ["Rust expert, thanks!", {"Rust": "expert"}],
    ["Rust expert. Please skip Zig. Go basic.", {"Rust": "expert", "Go": "entry"}, {"Rust": "expert", "Zig": "entry", "Go": "entry"}],
  ],
  yes: [
  ["yes to all", {"Bridge survey": "yes", "Shop lead": "yes"}],
  ["Yes, all of them", {}],
  ["all mine", {"Bridge survey": "yes", "Shop lead": "yes"}],
  ["no to all", {"Bridge survey": "no", "Shop lead": "no"}],
  ["Bridge survey yes, Shop lead no", {"Bridge survey": "yes", "Shop lead": "no"}],
  ["Bridge survey and Shop lead: yes", {"Bridge survey": "yes", "Shop lead": "yes"}],
  ["yes to Bridge survey, the rest no", {"Bridge survey": "yes", "Shop lead": "no"}],
  ["Bridge survey is mine, Shop lead is not mine", {"Bridge survey": "yes", "Shop lead": "no"}],
  ["Both are mine", {"Bridge survey": "yes", "Shop lead": "yes"}],
  ["Bridge survey, yes. Shop lead, no.", {"Bridge survey": "yes", "Shop lead": "no"}],
    ["Bridge survey? Yes I did that.", {"Bridge survey": "yes"}],
    ["Bridge survey? That was me, yes.", {"Bridge survey": "yes"}],
    ["Bridge survey, that was mine.", {"Bridge survey": "yes"}],
    ["Bridge survey, this one is mine.", {"Bridge survey": "yes"}],
    ["Bridge survey? Oh yes.", {"Bridge survey": "yes"}],
    ["Bridge survey, sure, yes.", {"Bridge survey": "yes"}],
    ["Bridge survey? Of course, yes.", {"Bridge survey": "yes"}],
    ["Shop lead, that was someone else.", {"Shop lead": "no"}],
    ["Shop lead? That was never me.", {"Shop lead": "no"}],
    ["Yes to all, I did those.", {"Bridge survey": "yes", "Shop lead": "yes"}],
    ["Yes to all. Good work.", {"Bridge survey": "yes", "Shop lead": "yes"}],
    ["Yes to all, please.", {"Bridge survey": "yes", "Shop lead": "yes"}],
    ["Bridge survey yes, no wait, no.", {"Bridge survey": "no"}, {"Bridge survey": "yes"}],
    ["Yes to Bridge survey and Shop lead.", {"Bridge survey": "yes", "Shop lead": "yes"}],
    ["No to Bridge survey, yes to Shop lead.", {"Bridge survey": "no", "Shop lead": "yes"}],
    ["Bridge survey: yes. Shop lead: no.", {"Bridge survey": "yes", "Shop lead": "no"}],
    ["Yes, Bridge survey. No, Shop lead.", {"Bridge survey": "yes", "Shop lead": "no"}, {"Bridge survey": "no"}],
    ["Bridge survey, yeah. Shop lead, nope.", {"Bridge survey": "yes", "Shop lead": "no"}],
    ["Absolutely, yes to all", {"Bridge survey": "yes", "Shop lead": "yes"}],
    ["Yeah, all of those are mine", {}],
    ["Bridge survey, that is right. Shop lead, that is wrong.", {"Bridge survey": "yes", "Shop lead": "no"}],
    ["Bridge survey, definitely mine", {"Bridge survey": "yes"}],
  ],
};

describe("ordinary answers", () => {
  it.each([["level", ["Rust", "Zig", "Go"]], ["yes", ["Bridge survey", "Shop lead"]]] as const)("are not lost (%s)", (mode, names) => {
    check(talk(mode, names), ORDINARY[mode].map(([answer, expected]) => [answer, expected] as const));
  });
});

// Generated answers, each built from clauses, against a plain rule of what may be stored. The rule
// reads the clauses, not the text, and uses nothing from review.ts.
type Clause = { name?: string; value?: string; closes?: boolean; rest?: boolean; odd?: boolean; unmatched?: boolean; daily?: boolean; list?: string[]; bare?: boolean; soft?: boolean; word?: string; text: string };

function mayStore(clauses: readonly Clause[], names: readonly string[]): (name: string) => Set<string> {
  const own = new Map<string, Set<string>>(), written = new Set<string>(), closed = new Set<string>(), rest = new Set<string>();
  let pending: string[] = [];
  let restLost = false, restSaid = false;
  // A value said alone, which names listed after it with a comma may take.
  let lead: string | undefined;
  // A name said with words that were not understood: only a bare value directly after is still its own.
  let held: string | undefined;
  for (const { name, value, closes, rest: theRest, odd, unmatched, daily, bare, word, list, text, soft } of clauses) {
    // "the rest" is lost to a name nobody has, and to unknown words that no waiting name precedes;
    // after it was said, only to words that take something out.
    if (((unmatched && (!pending.length || /skip|later/.test(text))) || (odd && !pending.length)) && (!restSaid || /\b(?:no|not|skip|later)\b/.test(text))) restLost = true;
    restSaid ||= !!theRest;
    // A level word that is also a name: the name where nothing waits for a level, else either.
    const also = !name && !theRest && value ? names.find((one) => one === word?.toUpperCase()) : undefined;
    const owner = held;
    held = undefined;
    if (owner) {
      if (bare && value && !also) {
        own.set(owner, (own.get(owner) ?? new Set<string>()).add(value));
        continue;
      }
      closed.add(owner);
    }
    const listed = lead && soft && name && !value && !closes && !daily ? lead : undefined;
    lead = listed ?? (bare && value && !pending.length ? value : undefined);
    if (listed) {
      written.add(name!);
      own.set(name!, (own.get(name!) ?? new Set<string>()).add(listed));
      continue;
    }
    // A value before a list is for each name in it, and for no name said before it. A level word
    // that is a waiting name makes it a list of names.
    if (list && names.includes(word!.toUpperCase()) && !text.startsWith(`${word} in `)) {
      pending = [...pending, word!.toUpperCase(), ...list];
      for (const one of pending) written.add(one);
      // "basic: BASIC" still says its level.
      const level = word!.toUpperCase();
      if (list.includes(level)) own.set(level, (own.get(level) ?? new Set<string>()).add(value!));
      // "solid: BASIC" may as well say that SOLID is basic.
      for (const one of list) {
        const said = VALUES.level.find(([written]) => written === one.toLowerCase());
        if (said) own.set(level, (own.get(level) ?? new Set<string>()).add(said[1]));
      }
      pending = pending.filter((one) => !own.has(one));
      continue;
    }
    // "advanced, Rust, Zig": said alone, it may finish the names before it instead.
    if (list && pending.length && (text.startsWith(`${word}, `) || text.startsWith(`${word}: .`))) {
      // Or it is for the list, where one of those names cannot be placed.
      for (const one of [...pending, ...list]) own.set(one, (own.get(one) ?? new Set<string>()).add(value!));
      pending = [];
      for (const one of list) written.add(one);
      continue;
    }
    if (list) {
      for (const one of pending) closed.add(one);
      pending = [];
      for (const one of list) {
        written.add(one);
        own.set(one, (own.get(one) ?? new Set<string>()).add(value!));
      }
      continue;
    }
    if (daily) {
      written.add(name!);
      for (const one of pending) closed.add(one);
      pending = [];
      held = name;
      continue;
    }
    if (also) {
      written.add(also);
      if (pending.length) {
        for (const one of [...pending, also]) closed.add(one);
        pending = [];
      } else pending = [also];
      continue;
    }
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
  if (held) closed.add(held);
  return (name) => (closed.has(name) ? new Set() : new Set([...(own.get(name) ?? []), ...(written.has(name) || restLost ? [] : rest)]));
}

const VALUES = { level: [["solid", "intermediate"], ["expert", "expert"], ["advanced", "advanced"], ["intermediate", "intermediate"], ["basic", "entry"]], yes: [["yes", "yes"], ["no", "no"]] } as const;
const NEGATIONS = { level: ["no", "never used", "wasn't me", "I hardly know it"], yes: ["wasn't me", "didn't happen", "is not my company"] } as const;
const LATER = ["later", "skip", "not now"] as const;
const SAID = ["", "I would say ", "I'd say ", "at ", "which is ", "that's ", "it is ", "so ", "definitely ", "pretty ", "really ", "I think ", "oh ", "just "] as const;
const ODD = ["I have only read about", "can wait", "pass on", "I used once", "ask me another time"] as const;
const UNMATCHED = ["skip Quill", "Quill later", "Rsut can wait", "no Quill"] as const;
const JOINS = [", ", ". ", "; ", ".", "? ", "... ", "\n"];
const WRAPS = [["", ""], ["", ""], ["", ""], ["(", ")"], ['"', '"'], ["[", "]"], ["(", ".)"], ['"', '."']] as const;

describe("generated answers", () => {
  it.each([
    ["level", ["Node.js", ".NET", "Alder", "Alder Inc.", "Ph.D.", "BASIC", "SOLID", "Rust"]],
    ["yes", ["Harbour Suite 8.1", "St. Alder", "Alder", "Alder Inc.", ".NET", "NET", "Bridge survey", "Shop lead"]],
  ] as const)("never store a %s that the item's own sentence does not give", (mode, names) => {
    const stored = talk(mode, names);
    let seed = 4816;
    const pick = <T>(list: readonly T[]): T => list[(seed = (seed * 48271) % 2147483647) % list.length]!;
    const clause = (): Clause => {
      const name = pick(names), [word, value] = pick<readonly [string, string]>(VALUES[mode]), negation = pick(NEGATIONS[mode]);
      const later = pick(LATER), odd = pick(ODD), said = pick(SAID);
      const second = pick(names.filter((one) => one !== name));
      // A level word that is a name is a name where it stands first, so it is written first.
      const either = (first: string, after: string) => (name === "BASIC" || name === "SOLID" ? first : pick([first, after]));
      // Often written without the first or last full stop.
      const as = pick([name, name.replace(/^\.|\.$/g, "")]);
      const made = pick<Clause>([
        { name, value, text: `${name} ${word}` },
        { name, value, text: `${name} ${word}` },
        { name, text: name },
        { name, closes: true, text: either(`${name} ${later}`, `${later} ${name}`) },
        { name, closes: true, text: `${name} ${negation}` },
        { name, closes: true, text: `${name} ${word} ${later}` },
        { value, bare: true, text: word },
        { closes: true, text: negation },
        { closes: true, text: later },
        { value, rest: true, text: `the rest ${word}` },
        { value, list: [name, second], text: pick([`${word} in ${name} and ${second}`, `${word}: ${name}, ${second}`, `${word}, ${name}, ${second}`]) },
        { closes: true, text: `the rest ${later}` },
        { name, daily: true, text: either(`${name} ${odd}`, `${odd} ${name}`) },
        { value, bare: true, text: `${said}${word}` },
        { value, bare: true, text: `${said}${word}` },
        { closes: true, text: `${pick(["probably", "I guess"])} ${word}` },
        { closes: true, odd: true, text: odd },
        { closes: true, unmatched: true, text: pick(UNMATCHED) },
        { closes: true, unmatched: true, text: `Quill ${word}` },
      ]);
      // A level word after other words is the level, never a name.
      return { ...made, word: made.bare && made.text !== word ? undefined : word, text: made.text.replace(name, as) };
    };
    let count = 0;
    const seen = new Set<string>();
    for (let n = 0; n < 600; n++) {
      const clauses = Array.from({ length: pick([1, 2, 3, 4]) }, clause);
      const answer = clauses.map(({ text, list }, i) => {
        const [before, after] = pick(WRAPS);
        // A list stands between full stops: what follows a comma would belong to it.
        const join = i === clauses.length - 1 ? pick(["", "."]) : list || clauses[i + 1]!.list ? ". " : pick(JOINS);
        if (i + 1 < clauses.length) clauses[i + 1]!.soft = join === ", " || join === "; ";
        return `${before}${text}${after}${join}`;
      }).join("");
      const allowed = mayStore(clauses, names);
      for (const [name, value] of Object.entries(stored(answer))) {
        expect([...allowed(name)], `${JSON.stringify(answer)} stored ${name}: ${value}`).toContain(value);
        count++;
        seen.add(name);
      }
    }
    // The rule only bounds what is stored, so see that much is stored at all.
    expect(count).toBeGreaterThan(150);
    // "NET" is also what is left of ".NET", so it always waits.
    expect([...seen]).toEqual(expect.arrayContaining(names.filter((name) => !name.startsWith(".") && !name.endsWith(".") && name !== "NET")));
  });
});
