// Review by talking (story so-05): the waiting list as short talks.
// Made-up twins only: every test makes its own demo twin in a folder of its own.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { decide, listSuggestions, suggest, type Change } from "../record.ts";
import { nextTalk, readBack, storeAnswer, TALK_SIZE, waitingGroups } from "../review.ts";
import { prove } from "../twin.ts";

let root: string;
let server: AppServer | null = null;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-review-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(root, { recursive: true, force: true });
});

const NOW = "2026-07-01T10:00:00.000Z";
const EIGHT = ["Brazing", "TIG welding", "Julia", "Laser cutting", "Kubernetes", "Terraform", "Salesforce", "Perl"];

function twin(mode: "own" | "mirror" = "own"): string {
  const home = path.join(root, `twin-${mode}`);
  makeDemo({ home, mode });
  return home;
}

function read<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

const say = (home: string, source: string, change: Change, passage = `${change.name} came up in these notes.`) => expect(suggest(home, { source, change, passage }, { now: NOW })).toBe("added");
const level = (name: string, value: "entry" | "intermediate" | "advanced" | "expert" = "intermediate"): Change => ({ do: "level", kind: "skill", name, level: value });
const fact = (name: string, kind: "skill" | "project" | "role" = "skill"): Change => ({ do: "fact", kind, name });
const waiting = (home: string) => read(home, (db) => listSuggestions(db, "waiting"));
const talk = (home: string, skip = 0) => read(home, (db) => nextTalk(db, { skip }));
const back = (home: string, answer: string, skip = 0) => read(home, (db) => readBack(db, answer, { skip }));

/** Every row of every table, to show that nothing was written. */
function rows(home: string): string {
  const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>;
    return JSON.stringify(tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}" ORDER BY 1`).all()]));
  } finally {
    db.close();
  }
}

describe("grouping what waits", () => {
  it("asks one question for repeats of one fact, from many sources", () => {
    const home = twin();
    for (const source of ["https://notes.example/a", "https://notes.example/b", "https://notes.example/c"]) say(home, source, level("Brazing", "advanced"));
    say(home, "https://notes.example/d", level("brazing", "expert"));
    say(home, "https://notes.example/a", fact("Brazing"));
    const groups = read(home, (db) => waitingGroups(db));
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ kind: "skill", name: "Brazing", asks: "level", ids: expect.any(Array) });
    expect(groups[0]!.ids).toHaveLength(5);
    expect(groups[0]!.suggested.sort()).toEqual(["advanced", "expert"]);
    const now = talk(home)!;
    expect(now.items).toHaveLength(1);
    expect(now.question).toMatch(/Brazing/);
    expect(now.question.match(/Brazing/g)).toHaveLength(1);
  });

  it("takes every spelling of one fact in an answer", () => {
    const home = twin();
    say(home, "https://notes.example/a", level("Node-JS"));
    say(home, "https://notes.example/b", level("Node JS"));
    say(home, "https://notes.example/c", level("Rust"));
    expect(read(home, (db) => waitingGroups(db)).find((group) => group.name === "Node-JS")).toMatchObject({ names: ["Node-JS", "Node JS"] });
    for (const name of ["Node-JS", "Node JS"]) expect(back(home, `${name} intermediate, Rust entry`)).toMatchObject({ unclear: [], store: [{ name: "Node-JS", level: "intermediate" }, { name: "Rust", level: "entry" }] });
  });

  it("keeps full stops inside known names: Node.js, .NET, 8.1, St. Alder, Alder Inc., Ph.D.", () => {
    const home = twin();
    for (const name of ["Node.js", "TypeScript", "Rust"]) say(home, `https://notes.example/${name}`, level(name));
    const shown = back(home, "Node.js intermediate, TypeScript advanced. The rest basic.");
    expect(shown).toMatchObject({ unclear: [] });
    expect(Object.fromEntries(shown.store.map((item) => [item.name, item.level]))).toEqual({ "Node.js": "intermediate", TypeScript: "advanced", Rust: "entry" });
    for (const part of ["Node.js at intermediate level", "TypeScript: goes from expert to advanced", "Rust at entry level"]) expect(shown.said).toContain(part);
    expect(shown.said).not.toMatch(/Still waiting/);

    const dotted = path.join(root, "twin-dotted");
    makeDemo({ home: dotted, mode: "own" });
    for (const name of [".NET", "Node.js", "Harbour Suite 8.1", "U.S. GAAP", "v2.1.3", "Ph.D.", "Rust"]) say(dotted, `https://notes.example/${name}`, level(name));
    const two = back(dotted, ".NET entry. Node.js expert.");
    expect(Object.fromEntries(two.store.map((item) => [item.name, item.level]))).toEqual({ ".NET": "entry", "Node.js": "expert" });
    expect(two.said).toContain(".NET at entry level");
    expect(two.said).toContain("Node.js at expert level");
    const version = back(dotted, "Harbour Suite 8.1 advanced, Rust entry");
    expect(Object.fromEntries(version.store.map((item) => [item.name, item.level]))).toEqual({ "Harbour Suite 8.1": "advanced", Rust: "entry" });
    expect(version.said).toContain("Harbour Suite 8.1 at advanced level");
    // Multiple full stops and case-insensitive matching.
    const multi = back(dotted, "u.s. gaap advanced, V2.1.3 expert, node.js intermediate, .net entry");
    expect(Object.fromEntries(multi.store.map((item) => [item.name, item.level]))).toEqual({ "U.S. GAAP": "advanced", "v2.1.3": "expert", "Node.js": "intermediate", ".NET": "entry" });
    // Dotted name at the end of a sentence followed by another sentence.
    expect(Object.fromEntries(back(dotted, "I am expert at Node.js. Rust is basic.").store.map((item) => [item.name, item.level]))).toEqual({ "Node.js": "expert", Rust: "entry" });
    const atEnd = back(dotted, "I am expert at Node.js. Skip Rust.");
    expect(Object.fromEntries(atEnd.store.map((item) => [item.name, item.level]))).toEqual({ "Node.js": "expert" });
    expect(atEnd.unclear.map((item) => item.name)).toContain("Rust");
    // Name ending in a full stop: middle of sentence and end of sentence.
    const phdMid = back(dotted, "Ph.D. expert. Skip Rust");
    expect(Object.fromEntries(phdMid.store.map((item) => [item.name, item.level]))).toEqual({ "Ph.D.": "expert" });
    expect(phdMid.unclear.map((item) => item.name)).toContain("Rust");
    const phdEnd = back(dotted, "Expert in Ph.D. Skip Rust");
    expect(Object.fromEntries(phdEnd.store.map((item) => [item.name, item.level]))).toEqual({ "Ph.D.": "expert" });
    expect(phdEnd.unclear.map((item) => item.name)).toContain("Rust");
    // List with commas including dotted names.
    const listed = back(dotted, "Node.js, .NET, Ph.D. intermediate");
    expect(Object.fromEntries(listed.store.map((item) => [item.name, item.level]))).toEqual({ "Node.js": "intermediate", ".NET": "intermediate", "Ph.D.": "intermediate" });
    // Word boundaries: partial matches must not protect dots or match the skill.
    for (const answer of ["MyNode.js expert", "Node.jsx expert"]) {
      const partial = back(dotted, answer);
      expect(partial.store).toEqual([]);
      expect(partial.unclear.map((item) => item.name)).toContain("Node.js");
    }

    // Yes/no facts with abbreviations, initials and trailing full stops.
    const places = path.join(root, "twin-places");
    makeDemo({ home: places, mode: "own" });
    for (const name of ["St. Alder", "Alder Inc.", "J. R. Alder", "A.B.", "Shop lead"]) say(places, `https://notes.example/${name}`, fact(name, "project"));
    const stAll = back(places, "St. Alder yes, the rest no");
    expect(Object.fromEntries(stAll.store.map((item) => [item.name, item.answer]))).toEqual({
      "St. Alder": "yes",
      "Alder Inc.": "no",
      "J. R. Alder": "no",
      "A.B.": "no",
      "Shop lead": "no",
    });
    expect(Object.fromEntries(back(places, "J. R. Alder yes. Shop lead no.").store.map((item) => [item.name, item.answer]))).toEqual({ "J. R. Alder": "yes", "Shop lead": "no" });
    expect(Object.fromEntries(back(places, "Shop lead no, yes to Alder Inc.").store.map((item) => [item.name, item.answer]))).toEqual({ "Shop lead": "no", "Alder Inc.": "yes" });
    expect(Object.fromEntries(back(places, "Alder Inc. yes, Shop lead no").store.map((item) => [item.name, item.answer]))).toEqual({ "Alder Inc.": "yes", "Shop lead": "no" });
    expect(Object.fromEntries(back(places, "Yes to Alder Inc. Shop lead no").store.map((item) => [item.name, item.answer]))).toEqual({ "Alder Inc.": "yes", "Shop lead": "no" });
    for (const answer of ["Yes to Alder Inc. Skip Shop lead", "(Yes to Alder Inc.) Skip Shop lead", '"Yes to Alder Inc." Skip Shop lead', "Yes to Alder Inc.? Skip Shop lead", "Yes to Alder Inc.! Skip Shop lead", "Yes to Alder Inc... Skip Shop lead"]) {
      const one = back(places, answer);
      expect(Object.fromEntries(one.store.map((item) => [item.name, item.answer]))).toEqual({ "Alder Inc.": "yes" });
      expect(one.unclear.map((item) => item.name)).toContain("Shop lead");
    }
    const ab = back(places, "Yes to A.B. Skip Shop lead");
    expect(Object.fromEntries(ab.store.map((item) => [item.name, item.answer]))).toEqual({ "A.B.": "yes" });
    expect(ab.unclear.map((item) => item.name)).toContain("Shop lead");
    const stEnd = back(places, "Yes to St. Alder. Skip Shop lead");
    expect(Object.fromEntries(stEnd.store.map((item) => [item.name, item.answer]))).toEqual({ "St. Alder": "yes" });
    expect(stEnd.unclear.map((item) => item.name)).toContain("Shop lead");
    // Negation before a dot-ending name must never inherit a level or yes from what follows.
    const negated = path.join(root, "twin-negated");
    makeDemo({ home: negated, mode: "own" });
    for (const name of ["Alder Inc.", "Rust"]) say(negated, `https://notes.example/${name}`, level(name));
    expect(back(negated, "I hardly know Alder Inc. at basic level").store).toEqual([]);
  });

  it("never leaks a value across a sentence end, closing bracket/quote, ?, !, or ...", () => {
    const home = twin();
    for (const name of ["Rust", "Zig"]) say(home, `https://notes.example/${name}`, level(name));
    for (const answer of [
      "(Rust entry.) Skip Zig",
      '"Rust entry." Skip Zig',
      "[Rust entry.] Skip Zig",
      "Rust entry.Skip Zig",
      "Rust entry.Zig later",
      "Rust entry.Zig",
      "Rust entry? Skip Zig",
      "Rust entry! Skip Zig",
      "Rust entry... Skip Zig",
    ]) {
      const shown = back(home, answer);
      expect(Object.fromEntries(shown.store.map((item) => [item.name, item.level])), answer).toEqual({ Rust: "entry" });
      expect(shown.unclear.map((item) => item.name), answer).toEqual(["Zig"]);
    }
    for (const answer of ["Rust entry.Zig expert", "(Rust entry.) Zig expert", '"Rust entry." Zig expert', "Rust entry? Zig expert!"]) {
      const shown = back(home, answer);
      expect(Object.fromEntries(shown.store.map((item) => [item.name, item.level])), answer).toEqual({ Rust: "entry", Zig: "expert" });
      expect(shown.unclear, answer).toEqual([]);
    }
    // An unknown name before a full stop must never pass its level to a waiting item after it.
    const stray = back(home, "Go expert.Rust");
    expect(stray.store).toEqual([]);
    expect(stray.unclear.map((item) => item.name).sort()).toEqual(["Rust", "Zig"]);

    // Same for yes/no facts.
    const projects = path.join(root, "twin-projects");
    makeDemo({ home: projects, mode: "own" });
    for (const name of ["Bridge survey", "Shop lead"]) say(projects, `https://notes.example/${name}`, fact(name, "project"));
    const quoted = back(projects, '"Bridge survey yes." Shop lead later');
    expect(Object.fromEntries(quoted.store.map((item) => [item.name, item.answer]))).toEqual({ "Bridge survey": "yes" });
    expect(quoted.unclear.map((item) => item.name)).toEqual(["Shop lead"]);
    const noSpace = back(projects, "Bridge survey no.Skip Shop lead");
    expect(Object.fromEntries(noSpace.store.map((item) => [item.name, item.answer]))).toEqual({ "Bridge survey": "no" });
    expect(noSpace.unclear.map((item) => item.name)).toEqual(["Shop lead"]);

    // Dotted name inside brackets/quotes or followed by ?, !, ... still splits cleanly.
    const withDot = path.join(root, "twin-with-dot");
    makeDemo({ home: withDot, mode: "own" });
    for (const name of ["Node.js", "Rust"]) say(withDot, `https://notes.example/${name}`, level(name));
    for (const answer of ['(Node.js intermediate.) Skip Rust', '"Node.js intermediate." Skip Rust', "Node.js intermediate? Skip Rust", "Node.js intermediate! Skip Rust", "Node.js intermediate... Skip Rust"]) {
      const shown = back(withDot, answer);
      expect(Object.fromEntries(shown.store.map((item) => [item.name, item.level])), answer).toEqual({ "Node.js": "intermediate" });
      expect(shown.unclear.map((item) => item.name), answer).toEqual(["Rust"]);
    }
    expect(Object.fromEntries(back(withDot, "Node.js intermediate? Rust entry!").store.map((item) => [item.name, item.level]))).toEqual({ "Node.js": "intermediate", Rust: "entry" });

    // Plus/hash tech names before a full stop must not merge into a leading-dot skill.
    const tech = path.join(root, "twin-tech");
    makeDemo({ home: tech, mode: "own" });
    for (const name of ["C++", ".NET"]) say(tech, `https://notes.example/${name}`, level(name));
    const cppDotNet = back(tech, "Expert in C++.NET");
    expect(Object.fromEntries(cppDotNet.store.map((item) => [item.name, item.level]))).toEqual({ "C++": "expert" });
    expect(cppDotNet.unclear.map((item) => item.name)).toEqual([".NET"]);
  });

  it("matches longest known name first when one name is part of another", () => {
    const skills = path.join(root, "twin-overlap-skills");
    makeDemo({ home: skills, mode: "own" });
    for (const name of ["Node", "Node.js", ".NET", "ASP.NET"]) say(skills, `https://notes.example/${name}`, level(name));
    expect(Object.fromEntries(back(skills, "Node.js expert, Node entry").store.map((item) => [item.name, item.level]))).toEqual({ "Node.js": "expert", Node: "entry" });
    const onlyNodeJs = back(skills, "Node.js expert.");
    expect(Object.fromEntries(onlyNodeJs.store.map((item) => [item.name, item.level]))).toEqual({ "Node.js": "expert" });
    expect(onlyNodeJs.unclear.map((item) => item.name)).toContain("Node");
    expect(Object.fromEntries(back(skills, "Node entry.Node.js expert").store.map((item) => [item.name, item.level]))).toEqual({ Node: "entry", "Node.js": "expert" });
    const skipNodeJs = back(skills, "Node entry. Skip Node.js");
    expect(Object.fromEntries(skipNodeJs.store.map((item) => [item.name, item.level]))).toEqual({ Node: "entry" });
    expect(skipNodeJs.unclear.map((item) => item.name)).toContain("Node.js");
    expect(Object.fromEntries(back(skills, "ASP.NET expert, .NET entry").store.map((item) => [item.name, item.level]))).toEqual({ "ASP.NET": "expert", ".NET": "entry" });
    const onlyAsp = back(skills, "ASP.NET expert.");
    expect(Object.fromEntries(onlyAsp.store.map((item) => [item.name, item.level]))).toEqual({ "ASP.NET": "expert" });
    expect(onlyAsp.unclear.map((item) => item.name)).toContain(".NET");

    const orgs = path.join(root, "twin-overlap-orgs");
    makeDemo({ home: orgs, mode: "own" });
    for (const name of ["Alder Inc.", "Alder Inc. Labs", "St. Alder", "Alder"]) say(orgs, `https://notes.example/${name}`, fact(name, "project"));
    expect(Object.fromEntries(back(orgs, "Alder Inc. Labs yes, Alder Inc. no").store.map((item) => [item.name, item.answer]))).toEqual({ "Alder Inc. Labs": "yes", "Alder Inc.": "no" });
    const labsOnly = back(orgs, "Yes to Alder Inc. Labs. Skip Alder Inc.");
    expect(Object.fromEntries(labsOnly.store.map((item) => [item.name, item.answer]))).toEqual({ "Alder Inc. Labs": "yes" });
    expect(labsOnly.unclear.map((item) => item.name)).toContain("Alder Inc.");
    const stOnly = back(orgs, "St. Alder yes.");
    expect(Object.fromEntries(stOnly.store.map((item) => [item.name, item.answer]))).toEqual({ "St. Alder": "yes" });
    expect(stOnly.unclear.map((item) => item.name)).toContain("Alder");
    expect(Object.fromEntries(back(orgs, "St. Alder yes, Alder no").store.map((item) => [item.name, item.answer]))).toEqual({ "St. Alder": "yes", Alder: "no" });
  });

  it("reads a long run of full stops without backtracking slowdown", () => {
    const home = twin();
    for (const name of ["Node.js", "Rust"]) say(home, `https://notes.example/${name}`, level(name));
    const started = Date.now();
    const shown = back(home, `${".".repeat(3980)}x Node.js expert`);
    expect(Date.now() - started).toBeLessThan(200);
    expect(Object.fromEntries(shown.store.map((item) => [item.name, item.level]))).toEqual({ "Node.js": "expert" });
  });

  it("does not take a name that two questions share for one of them", () => {
    const home = twin();
    for (const employer of ["Northwind", "Eastwind"]) say(home, `https://notes.example/${employer}`, { do: "fact", kind: "project", name: "Kiln rebuild", employer });
    expect(back(home, "Kiln rebuild yes").store).toEqual([]);
    expect(back(home, "Kiln rebuild (Eastwind) yes").store).toMatchObject([{ name: "Kiln rebuild (Eastwind)" }]);
  });

  it("asks about eight at a time, skill levels first", () => {
    const home = twin();
    say(home, "https://notes.example/p", fact("Bridge survey", "project"));
    say(home, "https://notes.example/r", fact("Shop lead", "role"));
    for (const name of [...EIGHT, "Rust", "Go"]) say(home, "https://notes.example/s", level(name));
    const first = talk(home)!;
    expect(TALK_SIZE).toBe(8);
    expect(first.asks).toBe("level");
    expect(first.items).toHaveLength(8);
    const second = talk(home, 1)!;
    expect(second.asks).toBe("level");
    expect(second.items).toHaveLength(2);
    expect(new Set([...first.items, ...second.items].map((item) => item.name)).size).toBe(10);
    const third = talk(home, 2)!;
    expect(third.asks).toBe("yes");
    expect(third.items.map((item) => item.name).sort()).toEqual(["Bridge survey", "Shop lead"]);
    expect(talk(home, 3)).toBeNull();
    expect(first.talks).toBe(3);
  });

  it("leaves a dispute and a held recording's suggestion to the waiting screen", () => {
    const home = twin();
    say(home, "https://notes.example/a", { do: "evidence", kind: "skill", name: "Terraform", stance: "affirms" });
    say(home, "https://notes.example/b", { do: "evidence", kind: "skill", name: "Terraform", stance: "denies" }, "Never touched Terraform.");
    say(home, "https://notes.example/c", level("Perl"));
    const groups = read(home, (db) => waitingGroups(db));
    expect(groups.map((group) => group.name)).toEqual(["Perl"]);
  });
});

describe("reading an answer back", () => {
  function eight(): string {
    const home = twin();
    for (const name of EIGHT) say(home, "https://notes.example/skills", level(name));
    return home;
  }

  it("one answer for eight skills: read back, accepted, eight levels set with the answer as proof", () => {
    const home = eight();
    const answer = "Honestly I'm advanced at all of these.";
    const shown = back(home, answer);
    expect(shown.store).toHaveLength(8);
    expect(shown.store.every((item) => item.level === "advanced")).toBe(true);
    expect(shown.unclear).toEqual([]);
    expect(shown.said).toMatch(/advanced/);
    const before = rows(home);
    // Reading back writes nothing.
    expect(rows(home)).toBe(before);
    const stored = storeAnswer(home, answer, shown.token, { now: NOW });
    expect(stored.yes).toHaveLength(8);
    expect(waiting(home)).toHaveLength(0);
    read(home, (db) => {
      for (const name of EIGHT) {
        const proof = prove(db, name);
        expect(proof).toMatchObject({ level: "advanced", confirmed: true });
      }
      const passages = (db.prepare("SELECT passage FROM career_evidence WHERE source_kind = 'owner' AND passage LIKE ?").all(`%${answer}%`) as Array<{ passage: string }>).map((row) => row.passage);
      expect(passages).toHaveLength(8);
    });
  });

  it("puts the owner's level on a skill that only had a source saying yes to it", () => {
    const home = twin();
    say(home, "https://notes.example/a", { do: "evidence", kind: "skill", name: "Brazing", stance: "affirms" });
    say(home, "https://notes.example/b", { do: "evidence", kind: "skill", name: "Brazing", stance: "affirms" });
    const shown = back(home, "Expert.");
    expect(shown.store).toMatchObject([{ name: "Brazing", level: "expert" }]);
    storeAnswer(home, "Expert.", shown.token, { now: NOW });
    expect(waiting(home)).toHaveLength(0);
    read(home, (db) => expect(prove(db, "Brazing")).toMatchObject({ level: "expert" }));
  });

  it("reads levels named one by one, in the owner's own words", () => {
    const home = eight();
    const answer = "Brazing and TIG welding: expert. Julia is basic, laser cutting intermediate; Kubernetes, Terraform advanced. Salesforce beginner, Perl proficient.";
    const shown = back(home, answer);
    const got = Object.fromEntries(shown.store.map((item) => [item.name, item.level]));
    expect(got).toEqual({
      Brazing: "expert",
      "TIG welding": "expert",
      Julia: "entry",
      "Laser cutting": "intermediate",
      Kubernetes: "advanced",
      Terraform: "advanced",
      Salesforce: "entry",
      Perl: "advanced",
    });
    expect(shown.unclear).toEqual([]);
  });

  it("a half clear answer: the clear part is stored, the unclear part stays waiting", () => {
    const home = eight();
    const answer = "Brazing expert, Julia advanced. Perl, not sure. Kubernetes maybe intermediate or advanced.";
    const shown = back(home, answer);
    expect(Object.fromEntries(shown.store.map((item) => [item.name, item.level]))).toEqual({ Brazing: "expert", Julia: "advanced" });
    expect(shown.unclear.map((item) => item.name).sort()).toEqual(["Kubernetes", "Laser cutting", "Perl", "Salesforce", "TIG welding", "Terraform"].sort());
    storeAnswer(home, answer, shown.token, { now: NOW });
    const left = waiting(home).map((row) => row.change.name).sort();
    expect(left).toEqual(["Kubernetes", "Laser cutting", "Perl", "Salesforce", "TIG welding", "Terraform"].sort());
    read(home, (db) => expect(prove(db, "Perl").answer).not.toBe("proven"));
  });

  it("reads the window's own example: 'the first' is the first skill the question named", () => {
    const home = eight();
    const asked = talk(home)!.items.map((item) => item.name);
    const shown = back(home, "the first expert, the rest basic");
    const got = Object.fromEntries(shown.store.map((item) => [item.name, item.level]));
    expect(got).toEqual(Object.fromEntries(asked.map((name, i) => [name, i === 0 ? "expert" : "entry"])));
    expect(shown.unclear).toEqual([]);
    expect(talk(home)!.question).toMatch(/the first expert, the rest basic/);
  });

  it("reads 'the second' and 'the last' in the question's order", () => {
    const home = eight();
    const asked = talk(home)!.items.map((item) => item.name);
    const shown = back(home, "The second one advanced; the last intermediate, the rest basic.");
    const got = Object.fromEntries(shown.store.map((item) => [item.name, item.level]));
    expect(got[asked[1]!]).toBe("advanced");
    expect(got[asked[7]!]).toBe("intermediate");
    expect(got[asked[0]!]).toBe("entry");
    expect(shown.store).toHaveLength(8);
  });

  it("a level said for nobody it can place stays waiting, and 'the rest' does not cover it", () => {
    const home = eight();
    for (const answer of ["the top one expert, the rest basic", "the ninth expert, the rest basic"]) {
      const shown = back(home, answer);
      expect(shown.store).toEqual([]);
      expect(shown.unclear).toHaveLength(8);
      expect(shown.unclear.every((item) => item.reason === "The answer was not clear about it.")).toBe(true);
    }
    // The clear part of such an answer is still stored, and the read-back says what waits.
    const shown = back(home, "Brazing advanced, the top one expert, the rest basic");
    expect(shown.store).toMatchObject([{ name: "Brazing", level: "advanced" }]);
    expect(shown.unclear).toHaveLength(7);
    expect(shown.said).toMatch(/Still waiting: /);
  });

  it("never takes 'not' for a level", () => {
    const home = eight();
    const shown = back(home, "Brazing: not expert.");
    expect(shown.store).toEqual([]);
    expect(shown.unclear.map((item) => item.name)).toContain("Brazing");
  });

  it("no answer: nothing is assumed, however long it waits", () => {
    const home = eight();
    const before = rows(home);
    const first = talk(home);
    for (const answer of ["", "   ", "hmm", "later"]) {
      const shown = back(home, answer);
      expect(shown.store).toEqual([]);
      expect(shown.unclear).toHaveLength(8);
    }
    // Time passes: the same talk, nothing written, nothing decided.
    expect(talk(home)).toEqual(first);
    expect(rows(home)).toBe(before);
    expect(waiting(home)).toHaveLength(8);
  });

  it("stores nothing unless the read-back that was shown is the one accepted", () => {
    const home = eight();
    const shown = back(home, "All advanced.");
    const before = rows(home);
    expect(() => storeAnswer(home, "All expert.", shown.token, { now: NOW })).toThrow(/changed/);
    expect(() => storeAnswer(home, "All advanced.", "not-a-token", { now: NOW })).toThrow(/changed/);
    expect(rows(home)).toBe(before);
    // Something new came in between: the read-back is different now.
    say(home, "https://notes.example/new", level("Brazing", "expert"));
    expect(() => storeAnswer(home, "All advanced.", shown.token, { now: NOW })).toThrow(/changed/);
  });

  it("a yes and a no for facts: yes stores, no is remembered, the rest waits", () => {
    const home = twin();
    say(home, "https://notes.example/p", fact("Bridge survey", "project"));
    say(home, "https://notes.example/q", fact("Bridge survey", "project"));
    say(home, "https://notes.example/r", fact("Shop lead", "role"));
    say(home, "https://notes.example/s", fact("Night shift", "role"));
    const answer = "Bridge survey yes. Shop lead no, that was someone else.";
    const shown = back(home, answer);
    expect(shown.store.map((item) => [item.name, item.answer])).toEqual([
      ["Bridge survey", "yes"],
      ["Shop lead", "no"],
    ]);
    expect(shown.unclear.map((item) => item.name)).toEqual(["Night shift"]);
    const stored = storeAnswer(home, answer, shown.token, { now: NOW });
    expect(stored.yes).toHaveLength(2);
    expect(stored.no).toHaveLength(1);
    expect(waiting(home).map((row) => row.change.name)).toEqual(["Night shift"]);
  });

  it("settles about four items or more per question on a made-up list of 100 (metric review.answers_per_question)", () => {
    const home = twin();
    let made = 0;
    // 30 skills, most said in more than one place, and 10 projects said twice.
    for (let i = 0; i < 30; i++) {
      for (let j = 0; j < (i % 3) + 2; j++) {
        if (made >= 80) break;
        say(home, `https://notes.example/s${j}`, level(`Skill ${String.fromCharCode(65 + i)}`, j % 2 ? "advanced" : "intermediate"));
        made++;
      }
    }
    for (let i = 0; made < 100; i++) {
      say(home, `https://notes.example/p${i % 2}`, fact(`Project ${String.fromCharCode(65 + Math.floor(i / 2))}`, "project"));
      made++;
    }
    expect(waiting(home)).toHaveLength(100);
    let questions = 0;
    for (let now = talk(home); now; now = talk(home)) {
      const answer = now.asks === "level" ? "All of them intermediate." : "Yes to all.";
      const shown = back(home, answer);
      storeAnswer(home, answer, shown.token, { now: NOW });
      questions++;
    }
    const ratio = 100 / questions;
    console.log(`review.answers_per_question = ${ratio.toFixed(1)} (100 items, ${questions} questions)`);
    expect(waiting(home)).toHaveLength(0);
    expect(ratio).toBeGreaterThanOrEqual(4);
  }, 30_000); // many saves to the disk; says nothing about speed
});

describe("many yeses in one transaction", () => {
  it("decide: all or nothing", () => {
    const home = twin();
    say(home, "https://notes.example/a", level("Brazing"));
    say(home, "https://notes.example/b", level("Julia"));
    const [a, b] = waiting(home);
    const before = rows(home);
    expect(() => decide(home, { yes: [{ id: a!.id }, { id: 9999 }], now: NOW })).toThrow();
    expect(rows(home)).toBe(before);
    // A change of wording must stay on the same fact.
    expect(() => decide(home, { yes: [{ id: a!.id, change: level("Julia", "expert") }], now: NOW })).toThrow(/same fact/);
    expect(rows(home)).toBe(before);
    const done = decide(home, { yes: [{ id: a!.id, change: level("Brazing", "expert") }], no: [b!.id], said: "Brazing expert, no Julia.", now: NOW });
    expect(done.yes).toHaveLength(1);
    expect(done.no).toEqual([b!.id]);
    read(home, (db) => expect(prove(db, "Brazing")).toMatchObject({ level: "expert", confirmed: true }));
  });

  it("refuses a mirror", () => {
    const home = twin("mirror");
    expect(() => storeAnswer(home, "All advanced.", "x", { now: NOW })).toThrow();
  });
});

// ---- the routes: GET and POST /api/review ----

interface Answer {
  status: number;
  json: () => any; // eslint-disable-line @typescript-eslint/no-explicit-any
}
function call(port: number, opts: { method?: string; path: string; key: string; body?: unknown }): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        agent: false,
        method: opts.method ?? "GET",
        path: opts.path,
        headers: { host: `127.0.0.1:${port}`, authorization: `Bearer ${opts.key}`, ...(body ? { origin: `http://127.0.0.1:${port}`, "content-type": "application/json" } : {}) },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({ status: res.statusCode ?? 0, json: () => JSON.parse(text) });
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}
async function start(home: string): Promise<{ port: number; key: string }> {
  const session = new Session();
  server = await startServer({ home, session });
  const port = server.port;
  const traded = await new Promise<Answer>((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, agent: false, method: "POST", path: "/api/start", headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, "content-type": "application/json" } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: () => JSON.parse(Buffer.concat(chunks).toString("utf8")) }));
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify({ code: session.pageCode }));
  });
  return { port, key: traded.json().key };
}

describe("GET, POST /api/review", () => {
  it("asks, reads back, and stores only on the yes to that read-back", async () => {
    const home = twin();
    for (const name of EIGHT) say(home, "https://notes.example/skills", level(name));
    const { port, key } = await start(home);
    const asked = await call(port, { path: "/api/review", key });
    expect(asked.status).toBe(200);
    expect(asked.json().talk).toMatchObject({ asks: "level", talks: 1 });
    expect(asked.json().talk.items).toHaveLength(8);

    const before = rows(home);
    const shown = await call(port, { method: "POST", path: "/api/review", key, body: { answer: "All advanced." } });
    expect(shown.status).toBe(200);
    expect(shown.json().readBack.store).toHaveLength(8);
    expect(rows(home)).toBe(before);

    const wrong = await call(port, { method: "POST", path: "/api/review", key, body: { answer: "All expert.", yes: shown.json().readBack.token } });
    expect(wrong.status).toBe(409);
    expect(wrong.json().error.code).toBe("changed");
    expect(rows(home)).toBe(before);

    const stored = await call(port, { method: "POST", path: "/api/review", key, body: { answer: "All advanced.", yes: shown.json().readBack.token } });
    expect(stored.status).toBe(200);
    expect(stored.json().stored.yes).toHaveLength(8);
    expect(stored.json().talk).toBeNull();
    expect(waiting(home)).toHaveLength(0);
  });

  it("refuses a bad body and a mirror", async () => {
    const home = twin();
    say(home, "https://notes.example/a", level("Perl"));
    const { port, key } = await start(home);
    expect((await call(port, { method: "POST", path: "/api/review", key, body: { nope: 1 } })).status).toBe(400);
    expect((await call(port, { method: "POST", path: "/api/review", key, body: { answer: "x".repeat(5000) } })).status).toBe(400);
    await server!.close();
    server = null;
    const mirror = twin("mirror");
    const m = await start(mirror);
    expect((await call(m.port, { path: "/api/review", key: m.key })).json()).toMatchObject({ talk: null, mirror: true });
    const refused = await call(m.port, { method: "POST", path: "/api/review", key: m.key, body: { answer: "All advanced." } });
    expect(refused.status).toBe(409);
    expect(refused.json().error.code).toBe("mirror");
  });
});
