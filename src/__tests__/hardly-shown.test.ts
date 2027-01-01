// All people, companies and words here are made up.
// Metric source for hardly_shown.became_true_without_a_yes (target 0): the "became true without a yes" tests below.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openChoices } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { buildServer, type ServerOptions } from "../mcp.ts";
import { addNeighbour, openNeighbours } from "../neighbours.ts";
import { chooseSeen, seenLimit } from "../for-others.ts";
import { addCareerEvidence, listCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { holdEvidence } from "../held.ts";
import {
  ADD_ONE,
  CANNOT_KNOW,
  frequentWords,
  HARDLY_SHOWN_FILE,
  hardlyShown,
  markPublic,
  othersHardlyShown,
  readHardlyShown,
  refuseWord,
  sayNamedOtherwise,
  suggestWord,
  WORD_SOURCES_MIN,
} from "../hardly-shown.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts, indexRecordings } from "../import-gigradar.ts";
import { themes } from "../connections.ts";
import { accept, addDocument, listSuggestions, refuse, suggestFromLines } from "../record.ts";
import { find, open, prove } from "../twin.ts";
import { sayYes } from "../yes.ts";

const OWNER = "Wren Talbot";
const GUEST = "Ilse Marrow";
const AT = "2026-06-01T09:00:00.000Z";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-hardly-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

type Said = [speaker: string, text: string];
interface Made {
  facts?: Array<{ kind: "skill" | "employer" | "client"; name: string; yes?: boolean; evidence?: Array<{ source: string; passage: string; sourceKind?: "document" | "owner" | "repo" | "linkedin" | "site" | "answer" }> }>;
  recordings?: Array<{ id: string; date: string; turns: Said[]; held?: boolean }>;
}

/** A made-up twin in its own folder. */
function twin(made: Made): string {
  const home = path.join(dir, `twin-${Math.random().toString(36).slice(2)}`);
  const db = createTwin(twinDbPath(home), "own");
  db.exec("BEGIN");
  const yes: number[] = [];
  for (const { evidence, yes: said, ...fact } of made.facts ?? []) {
    const node = upsertCareerNode(fact, { db, now: AT });
    if (said) yes.push(node.id);
    for (const e of evidence ?? []) addCareerEvidence({ nodeId: node.id }, { sourceKind: e.sourceKind ?? "document", source: e.source, passage: e.passage }, { db, now: AT });
  }
  const insert = db.prepare(
    `INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at)
     VALUES ('circleback', ?, ?, 'Talk', '[]', ?, ?, ?, ?, ?)`,
  );
  for (const r of made.recordings ?? []) {
    const body = `# Talk\n\n## Transcript\n\n${r.turns.map(([who, text]) => `- **${who}:** ${text}`).join("\n")}\n`;
    insert.run(r.id, r.date, body, "{}", createHash("sha256").update(body).digest("hex"), AT, AT);
  }
  indexRecordings(db, [OWNER]);
  holdEvidence(db);
  indexFacts(db);
  setMeta(db, "owner_names", JSON.stringify([OWNER]));
  db.exec("COMMIT");
  for (const id of yes) sayYes(db, id, { now: AT });
  db.close();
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

/** A skill that is strong: proof 2 (the owner said it), the yes, and moments in three sources. */
const strong = (name: string) => ({
  kind: "skill" as const,
  name,
  yes: true,
  evidence: [
    { sourceKind: "owner" as const, source: `owner-note-${name}-1`, passage: `I have used ${name} for years.` },
    { sourceKind: "owner" as const, source: `owner-note-${name}-2`, passage: `${name} is what I reach for.` },
    { sourceKind: "answer" as const, source: `answer-${name}`, passage: `I built the ferry timetable with ${name}.` },
  ],
});

const LINKEDIN = (skills: string[]) => `LinkedIn export: Skills.csv\nName\n${skills.join("\n")}`;

describe("Strong, but hardly shown", () => {
  it.each([2, 3])("counts each of %i marked documents once after the owner's yes", (count) => {
    const home = twin({});
    addDocument(home, { name: "linkedin.zip", text: LINKEDIN(["Tide Charts"]) });
    const change = { do: "fact", kind: "skill", name: "Orchard Mapping" } as const;
    const sources: string[] = [];
    for (let i = 1; i <= count; i++) {
      const doc = addDocument(home, { name: `notes-${i}.txt`, text: `Mapped grove ${i}.
Checked the paths.` });
      sources.push(doc.link);
      suggestFromLines(home, { document: doc.id, from: 1, change });
      if (count === 2 && i === 1) suggestFromLines(home, { document: doc.id, from: 2, change: { ...change, do: "evidence", stance: "affirms" } });
    }
    const ids = read(home, (db) => listSuggestions(db, "waiting").map((s) => s.id));
    expect(ids).toHaveLength(3);
    accept(home, ids);
    read(home, (db) => {
      const skill = themes(db)[0]!;
      expect(skill.sources).toBe(count);
      expect(skill.moments.map((m) => m.source)).toEqual(sources);
      expect(skill.strong).toBe(count === 3);
      const list = hardlyShown(db, readHardlyShown(home));
      expect(list.skills.map((s) => s.sources)).toEqual(count === 3 ? [3] : []);
    });
  });

  it("says it cannot know yet when no public source is on file, and offers to add one", () => {
    const home = twin({ facts: [strong("Orchard Mapping")] });
    // A private document is not a public source.
    addDocument(home, { name: "notes.txt", text: "Some notes on Orchard Mapping." });
    const list = read(home, (db) => hardlyShown(db, readHardlyShown(home)));
    expect(list.known).toBe(false);
    expect(list.say).toBe(CANNOT_KNOW);
    expect(list.offer).toEqual(ADD_ONE);
    // Unknown is never "no": nothing is said to be missing.
    expect(list.skills).toEqual([]);
  });

  it("lists a strong skill missing from a public source, and its proof and the places it is missing open", () => {
    const home = twin({ facts: [strong("Orchard Mapping"), strong("Tide Charts")] });
    addDocument(home, { name: "linkedin.zip", text: LINKEDIN(["Tide Charts"]) });
    const resume = addDocument(home, { name: "resume.txt", text: "Wren Talbot\nTide Charts and harbour work." });
    read(home, (db) => markPublic(home, db, resume.link, "resume"));
    const list = read(home, (db) => hardlyShown(db, readHardlyShown(home)));
    expect(list.known).toBe(true);
    expect(list.publicSources.map((s) => s.kind).sort()).toEqual(["linkedin", "resume"]);
    expect(list.skills.map((s) => s.name)).toEqual(["Orchard Mapping"]);
    const [orchard] = list.skills;
    expect(orchard!.missingFrom.map((s) => s.kind).sort()).toEqual(["linkedin", "resume"]);
    expect(orchard!.proof).toBeGreaterThanOrEqual(2);
    read(home, (db) => {
      expect(open(db, orchard!.link)).not.toBeNull();
      for (const place of orchard!.missingFrom) expect(open(db, place.link)).not.toBeNull();
      expect(orchard!.moments.length).toBeGreaterThanOrEqual(3);
      for (const moment of orchard!.moments) expect(open(db, moment.link)).not.toBeNull();
    });
  });

  it("counts linkedin and site evidence as public, and a skill named there as shown", () => {
    const home = twin({
      facts: [strong("Orchard Mapping"), { kind: "employer", name: "Harbour Works", evidence: [{ sourceKind: "site", source: "https://wren.example/about", passage: "Orchard Mapping at Harbour Works." }] }],
    });
    const list = read(home, (db) => hardlyShown(db, readHardlyShown(home)));
    expect(list.known).toBe(true);
    expect(list.skills).toEqual([]);
  });

  it("leaves out a skill the owner says is named in other words, and it stays away", () => {
    const home = twin({ facts: [strong("Orchard Mapping")] });
    addDocument(home, { name: "linkedin.zip", text: LINKEDIN(["Fruit tree surveys"]) });
    const before = read(home, (db) => hardlyShown(db, readHardlyShown(home)));
    expect(before.skills).toHaveLength(1);
    read(home, (db) => sayNamedOtherwise(home, db, before.skills[0]!.link));
    expect(read(home, (db) => hardlyShown(db, readHardlyShown(home))).skills).toEqual([]);
    // Another public source later: it stays away.
    addDocument(home, { name: "linkedin-2.zip", text: LINKEDIN(["Sailing"]) });
    expect(read(home, (db) => hardlyShown(db, readHardlyShown(home))).skills).toEqual([]);
    // The choice is the owner's, beside the twin, readable by the owner only.
    expect(fs.statSync(path.join(home, HARDLY_SHOWN_FILE)).mode & 0o077).toBe(0);
  });

  it("names LinkedIn once with two exports on file: the newest one", () => {
    const home = twin({ facts: [strong("Orchard Mapping"), strong("Tide Charts"), strong("Net Mending")] });
    addDocument(home, { name: "linkedin-old.zip", text: LINKEDIN(["Sailing", "Tide Charts"]) }, { now: "2026-01-01T09:00:00.000Z" });
    const newest = addDocument(home, { name: "linkedin-new.zip", text: LINKEDIN(["Sailing", "Net Mending"]) }, { now: "2026-05-01T09:00:00.000Z" });
    const list = read(home, (db) => hardlyShown(db, readHardlyShown(home)));
    const ref = { link: newest.link, kind: "linkedin", name: "linkedin-new.zip" };
    expect(list.publicSources).toEqual([ref]);
    // Net Mending is on the profile now. Tide Charts was, and is not any more.
    expect(list.skills.map((s) => s.name)).toEqual(["Orchard Mapping", "Tide Charts"]);
    for (const skill of list.skills) expect(skill).toMatchObject({ missingFrom: [ref], shownIn: [] });
  });

  it("keeps evidence read from an older export only while its words stand in the newest", () => {
    // Each skill is on file under another name than the row it was read from.
    const from = (name: string, passage: string) => {
      const fact = strong(name);
      return { ...fact, evidence: [...fact.evidence, { sourceKind: "linkedin" as const, source: "sosia:document/1#line=3", passage }] };
    };
    const home = twin({ facts: [from("Orchard Mapping", "Fruit tree surveys"), from("Tide Charts", "Reading the sea")] });
    const old = addDocument(home, { name: "linkedin-old.zip", text: LINKEDIN(["Fruit tree surveys", "Reading the sea"]) }, { now: "2026-01-01T09:00:00.000Z" });
    expect(old.link).toBe("sosia:document/1");
    expect(read(home, (db) => hardlyShown(db, readHardlyShown(home))).skills).toEqual([]);
    const newest = addDocument(home, { name: "linkedin-new.zip", text: LINKEDIN(["Sailing", "Fruit tree surveys"]) }, { now: "2026-05-01T09:00:00.000Z" });
    const list = read(home, (db) => hardlyShown(db, readHardlyShown(home)));
    expect(list.publicSources.map((s) => s.link)).toEqual([newest.link]);
    expect(list.skills.map((s) => s.name)).toEqual(["Tide Charts"]);
    expect(list.skills[0]!.missingFrom.map((s) => s.link)).toEqual([newest.link]);
  });

  it("refuses to mark a commit or a missing document as public", () => {
    const home = twin({});
    expect(() => read(home, (db) => markPublic(home, db, "sosia:document/99", "site"))).toThrow(/no such document/);
  });
});

const talk = (n: number, line: (i: number) => string, opts: { held?: boolean } = {}) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}${opts.held ? "h" : ""}`, date: `2025-0${(i % 9) + 1}-01`, turns: [[OWNER, line(i)], [GUEST, "Lighthouse lighthouse lighthouse."]] as Said[], ...(opts.held && { held: true }) }));

describe("You talk about this often", () => {
  it(`offers a word from ${WORD_SOURCES_MIN} of the owner's sources that is not on file, and not other people's words or names`, () => {
    const home = twin({ facts: [strong("Orchard Mapping")], recordings: talk(WORD_SOURCES_MIN, (i) => `Kelp farming came up, round ${i}. Ilse was there. Orchard Mapping too.`) });
    const words = read(home, (db) => frequentWords(db, readHardlyShown(home))).map((w) => w.word.toLowerCase());
    expect(words).toContain("kelp");
    expect(words).toContain("farming");
    // Said by somebody else only, a speaker's name, a skill on file, and an everyday word are not offered.
    for (const never of ["lighthouse", "ilse", "wren", "orchard", "mapping", "came", "there"]) expect(words).not.toContain(never);
  });

  it("needs five sources: four are not enough", () => {
    const home = twin({ recordings: talk(WORD_SOURCES_MIN - 1, () => "Kelp farming again.") });
    expect(read(home, (db) => frequentWords(db, readHardlyShown(home)))).toEqual([]);
  });

  it("keeps a suggested word out of every fact, search and proof until the yes", () => {
    const home = twin({ recordings: talk(WORD_SOURCES_MIN, () => "Kelp farming again.") });
    const factsBefore = read(home, (db) => listCareerNodes({}, { db }).length);
    expect(read(home, (db) => suggestWord(home, db, "kelp"))).toBe("added");
    read(home, (db) => {
      expect(listCareerNodes({}, { db })).toHaveLength(factsBefore);
      expect(find(db, "kelp", { kind: "fact" })).toEqual([]);
      expect(prove(db, "kelp").answer).toBe("unknown");
      const waiting = listSuggestions(db, "waiting");
      expect(waiting).toHaveLength(1);
      expect(waiting[0]!.change).toMatchObject({ do: "fact", kind: "skill" });
      // It is shown as waiting, not offered again as new.
      expect(frequentWords(db, readHardlyShown(home)).find((w) => w.word.toLowerCase() === "kelp")?.state).toBe("waiting");
    });
  });

  it("does not bring back a refused word when counted again", () => {
    const home = twin({ recordings: talk(WORD_SOURCES_MIN, () => "Kelp farming again.") });
    refuseWord(home, "Kelp");
    expect(read(home, (db) => frequentWords(db, readHardlyShown(home))).map((w) => w.word.toLowerCase())).not.toContain("kelp");
    // Said in five more places: still away.
    addDocument(home, { name: "more.txt", text: "kelp\nkelp" });
    expect(read(home, (db) => frequentWords(db, readHardlyShown(home))).map((w) => w.word.toLowerCase())).not.toContain("kelp");
  });

  it("does not bring back a word whose suggestion the owner said no to", () => {
    const home = twin({ recordings: talk(WORD_SOURCES_MIN, () => "Kelp farming again.") });
    read(home, (db) => suggestWord(home, db, "kelp"));
    const id = read(home, (db) => listSuggestions(db, "waiting")[0]!.id);
    refuse(home, [id]);
    expect(read(home, (db) => frequentWords(db, readHardlyShown(home))).map((w) => w.word.toLowerCase())).not.toContain("kelp");
  });

  it("does not count a held recording", () => {
    const home = twin({ recordings: talk(WORD_SOURCES_MIN, () => "After the biopsy, kelp farming.", { held: true }) });
    const held = read(home, (db) => (db.prepare("SELECT count(*) AS n FROM held_recordings").get() as { n: number }).n);
    expect(held).toBe(WORD_SOURCES_MIN);
    expect(read(home, (db) => frequentWords(db, readHardlyShown(home)))).toEqual([]);
  });

  it("keeps owner notes starting with 'By ' prose and notes when owner_names is unset, while excluding articles bylined by somebody else", () => {
    // 1) Owner notes with a "By 2024 ..." sentence on line 2 are NOT dropped from frequentWords.
    const home = twin({});
    for (let i = 1; i <= WORD_SOURCES_MIN; i += 1) {
      addDocument(home, {
        name: `kiln-note-${i}.txt`,
        text: `Kiln Controller Log ${i}\nBy 2024 we finished the copperplate kiln controller rewrite.\nMilestone ${i} passed thermal soak testing.`,
      });
    }
    // Saved articles explicitly bylined by somebody else (when owner_names is configured) ARE excluded.
    for (let i = 1; i <= WORD_SOURCES_MIN; i += 1) {
      addDocument(home, {
        name: `saved-article-${i}.txt`,
        text: `Press Profile ${i}\nBy Rowan Hale\nRowan wrote about cyanotype etching for journal issue ${i}.`,
      });
    }
    // Saved articles bylined by the owner themselves ARE kept.
    for (let i = 1; i <= WORD_SOURCES_MIN; i += 1) {
      addDocument(home, {
        name: `own-article-${i}.txt`,
        text: `Field Note ${i}\nBy ${OWNER}\nBuilt photopolymer plates for edition ${i}.`,
      });
    }

    const words = read(home, (db) => frequentWords(db, readHardlyShown(home))).map((w) => w.word.toLowerCase());
    expect(words).toContain("copperplate");
    expect(words).toContain("photopolymer");
    expect(words).not.toContain("cyanotype");

    // 2) When owner_names is unset, notes starting with "By ..." are never dropped.
    const unnamedHome = path.join(dir, `twin-unnamed-${Math.random().toString(36).slice(2)}`);
    createTwin(twinDbPath(unnamedHome), "own").close();
    for (let i = 1; i <= WORD_SOURCES_MIN; i += 1) {
      addDocument(unnamedHome, {
        name: `note-${i}.txt`,
        text: `Note ${i}\nBy 2024 we finished the copperplate kiln controller rewrite.\nBy Rowan Hale\nSection ${i} summary.`,
      });
    }
    const unnamedWords = read(unnamedHome, (db) => frequentWords(db, readHardlyShown(unnamedHome))).map((w) => w.word.toLowerCase());
    expect(unnamedWords).toContain("copperplate");
  });
});

describe("hardly_shown.became_true_without_a_yes (target 0)", () => {
  it("makes nothing true: reading both lists and suggesting every word writes no fact and no yes", () => {
    const home = twin({ facts: [strong("Orchard Mapping")], recordings: talk(WORD_SOURCES_MIN, () => "Kelp farming and seaweed drying.") });
    addDocument(home, { name: "linkedin.zip", text: LINKEDIN(["Sailing"]) });
    const count = () => read(home, (db) => ({ facts: listCareerNodes({}, { db }).length, yes: (db.prepare("SELECT count(*) AS n FROM owner_yes").get() as { n: number }).n }));
    const before = count();
    const list = read(home, (db) => hardlyShown(db, readHardlyShown(home)));
    expect(list.words.length).toBeGreaterThan(0);
    for (const w of list.words) read(home, (db) => suggestWord(home, db, w.word));
    const becameTrue = count().facts - before.facts + (count().yes - before.yes);
    expect(becameTrue).toBe(0);
  });
});

describe("For GigRadar, through the door", () => {
  it("gives neither the words nor the name of a held or private piece", () => {
    const home = twin({
      facts: [strong("Orchard Mapping"), { kind: "client", name: "Quillon Freight" }],
      recordings: [
        ...talk(WORD_SOURCES_MIN, () => "Kelp farming with Quillon Freight. Orchard Mapping."),
        ...talk(WORD_SOURCES_MIN, () => "After the biopsy, saltmarsh secret plans. Orchard Mapping.", { held: true }),
      ],
    });
    const resume = addDocument(home, { name: "resume-for-quillon.txt", text: "Tide work." });
    read(home, (db) => markPublic(home, db, resume.link, "resume"));
    const choices = openChoices(home);
    try {
      const db = openTwin(home);
      try {
        const seen = seenLimit(db, choices);
        const answer = othersHardlyShown(db, readHardlyShown(home), { seen, words: true, clients: ["Quillon Freight"], scrub: (t) => t });
        const text = JSON.stringify(answer);
        expect(answer.known).toBe(true);
        // The skill's name may be told; the private resume only by its kind.
        expect(answer.skills.map((s) => s.name)).toEqual(["Orchard Mapping"]);
        expect(answer.skills[0]!.missingFrom).toEqual(["resume"]);
        expect(text).not.toMatch(/resume-for-quillon|Quillon|quillon/);
        // Recordings are private on first read: no moment, no word from them.
        expect(answer.skills[0]!.moments).toEqual([]);
        expect(answer.words).toEqual([]);
        // Held pieces: never, not even once the owner makes a recording public.
        expect(text).not.toMatch(/saltmarsh|secret/i);
        const firstHeld = (db.prepare("SELECT recording_id FROM held_recordings LIMIT 1").get() as { recording_id: number }).recording_id;
        chooseSeen(db, choices, `sosia:recording/${firstHeld}`, "public");
        const again = JSON.stringify(othersHardlyShown(db, readHardlyShown(home), { seen: seenLimit(db, choices), words: true, clients: ["Quillon Freight"], scrub: (t) => t }));
        expect(again).not.toMatch(/saltmarsh|secret/i);
        // Without the words read, no words list at all.
        expect(othersHardlyShown(db, readHardlyShown(home), { seen, words: false, clients: [], scrub: (t) => t }).words).toBeUndefined();
      } finally {
        db.close();
      }
    } finally {
      choices.close();
    }
  });

  it("gives words from public recordings only, without client names", () => {
    const home = twin({ recordings: talk(WORD_SOURCES_MIN, () => "Kelp farming with Quillon Freight.") });
    const choices = openChoices(home);
    try {
      const db = openTwin(home);
      try {
        for (const row of db.prepare("SELECT id FROM episodes").all() as Array<{ id: number }>) chooseSeen(db, choices, `sosia:recording/${row.id}`, "public");
        addDocument(home, { name: "linkedin.zip", text: LINKEDIN(["Sailing"]) });
        const answer = othersHardlyShown(db, readHardlyShown(home), { seen: seenLimit(db, choices), words: true, clients: ["Quillon Freight"], scrub: (t) => t });
        const words = answer.words!.map((w) => w.word.toLowerCase());
        expect(words).toContain("kelp");
        expect(words).not.toContain("quillon");
        expect(words).not.toContain("freight");
      } finally {
        db.close();
      }
    } finally {
      choices.close();
    }
  });
});

describe("twin_hardly_shown, the door GigRadar reads", () => {
  const clients: Client[] = [];
  afterEach(async () => {
    for (const client of clients.splice(0)) await client.close();
  });
  async function connect(home: string, opts: ServerOptions = {}): Promise<() => Promise<any>> {
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    clients.push(client);
    await Promise.all([buildServer(home, undefined, opts).connect(a), client.connect(b)]);
    return async () => JSON.parse(((await client.callTool({ name: "twin_hardly_shown", arguments: {} })) as { content: Array<{ text: string }> }).content[0]!.text);
  }
  function demo(): string {
    const home = path.join(dir, "demo");
    makeDemo({ home, mode: "own" });
    addDocument(home, { name: "linkedin.zip", text: LINKEDIN(["Sailing"]) });
    return home;
  }
  const neighbour = (home: string, name: string, reads: string[]) => {
    const db = openNeighbours(home);
    try {
      return addNeighbour(db, { name, reads }).token;
    } finally {
      db.close();
    }
  };
  const heldWords = (home: string) =>
    read(home, (db) => (db.prepare("SELECT p.text FROM passages p JOIN held_recordings h ON h.recording_id = p.recording_id").all() as Array<{ text: string }>).map((r) => r.text));

  it("gives the owner both lists, with the public sources by name", async () => {
    const home = demo();
    const list = await (await connect(home))();
    expect(list.known).toBe(true);
    expect(list.publicSources[0]).toMatchObject({ kind: "linkedin", name: "linkedin.zip" });
    expect(Array.isArray(list.words)).toBe(true);
  });

  it("gives a program that may only prove the skills, no words and no held piece", async () => {
    const home = demo();
    const token = neighbour(home, "Ledger Fox", ["prove"]);
    const list = await (await connect(home, { as: "Ledger Fox", token }))();
    expect(list.known).toBe(true);
    expect(list.words).toBeUndefined();
    const text = JSON.stringify(list);
    expect(text).not.toContain("linkedin.zip");
    for (const held of heldWords(home)) expect(text).not.toContain(held);
  });

  it("gives a program that may read words the words counted from public pieces only", async () => {
    const home = demo();
    const token = neighbour(home, "Ledger Fox", ["prove", "words"]);
    const list = await (await connect(home, { as: "Ledger Fox", token }))();
    expect(Array.isArray(list.words)).toBe(true);
    for (const w of list.words as Array<{ from: string }>) expect(w.from).not.toMatch(/^sosia:document\//);
    const text = JSON.stringify(list);
    for (const held of heldWords(home)) expect(text).not.toContain(held);
  });

  it("tells a program that may not prove so, and gives it nothing", async () => {
    const home = demo();
    const token = neighbour(home, "Ledger Fox", ["find"]);
    const list = await (await connect(home, { as: "Ledger Fox", token }))();
    expect(Object.keys(list)).toEqual(["error"]);
  });
});
