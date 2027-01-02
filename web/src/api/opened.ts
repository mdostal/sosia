// Types and client helper for GET /api/opened/:id (story rt-78, PANT-4873).
import { get } from "../api.ts";
import type { Question, QuestionPlace } from "./card-questions.ts";

export type OpenedPieceState = "held" | "denied" | "yes" | "gigradar" | "taken_in" | "waits";

export type OpenedFactKind =
  | "employer"
  | "role"
  | "project"
  | "skill"
  | "concept"
  | "methodology"
  | "domain"
  | "deployment"
  | "outcome"
  | "client"
  | "education"
  | "certification"
  | "coursework"
  | "milestone";

export interface OpenedLine {
  name: string | null;
  link: string;
  suggestion?: string;
  state: OpenedPieceState;
  takenIn: boolean;
  from: string | null;
  to: string | null;
  sources: number[];
  ownWord?: boolean;
  conflict?: Question;
  endDisputed?: boolean;
  /** Of a project: the first line of what was built. */
  summary?: string;
  /** An employer the owner was at more than once, and nothing on file says in which stay. */
  noStay?: boolean;
  under?: OpenedGroup[];
  /** Tied to more than one of the role's employers: all of them, by name. */
  ats?: string[];
  /** Another line in the same list has this name. */
  sameName?: string;
}

export type GroupKind = "roles" | "projects" | "technologies" | "clients" | "certificates" | "results" | "employers" | "talks" | "others";

export interface OpenedGroup {
  kind: GroupKind;
  /** On a role's page: tied to this employer and to no role. */
  at?: string;
  atId?: number;
  lines: OpenedLine[];
}

/** A fact a sentence of the head names and links to; a role at several employers comes with them. */
export interface OpenedPlace {
  id: number;
  kind: string;
  name: string;
  at?: OpenedPlace[];
  /** Only where a technology was used: when, and whether every tie that says so still waits. */
  spans?: Array<{ from: string | null; to: string | null }>;
  waits?: boolean;
}

export interface Opened {
  fact: {
    id: number;
    link: string;
    kind: OpenedFactKind;
    name: string;
    from: string | null;
    to: string | null;
    state: OpenedPieceState;
    takenIn: boolean;
    conflict?: Question;
    /** What was built, in the words on file. `summaryHeld`: there are some, and they may not be shown. */
    summary?: string;
    summaryHeld?: boolean;
    /** Set by the timeline: a role lies outside this employer's own years. */
    differs?: boolean;
    /** Set by the timeline: still going by a source, after an employer it names ended. */
    endDisputed?: boolean;
  };
  groups: OpenedGroup[];
  /** `against`: it says no to what its number stands at. */
  numbered: Array<QuestionPlace & { n: number; also: QuestionPlace[]; against?: true }>;
  held: number;
  withdrawn?: boolean;
  /** The opened thing itself: its row of the list, and what is tied to it. */
  head?: {
    sources: number;
    heldSources: number;
    /** Only of a certificate: what its row says of it (rt-104). */
    certificate?: {
      version: string | null;
      issuer: string | null;
      credentialId: string | null;
      paper: QuestionPlace | null;
      seen: Record<"version" | "issuer" | "number" | "paper", "there" | "waiting" | "not_shown" | "none">;
      which?: { versions: string[]; card: number | null };
    };
    presence: Record<"sources" | "employer" | "project" | "client" | "technology" | "used" | "under" | "start" | "end", "there" | "waiting" | "not_shown" | "none">;
    useSpans?: Array<{ from: string | null; to: string | null }>;
    useDatesHeld?: { from: boolean; to: boolean };
    usedAt?: OpenedPlace[];
    clientOf?: Array<{ project?: OpenedPlace; at: OpenedPlace[] }>;
  };
}

export function getOpened(id: number): Promise<Opened> {
  return get<Opened>(`/api/opened/${id}`);
}
