// What an interview keeps between two questions (story so-24), and how it is
// read. A leaf: index-recordings.ts, record.ts and forgetting read it too, so
// it imports nothing that opens the twin.
import type { DatabaseSync } from "node:sqlite";

import type { CareerDepthProfile, InterviewChapter, InterviewProbeKind } from "../graph/interviewer.ts";
import type { CareerFacet, CareerNodeKind } from "../graph/schema.ts";

/** The source of a recording that is an interview Sosia led. */
export const INTERVIEW = "interview";
/** Who the questions are under in the transcript. The owner is never under this name. */
export const ASKER = "Sosia";

/** A chapter and how far it got. */
export interface ChapterProgress extends InterviewChapter {
  status: "pending" | "done" | "skipped";
  asked: number;
}

/** One question asked, and what came of it. `q` and `a` are turn numbers in the recording. */
export interface Asked {
  q: number;
  a: number | null;
  nodeId: number | null;
  nodeName: string | null;
  facet: CareerFacet | null;
  probe: InterviewProbeKind;
  chapter: string;
  intro: string | null;
  /** As kept: without words of other sources (session.ts, withoutQuotes). */
  text: string;
  choices?: string[];
  followUp?: true;
  how: "waiting" | "answered" | "skipped" | "moved on";
  takenBack?: true;
  /** Passed over because what it is about became held while it waited. Not asked, so it can be asked again once that is let go. */
  passed?: true;
  /** Every chapter as it stood while this question waited: asked, status, how many things. For taking the answer back. */
  before: Array<[number, ChapterProgress["status"], number]>;
}

export interface Progress {
  /** The interview's own id: the recording's external id, and the thread its answers share in writing.db. */
  id: string;
  chapters: ChapterProgress[];
  asked: Asked[];
  /** Probe keys the owner skipped. Never asked again, in later interviews either. */
  skipped: string[];
  /** Answers whose own words are not suggested yet, as the interview is held. */
  unsuggested: number[];
  /** Answers the owner's model has not read. */
  unread: number[];
  /** What the owner said an answer was about, by its turn number. */
  names: Record<string, { kind: CareerNodeKind; name: string }>;
}

export interface Kept {
  recording: number;
  depth: CareerDepthProfile;
  state: "going" | "paused" | "done";
  startedAt: string;
  updatedAt: string;
  progress: Progress;
}

const hasInterviews = (db: DatabaseSync): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'interviews'").get());

/** Every interview, newest first. */
export function keptInterviews(db: DatabaseSync): Kept[] {
  if (!hasInterviews(db)) return [];
  const rows = db.prepare("SELECT * FROM interviews ORDER BY recording_id DESC").all() as Array<{ recording_id: number; depth: CareerDepthProfile; state: Kept["state"]; progress: string; started_at: string; updated_at: string }>;
  return rows.map((row) => ({ recording: Number(row.recording_id), depth: row.depth, state: row.state, startedAt: row.started_at, updatedAt: row.updated_at, progress: JSON.parse(row.progress) as Progress }));
}

export const keptInterview = (db: DatabaseSync, recording: number): Kept | null => keptInterviews(db).find((kept) => kept.recording === recording) ?? null;

/** The turn numbers of one interview that the owner took back, with the questions asked after them. */
export function takenBackIn(db: DatabaseSync, recording: number): Set<number> {
  const asked = keptInterview(db, recording)?.progress.asked ?? [];
  return new Set(asked.filter((one) => one.takenBack).flatMap((one) => (one.a === null ? [one.q] : [one.q, one.a])));
}
