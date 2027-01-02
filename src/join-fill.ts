// "One" loses nothing (same-name.ts): the fact that stays gets what it lacks from the other, and the question says before
// the answer what it gets, and what the other one says differently. Every column and attribute is gone through; none is
// named to be kept, only the few that are no value of the fact are named to be left.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { evidenceHolds } from "./evidence-held.ts";
import { lifeOf } from "./graph/life.ts";
import { listCareerFacets, type FluencyTier } from "./graph/index.ts";
import { attributesShown, versionsShown } from "./held-names.ts";
import { facetsShown } from "./held.ts";
import { FILL_COLUMNS as COLUMNS } from "./joined.ts"; // What says something of a fact. Its dates are filled by the join itself; the rest is its identity and its own history.
import { narrowerLife } from "./own-marks.ts";
import type { Holds } from "./recording-hold.ts";
import type { statesFor } from "./state.ts";
import { levelOf } from "./twin.ts";

/** One value, for the question: `what` is the name of a column, an attribute or a facet, and the window has the words for it. */
export interface Told { what: string; value: string }

const EMPTY = (column: string, value: unknown): boolean => value === null || value === undefined || (column === "evidence_refs" && value === "[]");
/** `start` and `end` are dates as an older import wrote them, and `autoMadeEmployer` says who made the row. */
const NO_VALUE = new Set(["start", "end", "autoMadeEmployer"]);
/** What the owner said about since when, and the year read from it, are one value. */
const SINCE = ["since", "sinceOwn", "sinceWords"];
const VERSION = ["start", "end", "note"] as const;

type NodeRow = Record<(typeof COLUMNS)[number] | "name" | "attributes", string | null> & { id: number };
type VersionRow = Record<(typeof VERSION)[number], string | null> & { id: number; version: string; updated_at: string; evidence: Array<{ id: number; source: string }> };

/** What a join filled, without a word of it: column numbers, one-way prints of attribute names (1: it was there and empty), and version columns. */
export type FillEntry = { t: "fill"; id: number; c: number[]; k: Array<[print: string, empty: 0 | 1]>; v: Array<[id: number, at: string, columns: number[]]>; at: string };

const keyPrint = (key: string): string => createHash("sha256").update(key).digest("hex").slice(0, 16);
const parse = (raw: string | null): Record<string, unknown> => JSON.parse(raw ?? "{}") as Record<string, unknown>;
const words = (value: unknown): string =>
  Array.isArray(value) ? value.map(words).join(", ") : value !== null && typeof value === "object" ? Object.entries(value).map(([key, one]) => `${key}: ${words(one)}`).join(", ") : String(value);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

interface Fill { columns: number[]; attributes: Record<string, unknown>; versions: Array<{ id: number; at: string; set: Partial<Record<(typeof VERSION)[number], string>> }>; takes: Told[]; differs: Told[] }
export interface FillContext { states: ReturnType<typeof statesFor>; holds: Holds }

function fillOf(db: DatabaseSync, keepId: number, dropId: number, { states, holds }: FillContext): { fill: Fill; keep: NodeRow; drop: NodeRow } {
  const rowOf = (id: number): NodeRow => db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(id) as NodeRow;
  const keep = rowOf(keepId), drop = rowOf(dropId), fill: Fill = { columns: [], attributes: {}, versions: [], takes: [], differs: [] };
  for (const [at, column] of COLUMNS.entries()) {
    if (EMPTY(column, drop[column]) || same(keep[column], drop[column])) continue;
    const value = column === "fluency_tier" ? (levelOf(drop.fluency_tier as FluencyTier) ?? drop.fluency_tier!) : column === "evidence_refs" ? words(JSON.parse(drop.evidence_refs!)) : String(drop[column]);
    if (EMPTY(column, keep[column])) fill.columns.push(at);
    (EMPTY(column, keep[column]) ? fill.takes : fill.differs).push({ what: column === "fluency_tier" ? "level" : column, value });
  }
  const has = parse(keep.attributes), gives = attributesShown(db, drop.name!, parse(drop.attributes), states, holds), empty = (value: unknown): boolean => value === null || value === undefined;
  for (const [key, value] of Object.entries(gives)) {
    if (NO_VALUE.has(key) || empty(value) || (SINCE.includes(key) && (key !== "since" || !empty(has.since))) || same(has[key], value)) {
      if (key === "since" && !empty(has.since) && !same(has.since, value)) fill.differs.push({ what: key, value: words(gives.sinceWords ?? value) });
      continue;
    }
    const lacks = empty(has[key]);
    if (lacks) for (const one of key === "since" ? SINCE : [key]) if (!empty(gives[one])) fill.attributes[one] = gives[one];
    // An id names another fact, and its name is beside it.
    if (/Ids?$/.test(key) && typeof value === "number") continue;
    const narrower = key === "life" && narrowerLife(lifeOf(has), [lifeOf(gives)]) !== null;
    (lacks || narrower ? fill.takes : fill.differs).push({ what: key, value: words(key === "since" ? (gives.sinceWords ?? value) : value) });
  }
  const versions = (id: number): VersionRow[] => versionsShown(db, (db.prepare("SELECT * FROM career_skill_versions WHERE skill_id = ? ORDER BY id").all(id) as unknown as VersionRow[]).map((row) => ({ ...row, evidence: db.prepare("SELECT id, source FROM career_evidence WHERE target = ?").all(`version:${row.id}`) as Array<{ id: number; source: string }> })), evidenceHolds(db, holds));
  const mine = new Map(versions(keepId).map((row) => [row.version, row]));
  for (const theirs of versions(dropId)) {
    const own = mine.get(theirs.version), set: Fill["versions"][number]["set"] = {};
    if (!own) continue;
    for (const column of VERSION) {
      if (theirs[column] === null || own[column] === theirs[column]) continue;
      if (own[column] === null) set[column] = theirs[column]!;
      (own[column] === null ? fill.takes : fill.differs).push({ what: `version ${column}`, value: `${theirs.version}: ${theirs[column]}` });
    }
    if (Object.keys(set).length) fill.versions.push({ id: Number(own.id), at: own.updated_at, set });
  }
  // A facet the kept fact lacks moves over as it is.
  const facets = (id: number) => facetsShown(db, id, listCareerFacets(id, { db }), holds).filter((facet) => facet.value !== null);
  const said = new Map(facets(keepId).map((facet) => [facet.facet, facet.value]));
  for (const { facet, value } of facets(dropId)) if (said.has(facet) && said.get(facet) !== value) fill.differs.push({ what: facet, value: value! });
  return { fill, keep, drop };
}

/** For the question: what the kept fact gets, and what the other one says differently, which is not taken. */
export function tellFill(db: DatabaseSync, keepId: number, dropId: number, context: FillContext): { takes: Told[]; differs: Told[] } {
  const { takes, differs } = fillOf(db, keepId, dropId, context).fill;
  return { takes, differs };
}

/** Fills the kept fact. The level comes as the fact's own, without the owner's yes: `owner_yes` is not touched. Null when it lacked nothing. */
export function fillFrom(db: DatabaseSync, keepId: number, dropId: number, context: FillContext, was: string, now: string): FillEntry | null {
  const { fill, keep, drop } = fillOf(db, keepId, dropId, context), keys = Object.keys(fill.attributes), has = parse(keep.attributes);
  if (!fill.columns.length && !keys.length && !fill.versions.length) return null;
  for (const at of fill.columns) db.prepare(`UPDATE career_nodes SET ${COLUMNS[at]} = ? WHERE id = ?`).run(drop[COLUMNS[at]!], keepId);
  db.prepare("UPDATE career_nodes SET attributes = ?, updated_at = ? WHERE id = ?").run(JSON.stringify({ ...has, ...fill.attributes }), now, keepId);
  for (const { id, set } of fill.versions) for (const [column, value] of Object.entries(set)) db.prepare(`UPDATE career_skill_versions SET ${column} = ?, updated_at = ? WHERE id = ?`).run(value, now, id);
  return {
    t: "fill", id: keepId, c: fill.columns, k: keys.map((key) => [keyPrint(key), key in has ? 1 : 0]),
    v: fill.versions.map(({ id, at, set }) => [id, at, Object.keys(set).map((column) => VERSION.indexOf(column as (typeof VERSION)[number]))]), at: was,
  };
}

/** Takes out what a join filled. `of`: only what still is the value of that fact, for when its source is forgotten: what the owner wrote since stays. */
export function emptyAgain(db: DatabaseSync, entry: FillEntry, of?: number): void {
  const rowOf = (id: number) => db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(id) as NodeRow, row = rowOf(entry.id), from = of === undefined ? null : rowOf(of);
  for (const at of entry.c) if (!from || row[COLUMNS[at]!] === from[COLUMNS[at]!]) db.prepare(`UPDATE career_nodes SET ${COLUMNS[at]} = ? WHERE id = ?`).run(COLUMNS[at] === "evidence_refs" ? "[]" : null, entry.id);
  const filled = new Map(entry.k), gave = from && parse(from.attributes);
  const left = Object.entries(parse(row.attributes)).flatMap(([key, value]): Array<[string, unknown]> => {
    const empty = gave && !same(gave[key], value) ? undefined : filled.get(keyPrint(key));
    return empty === undefined ? [[key, value]] : empty ? [[key, null]] : [];
  });
  db.prepare("UPDATE career_nodes SET attributes = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(Object.fromEntries(left)), entry.at, entry.id);
  for (const [id, at, columns] of entry.v) {
    for (const column of columns.map((one) => VERSION[one])) db.prepare(`UPDATE career_skill_versions AS own SET ${column} = NULL WHERE id = ?${from ? ` AND EXISTS (SELECT 1 FROM career_skill_versions WHERE skill_id = ${from.id} AND version = own.version AND ${column} = own.${column})` : ""}`).run(id);
    db.prepare("UPDATE career_skill_versions SET updated_at = ? WHERE id = ?").run(at, id);
  }
}
