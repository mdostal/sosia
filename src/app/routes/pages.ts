// Routes under /api/pages/* (story rt-69): listing pages on the owner's website
// and taking ticked pages into the twin. Never uses /api/site/* (the public website link).
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

import { z } from "zod";

import type { ListedPage, PagesListAnswer, PagesTakeAnswer } from "../../../web/src/api/pages.ts";
import { twinDbPath } from "../../home.ts";
import type { PageLookup, PageRequest } from "../../material/page.ts";
import { listSite, MAX_TAKE_URLS, PagesBusyError, PagesCancelledError, takePages } from "../../material/page-list.ts";
import { pageUrlKey, readPageList } from "../../material/page-list-store.ts";
import { ReadError } from "../../material/read.ts";
import { AppError, decisionError, fail, json, readJson, withTwin } from "../http.ts";

const LIST_BODY_MAX = 4 * 1024;
const TAKE_BODY_MAX = 128 * 1024;

const ListInput = z.object({ url: z.string().trim().min(1).max(2048) }).strict();
const TakeInput = z
  .object({
    list: z.string().trim().min(1).max(128),
    urls: z.array(z.string().trim().min(1).max(2048)).min(1).max(MAX_TAKE_URLS),
  })
  .strict();

export interface PagesRouteOptions {
  home: string;
  pageRequest?: PageRequest;
  pageLookup?: PageLookup;
}

/** Says which listed addresses are papers already, as listed or as led to, query and fragment aside. */
function markOnFile(home: string, pages: ListedPage[]): ListedPage[] {
  const saved = readPageList(home);
  const key = (url: string) => pageUrlKey(url, saved?.host, saved?.altHost) ?? url;
  const { value: rows } = withTwin(home, (db) =>
    db
      .prepare(
        "SELECT key, value FROM twin_meta WHERE (key >= 'page-url:' AND key < 'page-url;') OR (key >= 'page-listed-url:' AND key < 'page-listed-url;')",
      )
      .all() as Array<{ key: string; value: string }>,
  );
  const known = new Set<string>();
  for (const row of rows) {
    if (row.key.startsWith("page-url:")) known.add(key(row.value));
    else for (const url of listedUrls(row.value)) known.add(key(url));
  }
  return pages.map((page) => (known.has(key(page.url)) ? { ...page, onFile: true } : page));
}

function listedUrls(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

/**
 * - POST /api/pages/list { url }       -> { list, pages, cut }
 * - POST /api/pages/take { list, urls } -> { added, failed }
 */
export async function pagesRoute(req: IncomingMessage, res: ServerResponse, opts: PagesRouteOptions, pathname: string): Promise<void> {
  if (req.method !== "POST") return fail(res, 404, "not_found", "Nothing is here.");
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");

  const stop = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) stop.abort();
  };
  res.on("close", onClose);
  req.on("aborted", onClose);

  const fetchOpts = {
    signal: stop.signal,
    ...(opts.pageRequest ? { request: opts.pageRequest } : {}),
    ...(opts.pageLookup ? { lookup: opts.pageLookup } : {}),
  };

  try {
    if (pathname === "/api/pages/list") {
      const parsed = ListInput.safeParse(await readJson(req, LIST_BODY_MAX, "a website address"));
      if (stop.signal.aborted || res.writableEnded || res.destroyed) return;
      if (!parsed.success) return fail(res, 400, "bad_request", "Type a web address starting with https://.");
      try {
        const answer: PagesListAnswer = await listSite(parsed.data.url, { home: opts.home, ...fetchOpts });
        if (stop.signal.aborted || res.writableEnded || res.destroyed) return;
        return json(res, 200, { ...answer, pages: markOnFile(opts.home, answer.pages) });
      } catch (error) {
        if (error instanceof PagesCancelledError || stop.signal.aborted || res.writableEnded || res.destroyed) return;
        if (error instanceof PagesBusyError) return fail(res, 409, "busy", error.message);
        if (error instanceof ReadError) return fail(res, 400, "bad_request", error.message);
        throw error instanceof AppError ? error : decisionError(error);
      }
    }

    if (pathname === "/api/pages/take") {
      const parsed = TakeInput.safeParse(await readJson(req, TAKE_BODY_MAX, "the chosen pages"));
      if (stop.signal.aborted || res.writableEnded || res.destroyed) return;
      if (!parsed.success) return fail(res, 400, "bad_request", `Choose between 1 and ${MAX_TAKE_URLS} addresses from the list.`);
      try {
        const answer: PagesTakeAnswer = await takePages(opts.home, parsed.data.list, parsed.data.urls, fetchOpts);
        if (stop.signal.aborted || res.writableEnded || res.destroyed) return;
        return json(res, 200, answer);
      } catch (error) {
        if (error instanceof PagesCancelledError || stop.signal.aborted || res.writableEnded || res.destroyed) return;
        if (error instanceof PagesBusyError) return fail(res, 409, "busy", error.message);
        if (error instanceof ReadError) return fail(res, 400, "bad_request", error.message);
        throw error instanceof AppError ? error : decisionError(error);
      }
    }

    return fail(res, 404, "not_found", "Nothing is here.");
  } finally {
    res.off("close", onClose);
    req.off("aborted", onClose);
  }
}
