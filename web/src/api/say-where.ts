// Types and client helpers for /api/say-where (rt-85, PANT-4881): where a piece of the record belongs, in the owner's word.
import { get, send } from "../api.ts";
import type { CareerNodeKind } from "../parts/Page.tsx";

/** `to` is "going" only where a source says so. Null: not on file, or not shown. */
export interface ShownPiece {
  id: number;
  link: string;
  kind: CareerNodeKind;
  name: string;
  from: string | null;
  to: string | null;
}
/** `titles`: what the owner was there, of an employer. `at`: the employer of a project. */
export interface Place extends ShownPiece {
  titles?: string[];
  at?: string;
}
export interface PlacesReply {
  fact: ShownPiece;
  places: Place[];
}
export interface SaidWhere {
  suggestion: number;
  /** What Undo takes back, all of it at once. */
  suggestions: number[];
  link: string;
  place: Place;
  /** The timeline draws it now. */
  drawn: boolean;
  /** The page said "Not tied to any work" before. */
  untiedBefore: boolean;
  /** Nothing else ties these two: Undo leaves nothing of it. */
  fresh: boolean;
}

export const getPlaces = (fact: number): Promise<PlacesReply> => get<PlacesReply>("/api/say-where", { fact });
export const sayWhere = (fact: number, to: number): Promise<SaidWhere> => send<SaidWhere>("POST", "/api/say-where", { fact, to });
export const undoSayWhere = (suggestions: number[]): Promise<unknown> => send("POST", "/api/say-where/undo", { suggestions });
