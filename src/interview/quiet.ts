// What an interview says of a thing that only a held source gives. Sosia's own
// words only, and those name what a question is about and, in an era chapter,
// its employer (graph/interviewer.ts): an answer is the owner's, and waits with
// its own recording. Nothing is taken out of what is kept, so all of it is back
// once the source is let go.
import type { DatabaseSync } from "node:sqlite";

import { statesFor, type Piece, type Stated } from "../state.ts";
import { keptInterview, type Asked } from "./kept.ts";

export interface Quiet {
  /** The question is about a held thing. */
  question: (one: Pick<Asked, "nodeId">) => boolean;
  /** The chapter is the time at a held employer, so its title and its opening words name it. */
  chapter: (key: string) => boolean;
}

export function quietIn(db: DatabaseSync, states: (piece: Piece) => Stated): Quiet {
  const there = db.prepare("SELECT 1 FROM career_nodes WHERE id = ?");
  const held = (id: number): boolean => there.get(id) !== undefined && states({ nodeId: id }).state === "held";
  return {
    question: ({ nodeId }) => nodeId !== null && held(nodeId),
    chapter: (key) => {
      const era = /^era:(\d+)$/.exec(key);
      return era !== null && held(Number(era[1]));
    },
  };
}

/** The turns of an interview's transcript in which Sosia names a held thing: no reader shows them. Empty for any other recording. */
export function quietTurns(db: DatabaseSync, recording: number): Set<number> {
  const asked = keptInterview(db, recording)?.progress.asked ?? [];
  if (!asked.length) return new Set();
  const quiet = quietIn(db, statesFor(db));
  return new Set(asked.filter((one) => quiet.question(one) || (one.intro !== null && quiet.chapter(one.chapter))).map((one) => one.q));
}
