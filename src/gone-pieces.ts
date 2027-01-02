// What a line of the log remembers of its evidence while it is undone (rt-86), so that each piece gets its own number back.
// Kept apart from own-marks.ts: forgetting reads this too, and imports nothing that opens the folder.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/** The print of a piece of evidence, from its source and its words alone. */
export const piecePrint = (source: string, passage: string): string => createHash("sha256").update(`${source}\u0000${passage}`).digest("hex");

/** Where a piece of a line sat: on what the line is about, on the link to its employer, or on an employer the line made. */
export type PieceAt = "own" | "edge" | "employer";
/** A piece that went with a line: its number, where it sat, the print of its source and words, the piece it was a copy of, and its own copies that stayed. Kept in `added` of the line while that is undone. Ids and prints, never a word. */
export interface GonePiece { id: number; at: PieceAt; print: string; of?: number; copies?: number[] }
export const piecesIn = (added: string): GonePiece[] => (JSON.parse(added) as Array<GonePiece | number>).filter((one): one is GonePiece => typeof one === "object");

/** When papers are forgotten: an undone line remembers nothing of them. `gone`: the source and words of each passage that goes. */
export function forgetPieces(db: DatabaseSync, gone: Iterable<{ source: string; passage: string }>): void {
  const prints = new Set([...gone].map((one) => piecePrint(one.source, one.passage.trim())));
  if (!prints.size) return;
  const keep = db.prepare("UPDATE auto_accepts SET added = ? WHERE id = ?");
  for (const line of db.prepare("SELECT id, added FROM auto_accepts WHERE state = 'undone' AND added <> '[]'").all() as Array<{ id: number; added: string }>) {
    const left = piecesIn(line.added).filter((one) => !prints.has(one.print));
    if (left.length < (JSON.parse(line.added) as unknown[]).length) keep.run(JSON.stringify(left), line.id);
  }
}
