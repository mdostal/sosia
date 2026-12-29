// One piece's side (story so-17): a side of its own, or its source's, and the
// other sides the owner lets see it. The Sides screen and the source panel
// both show it. A piece without a side has nothing to let into another.
import type { PieceSide, Side } from "../api.ts";

export const sideName = (sides: Side[], id: number | null): string => (id === null ? "No side" : (sides.find((s) => s.id === id)?.name ?? "not on file"));

/** Where the piece is now, and why, in a few words. */
export function pieceWhere(sides: Side[], piece: PieceSide): string {
  if (piece.skill) return "A skill belongs to every side.";
  if (piece.again) return "It changed since you chose. Until you choose again, no side sees it.";
  if (piece.side === null) return "It waits for a side. Until then no side sees it.";
  return piece.from === "piece" ? `In ${sideName(sides, piece.side)}, its own side.` : `In ${sideName(sides, piece.side)}, as its source.`;
}

export function PieceSideChoice({ piece, label, sides, onSide, onCross }: { piece: PieceSide; label?: string; sides: Side[]; onSide: (side: number | null) => void; onCross: (side: Side, yes: boolean) => void }) {
  if (piece.skill) return null;
  return (
    <span className="rw-do">
      <select aria-label={label ?? `Side for ${piece.title}`} value={piece.from === "piece" && piece.side !== null ? String(piece.side) : ""} onChange={(event) => onSide(event.target.value === "" ? null : Number(event.target.value))}>
        <option value="">{piece.sourceSide === null ? "No side" : `As its source: ${sideName(sides, piece.sourceSide)}`}</option>
        {sides.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      {piece.side !== null &&
        sides
          .filter((s) => s.id !== piece.side)
          .map((s) => {
            const yes = piece.crosses.includes(s.id);
            return (
              <button key={s.id} type="button" className={`o mo-press${yes ? " on" : ""}`} aria-pressed={yes} aria-label={`${s.name} may see ${piece.title}`} onClick={() => onCross(s, !yes)}>
                {s.name} may see it
              </button>
            );
          })}
    </span>
  );
}
