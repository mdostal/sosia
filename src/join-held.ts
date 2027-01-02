// What a join filled in from the other fact (join-fill.ts) goes back out while every source of that other fact is held,
// and comes back with it. One step, run at the end of every write (record.ts) and of forgetting, in the same
// transaction: it takes the values out of the row and of the search index, or puts them back. So no reader has to ask
// where a value came from, and none can forget to. The other fact keeps its own row, which is where a value comes from
// again; a join keeps no word of it.
import type { DatabaseSync } from "node:sqlite";

import { attachChoices } from "./choices.ts";
import type { ChoiceSaid } from "./date-choice.ts";
import { ownerCovers } from "./certificate-shown.ts";
import { evidenceHolds, evidenceSetAside, heldOnRecord, type EvidenceHolds, type EvidencePiece } from "./evidence-held.ts";
import { datesOfRow, severalEmployers } from "./graph/store.ts";
import { attributesShown } from "./held-names.ts";
import { type FillEntry, keyPrint, lastPiece, SINCE, type Stood, VERSION, valuePrint } from "./join-fill.ts";
import { FILL_COLUMNS, originalPieces } from "./joined.ts";
import type { Change } from "./record.ts";
import { GIVEN_CELLS, type Settled } from "./forget-given.ts";
import { type Holds, sourceHolds } from "./recording-hold.ts";
import { infoOf, printsOf } from "./sides.ts";
import { fromGigradar, statesFor } from "./state.ts";
import { firstDay, lastDay } from "./suggestion-identity.ts";

type DatesEntry = { t: "dates"; id: number; f: 0 | 1; to: 0 | 1; at: string; y?: number; over?: 1; stood?: Stood[] };
type Entry = FillEntry | DatesEntry;
interface Join { id: number; keep: number; drop: number; at: string; moved: Array<Entry | { t: string; id?: number; was?: number }>; changed?: boolean }
type Row = Record<string, string | number | null> & { id: number };
/** One value of a fact or of a version: a column, or `.` and the name of an attribute. */
interface Cell { version: boolean; id: number; key: string }
type Said = { what: string; undo: string | null; id: number; decided_at: string | null };

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
/** A list or an object is filled without the names that are held then, so it can be a part of what the other fact says now. */
const within = (part: unknown, whole: unknown): boolean =>
  same(part, whole) ||
  (Array.isArray(part) && Array.isArray(whole) && part.length > 0 && part.every((one) => whole.some((other) => within(one, other)))) ||
  (isObject(part) && isObject(whole) && Object.keys(part).length > 0 && Object.entries(part).every(([key, one]) => within(one, whole[key])));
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
export interface Going { nodes: ReadonlySet<number>; versions: ReadonlySet<number>; /** What a suggestion says once the source is gone; null when it goes. */ says(suggestion: number, what: string): string | null; /** Whether a paper of it that stays gives the dates of that choice on a card. */ gives(suggestion: number, choice: string): boolean; /** A join is taken back and nothing is forgotten: a yes to the whole fact goes on counting. */ undo?: true; /** Values of facts that stay (`<fact>:<cell>`) that nobody gives any more but, maybe, a fact joined into it (forget-given.ts). */ own?: ReadonlyMap<string, string> }

const NODE_CELLS = [...FILL_COLUMNS, "valid_from", "valid_to"];

/** Whether a join that stands took anything from the other fact. */
export const anyFill = (db: DatabaseSync): boolean =>
  hasTable(db, "joins") && !!db.prepare(`SELECT 1 FROM joins WHERE undone_at IS NULL AND (instr(moved, '"t":"fill"') OR instr(moved, '"t":"dates"')) LIMIT 1`).get();

/**
 * Before a join is taken back: what came over to it from a forgotten one goes as if its fact went, so it stays where
 * the owner says it or another joined fact gives it.
 */
export function giveUpFills(db: DatabaseSync, drop: number): void {
  const versions = db.prepare("SELECT id FROM career_skill_versions WHERE skill_id = ?").all(drop) as Array<{ id: number }>;
  settleFills(db, { nodes: new Set([drop]), versions: new Set(versions.map((one) => Number(one.id))), says: (_, what) => what, gives: () => true, undo: true });
}

export function settleFills(db: DatabaseSync, going?: Going): Settled {
  const lost = new Set(going?.own?.keys()), keeps = new Map<string, unknown>(), settled = { lost, kept: keeps };
  // Nearly every write ends here: no join filled anything.
  if (!anyFill(db) && !(lost.size && hasTable(db, "joins"))) return settled;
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
  const isLost = (cell: Cell): boolean => !cell.version && lost.has(`${cell.id}:${cell.key}`);
  const isAway = (cell: Cell, fact: number): boolean => {
    if (isLost(cell)) return true;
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

  /** What goes for good: a word of the owner's can go with it. Nothing does when a join is taken back. */
  const forgetting = going?.undo ? undefined : going;

  // What the owner said of the fact itself: words in a suggestion they said yes to, or their yes to the fact as it stood.
  const yeses = hasTable(db, "suggestions") ? db.prepare("SELECT id, what, undo, decided_at FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ?") : null;
  const level = hasTable(db, "owner_yes") ? db.prepare("SELECT fluency_tier FROM owner_yes WHERE node_id = ?") : null;
  const asItStands = db.prepare("SELECT 1 FROM career_evidence WHERE target = ? AND source_kind = 'owner' AND source = ? AND id > ? AND created_at >= ? LIMIT 1"); // A join from before `y` was kept goes by its date.
  const FIELD: Record<string, string> = { summary: "summary", valid_from: "from", valid_to: "to", ".issuer": "issuer", ".credentialId": "credentialId" };
  // The dates they picked on a card (card-questions.ts). Their word as long as somebody who gave that date is not forgotten, held or not.
  const picks = hasTable(db, "question_answers") ? db.prepare("SELECT answer, undo FROM question_answers WHERE kind = 'dates' AND state = 'answered' AND about = ? AND undo IS NOT NULL") : null;
  /** Whether a fact that stays says it once the paper is gone: its own, or from one joined into it that stays too. */
  const stillGives = (cell: Cell, value: unknown): boolean => {
    const from = sourcesOf(cell).filter((one) => valuesAt(one.cell).some((other) => same(other, value)));
    return !isLost(cell) && valuesAt(cell).some((one) => same(one, value)) && (!from.length || from.some((one) => !one.goes));
  };
  const picked = (cell: Cell, value: unknown): boolean => ((picks?.all(`node:${cell.id}`) ?? []) as Array<{ answer: string; undo: string }>).some(({ answer, undo }) => {
    // Only for the end the card asked about: of the other one they were told nothing.
    const { picked: dates, said, own } = parse(undo) as { picked?: { from?: string; to?: string }; said?: ChoiceSaid; own?: true };
    if ((!said && !own) || dates?.[cell.key === "valid_from" ? "from" : "to"] !== valuePrint(value)) return false;
    return !forgetting || !said || said.n.some((id) => !forgetting.nodes.has(id) && stillGives({ ...cell, id }, value)) || said.s.some((id) => forgetting.gives(id, answer));
  });
  const saidOf = (cell: Cell, value: unknown): boolean => {
    if (cell.version) return false;
    if (cell.key.startsWith("valid_") && !isEmpty(cell.key, value) && picked(cell, value)) return true;
    if (cell.key === "fluency_tier") return (level?.get(cell.id) as { fluency_tier: string | null } | undefined)?.fluency_tier === value;
    const field = FIELD[cell.key];
    if (field && (yeses?.all(cell.id) as Said[] | undefined)?.some(({ id, what, undo }) => {
      const now = forgetting ? forgetting.says(Number(id), what) : what;
      return now !== null && [now, ...(forgetting ? [] : [JSON.stringify((parse(undo) as { change?: unknown }).change ?? {})])].some((one) => same(parse(one)[field], value));
    })) return true;
    // A yes to a certificate covers what was shown with it, also what a join had filled in.
    if (field && !forgetting && valuesAt(cell).some((one) => same(one, value)) && ownerCovers(db, cell.id).some((yes) => yes[field as "issuer" | "credentialId" | "from" | "to"] === value)) return true;
    // That yes is to what the fact says now: a value that has gone out since was not before them.
    return !forgetting && valuesAt(cell).some((one) => same(one, value)) && stepsInto(cell).some(({ join, entry }) => entry !== null && asItStands.get(`node:${cell.id}`, `sosia:fact/${cell.id}`, entry.y ?? 0, entry.y === undefined ? join.at : "") !== undefined);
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
  interface Source { cell: Cell; fact: number; goes: boolean }
  const sourcesOf = (cell: Cell, seen: ReadonlySet<string> = new Set()): Source[] => {
    const at = JSON.stringify(cell);
    return seen.has(at) ? [] : stepsInto(cell).flatMap((step) => (step.entry ? sourcesThrough(step, new Set([...seen, at])) : []));
  };
  const sourcesThrough = ({ join, from }: Step, seen: ReadonlySet<string>): Source[] => {
    if (!from) return [];
    const before = sourcesOf(from, seen), goes = going !== undefined && (going.nodes.has(join.drop) || isLost(from) || (from.version && going.versions.has(from.id)));
    return before.length ? before.map((one) => ({ ...one, goes: one.goes || goes })) : [{ cell: from, fact: join.drop, goes }];
  };

  /** What joins filled in this fact, by name: an entry has only prints of them. */
  const filledNames = (keep: number): Set<string> => {
    const prints = new Set((into.get(keep) ?? []).flatMap((join) => fillsOf(join).flatMap((entry) => entry.k.map(([print]) => print))));
    const names = prints.size ? [keep, ...allDrops(into, keep)].flatMap((id) => { const row = rowOf(false, id); return row ? Object.keys(parse(row.attributes)) : []; }) : [];
    return new Set(names.filter((name) => prints.has(keyPrint(name)) && name !== OWNERS_MARK).map((name) => (SINCE.includes(name) ? "since" : name)));
  };

  const seqOf = (join: Join): number => Number((join.moved.find((entry) => entry.t === "meta") as { seq?: number } | undefined)?.seq ?? 0);
  /** Since which join a value stands there: the one that filled it, or an earlier one that is gone and gave the same. */
  const stoodSince = ({ join, entry }: Step, cell: Cell): { seq: number; at: string } => {
    const was = entry?.stood?.find(([print]) => print === keyPrint(cell.key));
    return was ? { seq: was[1], at: was[2] } : { seq: seqOf(join), at: join.at };
  };
  /** When a join goes, one that stays and filled the same by itself gets to know how long it has stood there. */
  const standsSince = (cell: Cell): void => {
    const steps = stepsInto(cell).filter((step) => step.entry), seen = new Set([JSON.stringify(cell)]);
    const says = (step: Step, goes: boolean): unknown[] => sourcesThrough(step, seen).filter((one) => one.goes === goes).flatMap((one) => valuesAt(one.cell)).filter((value) => !isEmpty(cell.key, value));
    for (const gone of steps) {
      const lost = says(gone, true), since = stoodSince(gone, cell);
      if (!lost.length) continue;
      for (const step of steps) {
        if (stoodSince(step, cell).at <= since.at || !says(step, false).some((value) => lost.some((one) => within(one, value) || within(value, one)))) continue;
        stand(step.entry!, cell, since);
        step.join.changed = true;
      }
    }
  };
  const stand = (entry: Entry, cell: Cell, { seq, at }: { seq: number; at: string }): void => {
    const print = keyPrint(cell.key);
    entry.stood = [...(entry.stood ?? []).filter(([one]) => one !== print), [print, seq, at]];
  };

  /**
   * Only the join that filled a value has an entry for it: one that came later found it there. When the first is forgotten,
   * the value is from then on what the other one gives, held or not, so its join gets the entry.
   */
  const handOver = (cell: Cell): void => {
    if (!cell.version) standsSince(cell);
    const steps = stepsInto(cell), seen = new Set([JSON.stringify(cell)]);
    const says = (step: Step, goes: boolean): unknown[] => sourcesThrough(step, seen).filter((one) => one.goes === goes).flatMap((one) => valuesAt(one.cell)).filter((value) => !isEmpty(cell.key, value));
    for (const step of steps) {
      if (!step.entry) continue;
      const lost = says(step, true), stays = (other: Step): boolean => says(other, false).some((value) => lost.some((one) => same(one, value)));
      if (!lost.length || steps.some((other) => entryFor(other.join, cell) && stays(other))) continue;
      const heir = steps.find(stays), row = rowOf(cell.version, cell.id);
      if (!heir || !row) continue;
      const { entry } = step, at = String(row.updated_at), rest = { ...(entry.y === undefined ? {} : { y: entry.y }), over: 1 as const, ...(cell.version ? {} : { stood: [[keyPrint(cell.key), ...Object.values(stoodSince(step, cell))] as Stood] }) };
      if (entry.t === "dates") heir.join.moved.push({ t: "dates", id: cell.id, f: cell.key === "valid_from" ? 1 : 0, to: cell.key === "valid_to" ? 1 : 0, at, ...rest });
      else {
        const prints = (cell.key === ".since" ? SINCE : [cell.key.slice(1)]).map(keyPrint);
        heir.join.moved.push({
          t: "fill", id: heir.join.keep, at: String(rowOf(false, heir.join.keep)?.updated_at ?? at), ...rest,
          ...(entry.out && cell.key === "summary" ? { out: entry.out } : {}), // So what the owner chose for these words still fits when they come back.
          c: !cell.version && !cell.key.startsWith(".") ? [FILL_COLUMNS.indexOf(cell.key as (typeof FILL_COLUMNS)[number])] : [],
          k: cell.key.startsWith(".") ? entry.k.filter(([print]) => prints.includes(print)).map((one): FillEntry["k"][number] => [...one]) : [],
          v: cell.version ? [[cell.id, at, [VERSION.indexOf(cell.key as (typeof VERSION)[number])]]] : [],
        });
      }
      heir.join.changed = true;
    }
  };
  /**
   * A yes keeps the row as it was, for taking it back. What only the forgotten paper gave goes from there too, unless
   * the owner had said it before that yes. An answer about dates keeps those that stood there, in the same way.
   * One from before the join cannot hold anything the join brought (`stoodSince`: an earlier join may have brought it).
   */
  const cleanUndo = (keep: number): void => {
    const rows = ((yeses?.all(keep) ?? []) as unknown as Said[]).map((row) => ({ ...row, undo: parse(row.undo) as { seq?: number; node?: Record<string, string | number | null> | null; yes?: { fluency_tier?: string | null } | null; change?: Record<string, unknown>; filed?: string[] } }));
    const answers = (hasTable(db, "question_answers") ? db.prepare("SELECT question, undo, answered_at FROM question_answers WHERE kind = 'dates' AND about = ? AND undo IS NOT NULL").all(`node:${keep}`) : []) as Array<{ question: string; undo: string; answered_at: string }>;
    if (!rows.some((row) => row.undo.node) && !answers.length) return;
    const keys = [...NODE_CELLS, ...[...filledNames(keep)].map((name) => `.${name}`)];
    /** By cell: whether a value there is one that only a forgotten paper gave, through a join that `reaches` this. */
    const goneFor = (reaches: (since: { seq: number; at: string }) => boolean): Map<string, (value: unknown) => boolean> => {
      const gone = new Map<string, (value: unknown) => boolean>();
      for (const key of keys) {
        const cell = { version: false, id: keep, key }, seen = new Set([JSON.stringify(cell)]), left: unknown[] = [], lost: unknown[] = [];
        for (const step of stepsInto(cell)) {
          if (!step.entry) continue;
          const sources = sourcesThrough(step, seen), reached = reaches(stoodSince(step, cell));
          for (const one of sources) if (!one.goes || reached) (one.goes ? lost : left).push(...valuesAt(one.cell).filter((value) => !isEmpty(key, value)));
        }
        if (lost.length) gone.set(key, (value) => !isEmpty(key, value) && !left.some((one) => within(value, one)) && lost.some((one) => within(value, one)));
      }
      return gone;
    };
    /** The words of a yes that stays: its paper's, or the owner's own where they typed something else. */
    const saysIt = (row: (typeof rows)[number], field: string, value: unknown): boolean => {
      const says = forgetting!.says(Number(row.id), row.what), typed = row.undo.filed?.includes(field) ? undefined : row.undo.change?.[field];
      return says !== null && (same(parse(says)[field], value) || (same(typed, value) && !same(parse(row.what)[field], value)));
    };
    for (const { question, undo: raw, answered_at } of answers) {
      const undo = parse(raw), gone = goneFor((since) => since.at <= answered_at), out = ([["prevFrom", "valid_from"], ["prevTo", "valid_to"]] as const).filter(([at, key]) => gone.get(key)?.(undo[at]) && !picked({ version: false, id: keep, key }, undo[at]) && !rows.some((row) => saysIt(row, FIELD[key]!, undo[at])));
      if (out.length) db.prepare("UPDATE question_answers SET undo = ? WHERE question = ?").run(JSON.stringify({ ...undo, ...Object.fromEntries(out.map(([at]) => [at, null])) }), question);
    }
    for (const { id, undo, decided_at } of rows) {
      if (!undo.node) continue;
      const node = undo.node, had = parse(node.attributes), before = rows.filter((row) => (row.undo.seq ?? 0) < (undo.seq ?? 0)), gone = goneFor((since) => since.seq < (undo.seq ?? Infinity) || since.at < (decided_at ?? "")); // A number can have been given twice, so the day counts as well.
      let changed = false;
      for (const [key, isGone] of gone) {
        const cell = { version: false, id: keep, key }, value = key.startsWith(".") ? part(had, key.slice(1)) : node[key], field = FIELD[key];
        if (!isGone(value) || (key === "fluency_tier" && undo.yes?.fluency_tier === value) || (key.startsWith("valid_") && picked(cell, value))) continue;
        if (field && before.some((row) => saysIt(row, field, value))) continue;
        changed = true;
        if (key.startsWith(".")) for (const one of key === ".since" ? SINCE : [key.slice(1)]) delete had[one];
        else node[key] = key === "evidence_refs" ? "[]" : null;
      }
      if (!changed) continue;
      node.attributes = JSON.stringify(had);
      db.prepare("UPDATE suggestions SET undo = ? WHERE id = ?").run(JSON.stringify(undo), Number(id));
    }
  };
  /** A value of its own that the forgotten paper gave stays while a fact joined into it gives it, and is what that join filled from then on. */
  const takeOver = (cell: Cell): void => {
    const key = `${cell.id}:${cell.key}`, value = going?.own?.get(key);
    if (value === undefined || !isLost(cell)) return;
    const seen = new Set([JSON.stringify(cell)]), steps = stepsInto(cell);
    const says = (step: Step): string[] => sourcesThrough(step, seen).filter((one) => !one.goes).flatMap((one) => valuesAt(one.cell)).filter((one): one is string => typeof one === "string" && one !== "");
    // A date can stand there more, or less, exactly.
    const near = (one: string): boolean => cell.key.startsWith("valid_") && (one.startsWith(value) || value.startsWith(one));
    const heir = steps.find((step) => says(step).includes(value)) ?? steps.find((step) => says(step).some(near));
    if (!heir) return;
    lost.delete(key);
    keeps.set(key, says(heir).includes(value) ? value : says(heir).find(near));
    if (heir.entry) return;
    const at = String(rowOf(false, cell.id)!.updated_at), rest = { y: lastPiece(db), over: 1 as const, stood: [[keyPrint(cell.key), 0, ""]] as Stood[] };
    if (cell.key.startsWith("valid_")) heir.join.moved.push({ t: "dates", id: cell.id, f: cell.key === "valid_from" ? 1 : 0, to: cell.key === "valid_to" ? 1 : 0, at, ...rest });
    else {
      const names = cell.key === ".suggestionEmployer" ? ["suggestionEmployer", "suggestionEmployerId"] : [cell.key.slice(1)];
      heir.join.moved.push({ t: "fill", id: cell.id, at, ...rest, c: cell.key === "summary" ? [FILL_COLUMNS.indexOf("summary")] : [], k: cell.key.startsWith(".") ? names.map((name): FillEntry["k"][number] => (name === "suggestionEmployerId" ? [keyPrint(name), 0] : [keyPrint(name), 0, valuePrint(keeps.get(key))])) : [], v: [] });
    }
    heir.join.changed = true;
  };
  if (going) {
    // A fact that was joined on got all it has before that, so the ones joined first come first.
    const left = new Map(joins.map((join) => [join.drop, join.id]));
    for (const keep of [...into.keys()].sort((a, b) => (left.get(a) ?? Infinity) - (left.get(b) ?? Infinity) || a - b)) {
      if (going.nodes.has(keep)) continue;
      if (going.own?.size) for (const key of GIVEN_CELLS) takeOver({ version: false, id: keep, key });
      for (const key of [...NODE_CELLS, ...[...filledNames(keep)].map((name) => `.${name}`)]) handOver({ version: false, id: keep, key });
      for (const id of new Set(into.get(keep)!.flatMap((join) => fillsOf(join).flatMap((entry) => entry.v.map(([one]) => Number(one)))))) if (!going.versions.has(id)) for (const key of VERSION) handOver({ version: true, id, key });
      if (forgetting) cleanUndo(keep);
    }
  }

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

  // What a yes was said with has the details the fact had then, also those its own paper does not give: a forgotten one goes from there as well (the row it keeps is done in `cleanUndo`).
  if (forgetting && hasTable(db, "suggestions")) for (const keep of into.keys()) {
    for (const { id, undo: raw } of db.prepare("SELECT id, undo FROM suggestions WHERE undo IS NOT NULL AND json_extract(undo, '$.nodeId') = ? AND json_type(undo, '$.change') = 'object'").all(keep) as Array<{ id: number; undo: string }>) {
      const undo = JSON.parse(raw) as { change: Record<string, unknown> }, { change } = undo;
      for (const [key, field] of Object.entries(FIELD)) if (!isEmpty(key, change[field]) && wanted({ version: false, id: keep, key }, change[field]) !== undefined) delete change[field];
      const left = JSON.stringify(undo);
      if (left !== raw) db.prepare("UPDATE suggestions SET undo = ? WHERE id = ?").run(left, id);
    }
  }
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
    const names = filledNames(keep);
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
    if ("summary" in set && (set.summary === null || row.summary === null)) followChoices(db, keep, filling, before.print, set.summary !== null);
  }
  for (const join of joins) for (const entry of fillsOf(join)) for (const [id, , columns] of entry.v) for (const at of columns) {
    const key = VERSION[at]!, row = rowOf(true, id), value = row && wanted({ version: true, id, key }, row[key]);
    if (!row || value === undefined) continue;
    db.prepare(`UPDATE career_skill_versions SET ${key} = ? WHERE id = ?`).run(value as string | null, id);
    rows.delete(`v${id}`);
  }
  const keepMoved = db.prepare("UPDATE joins SET moved = ? WHERE id = ?");
  for (const join of joins) if (join.changed) keepMoved.run(JSON.stringify(join.moved), join.id);
  return settled;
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
function followChoices(db: DatabaseSync, id: number, joins: readonly Join[], was: string, back: boolean): void {
  if (!attachChoices(db)) return;
  const link = `sosia:fact/${id}`, now = infoOf(db, link, fromGigradar(db))!.print, had = printsOf(was), gets = printsOf(now);
  const entries = joins.flatMap((join) => join.moved.flatMap((one) => (one.t === "fill" && (one as FillEntry).c.includes(FILL_COLUMNS.indexOf("summary")) ? [{ join, entry: one as FillEntry }] : [])));
  const kept = entries.find(({ entry }) => entry.out) ?? entries.at(-1);
  if (!kept) return;
  // They come back, and nobody wrote down which choices fitted them: a choice there is now was made without them.
  if (back && !kept.entry.out) return;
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

