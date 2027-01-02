// The /api/join routes (rt-85, PANT-4881): two names that are one, looked at side by side, joined and taken apart again.
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { twinDbPath } from "../../home.ts";
import { JOINABLE_KINDS, JoinError, joinFacts, joinLook, undoJoin } from "../../join.ts";
import { piecesShown } from "../../pieces-shown.ts";
import { AppError, badRequest, decisionError, fail, json, notFound, readJson, withTwin } from "../http.ts";
import { idsAsked, NO_PIECE, plainRefusal } from "./say-where.ts";

const Id = z.number().int().positive();
const Two = z.object({ keep: Id, drop: Id }).strict();
const Undone = z.object({ join: Id }).strict();

/** Both sides with the years of their ties, and the sentence of a refusal. Only what may be shown: a piece that may not be is not there. */
function look(db: DatabaseSync, keep: number, drop: number) {
  const pieces = piecesShown(db), ends = [pieces.piece(keep), pieces.piece(drop)];
  if (!ends[0] || !ends[1]) throw notFound(NO_PIECE);
  const { keep: first, drop: second, doubled, refused } = joinLook(db, keep, drop);
  const sides = [first, second].map(({ ties: _names, ...side }, i) => {
    const { from, to } = pieces.withYears(ends[i]!), at = ends[i]!.kind === "role" || ends[i]!.kind === "project" ? pieces.employersOf(ends[i]!.id) : [];
    return {
      ...side,
      employer: at[0]?.name ?? null,
      from,
      to,
      tied: pieces.ties(ends[i]!.id).map(({ link, kind, name, from, to }) => ({ link, kind, name, from, to })).sort((a, b) => (b.from ?? "").localeCompare(a.from ?? "") || a.name.localeCompare(b.name, "en")),
    };
  });
  // That the two were at different employers may be known from a held paper alone: then it is not said.
  const differ = ends.map((end) => pieces.employersOf(end!.id).length > 0).every(Boolean);
  const why = refused === null ? null : /different employers/.test(refused) && !differ ? "These two cannot be joined." : plainRefusal(refused);
  return { keep: sides[0]!, drop: sides[1]!, doubled, refused: why };
}

/**
 * - GET /api/join/others?fact=: the other pieces of its kind, to find the second name. None for a kind that is not joined.
 * - GET /api/join?keep=&drop=: both as they stand, and why they cannot be joined, or null.
 * - POST /api/join {keep, drop} -> {join, keep}; POST /api/join/undo {join} -> {drop}. A refusal is 409 with its sentence.
 */
export async function joinRoute(req: IncomingMessage, res: ServerResponse, opts: { home: string }, pathname: string, params: URLSearchParams): Promise<void> {
  const which = `${req.method} ${pathname}`;
  if (!["GET /api/join/others", "GET /api/join", "POST /api/join", "POST /api/join/undo"].includes(which)) return fail(res, 404, "not_found", "Nothing is here.");
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  if (which === "GET /api/join/others") {
    const { fact } = idsAsked(params, "fact");
    const { value } = withTwin(opts.home, (db) => {
      const pieces = piecesShown(db), near = pieces.piece(fact);
      return near && { fact: near, others: JOINABLE_KINDS.includes(near.kind) ? pieces.others(near) : [] };
    });
    if (!value) throw notFound(NO_PIECE);
    return json(res, 200, value);
  }
  if (which === "GET /api/join") {
    const { keep, drop } = idsAsked(params, "keep", "drop");
    return json(res, 200, withTwin(opts.home, (db) => look(db, keep, drop)).value);
  }
  const body = await readJson(req, 4096, "two pieces");
  let refused: string | null = null;
  try {
    if (which === "POST /api/join/undo") {
      const parsed = Undone.safeParse(body);
      if (!parsed.success) throw badRequest();
      return json(res, 200, undoJoin(opts.home, parsed.data.join));
    }
    const parsed = Two.safeParse(body);
    if (!parsed.success) throw badRequest();
    const { keep, drop } = parsed.data;
    refused = withTwin(opts.home, (db) => look(db, keep, drop)).value.refused;
    return json(res, 200, joinFacts(opts.home, keep, drop));
  } catch (error) {
    if (error instanceof JoinError) throw error.code === "not_found" ? notFound(NO_PIECE) : new AppError(409, "decided", refused ?? plainRefusal(error.message));
    throw error instanceof AppError ? error : decisionError(error);
  }
}
