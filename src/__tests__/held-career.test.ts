// How much of a career stays when some of its papers are held (PANT-5088): hiding too much is as wrong as leaking. Two
// imported twins, 10 of 200 and 50 of 1,000 talks held, beside the same career with nothing held. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, expect, it } from "vitest";

import { listFacts, type FactRow } from "../owner.ts";
import { allSpans } from "../spans.ts";
import { makeCareerTwin, type CareerTwin } from "./career-twin.ts";

interface Count { rows: Map<string, FactRow>; bars: number; held: number; /** With years on file, shown or not. */ dated: Set<string> }
let dir: string;
beforeAll(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-career-"))));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function look(talks: number, held: number): { twin: CareerTwin; count: Count } {
  const home = path.join(dir, `twin-${talks}-${held}`), twin = makeCareerTwin(home, talks, held), db = new DatabaseSync(path.join(home, "twin.db"), { readOnly: true });
  try {
    const rows = new Map<string, FactRow>();
    for (let after: string | undefined; ;) {
      const page = listFacts(db, { limit: 200, ...(after ? { after } : {}) });
      for (const row of page.items) rows.set(row.name, row);
      if (!page.next) break;
      after = page.next;
    }
    return { twin, count: { rows, bars: allSpans(db).spans.filter((one) => one.draw !== "none").length, held: (db.prepare("SELECT COUNT(*) AS n FROM held_recordings").get() as { n: number }).n, dated: new Set((db.prepare("SELECT name FROM career_nodes WHERE valid_from IS NOT NULL").all() as Array<{ name: string }>).map((row) => row.name)) } };
  } finally { db.close(); }
}
const many = (count: Count, kind: string, has: (row: FactRow) => unknown): number => [...count.rows.values()].filter((row) => row.kind === kind && has(row)).length;
const years = (row: FactRow): boolean => Boolean(row.validFrom && row.validTo), summary = (row: FactRow): boolean => Boolean(row.summary);

it.each([[200, 10], [1000, 50]])("of %i talks %i are held, and only what a held one alone says goes quiet", (talks, held) => {
  const { twin, count } = look(talks, held), { count: open } = look(200, 0);
  expect(count.held).toBe(held);
  // Every employer, role and skill is named by many talks, held ones too. None of them loses anything.
  expect([many(count, "employer", years), many(count, "employer", summary), many(count, "role", years), many(count, "role", summary)]).toEqual([12, 12, 16, 16]);
  expect([many(count, "skill", summary), many(count, "skill", (row) => row.level)]).toEqual([56, 56]);
  // What goes quiet, one by one: a detail that only a held talk gives, and that the owner never said yes to.
  const quiet = [...count.rows.values()].filter((row) => row.kind === "project").flatMap((row) => [...(row.summary ? [] : [`${row.name}: summary`]), ...(count.dated.has(row.name) && !years(row) ? [`${row.name}: years`] : [])]);
  const alone = twin.facts.filter((one) => one.onlyHeld), said = alone.filter((one) => one.yes);
  expect(alone.map((one) => one.onlyHeld![0])).toEqual(expect.arrayContaining(["summary", "years"]));
  expect(said.length).toBeGreaterThan(0);
  expect(quiet.sort()).toEqual(alone.filter((one) => !one.yes).map((one) => `${one.name}: ${one.onlyHeld![0]}`).sort());
  // Nothing of the timeline is lost that stood there without the held talks.
  expect(many(count, "project", years)).toBeGreaterThanOrEqual(many(open, "project", years));
  expect(count.bars).toBeGreaterThanOrEqual(open.bars);
});
