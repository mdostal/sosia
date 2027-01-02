// What the owner said of a name that narrows who may see or use it, when that name gets a second fact beside one that is
// held (Undo.beside in record.ts), and when the two become one (same-name.ts). These are the owner's own words about
// the name, not something the held paper said, so they go along. The whole list:
//   - who may see it: private, and "described" where it would be public otherwise (piece_seen, source_seen);
//   - which side of the owner's life it belongs to (piece_sides);
//   - work, or outside work (the mark `life` of a skill or a project).
// What lets something out never goes along: public, a yes to cross into another side, a yes to name a client.
import type { DatabaseSync } from "node:sqlite";

import { attachChoices, pieceSeen, pieceSide, setPieceSeen, setPieceSide, type Seen } from "./choices.ts";
import { seenOf } from "./for-others.ts";
import { type GonePiece, type PieceAt, piecePrint, piecesIn } from "./gone-pieces.ts";
import { lifeOf, LIFE_MARKS, type LifeMark } from "./graph/life.ts";
import { type Change, type SuggestionRow } from "./record.ts";
import { factPrint, infoOf } from "./sides.ts";
import { fromGigradar } from "./state.ts";
import { saysTheSame, type FactIdentities } from "./suggestion-identity.ts";

const WIDTH: Readonly<Record<Seen, number>> = { private: 0, described: 1, public: 2 };
/** A résumé, a job answer and the public copy leave out what is outside work, so of two marks that one holds. No mark and "both" narrow nothing. */
const NARROW: Readonly<Record<LifeMark, number>> = { both: 0, work: 1, outside: 2 };
const linkOf = (id: number): string => `sosia:fact/${id}`;
type Row = readonly [value: string | number, print: string, at: string];

/** What one fact had before the marks of others went onto it; only what changed is in it. Codes, ids and one-way prints, never a word. */
export interface HadMarks { at: string; life?: number; /** The mark it got. */ gave?: number; seen?: Row | 0; side?: Row | 0 }

const attributesOf = (db: DatabaseSync, id: number): Record<string, unknown> => JSON.parse((db.prepare("SELECT attributes FROM career_nodes WHERE id = ?").get(id) as { attributes: string }).attributes) as Record<string, unknown>;
const setAttributes = (db: DatabaseSync, id: number, attributes: Record<string, unknown>): void => { db.prepare("UPDATE career_nodes SET attributes = ? WHERE id = ?").run(JSON.stringify(attributes), id); };

/** The mark the stricter of these facts has, when it is stricter than the first one's. */
export function narrowerLife(own: LifeMark | null, others: readonly (LifeMark | null)[]): LifeMark | null {
  let found = own;
  for (const mark of others) if (mark && NARROW[mark] > (found ? NARROW[found] : 0)) found = mark;
  return found === own ? null : found;
}

/** Puts the narrower of the owner's choices on `id`, as its words are now. Runs inside a write, after the last change of those words. */
export function takeMarks(db: DatabaseSync, id: number, others: readonly number[], at: string): HadMarks | null {
  const had: HadMarks = { at }, link = linkOf(id);
  const attributes = attributesOf(db, id), own = lifeOf(attributes), life = narrowerLife(own, others.map((one) => lifeOf(attributesOf(db, one))));
  if (life) {
    had.life = own ? LIFE_MARKS.indexOf(own) + 1 : 0;
    had.gave = LIFE_MARKS.indexOf(life) + 1;
    setAttributes(db, id, { ...attributes, life });
  }
  if (attachChoices(db)) {
    const mirror = fromGigradar(db), info = infoOf(db, link, mirror)!;
    const seenRow = pieceSeen(db, link), now = seenOf(db, db, link);
    // A private choice holds for the new words too. One that let something out waits for another look, as after any change of words.
    let seen: Seen | null = seenRow?.seen === "private" && seenRow.print !== info.print ? "private" : null;
    for (const other of others) {
      const says = seenOf(db, db, linkOf(other));
      if (says.from !== "piece" && says.from !== "source") continue;
      if (WIDTH[says.seen] < WIDTH[seen ?? now.seen] || (says.from === "piece" && says.seen === "private" && !(seenRow?.seen === "private"))) seen = says.seen;
    }
    if (seen) {
      had.seen = seenRow ? [seenRow.seen, seenRow.print, seenRow.at] : 0;
      setPieceSeen(db, link, seen, info.print, at);
    }
    const sides = pieceSide(db, link) ? [] : others.flatMap((other) => { const side = pieceSide(db, linkOf(other)); return side ? [{ ...side, fits: side.print === infoOf(db, linkOf(other), mirror)?.print }] : []; });
    if (sides.length) {
      had.side = 0;
      // Said of other words, or not the same of each: it waits until the owner looks again, and no side sees it.
      setPieceSide(db, link, sides[0]!.side, sides.every((one) => one.fits && one.side === sides[0]!.side) ? info.print : "", at);
    }
  }
  return "life" in had || "seen" in had || "side" in had ? had : null;
}

/** Puts back what takeMarks changed. A choice the owner made since stays. */
export function giveMarksBack(db: DatabaseSync, id: number, had: HadMarks): void {
  const link = linkOf(id);
  if (had.life !== undefined && db.prepare("SELECT 1 FROM career_nodes WHERE id = ?").get(id)) {
    const { life: _life, ...rest } = attributesOf(db, id), was = LIFE_MARKS[had.life - 1];
    setAttributes(db, id, was ? { ...attributesOf(db, id), life: was } : rest);
  }
  if ((had.seen === undefined && had.side === undefined) || !attachChoices(db)) return;
  if (had.seen !== undefined && pieceSeen(db, link)?.at === had.at) {
    if (had.seen) setPieceSeen(db, link, had.seen[0] as Seen, had.seen[1], had.seen[2]);
    else setPieceSeen(db, link, null, "");
  }
  if (had.side !== undefined && pieceSide(db, link)?.at === had.at) setPieceSide(db, link, null, "");
}

/** What a yes carried onto a fact it made, kept in its undo. */
export type Carried = HadMarks & { id: number };
/** For each fact this yes made beside held ones (`beside`): the owner's marks on those go onto it. */
export function carryMarks(db: DatabaseSync, beside: ReadonlyArray<readonly [number, number]>, made: readonly number[], at: string): Carried[] {
  return made.flatMap((id) => {
    const held = beside.filter(([own]) => own === id).map(([, other]) => other), had = held.length ? takeMarks(db, id, held, at) : null;
    return had ? [{ id, ...had }] : [];
  });
}
/** The work mark a fact got this way, so that it is not taken for one the owner made since. */
export const carriedLife = (carried: readonly Carried[] | undefined, id: number): LifeMark | undefined => LIFE_MARKS[(carried?.find((one) => one.id === id)?.gave ?? 0) - 1];
/** When the yes is taken back: the marks go with the facts that went. One that stayed, since something else rests on it, keeps them. */
export function dropCarried(db: DatabaseSync, carried: readonly Carried[] | undefined): void {
  const there = db.prepare("SELECT 1 FROM career_nodes WHERE id = ?");
  for (const { id, life: _life, gave: _gave, ...had } of carried ?? []) if (!there.get(id)) giveMarksBack(db, id, had);
}

// ---- what goes and comes back (rt-86) ----
//
// A line of a pass that is undone or judged wrong takes its fact off file, and the owner's marks stay in choices.db
// under the number the fact had. When the same thing comes back, by an undo, by "take it in again" or by the owner's yes
// to a paper of it, it gets that number back, so every mark is its own again and no more of it is seen than the owner
// chose. So does each piece of its evidence (`sameEvidence`): one sentence often says several things, and a choice about
// it as proof of one of them is never a choice about it as proof of another.

const MARKS = ["piece_seen", "piece_sides", "crossings", "client_names"] as const;
interface GoneMark { id: number; link: string; print: string }
/** The marks on facts, or on evidence, that is not on file now. */
const goneMarks = (db: DatabaseSync, of: "fact" | "evidence"): GoneMark[] =>
  db.prepare(
    `SELECT DISTINCT CAST(substr(m.link, ?) AS INTEGER) AS id, m.link, m.print FROM (${MARKS.map((table) => `SELECT link, print FROM choices.${table}`).join(" UNION ALL ")}) m
     WHERE m.link GLOB ? AND NOT EXISTS (SELECT 1 FROM ${of === "fact" ? "career_nodes" : "career_evidence"} p WHERE p.id = CAST(substr(m.link, ?) AS INTEGER)) ORDER BY 1 DESC`,
  ).all(`sosia:${of}/`.length + 1, `sosia:${of}/[0-9]*`, `sosia:${of}/`.length + 1) as unknown as GoneMark[];
const hasLines = (db: DatabaseSync): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auto_accepts'").get());
/** What the suggestions of the lines said that were on this fact. */
const saidOf = (db: DatabaseSync, fact: number): Array<{ id: number; change: Change }> =>
  (db.prepare("SELECT DISTINCT s.id, s.what FROM auto_accepts a JOIN auto_accept_suggestions l ON l.accept_id = a.id JOIN suggestions s ON s.id = l.suggestion_id WHERE a.target = ? ORDER BY s.id").all(`node:${fact}`) as Array<{ id: number; what: string }>)
    .map(({ id, what }) => ({ id: Number(id), change: JSON.parse(what) as Change }));

/**
 * A fact that was just made, before anything points at it: when it is one that went and has marks of the owner, it takes
 * that one's number back. Gives the number it has. `suggestions`: those it is made from. `known`: the number it had.
 */
export function sameNumber(db: DatabaseSync, made: number, change: Change, suggestions: readonly number[], facts: FactIdentities, known?: number): number {
  const take = (number: number): number => { db.prepare("UPDATE career_nodes SET id = ? WHERE id = ?").run(number, made); return number; };
  if (known !== undefined && !db.prepare("SELECT 1 FROM career_nodes WHERE id = ?").get(known)) return take(known);
  if (!attachChoices(db)) return made;
  const gone = goneMarks(db, "fact");
  if (!gone.length || change.do === "tie") return made;
  const lines = hasLines(db) ? [...new Set(gone.map((mark) => mark.id))].map((id) => ({ id, said: saidOf(db, id).filter((one) => one.change.do !== "tie" && one.change.kind === change.kind) })) : [];
  const was =
    lines.find(({ said }) => said.some((one) => suggestions.includes(one.id)))?.id ??
    lines.find(({ said }) => said.some((one) => saysTheSame(one.change, change, facts)))?.id ??
    // An employer that only its jobs named has no line of its own, and one name is one employer.
    (change.kind === "employer" ? gone.find((mark) => mark.print === factPrint("employer", change.name, null))?.id : undefined);
  return was === undefined ? made : take(was);
}

const columnsOf = (db: DatabaseSync, table: string): string => (db.prepare(`SELECT name FROM pragma_table_info('${table}', 'choices')`).all() as Array<{ name: string }>).map((row) => row.name).filter((name) => name !== "link").join(", ");

/**
 * Before a line goes: what it put on file, piece by piece. Call the answer once the line is gone: it gives what the line
 * remembers. A copy that stays, on a link that says the same words, is then a piece of its own, and keeps to the choices
 * of the one it was a copy of.
 */
export function piecesThatGo(db: DatabaseSync, added: readonly number[], undos: ReadonlyArray<string | null>): () => string {
  const at = new Map<number, PieceAt>(added.map((id) => [id, "own"]));
  for (const undo of undos) {
    if (!undo?.includes('"added"')) continue;
    const { employerEdges, madeEmployer } = JSON.parse(undo) as { employerEdges?: Array<{ added?: number[] }>; madeEmployer?: { added?: number[] } };
    for (const edge of employerEdges ?? []) for (const id of edge.added ?? []) at.set(id, "edge");
    for (const id of madeEmployer?.added ?? []) at.set(id, "employer");
  }
  if (!at.size) return () => "[]";
  const copied = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'piece_copy'").get());
  const row = db.prepare("SELECT source, passage FROM career_evidence WHERE id = ?"), there = db.prepare("SELECT 1 FROM career_evidence WHERE id = ?");
  const rootOf = copied ? db.prepare("SELECT original_id AS id FROM piece_copy WHERE copy_id = ?") : null, copiesOf = copied ? db.prepare("SELECT copy_id AS id FROM piece_copy WHERE original_id = ? AND copy_id <> original_id ORDER BY copy_id") : null;
  const pieces = [...at].flatMap(([id, where]): GonePiece[] => {
    const words = row.get(id) as { source: string; passage: string } | undefined;
    if (!words) return [];
    const root = rootOf?.get(id) as { id: number } | undefined, copies = (copiesOf?.all(id) as Array<{ id: number }> | undefined)?.map((one) => Number(one.id)) ?? [];
    return [{ id, at: where, print: piecePrint(words.source, words.passage), ...(root ? { of: Number(root.id) } : {}), ...(copies.length ? { copies } : {}) }];
  });
  return () => JSON.stringify(pieces.filter((one) => !there.get(one.id)).map(({ copies, ...one }) => {
    const left = copies?.filter((id) => there.get(id)) ?? [];
    if (left.length && attachChoices(db)) for (const table of MARKS) {
      const columns = columnsOf(db, table);
      for (const id of left) db.prepare(`INSERT OR IGNORE INTO choices.${table} (link, ${columns}) SELECT ?, ${columns} FROM choices.${table} WHERE link = ?`).run(`sosia:evidence/${id}`, `sosia:evidence/${one.id}`);
    }
    return left.length ? { ...one, copies: left } : one;
  }));
}

/**
 * A piece of evidence that was just added, before anything names it: when it is one that went with a line of the log, on
 * the same thing and with the same words of the same source, it takes that one's number back, and with it every mark.
 * Gives the number it has. Numbers of evidence are never given twice, so the old one is free or is that piece itself.
 * `suggestions`: those it comes from; a line of theirs knows it, and so does a line about the thing it is on.
 */
export function sameEvidence(db: DatabaseSync, made: number, at: PieceAt, suggestions: readonly number[]): number {
  if (!hasLines(db)) return made;
  const piece = db.prepare("SELECT target, source, passage FROM career_evidence WHERE id = ?").get(made) as { target: string; source: string; passage: string };
  const lines = db.prepare(
    `SELECT a.added FROM auto_accepts a WHERE a.state = 'undone' AND a.added <> '[]'
       AND (a.id IN (SELECT accept_id FROM auto_accept_suggestions WHERE suggestion_id IN (SELECT value FROM json_each(?))) OR (? = 'own' AND a.target = ?)) ORDER BY a.id DESC`,
  ).all(JSON.stringify(suggestions), at, piece.target) as Array<{ added: string }>;
  if (!lines.length) return made;
  const print = piecePrint(piece.source, piece.passage), there = db.prepare("SELECT 1 FROM career_evidence WHERE id = ?");
  const was = lines.flatMap((line) => piecesIn(line.added)).find((one) => one.at === at && one.print === print && !there.get(one.id));
  if (!was) return made;
  db.prepare("UPDATE career_evidence SET id = ? WHERE id = ?").run(was.id, made);
  const link = db.prepare("INSERT OR IGNORE INTO piece_copy (copy_id, original_id) VALUES (?, ?)");
  if (was.of !== undefined && there.get(was.of)) link.run(was.id, was.of);
  for (const copy of was.copies ?? []) {
    // While it was alone it had these choices as its own. Now they are those of the original again.
    if (!there.get(copy) || !Number(link.run(copy, was.id).changes) || !attachChoices(db)) continue;
    for (const table of MARKS) db.prepare(`DELETE FROM choices.${table} WHERE link = ?`).run(`sosia:evidence/${copy}`);
  }
  return was.id;
}

/** The links of what went and can still come back with the owner's marks, since a paper that said it is still here. Forgetting asks before and after: what is no longer among them goes. */
export function marksThatWait(db: DatabaseSync): Set<string> {
  const found = new Set<string>();
  if (!attachChoices(db) || !hasLines(db)) return found;
  const facts = goneMarks(db, "fact"), evidence = goneMarks(db, "evidence");
  const prints = new Set<string>();
  if (facts.length) for (const row of db.prepare("SELECT * FROM suggestions").iterate() as Iterable<unknown> as Iterable<SuggestionRow>) {
    const change = JSON.parse(row.what) as Change;
    for (const name of [change.kind === "employer" ? change.name : null, "employer" in change ? change.employer : null, change.do === "tie" ? (change.to.kind === "employer" ? change.to.name : change.to.employer) : null]) if (name) prints.add(factPrint("employer", name.trim(), null));
  }
  for (const mark of facts) if (prints.has(mark.print) || saidOf(db, mark.id).length) found.add(mark.link);
  const pieces = new Set(evidence.length ? (db.prepare("SELECT added FROM auto_accepts WHERE state = 'undone' AND added <> '[]'").all() as Array<{ added: string }>).flatMap((line) => piecesIn(line.added).map((one) => one.id)) : []);
  for (const mark of evidence) if (pieces.has(mark.id)) found.add(mark.link);
  return found;
}
