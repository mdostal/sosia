// The routes under /api/hardly-shown (story ap-29), one file per group of routes (story rt-101).
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { hardlyShown, HardlyShownError, markableDocuments, markPublic, marksBack, readHardlyShown, refuseWord, sayNamedOtherwise, suggestWord } from "../../hardly-shown.ts";
import { holdPapersAgain } from "../../held.ts";
import { getMeta, twinDbPath } from "../../home.ts";
import { heldPapers } from "../../paper-held.ts";
import { MirrorError, write as writeTwin } from "../../record.ts";
import { AppError, decisionError, fail, json, readJson, withTwin } from "../http.ts";

const HardlyShownWord = z.object({ word: z.string().trim().min(1).max(100) }).strict();
const HardlyShownFact = z.object({ link: z.string().trim().regex(/^sosia:fact\/\d+$/) }).strict();
const HardlyShownPublic = z.object({ document: z.string().trim().regex(/^sosia:document\/\d+$/), as: z.enum(["site", "resume"]).nullable() }).strict();

/**
 * Story ap-29, strong but hardly shown. The owner's choices sit beside the twin, never in twin.db:
 * - GET /api/hardly-shown: strong skills public sources leave out, and words the owner says often.
 * - POST /api/hardly-shown/suggest {word}: the word becomes a waiting suggestion, true only after the yes.
 * - POST /api/hardly-shown/refuse {word}: the word is never offered again.
 * - POST /api/hardly-shown/shown {link}: the profile names this skill in other words; it leaves the list.
 * - PUT /api/hardly-shown/public {document, as}: a document is (or, with null, is no longer) a website or resume.
 */
export async function hardlyShownRoute(req: IncomingMessage, res: ServerResponse, opts: { home: string }, pathname: string): Promise<void> {
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  // The owner's own screen also gets the documents that could be marked as a resume or a website.
  const list = () =>
    withTwin(opts.home, (db) => {
      const choices = readHardlyShown(opts.home);
      return { ...hardlyShown(db, choices), documents: markableDocuments(db, choices) };
    });
  if (pathname === "/api/hardly-shown" && req.method === "GET") {
    const { value, importedAt } = list();
    return json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
  }
  const write = async <T extends z.ZodType>(schema: T, what: string, change: (input: z.infer<T>) => unknown): Promise<void> => {
    const input = schema.safeParse(await readJson(req, 4096, what));
    if (!input.success) return fail(res, 400, "bad_request", `That is not ${what}.`);
    try {
      // A mirror is never changed here, its choices included: GigRadar owns it.
      if (withTwin(opts.home, (db) => getMeta(db, "mode")).value !== "own") throw new MirrorError();
      const said = change(input.data);
      return json(res, 200, { ...(typeof said === "string" && { suggestion: said }), ...list().value });
    } catch (error) {
      if (error instanceof HardlyShownError) return fail(res, 400, "bad_request", error.message);
      throw error instanceof AppError ? error : decisionError(error);
    }
  };
  if (pathname === "/api/hardly-shown/suggest" && req.method === "POST") return write(HardlyShownWord, "a word", ({ word }) => withTwin(opts.home, (db) => suggestWord(opts.home, db, word)).value);
  if (pathname === "/api/hardly-shown/refuse" && req.method === "POST") return write(HardlyShownWord, "a word", ({ word }) => refuseWord(opts.home, word));
  if (pathname === "/api/hardly-shown/shown" && req.method === "POST") return write(HardlyShownFact, "a fact's link", ({ link }) => withTwin(opts.home, (db) => sayNamedOtherwise(opts.home, db, link)));
  if (pathname === "/api/hardly-shown/public" && req.method === "PUT") return write(HardlyShownPublic, "a document and what it is", ({ document, as }) => {
    const mark = (db: DatabaseSync): void => void markPublic(opts.home, db, document, as);
    if (!withTwin(opts.home, (db) => heldPapers(db).length > 0).value) return void withTwin(opts.home, mark);
    // Two resumes each say their own lines (`couldQuote` in held.ts), so this mark decides anew what waits. Both change
    // together or neither does: on a busy twin nothing is written, and when the write fails the mark goes back too.
    const putBack = marksBack(opts.home);
    try {
      writeTwin(opts.home, (db) => { mark(db); holdPapersAgain(db); });
    } catch (error) {
      putBack();
      throw error;
    }
  });
  return fail(res, 404, "not_found", "Nothing is here.");
}
