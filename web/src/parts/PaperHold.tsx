// Holding a paper on Add and on the opened paper (story rt-55, .pHive/design/career-hold/brief.md).
// One control, one set of words (from states.ts), and one state machine shared across the held list,
// Added lately and the opened paper panel.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { ApiError, get, send, type AddedDocument } from "../api.ts";
import type { HeldPaperItem, HeldPapersAnswer, Hold, HoldChoiceAnswer, PaperHoldAnswer, PaperLook, ShownPaper } from "../api/papers.ts";
import { useFollow } from "../follow.ts";
import { addOpenHref } from "../route.ts";
import { Shape, SureMark } from "./Marks.tsx";
import { notShown } from "./RecordingHold.tsx";
import {
  HOLD_BACK,
  HOLD_DOES,
  HOLD_DOES_PANEL,
  HOLD_FREE_PANEL,
  HOLD_HIDDEN_WORDS,
  HOLD_LIST_FAILED_BODY,
  HOLD_LIST_FAILED_HEAD,
  HOLD_LOOK_EXPLAIN,
  HOLD_MIRROR_LIST,
  HOLD_MIRROR_PANEL,
  HOLD_NONE,
  HOLD_NONE_SO_FAR,
  HOLD_NOT_LOOKED_AT,
  HOLD_NOT_LOOKED_AT_PANEL,
  HOLD_SHOW_FAILED,
  HOLD_SHOW_REMOTE,
  HOLD_SHOWN_BODY,
  HOLD_SHOWN_HEAD,
  holdAction,
  holdBusyAction,
  holdKept,
  holdLookGoing,
  holdLookStopped,
  holdSaid,
  holdWhy,
} from "./states.ts";

/** Ephemeral UI state for a paper's hold control. Never stored on disk. */
export type HoldNow = null | "saving" | "slow" | "held" | "free" | "failed";

/** Where a hold/release write was triggered so its inline status/error stays beside that control. */
export type HoldWhere = "held" | "added" | "panel" | "read-goes" | "read-held";

export interface HoldOverride {
  hold: Hold;
  now: HoldNow;
  loudWhere: HoldWhere | null;
}

const SLOW_MS = 240;
const COOLDOWN_MS = 400;
const LOOK_ANNOUNCE_MS = 30_000;
const DOC_LINK = /^sosia:document\/(\d+)(?:#|$)/;

export function docIdOf(link: string | null | undefined): number | null {
  const match = link ? DOC_LINK.exec(link) : null;
  return match ? Number(match[1]) : null;
}

/** Reads `Hold` from an `AddedDocument`, falling back cleanly for older payloads without `hold`. */
export function holdOfAdded(item: AddedDocument): Hold {
  if (item.hold) return item.hold;
  if (item.held) {
    return item.held === "held by the owner"
      ? { state: "held", by: "owner", reason: "owner" }
      : { state: "held", by: "words", reason: "unsure" };
  }
  return { state: "free", by: "words", reason: null };
}

/** The one hold/release button: fixed width (via CSS) so neighbours never shift, double-press & repeat safe. */
export function PaperHoldButton({
  name,
  hold,
  now,
  variant = "lk",
  describedBy,
  onPress,
}: {
  name: string;
  hold: Hold;
  now: HoldNow;
  variant?: "lk" | "btn";
  describedBy?: string;
  onPress: () => void;
}) {
  const busy = now === "saving" || now === "slow";
  const label = now === "slow" ? holdBusyAction(hold) : holdAction(hold);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail > 1 || busy) {
      event.preventDefault();
      return;
    }
    onPress();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.repeat && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
    }
  };

  return (
    <button
      type="button"
      className={`${variant} hold mo-press`}
      aria-label={`${label}: ${name}`}
      aria-describedby={describedBy}
      aria-disabled={busy ? "true" : undefined}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      {label}
    </button>
  );
}

/** Error block under a line or panel control when a hold/release write failed. Scrolls into view cleanly. */
export function PaperHoldNotSaved({
  name,
  hold,
  onRetry,
}: {
  name: string;
  hold: Hold;
  onRetry: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  return (
    <div className="nosave" ref={ref}>
      <p className="mo-appear">
        <Shape tone="no" />
        <span>
          <b>Not saved.</b> {holdKept(hold)}
        </span>
      </p>
      <button
        type="button"
        className="lk"
        aria-label={`Try again: ${holdAction(hold).toLowerCase()}: ${name}`}
        onClick={onRetry}
      >
        Try again
      </button>
    </div>
  );
}

/** Status cell in "Added lately": Held pill + reason, "Not looked at yet", "Let go...", or the existing line summary. */
export function PaperHoldStatusCell({
  hold,
  now,
  loud = false,
  hiddenFacts,
  children,
}: {
  hold: Hold;
  now: HoldNow;
  /** Facts that show nowhere while it is held. */
  hiddenFacts?: number | undefined;
  loud?: boolean;
  children: ReactNode;
}) {
  const cls = `st${loud && (now === "held" || now === "free") ? " mo-appear" : ""}`;
  if (hold.state === "held") {
    return (
      <span className={cls}>
        <SureMark state="held" /> <span>{holdWhy(hold.reason)}</span>
        {notShown(hiddenFacts) && <small> {notShown(hiddenFacts)}</small>}
      </span>
    );
  }
  if (now === "free") {
    return <span className={cls}>{HOLD_BACK}</span>;
  }
  if (hold.state === "not_looked_at") {
    return (
      <span className={cls}>
        <span className="soft">{HOLD_NOT_LOOKED_AT}</span>
      </span>
    );
  }
  return <span className={cls}>{children}</span>;
}

/** Live regions kept outside `main` so they stay announced while `main` is `inert` under an open paper on narrow windows. */
export function PaperLiveRegions({ status, alert }: { status: string; alert: string }) {
  const regions = (
    <>
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {status}
      </div>
      <div className="visually-hidden" aria-live="assertive" aria-atomic="true">
        {alert}
      </div>
    </>
  );
  const host = typeof document !== "undefined" ? (document.querySelector(".frame") ?? document.body) : null;
  return host ? createPortal(regions, host) : regions;
}

type HeldLoadState =
  | { state: "loading" }
  | { state: "unavailable" }
  | { state: "failed" }
  | { state: "ready"; look: PaperLook; held: number; items: HeldPaperItem[]; next: string | null };

export interface PaperHoldStore {
  list: HeldLoadState;
  overrides: Map<string, HoldOverride>;
  names: Map<string, string>;
  loadingMore: boolean;
  moreFailed: boolean;
  liveStatus: string;
  liveAlert: string;
  holdFor: (link: string, fallback: Hold) => Hold;
  nowFor: (link: string) => HoldNow;
  loudFor: (link: string, where: HoldWhere) => boolean;
  toggle: (id: number, name: string, current: Hold, where: HoldWhere) => Promise<void>;
  syncFromPanel: (link: string, name: string, nextHold: Hold, nextNow: HoldNow) => void;
  loadMore: () => Promise<string | null>;
  retryList: () => Promise<boolean>;
  refresh: () => void;
}

/**
 * Coordinates the held papers list, per-paper hold/release writes (with 240ms slow label and 400ms cooldown),
 * immediate count updates, and polite/assertive live announcements across Add.
 */
export function usePaperHolds({
  ended,
  onSynced,
}: {
  ended: (error: unknown) => boolean;
  onSynced: () => void;
}): PaperHoldStore {
  const [list, setList] = useState<HeldLoadState>({ state: "loading" });
  const [overrides, setOverrides] = useState<Map<string, HoldOverride>>(() => new Map());
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [liveStatus, setLiveStatus] = useState("");
  const [liveAlert, setLiveAlert] = useState("");

  const cooldownUntil = useRef<Map<string, number>>(new Map());
  const busyLinks = useRef<Set<string>>(new Set());
  const knownNames = useRef<Map<string, string>>(new Map());
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const lastLookAnnounced = useRef<{ at: number; key: string }>({ at: 0, key: "" });

  const announce = useCallback((kind: "status" | "alert", text: string) => {
    if (!text) return;
    if (kind === "status") {
      setLiveStatus("");
      setTimeout(() => setLiveStatus(text), 0);
    } else {
      setLiveAlert("");
      setTimeout(() => setLiveAlert(text), 0);
    }
  }, []);

  const announceLook = useCallback(
    (look: PaperLook, force = false) => {
      const incomplete = look.going || look.looked < look.all;
      const key = `${look.going ? "g" : "s"}:${look.looked}/${look.all}`;
      const now = Date.now();
      if (!incomplete) {
        if (lastLookAnnounced.current.key && !lastLookAnnounced.current.key.startsWith("done:")) {
          lastLookAnnounced.current = { at: now, key: `done:${look.all}` };
          announce("status", `Sosia finished looking at your ${look.all.toLocaleString("en")} papers.`);
        }
        return;
      }
      if (!force && lastLookAnnounced.current.key === key) return;
      if (!force && lastLookAnnounced.current.at > 0 && now - lastLookAnnounced.current.at < LOOK_ANNOUNCE_MS) return;
      lastLookAnnounced.current = { at: now, key };
      announce("status", look.going ? holdLookGoing(look.looked, look.all) : holdLookStopped(look.looked, look.all));
    },
    [announce],
  );

  const fetchFirstPage = useCallback(async (): Promise<HeldPapersAnswer | null> => {
    try {
      const answer = await get<HeldPapersAnswer>("/api/papers/held");
      setList({ state: "ready", look: answer.look, held: answer.held, items: answer.items, next: answer.next });
      setMoreFailed(false);
      announceLook(answer.look);
      return answer;
    } catch (error) {
      if (ended(error)) return null;
      if (error instanceof ApiError && error.status === 404 && error.code === "not_found") {
        setList({ state: "unavailable" });
        return null;
      }
      const busy = error instanceof ApiError && error.code === "busy";
      setList((was) => (busy && was.state === "ready" ? was : { state: "failed" }));
      return null;
    }
  }, [ended, announceLook]);

  useEffect(() => {
    void fetchFirstPage();
  }, [fetchFirstPage]);

  // Clean up slow-save timers on unmount.
  useEffect(
    () => () => {
      for (const timer of timers.current.values()) clearTimeout(timer);
      timers.current.clear();
    },
    [],
  );

  const names = new Map<string, string>(knownNames.current);
  if (list.state === "ready") {
    for (const item of list.items) names.set(item.link, item.name);
  }

  const holdFor = useCallback(
    (link: string, fallback: Hold): Hold => overrides.get(link)?.hold ?? fallback,
    [overrides],
  );
  const nowFor = useCallback((link: string): HoldNow => overrides.get(link)?.now ?? null, [overrides]);
  const loudFor = useCallback(
    (link: string, where: HoldWhere): boolean => overrides.get(link)?.loudWhere === where,
    [overrides],
  );

  const adjustCount = useCallback((wasHeld: boolean, isHeld: boolean) => {
    if (wasHeld === isHeld) return;
    setList((prev) =>
      prev.state === "ready" ? { ...prev, held: Math.max(0, prev.held + (isHeld ? 1 : -1)) } : prev,
    );
  }, []);

  const toggle = useCallback(
    async (id: number, name: string, current: Hold, where: HoldWhere) => {
      const link = `sosia:document/${id}`;
      if (busyLinks.current.has(link)) return;
      if (Date.now() < (cooldownUntil.current.get(link) ?? 0)) return;

      busyLinks.current.add(link);
      if (name && name !== "A held paper") knownNames.current.set(link, name);
      const wantHold = current.state !== "held";
      setOverrides((prev) => {
        const next = new Map(prev);
        next.set(link, { hold: current, now: "saving", loudWhere: where });
        return next;
      });

      const slowTimer = setTimeout(() => {
        setOverrides((prev) => {
          const entry = prev.get(link);
          if (!entry || entry.now !== "saving") return prev;
          const next = new Map(prev);
          next.set(link, { ...entry, now: "slow" });
          return next;
        });
      }, SLOW_MS);
      timers.current.set(link, slowTimer);

      try {
        const res = await send<HoldChoiceAnswer>("POST", wantHold ? "/api/papers/hold" : "/api/papers/release", {
          document: id,
        });
        clearTimeout(slowTimer);
        timers.current.delete(link);

        let nextHold: Hold;
        if (wantHold) {
          nextHold = { state: "held", by: "owner", reason: "owner" };
        } else if (res.held === null) {
          nextHold = { state: "free", by: "owner", reason: null };
        } else {
          // Still held via a held copy: read its inherited hold code.
          try {
            const actual = await get<PaperHoldAnswer>("/api/papers/hold", { document: id });
            nextHold = { state: actual.state, by: actual.by, reason: actual.reason };
          } catch {
            nextHold = { state: "held", by: "words", reason: "unsure" };
          }
        }
        const nextNow: "held" | "free" = nextHold.state === "held" ? "held" : "free";
        setOverrides((prev) => {
          const next = new Map(prev);
          next.set(link, { hold: nextHold, now: nextNow, loudWhere: where });
          return next;
        });
        adjustCount(current.state === "held", nextHold.state === "held");
        cooldownUntil.current.set(link, Date.now() + COOLDOWN_MS);
        announce("status", holdSaid(name, nextHold, nextNow));
        // Refresh Added lately silently so any copies of this paper update immediately too.
        onSynced();
      } catch (error) {
        clearTimeout(slowTimer);
        timers.current.delete(link);
        if (ended(error)) return;
        setOverrides((prev) => {
          const next = new Map(prev);
          next.set(link, { hold: current, now: "failed", loudWhere: where });
          return next;
        });
        announce("alert", holdSaid(name, current, "failed"));
      } finally {
        busyLinks.current.delete(link);
      }
    },
    [adjustCount, announce, ended, onSynced],
  );

  const syncFromPanel = useCallback(
    (link: string, name: string, nextHold: Hold, nextNow: HoldNow) => {
      if (name && name !== "A held paper") knownNames.current.set(link, name);
      const prevHold =
        overrides.get(link)?.hold ??
        (list.state === "ready" ? list.items.find((it) => it.link === link) : undefined) ??
        null;
      setOverrides((prev) => {
        const next = new Map(prev);
        next.set(link, { hold: nextHold, now: nextNow, loudWhere: "panel" });
        return next;
      });
      if (nextNow === "held" || nextNow === "free") {
        const wasHeld = prevHold ? prevHold.state === "held" : nextNow === "free";
        adjustCount(wasHeld, nextHold.state === "held");
        announce("status", holdSaid(name, nextHold, nextNow));
        onSynced();
      } else if (nextNow === "failed") {
        announce("alert", holdSaid(name, nextHold, "failed"));
      }
    },
    [adjustCount, announce, list, onSynced, overrides],
  );

  const loadMore = useCallback(async (): Promise<string | null> => {
    if (list.state !== "ready" || !list.next || loadingMore) return null;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const answer = await get<HeldPapersAnswer>("/api/papers/held", { after: list.next });
      const firstNew = answer.items[0]?.link ?? null;
      setList((prev) => {
        if (prev.state !== "ready") return prev;
        const seen = new Set(prev.items.map((it) => it.link));
        const added = answer.items.filter((it) => !seen.has(it.link));
        return {
          state: "ready",
          look: answer.look,
          held: answer.held,
          items: [...prev.items, ...added],
          next: answer.next,
        };
      });
      return firstNew;
    } catch (error) {
      if (ended(error)) return null;
      setMoreFailed(true);
      return null;
    } finally {
      setLoadingMore(false);
    }
  }, [announce, ended, list, loadingMore]);

  const retryList = useCallback(async (): Promise<boolean> => {
    setList({ state: "loading" });
    const answer = await fetchFirstPage();
    if (!answer) return false;
    announce(
      "status",
      answer.held > 0
        ? `Held papers, ${answer.held.toLocaleString("en")}.`
        : "Held papers. None is held.",
    );
    return true;
  }, [announce, fetchFirstPage]);

  const refresh = useCallback(() => {
    void fetchFirstPage();
  }, [fetchFirstPage]);

  return {
    list,
    overrides,
    names,
    loadingMore,
    moreFailed,
    liveStatus,
    liveAlert,
    holdFor,
    nowFor,
    loudFor,
    toggle,
    syncFromPanel,
    loadMore,
    retryList,
    refresh,
  };
}

/** The "Held papers" section on Add, standing after the ways to add and before the setup sections. */
export function HeldPapers({
  store,
  mirror,
  onOpenPaper,
}: {
  store: PaperHoldStore;
  mirror: boolean;
  onOpenPaper: (link: string, trigger: HTMLElement | null) => void;
}) {
  const headingId = useId();
  const doesId = useId();
  const lookSaysId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const linkRefs = useRef<Map<string, HTMLAnchorElement>>(new Map());
  const [focusLink, setFocusLink] = useState<string | null>(null);

  useEffect(() => {
    if (!focusLink) return;
    linkRefs.current.get(focusLink)?.focus();
    setFocusLink(null);
  }, [focusLink, store.list]);

  if (mirror) {
    return (
      <section className="heldlist" aria-labelledby={headingId}>
        <h2 id={headingId} ref={headingRef} tabIndex={-1}>
          Held papers
        </h2>
        <p>
          {HOLD_MIRROR_LIST}
          <a href="#/settings#own-records">Settings, Your records</a>.
        </p>
      </section>
    );
  }

  if (store.list.state === "unavailable") return null;

  if (store.list.state === "loading") {
    return (
      <section className="heldlist" aria-labelledby={headingId}>
        <h2 id={headingId} ref={headingRef} tabIndex={-1}>
          Held papers
        </h2>
        <p role="status">Opening…</p>
        <p className="soft sm" id={doesId}>
          {HOLD_DOES}
        </p>
      </section>
    );
  }

  if (store.list.state === "failed") {
    return (
      <section className="heldlist" aria-labelledby={headingId}>
        <h2 id={headingId} ref={headingRef} tabIndex={-1}>
          Held papers
        </h2>
        <div className="nosave" role="alert">
          <p className="mo-appear">
            <Shape tone="no" />
            <span>
              <b>{HOLD_LIST_FAILED_HEAD}</b> {HOLD_LIST_FAILED_BODY}
            </span>
          </p>
          <button
            type="button"
            className="lk"
            aria-label="Try again: held papers"
            onClick={async () => {
              const ok = await store.retryList();
              if (ok) setTimeout(() => headingRef.current?.focus(), 0);
            }}
          >
            Try again
          </button>
        </div>
        <p className="soft sm held-does-after" id={doesId}>
          {HOLD_DOES}
        </p>
      </section>
    );
  }

  const { look, held, items, next } = store.list;
  const looking = look.going || look.looked < look.all;
  const lookBlock = looking ? (
    <div className="look">
      <p id={lookSaysId}>{look.going ? holdLookGoing(look.looked, look.all) : holdLookStopped(look.looked, look.all)}</p>
      <progress max={Math.max(1, look.all)} value={Math.min(look.looked, look.all)} aria-labelledby={lookSaysId} />
      <p className="soft sm">{HOLD_LOOK_EXPLAIN}</p>
    </div>
  ) : null;

  const hasRows = items.length > 0;
  const showCount = hasRows || held > 0;
  const headingText = showCount
    ? `Held papers, ${held.toLocaleString("en")}${looking ? " so far" : ""}`
    : "Held papers";

  const remaining = Math.max(0, held - items.length);
  const nextBatch = Math.min(10, remaining > 0 ? remaining : 10);

  return (
    <section className="heldlist" aria-labelledby={headingId}>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        {headingText}
      </h2>
      {!hasRows && !looking ? (
        <>
          <p>{HOLD_NONE}</p>
          <p className="soft sm" id={doesId}>
            {HOLD_DOES}
          </p>
        </>
      ) : (
        <>
          <p className="soft sm" id={doesId}>
            {HOLD_DOES}
          </p>
          {lookBlock}
          {!hasRows ? (
            <p>{HOLD_NONE_SO_FAR}</p>
          ) : (
            <>
              <ul className="held-rows" aria-labelledby={headingId}>
                {items.map((item) => {
                  const id = docIdOf(item.link);
                  if (id === null) return null;
                  const hold = store.holdFor(item.link, { state: item.state, by: item.by, reason: item.reason });
                  const now = store.nowFor(item.link);
                  const loud = store.loudFor(item.link, "held");
                  const isHeld = hold.state === "held";
                  const statusClass = `st${loud && (now === "held" || now === "free") ? " mo-appear" : ""}`;
                  return (
                    <li key={item.link} className="f" data-row={`held-${id}`}>
                      <b>
                        <a
                          ref={(node) => {
                            if (node) linkRefs.current.set(item.link, node);
                            else linkRefs.current.delete(item.link);
                          }}
                          className="mo-link"
                          href={addOpenHref(item.link)}
                          onClick={(event) => {
                            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                            event.preventDefault();
                            onOpenPaper(item.link, event.currentTarget);
                          }}
                        >
                          {item.name}
                        </a>
                      </b>
                      <span className={statusClass}>
                        {isHeld ? holdWhy(hold.reason) : HOLD_BACK}
                        {isHeld && notShown(item.hiddenFacts) && <> {notShown(item.hiddenFacts)}</>}
                      </span>
                      <span className="do">
                        <PaperHoldButton
                          name={item.name}
                          hold={hold}
                          now={now}
                          describedBy={doesId}
                          onPress={() => void store.toggle(id, item.name, hold, "held")}
                        />
                      </span>
                      {loud && now === "failed" && (
                        <PaperHoldNotSaved
                          name={item.name}
                          hold={hold}
                          onRetry={() => void store.toggle(id, item.name, hold, "held")}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
              {(next !== null || items.length > 10) && (
                <div className="more">
                  {next !== null && (
                    <button
                      type="button"
                      className="btn mo-press"
                      disabled={store.loadingMore}
                      onClick={async () => {
                        const firstNew = await store.loadMore();
                        if (firstNew) setFocusLink(firstNew);
                      }}
                    >
                      {store.loadingMore ? "Opening…" : `Show ${nextBatch} more`}
                    </button>
                  )}
                  <span>
                    {items.length.toLocaleString("en")} of {Math.max(held, items.length).toLocaleString("en")} shown
                  </span>
                  {store.moreFailed && (
                    <div className="nosave" role="alert">
                      <p className="mo-appear">
                        <Shape tone="no" />
                        <span>
                          <b>{HOLD_LIST_FAILED_HEAD}</b> {HOLD_LIST_FAILED_BODY}
                        </span>
                      </p>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

/**
 * The "Holding this paper" (or "Holding the paper it comes from") section in SourcePanel,
 * plus the held-paper words view ("Show it to me" / "Show its words").
 */
export function usePaperHoldForPanel({
  docId,
  link,
  mirror,
  onChanged,
  onSessionEnded,
}: {
  docId: number | null;
  link: string;
  mirror: boolean;
  onChanged?: (link: string, name: string, nextHold: Hold, nextNow: HoldNow) => void;
  onSessionEnded: () => void;
}) {
  const [info, setInfo] = useState<PaperHoldAnswer | null>(null);
  const [now, setNow] = useState<HoldNow>(null);
  const [shown, setShown] = useState<ShownPaper | null>(null);
  const [showBusy, setShowBusy] = useState(false);
  const [showError, setShowError] = useState<string | null>(null);
  const [wordsOpened, setWordsOpened] = useState(false);
  const [panelStatus, setPanelStatus] = useState("");
  const [panelAlert, setPanelAlert] = useState("");

  const cooldownUntil = useRef(0);
  const busy = useRef(false);
  const slowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setInfo(null);
    setNow(null);
    setShown(null);
    setShowBusy(false);
    setShowError(null);
    setWordsOpened(false);
    if (docId === null) return;
    let live = true;
    get<PaperHoldAnswer>("/api/papers/hold", { document: docId })
      .then((found) => live && setInfo(found))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      });
    return () => {
      live = false;
      if (slowTimer.current) clearTimeout(slowTimer.current);
    };
  }, [docId, link, onSessionEnded]);
  // The records changed hands: whether it is held is asked again, and its words stay as they are shown.
  useFollow(() => {
    if (docId !== null) get<PaperHoldAnswer>("/api/papers/hold", { document: docId }).then(setInfo, () => undefined);
  }, info === null);

  const toggle = useCallback(async () => {
    if (docId === null || !info || mirror || busy.current) return;
    if (Date.now() < cooldownUntil.current) return;

    busy.current = true;
    const current: Hold = { state: info.state, by: info.by, reason: info.reason };
    const wantHold = current.state !== "held";
    setNow("saving");
    setShowError(null);
    slowTimer.current = setTimeout(() => {
      setNow((cur) => (cur === "saving" ? "slow" : cur));
    }, SLOW_MS);

    try {
      const res = await send<HoldChoiceAnswer>("POST", wantHold ? "/api/papers/hold" : "/api/papers/release", {
        document: docId,
      });
      if (slowTimer.current) clearTimeout(slowTimer.current);
      let nextHold: Hold;
      if (wantHold) {
        nextHold = { state: "held", by: "owner", reason: "owner" };
        setShown(null);
        setWordsOpened(false);
      } else if (res.held === null) {
        nextHold = { state: "free", by: "owner", reason: null };
        setShown(null);
        setWordsOpened(false);
      } else {
        try {
          const actual = await get<PaperHoldAnswer>("/api/papers/hold", { document: docId });
          nextHold = { state: actual.state, by: actual.by, reason: actual.reason };
        } catch {
          nextHold = { state: "held", by: "words", reason: "unsure" };
        }
      }
      const nextNow: "held" | "free" = nextHold.state === "held" ? "held" : "free";
      setInfo({ ...info, ...nextHold });
      setNow(nextNow);
      cooldownUntil.current = Date.now() + COOLDOWN_MS;
      const said = holdSaid(info.name, nextHold, nextNow);
      setPanelStatus("");
      setTimeout(() => setPanelStatus(said), 0);
      onChanged?.(info.link, info.name, nextHold, nextNow);
    } catch (error) {
      if (slowTimer.current) clearTimeout(slowTimer.current);
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setNow("failed");
      const said = holdSaid(info.name, current, "failed");
      setPanelAlert("");
      setTimeout(() => setPanelAlert(said), 0);
      onChanged?.(info.link, info.name, current, "failed");
    } finally {
      busy.current = false;
    }
  }, [docId, info, mirror, onChanged, onSessionEnded]);

  const showHeld = useCallback(async () => {
    if (docId === null || showBusy) return;
    setShowBusy(true);
    setShowError(null);
    const lineMatch = /#line=(\d+)$/.exec(link);
    const slideMatch = /#slide=(\d+)$/.exec(link);
    const query: Record<string, string | number> = { document: docId };
    if (lineMatch) query.line = Number(lineMatch[1]);
    if (slideMatch) query.slide = Number(slideMatch[1]);
    try {
      const paper = await get<ShownPaper>("/api/papers/show", query);
      setShown(paper);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      if (error instanceof ApiError && error.status === 403) {
        setShowError(HOLD_SHOW_REMOTE);
      } else {
        setShowError(HOLD_SHOW_FAILED);
      }
    } finally {
      setShowBusy(false);
    }
  }, [docId, link, onSessionEnded, showBusy]);

  return {
    info,
    now,
    shown,
    showBusy,
    showError,
    wordsOpened,
    panelStatus,
    panelAlert,
    setWordsOpened,
    toggle,
    showHeld,
  };
}

/** Measures words container height before hiding so holding/letting go never shifts the hold button below. */
export function PaperWordsBox({
  held,
  justLetGo,
  wordsOpened,
  fromQuote,
  paperName,
  shown,
  showError,
  onShowWords,
  children,
}: {
  held: boolean;
  justLetGo: boolean;
  wordsOpened: boolean;
  fromQuote: boolean;
  paperName: string | null;
  shown: ShownPaper | null;
  showError: string | null;
  onShowWords: () => void;
  children: ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const bannerRef = useRef<HTMLParagraphElement>(null);
  const keptHeight = useRef<number>(0);

  const hiding = held || (justLetGo && !wordsOpened);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    if (!hiding && !shown) {
      el.style.minHeight = "";
      keptHeight.current = el.getBoundingClientRect().height;
    } else if (shown || wordsOpened) {
      el.style.minHeight = "";
    } else if (keptHeight.current > 0) {
      el.style.minHeight = `${Math.ceil(keptHeight.current)}px`;
    }
  }, [hiding, shown, wordsOpened]);

  useEffect(() => {
    if (shown) bannerRef.current?.focus();
  }, [shown]);

  if (shown) {
    return (
      <div className="paper-words" ref={boxRef}>
        <p ref={bannerRef} tabIndex={-1} className="held-note">
          <b>{HOLD_SHOWN_HEAD}</b> {HOLD_SHOWN_BODY}
        </p>
        <div className="mo-appear">
          {shown.note ? (
            <p>
              {shown.note === "pictures only"
                ? "The file is kept. It holds pictures only; Sosia cannot read their words yet."
                : "The file is kept, but Sosia found no text in it."}
            </p>
          ) : (
            <ol className="doc-at" aria-label="Where it is written">
              {shown.lines.map((line) => (
                <li
                  key={line.line}
                  value={line.line}
                  className={line.here ? "here" : undefined}
                  aria-current={line.here ? "true" : undefined}
                >
                  {line.text}
                </li>
              ))}
            </ol>
          )}
          {shown.lineCount > 0 && <p className="soft">{shown.lineCount.toLocaleString("en")} lines in all.</p>}
        </div>
      </div>
    );
  }

  if (held) {
    return (
      <div className="paper-words" ref={boxRef}>
        <div className="hid">
          <p>
            {fromQuote && paperName ? `This comes from ${paperName}. ` : ""}
            {HOLD_HIDDEN_WORDS}
          </p>
        </div>
        {showError && <p role="alert">{showError}</p>}
      </div>
    );
  }

  if (justLetGo && !wordsOpened) {
    return (
      <div className="paper-words" ref={boxRef}>
        <div className="hid">
          <button type="button" className="lk" onClick={onShowWords}>
            Show its words
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="paper-words" ref={boxRef}>
      {children}
    </div>
  );
}

/** The "Holding this paper" / "Holding the paper it comes from" section inside SourcePanel. */
export function PaperHoldPanel({
  info,
  now,
  fromQuote,
  mirror,
  showing,
  showBusy,
  onToggle,
  onShowHeld,
}: {
  info: PaperHoldAnswer | null;
  now: HoldNow;
  fromQuote: boolean;
  mirror: boolean;
  showing: boolean;
  showBusy: boolean;
  onToggle: () => void;
  onShowHeld: () => void;
}) {
  const headId = useId();
  const doesId = useId();
  if (!info) return null;

  const hold: Hold = { state: info.state, by: info.by, reason: info.reason };
  const isHeld = hold.state === "held";
  const statusClass = `is${now === "held" || now === "free" ? " mo-appear" : ""}`;

  return (
    <section className="source-body holding" aria-labelledby={headId}>
      <h3 id={headId}>{fromQuote ? "Holding the paper it comes from" : "Holding this paper"}</h3>
      {fromQuote && (
        <p>
          <b>{info.name}</b>
        </p>
      )}
      {mirror ? (
        <>
          <p>{HOLD_MIRROR_PANEL}</p>
          <p>
            <a href="#/settings#own-records">Settings, Your records</a>
          </p>
        </>
      ) : (
        <>
          <p className={statusClass}>
            {isHeld ? (
              <>
                <SureMark state="held" /> <span>{holdWhy(hold.reason)}</span>
              </>
            ) : now === "free" ? (
              HOLD_BACK
            ) : hold.state === "not_looked_at" ? (
              HOLD_NOT_LOOKED_AT_PANEL
            ) : (
              HOLD_FREE_PANEL
            )}
          </p>
          <p className="soft sm" id={doesId}>
            {HOLD_DOES_PANEL}
          </p>
          <div className="acts">
            <PaperHoldButton
              name={info.name}
              hold={hold}
              now={now}
              variant="btn"
              describedBy={doesId}
              onPress={onToggle}
            />
            {isHeld && !showing && (
              <button
                type="button"
                className="lk"
                aria-label={`${showBusy ? "Opening…" : "Show it to me"}: ${info.name}`}
                disabled={showBusy}
                onClick={onShowHeld}
              >
                {showBusy ? "Opening…" : "Show it to me"}
              </button>
            )}
          </div>
          {now === "failed" && <PaperHoldNotSaved name={info.name} hold={hold} onRetry={onToggle} />}
        </>
      )}
    </section>
  );
}
