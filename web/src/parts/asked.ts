// The questions Home and an opened page ask (rt-83, PANT-4879): what stays on the screen when they are read again after an
// answer, and how "Something else" is saved. Pure but for saveOtherDates.
import { ApiError, send, type LineResult, type Question } from "../api.ts";
import type { QuestionSavedPhase } from "./Question.tsx";
import { CARD_WORDS, parseCustomDateInput } from "./card-words.ts";

/**
 * One question on the screen. "saving", "done" (its receipt) and "back" (undone, not read again yet) stay whatever the
 * server lists by then. "stale": the answer was refused because something changed; once it is no longer asked, "gone".
 */
export interface Asked<Q extends Question = Question> {
  q: Q;
  is: "open" | "saving" | "done" | "back" | "stale" | "gone";
  message?: string;
  /** Which helping of three it came with: one put off and asked again is a new one. */
  deal?: number;
  /** What the receipt of a "done" one says, for a page that is drawn anew in another place. */
  saved?: QuestionSavedPhase;
}

/** What was answered on each open page, by its link. The screen around the pages keeps it, and empties it when they close or a paper is held. */
export type AskedKeep = Map<string, Asked[]>;

export const askedOf = <Q extends Question>(questions: readonly Q[], deal = 0): Asked<Q>[] => questions.map((q) => ({ q, is: "open", deal }));

/** The same questions after a new read. `all`: the read holds every open question, so one it does not name is closed. */
export function readAgain<Q extends Question>(items: readonly Asked<Q>[], fresh: readonly Q[], all: boolean): Asked<Q>[] {
  return items.flatMap((item): Asked<Q>[] => {
    if (item.is === "done" || item.is === "gone" || item.is === "saving") return [item];
    const now = fresh.find((q) => q.question === item.q.question);
    if (now) return [{ q: now, is: "open", deal: item.deal }];
    if (!all) return [item];
    return item.is === "stale" ? [{ ...item, is: "gone" }] : [];
  });
}

export const marked = <Q extends Question>(items: readonly Asked<Q>[], question: string, is: Asked["is"], more: Pick<Asked, "message" | "saved"> = {}): Asked<Q>[] =>
  items.map((item) => (item.q.question === question ? { q: item.q, is, deal: item.deal, ...more } : item));

/** Saves dates the owner typed instead of the ones their sources give. One year needs to know which end is asked about. */
export async function saveOtherDates(question: Pick<Question, "print" | "ends">, value: string): Promise<{ takeBack: number[] }> {
  const parsed = parseCustomDateInput(value);
  if (!parsed) throw new ApiError(400, "bad_request", CARD_WORDS.datesLike);
  if (parsed.kind === "single" && question.ends === "both") throw new ApiError(400, "bad_request", CARD_WORDS.datesBothEnds);
  const dates: { from?: string; to?: string | null } =
    parsed.kind === "range"
      ? { from: parsed.from, to: parsed.to }
      : parsed.kind === "from"
        ? { from: parsed.from }
        : parsed.kind === "to"
          ? { to: parsed.to }
          : question.ends === "end"
            ? { to: parsed.at }
            : { from: parsed.at };
  const mine = (lines: LineResult[] | undefined): LineResult | undefined => lines?.find((one) => one.key === question.print);
  let reply: { lines: LineResult[] };
  try {
    reply = await send<{ lines: LineResult[] }>("POST", "/api/career-cards", { lines: [{ key: question.print, yes: true, ...dates }] });
  } catch (error) {
    const said = error instanceof ApiError && error.status === 409 ? mine((error.body as { lines?: LineResult[] } | undefined)?.lines)?.message : undefined;
    if (said && error instanceof ApiError) throw new ApiError(409, "conflict", said, error.body);
    throw error;
  }
  const saved = mine(reply.lines);
  if (saved?.state !== "saved") throw new ApiError(409, saved?.state ?? "conflict", saved?.message ?? CARD_WORDS.lineIsNew);
  return { takeBack: saved.takeBack ?? [] };
}
