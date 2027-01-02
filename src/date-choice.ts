// Which dates a choice on a card means. The card shows one choice for each pair of years its sources give, with the date
// all sources of those years allow (`sharedDate`). So a choice is a print of those years: what is kept is what it showed,
// read from everything on the line that may be shown, and not from one paper that happened to come first.
import { createHash } from "node:crypto";

import { sharedDate } from "./conflicts.ts";
import type { Change } from "./record.ts";
import { normalizedDates } from "./suggestion-identity.ts";

export interface PaperDates { from: string | null; to: string | null }
export interface Asked { from: boolean; to: boolean }
/** Who gave the dates of a choice: waiting suggestions, and facts on file. Ids only. */
export interface ChoiceSaid { s: number[]; n: number[] }

const WAYS: readonly Asked[] = [{ from: true, to: true }, { from: true, to: false }, { from: false, to: true }];
const year = (date: string | null): string => date?.slice(0, 4) ?? "";

/** The years a source gives for the ends that were asked about; null when it gives none. */
export function yearsAsked(source: PaperDates, asked: Asked): string | null {
  const from = asked.from ? year(source.from) : "", to = asked.to ? year(source.to) : "";
  return from || to ? `${from}|${to}` : null;
}

export const dateChoice = (asked: Asked, years: string): string =>
  `y.${createHash("sha256").update(JSON.stringify(["dates", asked.from, asked.to, years])).digest("hex").slice(0, 12)}`;

/** Answers kept before name one suggestion (`s<id>`) or fact (`node:<id>`) instead. */
export const isDateChoice = (answer: string): boolean => answer.startsWith("y.");

/** The sources that give the years of a choice. */
export function sourcesChosen<T extends PaperDates>(choice: string, sources: readonly T[]): T[] {
  for (const asked of WAYS) {
    const found = sources.filter((source) => {
      const years = yearsAsked(source, asked);
      return years !== null && dateChoice(asked, years) === choice;
    });
    if (found.length) return found;
  }
  return [];
}

/** The dates those sources allow together, as the card shows them. */
export function datesTogether(sources: readonly PaperDates[]): PaperDates {
  const shared = (end: "from" | "to"): string | null => sharedDate(sources.flatMap((source) => source[end] ?? []));
  return { from: shared("from"), to: shared("to") };
}

/** What a choice says now; null when nothing that may be shown gives those years any more, and the card has to ask again. */
export function datesChosen(choice: string, sources: readonly PaperDates[]): PaperDates | null {
  const found = sourcesChosen(choice, sources);
  return found.length ? datesTogether(found) : null;
}

/** Whether one of a suggestion's papers still gives the years of a choice. `sources` as they are kept: for telling, never to show. */
export function keptSays(choice: string, sources: string): boolean {
  const papers = (JSON.parse(sources) as Array<{ change?: Change }>).flatMap(({ change }): PaperDates[] => {
    const read = change && normalizedDates(change);
    return read?.do === "fact" ? [{ from: read.from ?? null, to: read.to ?? null }] : [];
  });
  return sourcesChosen(choice, papers).length > 0;
}
