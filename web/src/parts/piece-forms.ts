// What the two forms of an opened page leave behind (rt-85): a receipt with its Undo, kept while the page is read again
// and while the owner looks at another page and comes back. Pure.
import type { SaidWhere } from "../api/say-where.ts";

export interface Ends {
  keep: { link: string; name: string };
  drop: { link: string; name: string };
}
export type Receipt =
  | { kind: "said"; said: SaidWhere }
  | { kind: "unsaid"; said: SaidWhere }
  | ({ kind: "joined"; join: number; staysAt?: string } & Ends)
  | ({ kind: "apart" } & Ends);
/** By the link of the page it stands on. Another map: a paper was held or forgotten, and every receipt goes. */
export type FormsKeep = Map<string, Receipt>;

export const factId = (link: string): number => Number(link.slice("sosia:fact/".length));
/** Two names that differ in nothing but how they are written come first: that is what the owner looks for. */
const squashed = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export function found<T extends { name: string }>(all: readonly T[], typed: string, also: (one: T) => string, like?: string): T[] {
  const wanted = typed.trim().toLowerCase();
  const hits = wanted ? all.filter((one) => `${one.name} ${also(one)}`.toLowerCase().includes(wanted)) : [...all];
  if (like === undefined) return hits;
  const near = (one: T): number => (squashed(one.name) === squashed(like) ? 0 : 1);
  return hits.sort((a, b) => near(a) - near(b));
}
