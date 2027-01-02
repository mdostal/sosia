// What a line of the log remembers of the evidence it once took out (rt-86), so that each piece gets its own number back.
// Kept apart from own-marks.ts: forgetting reads this too, and imports nothing that opens the folder.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/** The print of a piece of evidence, from its source and its words alone. */
export const piecePrint = (source: string, passage: string): string => createHash("sha256").update(`${source}\u0000${passage}`).digest("hex");
/** The paper or recording a source names, as its table and number; undefined for the owner's own words. */
export const paperIn = (source: string): string | undefined => /^sosia:((?:document|recording)\/\d+)(?:#|$)/.exec(source)?.[1];

/** Where a piece of a line sat: on what the line is about, on the link to its employer, or on an employer the line made. */
export type PieceAt = "own" | "edge" | "employer";
/**
 * A piece that went, with a line or with the owner's yes: its number, where it sat, what it was said of, the print of its source and words,
 * the piece it was last a copy of, whether it stood alone when it went, and its own copies. Kept in `added` of the line
 * beside the numbers of what is on file, until its paper is forgotten: also while the line is in use again, since a
 * piece can stay out then, or go once more. Ids and prints, never a word. `paper`: where it came from, by number; a piece
 * from before that was kept has none.
 */
export interface GonePiece { id: number; at: PieceAt; on: string; print: string; of?: number; alone?: true; copies?: number[]; paper?: string }
type Added = Array<GonePiece | number>;
/** What the line has on file now. */
export const idsIn = (added: string): number[] => (JSON.parse(added) as Added).filter((one): one is number => typeof one === "number");
/** What the line remembers. */
export const piecesIn = (added: string): GonePiece[] => (added.includes("{") ? (JSON.parse(added) as Added).filter((one): one is GonePiece => typeof one === "object") : []);

/**
 * What a yes of the owner leaves when they take it back, so that what they said of it finds it again: the number its fact
 * had and its pieces. Under `gone:<suggestion>` in twin_meta, until its paper is forgotten. A thing the owner typed has no
 * paper and its suggestion goes, so a print of its name (`typed`, with its employer) tells it, and `name` is that of the kind and the name alone
 * (kept-names.ts); `suggestion` is the number of the fact below zero.
 */
export interface GoneYes { fact?: number; typed?: string; name?: string; pieces: GonePiece[] }
const YES = "gone:";
const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
export const goneYeses = (db: DatabaseSync): Array<GoneYes & { suggestion: number }> =>
  !hasTable(db, "twin_meta") ? [] : (db.prepare(`SELECT key, value FROM twin_meta WHERE key >= '${YES}' AND key < 'gone;' ORDER BY CAST(substr(key, ${YES.length + 1}) AS INTEGER) DESC`).all() as Array<{ key: string; value: string }>)
    .map((row) => ({ suggestion: Number(row.key.slice(YES.length)), ...(JSON.parse(row.value) as GoneYes) }));
export function keepGoneYes(db: DatabaseSync, { suggestion, ...yes }: GoneYes & { suggestion: number }): void {
  if (yes.fact === undefined && !yes.pieces.length) db.prepare("DELETE FROM twin_meta WHERE key = ?").run(`${YES}${suggestion}`);
  else db.prepare("INSERT INTO twin_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(`${YES}${suggestion}`, JSON.stringify(yes));
}

/**
 * When papers are forgotten: nothing remembers anything of them. `gone`: the source and words of each passage that goes;
 * `papers`: their links; `going`: the suggestions that go whole.
 */
export function forgetPieces(db: DatabaseSync, gone: Iterable<{ source: string; passage: string }>, papers: readonly string[], going: ReadonlySet<number>): void {
  const prints = new Set([...gone].map((one) => piecePrint(one.source, one.passage.trim()))), from = new Set(papers.flatMap((link) => paperIn(link) ?? []));
  const stays = (one: GonePiece): boolean => !prints.has(one.print) && !(one.paper !== undefined && from.has(one.paper));
  for (const yes of goneYeses(db)) {
    if (going.has(yes.suggestion)) keepGoneYes(db, { suggestion: yes.suggestion, pieces: [] });
    else if (!yes.pieces.every(stays)) keepGoneYes(db, { ...yes, pieces: yes.pieces.filter(stays) });
  }
  const keep = db.prepare("UPDATE auto_accepts SET added = ? WHERE id = ?");
  for (const line of db.prepare("SELECT id, state, added FROM auto_accepts WHERE added <> '[]' AND (state = 'undone' OR instr(added, '{'))").all() as Array<{ id: number; state: string; added: string }>) {
    const left = [...(line.state === "active" ? idsIn(line.added) : []), ...piecesIn(line.added).filter(stays)];
    if (left.length < (JSON.parse(line.added) as unknown[]).length) keep.run(JSON.stringify(left), line.id);
  }
}
