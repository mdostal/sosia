// The /api/say-where routes (rt-85, PANT-4881): the owner says where a piece belongs, and takes it back.
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

import { z } from "zod";

import { twinDbPath } from "../../home.ts";
import { canTie, piecesShown, TECHNOLOGY } from "../../pieces-shown.ts";
import { DecisionError, sayWhere, sayWhereUndone } from "../../record.ts";
import { allSpans } from "../../spans.ts";
import { AppError, badRequest, decisionError, fail, json, notFound, readJson, withTwin } from "../http.ts";

const Id = z.number().int().positive();
const Said = z.object({ fact: Id, to: Id }).strict();
const Undone = z.object({ suggestions: z.array(Id).min(1).max(100).refine((ids) => new Set(ids).size === ids.length) }).strict();

export const NO_PIECE = "That piece is not in your twin any more.";

/** One number of the address, and nothing else beside the ones that are asked for. */
export function idsAsked<K extends string>(params: URLSearchParams, ...names: K[]): Record<K, number> {
  const keys = [...params.keys()];
  if (keys.length !== names.length || names.some((name) => !/^[1-9]\d{0,14}$/.test(params.get(name) ?? ""))) throw badRequest();
  return Object.fromEntries(names.map((name) => [name, Number(params.get(name))])) as Record<K, number>;
}

/** What Sosia says of a refusal, without the numbers it keeps for itself. */
export const plainRefusal = (message: string): string =>
  `${message.replace(/ \((?:suggestion|join) \d+\)/g, "").replace(/^(Join|Suggestion) \d+/, (_all, what: string) => (what === "Join" ? "This join" : "This answer")).replace(/\.$/, "")}.`;

/**
 * - GET /api/say-where?fact=: the piece and the places it can be tied to, newest first. Those with the owner's yes are left out.
 * - POST /api/say-where {fact, to}: the tie with the owner's yes. Answers what Undo needs and what is true of it now;
 *   `fresh`: nothing else on file ties these two, so Undo leaves nothing of it.
 * - POST /api/say-where/undo {suggestions}: takes that back, all of it or nothing.
 */
export async function sayWhereRoute(req: IncomingMessage, res: ServerResponse, opts: { home: string }, pathname: string, params: URLSearchParams): Promise<void> {
  const look = pathname === "/api/say-where" && req.method === "GET", say = pathname === "/api/say-where" && req.method === "POST";
  if (!look && !say && !(pathname === "/api/say-where/undo" && req.method === "POST")) return fail(res, 404, "not_found", "Nothing is here.");
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  if (look) {
    const { fact } = idsAsked(params, "fact");
    const { value } = withTwin(opts.home, (db) => {
      const pieces = piecesShown(db), near = pieces.piece(fact);
      return near && { fact: near, places: pieces.places(near) };
    });
    if (!value) throw notFound(NO_PIECE);
    return json(res, 200, value);
  }
  const body = await readJson(req, 4096, "a place");
  try {
    if (!say) {
      const undone = Undone.safeParse(body);
      if (!undone.success) throw badRequest();
      sayWhereUndone(opts.home, undone.data.suggestions);
      return json(res, 200, {});
    }
    const parsed = Said.safeParse(body);
    if (!parsed.success) throw badRequest();
    const { fact, to } = parsed.data;
    const { value: before } = withTwin(opts.home, (db) => {
      const pieces = piecesShown(db), near = pieces.piece(fact), far = pieces.piece(to);
      if (!near || !far) throw notFound(NO_PIECE);
      if (fact === to || !canTie(near.kind, far.kind)) throw badRequest("These two cannot be tied. Nothing was changed.");
      return { untied: pieces.untied(near), tied: pieces.ties(fact).some((tie) => tie.id === to) };
    });
    const { suggestions, link, waited } = sayWhere(opts.home, fact, to);
    const { value } = withTwin(opts.home, (db) => {
      const pieces = piecesShown(db), near = pieces.piece(fact)!, edge = Number(link.slice("sosia:edge/".length));
      const drawn = TECHNOLOGY.has(near.kind) && allSpans(db).spans.some((span) => span.skill === fact && span.edge === edge && span.draw !== "none");
      return { place: pieces.place(pieces.piece(to)!), drawn };
    });
    return json(res, 200, { suggestion: suggestions.at(-1)!, suggestions, link, ...value, untiedBefore: before.untied, fresh: !waited && !before.tied });
  } catch (error) {
    throw error instanceof AppError ? error : error instanceof DecisionError && error.code === "decided" ? new AppError(409, "decided", plainRefusal(error.message)) : decisionError(error);
  }
}
