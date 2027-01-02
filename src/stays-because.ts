// Why an answer to a question cannot be taken back (rt-83), by why something it changed has to stay. It says what to do
// first only where that can be done: a yes on a card, or by judging a line right, can be taken back. A yes or a no given
// to the fact itself cannot. It never says that the thing came in with the answer: it can be there without it too.
import type { DatabaseSync } from "node:sqlite";

import { hasTable, joinedAway } from "./joined.ts";

export const LATER_RESTS_ON_LINE = "A later change rests on this line; take that one back first.";
export const YES_FIRST = "Undo would change something you said yes to. Take that yes back first.";
const YES_STAYS = "Undo would change something you said yes to. That yes cannot be taken back, so your answer stays.";
const NO_STAYS = "Undo would change something you said no to. That no cannot be taken back, so your answer stays.";
const NO_BY_ANSWER = "Undo would change something you said no to with another answer. Take that answer back first.";
const JOINED = "Undo would change something that is joined with another. Undo that join first.";
const EDITED = "Undo would change something you changed since. Take that change back first.";

interface Said { target: string; confirmed: boolean; gone: string | null }
const one = (db: DatabaseSync, sql: string, ...args: Array<string | number>): boolean => db.prepare(sql).get(...args) !== undefined;

/** A fact with its ties and the facts at their other ends, or a tie: where the word of the owner's can stand. The thing itself comes first. */
function around(db: DatabaseSync, target: string): Said[] {
  const [of, raw] = target.split(":") as [string, string], id = Number(raw);
  const node = db.prepare("SELECT confirmation_state AS state, invalidated_at AS gone FROM career_nodes WHERE id = ?"), edge = db.prepare("SELECT confirmation_state AS state, invalidated_at AS gone FROM career_edges WHERE id = ?");
  const look = (what: "node" | "edge", number: number): Said[] => { const row = (what === "node" ? node : edge).get(number) as { state: string; gone: string | null } | undefined; return row ? [{ target: `${what}:${number}`, confirmed: row.state === "owner_confirmed", gone: row.gone }] : []; };
  if (of === "edge") return look("edge", id);
  const ties = db.prepare("SELECT id, from_id, to_id FROM career_edges WHERE from_id = ?1 OR to_id = ?1 ORDER BY id").all(id) as Array<{ id: number; from_id: number; to_id: number }>;
  // What rests on a firm is at the other end of a tie to it. What a job rests on is not changed with it.
  return [...look("node", id), ...ties.flatMap((tie) => look("edge", Number(tie.id))), ...ties.filter((tie) => Number(tie.to_id) === id).flatMap((tie) => look("node", Number(tie.from_id)))];
}

/** Whether every yes to this can be taken back: none was given to the fact itself, or came with an import. */
function yesCanGo(db: DatabaseSync, target: string): boolean {
  const [of, raw] = target.split(":") as [string, string], id = Number(raw);
  const judged = (db.prepare("SELECT DISTINCT json_extract(undo, '$.right.evidence') AS id FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.right.target') = ?").all(target) as Array<{ id: number }>).map((row) => Number(row.id));
  if (of === "node" && one(db, "SELECT 1 FROM career_evidence WHERE target = ? AND source_kind = 'owner' AND source = ? AND id NOT IN (SELECT value FROM json_each(?))", target, `sosia:fact/${id}`, JSON.stringify(judged))) return false;
  const card = of === "node" ? "json_extract(undo, '$.nodeId') = ?" : "(json_extract(undo, '$.edge.id') = ? OR EXISTS (SELECT 1 FROM json_each(undo, '$.employerEdges') e WHERE json_extract(e.value, '$.id') = ?))";
  return judged.length > 0 || one(db, `SELECT 1 FROM suggestions WHERE state = 'yes' AND accepted_by IS NOT 'auto' AND ${card}`, ...(of === "node" ? [id] : [id, id]));
}
/** Whether an answer of the owner's took this off file, so that it comes back with that answer. */
const goneByAnswer = (db: DatabaseSync, { target }: Said): boolean =>
  target.startsWith("node:") && hasTable(db, "question_answers") && one(db, "SELECT 1 FROM question_answers WHERE state = 'answered' AND (json_extract(undo, '$.invalidatedFactId') = ?1 OR (json_type(undo, '$.no') = 'object' AND json_extract(undo, '$.pair[1]') = ?1))", Number(target.slice("node:".length)));

const yesWords = (db: DatabaseSync, said: readonly Said[]): string => (said.length && said.every(({ target }) => yesCanGo(db, target)) ? YES_FIRST : YES_STAYS);
/** What was joined into another is off file as well, and nobody said no to it. A tie goes with its end. */
function joined(db: DatabaseSync, { target }: Said, away: ReadonlySet<number>): boolean {
  const [of, raw] = target.split(":") as [string, string], id = Number(raw);
  if (of === "node") return away.has(id);
  const tie = db.prepare("SELECT from_id, to_id FROM career_edges WHERE id = ?").get(id) as { from_id: number; to_id: number } | undefined;
  return tie !== undefined && (away.has(Number(tie.from_id)) || away.has(Number(tie.to_id)));
}
function noWords(db: DatabaseSync, said: readonly Said[]): string {
  const away = joinedAway(db), no = said.filter((one) => !joined(db, one, away));
  if (said.length && !no.length) return JOINED;
  return no.length && no.every((one) => goneByAnswer(db, one)) ? NO_BY_ANSWER : NO_STAYS;
}

/** `reason`: as `giveBackIn` gives it, for what it could not give back. */
export function staysBecause(db: DatabaseSync, { target, reason }: { target: string; reason: string }): string {
  if (reason.endsWith("undo the join first")) return JOINED;
  if (reason === "edited by the owner") return EDITED;
  const all = around(db, target), yes = all.filter((one) => one.confirmed && !one.gone), no = all.filter((one) => one.gone);
  // Their word on the thing itself is why, whatever they said of what is tied to it.
  const nearest = (some: readonly Said[]): readonly Said[] => (some[0]?.target === target ? [some[0]] : some);
  if (reason === "confirmed by the owner") return yesWords(db, nearest(yes));
  if (reason === "you said no to it since") return noWords(db, nearest(no));
  // Something rests on it that they said yes to: no later change that can be taken back.
  return yes.length && !yes.every(({ target: on }) => yesCanGo(db, on)) ? YES_STAYS : LATER_RESTS_ON_LINE;
}

/** Why, when it is the fact the answer was about that stands in the way: they said yes to it since, or it is off file. */
export function factStays(db: DatabaseSync, fact: number): string {
  const [said] = around(db, `node:${fact}`);
  if (!said) return LATER_RESTS_ON_LINE;
  return said.gone ? noWords(db, [said]) : said.confirmed ? yesWords(db, [said]) : LATER_RESTS_ON_LINE;
}
