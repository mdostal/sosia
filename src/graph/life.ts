// rt-21. A skill or a project may be marked work, outside work, or both.
// No mark means not said. Nothing here guesses a mark from a job, a title or a side name.
// Years count what was done: dates on the piece, dates on projects it was practiced in,
// or the owner's own word ("since 2009"). A job title never counts.

export const LIFE_MARKS = ["work", "outside", "both"] as const;
export type LifeMark = (typeof LIFE_MARKS)[number];
export const NOT_SAID = "Work or outside work has not been said.";
export const OWN_WORD = "Their own word.";

export function lifeOf(attributes: Record<string, unknown> | null | undefined): LifeMark | null {
  const value = attributes?.life;
  return value === "work" || value === "outside" || value === "both" ? value : null;
}

export function lifeWords(mark: LifeMark | null): string {
  if (mark === "work") return "Work.";
  if (mark === "outside") return "Outside work.";
  if (mark === "both") return "Work and outside work.";
  return NOT_SAID;
}

/** A work or outside ask leaves out only an explicit other mark. No mark is not a no. Both is on either side. */
export function shownOn(mark: LifeMark | null, asks: "work" | "outside" | null): boolean {
  if (!asks || !mark || mark === "both") return true;
  return mark === asks;
}

const yearOf = (text: string | null | undefined): number | null => {
  const match = text && /^(\d{4})/.exec(text.trim());
  return match ? Number(match[1]) : null;
};

export interface Practice {
  years: number | null;
  lastUse: string | null;
  /** Set only when the span rests on the owner's own word. */
  words: string | null;
}

/**
 * Years and last use from what was done. `pieces` are projects, courses and the like, never roles or employers.
 * A job's dates passed in by mistake are ignored: this function does not read titles or roles.
 */
export function practiceSpan(
  node: { validFrom: string | null; validTo: string | null; lastPracticedAt: string | null; attributes: Record<string, unknown> },
  pieces: ReadonlyArray<{ from: string | null; to: string | null }>,
  now: string,
): Practice {
  const own = node.attributes.sinceOwn === true && typeof node.attributes.since === "string" ? node.attributes.since.trim() : null;
  const starts = [own, node.validFrom, ...pieces.map((piece) => piece.from)].map(yearOf).filter((year): year is number => year !== null);
  const lastCandidates = [node.lastPracticedAt, node.validTo, own, ...pieces.map((piece) => piece.to)].filter((value): value is string => Boolean(value && value.trim()));
  const lastUse = lastCandidates.sort((a, b) => a.localeCompare(b)).at(-1) ?? null;
  const ended = node.validTo || pieces.some((piece) => piece.to) || (node.lastPracticedAt && node.lastPracticedAt !== own);
  const endYear = ended ? yearOf(lastUse) ?? yearOf(now) : yearOf(now);
  const startYear = starts.length ? Math.min(...starts) : null;
  const years = startYear !== null && endYear !== null ? Math.max(0, endYear - startYear) : null;
  return { years: starts.length ? years : null, lastUse, words: own ? OWN_WORD : null };
}
