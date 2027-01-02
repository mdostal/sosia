// What a fact that stays may keep when a source is forgotten. A yes, a pass and an answer on a card write values on a
// fact: a summary, dates, a certificate's giver and number, the name of an employer. One rule for all of them: a value
// goes when the forgotten source gave it and nobody else does. Else is another yes or pass, a pick that stands, a
// suggestion that waits, a fact joined into it, what stood there before, and the owner's own words. When it is not sure
// that the forgotten source gave it, it stays.
//
// A value that came in with a forgotten source and stays because of another one is marked, since the rows that told where
// it came from go: `given:<fact>` in twin_meta, with one-way prints and no word. So it goes with the last one that gives it.
//
// A date is soon guessed back from its print, so a print is only there as long as the same file has the value itself on that
// fact: `sweepGiven` ends every write and every forget, and takes out the others. Ids in place of prints would not do:
// one suggestion of two papers can say two dates of which one is marked, and a joined fact or a link can be who gives it.
import type { DatabaseSync } from "node:sqlite";

import { certificateKey, certificateNameKey } from "./certificates.ts";
import { isAbout } from "./answers-taken.ts";
import { type ChoiceSaid, keptSays } from "./date-choice.ts";
import { careerNodeKey } from "./graph/index.ts";
import { foldText } from "./graph/text-key.ts";
import { keyPrint, valuePrint } from "./join-fill.ts";
import { firstDay, graphKey, isKeyOf, lastDay, normalizedDates } from "./suggestion-identity.ts";
import type { Change } from "./record.ts";

/** The values by where the row has them (`.`: an attribute), and the word a suggestion has for each. */
const FIELD = { summary: "summary", valid_from: "from", valid_to: "to", ".issuer": "issuer", ".credentialId": "credentialId", ".suggestionEmployer": "employer" } as const;
type Cell = keyof typeof FIELD;
export const GIVEN_CELLS = Object.keys(FIELD) as Cell[];
const DATES = ["valid_from", "valid_to"] as const;
const isDate = (cell: Cell): cell is (typeof DATES)[number] => cell === "valid_from" || cell === "valid_to";

type Row = Record<string, string | number | null>;
type Says = Record<string, unknown>;
interface Undone { nodeId?: number; seq?: number; node?: Row | null; change?: Says; filed?: string[]; forgotten?: boolean }
/** One yes or pass on a fact. `before`: the row it found, null when it made the fact, undefined when nobody wrote it down. */
interface Writer { id: number; seq: number; touched: boolean; pass: boolean; before: Row | null | undefined; gone: Says[]; left: Says[]; typed: Says | null; undo: Undone }
/** An answer about dates on a card. */
interface Pick { question: string; seq: number; touched: boolean; picked: { from?: string; to?: string }; said: ChoiceSaid; stays: boolean; undo: Record<string, unknown> }

export interface Forgotten {
  isGone(source: string): boolean;
  /** Suggestions that go whole, and those that keep only what their other sources say (`sources`, as it will be). */
  going: ReadonlySet<number>;
  kept: ReadonlyMap<number, string>;
  nodesGone: ReadonlySet<number>;
  edgesGone: ReadonlySet<number>;
}
/** What the joins made of it (join-held.ts): what goes, and what stays since a joined fact gives it, with its value. */
export interface Settled { lost: ReadonlySet<string>; kept: ReadonlyMap<string, unknown> }

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
const parse = (raw: unknown): Record<string, unknown> => JSON.parse(String(raw ?? "{}")) as Record<string, unknown>;
const MARK = "given:";
const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const at = (row: Row | null | undefined, cell: Cell): string | null => (!row ? null : text(cell.startsWith(".") ? parse(row.attributes)[cell.slice(1)] : row[cell]));
const fold = (cell: Cell, value: string): string => (isDate(cell) ? value : cell === ".suggestionEmployer" ? careerNodeKey("employer", value) : foldText(value).trim());
/** Whether who says `said` gives `value`: the same words, or a date at least as exact. */
const gives = (cell: Cell, said: string, value: string): boolean => (isDate(cell) ? said.startsWith(value) : fold(cell, said) === fold(cell, value));
const nameKey = (kind: string, name: string): string => `${kind}:${kind === "certification" ? certificateNameKey(name) : careerNodeKey(kind as Change["kind"], name)}`;
const saysOf = (change: unknown): Says => normalizedDates(change as Change) as unknown as Says;
const isFact = (change: unknown): boolean => (change as { do?: string } | undefined)?.do === "fact";

/** What one fact holds and who gave it. */
interface Fact { id: number; row: Row; writers: Writer[]; picks: Pick[]; marks: Set<string>; born: boolean; names: Set<string> }
type Why = { goes: false; marked?: boolean } | { goes: true; intro: { before: Row | null | undefined; seq: number } | null };

const printOf = (cell: Cell, value: string): string => keyPrint(JSON.stringify([cell, fold(cell, value)]));
const marksIn = (db: DatabaseSync): Array<{ id: number; prints: string[] }> =>
  (db.prepare(`SELECT key, value FROM twin_meta WHERE key >= '${MARK}' AND key < 'given;'`).all() as Array<{ key: string; value: string }>).map((row) => ({ id: Number(row.key.slice(MARK.length)), prints: JSON.parse(row.value) as string[] }));

/** The employer and the start in the key of a fact. */
const inKey = (key: unknown): { name: string; employer: string | null; start: string | null } | null => {
  const parts = /^scope:(\[.*\])(?::\d+)?$/s.exec(String(key ?? ""));
  if (!parts) return null;
  const [, name, employer, start] = JSON.parse(parts[1]!) as [string, string, string | null, string | null];
  return { name, employer, start };
};

/** Takes out every mark whose fact is gone, and every print of a value that neither the fact has nor what is kept for taking a yes or an answer on it back. */
export function sweepGiven(db: DatabaseSync): void {
  if (!hasTable(db, "twin_meta")) return;
  const marks = marksIn(db);
  if (!marks.length) return;
  const rowOf = db.prepare("SELECT * FROM career_nodes WHERE id = ?");
  const yesesOf = hasTable(db, "suggestions") ? db.prepare("SELECT undo FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ?") : null;
  const answersOf = hasTable(db, "question_answers") ? db.prepare("SELECT undo FROM question_answers WHERE about = ? AND undo IS NOT NULL") : null;
  for (const { id, prints } of marks) {
    const missing = new Set(prints), row = rowOf.get(id) as Row | undefined;
    const has = (cell: Cell, value: string | null): void => { if (value !== null) missing.delete(printOf(cell, value)); };
    const hasRow = (one: Row): void => {
      for (const cell of GIVEN_CELLS) has(cell, at(one, cell));
      const key = inKey(one.key);
      has(".suggestionEmployer", key?.employer ?? null);
      has("valid_from", key?.start ?? null);
    };
    if (row) hasRow(row);
    // Most are on the fact itself, so the rest is seldom read.
    if (row && missing.size) for (const one of (yesesOf?.all(id) ?? []) as Array<{ undo: string }>) {
      const { node, change } = JSON.parse(one.undo) as Undone;
      if (node) hasRow(node);
      if (change) for (const cell of GIVEN_CELLS) has(cell, text(change[FIELD[cell]]));
    }
    if (row && missing.size) for (const one of (answersOf?.all(`node:${id}`) ?? []) as Array<{ undo: string }>) {
      const undo = parse(one.undo);
      has("valid_from", text(undo.prevFrom));
      has("valid_to", text(undo.prevTo));
    }
    const left = row ? prints.filter((print) => !missing.has(print)) : [];
    if (!left.length) db.prepare("DELETE FROM twin_meta WHERE key = ?").run(`${MARK}${id}`);
    else if (left.length < prints.length) db.prepare("UPDATE twin_meta SET value = ? WHERE key = ?").run(JSON.stringify(left), `${MARK}${id}`);
  }
}

export function givenTo(db: DatabaseSync, p: Forgotten): { own: ReadonlyMap<string, string>; takeOut(settled: Settled): ReadonlySet<string> } {
  const none = { own: new Map<string, string>(), takeOut: () => new Set<string>() };
  if (!hasTable(db, "suggestions")) return none;
  const columns = new Set((db.prepare("PRAGMA table_info(suggestions)").all() as Array<{ name: string }>).map((one) => one.name));
  const sourcesColumn = columns.has("sources") ? "sources" : "'[]' AS sources", touchedIds = JSON.stringify([...p.going, ...p.kept.keys()]);
  const hasMeta = hasTable(db, "twin_meta"), hasAnswers = hasTable(db, "question_answers"), hasJoins = hasTable(db, "joins");

  // ---- Which facts: those the forgotten source wrote on, and those with a mark that it can be the last to stand for.
  const ids = new Set<number>(), marksOn = new Map<number, Set<string>>();
  if (hasMeta) for (const { id, prints } of marksIn(db)) marksOn.set(id, new Set(prints));
  const changesOf = (what: string, sources: string, only: (source: string) => boolean): Says[] => {
    const each = JSON.parse(sources) as Array<{ source: string; change?: unknown }>;
    return [JSON.parse(what) as unknown, ...each.filter((one) => only(one.source)).map((one) => one.change)].filter(isFact).map(saysOf);
  };
  // All the forgotten source says, under any name: a join that was taken back leaves a value on a fact of another name.
  const goingSays = new Set<string>(), sayKey = (kind: unknown, cell: Cell, value: string): string => JSON.stringify([kind, cell, fold(cell, value)]);
  const noteGoing = (says: Says[]): void => {
    for (const one of says) for (const cell of GIVEN_CELLS) {
      const value = text(one[FIELD[cell]]);
      if (value !== null) for (const said of isDate(cell) ? [value.slice(0, 4), value.slice(0, 7), value] : [value]) goingSays.add(sayKey(one.kind, cell, said));
    }
  };
  for (const row of db.prepare(`SELECT s.id, s.state, s.what, s.undo, ${sourcesColumn.replace(/^sources/, "s.sources")} FROM json_each(?) j JOIN suggestions s ON s.id = j.value`).all(touchedIds) as Array<{ id: number; state: string; what: string; undo: string | null; sources: string }>) {
    const undo = row.state === "yes" && row.undo ? (JSON.parse(row.undo) as Undone) : null;
    if (typeof undo?.nodeId === "number") ids.add(undo.nodeId);
    if (marksOn.size) noteGoing(changesOf(row.what, row.sources, p.isGone));
  }
  if (goingSays.size) for (const id of marksOn.keys()) ids.add(id);
  const picksOn = new Map<number, Pick[]>(), made = db.prepare("SELECT id, created_at FROM career_nodes WHERE id = ?");
  if (hasAnswers) for (const row of db.prepare("SELECT question, about, answer, answered_at, undo FROM question_answers WHERE kind = 'dates' AND state = 'answered' AND about LIKE 'node:%' AND undo IS NOT NULL ORDER BY answered_at, rowid").all() as Array<{ question: string; about: string; answer: string; answered_at: string; undo: string }>) {
    const undo = parse(row.undo) as { picked?: Pick["picked"]; said?: ChoiceSaid; own?: true; seqBefore?: number; taken?: number[] }, { picked, said, own: typed } = undo, node = Number(row.about.slice("node:".length));
    // One about what had this number before tells nothing of what has it now.
    const there = made.get(node) as { id: number; created_at: string } | undefined;
    if (there && !isAbout({ answered_at: row.answered_at, undo }, there)) continue;
    // A yes that was taken back between two answers leaves the later one with the lower number.
    const earlier = picksOn.get(node) ?? [], pick: Pick = {
      question: row.question, seq: Math.max((undo.seqBefore ?? -1) + 0.5, earlier.at(-1)?.seq ?? 0), picked: picked ?? {}, said: said ?? { s: [], n: [] }, undo: undo as Record<string, unknown>,
      touched: said?.s.some((id) => p.going.has(id) || p.kept.has(id)) ?? false,
      stays: typed ?? said?.s.some((id) => !p.going.has(id) && (!p.kept.has(id) || keptSays(row.answer, p.kept.get(id)!))) ?? false,
    };
    picksOn.set(node, [...earlier, pick]);
    if (pick.touched) ids.add(node);
  }
  const dropMark = hasMeta ? db.prepare("DELETE FROM twin_meta WHERE key = ?") : null;
  // A pick can rest on another fact, joined into this one, that goes or loses that date: then this one is asked after it.
  const restsOn = (id: number): number[] => (picksOn.get(id) ?? []).flatMap((pick) => pick.said.n.filter((one) => one !== id));
  for (let had = -1; had < ids.size;) { had = ids.size; for (const id of picksOn.keys()) if (restsOn(id).some((one) => ids.has(one) || p.nodesGone.has(one))) ids.add(id); }
  for (const id of p.nodesGone) ids.delete(id);
  if (!ids.size) return none;

  // ---- Who wrote on them, oldest first.
  const rowOf = db.prepare("SELECT * FROM career_nodes WHERE id = ?");
  const writersOf = db.prepare(`SELECT id, what, undo, ${sourcesColumn} FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ?`);
  const madeByPass = hasTable(db, "auto_accepts") ? db.prepare("SELECT 1 FROM auto_accepts WHERE target = ? AND state = 'active' AND made = 1") : null;
  const joinedInto = hasJoins ? db.prepare("SELECT n.id, n.kind, n.name FROM joins j JOIN career_nodes n ON n.id = j.drop_id WHERE j.keep_id = ? AND j.undone_at IS NULL") : null;
  const answerNow = hasAnswers ? db.prepare("SELECT undo FROM question_answers WHERE question = ?") : null;
  const load = (id: number): Fact | null => {
    const row = rowOf.get(id) as Row | undefined;
    if (!row) return null;
    const names = new Set([nameKey(String(row.kind), String(row.name)), ...((joinedInto?.all(id) ?? []) as Array<{ kind: string; name: string }>).map((one) => nameKey(one.kind, one.name))]);
    const writers = (writersOf.all(id) as Array<{ id: number; what: string; undo: string; sources: string }>).map((one): Writer => {
      const undo = JSON.parse(one.undo) as Undone, touched = p.going.has(one.id) || p.kept.has(one.id), kept = p.kept.get(one.id);
      const gone = touched ? changesOf(one.what, one.sources, p.going.has(one.id) ? () => true : p.isGone) : [];
      const left = !touched ? changesOf(one.what, one.sources, () => true) : kept !== undefined ? (JSON.parse(kept) as Array<{ change?: unknown }>).map((source) => source.change).filter(isFact).map(saysOf) : [];
      for (const says of [...gone, ...left]) names.add(nameKey(String(says.kind), String(says.name)));
      // What the owner typed: the words of the yes that no source of it has. A certificate's also hold what was on file: `filed`
      // says which, and a yes from before that was kept cannot tell, so what was on file then counts as not typed.
      let typed: Says | null = null;
      if (isFact(undo.change)) for (const cell of GIVEN_CELLS) {
        const value = text(undo.change![FIELD[cell]]);
        if (value === null || [...gone, ...left].some((says) => text(says[FIELD[cell]]) === value) || (row.kind === "certification" && at(undo.node, cell) === value && undo.filed?.includes(FIELD[cell]) !== false)) continue;
        (typed ??= {})[FIELD[cell]] = value;
      }
      return { id: Number(one.id), seq: undo.seq ?? 0, touched, pass: undo.node === undefined && !undo.forgotten, before: undo.node, gone, left, typed, undo };
    }).sort((a, b) => a.seq - b.seq);
    const picks = (picksOn.get(id) ?? []).map((pick, n) => ({ ...pick, seq: pick.seq + n / 1e6, undo: parse((answerNow!.get(pick.question) as { undo: string }).undo) }));
    return { id, row, writers, picks, marks: marksOn.get(id) ?? new Set(), born: !!madeByPass?.get(`node:${id}`), names };
  };

  // ---- Who else gives it.
  /** What waits, by name. Read only when a value would go. */
  let waiting: Map<string, Says[]> | null = null;
  const waitingFor = (fact: Fact): Says[] => {
    if (!waiting) {
      waiting = new Map();
      for (const row of db.prepare(`SELECT id, what, ${sourcesColumn} FROM suggestions WHERE state = 'waiting' AND json_extract(what, '$.do') = 'fact'`).iterate() as Iterable<{ id: number; what: string; sources: string }>) {
        if (p.going.has(row.id)) continue;
        const kept = p.kept.get(row.id);
        for (const says of kept === undefined ? changesOf(row.what, row.sources, () => true) : (JSON.parse(kept) as Array<{ change?: unknown }>).map((source) => source.change).filter(isFact).map(saysOf)) { const key = nameKey(String(says.kind), String(says.name)); waiting.set(key, [...(waiting.get(key) ?? []), says]); }
      }
    }
    return [...fact.names].flatMap((name) => waiting!.get(name) ?? []);
  };
  const employersOf = db.prepare("SELECT e.id, n.id AS node, n.name, n.attributes FROM career_edges e JOIN career_nodes n ON n.id = e.to_id WHERE e.from_id = ? AND n.kind = 'employer' AND e.relation IN ('part_of', 'role_at') AND e.invalidated_at IS NULL");
  const standsAt = (fact: Fact, value: string): boolean => (employersOf.all(fact.id) as Array<{ id: number; node: number; name: string; attributes: string }>).some((one) => {
    const aliases = parse(one.attributes).aliases;
    return !p.edgesGone.has(one.id) && !p.nodesGone.has(one.node) && [one.name, ...(Array.isArray(aliases) ? aliases : [])].some((name) => typeof name === "string" && gives(".suggestionEmployer", name, value));
  });
  const own = new Map<string, string>();
  const end = (cell: Cell): "from" | "to" => (cell === "valid_from" ? "from" : "to");

  /** The date a pick found there; undefined when that was not kept. */
  const before = (pick: Pick, cell: Cell): string | null | undefined => { const key = cell === "valid_from" ? "prevFrom" : "prevTo"; return key in pick.undo ? text(pick.undo[key]) : undefined; };

  const asker = (fact: Fact) => {
    /** Per value: who says it. A fact can have thousands of writers, so each list is made once. */
    const index = new Map<Cell, Map<string, Writer[]>>();
    const saying = (cell: Cell, value: string): Writer[] => {
      let by = index.get(cell);
      if (!by) {
        index.set(cell, (by = new Map()));
        for (const one of fact.writers) for (const said of new Set([...one.gone, ...one.left].flatMap((says) => { const v = text(says[FIELD[cell]]); return v === null ? [] : [fold(cell, v)]; }))) { const list = by.get(said); if (list) list.push(one); else by.set(said, [one]); }
      }
      return isDate(cell) ? [...by].flatMap(([said, list]) => (said.startsWith(value) ? list : [])).sort((a, b) => a.seq - b.seq) : (by.get(fold(cell, value)) ?? []);
    };
    /** What stood there each time somebody wrote it down, oldest first, and what stands there now: undefined when a pick lost it. */
    const stoodAt = new Map<Cell, Array<{ seq: number; value: string | null | undefined }>>();
    const history = (cell: Cell) => {
      let points = stoodAt.get(cell);
      if (!points) {
        points = fact.writers.flatMap((one) => (one.before === undefined ? [] : [{ seq: one.seq, value: at(one.before, cell) as string | null | undefined }]));
        if (isDate(cell)) points.push(...fact.picks.map((pick) => ({ seq: pick.seq, value: before(pick, cell) })));
        points.sort((a, b) => a.seq - b.seq);
        points.push({ seq: Infinity, value: at(fact.row, cell) });
        stoodAt.set(cell, points);
      }
      return points;
    };
    /** The next one after that moment. Many writers ask, and they are in order. */
    const next = (cell: Cell, seq: number): string | null | undefined => {
      const points = history(cell);
      let low = 0, high = points.length - 1;
      while (low < high) { const mid = (low + high) >> 1; if (points[mid]!.seq > seq) high = mid; else low = mid + 1; }
      return points[low]!.value;
    };
    const same = (cell: Cell, a: string | null | undefined, value: string): boolean => typeof a === "string" && fold(cell, a) === fold(cell, value);
    // An answer whose record went with an earlier forget may have written over any date that a yes brought in.
    const untimed = fact.picks.some((pick) => pick.undo.seqBefore === undefined);
    const asked = new Map<string, { stays: "owner" | "given" | null; marked: boolean; intros: Array<{ before: Row | null | undefined; seq: number }> }>();
    const about = (cell: Cell, value: string) => {
      const key = `${cell} ${value}`, had = asked.get(key);
      if (had) return had;
      const says = (list: readonly Says[]): boolean => list.some((one) => { const said = text(one[FIELD[cell]]); return said !== null && gives(cell, said, value); });
      const by = saying(cell, value), picks = isDate(cell) ? fact.picks.filter((pick) => pick.picked[end(cell)] === valuePrint(value)) : [];
      const touched = (pick: Pick): boolean => pick.touched || pick.said.n.some((id) => id !== fact.id && (p.nodesGone.has(id) || own.has(`${id}:${cell}`)));
      const marked = fact.marks.has(printOf(cell, value)), intros: Array<{ before: Row | null | undefined; seq: number }> = [];
      // The forgotten source brought it in: its yes found something else there and left this, or its pass made the fact so.
      if (marked && (by.some((one) => says(one.gone)) || picks.some(touched) || goingSays.has(sayKey(fact.row.kind, cell, value)))) intros.push({ before: undefined, seq: -1 });
      for (const one of by) {
        if (!one.touched) continue;
        const then = one.pass ? history(cell)[0]!.value : next(cell, one.seq);
        if (then !== undefined && !same(cell, then, value) && !(isDate(cell) && untimed)) continue;
        if (one.pass ? fact.born : one.before !== undefined && !same(cell, at(one.before, cell), value)) intros.push({ before: one.pass ? null : one.before, seq: one.seq });
      }
      for (const pick of picks) {
        const had = before(pick, cell);
        if (touched(pick) && (had === undefined ? !pick.said.n.includes(fact.id) : had !== value)) intros.push({ before: had === undefined ? undefined : { [cell]: had }, seq: pick.seq });
      }
      let stays: "owner" | "given" | null = null;
      if (intros.length) {
        const pickStands = (pick: Pick): boolean => pick.stays || pick.said.n.some((id) => { const row = id === fact.id || p.nodesGone.has(id) || own.has(`${id}:${cell}`) ? undefined : (rowOf.get(id) as Row | undefined); return at(row, cell)?.slice(0, 4) === value.slice(0, 4); });
        if (fact.writers.some((one) => text(one.typed?.[FIELD[cell]]) === value)) stays = "owner";
        // What the first yes found there was there before any of them, unless a pass had made the fact.
        else if (!marked && !fact.born && history(cell).length > 1 && same(cell, history(cell)[0]!.value, value)) stays = "owner";
        else if (by.some((one) => says(one.left)) || picks.some(pickStands) || says(waitingFor(fact)) || (cell === ".suggestionEmployer" && standsAt(fact, value))) stays = "given";
      }
      const answer = { stays, marked, intros: intros.sort((a, b) => a.seq - b.seq) };
      asked.set(key, answer);
      return answer;
    };
    /** Whether a value that stood there at that moment goes. */
    const why = (cell: Cell, value: string, seq: number): Why => {
      const { stays, marked, intros } = about(cell, value), intro = intros.filter((one) => one.seq < seq).at(-1);
      if (!intro) return { goes: false, marked };
      return stays ? { goes: false, marked: stays === "given" } : { goes: true, intro };
    };
    /** What comes in its place: what stood there before, or the same date as exactly as another source has it. */
    const instead = (cell: Cell, value: string, seq: number): { row: Row | null; value: string } | null => {
      for (let now = value, when = seq; ;) {
        const said = why(cell, now, when);
        if (!said.goes) return null;
        const row = said.intro?.before, before = at(row, cell);
        if (before === null || said.intro!.seq >= when) break;
        if (!why(cell, before, said.intro!.seq).goes) return { row: row!, value: before };
        now = before;
        when = said.intro!.seq;
      }
      if (!isDate(cell)) return null;
      const coarser = [...fact.writers.flatMap((one) => one.left), ...waitingFor(fact)].flatMap((says) => text(says[FIELD[cell]]) ?? []).filter((said) => value.startsWith(said)).sort((a, b) => b.length - a.length)[0];
      return coarser === undefined ? null : { row: null, value: coarser };
    };
    /** Whether the owner or a source that stays says it. */
    const given = (cell: Cell, value: string): boolean => {
      const says = (one: Says): boolean => { const said = text(one[FIELD[cell]]); return said !== null && gives(cell, said, value); };
      return fact.writers.some((one) => one.left.some(says) || (one.typed !== null && says(one.typed))) || waitingFor(fact).some(says) || (cell === ".suggestionEmployer" && standsAt(fact, value));
    };
    return { why, instead, given, marked: (cell: Cell, value: string): boolean => { const said = why(cell, value, Infinity); return !said.goes && said.marked === true; } };
  };

  const inOrder = new Set<number>(), after = (id: number, seen: ReadonlySet<number> = new Set()): void => { if (!ids.has(id) || seen.has(id)) return; for (const one of restsOn(id)) after(one, new Set([...seen, id])); inOrder.add(id); };
  for (const id of ids) after(id);
  for (const id of inOrder) {
    const fact = load(id);
    if (!fact) { ids.delete(id); continue; }
    const ask = asker(fact);
    for (const cell of GIVEN_CELLS) { const value = at(fact.row, cell); if (value !== null && ask.why(cell, value, Infinity).goes) own.set(`${id}:${cell}`, value); }
  }

  const takeOut = ({ lost, kept }: Settled): ReadonlySet<string> => {
    const out = new Set<string>(), marks = hasMeta ? db.prepare("INSERT INTO twin_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value") : null;
    const taken = db.prepare("SELECT 1 FROM career_nodes WHERE kind = ? AND key = ? AND id <> ?");
    const keepUndo = db.prepare("UPDATE suggestions SET undo = ? WHERE id = ?"), keepAnswer = hasAnswers ? db.prepare("UPDATE question_answers SET undo = ? WHERE question = ?") : null;
    const index = hasTable(db, "find_index") ? db.prepare("UPDATE find_index SET text = (SELECT name || ' ' || COALESCE(summary, '') || CASE WHEN kind = 'certification' THEN ' certificate certificates ' || COALESCE(json_extract(attributes, '$.issuer'), '') ELSE '' END FROM career_nodes WHERE id = ?) WHERE link = ?") : null;
    for (const id of ids) {
      const fact = load(id)!, ask = asker(fact), given = new Set<string>();
      /** What this value is from now on: undefined when it stays as it is. */
      const now = (cell: Cell, value: string, seq: number): { value: string | null; row: Row | null } | undefined => {
        const key = `${id}:${cell}`, joined = text(kept.get(key)), said = ask.why(cell, value, seq);
        if (!said.goes) { if (said.marked) given.add(printOf(cell, value)); return undefined; }
        if (joined !== null && own.get(key) === value) return joined === value ? undefined : { value: joined, row: null };
        const other = ask.instead(cell, value, seq);
        if (other && (!other.row || ask.marked(cell, other.value))) given.add(printOf(cell, other.value));
        return { value: other?.value ?? null, row: other?.row ?? null };
      };
      /** Cleans one row, the fact's own or one a yes keeps. True when it says something else now. */
      const clean = (row: Row, seq: number, current: Row | null): boolean => {
        const attributes = parse(row.attributes), put = new Set<Cell>();
        let changed = false, attributesChanged = false;
        for (const cell of GIVEN_CELLS) {
          const value = at(row, cell);
          if (value === null) continue;
          const next = seq === Infinity && own.get(`${id}:${cell}`) === value && lost.has(`${id}:${cell}`) ? (now(cell, value, seq) ?? { value: null, row: null }) : now(cell, value, seq);
          if (!next) continue;
          changed = true;
          if (next.value !== null) put.add(cell);
          if (!cell.startsWith(".")) { row[cell] = next.value; continue; }
          attributesChanged = true;
          if (cell === ".suggestionEmployer") {
            delete attributes.suggestionEmployer;
            delete attributes.suggestionEmployerId;
            const before = next.row && parse(next.row.attributes);
            if (next.value !== null) Object.assign(attributes, { suggestionEmployer: next.value }, before?.suggestionEmployerId === undefined ? {} : { suggestionEmployerId: before.suggestionEmployerId });
          } else attributes[cell.slice(1)] = next.value;
        }
        if (attributesChanged) row.attributes = JSON.stringify(attributes);
        const from = text(row.valid_from), to = text(row.valid_to);
        if (from && to && firstDay(from) > lastDay(to)) for (const cell of DATES) if (put.has(cell)) row[cell] = null;
        return rekey(row, seq, current, changed) || changed;
      };
      /** The key of a fact has its start and its employer in it, or a print of what a certificate says. */
      const rekey = (row: Row, seq: number, current: Row | null, changed: boolean): boolean => {
        const key = String(row.key ?? ""), cert = row.kind === "certification";
        let base: string;
        if (cert) {
          if (!changed || !key.startsWith("certificate:")) return false;
          const said = Object.fromEntries(GIVEN_CELLS.flatMap((cell) => { const value = at(row, cell); return value === null ? [] : [[FIELD[cell], value]]; }));
          base = certificateKey({ name: String(row.name), ...said });
        } else {
          const parts = inKey(key);
          if (!parts) return false;
          const { name, employer, start } = parts;
          // An answer that is taken back leaves its year here and nowhere else: then it stays only while somebody gives it.
          const next = (cell: Cell, value: string | null): string | null => (value === null || ((gives(cell, at(row, cell) ?? "", value) || ask.given(cell, value)) && !ask.why(cell, value, seq).goes || (text(kept.get(`${id}:${cell}`)) === value && own.get(`${id}:${cell}`) === value)) ? value : at(row, cell));
          const nextEmployer = next(".suggestionEmployer", employer), nextStart = next("valid_from", start);
          if (nextEmployer === employer && nextStart === start) return false;
          const scope = { do: "fact", kind: row.kind, name: String(row.name), ...(nextEmployer ? { employer: nextEmployer } : {}), ...(nextStart ? { from: nextStart } : {}) } as Change;
          base = careerNodeKey(row.kind as Change["kind"], String(row.name)) === name ? graphKey(scope) : nextEmployer || nextStart ? `scope:${JSON.stringify([row.kind, name, nextEmployer && careerNodeKey("employer", nextEmployer), nextStart])}` : name;
        }
        if (isKeyOf(key, base)) return false;
        if (current && isKeyOf(String(current.key), base)) { row.key = current.key!; return true; }
        let free = base;
        for (let n = 2; taken.get(String(row.kind), free, id); n += 1) free = `${base}:${n}`;
        row.key = free;
        return true;
      };

      const row = { ...fact.row };
      // What a yes says together with the file, before the rows are cleaned that tell which is which.
      for (const one of fact.writers) {
        let changed = false;
        if (!p.going.has(one.id) && isFact(one.undo.change)) for (const cell of GIVEN_CELLS) {
          const value = text(one.undo.change![FIELD[cell]]);
          if (value === null || !now(cell, value, Infinity) || [...one.left].some((says) => text(says[FIELD[cell]]) === value)) continue;
          delete one.undo.change![FIELD[cell]];
          changed = true;
        }
        if (changed) keepUndo.run(JSON.stringify(one.undo), one.id);
      }
      if (clean(row, Infinity, null)) {
        db.prepare("UPDATE career_nodes SET key = ?, summary = ?, valid_from = ?, valid_to = ?, attributes = ? WHERE id = ?").run(row.key!, row.summary!, row.valid_from!, row.valid_to!, row.attributes!, id);
        index?.run(id, `sosia:fact/${id}`);
        for (const cell of GIVEN_CELLS) if (at(fact.row, cell) !== null && at(row, cell) === null) out.add(`${id}:${cell}`);
      }
      // Each row is cleaned by what the others said before, so the copies change and the ones that are asked do not.
      for (const one of fact.writers) {
        if (!one.before || p.going.has(one.id)) continue;
        const before = { ...one.before };
        if (clean(before, one.seq, row)) keepUndo.run(JSON.stringify({ ...one.undo, node: before }), one.id);
      }
      for (const pick of fact.picks) {
        const undo = { ...pick.undo };
        let changed = false;
        for (const cell of DATES) {
          const key = cell === "valid_from" ? "prevFrom" : "prevTo", value = text(undo[key]), next = value === null ? undefined : now(cell, value, pick.seq);
          if (next) { undo[key] = next.value; changed = true; }
        }
        if (changed) keepAnswer!.run(JSON.stringify(undo), pick.question);
      }
      if (given.size) marks?.run(`${MARK}${id}`, JSON.stringify([...given].sort()));
      else if (fact.marks.size) dropMark?.run(`${MARK}${id}`);
    }
    return out;
  };
  return { own, takeOut };
}
