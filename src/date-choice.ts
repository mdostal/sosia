// Which dates a choice on a card means. One suggestion can rest on several papers that give different dates, so its
// number alone does not say which: a choice is the suggestion and a print of the years asked about, never the words.
import { createHash } from "node:crypto";

import { sharedDate } from "./conflicts.ts";
import type { Change } from "./record.ts";
import { normalizedDates } from "./suggestion-identity.ts";

export interface PaperDates { from: string | null; to: string | null }
export interface Asked { from: boolean; to: boolean }

const WAYS: readonly Asked[] = [{ from: true, to: true }, { from: true, to: false }, { from: false, to: true }];
const year = (date: string | null): string => date?.slice(0, 4) ?? "";

/** The years a paper gives for the ends that were asked about; null when it gives none. */
export function yearsAsked(paper: PaperDates, asked: Asked): string | null {
  const from = asked.from ? year(paper.from) : "", to = asked.to ? year(paper.to) : "";
  return from || to ? `${from}|${to}` : null;
}

const printOf = (suggestion: number, asked: Asked, years: string): string =>
  createHash("sha256").update(JSON.stringify(["dates", suggestion, asked.from, asked.to, years])).digest("hex").slice(0, 12);

export const dateChoice = (suggestion: number, asked: Asked, years: string): string => `s${suggestion}.${printOf(suggestion, asked, years)}`;

/** The suggestion a choice is of, and its print. An answer kept before there were prints has none: it meant the suggestion's own dates. */
export function suggestionOf(choice: string): { id: number; print: string | null } | null {
  const [, id, print] = /^s(\d+)(?:\.([0-9a-f]{12}))?$/.exec(choice) ?? [];
  return id === undefined ? null : { id: Number(id), print: print ?? null };
}

/** The papers of that suggestion a choice means. */
export function papersChosen(choice: string, own: PaperDates, papers: readonly PaperDates[]): PaperDates[] {
  const of = suggestionOf(choice);
  if (!of) return [];
  if (of.print === null) return [own];
  for (const asked of WAYS) {
    const found = papers.filter((paper) => {
      const years = yearsAsked(paper, asked);
      return years !== null && printOf(of.id, asked, years) === of.print;
    });
    if (found.length) return found;
  }
  return [];
}

/** The dates a choice means, as its label shows them; null when no paper that may be shown says them any more. */
export function datesChosen(choice: string, own: PaperDates, papers: readonly PaperDates[]): PaperDates | null {
  const found = papersChosen(choice, own, papers);
  if (!found.length) return null;
  const shared = (end: "from" | "to"): string | null => sharedDate(found.flatMap((paper) => paper[end] ?? []));
  return { from: shared("from"), to: shared("to") };
}

/** The dates each paper of a kept suggestion gives, held ones too: only for telling what was chosen, never to show. */
export function papersKept(what: string, sources: string | null): { own: PaperDates; papers: PaperDates[] } {
  const dates = (change: Change): PaperDates => {
    const read = normalizedDates(change);
    return read.do === "fact" ? { from: read.from ?? null, to: read.to ?? null } : { from: null, to: null };
  };
  const own = JSON.parse(what) as Change, kept = JSON.parse(sources ?? "[]") as Array<{ change?: Change }>;
  return { own: dates(own), papers: (kept.length ? kept : [{}] as Array<{ change?: Change }>).map((paper) => dates(paper.change ?? own)) };
}
