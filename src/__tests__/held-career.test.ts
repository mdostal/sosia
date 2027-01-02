// How much of a career stays when some of its papers are held (PANT-5088): hiding too much is as wrong as leaking. Two
// imported twins, 10 of 200 and 50 of 1,000 talks held, beside the same career with nothing held. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, expect, it } from "vitest";

import { listFacts, type FactRow } from "../owner.ts";
import { piecesShown } from "../pieces-shown.ts";
import { openQuestions, type AskedQuestion } from "../card-questions.ts";
import { openTwin, setMeta, twinDbPath } from "../home.ts";
import { addDocument, suggest } from "../record.ts";
import { allSpans } from "../spans.ts";
import { makeCareerTwin, type CareerTwin } from "./career-twin.ts";

interface Count { rows: Map<string, FactRow>; bars: number; held: number; /** With years on file, shown or not. */ dated: Set<string>; summed: Set<string>; /** With a start in "Say where" and "These two are one". */ placed: Set<string> }
let dir: string;
beforeAll(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-career-"))));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function look(talks: number, held: number, again = false): { twin: CareerTwin; count: Count } {
  const home = path.join(dir, `twin-${talks}-${held}-${again}`), twin = makeCareerTwin(home, talks, held, { again }), db = new DatabaseSync(path.join(home, "twin.db"), { readOnly: true });
  try {
    const rows = new Map<string, FactRow>();
    for (let after: string | undefined; ;) {
      const page = listFacts(db, { limit: 200, ...(after ? { after } : {}) });
      for (const row of page.items) rows.set(row.name, row);
      if (!page.next) break;
      after = page.next;
    }
    const pieces = piecesShown(db);
    return { twin, count: { rows, bars: allSpans(db).spans.filter((one) => one.draw !== "none").length, held: (db.prepare("SELECT COUNT(*) AS n FROM held_recordings").get() as { n: number }).n, placed: new Set((db.prepare("SELECT id, name FROM career_nodes WHERE valid_from IS NOT NULL").all() as Array<{ id: number; name: string }>).flatMap((row) => (pieces.piece(Number(row.id))?.from ? [row.name] : []))), summed: new Set((db.prepare("SELECT name FROM career_nodes WHERE summary IS NOT NULL").all() as Array<{ name: string }>).map((row) => row.name)), dated: new Set((db.prepare("SELECT name FROM career_nodes WHERE valid_from IS NOT NULL").all() as Array<{ name: string }>).map((row) => row.name)) } };
  } finally { db.close(); }
}
const many = (count: Count, kind: string, has: (row: FactRow) => unknown): number => [...count.rows.values()].filter((row) => row.kind === kind && has(row)).length;
const years = (row: FactRow): boolean => Boolean(row.validFrom && row.validTo), summary = (row: FactRow): boolean => Boolean(row.summary);

it.each([[200, 10, false], [1000, 50, false], [200, 10, true], [1000, 50, true]])("of %i talks %i are held, and only what a held one says, or may have brought, goes quiet; written again: %s", (talks, held, again) => {
  const { twin, count } = look(talks, held, again), { count: open } = look(200, 0);
  expect(count.held).toBe(held);
  // Every employer, role and skill is named by many talks, held ones too. None of them loses its years or its level.
  expect([many(count, "employer", years), many(count, "employer", summary), many(count, "role", years), many(count, "role", summary)]).toEqual([12, 12, 16, 16]);
  expect(many(count, "skill", (row) => row.level)).toBe(56);
  // What goes quiet, one by one: a detail that only a held talk gives, and that the owner never said yes to.
  const quiet = [...count.rows.values()].flatMap((row) => [...(row.summary || !count.summed.has(row.name) ? [] : [`${row.name}: summary`]), ...(count.dated.has(row.name) && !years(row) ? [`${row.name}: years`] : [])]);
  const alone = twin.facts.filter((one) => one.onlyHeld), said = alone.filter((one) => one.yes);
  expect(alone.map((one) => one.onlyHeld![0])).toEqual(expect.arrayContaining(["summary", "years"]));
  expect(said.length).toBeGreaterThan(0);
  const sure = alone.filter((one) => !one.yes).map((one) => `${one.name}: ${one.onlyHeld![0]}`);
  expect(quiet).toEqual(expect.arrayContaining(sure));
  // Beside them a few summaries without the owner's yes: those last written together with a held talk, and, where all was
  // written again, those of which the held talk has half of the words, as it tells of another project in the same ones.
  const more = quiet.filter((one) => !sure.includes(one));
  expect(more.filter((one) => !twin.facts.some((fact) => !fact.yes && (again ? fact.kind === "project" : fact.withHeld) && one === `${fact.name}: summary`))).toEqual([]);
  expect(more.length).toBeLessThanOrEqual(4);
  // The two forms of a page leave out the same years and no other.
  expect([...count.dated].filter((name) => !count.placed.has(name)).map((name) => `${name}: years`).sort()).toEqual(quiet.filter((one) => one.endsWith(": years")).sort());
  // Nothing of the timeline is lost that stood there without the held talks.
  expect(many(count, "project", years)).toBeGreaterThanOrEqual(many(open, "project", years));
  expect(count.bars).toBeGreaterThanOrEqual(open.bars);
});

it("Home goes on asking what the open papers alone differ on, with the same choices as where nothing is held", () => {
  const way = (held: number): Map<string, AskedQuestion> => {
    const home = path.join(dir, `asks-${held}`), at = { now: "2031-01-01T00:00:00.000Z" };
    makeCareerTwin(home, 200, held);
    const own = new DatabaseSync(twinDbPath(home));
    setMeta(own, "mode", "own");
    const jobs = own.prepare("SELECT n.kind, n.name, n.valid_from AS since, (SELECT t.name FROM career_edges e JOIN career_nodes t ON t.id = e.to_id WHERE e.from_id = n.id AND t.kind = 'employer') AS firm FROM career_nodes n WHERE n.kind IN ('employer', 'role') ORDER BY n.id").all() as Array<{ kind: "employer" | "role"; name: string; since: string; firm: string | null }>;
    own.close();
    // One more paper for each job, with the year before.
    jobs.forEach(({ kind, name, since, firm }, i) => {
      const from = String(Number(since.slice(0, 4)) - 1), passage = `${name}${firm ? ` at ${firm}` : ""}, since ${from}`, { link } = addDocument(home, { name: `later-${i}.txt`, text: passage }, at);
      suggest(home, { source: link, change: { do: "fact", kind, name, from, ...(firm ? { employer: firm } : {}) }, passage }, at);
    });
    const db = openTwin(home);
    try { return new Map(openQuestions(db, { limit: 100 }).questions.map((q) => [`${q.about.name} ${q.about.at ?? ""}`, q])); } finally { db.close(); }
  };
  const open = way(0), held = way(10), labels = (q: AskedQuestion | undefined) => q && [q.kind, q.question, q.choices.map((one) => one.label)];
  expect(open.size).toBe(28);
  // Each of them is named in held talks too: until now none of these was asked.
  expect([...held.keys()]).toEqual([...open.keys()]);
  for (const [name, q] of held) expect(labels(q), name).toEqual(labels(open.get(name)));
  expect(JSON.stringify([...held.values()])).not.toContain("therapist");
});
