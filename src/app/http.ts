// What a route needs (story rt-101): the answer's shape and headers, the errors,
// reading a body, and opening the twin for one request. server.ts and the files
// in routes/ import from here; nothing here imports them.
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { ForgottenError } from "../forget.ts";
import { getMeta, isBusy, openTwin, twinDbPath } from "../home.ts";
import { BusyError } from "../lock.ts";
import { DecisionError, MirrorError } from "../record.ts";

/** On every answer, refusals and errors included. */
export const SAFETY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
};

/** The codes the window knows, and two of the guard's own. */
export type ErrorCode = "no_twin" | "newer_format" | "session_ended" | "held" | "not_found" | "mirror" | "busy" | "decided" | "changed" | "bad_request" | "forbidden" | "forgotten" | "not_seen" | "bad_place" | "no_link" | "site" | "internal";

export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  constructor(status: number, code: ErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const badRequest = (message = "That request is not one Sosia understands.") => new AppError(400, "bad_request", message);
export const notFound = (message = "Nothing is stored there.") => new AppError(404, "not_found", message);

export function send(res: ServerResponse, status: number, body: string | Buffer, type: string, extra: Record<string, string> = {}): void {
  res.writeHead(status, { ...SAFETY_HEADERS, "Content-Type": type, "Content-Length": String(Buffer.byteLength(body)), ...extra });
  res.end(body);
}
export const json = (res: ServerResponse, status: number, value: unknown, extra: Record<string, string> = {}) => send(res, status, JSON.stringify(value), "application/json; charset=utf-8", extra);
export const fail = (res: ServerResponse, status: number, code: ErrorCode, message: string) => json(res, status, { error: { code, message } });

/** Opens the twin for one request. Errors carry a code and never the folder's path. */
export function openForRequest(home: string): DatabaseSync {
  if (!fs.existsSync(twinDbPath(home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  try {
    return openTwin(home);
  } catch (error) {
    if (error instanceof BusyError) throw new AppError(409, "busy", error.message);
    const message = error instanceof Error ? error.message : "";
    if (message.includes("failed its check")) throw new AppError(409, "no_twin", "This twin is from an older Sosia and could not be upgraded. It was left as it was; the Sosia that wrote it still reads it.");
    if (message.includes("newer Sosia")) throw new AppError(409, "newer_format", "This twin was written by a newer Sosia. Update Sosia to read it.");
    if (message.includes("older Sosia")) throw new AppError(409, "no_twin", "This twin was written by an older Sosia. Import it again.");
    throw new AppError(409, "no_twin", "The file in the twin's folder is not a twin.");
  }
}

export function withTwin<T>(home: string, read: (db: DatabaseSync) => T): { value: T; importedAt: string | null } {
  const db = openForRequest(home);
  try {
    return { value: read(db), importedAt: getMeta(db, "imported_at") };
  } finally {
    db.close();
  }
}

export function readBody(req: IncomingMessage, max: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    let tooBig = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > max) tooBig = true;
      else chunks.push(chunk);
    });
    req.on("end", () => resolve(tooBig ? null : Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** Reads a JSON body of at most `max` bytes. Errors are said in Sosia's words, never zod's or JSON's: they may repeat what was sent. */
export async function readJson(req: IncomingMessage, max: number, what: string): Promise<unknown> {
  if (!/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")) throw new AppError(415, "bad_request", `Send ${what} as JSON.`);
  const body = await readBody(req, max);
  if (body === null) throw new AppError(413, "bad_request", `That is too long for ${what}.`);
  try {
    return JSON.parse(body);
  } catch {
    throw badRequest(`That is not ${what}.`);
  }
}

export function decisionError(error: unknown): AppError {
  if (error instanceof Error && /Start must not be after end|validFrom .* is after validTo|earned date must not be after/.test(error.message)) return new AppError(400, "bad_request", "Start must not be after end. Nothing was changed.");
  if (error instanceof z.ZodError) return badRequest();
  if (error instanceof ForgottenError) return new AppError(409, "forgotten", `${error.message}.`);
  if (error instanceof MirrorError) return new AppError(409, "mirror", "This twin is a mirror: GigRadar owns it, so nothing is changed here. Say it in GigRadar.");
  if (error instanceof BusyError) return new AppError(409, "busy", error.message);
  if (isBusy(error)) return new AppError(409, "busy", new BusyError(null).message);
  if (error instanceof DecisionError) return error.code === "not_found" ? notFound() : new AppError(409, "decided", `${error.message}. Nothing was changed.`);
  if (error instanceof Error && /restore was stopped/.test(error.message)) return new AppError(409, "busy", "A restore was stopped before it finished; nothing was changed. Finish it first.");
  if (error instanceof Error && /one suggestion at a time|a yes and a no at once/.test(error.message)) return badRequest();
  return new AppError(500, "internal", "Sosia could not write that. Nothing was changed.");
}
