// "Are these one?" A yes given while a fact of the same name was known only
// from a held source made a fact of its own beside it (Undo.beside in
// record.ts): the owner is never told of the held one. Once its source is let
// go both show, and the owner is asked here. Never answered by itself, and
// never asked while either one is hidden.
import type { DatabaseSync } from "node:sqlite";

import { hasTable } from "./forget-twin.ts";
import { joinFacts, joinLook, undoJoin, type Side } from "./join.ts";
import { tellFill, type Told } from "./join-fill.ts";
import { DecisionError, keepCertificatesOne, sayNoInto, takeBackSecondNo, write } from "./record.ts";
import { sourceHolds } from "./recording-hold.ts";
import { sameAnswers, samePrint as print, type SameAnswer } from "./same-name-key.ts";
import { factHidden, statesFor } from "./state.ts";

export interface SameName {
  kind: string;
  /** The fact the owner said yes (or no) to. It is the one that is kept. */
  own: Side & { id: number };
  /** The one that came back with its source. */
  other: Side & { id: number };
  /** The owner said no to the name: "the same" then is a second no, to the other one. */
  denied: boolean;
  /** They said no to the name and yes to the one that came back: no one answer covers both, so "the same" is not offered. */
  onlyTwo: boolean;
  /** What the kept fact would get from the other one, since it has none. The level comes without the owner's yes. */
  takes: Told[];
  /** What the other one says differently. The kept one's own stays. */
  differs: Told[];
}
type Row = { id: number; kind: Side["kind"]; name: string; invalidated_at: string | null; confirmation_state: string };

/** The pairs to ask about, oldest yes first. */
export function sameNames(db: DatabaseSync): SameName[] {
  if (!hasTable(db, "suggestions") || !hasTable(db, "joins") || !hasTable(db, "question_answers")) return [];
  const rows = db.prepare("SELECT json_extract(undo, '$.beside') AS beside FROM suggestions WHERE state = 'yes' AND json_type(undo, '$.beside') = 'array' ORDER BY id").all() as Array<{ beside: string }>;
  if (!rows.length) return [];
  const holds = sourceHolds(db), states = statesFor(db, holds), node = db.prepare("SELECT id, kind, name, invalidated_at, confirmation_state FROM career_nodes WHERE id = ?");
  const answered = db.prepare("SELECT 1 FROM question_answers WHERE question = ? AND state = 'answered'");
  const found = new Map<string, SameName>();
  for (const [own, other] of rows.flatMap((row) => JSON.parse(row.beside) as Array<[number, number]>)) {
    const key = `${own}|${other}`, a = node.get(own) as Row | undefined, b = node.get(other) as Row | undefined;
    if (found.has(key) || !a || !b || a.invalidated_at || b.invalidated_at || a.kind !== b.kind) continue;
    const [mine, theirs] = [states({ nodeId: own }).state, states({ nodeId: other }).state];
    if (factHidden(states, own) || factHidden(states, other) || theirs === "denied" || answered.get(print(own, other))) continue;
    const { keep, drop } = joinLook(db, own, other);
    found.set(key, { kind: a.kind, own: { ...keep, id: own }, other: { ...drop, id: other }, denied: mine === "denied", onlyTwo: mine === "denied" && b.confirmation_state === "owner_confirmed", ...(mine === "denied" ? { takes: [], differs: [] } : tellFill(db, own, other, { states, holds })) });
  }
  // The employers first: two jobs at one employer are easier to answer once that employer is one.
  return [...found.values()].sort((a, b) => Number(b.kind === "employer") - Number(a.kind === "employer"));
}

const pairOf = (db: DatabaseSync, own: number, other: number): SameName => {
  const pair = sameNames(db).find((one) => one.own.id === own && one.other.id === other);
  if (!pair) throw new DecisionError("decided", "This question does not wait any more. Reload Waiting");
  return pair;
};

const keepAnswer = (db: DatabaseSync, own: number, other: number, answer: "one" | "two", now: string, no?: SameAnswer["no"]): void => {
  const undo: SameAnswer = { kind: "one_or_two", shownPrint: "", afterPrint: "", pair: [own, other], ...(no ? { no } : {}) };
  db.prepare("INSERT OR REPLACE INTO question_answers (question, kind, about, answer, suggestion_ids, undo, state, answered_at) VALUES (?, 'one_or_two', ?, ?, '[]', ?, 'answered', ?)").run(print(own, other), `node:${other}`, answer, JSON.stringify(undo), now);
};

/**
 * The owner's answer. `same`: one fact stays, with the sources of both and what it lacked of the other; for a name the
 * owner said no to, it is a second no, to the other fact. Otherwise both stay, and it is not asked again.
 */
export function answerSameName(home: string, own: number, other: number, same: boolean, opts: { now?: string } = {}): { join?: number } {
  const now = opts.now ?? new Date().toISOString();
  if (!same) {
    write(home, (db) => {
      pairOf(db, own, other);
      keepAnswer(db, own, other, "two", now);
    });
    return {};
  }
  const denied = write(home, (db) => {
    const pair = pairOf(db, own, other);
    if (pair.onlyTwo) throw new DecisionError("decided", "You said no to one of these and yes to the other, so they stay two. Nothing was changed.");
    if (pair.denied) keepAnswer(db, own, other, "one", now, { was: sayNoInto(db, other, now), at: now });
    return pair.denied;
  });
  if (denied) return {};
  return { join: joinFacts(home, own, other, { now: new Date(now), sameName: true }).join };
}

/** Takes an answer back, a second no too: the two stand as before, and the question waits again. */
export function takeBackSameName(home: string, answer: { join: number } | { own: number; other: number }, opts: { now?: string } = {}): void {
  if ("join" in answer) undoJoin(home, answer.join, opts.now ? { now: new Date(opts.now) } : {});
  else write(home, (db) => keepCertificatesOne(db, () => {
    const said = sameAnswers(db).find(({ pair: [own, other] }) => own === answer.own && other === answer.other);
    if (said) takeBackSecondNo(db, said);
    db.prepare("DELETE FROM question_answers WHERE question = ?").run(print(answer.own, answer.other));
  }));
}
