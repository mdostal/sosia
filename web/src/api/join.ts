// Types and client helpers for /api/join (rt-85, PANT-4881): two names that are one.
import { get, send } from "../api.ts";
import type { ShownPiece } from "./say-where.ts";

export interface OtherPiece extends ShownPiece {
  ties: number;
  sources: number;
  at?: string;
}
export interface JoinSide {
  link: string;
  kind: ShownPiece["kind"];
  name: string;
  employer: string | null;
  from: string | null;
  to: string | null;
  tied: Array<Pick<ShownPiece, "link" | "kind" | "name" | "from" | "to">>;
  sources: number;
  yes: boolean;
}
export interface JoinLook {
  keep: JoinSide;
  drop: JoinSide;
  /** Ties both of them have. */
  doubled: number;
  refused: string | null;
}

export const getOthers = (fact: number): Promise<{ fact: ShownPiece; others: OtherPiece[] }> => get("/api/join/others", { fact });
export const lookAtBoth = (keep: number, drop: number): Promise<JoinLook> => get("/api/join", { keep, drop });
export const join = (keep: number, drop: number): Promise<{ join: number; keep: string }> => send("POST", "/api/join", { keep, drop });
export const undoJoin = (joined: number): Promise<{ drop: string }> => send("POST", "/api/join/undo", { join: joined });
