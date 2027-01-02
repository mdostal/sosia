// The routes under /api/papers (story rt-55): holding a paper, letting it go, reading one paper's hold,
// listing held papers in drawn order (ten a page), and local-only "Show it to me" for a held paper.
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import type { HeldPapersAnswer, HoldChoiceAnswer, HoldReason, PaperHoldAnswer, ShownPaper } from "../../../web/src/api/papers.ts";
import { twinDbPath } from "../../home.ts";
import { slideNumbers } from "../../material/slides.ts";
import { hiddenFacts } from "../../hidden-facts.ts";
import { evidenceHolds } from "../../evidence-held.ts";
import { DOCUMENT_SOURCE, documentHeld, documentHolds, heldPaperDetails, paperHold } from "../../paper-held.ts";
import { holdPaper, paperLookProgress, releasePaper } from "../../paper-hold.ts";
import { DOCUMENT_LINES_MAX } from "../../twin.ts";
import { AppError, badRequest, decisionError, fail, json, notFound, readJson, withTwin } from "../http.ts";

const PAGE = 10;
const BODY_MAX = 1024;
const DOC_REF = /^(?:sosia:document\/)?(\d+)$/;

const DocumentChoice = z.object({
  document: z.union([z.number().int().positive(), z.string().regex(DOC_REF)]),
});

function parseDocId(raw: string | number | null): number {
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 1) throw badRequest();
    return raw;
  }
  if (typeof raw !== "string") throw badRequest();
  const match = DOC_REF.exec(raw.trim());
  if (!match) throw badRequest();
  const id = Number(match[1]);
  if (!Number.isSafeInteger(id) || id < 1) throw badRequest();
  return id;
}

function parsePositiveInt(raw: string | null): number | null {
  if (raw === null || raw === "") return null;
  if (!/^\d{1,12}$/.test(raw)) throw badRequest();
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw badRequest();
  return value;
}

/** Drawn order (brief I / D94): not sure, about someone else, health/legal/tax, held by you. */
function rankOf(reason: HoldReason | null): number {
  if (reason === "unsure") return 0;
  if (reason === "someone_else") return 1;
  if (reason === "health" || reason === "legal" || reason === "tax") return 2;
  return 3;
}

/** How many pieces of evidence each held paper keeps back, and the others that are held, by why. Numbers only, none of their words. */
function passagesHeld(db: DatabaseSync): { papers: Map<number, number>; others: Map<string, number> } {
  const holds = evidenceHolds(db), paper = documentHolds(db), papers = new Map<number, number>(), others = new Map<string, number>();
  for (const row of db.prepare("SELECT id, source FROM career_evidence").all() as Array<{ id: number; source: string }>) {
    const why = holds(row);
    if (why === null) continue;
    const id = Number(DOCUMENT_SOURCE.exec(row.source)?.[1]);
    if (id && paper(id) !== null) papers.set(id, (papers.get(id) ?? 0) + 1);
    else others.set(why, (others.get(why) ?? 0) + 1);
  }
  return { papers, others };
}

const compareHeld = (a: { rank: number; id: number }, b: { rank: number; id: number }): number => a.rank - b.rank || a.id - b.id;

/**
 * - POST /api/papers/hold { document }    -> { link, held }
 * - POST /api/papers/release { document } -> { link, held }
 * - GET  /api/papers/hold?document=N      -> { state, by, reason, link, name }
 * - GET  /api/papers/held?after=&passages= -> { look, held, items, next } (10 per page, drawn order); passages=1 adds
 *                                              how many passages each keeps back, and those held for another reason
 * - GET  /api/papers/show?document=N      -> ShownPaper (local owner at this computer only; 403 for paired device)
 */
export async function papersRoute(
  req: IncomingMessage,
  res: ServerResponse,
  opts: { home: string },
  pathname: string,
  searchParams: URLSearchParams,
  remote: boolean,
): Promise<void> {
  if ((pathname === "/api/papers/hold" || pathname === "/api/papers/release") && req.method === "POST") {
    const parsed = DocumentChoice.safeParse(await readJson(req, BODY_MAX, "a paper"));
    if (!parsed.success) throw badRequest();
    const id = parseDocId(parsed.data.document);
    if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
    try {
      const answer: HoldChoiceAnswer = pathname === "/api/papers/hold" ? holdPaper(opts.home, id) : releasePaper(opts.home, id);
      return json(res, 200, answer);
    } catch (error) {
      throw decisionError(error);
    }
  }

  if (req.method !== "GET") return fail(res, 404, "not_found", "Nothing is here.");

  if (pathname === "/api/papers/hold") {
    const id = parseDocId(searchParams.get("document"));
    const { value, importedAt } = withTwin(opts.home, (db): PaperHoldAnswer => {
      const row = db
        .prepare("SELECT id, name FROM documents WHERE id = ? AND hash NOT LIKE 'commit:%'")
        .get(id) as { id: number; name: string } | undefined;
      if (!row) throw notFound();
      const hold = paperHold(db, id);
      return { ...hold, link: `sosia:document/${id}`, name: row.name };
    });
    return json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
  }

  if (pathname === "/api/papers/held") {
    const rawAfter = searchParams.get("after") || null;
    if (rawAfter !== null && !/^[0-3]\.\d{1,15}$/.test(rawAfter)) throw badRequest();
    const after = rawAfter
      ? (() => {
          const [rank, id] = rawAfter.split(".").map(Number);
          return { rank: rank!, id: id! };
        })()
      : null;

    const { value, importedAt } = withTwin(opts.home, (db): HeldPapersAnswer => {
      const look = paperLookProgress(db, opts.home);
      const all = heldPaperDetails(db)
        .map((item) => ({ ...item, rank: rankOf(item.reason) }))
        .sort(compareHeld);
      const left = after ? all.filter((item) => compareHeld(item, after) > 0) : all;
      const page = left.slice(0, PAGE);
      const last = page.at(-1), hidden = hiddenFacts(db), back = searchParams.get("passages") === "1" ? passagesHeld(db) : null;
      return {
        look,
        held: all.length,
        items: page.map(({ id, name, state, by, reason }) => ({ link: `sosia:document/${id}`, name, state, by, reason, hiddenFacts: hidden.by.get(`sosia:document/${id}`) ?? 0, ...(back ? { passages: back.papers.get(id) ?? 0 } : {}) })),
        ...(back && !after ? { others: [...back.others].map(([why, passages]) => ({ why, passages })) } : {}),
        next: left.length > PAGE && last ? `${last.rank}.${last.id}` : null,
      };
    });
    return json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
  }

  if (pathname === "/api/papers/show") {
    // D94: only the owner at this computer may ask to see a held paper's words. Paired devices, neighbours and models get nothing.
    if (remote) return fail(res, 403, "forbidden", "Showing a held paper's words is done at the computer Sosia runs on.");
    const id = parseDocId(searchParams.get("document"));
    const hereLine = parsePositiveInt(searchParams.get("line"));
    const hereSlide = parsePositiveInt(searchParams.get("slide"));
    const { value, importedAt } = withTwin(opts.home, (db): ShownPaper => {
      const row = db
        .prepare("SELECT id, name, text, added_at, read_note FROM documents WHERE id = ? AND hash NOT LIKE 'commit:%'")
        .get(id) as { id: number; name: string; text: string; added_at: string; read_note: "pictures only" | null } | undefined;
      if (!row) throw notFound();
      const held = documentHeld(db, id);
      const hold = paperHold(db, id);
      const all = row.text.trim() ? row.text.split("\n") : [];
      const slides = slideNumbers(row.name, all);
      const shown = all.slice(0, DOCUMENT_LINES_MAX);
      let markedSlide = false;
      return {
        link: `sosia:document/${id}`,
        name: row.name,
        date: row.added_at,
        held,
        hold,
        note: all.length === 0 ? row.read_note ?? "no text" : null,
        lineCount: all.length,
        lines: shown.map((text, index) => {
          const line = index + 1;
          const slide = slides ? slides[index]! : undefined;
          let here = false;
          if (hereLine !== null) here = line === hereLine;
          else if (hereSlide !== null && slide === hereSlide && !markedSlide) {
            here = true;
            markedSlide = true;
          }
          return {
            link: slide ? `sosia:document/${id}#slide=${slide}` : `sosia:document/${id}#line=${line}`,
            line,
            ...(slide ? { slide } : {}),
            here,
            text,
          };
        }),
      };
    });
    return json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
  }

  return fail(res, 404, "not_found", "Nothing is here.");
}
