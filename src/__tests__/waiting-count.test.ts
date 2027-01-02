// The one number of what waits (src/waiting-count.ts): facts, the list beside them, and the lines of all job cards, each once.
// Every person, firm, project and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { answerCard, careerCards } from "../career-cards.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { listFacts, listWaiting } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { addDocument, suggest, write, type Change } from "../record.ts";
import { countAllWaiting, countAllWaitingOnce } from "../waiting-count.ts";

const AT = { now: "2026-07-05T10:00:00.000Z" };
let root: string;
let home: string;
let n = 0;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-waiting-count-"));
  home = path.join(root, "twin");
  makeDemo({ home, mode: "own" });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const empty = (): void => write(home, (db) => db.exec("DELETE FROM consolidation_proposals; DELETE FROM suggestions; DELETE FROM career_evidence; DELETE FROM career_edges; DELETE FROM career_nodes; DELETE FROM find_index;"));
const read = <T>(work: (db: DatabaseSync) => T): T => {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
};
const count = (): number => read(countAllWaiting);
const paper = (text: string) => addDocument(home, { name: `paper-${++n}.txt`, text }, AT);
const say = (link: string, change: Change, passage: string): void => void suggest(home, { source: `${link}#line=1`, change, passage }, AT);
const role = (firm: string, name = "Potter"): void => {
  const words = `Worked as ${name} at ${firm}.`;
  say(paper(words).link, { do: "fact", kind: "role", name, employer: firm, from: "2018", to: "2020" }, words);
};

describe("countAllWaiting", () => {
  it("has every line of every card, also of those Waiting does not show yet", () => {
    empty();
    for (const firm of ["Alder Rail", "Birch Works", "Cedar Dock", "Dune Forge", "Elm Glass"]) role(firm);
    const all = read((db) => careerCards(db, { limit: 99 })).cards.flatMap((card) => card.lines);
    expect(all.length).toBeGreaterThanOrEqual(5);
    expect(count()).toBe(all.length);
  });

  it("is the facts that wait, the list beside them, and the card lines that are not about one of those facts", () => {
    const facts = read((db) => listFacts(db, { waiting: true, limit: 200 })).items, listed = new Set(facts.map((fact) => fact.link));
    const rows = read((db) => listWaiting(db, { limit: 200 })).items;
    const lines = read((db) => careerCards(db, { limit: 99 })).cards.flatMap((card) => card.lines);
    const own = lines.filter((line) => !(line.fact?.confirmed && !line.ids.length) && !(line.fact && listed.has(line.fact.link)));
    expect(facts.length).toBeGreaterThan(0);
    // A fact that waits stands on the card of its employer too: it is one thing all the same.
    expect(own.length).toBeLessThan(lines.length);
    expect(count()).toBe(facts.length + rows.length + own.length);
  });

  it("counts a fact that waits once, when a paper says it again on a card", () => {
    empty();
    role("Alder Rail");
    const [card] = read((db) => careerCards(db)).cards;
    answerCard(home, { lines: card!.lines.map((line) => ({ key: line.key, yes: true })) }, AT);
    // The role is on file now; the employer it named waits, as a fact and on its card.
    expect(count()).toBe(1);
    // As an import leaves it: on file, without the owner's yes.
    write(home, (db) => db.exec("UPDATE career_nodes SET confirmation_state = 'proposed' WHERE kind = 'role'"));
    const before = count();
    expect(before).toBe(read((db) => listFacts(db, { waiting: true })).items.length);
    role("Alder Rail");
    const line = read((db) => careerCards(db)).cards[0]?.lines.find((one) => one.kind === "role");
    expect(line?.fact?.confirmed).toBe(false);
    expect(count()).toBe(before);
  });

  it("tells nothing of a held paper, and has it again when it is let go", () => {
    empty();
    role("Alder Rail");
    const before = count(), doc = paper("Worked as Glazier at Birch Works.");
    say(doc.link, { do: "fact", kind: "role", name: "Glazier", employer: "Birch Works" }, "Worked as Glazier at Birch Works.");
    const both = count();
    expect(both).toBeGreaterThan(before);
    holdPaper(home, doc.id);
    expect(count()).toBe(before);
    releasePaper(home, doc.id);
    expect(count()).toBe(both);
  });

  it("is counted again only when the twin changed", () => {
    empty();
    role("Alder Rail");
    const once = () => read((db) => countAllWaitingOnce(twinDbPath(home), db));
    const first = once();
    expect(once()).toBe(first);
    role("Birch Works");
    expect(once()).toBe(count());
    expect(once()).toBeGreaterThan(first);
  });
});

describe("GET /api/waiting/count", () => {
  const ask = async (folder: string) => {
    const session = new Session(), server = await startServer({ home: folder, session });
    const call = (method: string, at: string, headers: Record<string, string>, body?: string) =>
      new Promise<{ status: number; body: any }>((resolve, reject) => {
        const req = http.request({ hostname: "127.0.0.1", port: server.port, path: at, method, headers: { origin: `http://127.0.0.1:${server.port}`, ...headers } }, (res) => {
          let all = "";
          res.on("data", (part) => (all += part)).on("end", () => resolve({ status: res.statusCode!, body: JSON.parse(all) }));
        });
        req.on("error", reject);
        req.end(body);
      });
    try {
      expect((await call("GET", "/api/waiting/count", {})).status).toBe(401);
      const { key } = (await call("POST", "/api/start", { "content-type": "application/json" }, JSON.stringify({ code: session.pageCode }))).body;
      return await call("GET", "/api/waiting/count", { authorization: `Bearer ${key}` });
    } finally {
      await server.close();
    }
  };

  it("gives the number, and nothing but the number", async () => {
    expect(await ask(home)).toEqual({ status: 200, body: { waiting: count() } });
  });

  it("is 0 with no twin yet", async () => {
    expect(await ask(path.join(root, "none"))).toEqual({ status: 200, body: { waiting: 0 } });
  });
});
