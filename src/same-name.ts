// "Are these one?" A yes given while a fact of the same name was known only
// from a held source made a fact of its own beside it (Undo.beside in
// record.ts): the owner is never told of the held one. Once its source is let
// go both show, and the owner is asked here. Never answered by itself, and
// never asked while either one is hidden.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { hasTable } from "./forget-twin.ts";
import { joinFacts, joinLook, undoJoin, type Side } from "./join.ts";
import { DecisionError, sayNoToFact, write } from "./record.ts";
import { statesFor } from "./state.ts";

export interface SameName {
  kind: string;
  /** The fact the owner said yes (or no) to. It is the one that is kept. */
  own: Side & { id: number };
  /** The one that came back with its source. */
  other: Side & { id: number };
  /** The owner said no to the name: "the same" then is a no to the other one too. */
  denied: boolean;
}
type Row = { id: number; kind: Side["kind"]; name: string; invalidated_at: string | null; confirmation_state: string };

const print = (own: number, other: number): string => createHash("sha256").update(JSON.stringify(["same_name", own, other])).digest("hex");

/** The pairs to ask about, oldest yes first. */
export function sameNames(db: DatabaseSync): SameName[] {
  if (!hasTable(db, "suggestions") || !hasTable(db, "joins") || !hasTable(db, "question_answers")) return [];
  const rows = db.prepare("SELECT json_extract(undo, '$.beside') AS beside FROM suggestions WHERE state = 'yes' AND json_type(undo, '$.beside') = 'array' ORDER BY id").all() as Array<{ beside: string }>;
  if (!rows.length) return [];
  const states = statesFor(db), node = db.prepare("SELECT id, kind, name, invalidated_at, confirmation_state FROM career_nodes WHERE id = ?");
  const answered = db.prepare("SELECT 1 FROM question_answers WHERE question = ? AND state = 'answered'");
  const found = new Map<string, SameName>();
  for (const [own, other] of rows.flatMap((row) => JSON.parse(row.beside) as Array<[number, number]>)) {
    const key = `${own}|${other}`, a = node.get(own) as Row | undefined, b = node.get(other) as Row | undefined;
    if (found.has(key) || !a || !b || a.invalidated_at || b.invalidated_at || a.kind !== b.kind) continue;
    const [mine, theirs] = [states({ nodeId: own }).state, states({ nodeId: other }).state];
    if (mine === "held" || theirs === "held" || theirs === "denied" || answered.get(print(own, other))) continue;
    const { keep, drop } = joinLook(db, own, other);
    found.set(key, { kind: a.kind, own: { ...keep, id: own }, other: { ...drop, id: other }, denied: mine === "denied" });
  }
  // The employers first: two jobs at one employer are easier to answer once that employer is one.
  return [...found.values()].sort((a, b) => Number(b.kind === "employer") - Number(a.kind === "employer"));
}

const pairOf = (db: DatabaseSync, own: number, other: number): SameName => {
  const pair = sameNames(db).find((one) => one.own.id === own && one.other.id === other);
  if (!pair) throw new DecisionError("decided", "This question does not wait any more. Reload Waiting");
  return pair;
};

/** The owner's answer. `same`: one fact stays, with the sources of both. Otherwise both stay, and it is not asked again. */
export function answerSameName(home: string, own: number, other: number, same: boolean, opts: { now?: string } = {}): { join?: number } {
  const now = opts.now ?? new Date().toISOString();
  if (!same) {
    write(home, (db) => {
      pairOf(db, own, other);
      db.prepare("INSERT OR REPLACE INTO question_answers (question, kind, about, answer, suggestion_ids, undo, state, answered_at) VALUES (?, 'one_or_two', ?, 'two', '[]', ?, 'answered', ?)")
        .run(print(own, other), `node:${other}`, JSON.stringify({ kind: "one_or_two", shownPrint: "", afterPrint: "" }), now);
    });
    return {};
  }
  const { denied } = write(home, (db) => pairOf(db, own, other));
  if (denied) {
    sayNoToFact(home, other, { now });
    return {};
  }
  return { join: joinFacts(home, own, other, { now: new Date(now), sameName: true }).join };
}

/** Takes an answer back: the two stand as before, and the question waits again. */
export function takeBackSameName(home: string, answer: { join: number } | { own: number; other: number }, opts: { now?: string } = {}): void {
  if ("join" in answer) undoJoin(home, answer.join, opts.now ? { now: new Date(opts.now) } : {});
  else write(home, (db) => { db.prepare("DELETE FROM question_answers WHERE question = ?").run(print(answer.own, answer.other)); });
}
