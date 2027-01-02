// The website's pages, ticked and taken (rt-70 / PANT-4863): brief C section 5.
// Opened from the line "Your website" under Read my papers. Taking makes papers;
// nothing here is read by a model. The job is kept outside the part, so closing
// it or leaving the screen stops nothing. All there is to know of a take is in
// that one job. The page says only what is known: "nothing was changed" only
// when the server refused before it began.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";

import { ApiError, getKey, send } from "../api.ts";
import type { PagesListAnswer, PagesTakeAnswer } from "../api/pages.ts";
import { Shape } from "./Marks.tsx";
import { SwitchedOff } from "./SwitchedOff.tsx";
import { SERVER_FORGOTTEN, SERVER_NOT_REACHED, SERVER_OTHER_HOST, SERVER_SCRIPT_ONLY, SITE_WORDS as W } from "./states.ts";

const COOLDOWN_MS = 400;

interface Page {
  url: string;
  title: string | null;
  onFile: boolean;
  on: boolean;
}

interface Trouble {
  head: string;
  body: string;
}

interface Missed {
  url: string;
  title: string | null;
  why: string;
  left: boolean;
  again: boolean;
}

interface ListJob {
  state: "list";
  host: string;
  /** The address the list was found from. */
  typed: string;
  list: string;
  pages: Page[];
  more: "over" | "maybe" | null;
  trouble: Trouble | null;
}

export type SiteJob =
  | { state: "ask"; typed: string; trouble: Trouble | null }
  | { state: "looking"; typed: string; host: string }
  | { state: "notext"; typed: string; host: string }
  | ListJob
  | { state: "taking"; from: ListJob; count: number }
  | { state: "done"; list: string; taken: number; same: number; missed: Missed[]; retrying: string | null; trouble: Trouble | null };

const ASK: SiteJob = { state: "ask", typed: "", trouble: null };

// ---- The job, kept for this window and this key.
let job: SiteJob = ASK;
let owner: string | null = null;
let running: AbortController | null = null;
const listeners = new Set<() => void>();

function set(next: SiteJob): void {
  job = next;
  listeners.forEach((tell) => tell());
}

// Counts the takes that ended, answered or not: the one event the lists are asked again for.
let takesEnded = 0;
function endTake(next: SiteJob): void {
  takesEnded += 1;
  set(next);
}
export function useTakesEnded(): number {
  return useSyncExternalStore(subscribe, () => takesEnded);
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

/** Drops the job and stops what runs. */
export function resetSiteJob(): void {
  running?.abort();
  running = null;
  set(ASK);
}

function snapshot(): SiteJob {
  return owner === null || owner === getKey() ? job : ASK;
}

export function useSiteJob(): SiteJob {
  return useSyncExternalStore(subscribe, snapshot);
}

const say = (trouble: Trouble) => `${trouble.head} ${trouble.body}`;

/** What the line "Your website" says while the part is closed, and whether that is a failure. */
export function siteLine(now: SiteJob): { text: string; failed: boolean } {
  if (now.state !== "looking" && now.state !== "taking" && now.state !== "notext" && now.trouble) return { text: say(now.trouble), failed: true };
  if (now.state === "notext") return { text: SERVER_SCRIPT_ONLY, failed: true };
  const text =
    now.state === "looking"
      ? W.looking(now.host)
      : now.state === "list"
        ? W.lineList(now.pages.length)
        : now.state === "taking"
          ? W.taking(now.count)
          : now.state === "done"
            ? W.lineDone(now.taken, now.missed.length)
            : "";
  return { text, failed: false };
}

/**
 * The part was closed. This never aborts a call: what goes on, or waits to be
 * ticked, is kept. A refusal that was seen goes; the typed address stays.
 */
export function closeSiteJob(): void {
  const now = snapshot();
  if (now.state === "notext" || (now.state === "ask" && now.trouble)) set({ state: "ask", typed: now.typed, trouble: null });
  else if (now.state === "done" && !now.retrying) set(ASK);
}

function typeAddress(typed: string): void {
  owner = getKey();
  const now = job.state === "ask" ? job : ASK;
  set({ state: "ask", typed, trouble: now.state === "ask" ? now.trouble : null });
}

type Ended = (error: unknown) => boolean;

/** One call at a time; an answer that comes after a Stop or a newer call is dropped. */
async function call<T>(route: string, body: unknown, ended: Ended, done: (answer: T) => void, failed: (error: unknown) => void): Promise<void> {
  running?.abort();
  const mine = (running = new AbortController());
  owner = getKey();
  try {
    const answer = await send<T>("POST", route, body, mine.signal);
    if (running === mine) done(answer);
  } catch (error) {
    if (running !== mine) return;
    if (ended(error)) return resetSiteJob();
    failed(error);
  }
}

const refusal = (error: unknown): ApiError | null => (error instanceof ApiError && error.status < 500 && error.code !== "internal" ? error : null);

// The codes a take is refused with before its first page. Any other answer, or
// none, does not say what is on file: "mirror" can come between two pages.
const BEFORE_ANY_PAGE: ReadonlySet<string> = new Set(["busy", "bad_request", "too_large", "no_twin", "forbidden", "not_found"]);

function takeTrouble(error: unknown): Trouble {
  const said = refusal(error);
  return said && BEFORE_ANY_PAGE.has(said.code)
    ? { head: said.message, body: W.nothingChanged }
    : { head: W.takeUnknown, body: W.takeUnknownMore };
}

function hostOf(typed: string): string | null {
  try {
    const url = new URL(typed);
    return url.protocol === "https:" && url.hostname.includes(".") ? url.host : null;
  } catch {
    return null;
  }
}

function look(typed: string, ended: Ended): void {
  const address = typed.trim();
  const host = hostOf(address);
  if (!host) {
    owner = getKey();
    // An address that only lacks https:// is one; the server opens no other kind (rt-69).
    const bare = !/^[a-z][a-z0-9+.-]*:/i.test(address) ? `https://${address}` : address.replace(/^http:/i, "https:");
    const trouble = hostOf(bare) ? { head: W.needsHttps, body: W.needsHttpsMore } : { head: W.notAnAddress, body: W.notAnAddressMore };
    return set({ state: "ask", typed, trouble });
  }
  set({ state: "looking", typed: address, host });
  void call<PagesListAnswer>(
    "/api/pages/list",
    { url: address },
    ended,
    (answer) => {
      const pages = answer.pages.map((page) => ({ url: page.url, title: page.title, onFile: Boolean(page.onFile), on: !page.onFile }));
      set({
        state: "list",
        // A site may lead from its bare name to www: the pages say which it is.
        host: hostOf(pages[0]?.url ?? "") ?? host,
        typed: address,
        list: answer.list,
        pages,
        more: pages.length >= 60 && answer.leftOut.limit ? "over" : answer.cut ? "maybe" : null,
        trouble: null,
      });
    },
    (error) => {
      const said = refusal(error)?.message;
      if (said === SERVER_SCRIPT_ONLY) return set({ state: "notext", typed: address, host });
      const trouble =
        said === SERVER_OTHER_HOST
          ? { head: W.notOpened, body: W.awayMore(host) }
          : said && SERVER_NOT_REACHED.includes(said)
            ? { head: W.unreached(host), body: W.unreachedMore }
            : said
              ? { head: said, body: W.nothingTaken }
              : { head: W.lookFailed, body: W.lookFailedMore };
      set({ state: "ask", typed: address, trouble });
    },
  );
}

function stopLooking(): void {
  if (job.state !== "looking") return;
  const typed = job.typed;
  running?.abort();
  running = null;
  set({ state: "ask", typed, trouble: null });
}

function missed(answer: PagesTakeAnswer, title: (url: string) => string | null): Missed[] {
  return answer.failed.map(({ url, reason }) => {
    const away = reason === SERVER_OTHER_HOST;
    const forgotten = reason === SERVER_FORGOTTEN;
    return {
      url,
      title: title(url),
      why: away ? W.leftTheSite : forgotten ? W.forgotten : reason,
      // Left on purpose, not "could not be read".
      left: away || forgotten,
      again: !away && !forgotten && reason !== SERVER_SCRIPT_ONLY,
    };
  });
}

function take(ended: Ended): void {
  if (job.state !== "list") return;
  const from: ListJob = { ...job, trouble: null };
  const urls = from.pages.filter((page) => page.on).map((page) => page.url);
  if (!urls.length) return;
  set({ state: "taking", from, count: urls.length });
  void call<PagesTakeAnswer>(
    "/api/pages/take",
    { list: from.list, urls },
    ended,
    (answer) => {
      const taken = answer.added.filter((page) => page.added).length;
      const titles = new Map(from.pages.map((page) => [page.url, page.title]));
      endTake({ state: "done", list: from.list, taken, same: answer.added.length - taken, missed: missed(answer, (url) => titles.get(url) ?? null), retrying: null, trouble: null });
    },
    (error) => {
      const said = refusal(error);
      // A list that is no longer the current one cannot be taken from: ask again.
      if (said?.code === "bad_request") return endTake({ state: "ask", typed: from.typed, trouble: takeTrouble(error) });
      endTake({ ...from, trouble: takeTrouble(error) });
    },
  );
}

function retry(url: string, ended: Ended): void {
  if (job.state !== "done" || job.retrying) return;
  const from = job;
  set({ ...from, retrying: url, trouble: null });
  void call<PagesTakeAnswer>(
    "/api/pages/take",
    { list: from.list, urls: [url] },
    ended,
    (answer) => {
      const taken = answer.added.filter((page) => page.added).length;
      endTake({
        ...from,
        taken: from.taken + taken,
        same: from.same + answer.added.length - taken,
        missed: from.missed.flatMap((one) => (one.url !== url ? [one] : missed(answer, () => one.title))),
        retrying: null,
        trouble: null,
      });
    },
    (error) => {
      // A list that is no longer current: no Try again here can help.
      const stale = refusal(error)?.code === "bad_request";
      endTake({ ...from, missed: stale ? from.missed.map((one) => ({ ...one, again: false })) : from.missed, retrying: null, trouble: takeTrouble(error) });
    },
  );
}

function tick(pick: (page: Page, at: number) => boolean): void {
  if (job.state !== "list") return;
  set({ ...job, pages: job.pages.map((page, i) => ({ ...page, on: pick(page, i) })) });
}

// ---- The part.
export interface WebsitePagesProps {
  mirror: boolean;
  onClose: () => void;
  onChooseFiles: () => void;
  /** Close, and go to the card that offers the reading. */
  onGoRead: () => void;
  announce: (kind: "status" | "alert", text: string) => void;
  ended: Ended;
}

export function WebsitePages({ mirror, onClose, onChooseFiles, onGoRead, announce, ended }: WebsitePagesProps) {
  const now = useSiteJob();
  const root = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const nowRef = useRef<HTMLParagraphElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const troubleRef = useRef<HTMLDivElement>(null);
  const resting = useRef(0);
  const shown = useRef<string | null>(null);
  const helpId = useId();
  const troubleId = useId();
  const headingId = useId();
  const offId = useId();

  // On a copy there is only the sentence, unless something stands here already: that stays, switched off (rt-87).
  const begun = useRef(false);
  if (!mirror || now.state !== "ask" || now.typed.trim() !== "") begun.current = true;
  const shut = !begun.current;

  // What is on the part, as far as the focus and the screen reader care.
  const view = shut
    ? "mirror"
    : now.state === "ask"
      ? `ask ${now.trouble?.head ?? ""}`
      : now.state === "done" && now.retrying
        ? "retrying"
        : now.state === "done" || now.state === "list"
          ? `${now.state} ${now.state === "done" ? now.missed.length : ""} ${now.trouble?.head ?? ""}`
          : now.state;

  /** One press counts once: a double click, a held key or a second press within 400 ms does nothing. */
  const once = (event: MouseEvent | FormEvent, act: () => void) => {
    if ("detail" in event.nativeEvent && (event.nativeEvent as UIEvent).detail > 1) return;
    const at = Date.now();
    if (at < resting.current) return;
    resting.current = at + COOLDOWN_MS;
    act();
  };

  useLayoutEffect(() => {
    const first = shown.current === null;
    if (!first && shown.current === view) return;
    shown.current = view;
    // A Try again under way keeps the focus on its button.
    if (!first && view === "retrying") return;
    // After the first time the focus moves only if it is still in this part (or on what just went away).
    const at = document.activeElement;
    if (!first && at !== document.body && !root.current?.contains(at)) return;
    const target = view.startsWith("ask") ? fieldRef.current : (troubleRef.current ?? nowRef.current ?? headingRef.current);
    target?.focus();
  }, [view]);

  const saidFor = useRef(view);
  useEffect(() => {
    if (saidFor.current === view) return;
    saidFor.current = view;
    if (shut) return;
    if (now.state === "ask" && now.trouble) announce("alert", `${now.trouble.head} ${now.trouble.body}`);
    else if (now.state === "looking") announce("status", W.looking(now.host));
    else if (now.state === "list" && !now.trouble) announce("status", W.saidFound(now.pages.length, now.host));
    else if (now.state === "taking") announce("status", W.taking(now.count));
    else if (now.state === "done" && !now.retrying) announce("status", `${W.taken(now.taken)}${now.missed.length ? ` ${W.saidMissed(now.missed.length)}` : ""}`);
  }, [view, now, shut, announce]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // A key held down presses once.
    if (event.key === "Enter" && event.repeat) return event.preventDefault();
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  const list = now.state === "list" ? now : null;
  const picked = list ? list.pages.filter((page) => page.on).length : 0;
  const heading = shut
    ? W.yourWebsite
    : list
      ? list.pages.length === 1
        ? W.oneHeading(list.host)
        : W.listHeading(list.pages.length, list.host)
      : now.state === "notext"
        ? now.host
        : W.yourWebsite;

  const oops = (trouble: Trouble, id?: string) => (
    <div className="nosave mo-appear" id={id}>
      <p>
        <Shape tone="no" />
        <span>
          <b>{trouble.head}</b> {trouble.body}
        </span>
      </p>
    </div>
  );

  return (
    <div className="under site-part mo-appear" id="under" ref={root} onKeyDown={onKeyDown}>
      <div className="head">
        <h3 id={headingId} ref={headingRef} tabIndex={-1}>
          {heading}
        </h3>
        <button type="button" className="btn mo-press" onClick={onClose}>
          {W.close}
        </button>
      </div>

      {shut ? (
        <p>
          {W.mirrorBefore}
          <a href="#/settings#own-records">{W.mirrorLink}</a>.
        </p>
      ) : now.state === "ask" ? (
        <>
          <form
            className="ask1"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              once(event, () => look(now.typed, ended));
            }}
          >
            <label>
              {W.addressLabel}
              <input
                ref={fieldRef}
                className="field"
                type="url"
                inputMode="url"
                autoComplete="url"
                placeholder="https://"
                value={now.typed}
                aria-invalid={now.trouble ? true : undefined}
                aria-describedby={`${now.trouble ? `${troubleId} ` : ""}${helpId}`}
                onChange={(event) => typeAddress(event.target.value)}
              />
            </label>
            <button type="submit" className="btn mo-press" disabled={mirror} aria-describedby={mirror ? offId : undefined}>
              {W.findItsPages}
            </button>
            <SwitchedOff id={offId} off={mirror} />
          </form>
          <p className="soft sm" id={helpId}>
            {W.addressHelp}
          </p>
          {now.trouble && oops(now.trouble, troubleId)}
        </>
      ) : now.state === "looking" ? (
        <>
          <p className="site-now" ref={nowRef} tabIndex={-1}>
            <b>{W.looking(now.host)}</b>
          </p>
          <p>{W.lookingMore}</p>
          <div className="do1">
            <button type="button" className="btn mo-press" onClick={(e) => once(e, stopLooking)}>
              {W.stop}
            </button>
          </div>
        </>
      ) : now.state === "notext" ? (
        <>
          <p>{SERVER_SCRIPT_ONLY}</p>
          <div className="do1">
            <button type="button" className="btn mo-press" onClick={onChooseFiles}>
              {W.addFile}
            </button>
            <button
              type="button"
              className="lk"
              onClick={(e) => once(e, () => set({ state: "ask", typed: now.typed, trouble: null }))}
            >
              {W.otherAddress}
            </button>
          </div>
        </>
      ) : now.state === "taking" ? (
        <>
          <p className="site-now" ref={nowRef} tabIndex={-1}>
            <b>{W.taking(now.count)}</b>
          </p>
          <p>{W.takingMore}</p>
        </>
      ) : now.state === "done" ? (
        <>
          <p className="site-now" ref={nowRef} tabIndex={-1}>
            <b>{W.taken(now.taken)}</b>
          </p>
          {now.same > 0 && <p>{W.unchanged(now.same)}</p>}
          {now.taken > 0 && (
            <>
              <p>{W.onFileNow(now.taken)}</p>
              <div className="do1">
                <button type="button" className="btn mo-press" onClick={(e) => once(e, onGoRead)}>
                  {W.goRead}
                </button>
              </div>
            </>
          )}
          {now.missed.length > 0 && (
            <>
              <h4>{W.missedHeading(now.missed.length, now.missed.some((one) => one.left))}</h4>
              <ul className="missed">
                {now.missed.map((one) => (
                  <li key={one.url}>
                    <b>{one.title ?? W.noTitle}</b> <span className="soft">{one.url}</span>
                    <p>{one.why}</p>
                    {one.again && (
                      <button
                        type="button"
                        className="lk"
                        disabled={mirror}
                        aria-disabled={now.retrying ? true : undefined}
                        onClick={(e) => once(e, () => retry(one.url, ended))}
                      >
                        {now.retrying === one.url ? W.trying : W.tryAgain}
                        <span className="visually-hidden">: {one.title ?? one.url}</span>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          {now.trouble && (
            <div className="site-trouble" role="alert" ref={troubleRef} tabIndex={-1}>
              {oops(now.trouble)}
            </div>
          )}
        </>
      ) : (
        <>
          {now.pages.length === 1 && !now.more && <p>{W.oneMore}</p>}
          {now.more === "over" && (
            <p>
              <b>{W.over60}</b> {W.over60More}
            </p>
          )}
          {now.more === "maybe" && <p>{W.maybeMore}</p>}
          <ul className="site" aria-labelledby={headingId}>
            {now.pages.map((page, i) => (
              <li key={page.url}>
                <label className="page1">
                  <input type="checkbox" checked={page.on} onChange={(e) => { const on = e.target.checked; tick((p, j) => (j === i ? on : p.on)); }} />
                  <span className="t">
                    <b>{page.title ?? W.noTitle}</b>
                    <span className="a">{page.url}</span>
                  </span>
                  {page.onFile && <span className="n1 soft">{W.onFile}</span>}
                </label>
              </li>
            ))}
          </ul>
          {now.trouble && (
            <div className="site-trouble" role="alert" ref={troubleRef} tabIndex={-1}>
              {oops(now.trouble)}
              <button type="button" className="lk" disabled={mirror} onClick={(e) => once(e, () => take(ended))}>
                {W.tryAgain}
              </button>
            </div>
          )}
          <div className="take">
            <button
              type="button"
              className="btn rp-btn-go take-go mo-press"
              disabled={mirror}
              aria-disabled={picked ? undefined : true}
              aria-describedby={mirror ? offId : undefined}
              onClick={(e) => once(e, () => take(ended))}
            >
              {W.take(picked)}
            </button>
            {now.pages.length > 1 && (
              <>
                <button
                  type="button"
                  className="lk"
                  onClick={() => {
                    tick((page) => !page.onFile);
                    announce("status", W.ticked(now.pages.filter((p) => !p.onFile).length));
                  }}
                >
                  {W.all}
                </button>
                <button
                  type="button"
                  className="lk"
                  onClick={() => {
                    tick(() => false);
                    announce("status", W.ticked(0));
                  }}
                >
                  {W.none}
                </button>
              </>
            )}
            <button type="button" className="lk" onClick={(e) => once(e, () => set({ state: "ask", typed: now.typed, trouble: null }))}>
              {W.otherAddress}
            </button>
            <span className="soft">{picked ? "" : W.tickSome}</span>
          </div>
        </>
      )}
      {now.state !== "ask" && <SwitchedOff id={offId} off={mirror && !shut} />}
    </div>
  );
}
