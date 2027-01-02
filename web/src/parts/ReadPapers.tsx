// Read my papers on Add, and the one-line reading notice on Home (rt-74, PANT-4869).
// Follows Design Brief C (.pHive/design/career-reading/brief.md) and Design Brief I (career-hold).
// Never starts reading on its own; never leaks held paper names (the Held tab uses PaperHoldStore).
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";

import { ApiError, get, send, type ReadByModel } from "../api.ts";
import { useFollow } from "../follow.ts";
import type { Hold } from "../api/papers.ts";
import type { ReadingPaperItem, ReadingStateAnswer, ReadingView } from "../api/reading.ts";
import { addOpenHref, addReadHref, recordHref, waitingAutoHref } from "../route.ts";
import { Shape } from "./Marks.tsx";
import { closeSiteJob, siteLine, useSiteJob, useTakesEnded, WebsitePages } from "./WebsitePages.tsx";
import { docIdOf, PaperHoldButton, PaperHoldNotSaved, PaperHoldStatusCell, type PaperHoldStore } from "./PaperHold.tsx";
import {
  HOLD_BACK,
  HOLD_LIST_FAILED_BODY,
  HOLD_LIST_FAILED_HEAD,
  HOLD_NONE,
  holdLookGoing,
  holdWhy,
  READ_CERT_HELD,
  READ_CERT_NO_PAPER,
  READ_CLOSE_OFFERED,
  READ_LEAVE_NOTE,
  READ_LOAD_FAILED,
  READ_MIRROR_BODY,
  READ_MIRROR_HEAD,
  READ_RESTARTED_NOTE,
  READ_SHUT_NOTE,
  READ_SITE_ADD_NOTE,
  READ_START_FAILED,
  READ_STOP_FAILED,
  READ_TIME_AFTER_FIVE,
  SITE_WORDS,
  readClockTime,
  readKindSummary,
  readPlural,
  readStopHeading,
  readTimeLeft,
  SOURCE_KIND_LABELS,
} from "./states.ts";

const POLL_MS = 1500;
const COOLDOWN_MS = 400;
const PAGE_SIZE = 10;
const HOME_DISMISS_KEY = "sosia-reading-dismissed";

type LoadState =
  | { state: "loading" }
  | { state: "unavailable" }
  | { state: "failed"; message: string }
  | { state: "ready"; view: ReadingView };

type CardKind =
  | "mirror"
  | "empty"
  | "pass"
  | "going"
  | "limit"
  | "done-failed"
  | "stopped-owner"
  | "stopped-error"
  | "look"
  | "fresh"
  | "done"
  | "no-model"
  | "before"
  | "nothing";

type ListTab = "goes" | "held" | "close" | "failed";

function deriveKind(view: ReadingView): CardKind {
  if (view.mode === "mirror") return "mirror";
  const anySource =
    view.read > 0 ||
    view.left > 0 ||
    view.held > 0 ||
    view.close > 0 ||
    view.unlooked > 0 ||
    view.kinds.some((k) => k.in > 0 || (k.missingPapers?.length ?? 0) > 0);
  if (!anySource) return "empty";
  if (view.state === "done" && view.followOn) return "pass";
  if (view.state === "going") return "going";
  if (view.state === "limit") return "limit";
  if (view.state === "stopped" && !view.byOwner && view.stopCode === "incomplete" && view.failed.length > 0) {
    return "done-failed";
  }
  if (view.state === "stopped" && view.byOwner && view.left > 0) return "stopped-owner";
  if (view.state === "stopped" && !view.byOwner && view.hasStarted && view.left > 0) return "stopped-error";
  if (view.left === 0 && (view.look.going || view.unlooked > 0) && view.state !== "done") return "look";
  if (view.state === "done" && view.left > 0) return "fresh";
  if (view.state === "done" && view.left === 0) return "done";
  if (view.left > 0 && view.model === null) return "no-model";
  if (view.left > 0) return "before";
  return "nothing";
}

function progressNumbers(view: ReadingView): { done: number; all: number; currentNum: number; pct: number } {
  const done = Math.max(0, view.read - view.runBase);
  const all = Math.max(1, done + view.left);
  const currentNum = Math.min(all, done + 1);
  const pct = Math.max(0, Math.min(100, Math.round((done / all) * 100)));
  return { done, all, currentNum, pct };
}

function receiptKey(view: ReadingView): string {
  return `${view.read}:${view.receipt.takenIn ?? "shut"}:${view.receipt.questions}:${view.receipt.oneSource}:${view.failed.length}`;
}

function readDismissed(): string | null {
  try {
    return localStorage.getItem(HOME_DISMISS_KEY);
  } catch {
    return null;
  }
}

function writeDismissed(sig: string): void {
  try {
    localStorage.setItem(HOME_DISMISS_KEY, sig);
  } catch {
    // ignore storage errors
  }
}

function guardKeyRepeat(event: KeyboardEvent<HTMLButtonElement>): void {
  if (event.repeat && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
  }
}

type ActionError = { action: "start" | "stop"; message: string };
type PinnedGo = { item: ReadingPaperItem; afterLink: string | null };

function mergePinnedGoes(goes: ReadingPaperItem[], pinned: PinnedGo[]): ReadingPaperItem[] {
  if (pinned.length === 0) return goes;
  const out = [...goes];
  const seen = new Set(out.map((it) => it.link));
  for (const { item, afterLink } of pinned) {
    if (seen.has(item.link)) continue;
    seen.add(item.link);
    if (afterLink === null) {
      out.unshift(item);
    } else {
      const idx = out.findIndex((it) => it.link === afterLink);
      if (idx >= 0) out.splice(idx + 1, 0, item);
      else out.push(item);
    }
  }
  return out;
}

export interface ReadPapersProps {
  holds: PaperHoldStore;
  mirror: boolean;
  focusReading?: boolean;
  refreshKey?: number;
  onOpenPaper: (link: string, trigger: HTMLElement | null) => void;
  onChooseFiles: () => void;
  onAddPage: () => void;
  onChanged: () => void;
  ended: (error: unknown) => boolean;
}

export function ReadPapers({
  holds,
  mirror,
  focusReading = false,
  refreshKey = 0,
  onOpenPaper,
  onChooseFiles,
  onAddPage,
  onChanged,
  ended,
}: ReadPapersProps) {
  const [loaded, setLoaded] = useState<LoadState>({ state: "loading" });
  const [busyAction, setBusyAction] = useState<null | "start" | "stop">(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const [listOpen, setListOpen] = useState(false);
  // One thing at a time stands under both: a list of papers, or the website's pages.
  const [siteOpen, setSiteOpen] = useState(false);
  const site = useSiteJob();
  const sitesLine = siteLine(site);
  const [tab, setTab] = useState<ListTab>("goes");
  const [filter, setFilter] = useState("");
  const [pageCount, setPageCount] = useState(PAGE_SIZE);
  const [pinnedGoes, setPinnedGoes] = useState<PinnedGo[]>([]);
  const [readingOne, setReadingOne] = useState<Record<string, "busy" | "done" | string>>({});
  const [stickyBar, setStickyBar] = useState(false);
  const [barStill, setBarStill] = useState(false);
  const [liveStatus, setLiveStatus] = useState("");
  const [liveAlert, setLiveAlert] = useState("");

  const sectionRef = useRef<HTMLElement>(null);
  const cardHeadingRef = useRef<HTMLHeadingElement>(null);
  const startBtnRef = useRef<HTMLButtonElement>(null);
  const stopBtnRef = useRef<HTMLButtonElement>(null);
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  const listOpenerRef = useRef<HTMLElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const cooldownRef = useRef(0);
  const dirtyHeldRef = useRef(false);
  const prevAllRef = useRef<number | null>(null);
  const lastAnnouncedKindRef = useRef<CardKind | null>(null);
  const lastAnnouncedTenthRef = useRef<number>(-1);
  const pendingFocusRef = useRef<null | "stop" | "start" | "heading">(null);
  const didAutoFocusRef = useRef(false);

  const filterId = useId();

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

  const fetchReading = useCallback(async (): Promise<ReadingView | null> => {
    try {
      const view = await get<ReadingView>("/api/reading");
      setLoaded({ state: "ready", view });
      return view;
    } catch (error) {
      if (ended(error)) return null;
      if (error instanceof ApiError && error.status === 404 && error.code === "not_found") {
        setLoaded({ state: "unavailable" });
        return null;
      }
      const message = error instanceof ApiError && error.code !== "internal" ? error.message : READ_LOAD_FAILED;
      // While something holds the twin, as the switch does, what was read last stays, and a list that is open with it.
      const busy = error instanceof ApiError && error.code === "busy";
      setLoaded((was) => (busy && was.state === "ready" ? was : { state: "failed", message }));
      return null;
    }
  }, [ended]);

  useEffect(() => {
    void fetchReading();
  }, [fetchReading, refreshKey]);

  // Keep reading fresh while active, in follow-on pass, or while paper check is looking.
  const activePoll =
    loaded.state === "ready" &&
    (loaded.view.state === "going" || loaded.view.followOn || loaded.view.look.going);
  useEffect(() => {
    if (!activePoll) return;
    const timer = setInterval(() => {
      void fetchReading();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [activePoll, fetchReading]);

  // Track sticky Stop bar on phone: turns on when running, stays visible if state changes while open.
  const currentView = loaded.state === "ready" ? loaded.view : null;
  const kind = currentView ? deriveKind(currentView) : null;

  useEffect(() => {
    if (kind === "going") {
      setStickyBar(true);
    }
  }, [kind]);

  // Instant progress bar jump (no sideways animation) when the total count changes mid-run (e.g. holding a paper).
  useEffect(() => {
    if (!currentView) return;
    const { all } = progressNumbers(currentView);
    if (prevAllRef.current !== null && prevAllRef.current !== all) {
      setBarStill(true);
      const t = setTimeout(() => setBarStill(false), 50);
      prevAllRef.current = all;
      return () => clearTimeout(t);
    }
    prevAllRef.current = all;
  }, [currentView]);

  // Polite live announcements: state changes once, and progress every tenth (10%) while going.
  useEffect(() => {
    if (!currentView || !kind) return;
    const { done, all, pct } = progressNumbers(currentView);
    if (lastAnnouncedKindRef.current !== null && lastAnnouncedKindRef.current !== kind) {
      if (kind === "going") announce("status", `Reading your papers: ${done} of ${all}.`);
      else if (kind === "stopped-owner") announce("status", `Reading stopped at paper ${done} of ${all}.`);
      else if (kind === "limit") announce("status", `Reading paused: waiting for ${currentView.model?.who ?? "your model"}.`);
      else if (kind === "pass") announce("status", "All papers are read. Putting things in order.");
      else if (kind === "done") announce("status", `Finished reading your ${currentView.read.toLocaleString("en")} papers.`);
      else if (kind === "done-failed") announce("status", `Finished: ${currentView.read} of ${currentView.read + currentView.left} papers are read.`);
      else if (kind === "stopped-error") announce("status", readStopHeading(currentView.stopCode, currentView.model?.who ?? null));
    }
    lastAnnouncedKindRef.current = kind;

    if (kind === "going") {
      const tenth = Math.floor(pct / 10);
      if (tenth > 0 && tenth !== lastAnnouncedTenthRef.current) {
        lastAnnouncedTenthRef.current = tenth;
        announce("status", `${done.toLocaleString("en")} of ${all.toLocaleString("en")} papers read.`);
      }
    } else {
      lastAnnouncedTenthRef.current = -1;
    }
  }, [currentView, kind, announce]);

  // Focus landing when navigated from Home (#/add?read=1).
  useEffect(() => {
    if (!focusReading || didAutoFocusRef.current || loaded.state !== "ready") return;
    didAutoFocusRef.current = true;
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    sectionRef.current?.scrollIntoView?.({ block: "start", behavior: reduced ? "auto" : "smooth" });
    setTimeout(() => {
      cardHeadingRef.current?.focus();
    }, 0);
  }, [focusReading, loaded.state]);

  // Focus handoff after Start -> Stop or Stop -> Go on.
  useEffect(() => {
    if (!pendingFocusRef.current || loaded.state !== "ready") return;
    const target = pendingFocusRef.current;
    if (target === "stop" && stopBtnRef.current) {
      pendingFocusRef.current = null;
      stopBtnRef.current.focus();
    } else if (target === "start" && startBtnRef.current) {
      pendingFocusRef.current = null;
      startBtnRef.current.focus();
    } else if (target === "heading" && cardHeadingRef.current) {
      pendingFocusRef.current = null;
      cardHeadingRef.current.focus();
    }
  }, [loaded, kind]);

  const handleStart = async (event?: MouseEvent<HTMLButtonElement>) => {
    if (event && event.detail > 1) return;
    const now = Date.now();
    if (busyAction || now < cooldownRef.current) return;
    cooldownRef.current = now + COOLDOWN_MS;
    setBusyAction("start");
    setActionError(null);
    try {
      const answer = await send<ReadingStateAnswer>("POST", "/api/reading/start", {});
      pendingFocusRef.current = answer.state === "going" ? "stop" : "heading";
      await fetchReading();
      onChanged();
    } catch (error) {
      if (ended(error)) return;
      cooldownRef.current = 0;
      const msg = error instanceof ApiError && error.code !== "internal" ? error.message : READ_START_FAILED;
      setActionError({ action: "start", message: msg });
      announce("alert", `${msg} Nothing was sent, and nothing was changed.`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleStop = async (event?: MouseEvent<HTMLButtonElement>) => {
    if (event && event.detail > 1) return;
    const now = Date.now();
    if (busyAction || now < cooldownRef.current) return;
    cooldownRef.current = now + COOLDOWN_MS;
    setBusyAction("stop");
    setActionError(null);
    try {
      await send<ReadingStateAnswer>("POST", "/api/reading/stop", {});
      pendingFocusRef.current = "start";
      await fetchReading();
    } catch (error) {
      if (ended(error)) return;
      cooldownRef.current = 0;
      const msg = error instanceof ApiError && error.code !== "internal" ? error.message : READ_STOP_FAILED;
      setActionError({ action: "stop", message: msg });
      announce("alert", `${msg} It is still reading. Nothing was changed.`);
    } finally {
      setBusyAction(null);
    }
  };

  const switchTab = (nextTab: ListTab) => {
    setTab(nextTab);
    setFilter("");
    setPageCount(PAGE_SIZE);
    if (nextTab !== "goes") setPinnedGoes([]);
    if (nextTab === "held" && dirtyHeldRef.current) {
      dirtyHeldRef.current = false;
      holds.refresh();
    }
  };

  const openList = (nextTab: ListTab, trigger: HTMLElement | null) => {
    listOpenerRef.current = trigger;
    setTab(nextTab);
    setFilter("");
    setPageCount(PAGE_SIZE);
    setPinnedGoes([]);
    if (nextTab === "held" && dirtyHeldRef.current) {
      dirtyHeldRef.current = false;
      holds.refresh();
    }
    if (siteOpen) closeSite(false);
    setListOpen(true);
    setTimeout(() => {
      listHeadingRef.current?.focus();
    }, 0);
  };

  const closeList = () => {
    setListOpen(false);
    setFilter("");
    setPinnedGoes([]);
    setTimeout(() => {
      listOpenerRef.current?.focus();
      listOpenerRef.current = null;
    }, 0);
  };

  // A take that ended, also while the part was closed, asks for the lists once. A screen
  // opened afterwards has asked already, so it counts only from there.
  const takesEnded = useTakesEnded();
  const takesSeen = useRef(takesEnded);
  useEffect(() => {
    if (takesSeen.current === takesEnded) return;
    takesSeen.current = takesEnded;
    onChanged();
  }, [takesEnded, onChanged]);

  // While the part is closed, its result or failure is also said.
  const saidJob = useRef(site);
  useEffect(() => {
    if (saidJob.current === site) return;
    saidJob.current = site;
    const line = siteLine(site);
    if (!siteOpen && line.text && (line.failed || site.state === "done")) announce(line.failed ? "alert" : "status", line.text);
  }, [site, siteOpen, announce]);

  const openSite = () => {
    setListOpen(false);
    setSiteOpen(true);
  };

  const closeSite = (back = true) => {
    setSiteOpen(false);
    closeSiteJob();
    if (back) setTimeout(() => sectionRef.current?.querySelector<HTMLElement>("[data-site]")?.focus(), 0);
  };

  const goRead = () => {
    closeSite(false);
    setTimeout(() => {
      sectionRef.current?.scrollIntoView?.({ block: "start" });
      cardHeadingRef.current?.focus();
    }, 0);
  };

  const handleUnderKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (filter.trim()) {
      setFilter("");
      filterInputRef.current?.focus();
      return;
    }
    closeList();
  };

  const handleToggleGoes = (item: ReadingPaperItem, afterLink: string | null, id: number, hold: Hold) => {
    setPinnedGoes((prev) =>
      prev.some((entry) => entry.item.link === item.link) ? prev : [...prev, { item, afterLink }],
    );
    dirtyHeldRef.current = true;
    void holds.toggle(id, item.name, hold, "read-goes").then(() => {
      void fetchReading();
    });
  };

  const handleToggleHeld = (id: number, name: string, hold: Hold) => {
    dirtyHeldRef.current = true;
    void holds.toggle(id, name, hold, "read-held").then(() => {
      void fetchReading();
    });
  };

  const handleReadOneClose = async (link: string, name: string) => {
    const id = docIdOf(link);
    if (id === null || readingOne[link] === "busy") return;
    setReadingOne((prev) => ({ ...prev, [link]: "busy" }));
    try {
      const res = await send<ReadByModel>("POST", `/api/documents/${id}/read`, {});
      if (!res.ok) {
        const msg = res.error?.message || `Sosia could not read ${name}.`;
        setReadingOne((prev) => ({ ...prev, [link]: msg }));
        announce("alert", `${msg} Nothing was changed.`);
        return;
      }
      setReadingOne((prev) => ({ ...prev, [link]: "done" }));
      announce("status", `Read ${name}.`);
      await fetchReading();
      onChanged();
    } catch (error) {
      if (ended(error)) return;
      const msg = error instanceof ApiError && error.code !== "internal" ? error.message : `Sosia could not read ${name}.`;
      setReadingOne((prev) => ({ ...prev, [link]: msg }));
      announce("alert", `${msg} Nothing was changed.`);
    }
  };

  if (loaded.state === "unavailable") return null;

  const heldCount =
    holds.list.state === "ready" ? holds.list.held : currentView ? currentView.held : 0;

  return (
    <section className="rp" id="read" ref={sectionRef} aria-labelledby="rp-heading">
      <h2 id="rp-heading">Read my papers</h2>

      {loaded.state === "loading" && (
        <div className="now">
          <p role="status">Looking at your papers…</p>
        </div>
      )}

      {loaded.state === "failed" && (
        <div className="now" role="alert">
          <h3 id="read-now" ref={cardHeadingRef} tabIndex={-1}>
            <Shape tone="no" /> {READ_LOAD_FAILED}
          </h3>
          <p>
            {loaded.message !== READ_LOAD_FAILED
              ? `${loaded.message} Nothing was sent. Nothing was changed.`
              : "Nothing was sent. Nothing was changed."}
          </p>
          <div className="do1">
            <button type="button" className="btn rp-btn-go mo-press" onClick={() => void fetchReading()}>
              Try again
            </button>
          </div>
        </div>
      )}

      {loaded.state === "ready" && currentView && kind && (
        <>
          <div className="rp-two">
            {/* Reading card comes first in DOM so on narrow screens (<1100px) it appears at the top; at >=1100px CSS grid places it in column 2. */}
            <ReadingCard
              view={currentView}
              kind={kind}
              heldCount={heldCount}
              busyAction={busyAction}
              actionError={actionError}
              barStill={barStill}
              headingRef={cardHeadingRef}
              startBtnRef={startBtnRef}
              stopBtnRef={stopBtnRef}
              onStart={handleStart}
              onStop={handleStop}
              onOpenList={openList}
            />

            <WhatIsIn
              view={currentView}
              mirror={mirror || currentView.mode === "mirror"}
              onChooseFiles={onChooseFiles}
              onAddPage={onAddPage}
              siteOpen={siteOpen}
              siteSays={siteOpen ? null : sitesLine}
              onSite={() => (siteOpen ? closeSite() : openSite())}
            />
          </div>

          {listOpen && (
            <div className="under mo-appear" id="under" onKeyDown={handleUnderKeyDown}>
              <div className="head">
                <h3 ref={listHeadingRef} tabIndex={-1}>
                  Which papers are read
                </h3>
                <button type="button" className="lk" onClick={closeList}>
                  Close list
                </button>
              </div>

              <div className="tabs" role="group" aria-label="Paper lists">
                <button
                  type="button"
                  className="tab mo-press"
                  aria-pressed={tab === "goes"}
                  onClick={() => switchTab("goes")}
                >
                  Going ({currentView.goes.length.toLocaleString("en")})
                </button>
                <button
                  type="button"
                  className="tab mo-press"
                  aria-pressed={tab === "held"}
                  onClick={() => switchTab("held")}
                >
                  Held ({heldCount.toLocaleString("en")})
                </button>
                <button
                  type="button"
                  className="tab mo-press"
                  aria-pressed={tab === "close"}
                  onClick={() => switchTab("close")}
                >
                  Close versions ({currentView.closeVersions.length.toLocaleString("en")})
                </button>
                {currentView.failed.length > 0 && (
                  <button
                    type="button"
                    className="tab mo-press"
                    aria-pressed={tab === "failed"}
                    onClick={() => switchTab("failed")}
                  >
                    Could not be read ({currentView.failed.length.toLocaleString("en")})
                  </button>
                )}
              </div>

              <PaperListBody
                view={currentView}
                tab={tab}
                holds={holds}
                pinnedGoes={pinnedGoes}
                mirror={mirror || currentView.mode === "mirror"}
                filter={filter}
                filterId={filterId}
                filterInputRef={filterInputRef}
                pageCount={pageCount}
                readingOne={readingOne}
                busyAction={busyAction}
                onFilterChange={(v) => {
                  setFilter(v);
                  setPageCount(PAGE_SIZE);
                }}
                onMore={() => setPageCount((n) => n + PAGE_SIZE)}
                onOpenPaper={onOpenPaper}
                onReadOneClose={handleReadOneClose}
                onRetryFailed={handleStart}
                onToggleGoes={handleToggleGoes}
                onToggleHeld={handleToggleHeld}
              />
            </div>
          )}
        </>
      )}

      {/* The website's pages stand beside the card: they stay when the card cannot be shown. */}
      {siteOpen && (
        <WebsitePages
          mirror={mirror || currentView?.mode === "mirror"}
          onClose={() => closeSite()}
          onChooseFiles={onChooseFiles}
          onGoRead={goRead}
          announce={announce}
          ended={ended}
        />
      )}
      {!siteOpen && loaded.state === "failed" && sitesLine.text && (
        <div className="site-alone">
          <p>
            {sitesLine.failed && <Shape tone="no" />} <b>{SITE_WORDS.lineName}</b> {sitesLine.text}
          </p>
          <button type="button" className="btn mo-press" data-site aria-expanded={false} onClick={openSite}>
            {SITE_WORDS.open}
            <span className="visually-hidden">: {SITE_WORDS.yourWebsite.toLowerCase()}</span>
          </button>
        </div>
      )}

      {loaded.state === "ready" && kind && currentView && stickyBar && (kind === "going" || kind === "stopped-owner" || kind === "limit" || kind === "stopped-error" || kind === "done" || kind === "done-failed") && (
        <StickyPhoneBar
          view={currentView}
          kind={kind}
          busyAction={busyAction}
          onStart={handleStart}
          onStop={handleStop}
          onDismiss={() => setStickyBar(false)}
        />
      )}

      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {liveStatus}
      </div>
      <div className="visually-hidden" role="alert" aria-live="assertive" aria-atomic="true">
        {liveAlert}
      </div>
    </section>
  );
}

function ReadingCard({
  view,
  kind,
  heldCount,
  busyAction,
  actionError,
  barStill,
  headingRef,
  startBtnRef,
  stopBtnRef,
  onStart,
  onStop,
  onOpenList,
}: {
  view: ReadingView;
  kind: CardKind;
  heldCount: number;
  busyAction: null | "start" | "stop";
  actionError: ActionError | null;
  barStill: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  startBtnRef: React.RefObject<HTMLButtonElement | null>;
  stopBtnRef: React.RefObject<HTMLButtonElement | null>;
  onStart: (event?: MouseEvent<HTMLButtonElement>) => void;
  onStop: (event?: MouseEvent<HTMLButtonElement>) => void;
  onOpenList: (tab: ListTab, trigger: HTMLElement | null) => void;
}) {
  const { done, all, currentNum } = progressNumbers(view);
  const timeText =
    view.msPerPaper !== null
      ? readTimeLeft(view.msPerPaper * view.left)
      : all >= 5
        ? READ_TIME_AFTER_FIVE
        : null;

  const modelSentence = view.model
    ? view.model.here
      ? `Nothing is sent off this computer. Sosia reads them with ${view.model.who}.`
      : `Each paper goes to ${view.model.who}. What is found waits for your yes.`
    : null;

  const renderCountsLinks = () => (
    <ul className="ways-of">
      {view.left > 0 && (
        <li>
          <span>{readPlural(view.left, "paper")} will be sent.</span>
          <button
            type="button"
            className="lk"
            onClick={(e) => onOpenList("goes", e.currentTarget)}
          >
            See which papers
          </button>
        </li>
      )}
      {heldCount > 0 && (
        <li>
          <span>{readPlural(heldCount, "paper is", "papers are")} held — not sent.</span>
          <button
            type="button"
            className="lk"
            onClick={(e) => onOpenList("held", e.currentTarget)}
          >
            See held papers
          </button>
        </li>
      )}
      {view.close > 0 && (
        <li>
          <span>{readPlural(view.close, "close version")} — skipped.</span>
          <button
            type="button"
            className="lk"
            onClick={(e) => onOpenList("close", e.currentTarget)}
          >
            See close versions
          </button>
        </li>
      )}
    </ul>
  );

  const renderReceipt = () => (
    <>
      <div className="receipt">
        {view.receipt.passesOpen && view.receipt.takenIn !== null && (
          <a href={waitingAutoHref()}>
            <b>{view.receipt.takenIn.toLocaleString("en")}</b>{" "}
            <span>{view.receipt.takenIn === 1 ? "line taken in automatically" : "lines taken in automatically"}</span>
          </a>
        )}
        <a href="#/waiting">
          <b>{view.receipt.questions.toLocaleString("en")}</b>{" "}
          <span>{view.receipt.questions === 1 ? "open question waiting for you" : "open questions waiting for you"}</span>
        </a>
        <a href={recordHref({ view: "facts", sort: "proof" })}>
          <b>{view.receipt.oneSource.toLocaleString("en")}</b>{" "}
          <span>{view.receipt.oneSource === 1 ? "fact with one source so far" : "facts with one source so far"}</span>
        </a>
      </div>
      {!view.receipt.passesOpen && <p className="soft sm">{READ_SHUT_NOTE}</p>}
    </>
  );

  const renderProgress = () => (
    <progress className="gone" max={all} value={done} aria-labelledby="read-now" />
  );

  const renderActionError = () => {
    if (!actionError) return null;
    const isStart = actionError.action === "start";
    const lead = isStart ? "The reading did not start." : "Not stopped.";
    const fallback = isStart ? READ_START_FAILED : READ_STOP_FAILED;
    const extra = actionError.message !== fallback ? `${actionError.message} ` : "";
    const kept = isStart
      ? "Nothing was sent, and nothing was changed."
      : "It is still reading. Nothing was changed.";
    return (
      <div className="nosave mo-appear" role="alert">
        <p>
          <Shape tone="no" />
          <span>
            <b>{lead}</b> {extra}
            {kept}
          </span>
        </p>
        <button
          type="button"
          className="lk"
          aria-disabled={busyAction !== null ? "true" : undefined}
          onClick={isStart ? onStart : onStop}
        >
          Try again
        </button>
      </div>
    );
  };

  return (
    <div className={`now${barStill ? " still" : ""}`}>
      {kind === "mirror" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            {READ_MIRROR_HEAD}
          </h3>
          <p>{READ_MIRROR_BODY}</p>
          <div className="do1">
            <a href="#/settings#own-records" className="btn mo-press">
              Settings
            </a>
          </div>
        </>
      )}

      {kind === "empty" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            No papers yet
          </h3>
          <p>Drop a resume, a LinkedIn export, or notes above to start. Nothing is read until you press the button.</p>
        </>
      )}

      {kind === "look" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            Looking at your papers first
          </h3>
          <p>{holdLookGoing(view.look.looked, view.look.all)}</p>
          <p className="soft sm">No paper is read before Sosia has looked at it.</p>
        </>
      )}

      {kind === "no-model" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            Choose a model before reading
          </h3>
          <p>
            Sosia needs a model to read your {readPlural(view.left, "paper")}. Reading does not start on its own.
          </p>
          {renderCountsLinks()}
          <div className="do1">
            <a href="#/settings#who" className="btn rp-btn-go mo-press">
              Choose a model
            </a>
          </div>
        </>
      )}

      {kind === "before" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            Read {readPlural(view.left, "paper")}
          </h3>
          {modelSentence && <p>{modelSentence}</p>}
          {renderCountsLinks()}
          <div className="do1">
            <button
              ref={startBtnRef}
              type="button"
              className="btn rp-btn-go mo-press"
              aria-disabled={busyAction !== null ? "true" : undefined}
              onClick={onStart}
              onKeyDown={guardKeyRepeat}
            >
              {busyAction === "start" ? "Starting…" : "Read my papers"}
            </button>
          </div>
          {renderActionError()}
        </>
      )}

      {kind === "fresh" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            {readPlural(view.left, "new paper")} to read
          </h3>
          <p>
            {readPlural(view.read, "paper is", "papers are")} already read.
            {modelSentence ? ` ${modelSentence}` : ""}
          </p>
          {renderCountsLinks()}
          <div className="do1">
            {view.model ? (
              <button
                ref={startBtnRef}
                type="button"
                className="btn rp-btn-go mo-press"
                aria-disabled={busyAction !== null ? "true" : undefined}
                onClick={onStart}
                onKeyDown={guardKeyRepeat}
              >
                {busyAction === "start" ? "Starting…" : view.left === 1 ? "Read it" : `Read these ${view.left.toLocaleString("en")}`}
              </button>
            ) : (
              <a href="#/settings#who" className="btn rp-btn-go mo-press">
                Choose a model
              </a>
            )}
          </div>
          {renderActionError()}
        </>
      )}

      {kind === "going" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            Reading paper {currentNum.toLocaleString("en")} of {all.toLocaleString("en")}
          </h3>
          {view.restarted && <p className="soft sm">{READ_RESTARTED_NOTE}</p>}
          <p className="doc">{view.current ? `Reading ${view.current}` : "Starting…"}</p>
          {renderProgress()}
          {timeText && <p className="soft sm">{timeText}</p>}
          {(view.found.jobs > 0 || view.found.tech > 0) && (
            <p className="soft sm">
              Found so far: {readPlural(view.found.jobs, "job")} · {view.found.tech.toLocaleString("en")} tech
            </p>
          )}
          <p className="soft sm">{READ_LEAVE_NOTE}</p>
          <div className="do1">
            <button
              ref={stopBtnRef}
              type="button"
              className="btn mo-press"
              aria-disabled={busyAction !== null ? "true" : undefined}
              onClick={onStop}
              onKeyDown={guardKeyRepeat}
            >
              {busyAction === "stop" ? "Stopping…" : "Stop"}
            </button>
            <div className="acts1">
              <button type="button" className="lk" onClick={(e) => onOpenList("goes", e.currentTarget)}>
                Which papers are read
              </button>
            </div>
          </div>
          {renderActionError()}
        </>
      )}

      {kind === "pass" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            Putting things in order
          </h3>
          <p>All {readPlural(view.read, "paper")} are read. Sosia is finishing up.</p>
        </>
      )}

      {kind === "stopped-owner" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            Stopped at paper {done.toLocaleString("en")} of {all.toLocaleString("en")}
          </h3>
          <p>What was found is kept. Reading stays stopped until you press Go on.</p>
          {renderProgress()}
          <div className="do1">
            <button
              ref={startBtnRef}
              type="button"
              className="btn rp-btn-go mo-press"
              aria-disabled={busyAction !== null ? "true" : undefined}
              onClick={onStart}
              onKeyDown={guardKeyRepeat}
            >
              {busyAction === "start" ? "Starting…" : "Go on"}
            </button>
            <div className="acts1">
              <button type="button" className="lk" onClick={(e) => onOpenList("goes", e.currentTarget)}>
                Which papers are read
              </button>
            </div>
          </div>
          {renderActionError()}
        </>
      )}

      {kind === "limit" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            <Shape tone="ask" /> Waiting for {view.model?.who ?? "your model"}
          </h3>
          <p>{view.stopped ?? "Your plan's limit was reached. What was found is kept; Sosia will try again later or when you press Go on."}</p>
          {view.nextRetryAt && <p className="soft sm">Next try around {readClockTime(view.nextRetryAt)}.</p>}
          {renderProgress()}
          <div className="do1">
            <button
              ref={startBtnRef}
              type="button"
              className="btn rp-btn-go mo-press"
              aria-disabled={busyAction !== null ? "true" : undefined}
              onClick={onStart}
              onKeyDown={guardKeyRepeat}
            >
              {busyAction === "start" ? "Trying…" : "Try now"}
            </button>
            <button
              ref={stopBtnRef}
              type="button"
              className="btn mo-press"
              aria-disabled={busyAction !== null ? "true" : undefined}
              onClick={onStop}
              onKeyDown={guardKeyRepeat}
            >
              {busyAction === "stop" ? "Stopping…" : "Stop"}
            </button>
            <div className="acts1">
              <button type="button" className="lk" onClick={(e) => onOpenList("goes", e.currentTarget)}>
                Which papers are read
              </button>
            </div>
          </div>
          {renderActionError()}
        </>
      )}

      {kind === "stopped-error" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            <Shape tone="no" /> {readStopHeading(view.stopCode, view.model?.who ?? null)}
          </h3>
          <p>{view.stopped ?? "Reading stopped before finishing."} What was found is kept.</p>
          {done > 0 && renderProgress()}
          <div className="do1">
            {view.stopCode === "no_model" ? (
              <a href="#/settings#who" className="btn rp-btn-go mo-press">
                Choose a model
              </a>
            ) : (
              <>
                <button
                  ref={startBtnRef}
                  type="button"
                  className="btn rp-btn-go mo-press"
                  aria-disabled={busyAction !== null ? "true" : undefined}
                  onClick={onStart}
                  onKeyDown={guardKeyRepeat}
                >
                  {busyAction === "start" ? "Starting…" : "Go on"}
                </button>
                {(view.stopCode === "bad_key" || view.stopCode === "not_signed_in" || view.stopCode === "model_not_running" || view.stopCode === "unknown_model") && (
                  <a href="#/settings#who" className="btn mo-press">
                    Settings
                  </a>
                )}
              </>
            )}
            <div className="acts1">
              <button type="button" className="lk" onClick={(e) => onOpenList("goes", e.currentTarget)}>
                Which papers are read
              </button>
            </div>
          </div>
          {renderActionError()}
        </>
      )}

      {kind === "done-failed" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            Finished: {view.read.toLocaleString("en")} of {(view.read + view.left).toLocaleString("en")} papers are read
          </h3>
          {renderReceipt()}
          <ul className="ways-of">
            <li>
              <span>
                <Shape tone="no" /> {readPlural(view.failed.length, "paper")} could not be read.
              </span>
              <button
                type="button"
                className="lk"
                onClick={(e) => onOpenList("failed", e.currentTarget)}
              >
                See which ones
              </button>
            </li>
          </ul>
          <div className="do1">
            <button
              ref={startBtnRef}
              type="button"
              className="btn rp-btn-go mo-press"
              aria-disabled={busyAction !== null ? "true" : undefined}
              onClick={onStart}
              onKeyDown={guardKeyRepeat}
            >
              {busyAction === "start"
                ? "Starting…"
                : view.failed.length === 1
                  ? "Read it again"
                  : `Read these ${view.failed.length.toLocaleString("en")} again`}
            </button>
            <div className="acts1">
              <button type="button" className="lk" onClick={(e) => onOpenList("goes", e.currentTarget)}>
                Which papers are read
              </button>
            </div>
          </div>
          {renderActionError()}
        </>
      )}

      {kind === "done" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            {view.read === 0
              ? "Nothing left to read"
              : view.read === 1
                ? "Your 1 paper is read"
                : `All ${view.read.toLocaleString("en")} papers are read`}
          </h3>
          {renderReceipt()}
          {(heldCount > 0 || view.close > 0) && renderCountsLinks()}
          <div className="do1">
            <div className="acts1">
              <button type="button" className="lk" onClick={(e) => onOpenList("goes", e.currentTarget)}>
                Which papers are read
              </button>
            </div>
          </div>
        </>
      )}

      {kind === "nothing" && (
        <>
          <h3 id="read-now" ref={headingRef} tabIndex={-1}>
            Nothing to send
          </h3>
          <p>
            {heldCount > 0 && view.close > 0
              ? "Every unread paper is either held or a close version of another."
              : heldCount > 0
                ? "Every unread paper is held. Let one go if you want Sosia to read it."
                : view.close > 0
                  ? "Only close versions are left."
                  : "Everything you added is already taken in."}
          </p>
          {(heldCount > 0 || view.close > 0) && renderCountsLinks()}
        </>
      )}
    </div>
  );
}

function WhatIsIn({
  view,
  mirror,
  onChooseFiles,
  onAddPage,
  siteOpen,
  siteSays,
  onSite,
}: {
  view: ReadingView;
  mirror: boolean;
  onChooseFiles: () => void;
  onAddPage: () => void;
  siteOpen: boolean;
  siteSays: { text: string; failed: boolean } | null;
  onSite: () => void;
}) {
  const saysId = useId();
  return (
    <div className="in" id="in">
      <h3>What is in</h3>
      <ul className="kinds" aria-label="What is in">
        {view.kinds.map((k) => {
          const label = SOURCE_KIND_LABELS[k.id];
          const summary = readKindSummary(k);
          const missing = k.missingPapers ?? [];
          return (
            <li key={k.id}>
              <span className="k">{label}</span>
              <span className={`w${k.in === 0 ? " soft" : ""}`}>{summary}</span>
              <span className="act">
                {k.id === "site" ? (
                  // On a copy too: the part opens and says why it cannot take pages.
                  <button
                    type="button"
                    className="btn mo-press"
                    data-site
                    aria-expanded={siteOpen}
                    aria-describedby={siteSays?.text ? saysId : undefined}
                    onClick={onSite}
                  >
                    {siteSays?.text ? SITE_WORDS.open : k.in ? SITE_WORDS.findMorePages : SITE_WORDS.findItsPages}
                    {siteSays?.text && <span className="visually-hidden">: {label.toLowerCase()}</span>}
                  </button>
                ) : (
                  !mirror &&
                  k.in === 0 &&
                  (k.id === "said" ? (
                    <a className="lk" href="#/talk">
                      Add
                    </a>
                  ) : (
                    <button type="button" className="lk" onClick={onChooseFiles}>
                      Add
                    </button>
                  ))
                )}
              </span>

              {k.id === "site" && (siteSays?.text || (k.in > 0 && !mirror)) && (
                <div className="more1 soft sm">
                  {siteSays?.text && (
                    <p id={saysId}>
                      {siteSays.failed && <Shape tone="no" />} {siteSays.text}
                    </p>
                  )}
                  {k.in > 0 && !mirror && (
                    <button type="button" className="lk" onClick={onAddPage}>
                      {READ_SITE_ADD_NOTE}
                    </button>
                  )}
                </div>
              )}

              {k.id === "certificates" && missing.length > 0 && (
                <ul className="more1 soft sm" aria-label="Certificates without a paper on file">
                  {missing.map((cert) => (
                    <li key={cert.name}>
                      <strong>{cert.name}</strong> —{" "}
                      {cert.held ? (
                        READ_CERT_HELD
                      ) : (
                        <>
                          {READ_CERT_NO_PAPER}
                          {!mirror && (
                            <>
                              {" "}
                              <button type="button" className="lk" onClick={onChooseFiles}>
                                Add the paper
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PaperListBody({
  view,
  tab,
  holds,
  pinnedGoes,
  mirror,
  filter,
  filterId,
  filterInputRef,
  pageCount,
  readingOne,
  busyAction,
  onFilterChange,
  onMore,
  onOpenPaper,
  onReadOneClose,
  onRetryFailed,
  onToggleGoes,
  onToggleHeld,
}: {
  view: ReadingView;
  tab: ListTab;
  holds: PaperHoldStore;
  pinnedGoes: PinnedGo[];
  mirror: boolean;
  filter: string;
  filterId: string;
  filterInputRef: React.RefObject<HTMLInputElement | null>;
  pageCount: number;
  readingOne: Record<string, "busy" | "done" | string>;
  busyAction: null | "start" | "stop";
  onFilterChange: (value: string) => void;
  onMore: () => void;
  onOpenPaper: (link: string, trigger: HTMLElement | null) => void;
  onReadOneClose: (link: string, name: string) => void;
  onRetryFailed: (event?: MouseEvent<HTMLButtonElement>) => void;
  onToggleGoes: (item: ReadingPaperItem, afterLink: string | null, id: number, hold: Hold) => void;
  onToggleHeld: (id: number, name: string, hold: Hold) => void;
}) {
  const q = filter.trim().toLowerCase();

  if (tab === "held") {
    if (holds.list.state === "loading") return <p role="status">Looking at held papers…</p>;
    if (holds.list.state === "failed") {
      return (
        <div className="nosave" role="alert">
          <p>
            <Shape tone="no" />
            <span>
              {HOLD_LIST_FAILED_HEAD} {HOLD_LIST_FAILED_BODY}
            </span>
          </p>
          <button type="button" className="lk" onClick={() => void holds.retryList()}>
            Try again
          </button>
        </div>
      );
    }
    if (holds.list.state !== "ready" || holds.list.items.length === 0) {
      return <p className="soft">{HOLD_NONE}</p>;
    }
    const items = holds.list.items;
    const filtered = q ? items.filter((item) => item.name.toLowerCase().includes(q)) : items;
    return (
      <div id="rows">
        {items.length > PAGE_SIZE && (
          <label className="find" htmlFor={filterId}>
            Find a paper
            <input
              id={filterId}
              ref={filterInputRef}
              className="field"
              type="search"
              value={filter}
              placeholder="Filter by name"
              onChange={(e) => onFilterChange(e.target.value)}
            />
          </label>
        )}
        <ul className="rows">
          {filtered.map((item) => {
            const id = docIdOf(item.link);
            const hold = holds.holdFor(item.link, { state: item.state, by: item.by, reason: item.reason });
            const now = holds.nowFor(item.link);
            const loud = holds.loudFor(item.link, "read-held");
            const isHeld = hold.state === "held";
            return (
              <li key={item.link} className="f">
                <b>
                  <a
                    href={addOpenHref(item.link)}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenPaper(item.link, e.currentTarget);
                    }}
                  >
                    {item.name}
                  </a>
                </b>
                <span className={`st soft sm${loud && (now === "held" || now === "free") ? " mo-appear" : ""}`}>
                  {isHeld ? holdWhy(hold.reason) : HOLD_BACK}
                </span>
                <span className="do">
                  {!mirror && id !== null && (
                    <PaperHoldButton
                      name={item.name}
                      hold={hold}
                      now={now}
                      onPress={() => onToggleHeld(id, item.name, hold)}
                    />
                  )}
                </span>
                {loud && now === "failed" && id !== null && (
                  <PaperHoldNotSaved
                    name={item.name}
                    hold={hold}
                    onRetry={() => onToggleHeld(id, item.name, hold)}
                  />
                )}
              </li>
            );
          })}
        </ul>
        {holds.list.next && !q && (
          <div className="do1">
            <button
              type="button"
              className="btn mo-press"
              disabled={holds.loadingMore}
              onClick={() => void holds.loadMore()}
            >
              {holds.loadingMore ? "Loading…" : "Show 10 more"}
            </button>
          </div>
        )}
      </div>
    );
  }

  if (tab === "goes") {
    const allItems = mergePinnedGoes(view.goes, pinnedGoes);
    if (allItems.length === 0) return <p className="soft">No papers in this list.</p>;
    const filtered = q ? allItems.filter((item) => item.name.toLowerCase().includes(q)) : allItems;
    const shown = filtered.slice(0, pageCount);
    return (
      <div id="rows">
        {allItems.length > PAGE_SIZE && (
          <label className="find" htmlFor={filterId}>
            Find a paper
            <input
              id={filterId}
              ref={filterInputRef}
              className="field"
              type="search"
              value={filter}
              placeholder="Filter by name"
              onChange={(e) => onFilterChange(e.target.value)}
            />
          </label>
        )}
        <ul className="rows">
          {shown.map((item) => {
            const id = docIdOf(item.link);
            const hold = holds.holdFor(item.link, { state: "free", by: "words", reason: null });
            const now = holds.nowFor(item.link);
            const loud = holds.loudFor(item.link, "read-goes");
            const fullIdx = allItems.findIndex((it) => it.link === item.link);
            const afterLink = fullIdx > 0 ? allItems[fullIdx - 1]!.link : null;
            return (
              <li key={item.link} className="f">
                <b>
                  <a
                    href={addOpenHref(item.link)}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenPaper(item.link, e.currentTarget);
                    }}
                  >
                    {item.name}
                  </a>{" "}
                  <small>{SOURCE_KIND_LABELS[item.kind]}</small>
                </b>
                <PaperHoldStatusCell hold={hold} now={now} loud={loud}>
                  <span className="soft sm">{item.read ? "Read" : "Will be sent"}</span>
                </PaperHoldStatusCell>
                <span className="do">
                  {!mirror && id !== null && (
                    <PaperHoldButton
                      name={item.name}
                      hold={hold}
                      now={now}
                      onPress={() => onToggleGoes(item, afterLink, id, hold)}
                    />
                  )}
                </span>
                {loud && now === "failed" && id !== null && (
                  <PaperHoldNotSaved
                    name={item.name}
                    hold={hold}
                    onRetry={() => onToggleGoes(item, afterLink, id, hold)}
                  />
                )}
              </li>
            );
          })}
        </ul>
        {filtered.length > shown.length && (
          <div className="do1">
            <button type="button" className="btn mo-press" onClick={onMore}>
              Show 10 more
            </button>
          </div>
        )}
      </div>
    );
  }

  if (tab === "close") {
    const allItems = view.closeVersions;
    if (allItems.length === 0) return <p className="soft">No close versions.</p>;
    const filtered = q
      ? allItems.filter(
          (item) => item.name.toLowerCase().includes(q) || item.closeOf.toLowerCase().includes(q),
        )
      : allItems;
    const shown = filtered.slice(0, pageCount);
    return (
      <div id="rows">
        {allItems.length > PAGE_SIZE && (
          <label className="find" htmlFor={filterId}>
            Find a paper
            <input
              id={filterId}
              ref={filterInputRef}
              className="field"
              type="search"
              value={filter}
              placeholder="Filter by name"
              onChange={(e) => onFilterChange(e.target.value)}
            />
          </label>
        )}
        <ul className="rows">
          {shown.map((item) => {
            const st = readingOne[item.link];
            return (
              <li key={item.link} className="f">
                <b>
                  <a
                    href={addOpenHref(item.link)}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenPaper(item.link, e.currentTarget);
                    }}
                  >
                    {item.name}
                  </a>
                </b>
                <span className="st soft sm">{READ_CLOSE_OFFERED(item.closeOf)}</span>
                <span className="do">
                  {!mirror && (
                    <button
                      type="button"
                      className="lk"
                      aria-disabled={st === "busy" ? "true" : undefined}
                      onClick={() => onReadOneClose(item.link, item.name)}
                    >
                      {st === "busy" ? "Reading…" : st === "done" ? "Read" : "Read this one"}
                    </button>
                  )}
                </span>
                {st && st !== "busy" && st !== "done" && (
                  <div className="nosave" role="alert">
                    <p className="mo-appear">
                      <Shape tone="no" />
                      <span>
                        {st} Nothing was changed.
                      </span>
                    </p>
                    <button
                      type="button"
                      className="lk"
                      aria-label={`Try again: read ${item.name}`}
                      onClick={() => onReadOneClose(item.link, item.name)}
                    >
                      Try again
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {filtered.length > shown.length && (
          <div className="do1">
            <button type="button" className="btn mo-press" onClick={onMore}>
              Show 10 more
            </button>
          </div>
        )}
      </div>
    );
  }

  // tab === "failed"
  const failed = view.failed;
  if (failed.length === 0) return <p className="soft">Every paper could be read.</p>;
  return (
    <div id="rows">
      <ul className="rows">
        {failed.map((item) => (
          <li key={item.link} className="f">
            <b>
              <a
                href={addOpenHref(item.link)}
                onClick={(e) => {
                  e.preventDefault();
                  onOpenPaper(item.link, e.currentTarget);
                }}
              >
                {item.name}
              </a>
            </b>
            <span className="st soft sm">{item.reason}</span>
            <span className="do" />
          </li>
        ))}
      </ul>
      {!mirror && (
        <div className="do1">
          <button
            type="button"
            className="btn rp-btn-go mo-press"
            aria-disabled={busyAction !== null ? "true" : undefined}
            onClick={onRetryFailed}
            onKeyDown={guardKeyRepeat}
          >
            {busyAction === "start"
              ? "Starting…"
              : failed.length === 1
                ? "Read it again"
                : `Read these ${failed.length.toLocaleString("en")} again`}
          </button>
        </div>
      )}
    </div>
  );
}

function StickyPhoneBar({
  view,
  kind,
  busyAction,
  onStart,
  onStop,
  onDismiss,
}: {
  view: ReadingView;
  kind: CardKind;
  busyAction: null | "start" | "stop";
  onStart: (event?: MouseEvent<HTMLButtonElement>) => void;
  onStop: (event?: MouseEvent<HTMLButtonElement>) => void;
  onDismiss: () => void;
}) {
  const { done, all } = progressNumbers(view);
  return (
    <div className="rp-stopbar" role="region" aria-label="Reading controls">
      <span className="n">
        {kind === "going"
          ? `${done.toLocaleString("en")} of ${all.toLocaleString("en")}`
          : kind === "stopped-owner"
            ? `Stopped · ${done.toLocaleString("en")} of ${all.toLocaleString("en")}`
            : kind === "limit"
              ? "Waiting for model"
              : kind === "done" || kind === "done-failed"
                ? "Finished reading"
                : "Reading stopped"}
      </span>
      {kind === "going" ? (
        <button
          type="button"
          className="btn mo-press"
          aria-disabled={busyAction !== null ? "true" : undefined}
          onClick={onStop}
          onKeyDown={guardKeyRepeat}
        >
          {busyAction === "stop" ? "Stopping…" : "Stop"}
        </button>
      ) : kind === "done" || kind === "done-failed" ? (
        <button type="button" className="btn mo-press" onClick={onDismiss}>
          Close
        </button>
      ) : (
        <button
          type="button"
          className="btn rp-btn-go mo-press"
          aria-disabled={busyAction !== null ? "true" : undefined}
          onClick={onStart}
          onKeyDown={guardKeyRepeat}
        >
          {kind === "limit" ? "Try now" : "Go on"}
        </button>
      )}
    </div>
  );
}

/**
 * One quiet line on Home while reading runs, waits, or finished with a receipt (until closed).
 * Hidden before starting, when stopped by the owner, or on mirrors.
 */
export function HomeReadingLine({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [view, setView] = useState<ReadingView | null>(null);
  const [dismissedSig, setDismissedSig] = useState<string | null>(() => readDismissed());

  const load = useCallback(async () => {
    try {
      const next = await get<ReadingView>("/api/reading");
      setView(next);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded();
        return;
      }
      // 404 not_found or transient error: stay quiet on Home.
      setView(null);
    }
  }, [onSessionEnded]);

  useEffect(() => {
    void load();
  }, [load]);
  useFollow(() => void load());

  const polling = Boolean(view && (view.state === "going" || view.followOn));
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => {
      void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [polling, load]);

  if (!view) return null;
  const kind = deriveKind(view);
  const { done, all } = progressNumbers(view);
  const href = addReadHref();

  if (kind === "going") {
    const timeText = view.msPerPaper !== null ? readTimeLeft(view.msPerPaper * view.left) : null;
    return (
      <div className="athome" role="region" aria-label="Reading your papers">
        <p>
          Reading your papers — {done.toLocaleString("en")} of {all.toLocaleString("en")}
          {timeText ? ` (${timeText.toLowerCase()})` : ""}.
        </p>
        <a href={href}>See reading</a>
      </div>
    );
  }

  if (kind === "pass") {
    return (
      <div className="athome" role="region" aria-label="Reading your papers">
        <p>All {readPlural(view.read, "paper")} are read. Putting things in order.</p>
        <a href={href}>See reading</a>
      </div>
    );
  }

  if (kind === "limit") {
    return (
      <div className="athome needs" role="region" aria-label="Reading your papers">
        <p>
          Waiting for {view.model?.who ?? "your model"} — {done.toLocaleString("en")} of {all.toLocaleString("en")} papers read.
        </p>
        <a href={href}>See reading</a>
      </div>
    );
  }

  if (kind === "stopped-error") {
    return (
      <div className="athome needs" role="region" aria-label="Reading your papers">
        <p>
          {readStopHeading(view.stopCode, view.model?.who ?? null)} — {done.toLocaleString("en")} of {all.toLocaleString("en")} papers read.
        </p>
        <a href={href}>See why</a>
      </div>
    );
  }

  if ((kind === "done" || kind === "done-failed") && view.read > 0) {
    const sig = receiptKey(view);
    if (dismissedSig === sig) return null;
    return (
      <div className={`athome${kind === "done-failed" ? " needs" : ""}`} role="region" aria-label="Reading finished">
        <p>
          Finished reading your papers:{" "}
          {view.receipt.passesOpen && view.receipt.takenIn !== null && (
            <>
              <a href={waitingAutoHref()}>
                {readPlural(view.receipt.takenIn, "line")} taken in
              </a>
              {" · "}
            </>
          )}
          <a href="#/waiting">{readPlural(view.receipt.questions, "open question")}</a>
          {" · "}
          <a href={recordHref({ view: "facts", sort: "proof" })}>
            {readPlural(view.receipt.oneSource, "fact")} with one source
          </a>
          {kind === "done-failed" && (
            <>
              {" · "}
              <a href={href}>{readPlural(view.failed.length, "paper")} could not be read</a>
            </>
          )}
        </p>
        <button
          type="button"
          className="lk"
          onClick={() => {
            writeDismissed(sig);
            setDismissedSig(sig);
          }}
        >
          Close
        </button>
      </div>
    );
  }

  return null;
}
