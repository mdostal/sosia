// What the owner said of a name that narrows who may see or use it, when that name gets a second fact beside one that is
// held (Undo.beside in record.ts), and when the two become one (same-name.ts). These are the owner's own words about
// the name, not something the held paper said, so they go along. The whole list:
//   - who may see it: private, and "described" where it would be public otherwise (piece_seen, source_seen);
//   - which side of the owner's life it belongs to (piece_sides);
//   - work, or outside work (the mark `life` of a skill or a project).
// What lets something out never goes along: public, a yes to cross into another side, a yes to name a client.
import type { DatabaseSync } from "node:sqlite";

import { attachChoices, dropChoicesFor, pieceSeen, pieceSide, setPieceSeen, setPieceSide, type Seen } from "./choices.ts";
import { seenOf } from "./for-others.ts";
import { type GonePiece, goneYeses, idsIn, keepGoneYes, paperIn, type PieceAt, piecePrint, piecesIn } from "./gone-pieces.ts";
import { careerNodeKey } from "./graph/index.ts";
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
// A line of a pass that is undone or judged wrong takes its fact off file, as does a yes that is taken back (`GoneYes`
// keeps for it what `added` keeps for a line), and the owner's marks stay in choices.db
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
/** What the suggestions of the lines said that were on this fact, and those whose yes to it was taken back. */
const saidOf = (db: DatabaseSync, fact: number): Array<{ id: number; change: Change }> =>
  (db.prepare(`SELECT s.id, s.what FROM suggestions s WHERE s.id IN (SELECT value FROM json_each(?)${hasLines(db) ? " UNION SELECT l.suggestion_id FROM auto_accepts a JOIN auto_accept_suggestions l ON l.accept_id = a.id WHERE a.target = ?" : ""}) ORDER BY s.id`)
    .all(JSON.stringify(goneYeses(db).filter((yes) => yes.fact === fact).map((yes) => yes.suggestion)), ...(hasLines(db) ? [`node:${fact}`] : [])) as Array<{ id: number; what: string }>)
    .map(({ id, what }) => ({ id: Number(id), change: JSON.parse(what) as Change }));
/** The name of a thing the owner typed, as a print: with its employer, since two jobs can have one title. */
const typedPrint = (change: Change): string => factPrint(change.kind, careerNodeKey(change.kind, change.name), "employer" in change && change.employer ? careerNodeKey("employer", change.employer) : null);

/** Whether a job or project of this line is at this employer, by the same spelling. */
const namesEmployer = (db: DatabaseSync, line: number, name: string): boolean =>
  Boolean(db.prepare("SELECT 1 FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id = ? AND trim(json_extract(s.what, '$.employer')) = ?").get(line, name.trim()));

/**
 * A fact that was just made, before anything points at it: when it is one that went and it, or a piece of it, has marks of the owner, it takes
 * that one's number back. Gives the number it has. `suggestions`: those it is made from. `known`: the number it had.
 */
export function sameNumber(db: DatabaseSync, made: number, change: Change, suggestions: readonly number[], facts: FactIdentities, known?: number): number {
  const take = (number: number): number => { db.prepare("UPDATE career_nodes SET id = ? WHERE id = ?").run(number, made); return number; };
  if (known !== undefined && !db.prepare("SELECT 1 FROM career_nodes WHERE id = ?").get(known)) return take(known);
  if (!attachChoices(db)) return made;
  if (change.do === "tie") return made;
  const there = db.prepare("SELECT 1 FROM career_nodes WHERE id = ?");
  const gone = goneMarks(db, "fact"), pieces = piecesThatWait(db).flatMap(({ line, piece }) => { const fact = Number(/^node:(\d+)$/.exec(piece.on)?.[1] ?? 0); return fact && !there.get(fact) ? [{ id: fact, line, at: piece.at }] : []; });
  if (!gone.length && !pieces.length) return made;
  const waits = [...new Set([...gone, ...pieces].map((mark) => mark.id))], lines = waits.map((id) => ({ id, said: saidOf(db, id).filter((one) => one.change.do !== "tie" && one.change.kind === change.kind) }));
  const was =
    lines.find(({ said }) => said.some((one) => suggestions.includes(one.id)))?.id ??
    lines.find(({ said }) => said.some((one) => saysTheSame(one.change, change, facts)))?.id ??
    goneYeses(db).find((yes) => yes.typed !== undefined && waits.includes(yes.fact!) && yes.typed === typedPrint(change))?.fact ??
    // An employer that only its jobs named has no line of its own, and one name is one employer.
    (change.kind === "employer" ? (gone.find((mark) => mark.print === factPrint("employer", change.name, null)) ?? pieces.find((one) => one.at === "employer" && one.line !== undefined && namesEmployer(db, one.line, change.name)))?.id : undefined);
  return was === undefined ? made : take(was);
}

const columnsOf = (db: DatabaseSync, table: string): string => (db.prepare(`SELECT name FROM pragma_table_info('${table}', 'choices')`).all() as Array<{ name: string }>).map((row) => row.name).filter((name) => name !== "link").join(", ");

const hasCopies = (db: DatabaseSync): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'piece_copy'").get());
const evidenceLink = (id: number): string => `sosia:evidence/${id}`;
/** The original of a copy. An original is never a copy itself: `makeCopy` sees to that. */
const originalIn = (db: DatabaseSync, id: number): number | undefined => (db.prepare("SELECT original_id AS id FROM piece_copy WHERE copy_id = ?").get(id) as { id: number } | undefined)?.id;
const both = (one: GonePiece | undefined, other: GonePiece): GonePiece => {
  const { alone: _, copies: __, ...rest } = { ...one, ...other }, copies = [...new Set([...(one?.copies ?? []), ...(other.copies ?? [])])];
  return { ...rest, ...(other.alone ? { alone: true as const } : {}), ...(copies.length ? { copies } : {}) };
};

/**
 * The print a piece is known by. Each time the owner types a thing it gets a source of its own, and the line that says they
 * said yes has the day in it: neither makes it another piece.
 */
function printOfPiece(db: DatabaseSync, source: string, passage: string): string {
  const said = /^sosia:suggestion\/(\d+)$/.exec(source);
  if (source.startsWith("sosia:owner/")) return piecePrint("sosia:owner", passage);
  if (!said) return piecePrint(source, passage);
  const typed = (db.prepare("SELECT from_source AS source FROM suggestions WHERE id = ?").get(Number(said[1])) as { source: string } | undefined)?.source.startsWith("sosia:owner/");
  return piecePrint(typed ? "sosia:owner" : source, "sosia:suggestion");
}
/**
 * Before pieces go: how each stands. Call the answer once they are gone: it gives those that went. A copy that stays,
 * on a link that says the same words, is then a piece of its own, and keeps to the choices of the one it was a copy of.
 */
function beforeTheyGo(db: DatabaseSync, at: ReadonlyMap<number, PieceAt>): () => GonePiece[] {
  const copied = hasCopies(db), row = db.prepare("SELECT target, source, passage FROM career_evidence WHERE id = ?"), there = db.prepare("SELECT 1 FROM career_evidence WHERE id = ?");
  const copiesOf = copied ? db.prepare("SELECT copy_id AS id FROM piece_copy WHERE original_id = ? AND copy_id <> original_id ORDER BY copy_id") : null;
  const pieces = [...at].flatMap(([id, where]): GonePiece[] => {
    const words = row.get(id) as { target: string; source: string; passage: string } | undefined;
    if (!words) return [];
    const of = copied ? originalIn(db, id) : undefined, copies = (copiesOf?.all(id) as Array<{ id: number }> | undefined)?.map((one) => Number(one.id)) ?? [];
    const paper = paperIn(words.source);
    return [{ id, at: where, on: words.target, print: printOfPiece(db, words.source, words.passage), ...(paper ? { paper } : {}), ...(of === undefined ? { alone: true as const } : { of: Number(of) }), ...(copies.length ? { copies } : {}) }];
  });
  return () => pieces.filter((one) => !there.get(one.id)).map(({ copies, ...one }) => {
    const left = copies?.filter((id) => there.get(id)) ?? [];
    for (const id of left) giveChoices(db, one.id, id);
    return left.length ? { ...one, copies: left } : one;
  });
}

/** The choices of a piece that is not on file hold for a copy that stands alone. */
function giveChoices(db: DatabaseSync, from: number, to: number): void {
  if (attachChoices(db)) for (const table of MARKS) {
    const columns = columnsOf(db, table);
    db.prepare(`INSERT OR IGNORE INTO choices.${table} (link, ${columns}) SELECT ?, ${columns} FROM choices.${table} WHERE link = ?`).run(evidenceLink(to), evidenceLink(from));
  }
}

/** Before a line goes, with what its suggestions put elsewhere. Call the answer once it is gone: it gives what `added` of the line is then. */
export function piecesThatGo(db: DatabaseSync, added: string, undos: ReadonlyArray<string | null>): () => string {
  const at = new Map<number, PieceAt>(idsIn(added).map((id) => [id, "own"]));
  for (const undo of undos) if (undo?.includes('"added"')) addElsewhere(at, JSON.parse(undo) as Elsewhere);
  const gone = at.size ? beforeTheyGo(db, at) : () => [];
  return () => JSON.stringify(merged([...piecesIn(added), ...gone()]));
}
interface Elsewhere { employerEdges?: Array<{ added?: number[] }>; madeEmployer?: { added?: number[] } }
function addElsewhere(at: Map<number, PieceAt>, { employerEdges, madeEmployer }: Elsewhere): void {
  for (const edge of employerEdges ?? []) for (const id of edge.added ?? []) at.set(id, "edge");
  for (const id of madeEmployer?.added ?? []) at.set(id, "employer");
}
function merged(pieces: readonly GonePiece[]): GonePiece[] {
  const found = new Map<number, GonePiece>();
  for (const one of pieces) found.set(one.id, both(found.get(one.id), one));
  return [...found.values()];
}

/**
 * Before the owner's yes is taken back: the same for the pieces that go with it. Call the answer once they are gone. A
 * line that remembers such a piece then knows how it stood last. What the owner said of the fact, or of a piece of it, is
 * kept with the suggestion that gave it (`GoneYes`).
 */
export function piecesOfYes(db: DatabaseSync, suggestion: number, undo: Elsewhere & { nodeId?: number; added?: number[]; edge?: { id: number; added: number[] }; change?: Change }): () => void {
  const at = new Map<number, PieceAt>(), by = new Map<number, number>();
  const on = db.prepare("SELECT id FROM career_evidence WHERE target = ?"), from = (target: string, where: PieceAt): void => { for (const { id } of on.all(target) as Array<{ id: number }>) at.set(Number(id), where); };
  if (undo.edge) from(`edge:${undo.edge.id}`, "own");
  if (undo.nodeId !== undefined) {
    // A tie on a fact that goes is taken back with it, and waits by itself.
    const ties = db.prepare("SELECT id, json_extract(undo, '$.edge.added') AS added FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.edge.id') = ?");
    for (const { id } of db.prepare("SELECT id FROM career_edges WHERE from_id = ? OR to_id = ?").all(undo.nodeId, undo.nodeId) as Array<{ id: number }>) {
      from(`edge:${id}`, "own");
      for (const tie of ties.all(id) as Array<{ id: number; added: string | null }>) for (const piece of JSON.parse(tie.added ?? "[]") as number[]) by.set(piece, Number(tie.id));
    }
    from(`node:${undo.nodeId}`, "own");
  }
  addElsewhere(at, undo);
  const after = beforeTheyGo(db, at), fact = undo.nodeId !== undefined && db.prepare("SELECT 1 FROM career_nodes WHERE id = ?").get(undo.nodeId) ? undo.nodeId : undefined;
  const typed = (db.prepare("SELECT from_source AS source FROM suggestions WHERE id = ?").get(suggestion) as { source: string } | undefined)?.source.startsWith("sosia:owner/") && undo.change ? typedPrint(undo.change) : undefined;
  return () => {
    const keep = db.prepare("UPDATE auto_accepts SET added = ? WHERE id = ?"), went = after();
    for (const one of went) for (const line of linesThatRemember(db, one.on, [suggestion])) {
      if (line.id === undefined) continue;
      const pieces = piecesIn(line.added), known = pieces.find((piece) => piece.id === one.id);
      if (known) keep.run(JSON.stringify([...idsIn(line.added), ...merged([...pieces, { ...one, at: known.at }])]), line.id);
    }
    if (!attachChoices(db)) return;
    const marked = new Set(goneMarks(db, "evidence").map((mark) => mark.id)), pieces = went.filter((one) => [one.id, one.of, ...(one.copies ?? [])].some((id) => id !== undefined && marked.has(id)));
    // Also while another yes keeps the fact: that one's paper can go first.
    const ofFact = fact !== undefined && (pieces.some((one) => one.on === `node:${fact}`) || MARKS.some((table) => db.prepare(`SELECT 1 FROM choices.${table} WHERE link = ?`).get(linkOf(fact)) !== undefined));
    const known = new Map(goneYeses(db).map((yes) => [yes.suggestion, yes]));
    // The number of what they typed can be given to another suggestion.
    const mine = typed ? -undo.nodeId! : suggestion;
    for (const id of new Set([...(ofFact ? [mine] : []), ...pieces.map((one) => by.get(one.id) ?? mine)])) {
      const was = known.get(id), own = id === mine;
      keepGoneYes(db, { suggestion: id, ...(own && ofFact ? { fact } : was?.fact === undefined ? {} : { fact: was.fact }), ...(own && typed ? { typed } : {}), pieces: merged([...(was?.pieces ?? []), ...pieces.filter((one) => (by.get(one.id) ?? mine) === id)]) });
    }
  };
}

const isEmployer = (db: DatabaseSync, target: string): boolean => target.startsWith("node:") && Boolean(db.prepare("SELECT 1 FROM career_nodes WHERE id = ? AND kind = 'employer'").get(Number(target.slice("node:".length))));
/** The pieces that are out and have marks of the owner, each with the line that remembers it. */
function piecesThatWait(db: DatabaseSync): Array<{ line?: number; piece: GonePiece }> {
  const ids = attachChoices(db) ? new Set(goneMarks(db, "evidence").map((mark) => mark.id)) : new Set<number>();
  if (!ids.size) return [];
  const ofYeses = goneYeses(db).flatMap((yes) => yes.pieces.filter((piece) => ids.has(piece.id)).map((piece) => ({ piece })));
  return !hasLines(db) ? ofYeses : [...ofYeses, ...(db.prepare(`SELECT DISTINCT a.id, a.added FROM auto_accepts a, json_each(?) p WHERE instr(a.added, '{"id":' || p.value || ',') ORDER BY a.id DESC`).all(JSON.stringify([...ids])) as unknown as Remembers[])
    .flatMap((line) => piecesIn(line.added).filter((piece) => ids.has(piece.id)).map((piece) => ({ line: Number(line.id), piece })))];
}

/** A line of the log, or a yes that was taken back: that has no `id` here. */
interface Remembers { id?: number; added: string }
/** The yeses and the lines about this thing, or made from these suggestions, that remember a piece. The last one first. */
const linesThatRemember = (db: DatabaseSync, target: string, suggestions: readonly number[]): Remembers[] => [
  ...goneYeses(db).filter((yes) => suggestions.includes(yes.suggestion) || yes.pieces.some((one) => one.on === target)).map((yes) => ({ added: JSON.stringify(yes.pieces) })),
  ...(!hasLines(db) ? [] : db.prepare(
    `SELECT a.id, a.added FROM auto_accepts a
     WHERE instr(a.added, '{') AND a.id IN (SELECT accept_id FROM auto_accept_suggestions WHERE suggestion_id IN (SELECT value FROM json_each(?)) UNION SELECT id FROM auto_accepts WHERE target = ?) ORDER BY a.id DESC`,
  ).all(JSON.stringify(suggestions), target) as unknown as Remembers[]),
];

/**
 * The one answer to "which piece is this, and what did the owner last say of it", for a piece of evidence that was just
 * added and that nothing names yet. When it is one that went, on the same thing and with the same words of the same
 * source, it takes that one's number back, and with it every mark. Gives the number it has: numbers of evidence are
 * never given twice, so the old one is free or is that piece itself. Then it is made the copy it was, or is:
 * `original` is what it was copied from, if anything; a piece on a tie (`"words"`) is a copy of the first that says the same.
 */
export function sameEvidence(db: DatabaseSync, made: number, at: PieceAt, suggestions: readonly number[], original?: number | "words"): number {
  const piece = db.prepare("SELECT target, source, passage FROM career_evidence WHERE id = ?").get(made) as { target: string; source: string; passage: string };
  const print = printOfPiece(db, piece.source, piece.passage), there = db.prepare("SELECT 1 FROM career_evidence WHERE id = ?"), copied = hasCopies(db);
  const ofLines = linesThatRemember(db, piece.target, suggestions).flatMap((line) => piecesIn(line.added)).filter((one) => one.print === print && (one.at === at || one.on === piece.target));
  // A paper of a job says its employer too, and no line about the employer need know that paper.
  const known = !ofLines.length && isEmployer(db, piece.target) ? piecesThatWait(db).map(({ piece: one }) => one).filter((one) => one.print === print && one.on === piece.target) : ofLines;
  const id = known.find((one) => !there.get(one.id))?.id;
  const sameWords = (): Array<{ id: number; target: string }> => db.prepare("SELECT id, target FROM career_evidence WHERE source = ? AND passage = ? AND id <> ? ORDER BY id").all(piece.source, piece.passage, id ?? made) as Array<{ id: number; target: string }>;
  if (id === undefined) {
    const first = !copied ? undefined : original === "words" ? sameWords()[0]?.id : original;
    if (first !== undefined) makeCopy(db, made, Number(first), null);
    return made;
  }
  db.prepare("UPDATE career_evidence SET id = ? WHERE id = ?").run(id, made);
  if (!copied) return id;
  // What the log knows of it, newest last.
  const was = merged(known.filter((one) => one.id === id).reverse())[0]!;
  const others = sameWords().map((other) => ({ id: Number(other.id), was: linesThatRemember(db, other.target, []).flatMap((line) => piecesIn(line.added)).filter((one) => one.id === Number(other.id)) }));
  const back = was.of !== undefined && there.get(was.of) ? was.of : others.find((other) => other.was.some((one) => one.copies?.includes(id)))?.id;
  // Its original is still out: until that is back it stands alone, with the choices that hold for both. One that stood alone before does so again.
  if (back === undefined && was.of !== undefined && !was.alone) giveChoices(db, was.of, id);
  const of = back ?? (typeof original === "number" && !was.alone ? original : undefined);
  if (of !== undefined) makeCopy(db, id, of, was.alone ? "alone" : "copy");
  for (const copy of new Set([...(was.copies ?? []), ...others.filter((other) => other.was.some((one) => one.of === id)).map((other) => other.id)])) if (there.get(copy)) makeCopy(db, copy, originalIn(db, id) ?? id, "alone");
  return id;
}

/** Makes a piece a copy of another, and so its choices those of the original. `stood`: how it stood until now; null for a new piece. Copies of it go along, so an original is never a copy. */
function makeCopy(db: DatabaseSync, copy: number, of: number, stood: "alone" | "copy" | null): void {
  const original = Number(originalIn(db, of) ?? of);
  if (original === copy || originalIn(db, copy) !== undefined) return;
  if (stood) oneChoice(db, copy, original, stood === "alone");
  db.prepare("UPDATE piece_copy SET original_id = ? WHERE original_id = ?").run(original, copy);
  db.prepare("INSERT INTO piece_copy (copy_id, original_id) VALUES (?, ?)").run(copy, original);
}

/**
 * Two pieces that become one: what the owner said of the copy while it stood alone goes onto the original, and where
 * the two differ the narrower holds. What lets something out (public, a yes to cross) is only kept when both say it.
 * No choice is a word too, once the copy stood `alone`: then it had those of the original, and the owner took them away.
 */
function oneChoice(db: DatabaseSync, copy: number, original: number, alone: boolean): void {
  if (!attachChoices(db)) return;
  const from = evidenceLink(copy), onto = evidenceLink(original);
  if (!alone && !MARKS.some((table) => db.prepare(`SELECT 1 FROM choices.${table} WHERE link = ?`).get(from))) return;
  const { print } = infoOf(db, onto, fromGigradar(db))!;
  const seen = pieceSeen(db, from), had = pieceSeen(db, onto);
  if (seen?.seen !== had?.seen || seen?.print !== had?.print) {
    const now = seenOf(db, db, from).seen, was = seenOf(db, db, onto).seen, says = seen ?? had!;
    // One of them follows its source, now and later: public would be wider than that one day.
    if (!(seen && had) && says.seen === "public") setPieceSeen(db, onto, null, "");
    else setPieceSeen(db, onto, WIDTH[now] < WIDTH[was] ? now : was, print, says.at);
  }
  const side = pieceSide(db, from), its = pieceSide(db, onto);
  // Not the same of each: it waits until the owner looks again, and no side sees it.
  if (side && !its) setPieceSide(db, onto, side.side, side.print, side.at);
  else if (its && (side?.side !== its.side || side.print !== its.print)) setPieceSide(db, onto, its.side, "", its.at);
  db.prepare("DELETE FROM choices.crossings AS o WHERE link = ? AND NOT EXISTS (SELECT 1 FROM choices.crossings c WHERE c.link = ? AND c.side_id = o.side_id AND c.print = o.print)").run(onto, from);
  for (const table of MARKS) db.prepare(`DELETE FROM choices.${table} WHERE link = ?`).run(from);
}

/** The links of what went and can still come back with the owner's marks, since a paper that said it is still here. Forgetting asks before and after: what is no longer among them goes. */
export function marksThatWait(db: DatabaseSync): Set<string> {
  const found = new Set<string>();
  if (!attachChoices(db)) return found;
  const yeses = goneYeses(db), typed = new Set(yeses.filter((yes) => yes.typed !== undefined).map((yes) => yes.fact));
  const facts = goneMarks(db, "fact"), evidence = goneMarks(db, "evidence");
  const prints = new Set<string>();
  if (facts.length) for (const row of db.prepare("SELECT * FROM suggestions").iterate() as Iterable<unknown> as Iterable<SuggestionRow>) {
    const change = JSON.parse(row.what) as Change;
    for (const name of [change.kind === "employer" ? change.name : null, "employer" in change ? change.employer : null, change.do === "tie" ? (change.to.kind === "employer" ? change.to.name : change.to.employer) : null]) if (name) prints.add(factPrint("employer", name.trim(), null));
  }
  for (const mark of facts) if (prints.has(mark.print) || typed.has(mark.id) || saidOf(db, mark.id).length) found.add(mark.link);
  const pieces = new Set(yeses.flatMap((yes) => yes.pieces.map((one) => one.id)));
  if (evidence.length && hasLines(db)) for (const line of db.prepare("SELECT added FROM auto_accepts WHERE instr(added, '{')").all() as Array<{ added: string }>) for (const one of piecesIn(line.added)) pieces.add(one.id);
  for (const mark of evidence) if (pieces.has(mark.id)) found.add(mark.link);
  return found;
}

/** Whether any source of this twin was ever forgotten. */
export const everForgotten = (db: DatabaseSync): boolean => attachChoices(db) && db.prepare("SELECT 1 FROM choices.forgotten LIMIT 1").get() !== undefined;
/** When a thing goes for good, inside a write: the owner's marks on it go too, unless something that stays still gives it. */
export function dropMarks(db: DatabaseSync, link: string): void {
  if (attachChoices(db) && !marksThatWait(db).has(link)) dropChoicesFor(db, [link]);
}
