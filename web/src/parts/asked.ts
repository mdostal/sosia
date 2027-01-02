// The questions Home and an opened page ask (rt-83, PANT-4879): what stays on the screen when they are read again after an
// answer. Pure.
import type { Question } from "../api.ts";
import type { QuestionSavedPhase } from "./Question.tsx";

/**
 * One question on the screen. "saving", "done" (its receipt) and "back" (undone, not read again yet) stay whatever the
 * server lists by then. "stale": the answer was refused because something changed; once it is no longer asked, "gone".
 */
export interface Asked<Q extends Question = Question> {
  q: Q;
  is: "open" | "saving" | "done" | "back" | "stale" | "gone";
  /** That an answer came too late. It stays until the question is read once more after that. */
  message?: string;
  /** Which helping of three it came with: one put off and asked again is a new one. */
  deal?: number;
  /** What the receipt of a "done" one says, for a page that is drawn anew in another place. */
  saved?: QuestionSavedPhase;
}

/** What was answered on each open page, by its link. The screen around the pages keeps it, and empties it when they close or a paper is held. */
export type AskedKeep = Map<string, Asked[]>;

export const askedOf = <Q extends Question>(questions: readonly Q[], deal = 0): Asked<Q>[] => questions.map((q) => ({ q, is: "open", deal }));

/**
 * The same questions after a new read. `all`: the read holds every open question, so one it does not name is closed.
 * `said`: the answers that may still be shown; the receipt of another goes (its paper was held, or it was taken back).
 */
export function readAgain<Q extends Question>(items: readonly Asked<Q>[], fresh: readonly Q[], all: boolean, said?: readonly string[]): Asked<Q>[] {
  return items.flatMap((item): Asked<Q>[] => {
    if (item.is === "done" && said && !said.includes(item.q.question)) {
      const back = fresh.find((q) => q.question === item.q.question);
      return back ? [{ q: back, is: "open", deal: item.deal }] : [];
    }
    if (item.is === "done" || item.is === "gone" || item.is === "saving") return [item];
    const now = fresh.find((q) => q.question === item.q.question);
    if (now) return [{ q: now, is: "open", deal: item.deal, ...(item.is === "stale" ? { message: item.message } : {}) }];
    if (!all) return [item];
    return item.is === "stale" ? [{ ...item, is: "gone" }] : [];
  });
}

export const marked = <Q extends Question>(items: readonly Asked<Q>[], question: string, is: Asked["is"], more: Pick<Asked, "message" | "saved"> = {}): Asked<Q>[] =>
  items.map((item) => (item.q.question === question ? { q: item.q, is, deal: item.deal, ...more } : item));
