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
import { lifeOf, LIFE_MARKS, type LifeMark } from "./graph/life.ts";
import { infoOf } from "./sides.ts";
import { fromGigradar } from "./state.ts";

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
