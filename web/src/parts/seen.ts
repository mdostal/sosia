// The three levels a piece has for anybody but the owner (so-03), in the owner's words.
import type { Seen, SeenAnswer } from "../api.ts";

export const SEEN_LEVELS: ReadonlyArray<{ seen: Seen; label: string; says: string }> = [
  { seen: "private", label: "Private", says: "Nobody but you sees it, or that it is there." },
  { seen: "described", label: "May be described", says: "The skill and its proof may be told, not the words." },
  { seen: "public", label: "Public", says: "Its words may be shown, with their source." },
];

export const seenLabel = (seen: Seen): string => SEEN_LEVELS.find((level) => level.seen === seen)!.label;

/** Where a piece's level comes from, in a few words. */
export function seenFrom(answer: SeenAnswer): string {
  if (answer.again) return "Its words changed since you chose, so it is private until you look again.";
  if (answer.from === "skill") return "A skill's name and proof may be told until you make it private. Each piece behind it has its own level.";
  if (answer.from === "piece") return "You chose this for this piece.";
  if (answer.from === "source") return "It follows the choice for its whole source.";
  return answer.seen === "public" ? "It was public where it came from, so it is public until you say otherwise." : "New pieces are private until you say otherwise.";
}
