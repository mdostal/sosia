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
  conflict?: Question;
  under?: OpenedGroup[];
  /** Tied to more than one of the role's employers: all of them, by name. */
  ats?: string[];
  /** Another line in the same list has this name. */
  sameName?: string;
}

export type GroupKind = "roles" | "projects" | "technologies" | "clients" | "certificates" | "results" | "employers" | "talks";

export interface OpenedGroup {
  kind: GroupKind;
  /** On a role's page: tied to this employer and to no role. */
  at?: string;
  atId?: number;
  lines: OpenedLine[];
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
  };
  groups: OpenedGroup[];
  numbered: Array<QuestionPlace & { n: number; also: QuestionPlace[] }>;
  held: number;
}

export function getOpened(id: number): Promise<Opened> {
  return get<Opened>(`/api/opened/${id}`);
}
