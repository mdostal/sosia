// All people, companies and words here are made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import v8 from "node:v8";
import vm from "node:vm";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { byYear, connections, isStrong, STRONG_RULE, themes, type Theme } from "../connections.ts";
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode, type CareerNodeInput } from "../graph/index.ts";
import { holdEvidence } from "../held.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts, indexRecordings } from "../import-gigradar.ts";
import { open, prove } from "../twin.ts";
import { sayYes } from "../yes.ts";

const OWNER = "Wren Talbot";
const GUEST = "Ilse Marrow";
const AT = "2026-06-01T09:00:00.000Z";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-connections-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

type Said = [speaker: string, text: string];
interface Made {
  facts?: Array<CareerNodeInput & { yes?: boolean; evidence?: Array<{ source: string; passage: string; sourceKind?: "document" | "owner" | "repo" | "linkedin" | "answer"; stance?: "denies" }> }>;
  recordings?: Array<{ id: string; date: string; title?: string; turns: Said[] }>;
  edges?: Array<{ from: string; to: string; relation: "uses_skill" | "transfers_to" | "related_to"; rationale?: string }>;
}

/** A made-up twin, opened read-only like the app opens it. */
function twin(made: Made): { db: DatabaseSync; file: string } {
  const home = path.join(dir, `twin-${Math.random().toString(36).slice(2)}`);
  const file = twinDbPath(home);
  const db = createTwin(file, "own");
  db.exec("BEGIN");
  const ids = new Map<string, number>();
  const yes: number[] = [];
  for (const { evidence, yes: said, ...fact } of made.facts ?? []) {
    const node = upsertCareerNode(fact, { db, now: AT });
    ids.set(fact.name, node.id);
    if (said) yes.push(node.id);
    for (const e of evidence ?? []) addCareerEvidence({ nodeId: node.id }, { sourceKind: e.sourceKind ?? "document", source: e.source, passage: e.passage, ...(e.stance ? { stance: e.stance } : {}) }, { db, now: AT });
  }
  for (const edge of made.edges ?? []) linkCareerNodes({ fromId: ids.get(edge.from)!, toId: ids.get(edge.to)!, relation: edge.relation, ...(edge.rationale ? { rationale: edge.rationale } : {}) }, { db, now: AT });
  const insert = db.prepare(
    `INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at)
     VALUES ('circleback', ?, ?, ?, '[]', ?, '{}', ?, ?, ?)`,
  );
  for (const r of made.recordings ?? []) {
    const body = `# ${r.title ?? "Talk"}\n\n## Transcript\n\n${r.turns.map(([who, text]) => `- **${who}:** ${text}`).join("\n")}\n`;
    insert.run(r.id, r.date, r.title ?? "Talk", body, createHash("sha256").update(body).digest("hex"), AT, AT);
  }
  indexRecordings(db, [OWNER]);
  holdEvidence(db);
  indexFacts(db);
  setMeta(db, "owner_names", JSON.stringify([OWNER]));
  db.exec("COMMIT");
  for (const id of yes) sayYes(db, id, { now: AT });
  db.close();
  return { db: openTwin(home), file };
}

const theme = (list: Theme[], name: string): Theme => {
  const found = list.find((t) => t.name === name);
  if (!found) throw new Error(`no theme ${name}`);
  return found;
};
const filler = (n: number): Said[] => Array.from({ length: n }, (_, i) => [GUEST, `Small talk number ${i}.`] as Said);

describe("moments", () => {
  it("counts ten mentions in one recording as one moment", () => {
    const { db } = twin({
      facts: [{ kind: "skill", name: "Rust" }],
      recordings: [{ id: "r1", date: "2025-02-03T10:00:00Z", turns: Array.from({ length: 10 }, (_, i) => [OWNER, `Rust again, take ${i}.`] as Said) }],
    });
    const rust = theme(themes(db), "Rust");
    expect(rust.moments).toHaveLength(1);
    expect(rust.moments[0]).toMatchObject({ source: rust.moments[0]!.source, mentions: 10, date: "2025-02-03T10:00:00Z", found: "by name" });
    expect(rust.sources).toBe(1);
    expect(rust.first).toBe("2025-02-03T10:00:00Z");
    expect(rust.last).toBe("2025-02-03T10:00:00Z");
    expect(rust.peak).toEqual({ year: "2025", moments: 1 });
  });

  it("matches whole names only", () => {
    const { db } = twin({
      facts: [{ kind: "skill", name: "SQL" }, { kind: "skill", name: "Event sourcing" }],
      recordings: [{ id: "r1", date: "2025-01-01", turns: [[OWNER, "SQLite holds it; the event log is not sourcing anything."]] }],
    });
    expect(theme(themes(db), "SQL").moments).toEqual([]);
    expect(theme(themes(db), "Event sourcing").moments).toEqual([]);
  });

  it("adds nothing from a held recording or from somebody else's turn", () => {
    const { db } = twin({
      facts: [{ kind: "skill", name: "Rust" }, { kind: "skill", name: "Kafka" }],
      recordings: [
        // Held: may be private.
        { id: "held-1", date: "2025-01-01", turns: [[OWNER, "After the biopsy I wrote Rust and Kafka glue."]] },
        { id: "held-2", date: "2025-01-02", turns: [[OWNER, "The divorce papers, then Rust with Kafka."]] },
        // The guest says both; the owner says neither.
        { id: "guest-1", date: "2025-02-01", turns: [[GUEST, "We run Rust next to Kafka."], [OWNER, "Nice."]] },
        { id: "guest-2", date: "2025-02-02", turns: [[GUEST, "Rust and Kafka, every day."], [OWNER, "Sounds good."]] },
      ],
    });
    const list = themes(db);
    expect(theme(list, "Rust").moments).toEqual([]);
    expect(theme(list, "Kafka").moments).toEqual([]);
    expect(connections(db)).toEqual([]);
  });

  it("keeps held evidence and an answer the owner denied out", () => {
    const { db } = twin({
      facts: [{ kind: "skill", name: "Salesforce", evidence: [{ sourceKind: "answer", source: "interview:1", passage: "Never used Salesforce.", stance: "denies" }] }],
    });
    expect(theme(themes(db), "Salesforce").moments).toEqual([]);
  });

  it("lists a moment without a date as undated and never guesses one", () => {
    const { db } = twin({
      facts: [{ kind: "skill", name: "Bookbinding", evidence: [{ source: "notes.txt", passage: "Sewed signatures for a bookbinding course." }] }],
      recordings: [{ id: "r1", date: "", turns: [[OWNER, "Bookbinding is calm work."]] }, { id: "r2", date: "2024-07-09", turns: [[OWNER, "More bookbinding."]] }],
    });
    const book = theme(themes(db), "Bookbinding");
    expect(book.moments).toHaveLength(3);
    expect(book.undated).toBe(2);
    expect(book.first).toBe("2024-07-09");
    expect(book.last).toBe("2024-07-09");
    expect(book.moments[0]!.date).toBe("2024-07-09");
    expect(book.moments.slice(1).every((m) => m.date === null)).toBe(true);
    const line = byYear(book.moments);
    expect(line.years).toEqual([{ year: "2024", moments: [book.moments[0]] }]);
    expect(line.undated).toHaveLength(2);
    // Until a date: undated moments cannot say, so they are left out.
    expect(theme(themes(db, { until: "2024" }), "Bookbinding").moments).toHaveLength(1);
    expect(theme(themes(db, { until: "2023" }), "Bookbinding").moments).toHaveLength(0);
  });

  it("covers skills, roles, subjects and projects, and leaves withdrawn facts out", () => {
    const { db } = twin({
      facts: [
        { kind: "skill", name: "Rust" },
        { kind: "role", name: "Ferry dispatcher" },
        { kind: "domain", name: "Logistics" },
        { kind: "project", name: "Tide planner" },
        { kind: "employer", name: "Harbour Co" },
      ],
    });
    const kinds = Object.fromEntries(themes(db).map((t) => [t.name, t.kind]));
    expect(kinds).toEqual({ Rust: "skill", "Ferry dispatcher": "role", Logistics: "subject", "Tide planner": "project" });
  });
});

describe("strong", () => {
  it("is one written rule", () => {
    expect(STRONG_RULE).toMatch(/proof 2 or more/);
    expect(STRONG_RULE).toMatch(/at least 3 sources/);
    expect(isStrong({ proof: 2, confirmed: true, answer: "proven", sources: 3 })).toBe(true);
    expect(isStrong({ proof: 1, confirmed: true, answer: "not proven yet", sources: 9 })).toBe(false);
    expect(isStrong({ proof: 3, confirmed: false, answer: "not proven yet", sources: 9 })).toBe(false);
    expect(isStrong({ proof: 3, confirmed: true, answer: "proven", sources: 2 })).toBe(false);
    expect(isStrong({ proof: 3, confirmed: true, answer: "disputed", sources: 9 })).toBe(false);
  });

  it("is not earned by being mentioned often, and mentions leave proof as it was", () => {
    const facts = [{ kind: "skill" as const, name: "Haskell", confirmationState: "owner_confirmed" as const }];
    const recordings = Array.from({ length: 6 }, (_, i) => ({ id: `h${i}`, date: `2025-0${i + 1}-01`, turns: [[OWNER, `Haskell came up again.`]] as Said[] }));
    const before = twin({ facts });
    const proofBefore = prove(before.db, "Haskell");
    const { db, file } = twin({ facts, recordings });
    const bytes = fs.readFileSync(file);
    const haskell = theme(themes(db), "Haskell");
    expect(haskell.sources).toBe(6);
    expect(haskell.proof).toBe(0);
    expect(haskell.confirmed).toBe(true);
    expect(haskell.strong).toBe(false);
    connections(db);
    const proofAfter = prove(db, "Haskell");
    expect(proofAfter.proof).toBe(proofBefore.proof);
    expect(proofAfter.answer).toBe(proofBefore.answer);
    // Nothing was written.
    expect(fs.readFileSync(file).equals(bytes)).toBe(true);
  });

  it("is earned by proof, the yes and three sources, and keeps the four values apart", () => {
    const { db } = twin({
      facts: [
        {
          kind: "skill",
          name: "Rust",
          fluencyTier: "proficient",
          lastPracticedAt: "2025-10",
          yes: true,
          evidence: [{ sourceKind: "repo", source: "https://code.example/wren/ferry", passage: "ferry scheduler in Rust" }],
        },
      ],
      recordings: [
        { id: "a", date: "2025-03-01", turns: [[OWNER, "Rust at work."]] },
        { id: "b", date: "2025-04-01", turns: [[OWNER, "Rust at home."]] },
      ],
    });
    const rust = theme(themes(db), "Rust");
    expect(rust).toMatchObject({ level: "advanced", proof: 3, lastUsed: "2025-10", confirmed: true, sources: 3, strong: true });
    expect(rust).not.toHaveProperty("score");
  });
});

describe("connections", () => {
  it("needs two moments together or an edge", () => {
    const once = twin({
      facts: [{ kind: "skill", name: "Rust" }, { kind: "skill", name: "Kafka" }],
      recordings: [{ id: "r1", date: "2025-01-01", turns: [[OWNER, "Rust with Kafka."]] }],
    });
    expect(connections(once.db)).toEqual([]);
    const twice = twin({
      facts: [{ kind: "skill", name: "Rust" }, { kind: "skill", name: "Kafka" }],
      recordings: [
        { id: "r1", date: "2025-01-01", turns: [[OWNER, "Rust with Kafka."]] },
        { id: "r2", date: "2025-02-01", turns: [[OWNER, "Rust first."], ...filler(9), [OWNER, "Then Kafka."]] },
      ],
    });
    const [pair, ...rest] = connections(twice.db);
    expect(rest).toEqual([]);
    expect(pair!.reasons.map((r) => r.why).sort()).toEqual(["same passage", "within 10 turns"]);
    expect(pair!.reasons.find((r) => r.why === "within 10 turns")).toMatchObject({ turns: 10 });
  });

  it("does not join mentions more than 10 turns apart", () => {
    const { db } = twin({
      facts: [{ kind: "skill", name: "Rust" }, { kind: "skill", name: "Kafka" }],
      recordings: [
        { id: "r1", date: "2025-01-01", turns: [[OWNER, "Rust first."], ...filler(10), [OWNER, "Then Kafka."]] },
        { id: "r2", date: "2025-02-01", turns: [[OWNER, "Rust first."], ...filler(12), [OWNER, "Then Kafka."]] },
      ],
    });
    expect(connections(db)).toEqual([]);
  });

  it("joins two themes that share documents, and shows an edge's rationale", () => {
    const { db } = twin({
      facts: [
        { kind: "skill", name: "Knitting", evidence: [{ source: "craft-notes.txt", passage: "Cable patterns" }, { source: "fair-flyer.pdf", passage: "Stall of knitted hats" }] },
        { kind: "skill", name: "Pattern design", evidence: [{ source: "craft-notes.txt", passage: "Drafted charts" }, { source: "fair-flyer.pdf", passage: "Own charts on sale" }] },
        { kind: "skill", name: "Spreadsheets" },
      ],
      edges: [{ from: "Knitting", to: "Spreadsheets", relation: "transfers_to", rationale: "Charts are grids of counted cells." }],
    });
    const pairs = connections(db);
    const shared = pairs.find((p) => [p.a.name, p.b.name].sort().join() === "Knitting,Pattern design")!;
    expect(shared.reasons.map((r) => r.why)).toEqual(["same document", "same document"]);
    const edge = pairs.find((p) => [p.a.name, p.b.name].includes("Spreadsheets"))!;
    expect(edge.reasons).toEqual([expect.objectContaining({ why: "edge", relation: "transfers_to", rationale: "Charts are grids of counted cells." })]);
    expect(connections(db, { of: edge.a.link }).length).toBeGreaterThan(0);
    expect(() => connections(db, { of: "nonsense" })).toThrow(/fact link/);
  });

  it("gives every pair at least one reason with a link that opens, in the demo twin", () => {
    const home = path.join(dir, "demo");
    makeDemo({ home });
    const db = openTwin(home);
    const pairs = connections(db);
    expect(pairs.length).toBeGreaterThan(0);
    // connections.without_a_reason: 0
    expect(pairs.filter((p) => p.reasons.length === 0)).toEqual([]);
    for (const pair of pairs) for (const reason of pair.reasons) expect(open(db, reason.link)).not.toBeNull();
    for (const t of themes(db)) for (const m of t.moments) expect(open(db, m.link)).not.toBeNull();
    // The demo's held pieces add no moment.
    const held = new Set((db.prepare("SELECT recording_id FROM held_recordings").all() as Array<{ recording_id: number }>).map((r) => `sosia:recording/${r.recording_id}`));
    expect(held.size).toBeGreaterThan(0);
    const heldEvidence = new Set((db.prepare("SELECT evidence_id FROM held_evidence").all() as Array<{ evidence_id: number }>).map((r) => `sosia:evidence/${r.evidence_id}`));
    for (const t of themes(db)) for (const m of t.moments) expect(held.has(m.source) || heldEvidence.has(m.link)).toBe(false);
    for (const pair of pairs) for (const reason of pair.reasons) expect("source" in reason && held.has(reason.source)).toBe(false);
    db.close();
  });

  it("gives every pair a link that opens in a twin with recordings and documents", () => {
    const { db } = twin({
      facts: [
        { kind: "skill", name: "Rust", evidence: [{ source: "cv.pdf", passage: "Rust and Kafka in a ferry tracker" }] },
        { kind: "skill", name: "Kafka", evidence: [{ source: "cv.pdf", passage: "Kafka topics" }] },
        { kind: "project", name: "Ferry tracker" },
      ],
      recordings: [{ id: "r1", date: "2025-01-01", turns: [[OWNER, "The ferry tracker runs on Rust."]] }],
      edges: [{ from: "Ferry tracker", to: "Kafka", relation: "uses_skill" }],
    });
    const pairs = connections(db);
    expect(pairs.length).toBeGreaterThan(0);
    for (const pair of pairs) {
      expect(pair.reasons.length).toBeGreaterThan(0);
      for (const reason of pair.reasons) expect(open(db, reason.link)).not.toBeNull();
    }
  });
});

describe("size", () => {
  /** A made-up twin with `facts` facts, one recording for every ten facts and one document for every 25. */
  function bigTwin(home: string, facts: number): DatabaseSync {
    const db = createTwin(twinDbPath(home), "own");
    db.exec("BEGIN");
    const words = Array.from({ length: facts }, (_, i) => `skill${i.toString(36)}`);
    const node = db.prepare("INSERT INTO career_nodes (kind, key, name, confirmation_state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)");
    const evidence = db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, created_at) VALUES (?, 'document', ?, ?, ?)");
    words.forEach((word, i) => {
      const kind = i % 10 === 0 ? "project" : i % 7 === 0 ? "role" : "skill";
      const { lastInsertRowid } = node.run(kind, `${kind}:${word}`, word, i % 3 === 0 ? "owner_confirmed" : "inferred", AT, AT);
      evidence.run(`node:${lastInsertRowid}`, `doc-${i % (facts / 25)}.txt`, `${word} with ${words[(i + 1) % facts]}`, AT);
    });
    const episode = db.prepare(
      `INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at) VALUES ('circleback', ?, ?, 'Talk', '[]', ?, '{}', ?, ?, ?)`,
    );
    for (let r = 0; r < facts / 10; r += 1) {
      const turns = Array.from({ length: 40 }, (_, t) => `- **${t % 2 ? GUEST : OWNER}:** We used ${words[(r * 37 + t * 11) % facts]} and ${words[(r * 53 + t * 7) % facts]} that day.`);
      const body = `# Talk\n\n## Transcript\n\n${turns.join("\n")}\n`;
      episode.run(`big-${r}`, `20${10 + (r % 15)}-0${1 + (r % 9)}-01`, body, `h${r}`, AT, AT);
    }
    indexRecordings(db, [OWNER]);
    holdEvidence(db);
    db.exec("COMMIT");
    db.close();
    return openTwin(home);
  }

  it("grows close to linearly up to 5,000 facts and 500 recordings", () => {
    const small = bigTwin(path.join(dir, "small"), 500);
    const big = bigTwin(path.join(dir, "big"), 5000);
    // The machine running the tests is shared, and a busy host stretches even CPU time (cache misses, a busy
    // sibling core, GC and JIT threads), so no budget in milliseconds holds. The twin is measured against itself
    // instead: one call on 5,000 facts against ten calls on 500, so both batches cover as many facts and take
    // about as long, and a busy moment is as likely to land in either. Work that grows with the facts costs the
    // big batch no more than the small one (less, since the small one pays the fixed cost of a call ten times);
    // work that grows with their square costs it ten times as much. Each round times both batches back to back,
    // in turns, and the median round counts. Only the main thread is timed, after a full collection, so the GC
    // and JIT threads and garbage left by an earlier run are not counted. A loaded host can make a round take many
    // seconds, so rounds stop once each function has had ROUNDS_MS of them (three at least, nine at most): a
    // square-growing twin costs ten times as much in every round, so three still catch it.
    v8.setFlagsFromString("--expose-gc");
    const collect = vm.runInNewContext("gc") as () => void;
    const ROUNDS_MS = 30_000;
    const growth = <T>(run: (db: DatabaseSync) => T): { value: T; growth: number; cpuMs: number; wallMs: number } => {
      const batch = (db: DatabaseSync, times: number): { value: T; cpuMs: number; wallMs: number } => {
        let value!: T;
        collect();
        const [cpu, start] = [process.threadCpuUsage(), performance.now()];
        for (let i = 0; i < times; i += 1) value = run(db);
        const used = process.threadCpuUsage(cpu);
        return { value, cpuMs: (used.user + used.system) / 1000, wallMs: performance.now() - start };
      };
      batch(small, 10); // warm the JIT, so neither batch is charged for compiling
      const rounds: Array<{ ratio: number; cpuMs: number; wallMs: number }> = [];
      let value!: T;
      const end = performance.now() + ROUNDS_MS;
      for (let round = 0; round < 9 && (round < 3 || performance.now() < end); round += 1) {
        let s, b;
        if (round % 2) [s, b] = [batch(small, 10), batch(big, 1)];
        else [b, s] = [batch(big, 1), batch(small, 10)];
        value = b.value;
        rounds.push({ ratio: b.cpuMs / Math.max(s.cpuMs, 1), cpuMs: b.cpuMs, wallMs: b.wallMs });
      }
      const middle = <K extends "ratio" | "cpuMs" | "wallMs">(key: K): number => rounds.map((r) => r[key]).sort((x, y) => x - y)[rounds.length >> 1]!;
      return { value, growth: middle("ratio"), cpuMs: middle("cpuMs"), wallMs: middle("wallMs") };
    };
    const t = growth((db) => themes(db));
    const c = growth((db) => connections(db));
    expect(t.value).toHaveLength(5000);
    expect(c.value.length).toBeGreaterThan(0);
    expect(t.growth, `themes(): one call on 5,000 facts cost ${t.growth.toFixed(2)} times ten calls on 500`).toBeLessThan(2);
    expect(c.growth, `connections(): one call on 5,000 facts cost ${c.growth.toFixed(2)} times ten calls on 500`).toBeLessThan(2);
    // Loose bounds in milliseconds too, for a slowdown in the fixed cost alone, with room for a busy host.
    expect(Math.max(t.cpuMs, c.cpuMs)).toBeLessThan(5000);
    expect(Math.max(t.wallMs, c.wallMs)).toBeLessThan(30_000);
    small.close();
    big.close();
  }, 600_000);
});
