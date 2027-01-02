// A small made-up twin to interview: the owner is Juno Pell, a weaver.
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { addCareerEvidence, upsertCareerNode, type CareerNodeKind } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { answerQuestion, openInterview, skipChapter, skipQuestion, viewInterview, type InterviewView } from "../interview/session.ts";
import { listSuggestions } from "../record.ts";
import { openWriting } from "../writing.ts";

export const OWNER = "Juno Pell";
export const NOW = "2026-07-01T10:00:00.000Z";

export interface Thing {
  kind: CareerNodeKind;
  name: string;
  summary?: string;
  from?: string;
  to?: string;
  confirmed?: boolean;
}

/** A twin that holds these things, each found in a made-up document. */
export function weaver(root: string, things: Thing[] = [{ kind: "project", name: "Loom board" }], mode: "own" | "mirror" = "own"): string {
  const home = path.join(root, `twin-${mode}`);
  const db = createTwin(twinDbPath(home), mode);
  setMeta(db, "owner_names", JSON.stringify([OWNER]));
  for (const thing of things) {
    const node = upsertCareerNode({ kind: thing.kind, name: thing.name, ...(thing.summary ? { summary: thing.summary } : {}), ...(thing.from ? { validFrom: thing.from } : {}), ...(thing.to ? { validTo: thing.to } : {}), ...(thing.confirmed ? { confirmationState: "owner_confirmed" as const } : {}) }, { db, now: NOW });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: "guild-list.pdf", passage: thing.name }, { db, now: NOW });
  }
  indexFacts(db);
  db.close();
  return home;
}

export function read<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

export const view = (home: string, recording: number): InterviewView => read(home, (db) => viewInterview(db, recording))!;
/** The turn of the question the window would show now. */
export const turnNow = (home: string): number => read(home, (db) => viewInterview(db, openInterview(db)?.recording ?? 0)?.question?.turn ?? 0);
type Answer = Parameters<typeof answerQuestion>[1];
/** An answer or a skip, of the question that shows. */
export const answerShown = (home: string, input: Omit<Answer, "turn">, opts: { now?: string } = {}) => answerQuestion(home, { ...input, turn: turnNow(home) }, opts);
export const skipShown = (home: string, opts: { now?: string } = {}): void => skipQuestion(home, turnNow(home), opts);
export const skipChapterShown = (home: string, opts: { now?: string } = {}): void => skipChapter(home, turnNow(home), opts);
export const waiting = (home: string) => read(home, (db) => listSuggestions(db, "waiting"));
export const all = (home: string) => read(home, (db) => listSuggestions(db));

export function writings(home: string): Array<{ source: string; id: string; state: string; text: string }> {
  const db = openWriting(home);
  try {
    return (db.prepare("SELECT source, external_id AS id, state, text FROM pieces ORDER BY id").all() as Array<{ source: string; id: string; state: string; text: string }>).map((row) => ({ ...row }));
  } finally {
    db.close();
  }
}
