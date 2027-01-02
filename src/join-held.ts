// What a join filled in from the other fact (join-fill.ts) goes back out while every source of that other fact is held,
// and comes back with it. One step, run at the end of every write (record.ts) and of forgetting, in the same
// transaction: it takes the values out of the row and of the search index, or puts them back. So no reader has to ask
// where a value came from, and none can forget to. The other fact keeps its own row, which is where a value comes from
// again; a join keeps no word of it.
import type { DatabaseSync } from "node:sqlite";

import { attachChoices } from "./choices.ts";
import { papersChosen, papersKept, suggestionOf } from "./date-choice.ts";
import { evidenceHolds, evidenceSetAside, heldOnRecord, type EvidenceHolds, type EvidencePiece } from "./evidence-held.ts";
import { datesOfRow, severalEmployers } from "./graph/store.ts";
import { attributesShown } from "./held-names.ts";
import { type FillEntry, keyPrint, lastPiece, SINCE, VERSION, valuePrint } from "./join-fill.ts";
import { FILL_COLUMNS, originalPieces } from "./joined.ts";
import type { Change } from "./record.ts";
import { type Holds, sourceHolds } from "./recording-hold.ts";
import { infoOf, printsOf } from "./sides.ts";
import { fromGigradar, statesFor } from "./state.ts";
import { firstDay, lastDay, normalizedDates } from "./suggestion-identity.ts";

type DatesEntry = { t: "dates"; id: number; f: 0 | 1; to: 0 | 1; at: string; y?: number };
type Entry = FillEntry | DatesEntry;
interface Join { id: number; keep: number; drop: number; at: string; moved: Array<Entry | { t: string; id?: number; was?: number }>; changed?: boolean }
type Row = Record<string, string | number | null> & { id: number };
/** One value of a fact or of a version: a column, or `.` and the name of an attribute. */
interface Cell { version: boolean; id: number; key: string }
type Said = { what: string; undo: string | null; id: number };

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const isEmpty = (key: string, value: unknown): boolean => value === null || value === undefined || (key === "evidence_refs" && value === "[]");
const parse = (raw: unknown): Record<string, unknown> => JSON.parse(String(raw ?? "{}")) as Record<string, unknown>;
/** Since when is one value, with the owner's words for it. */
const part = (attributes: Record<string, unknown>, key: string): unknown => {
  if (key !== "since") return attributes[key];
  return isEmpty(key, attributes.since) ? null : Object.fromEntries(SINCE.flatMap((one) => (isEmpty(one, attributes[one]) ? [] : [[one, attributes[one]]])));
};
/** The mark for work is the owner's own word (own-marks.ts), whatever source the fact has. */
const OWNERS_MARK = "life";

/** Forgetting takes the same values out, for good: of facts and versions that go, and not what a yes says that goes too. */
export interface Going { nodes: ReadonlySet<number>; versions: ReadonlySet<number>; /** What a suggestion says once the source is gone; null when it goes. */ says(suggestion: number, what: string): string | null; /** The papers it still has then. */ papers(suggestion: number, sources: string | null): string | null }

const NODE_CELLS = [...FILL_COLUMNS, "valid_from", "valid_to"];

/** Whether a join that stands took anything from the other fact. */
export const anyFill = (db: DatabaseSync): boolean =>
  hasTable(db, "joins") && !!db.prepare(`SELECT 1 FROM joins WHERE undone_at IS NULL AND (instr(moved, '"t":"fill"') OR instr(moved, '"t":"dates"')) LIMIT 1`).get();

export function settleFills(db: DatabaseSync, going?: Going): void {
  // Nearly every write ends here: no join filled anything.
  if (!anyFill(db)) return;
  const joins = (db.prepare("SELECT id, keep_id, drop_id, moved, joined_at FROM joins WHERE undone_at IS NULL ORDER BY id").all() as Array<{ id: number; keep_id: number; drop_id: number; moved: string; joined_at: string }>)
    .map((row): Join => ({ id: Number(row.id), keep: Number(row.keep_id), drop: Number(row.drop_id), at: row.joined_at, moved: JSON.parse(row.moved) as Join["moved"] }));
  const into = new Map<number, Join[]>();
  for (const join of joins) into.set(join.keep, [...(into.get(join.keep) ?? []), join]);
  const fillsOf = (join: Join) => join.moved.filter((entry): entry is FillEntry => entry.t === "fill"), datesOfJoin = (join: Join) => join.moved.filter((entry): entry is DatesEntry => entry.t === "dates");

  const rowOne = { fact: db.prepare("SELECT * FROM career_nodes WHERE id = ?"), version: db.prepare("SELECT * FROM career_skill_versions WHERE id = ?") };
  const rows = new Map<string, Row | null>();
  const rowOf = (version: boolean, id: number): Row | null => {
    const at = `${version ? "v" : "n"}${id}`;
    if (!rows.has(at)) rows.set(at, (rowOne[version ? "version" : "fact"].get(id) as Row | undefined) ?? null);
    return rows.get(at)!;
  };

  // What is held, by the same rule as a whole fact (`factHidden`): of the pieces the fact had of its own.
  const holds: Holds = sourceHolds(db), evHolds = evidenceHolds(db, holds), aside = evidenceSetAside(db), states = statesFor(db, holds), piecesOf = originalPieces(db, joins);
  const keptBack = (pieces: readonly EvidencePiece[]): boolean => allHeld(pieces, evHolds, aside);
  const away = new Map<string, boolean>();
  const isAway = (cell: Cell, fact: number): boolean => {
    const at = `${cell.version ? "v" : "n"}${cell.id}`, known = away.get(at);
    if (known !== undefined) return known;
    const pieces = piecesOf(cell.version ? "version" : "fact", cell.id);
    const answer = cell.version
      ? going?.versions.has(cell.id) === true || (pieces.length ? keptBack(pieces) : isAway({ version: false, id: fact, key: "" }, fact))
      : going?.nodes.has(cell.id) === true || (rowOf(false, cell.id)?.confirmation_state !== "owner_confirmed" && keptBack(pieces));
    away.set(at, answer);
    return answer;
  };

  const several = severalEmployers(db), cleaned = new Map<number, Record<string, unknown>>();
  const given = (id: number): Record<string, unknown> => {
    if (!cleaned.has(id)) { const row = rowOf(false, id)!; cleaned.set(id, attributesShown(db, String(row.name), parse(row.attributes), states, holds)); }
    return cleaned.get(id)!;
  };
  /** What a fact says there by itself: as it stands in its row, and as a join would take it. */
  const valuesAt = (cell: Cell): unknown[] => {
    const row = rowOf(cell.version, cell.id);
    if (!row) return [];
    if (!cell.version && cell.key.startsWith(".")) return [part(parse(row.attributes), cell.key.slice(1)), part(given(cell.id), cell.key.slice(1))];
    if (!cell.version && cell.key.startsWith("valid_")) return [datesOfRow(row as never, several)[cell.key === "valid_from" ? "from" : "to"]];
    return [row[cell.key]];
  };

  // The joins a value of this cell can have come through.
  const ownersOf = new Map<number, Set<number>>();
  for (const join of joins) for (const entry of join.moved) if (entry.t === "ver") ownersOf.set(Number(entry.id), (ownersOf.get(Number(entry.id)) ?? new Set()).add(Number((entry as { was: number }).was)));
  const sameVersion = db.prepare("SELECT id FROM career_skill_versions WHERE skill_id = ? AND version = ?");
  interface Step { join: Join; entry: Entry | null; from: Cell | null }
  const entryFor = (join: Join, cell: Cell): Entry | null => {
    if (cell.version) return fillsOf(join).find((entry) => entry.v.some(([id, , columns]) => Number(id) === cell.id && columns.some((one) => VERSION[one] === cell.key))) ?? null;
    if (cell.key.startsWith("valid_")) return datesOfJoin(join).find((entry) => (cell.key === "valid_from" ? entry.f : entry.to) === 1) ?? null;
    return fillsOf(join).find((entry) => (cell.key.startsWith(".") ? entry.k.some(([print]) => print === keyPrint(cell.key.slice(1))) : entry.c.some((one) => FILL_COLUMNS[one] === cell.key))) ?? null;
  };
  const stepsInto = (cell: Cell): Step[] => {
    if (!cell.version) return (into.get(cell.id) ?? []).map((join) => ({ join, entry: entryFor(join, cell), from: { ...cell, id: join.drop } }));
    const row = rowOf(true, cell.id);
    if (!row) return [];
    return [...(ownersOf.get(cell.id) ?? []), Number(row.skill_id)].flatMap((owner) => into.get(owner) ?? []).map((join) => {
      const other = sameVersion.get(join.drop, row.version as string) as { id: number } | undefined;
      return { join, entry: entryFor(join, cell), from: other ? { ...cell, id: Number(other.id) } : null };
    });
  };

  // What the owner said of the fact itself: words in a suggestion they said yes to, or their yes to the fact as it stood.
  const yeses = hasTable(db, "suggestions") ? db.prepare("SELECT id, what, undo FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ?") : null;
  const level = hasTable(db, "owner_yes") ? db.prepare("SELECT fluency_tier FROM owner_yes WHERE node_id = ?") : null;
  const asItStands = db.prepare("SELECT 1 FROM career_evidence WHERE target = ? AND source_kind = 'owner' AND source = ? AND id > ? AND created_at >= ? LIMIT 1"); // A join from before `y` was kept goes by its date.
  const FIELD: Record<string, string> = { summary: "summary", valid_from: "from", valid_to: "to", ".issuer": "issuer", ".credentialId": "credentialId" };
  // The dates they picked on a card (card-questions.ts): of a suggestion, of this fact as it stood then, or of one joined into it.
  const picks = hasTable(db, "question_answers") ? db.prepare("SELECT answer, undo FROM question_answers WHERE kind = 'dates' AND state = 'answered' AND about = ?") : null;
  const saidBy = db.prepare("SELECT what, sources FROM suggestions WHERE id = ?");
  const picked = (cell: Cell, value: unknown): boolean => ((picks?.all(`node:${cell.id}`) ?? []) as Array<{ answer: string; undo: string | null }>).some(({ answer, undo }) => {
    const end = cell.key === "valid_from" ? "from" : "to", kept = undo ? (parse(undo) as { ends?: string[]; prevFrom?: string | null; prevTo?: string | null; afterPrint?: string; gave?: { from?: number[]; to?: number[] } }) : null;
    // Only for the end the card asked about: of the other one they were told nothing.
    if (!kept?.ends?.includes(end)) return false;
    const of = suggestionOf(answer);
    if (of) {
      const row = saidBy.get(of.id) as { what: string; sources: string | null } | undefined, now = !row ? null : going ? going.says(of.id, row.what) : row.what;
      if (!row || now === null) return false;
      const { own, papers } = papersKept(now, going ? going.papers(of.id, row.sources) : row.sources);
      return papersChosen(answer, own, papers).some((paper) => same(paper[end], value));
    }
    if (going || !answer.startsWith("node:")) return false;
    const id = Number(answer.slice(5));
    if (id !== cell.id) return valuesAt({ ...cell, id }).some((one) => same(one, value));
    // What stood there is kept for taking the answer back. Forgetting another paper can have taken that away: then it is what the fact it came from says.
    return kept.afterPrint !== undefined ? same(kept[end === "from" ? "prevFrom" : "prevTo"], value) : (kept.gave?.[end] ?? []).some((from) => valuesAt({ ...cell, id: from }).some((one) => same(one, value)));
  });
  const saidOf = (cell: Cell, value: unknown): boolean => {
    if (cell.version) return false;
    if (cell.key.startsWith("valid_") && !isEmpty(cell.key, value) && picked(cell, value)) return true;
    if (cell.key === "fluency_tier") return (level?.get(cell.id) as { fluency_tier: string | null } | undefined)?.fluency_tier === value;
    const field = FIELD[cell.key];
    if (field && (yeses?.all(cell.id) as Said[] | undefined)?.some(({ id, what, undo }) => {
      const now = going ? going.says(Number(id), what) : what;
      return now !== null && [now, ...(going ? [] : [JSON.stringify((parse(undo) as { change?: unknown }).change ?? {})])].some((one) => same(parse(one)[field], value));
    })) return true;
    // That yes is to what the fact says now: a value that has gone out since was not before them.
    return !going && valuesAt(cell).some((one) => same(one, value)) && stepsInto(cell).some(({ join, entry }) => entry !== null && asItStands.get(`node:${cell.id}`, `sosia:fact/${cell.id}`, entry.y ?? 0, entry.y === undefined ? join.at : "") !== undefined);
  };
  const others = (steps: Step[], value: unknown, seen: ReadonlySet<string>): boolean => steps.some(({ join, from }) => from !== null && gives(from, join.drop, value, seen));
  /** Whether this fact, or one joined into it, says the same and is not held. */
  const gives = (cell: Cell, fact: number, value: unknown, seen: ReadonlySet<string> = new Set()): boolean => {
    const at = JSON.stringify(cell);
    if (seen.has(at)) return false;
    const steps = stepsInto(cell), been = new Set([...seen, at]), own = steps.some((step) => step.entry) ? saidOf(cell, value) : valuesAt(cell).some((one) => same(one, value));
    return (own && !isAway(cell, fact)) || others(steps, value, been);
  };
  /** Where a filled value first stood: the other fact, or the one that one had it from. `goes`: that one, or one it came through, is being forgotten. */
  const sourcesOf = (cell: Cell, seen: ReadonlySet<string> = new Set()): Array<{ cell: Cell; fact: number; goes: boolean }> => {
    const at = JSON.stringify(cell);
    if (seen.has(at)) return [];
    return stepsInto(cell).flatMap(({ join, entry, from }) => {
      if (!entry || !from) return [];
      const before = sourcesOf(from, new Set([...seen, at])), goes = going !== undefined && (going.nodes.has(join.drop) || (from.version && going.versions.has(from.id)));
      return before.length ? before.map((one) => ({ ...one, goes: one.goes || goes })) : [{ cell: from, fact: join.drop, goes }];
    });
  };

  /** What this cell should say now, or undefined when it stays as it is. */
  const wanted = (cell: Cell, current: unknown): unknown => {
    const sources = sourcesOf(cell), prints = stepsInto(cell).flatMap(({ entry }) => (entry?.t === "fill" ? entry.k.flatMap(([print, , value]) => (print === keyPrint(cell.key.slice(1)) && value ? [value] : [])) : []));
    if (!isEmpty(cell.key, current)) {
      const gave = sources.filter((one) => valuesAt(one.cell).some((value) => same(value, current)));
      const filled = gave.length > 0 || prints.includes(valuePrint(current));
      // Forgetting takes out what it takes away, and no more: one that gave it stays, or none that goes did. What is held is settled at the end of the write.
      if (going && (gave.length ? gave.some((one) => !one.goes) : !sources.some((one) => one.goes))) return undefined;
      if (!filled || saidOf(cell, current) || others(stepsInto(cell), current, new Set())) return undefined;
    }
    for (const one of sources) {
      const value = valuesAt(one.cell).at(-1);
      if (isEmpty(cell.key, value)) continue;
      if (!isAway(one.cell, one.fact) || (isEmpty(cell.key, current) && (saidOf(cell, value) || others(stepsInto(cell), value, new Set())))) return value;
    }
    return isEmpty(cell.key, current) ? undefined : null;
  };

  for (const keep of into.keys()) {
    const row = rowOf(false, keep), filling = into.get(keep)!.filter((join) => join.moved.some((entry) => entry.t === "fill" || entry.t === "dates"));
    if (!row || !filling.length) continue;
    const set: Record<string, string | number | null> = {}, attributes = parse(row.attributes), before = infoOf(db, `sosia:fact/${keep}`, false)!;
    for (const key of NODE_CELLS) {
      const cell = { version: false, id: keep, key };
      if (!filling.some((join) => entryFor(join, cell))) continue;
      const value = wanted(cell, row[key]);
      if (value !== undefined) set[key] = value === null && key === "evidence_refs" ? "[]" : (value as string | number | null);
    }
    // A day that would run backwards now, since the other end was said meanwhile, stays out.
    const from = (set.valid_from ?? row.valid_from) as string | null, to = (set.valid_to ?? row.valid_to) as string | null;
    if (from && to && (set.valid_from || set.valid_to) && firstDay(from) > lastDay(to)) for (const key of ["valid_from", "valid_to"]) if (set[key]) delete set[key];
    const filled = new Map<string, 0 | 1>();
    for (const join of filling) for (const entry of fillsOf(join)) for (const [print, empty] of entry.k) if (!filled.has(print)) filled.set(print, empty);
    const names = new Set<string>();
    if (filled.size) for (const join of filling) for (const entry of fillsOf(join)) for (const [print] of entry.k) {
      const name = [attributes, ...allDrops(into, keep).flatMap((id) => { const other = rowOf(false, id); return other ? [parse(other.attributes)] : []; })].flatMap((one) => Object.keys(one)).find((one) => keyPrint(one) === print);
      if (name && name !== OWNERS_MARK) names.add(SINCE.includes(name) ? "since" : name);
    }
    let touched = false;
    const back = new Set<string>();
    for (const name of names) {
      const value = wanted({ version: false, id: keep, key: `.${name}` }, part(attributes, name));
      if (value === undefined) continue;
      touched = true;
      if (value !== null) back.add(`.${name}`);
      for (const one of name === "since" ? SINCE : [name]) {
        const now = value === null ? undefined : name === "since" ? (value as Record<string, unknown>)[one] : value;
        if (now !== undefined) attributes[one] = now;
        else if (filled.get(keyPrint(one)) === 1) attributes[one] = null;
        else if (filled.has(keyPrint(one))) delete attributes[one];
      }
      if (value !== null) for (const join of filling) for (const entry of fillsOf(join)) for (const one of entry.k) if (one[0] === keyPrint(name) && one[2]) { one[2] = valuePrint(value); join.changed = true; }
    }
    if (touched) set.attributes = JSON.stringify(attributes);
    const keys = Object.keys(set);
    if (!keys.length) continue;
    // When the fact was last changed stays as it was: nobody changed it, and undoing the join asks for that.
    db.prepare(`UPDATE career_nodes SET ${keys.map((key) => `${key} = ?`).join(", ")} WHERE id = ?`).run(...keys.map((key) => set[key]!), keep);
    rows.delete(`n${keep}`);
    if (hasTable(db, "find_index")) db.prepare("UPDATE find_index SET text = (SELECT name || ' ' || COALESCE(summary, '') || CASE WHEN kind = 'certification' THEN ' certificate certificates ' || COALESCE(json_extract(attributes, '$.issuer'), '') ELSE '' END FROM career_nodes WHERE id = ?) WHERE link = ?").run(keep, `sosia:fact/${keep}`);
    if (going) continue;
    for (const key of keys) if (key !== "attributes" && !isEmpty(key, set[key])) back.add(key);
    // A yes to the whole fact counts from now on only when it is given with these values on the screen. What another join filled in stood there all along.
    if (back.size) {
      const last = lastPiece(db);
      for (const key of back) for (const join of filling) { const entry = entryFor(join, { version: false, id: keep, key }); if (entry) { entry.y = last; join.changed = true; } }
    }
    if ("summary" in set && (set.summary === null || row.summary === null)) followChoices(db, keep, filling, before.print);
  }
  for (const join of joins) for (const entry of fillsOf(join)) for (const [id, , columns] of entry.v) for (const at of columns) {
    const key = VERSION[at]!, row = rowOf(true, id), value = row && wanted({ version: true, id, key }, row[key]);
    if (!row || value === undefined) continue;
    db.prepare(`UPDATE career_skill_versions SET ${key} = ? WHERE id = ?`).run(value as string | null, id);
    rows.delete(`v${id}`);
  }
  const keepMoved = db.prepare("UPDATE joins SET moved = ? WHERE id = ?");
  for (const join of joins) if (join.changed) keepMoved.run(JSON.stringify(join.moved), join.id);
}

const allHeld = (pieces: readonly EvidencePiece[], holds: EvidenceHolds, aside: ReadonlySet<number>): boolean => pieces.some((one) => heldOnRecord(holds, one)) && pieces.every((one) => heldOnRecord(holds, one) || aside.has(Number(one.id)));

/**
 * The facts joined into another one that are known only from what is held. Their pieces hang on the kept one, so their
 * own row has nothing to go by: a list that shows withdrawn facts too asks here.
 */
export function heldDrops(db: DatabaseSync, holds: Holds = sourceHolds(db)): Set<number> {
  if (!hasTable(db, "joins")) return new Set();
  const drops = db.prepare("SELECT DISTINCT n.id FROM joins j JOIN career_nodes n ON n.id = j.drop_id WHERE j.undone_at IS NULL AND n.confirmation_state <> 'owner_confirmed'").all() as Array<{ id: number }>;
  if (!drops.length) return new Set();
  const evHolds = evidenceHolds(db, holds), aside = evidenceSetAside(db), piecesOf = originalPieces(db);
  return new Set(drops.map((row) => Number(row.id)).filter((id) => allHeld(piecesOf("fact", id), evHolds, aside)));
}

/** Every fact joined into this one, through others too. */
function allDrops(into: ReadonlyMap<number, Join[]>, keep: number): number[] {
  const found = new Set<number>(), walk = (id: number): void => { for (const { drop } of into.get(id) ?? []) if (!found.has(drop)) { found.add(drop); walk(drop); } };
  walk(keep);
  return [...found];
}

/**
 * What the owner chose for the fact, who may see it and on which side, is kept with a print of its words. Words that go
 * out and come back are no reason to ask again, so what fitted them follows. A choice made while they were out is of the
 * fewer words: it does not cover what comes back, and waits for another look as after any change.
 */
function followChoices(db: DatabaseSync, id: number, joins: readonly Join[], was: string): void {
  if (!attachChoices(db)) return;
  const link = `sosia:fact/${id}`, now = infoOf(db, link, fromGigradar(db))!.print, had = printsOf(was), gets = printsOf(now);
  const entries = joins.flatMap((join) => join.moved.flatMap((one) => (one.t === "fill" && (one as FillEntry).c.includes(FILL_COLUMNS.indexOf("summary")) ? [{ join, entry: one as FillEntry }] : [])));
  const kept = entries.find(({ entry }) => entry.out) ?? entries.at(-1);
  if (!kept) return;
  const out = kept.entry.out, rows: string[] = [];
  // Only the very words that went out bring the choices back.
  if (!out || out.was === now)   for (const [table, said] of [["piece_seen", "set_at"], ["piece_sides", "set_at"], ["crossings", "said_at"], ["client_names", "said_at"]] as const) {
    for (const row of db.prepare(`SELECT rowid AS id, print, ${said} AS at FROM choices.${table} WHERE link = ?`).all(link) as Array<{ id: number; print: string; at: string }>) {
      const at = had.indexOf(row.print), code = `${table}:${row.id}:${row.at}`;
      if (at < 0 || (out && !out.rows.includes(code))) continue;
      db.prepare(`UPDATE choices.${table} SET print = ? WHERE rowid = ?`).run(gets[at]!, row.id);
      rows.push(code);
    }
  }
  if (out) delete kept.entry.out;
  else kept.entry.out = { was, rows };
  kept.join.changed = true;
}

