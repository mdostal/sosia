// What a line of the log remembers of the evidence it once took out (rt-86), so that each piece gets its own number back.
// Kept apart from own-marks.ts: forgetting reads this too, and imports nothing that opens the folder.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/** The print of a piece of evidence, from its source and its words alone. */
export const piecePrint = (source: string, passage: string): string => createHash("sha256").update(`${source}\u0000${passage}`).digest("hex");

/** Where a piece of a line sat: on what the line is about, on the link to its employer, or on an employer the line made. */
export type PieceAt = "own" | "edge" | "employer";
/**
 * A piece that went, with a line or with the owner's yes: its number, where it sat, what it was said of, the print of its source and words,
 * the piece it was last a copy of, whether it stood alone when it went, and its own copies. Kept in `added` of the line
 * beside the numbers of what is on file, until its paper is forgotten: also while the line is in use again, since a
 * piece can stay out then, or go once more. Ids and prints, never a word.
 */
export interface GonePiece { id: number; at: PieceAt; on: string; print: string; of?: number; alone?: true; copies?: number[] }
type Added = Array<GonePiece | number>;
/** What the line has on file now. */
export const idsIn = (added: string): number[] => (JSON.parse(added) as Added).filter((one): one is number => typeof one === "number");
/** What the line remembers. */
export const piecesIn = (added: string): GonePiece[] => (added.includes("{") ? (JSON.parse(added) as Added).filter((one): one is GonePiece => typeof one === "object") : []);

/** When papers are forgotten: no line remembers anything of them. `gone`: the source and words of each passage that goes. */
export function forgetPieces(db: DatabaseSync, gone: Iterable<{ source: string; passage: string }>): void {
  const prints = new Set([...gone].map((one) => piecePrint(one.source, one.passage.trim())));
  if (!prints.size) return;
  const keep = db.prepare("UPDATE auto_accepts SET added = ? WHERE id = ?");
  for (const line of db.prepare("SELECT id, state, added FROM auto_accepts WHERE added <> '[]' AND (state = 'undone' OR instr(added, '{'))").all() as Array<{ id: number; state: string; added: string }>) {
    const left = [...(line.state === "active" ? idsIn(line.added) : []), ...piecesIn(line.added).filter((one) => !prints.has(one.print))];
    if (left.length < (JSON.parse(line.added) as unknown[]).length) keep.run(JSON.stringify(left), line.id);
  }
}
