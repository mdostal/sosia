// The log of what Sosia took in automatically, grouped by pass and job, with undo and take-in-again (rt-28a, Brief D).
// Always says "pass" / "passes", never "round". Judging opens from here (Judge.tsx, rt-86); what was said of a line shows on it and can be taken back. No waiting-yes / mo-meet / mo-tick motion.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ApiError, get, send } from "../api.ts";
import { useFollow } from "../follow.ts";
import type { AutoAgain, AutoLog as AutoLogData, AutoLogJob, AutoLogLine, AutoLogPass, AutoRatedBack, AutoUndo, LeftLine, LeftOut } from "../api/passes.ts";
import { settingsAutomaticHref, waitingJudgeHref } from "../route.ts";
import { MarkKey, SureMark } from "./Marks.tsx";
import { AUTO_KIND_WORDS, AUTO_LOG_WORDS, ratedWrongKept } from "./states.ts";
import { day } from "./Turns.tsx";

const NARROW = "(max-width: 1099px)";
const PAGE_LIMIT = 50;
const VISIBLE_PASSES = 5;
const STEP_SIZE = 50;
const SINGLE_PRESS = /^p_[0-9a-f]{16}:1:\d+(?::k:[0-9,-]+)?$/;
const attrEscape = (value: string): string => value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

const KIND_FILTERS: Array<[string, string]> = [
  ["all", "All"],
  ["role", "Roles"],
  ["project", "Projects"],
  ["skill", "Skills"],
  ["tie", "Ties"],
  ["client", "Clients"],
  ["certification", "Certificates"],
  ["outcome", "Outcomes"],
  ["employer", "Employers"],
  ["education", "Education"],
];

const kindWord = (kind: string): string => AUTO_KIND_WORDS[kind] ?? kind;

function useNarrow(): boolean {
  const query = () => (typeof matchMedia === "function" ? matchMedia(NARROW) : null);
  const [narrow, setNarrow] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const list = query();
    if (!list) return;
    const changed = () => setNarrow(list.matches);
    changed();
    list.addEventListener?.("change", changed);
    return () => list.removeEventListener?.("change", changed);
  }, []);
  return narrow;
}

function ChevronIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <path d="M6 3.5L10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="2.25" />
    </svg>
  );
}

export interface AutoLogProps {
  initial?: AutoLogData | null;
  /** Back from judging: the way to it gets the focus. */
  judged?: boolean;
  mirror: boolean;
  onOpenSource: (link: string, button: HTMLElement) => void;
  onJumpForYou: () => void;
  onSessionEnded: () => void;
}

interface LongUndoState {
  phase: "running" | "stopped";
  which: { all: true } | { pass: number } | { job: number; pass?: number };
  scopeKey: string;
  done: number;
  total: number;
  left: number;
  press: string | null;
  kept: LeftLine[];
}

interface KeptReceipt {
  undoneCount: number;
  kept: LeftLine[];
  press: string | null;
}

interface AgainReceipt {
  taken: number;
  leftOut: LeftOut[];
}

interface LineFailure {
  lineId: number;
  action: "undo" | "again" | "rating";
  message: string;
}

export function AutoLog({ initial, judged, mirror, onOpenSource, onJumpForYou, onSessionEnded }: AutoLogProps) {
  const narrow = useNarrow();
  const rootRef = useRef<HTMLDivElement>(null);
  const stopRef = useRef(false);
  const pendingFocus = useRef<string | null>(judged ? "[data-judge]" : null);

  const [data, setData] = useState<AutoLogData | null>(initial ?? null);
  const [loading, setLoading] = useState<boolean>(initial === undefined || initial === null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [showEarlier, setShowEarlier] = useState(false);

  // Selected job on desktop (>= 1100px) and opened jobs inline (mobile or few-pass mode)
  const [pickedJobKey, setPickedJobKey] = useState<string | null>(() => initial?.passes[0]?.jobs[0]?.key ?? null);
  const [openJobs, setOpenJobs] = useState<Set<string>>(() => {
    const start = new Set<string>();
    if (initial && initial.totalLines < 10) {
      for (const p of initial.passes) {
        for (const j of p.jobs) start.add(j.key);
      }
    }
    return start;
  });

  // Per-job paginated lines cache (for logs larger than 50 lines where GET /api/auto paginates)
  const [jobPages, setJobPages] = useState<Record<string, { lines: AutoLogLine[]; next: number | null; loading: boolean }>>({});
  const [openSources, setOpenSources] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [undoAllAsked, setUndoAllAsked] = useState(false);
  const [longUndo, setLongUndo] = useState<LongUndoState | null>(null);
  const [keptReceipt, setKeptReceipt] = useState<KeptReceipt | null>(null);
  const [againReceipt, setAgainReceipt] = useState<AgainReceipt | null>(null);
  const [keptLineIds, setKeptLineIds] = useState<Set<number>>(() => new Set());
  const [lineFailure, setLineFailure] = useState<LineFailure | null>(null);
  const [bulkError, setBulkError] = useState<{ message: string; retry: (() => void) | null } | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState<string>("");
  const [lastPressByScope, setLastPressByScope] = useState<Record<string, string>>({});

  const announce = useCallback((msg: string) => {
    setLiveMessage("");
    queueMicrotask(() => setLiveMessage(msg));
  }, []);

  const scheduleFocus = useCallback((selector: string) => {
    pendingFocus.current = selector;
  }, []);

  useEffect(() => {
    const selector = pendingFocus.current;
    if (!selector || busy) return;
    const target = rootRef.current?.querySelector<HTMLElement>(selector);
    if (!target || (target as HTMLButtonElement).disabled) return;
    pendingFocus.current = null;
    target.focus();
  });

  const handleApiError = useCallback(
    (error: unknown, fallback: string): string => {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded();
        return error.message;
      }
      if (error instanceof ApiError && error.message) return error.message;
      return fallback;
    },
    [onSessionEnded],
  );

  const loadOverview = useCallback(
    async (opts: { silent?: boolean; passesLimit?: number } = {}): Promise<AutoLogData | null> => {
      if (!opts.silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const res = await get<AutoLogData>("/api/auto", opts.passesLimit ? { passes: opts.passesLimit } : {});
        setData(res);
        setJobPages({});
        setPickedJobKey((prev) => {
          const exists = prev && res.passes.some((p) => p.jobs.some((j) => j.key === prev));
          return exists ? prev : (res.passes[0]?.jobs[0]?.key ?? null);
        });
        setOpenJobs((prev) => {
          const next = new Set(prev);
          if (res.totalLines < 10) {
            for (const p of res.passes) {
              for (const j of p.jobs) next.add(j.key);
            }
          }
          return next;
        });
        return res;
      } catch (error) {
        const msg = handleApiError(error, AUTO_LOG_WORDS.loadFailed);
        setLoadError(msg);
        return null;
      } finally {
        if (!opts.silent) setLoading(false);
      }
    },
    [handleApiError],
  );

  useEffect(() => {
    if (initial !== undefined && initial !== null) {
      setData(initial);
      setLoading(false);
      setPickedJobKey((prev) => {
        const exists = prev && initial.passes.some((p) => p.jobs.some((j) => j.key === prev));
        return exists ? prev : (initial.passes[0]?.jobs[0]?.key ?? null);
      });
      setOpenJobs((prev) => {
        const next = new Set(prev);
        if (initial.totalLines < 10) {
          for (const p of initial.passes) {
            for (const j of p.jobs) next.add(j.key);
          }
        }
        return next;
      });
      return;
    }
    void loadOverview();
  }, [initial, loadOverview]);
  // Where the screen around it does not read the log, it does so itself.
  useFollow(() => {
    if (!initial) void loadOverview({ silent: data !== null });
  }, loadError !== null);

  const fetchJobPage = useCallback(
    async (passId: number, jobKey: string, opts: { before?: number; kind?: string } = {}) => {
      const cacheKey = `${jobKey}|${opts.kind ?? "all"}`;
      setJobPages((prev) => ({
        ...prev,
        [cacheKey]: { lines: opts.before ? (prev[cacheKey]?.lines ?? []) : [], next: prev[cacheKey]?.next ?? null, loading: true },
      }));
      try {
        const params: Record<string, string | number | undefined> = {
          pass: passId,
          job: jobKey,
          limit: PAGE_LIMIT,
          ...(opts.before ? { before: opts.before } : {}),
          ...(opts.kind && opts.kind !== "all" ? { kind: opts.kind } : {}),
        };
        const res = await get<AutoLogData>("/api/auto", params);
        setJobPages((prev) => ({
          ...prev,
          [cacheKey]: {
            lines: opts.before ? [...(prev[cacheKey]?.lines ?? []), ...res.lines] : res.lines,
            next: res.next,
            loading: false,
          },
        }));
      } catch (error) {
        handleApiError(error, AUTO_LOG_WORDS.loadFailed);
        setJobPages((prev) => ({
          ...prev,
          [cacheKey]: { lines: prev[cacheKey]?.lines ?? [], next: prev[cacheKey]?.next ?? null, loading: false },
        }));
      }
    },
    [handleApiError],
  );

  // When overview is paginated (data.next !== null), fetch the picked job's page on demand
  const needsJobFetch = Boolean(data && data.next !== null);
  const findJob = useCallback(
    (jobKey: string | null): { pass: AutoLogPass; job: AutoLogJob } | null => {
      if (!data || !jobKey) return null;
      for (const pass of data.passes) {
        for (const job of pass.jobs) {
          if (job.key === jobKey) return { pass, job };
        }
      }
      return null;
    },
    [data],
  );

  useEffect(() => {
    if (!needsJobFetch || !pickedJobKey) return;
    const found = findJob(pickedJobKey);
    if (!found) return;
    const cacheKey = `${pickedJobKey}|${kindFilter}`;
    if (jobPages[cacheKey]) return;
    void fetchJobPage(found.pass.id, pickedJobKey, { kind: kindFilter });
  }, [needsJobFetch, pickedJobKey, kindFilter, findJob, jobPages, fetchJobPage]);

  const linesForJob = useCallback(
    (job: AutoLogJob): { lines: AutoLogLine[]; next: number | null; loading: boolean } => {
      const cacheKey = `${job.key}|${kindFilter}`;
      const cached = jobPages[cacheKey];
      if (cached) return cached;
      if (!data) return { lines: [], next: null, loading: false };
      const local = data.lines.filter((line) => line.jobKey === job.key && (kindFilter === "all" || line.kind === kindFilter));
      return { lines: local, next: null, loading: false };
    },
    [data, jobPages, kindFilter],
  );

  const visiblePasses = useMemo(() => {
    if (!data) return [];
    return showEarlier ? data.passes : data.passes.slice(0, VISIBLE_PASSES);
  }, [data, showEarlier]);

  const earlierCount = useMemo(() => {
    if (!data) return 0;
    const total = Math.max(data.totalPasses, data.passes.length);
    return Math.max(0, total - VISIBLE_PASSES);
  }, [data]);

  const fewMode = useMemo(() => Boolean(data && data.totalLines > 0 && data.totalLines < 10), [data]);

  useEffect(() => {
    if (!undoAllAsked) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setUndoAllAsked(false);
        scheduleFocus("[data-undo-all]");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [undoAllAsked, scheduleFocus]);

  // Kinds shown in filter pills: always "All", plus any kind present in the loaded lines (or standard set if log is paginated)
  const filterPills = useMemo(() => {
    if (!data) return KIND_FILTERS.slice(0, 1);
    if (data.next !== null) return KIND_FILTERS;
    const present = new Set(data.lines.map((l) => l.kind));
    const pills: Array<[string, string]> = [["all", "All"]];
    for (const [k, label] of KIND_FILTERS) {
      if (k !== "all" && present.has(k)) pills.push([k, label]);
    }
    for (const k of present) {
      if (!pills.some(([id]) => id === k)) pills.push([k, kindWord(k)]);
    }
    return pills;
  }, [data]);

  // ---- Actions ----

  const reloadCurrent = useCallback(
    async (keepJobKey?: string | null) => {
      const fresh = await loadOverview({ silent: true, passesLimit: showEarlier ? 200 : undefined });
      if (fresh && fresh.next !== null && keepJobKey) {
        const found = fresh.passes.flatMap((p) => p.jobs.map((j) => ({ pass: p, job: j }))).find((x) => x.job.key === keepJobKey);
        if (found) await fetchJobPage(found.pass.id, keepJobKey, { kind: kindFilter });
      }
    },
    [loadOverview, showEarlier, fetchJobPage, kindFilter],
  );

  const undoLine = async (line: AutoLogLine) => {
    setBusy(true);
    setLineFailure(null);
    setBulkError(null);
    setStatusBanner(null);
    setAgainReceipt(null);
    try {
      const res = await send<AutoUndo>("POST", "/api/auto/undo", { line: line.id });
      if (res.kept.length > 0) {
        setKeptLineIds((prev) => new Set([...prev, ...res.kept.map((k) => k.id)]));
        setKeptReceipt({ undoneCount: res.undone.length, kept: res.kept, press: res.press || null });
        announce(AUTO_LOG_WORDS.keptHeading(res.undone.length, res.kept.length));
        scheduleFocus("#kept-h");
      } else {
        const label = line.name ?? AUTO_LOG_WORDS.heldLine;
        announce(`Undone: ${label}. You can take it in again.`);
        scheduleFocus(`[data-take-again-line="${line.id}"]`);
      }
      await reloadCurrent(line.jobKey);
    } catch (error) {
      const message = handleApiError(error, AUTO_LOG_WORDS.undoFailedTitle);
      setLineFailure({ lineId: line.id, action: "undo", message });
      scheduleFocus(`[data-retry-line="${line.id}"]`);
    } finally {
      setBusy(false);
    }
  };

  const againLine = async (line: AutoLogLine) => {
    setBusy(true);
    setLineFailure(null);
    setBulkError(null);
    setStatusBanner(null);
    setKeptReceipt(null);
    try {
      // A line judged wrong was also said no to. Taking it in again takes that judgement back.
      if (line.rating === "wrong") {
        await send<AutoRatedBack>("POST", "/api/auto/rate/back", { id: line.id });
        setAgainReceipt(null);
        announce(`Taken in again: ${line.name ?? AUTO_LOG_WORDS.heldLine}.`);
        scheduleFocus(`[data-undo-line="${line.id}"]`);
        return await reloadCurrent(line.jobKey);
      }
      const payload = line.press && SINGLE_PRESS.test(line.press) ? { press: line.press } : { line: line.id };
      const res = await send<AutoAgain>("POST", "/api/auto/again", payload);
      if (res.leftOut.length > 0) {
        setAgainReceipt({ taken: res.taken, leftOut: res.leftOut });
        announce(AUTO_LOG_WORDS.againHeading(res.taken, res.leftOut.length));
        scheduleFocus("#again-h");
      } else {
        const label = line.name ?? AUTO_LOG_WORDS.heldLine;
        setAgainReceipt(null);
        announce(`Taken in again: ${label}.`);
        scheduleFocus(`[data-undo-line="${line.id}"]`);
      }
      await reloadCurrent(line.jobKey);
    } catch (error) {
      const message = handleApiError(error, AUTO_LOG_WORDS.againFailedTitle);
      setLineFailure({ lineId: line.id, action: "again", message });
      scheduleFocus(`[data-retry-line="${line.id}"]`);
    } finally {
      setBusy(false);
    }
  };

  /** Takes back what the owner said of a line in use. A yes that it gave goes with it. */
  const takeRatingBack = async (line: AutoLogLine) => {
    setBusy(true);
    setLineFailure(null);
    setBulkError(null);
    setStatusBanner(null);
    try {
      await send<AutoRatedBack>("POST", "/api/auto/rate/back", { id: line.id });
      setKeptReceipt(null);
      setKeptLineIds((prev) => new Set([...prev].filter((id) => id !== line.id)));
      announce(`Taken back: ${line.name ?? AUTO_LOG_WORDS.heldLine} has no rating now.`);
      scheduleFocus(`[data-undo-line="${line.id}"]`);
      await reloadCurrent(line.jobKey);
    } catch (error) {
      setLineFailure({ lineId: line.id, action: "rating", message: handleApiError(error, AUTO_LOG_WORDS.ratingFailedTitle) });
      scheduleFocus(`[data-retry-line="${line.id}"]`);
    } finally {
      setBusy(false);
    }
  };

  const runSteppedUndo = async (
    which: { all: true } | { pass: number } | { job: number; pass?: number },
    totalCount: number,
    scopeKey: string,
    resume?: { done: number; press: string | null; kept: LeftLine[] },
  ) => {
    stopRef.current = false;
    setBusy(true);
    setUndoAllAsked(false);
    setLineFailure(null);
    setBulkError(null);
    setStatusBanner(null);
    setAgainReceipt(null);

    const useStepped = totalCount > STEP_SIZE || Boolean(resume);
    let done = resume?.done ?? 0;
    let press = resume?.press ?? null;
    let kept: LeftLine[] = [...(resume?.kept ?? [])];
    let remaining = Math.max(0, totalCount - done);

    if (useStepped) {
      setLongUndo({ phase: "running", which, scopeKey, done, total: totalCount, left: remaining, press, kept });
    }

    try {
      for (;;) {
        if (stopRef.current) {
          setLongUndo({ phase: "stopped", which, scopeKey, done, total: totalCount, left: remaining, press, kept });
          announce(AUTO_LOG_WORDS.undoStoppedLead(done, remaining));
          scheduleFocus("[data-go-on-undo]");
          await reloadCurrent(pickedJobKey);
          return;
        }
        const body = useStepped
          ? { ...which, limit: STEP_SIZE, ...(press ? { press } : {}) }
          : which;
        const res = await send<AutoUndo>("POST", "/api/auto/undo", body);
        done += res.undone.length;
        if (res.press) press = res.press;
        let freshKeptCount = 0;
        if (res.kept.length) {
          const seenKept = new Set(kept.map((k) => k.id));
          const freshKept = res.kept.filter((k) => !seenKept.has(k.id));
          freshKeptCount = freshKept.length;
          if (freshKept.length) {
            kept = [...kept, ...freshKept];
            setKeptLineIds((prev) => new Set([...prev, ...freshKept.map((k) => k.id)]));
          }
        }
        remaining = res.left;
        if (press) setLastPressByScope((prev) => ({ ...prev, [scopeKey]: press! }));

        if (!useStepped || remaining === 0 || (res.undone.length === 0 && freshKeptCount === 0)) {
          setLongUndo(null);
          if (kept.length > 0) {
            setKeptReceipt({ undoneCount: done, kept, press });
            announce(AUTO_LOG_WORDS.keptHeading(done, kept.length));
            scheduleFocus("#kept-h");
          } else {
            const msg = `${done.toLocaleString("en")} ${done === 1 ? "line is" : "lines are"} undone. You can take ${done === 1 ? "it" : "them"} in again below.`;
            setStatusBanner(msg);
            announce(msg);
          }
          await reloadCurrent(pickedJobKey);
          return;
        }
        setLongUndo({ phase: "running", which, scopeKey, done, total: totalCount, left: remaining, press, kept });
      }
    } catch (error) {
      const message = handleApiError(error, "Sosia could not undo just now.");
      setLongUndo(done > 0 ? { phase: "stopped", which, scopeKey, done, total: totalCount, left: remaining, press, kept } : null);
      setBulkError({
        message,
        retry: () => void runSteppedUndo(which, totalCount, scopeKey, done > 0 ? { done, press, kept } : undefined),
      });
    } finally {
      setBusy(false);
    }
  };

  const runTakeAgainScope = async (
    payload: { press: string } | { pass: number } | { job: number; pass?: number } | { all: true },
    focusAfter?: string,
  ) => {
    setBusy(true);
    setLineFailure(null);
    setBulkError(null);
    setKeptReceipt(null);
    setLongUndo(null);
    try {
      const res = await send<AutoAgain>("POST", "/api/auto/again", payload);
      if (res.leftOut.length > 0) {
        setAgainReceipt({ taken: res.taken, leftOut: res.leftOut });
        announce(AUTO_LOG_WORDS.againHeading(res.taken, res.leftOut.length));
        scheduleFocus("#again-h");
      } else {
        setAgainReceipt(null);
        const msg = `${res.taken.toLocaleString("en")} ${res.taken === 1 ? "line was" : "lines were"} taken in again.`;
        setStatusBanner(msg);
        announce(msg);
        if (focusAfter) scheduleFocus(focusAfter);
      }
      await reloadCurrent(pickedJobKey);
    } catch (error) {
      const message = handleApiError(error, AUTO_LOG_WORDS.againFailedTitle);
      setBulkError({ message, retry: () => void runTakeAgainScope(payload, focusAfter) });
    } finally {
      setBusy(false);
    }
  };

  const turnOn = async () => {
    setBusy(true);
    setBulkError(null);
    try {
      await send("POST", "/api/auto/set", { enabled: true });
      const msg = "Automatic acceptance is on. A pass runs after your papers are read.";
      setStatusBanner(msg);
      announce(msg);
      await reloadCurrent(pickedJobKey);
    } catch (error) {
      setBulkError({ message: handleApiError(error, "Sosia could not turn automatic acceptance on just now."), retry: () => void turnOn() });
    } finally {
      setBusy(false);
    }
  };

  const pickJob = (pass: AutoLogPass, job: AutoLogJob) => {
    if (narrow || fewMode) {
      setOpenJobs((prev) => {
        const next = new Set(prev);
        if (next.has(job.key)) next.delete(job.key);
        else {
          next.add(job.key);
          if (needsJobFetch) void fetchJobPage(pass.id, job.key, { kind: kindFilter });
        }
        return next;
      });
      scheduleFocus(`[data-job-pick="${attrEscape(job.key)}"]`);
    } else {
      setPickedJobKey(job.key);
      if (needsJobFetch) void fetchJobPage(pass.id, job.key, { kind: kindFilter });
      scheduleFocus(`[data-job-head="${attrEscape(job.key)}"]`);
    }
  };

  const showEarlierPasses = async () => {
    setShowEarlier(true);
    if (data && data.passes.length < data.totalPasses) {
      const fresh = await loadOverview({ silent: true, passesLimit: Math.min(200, data.totalPasses) });
      const firstNew = fresh?.passes[VISIBLE_PASSES];
      if (firstNew) scheduleFocus(`#pass-h-${firstNew.id}`);
    } else {
      const firstNew = data?.passes[VISIBLE_PASSES];
      if (firstNew) scheduleFocus(`#pass-h-${firstNew.id}`);
    }
    announce(`Showing ${earlierCount} earlier passes.`);
  };

  // ---- Rendering helpers ----

  const renderLine = (line: AutoLogLine) => {
    const isHeldHidden = line.name === null;
    const isUndone = line.state === "undone";
    const isKept = keptLineIds.has(line.id) && !isUndone;
    const srcOpen = openSources.has(line.id);
    const failedHere = lineFailure?.lineId === line.id ? lineFailure : null;

    if (isHeldHidden) {
      return (
        <li key={line.id} className={`auto-line${isUndone ? " is-undone" : ""}`} data-line={line.id}>
          <div className="auto-line-row">
            <div className="auto-line-main">
              <div className="auto-line-claim">
                <span className="auto-line-held">{AUTO_LOG_WORDS.heldLine}</span>
              </div>
              {isUndone && <span className="auto-line-undone-note">{AUTO_LOG_WORDS.heldUndoneNote}</span>}
              {!isUndone && (
                <div className="auto-line-meta">
                  <SureMark state="auto" />
                </div>
              )}
            </div>
            {!mirror && (
              <div className="auto-line-act">
                {isUndone ? (
                  <button
                    type="button"
                    className="btn mo-press"
                    disabled={busy}
                    data-take-again-line={line.id}
                    aria-label={`Take it in again, ${AUTO_LOG_WORDS.heldLine}`}
                    onClick={() => void againLine(line)}
                  >
                    {AUTO_LOG_WORDS.takeInAgain}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn mo-press"
                    disabled={busy}
                    data-undo-line={line.id}
                    aria-label={`Undo ${AUTO_LOG_WORDS.heldLine}`}
                    onClick={() => void undoLine(line)}
                  >
                    {AUTO_LOG_WORDS.undo}
                  </button>
                )}
              </div>
            )}
          </div>
          {failedHere && (
            <div className="auto-err mo-appear" role="alert">
              <div className="ae-title">
                <CrossIcon /> <span>{failedHere.message}</span>
              </div>
              <p>{failedHere.action === "undo" ? AUTO_LOG_WORDS.undoFailedBody : AUTO_LOG_WORDS.againFailedBody}</p>
              <button
                type="button"
                className="btn mo-press"
                data-retry-line={line.id}
                onClick={() => void (failedHere.action === "undo" ? undoLine(line) : againLine(line))}
              >
                {AUTO_LOG_WORDS.tryAgain}
              </button>
            </div>
          )}
        </li>
      );
    }

    return (
      <li key={line.id} className={`auto-line${isUndone ? " is-undone" : ""}`} data-line={line.id}>
        <div className="auto-line-row">
          <div className="auto-line-main">
            <div className="auto-line-claim">
              <span className="auto-line-title">{line.name}</span>
              <span className="auto-line-kind">{kindWord(line.kind)}</span>
            </div>
            {line.when && <span className="auto-line-when">{line.when}</span>}
            {line.oneSourceNow && !isUndone && <span className="auto-line-one">{AUTO_LOG_WORDS.oneSourceNow}</span>}
            {isKept && <span className="auto-line-kept">{AUTO_LOG_WORDS.keptByYou}</span>}
            {isUndone && <span className="auto-line-undone-note">{AUTO_LOG_WORDS.undone}</span>}
            {line.rating && (
              <p className="auto-line-rated">
                {line.rating === "right" ? (line.yesWent ? AUTO_LOG_WORDS.ratedRightWent : AUTO_LOG_WORDS.ratedRight) : line.rating === "wrong" ? (line.kept !== null ? ratedWrongKept(line.kept) : AUTO_LOG_WORDS.ratedWrong) : AUTO_LOG_WORDS.ratedNotSure}
                {!mirror && !isUndone && (
                  <button type="button" className="lk" disabled={busy} data-rating-back={line.id} aria-label={`${AUTO_LOG_WORDS.takeBackRating}: ${line.name}`} onClick={() => void takeRatingBack(line)}>
                    {AUTO_LOG_WORDS.takeBackRating}
                  </button>
                )}
              </p>
            )}
            <div className="auto-line-meta">
              {line.yes ? <SureMark state="yes" /> : isUndone ? null : <SureMark state="auto" />}
              <button
                type="button"
                className="auto-line-srcbtn"
                data-toggle-src={line.id}
                aria-expanded={srcOpen}
                onClick={() =>
                  setOpenSources((prev) => {
                    const next = new Set(prev);
                    if (next.has(line.id)) next.delete(line.id);
                    else next.add(line.id);
                    return next;
                  })
                }
              >
                {line.sources === 1 ? "1 source" : `${line.sources} sources`}
              </button>
            </div>
          </div>
          {!mirror && !isKept && !(line.rating === "right" && line.yes && !isUndone) && (
            <div className="auto-line-act">
              {isUndone ? (
                <button
                  type="button"
                  className="btn mo-press"
                  disabled={busy}
                  data-take-again-line={line.id}
                  aria-label={`Take it in again, ${line.name}`}
                  onClick={() => void againLine(line)}
                >
                  {AUTO_LOG_WORDS.takeInAgain}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn mo-press"
                  disabled={busy}
                  data-undo-line={line.id}
                  aria-label={`Undo ${line.name}`}
                  onClick={() => void undoLine(line)}
                >
                  {AUTO_LOG_WORDS.undo}
                </button>
              )}
            </div>
          )}
        </div>
        {failedHere && (
          <div className="auto-err mo-appear" role="alert">
            <div className="ae-title">
              <CrossIcon /> <span>{failedHere.message}</span>
            </div>
            <p>{failedHere.action === "rating" ? AUTO_LOG_WORDS.ratingFailedBody : failedHere.action === "undo" ? AUTO_LOG_WORDS.undoFailedBody : AUTO_LOG_WORDS.againFailedBody}</p>
            <button
              type="button"
              className="btn mo-press"
              data-retry-line={line.id}
              onClick={() => void (failedHere.action === "rating" ? takeRatingBack(line) : failedHere.action === "undo" ? undoLine(line) : againLine(line))}
            >
              {AUTO_LOG_WORDS.tryAgain}
            </button>
          </div>
        )}
        {srcOpen && line.sourcesList.length > 0 && (
          <ul className="auto-srcs mo-appear" aria-label={`Sources for ${line.name}`}>
            {line.sourcesList.map((src, idx) => (
              <li key={`${src.link}:${idx}`}>
                <div className="sm">
                  <strong>{src.title}</strong>
                  {src.place && <span className="soft"> · {src.place}</span>}
                </div>
                {[src, ...(src.more ?? [])].map((at, k) => (
                  <Fragment key={`${at.link}:${k}`}>
                    {k > 0 && at.place && <div className="sm soft">{at.place}</div>}
                    {at.passage && <blockquote>“{at.passage}”</blockquote>}
                    <button
                      type="button"
                      className="as-paper"
                      onClick={(e) => onOpenSource(at.link, e.currentTarget)}
                    >
                      Open the paper, {src.title}
                      {at.place ? `, ${at.place}` : ""}
                    </button>
                  </Fragment>
                ))}
              </li>
            ))}
          </ul>
        )}
        {srcOpen && line.sourcesList.length === 0 && (
          <p className="soft sm auto-srcs mo-appear">No unheld sources are shown for this line.</p>
        )}
      </li>
    );
  };

  const renderJobLinesBlock = (pass: AutoLogPass, job: AutoLogJob, inline: boolean) => {
    const page = linesForJob(job);
    const allUndone = job.inUse === 0 && job.count > 0;
    const jobScope = `job:${pass.id}:${job.jobId ?? "none"}`;
    const jobPress = lastPressByScope[jobScope];
    const headId = `job-h-${job.key}`;
    const showHead = !(inline && (mirror || job.jobId === null));
    const body = (
      <>
        {showHead && (
          <div className="auto-detail-head">
            <div className={inline ? "visually-hidden" : undefined}>
              <h3 id={headId} data-job-head={job.key} tabIndex={-1}>
                {job.name}
              </h3>
              <p className="auto-detail-meta">
                Pass {pass.id} · {day(pass.startedAt)} · {AUTO_LOG_WORDS.jobSub(job.count, job.minSources)}
              </p>
            </div>
            {!mirror && job.jobId !== null && (
              <div className="auto-detail-acts">
                {allUndone ? (
                  <button
                    type="button"
                    className="btn mo-press"
                    disabled={busy}
                    data-take-again-job={job.key}
                    onClick={() =>
                      void runTakeAgainScope(
                        jobPress ? { press: jobPress } : { job: job.jobId!, pass: pass.id },
                        `[data-undo-job="${attrEscape(job.key)}"]`,
                      )
                    }
                  >
                    {AUTO_LOG_WORDS.takeJobAgain}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn mo-press"
                    disabled={busy}
                    data-undo-job={job.key}
                    onClick={() => void runSteppedUndo({ job: job.jobId!, pass: pass.id }, job.inUse, jobScope)}
                  >
                    {AUTO_LOG_WORDS.undoJob}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {page.loading && page.lines.length === 0 ? (
          <p className="soft" role="status">
            Opening lines…
          </p>
        ) : page.lines.length > 0 ? (
          <ul className="auto-lines">{page.lines.map(renderLine)}</ul>
        ) : (
          <p className="soft auto-no-match">
            No lines of this kind in {job.name} for Pass {pass.id}.
          </p>
        )}
        {page.next !== null && (
          <div className="auto-page-more">
            <p className="soft sm">
              Showing {page.lines.length} of {job.count} lines in {job.name} (read in pages of 50).
            </p>
            <button
              type="button"
              className="btn mo-press"
              disabled={page.loading}
              onClick={() => void fetchJobPage(pass.id, job.key, { before: page.next!, kind: kindFilter })}
            >
              {page.loading ? "Loading…" : AUTO_LOG_WORDS.showMoreLines}
            </button>
          </div>
        )}
      </>
    );

    if (inline) {
      return (
        <div className="auto-inline-lines mo-appear" data-inline-for={job.key}>
          {body}
        </div>
      );
    }
    return (
      <section className="auto-detail" aria-labelledby={headId}>
        {body}
      </section>
    );
  };

  if (loading && !data) {
    return (
      <div ref={rootRef} className="auto-root">
        <p role="status">Opening what was taken in…</p>
      </div>
    );
  }

  if (loadError && !data) {
    return (
      <div ref={rootRef} className="auto-root">
        <div className="auto-err mo-appear" role="alert">
          <div className="ae-title">
            <CrossIcon /> <span>{loadError}</span>
          </div>
          <p>Nothing was changed.</p>
          <button type="button" className="btn mo-press" onClick={() => void loadOverview()}>
            {AUTO_LOG_WORDS.tryAgain}
          </button>
        </div>
      </div>
    );
  }

  const log = data!;

  if (log.passes.length === 0) {
    return (
      <div ref={rootRef} className="auto-root">
        <p role="status" aria-live="polite" className="visually-hidden">
          {liveMessage}
        </p>
        <section className="auto-empty" aria-labelledby="auto-empty-h">
          <h2 id="auto-empty-h">{AUTO_LOG_WORDS.emptyHeading}</h2>
          <p>{AUTO_LOG_WORDS.emptyBody}</p>
          <p className="soft">{AUTO_LOG_WORDS.emptySub}</p>
          {!mirror && (
            <p className="auto-empty-act">
              <a className="btn mo-press" href={settingsAutomaticHref()}>
                {AUTO_LOG_WORDS.settingsFullLink}
              </a>
            </p>
          )}
        </section>
      </div>
    );
  }

  const picked = findJob(pickedJobKey) ?? (visiblePasses[0]?.jobs[0] ? { pass: visiblePasses[0], job: visiblePasses[0].jobs[0] } : null);
  const allUndone = log.totalInUse === 0 && log.totalLines > 0;
  const allPress = lastPressByScope["all"];

  const passesBlock = (
    <div className="auto-passes">
      {visiblePasses.map((pass) => {
        const passUndone = pass.inUse === 0 && pass.accepted > 0;
        const passScope = `pass:${pass.id}`;
        const passPress = lastPressByScope[passScope];
        return (
          <section key={pass.id} className="auto-pass" aria-labelledby={`pass-h-${pass.id}`}>
            <div className="auto-pass-head">
              <h2 id={`pass-h-${pass.id}`}>Pass {pass.id}</h2>
              <span className="auto-pass-meta">
                {day(pass.startedAt)} · {pass.level} · {pass.accepted.toLocaleString("en")}{" "}
                {pass.accepted === 1 ? "line" : "lines"}
              </span>
            </div>
            <ul className="auto-jobs">
              {pass.jobs.map((job) => {
                const isPicked = !narrow && !fewMode && picked?.job.key === job.key;
                const isOpen = (narrow || fewMode) && openJobs.has(job.key);
                return (
                  <li
                    key={job.key}
                    className="auto-job"
                    onKeyDown={
                      isOpen
                        ? (e) => {
                            if (e.key === "Escape") {
                              e.preventDefault();
                              e.stopPropagation();
                              setOpenJobs((prev) => {
                                const next = new Set(prev);
                                next.delete(job.key);
                                return next;
                              });
                              scheduleFocus(`[data-job-pick="${attrEscape(job.key)}"]`);
                            }
                          }
                        : undefined
                    }
                  >
                    <button
                      type="button"
                      className="auto-job-btn"
                      data-job-pick={job.key}
                      aria-current={!narrow && !fewMode ? (isPicked ? "true" : undefined) : undefined}
                      aria-expanded={narrow || fewMode ? isOpen : undefined}
                      onClick={() => pickJob(pass, job)}
                    >
                      <span className="auto-job-text" aria-hidden="true">
                        <span className="auto-job-name">{job.name}</span>
                        <span className="auto-job-sub">{AUTO_LOG_WORDS.jobSub(job.count, job.minSources)}</span>
                      </span>
                      <span className="visually-hidden">
                        {AUTO_LOG_WORDS.jobClosedLabel(job.name, job.count, job.minSources)}
                      </span>
                      <span className="auto-job-chev" aria-hidden="true">
                        <ChevronIcon />
                      </span>
                    </button>
                    {isOpen && renderJobLinesBlock(pass, job, true)}
                  </li>
                );
              })}
            </ul>
            {!mirror && (
              <div className="auto-pass-foot">
                <span className="soft sm">
                  {passUndone ? "This pass was undone." : `${pass.jobs.length} ${pass.jobs.length === 1 ? "job" : "jobs"}`}
                </span>
                {passUndone ? (
                  <button
                    type="button"
                    className="lk"
                    disabled={busy}
                    data-take-again-pass={pass.id}
                    onClick={() =>
                      void runTakeAgainScope(
                        passPress ? { press: passPress } : { pass: pass.id },
                        `[data-undo-pass="${pass.id}"]`,
                      )
                    }
                  >
                    {AUTO_LOG_WORDS.takePassAgain}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="lk"
                    disabled={busy}
                    data-undo-pass={pass.id}
                    onClick={() => void runSteppedUndo({ pass: pass.id }, pass.inUse, passScope)}
                  >
                    {AUTO_LOG_WORDS.undoPass}
                  </button>
                )}
              </div>
            )}
          </section>
        );
      })}
      {earlierCount > 0 && !showEarlier && (
        <div className="auto-earlier">
          <button type="button" className="btn mo-press" data-show-earlier onClick={() => void showEarlierPasses()}>
            {AUTO_LOG_WORDS.earlierPasses(earlierCount)}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div ref={rootRef} className="auto-root">
      <p role="status" aria-live="polite" className="visually-hidden">
        {liveMessage}
      </p>
      <div className="auto-top">
        <div className="auto-top-text">
          <p className="soft">{AUTO_LOG_WORDS.lead}</p>
          <MarkKey states={["auto"]} />
        </div>
        <div className="auto-top-acts">
          <a className="btn mo-press" data-judge href={waitingJudgeHref()}>
            {AUTO_LOG_WORDS.judge}
          </a>
          {!mirror && (
            <>
              <a className="lk" href={settingsAutomaticHref()}>
                {AUTO_LOG_WORDS.settingsLink}
              </a>
              {allUndone ? (
                <button
                  type="button"
                  className="btn mo-press"
                  disabled={busy}
                  data-take-again-all
                  onClick={() => void runTakeAgainScope(allPress ? { press: allPress } : { all: true }, "[data-undo-all]")}
                >
                  {AUTO_LOG_WORDS.takeAllAgain}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn mo-press"
                  disabled={busy}
                  data-undo-all
                  onClick={() => {
                    setUndoAllAsked(true);
                    scheduleFocus("[data-cancel-undo-all]");
                  }}
                >
                  {AUTO_LOG_WORDS.undoAll}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {!log.enabled && log.offSince && (
        <div className="auto-note is-off" role="status">
          <p>
            <strong>Off since {day(log.offSince)}.</strong> {AUTO_LOG_WORDS.offNote}
          </p>
          {!mirror && (
            <div className="auto-acts">
              <button type="button" className="btn mo-press" disabled={busy} onClick={() => void turnOn()}>
                {AUTO_LOG_WORDS.turnOn}
              </button>
              <a className="lk" href={settingsAutomaticHref()}>
                {AUTO_LOG_WORDS.settingsLink}
              </a>
            </div>
          )}
        </div>
      )}

      {log.disputedCount > 0 && (
        <div className="auto-disputed">
          <SureMark state="conflict" alone quiet />
          <span>{AUTO_LOG_WORDS.disputed(log.disputedCount)}</span>
          <button type="button" className="lk" onClick={onJumpForYou}>
            {AUTO_LOG_WORDS.lookInForYou}
          </button>
        </div>
      )}

      {undoAllAsked && !mirror && (
        <div
          className="auto-ask mo-appear"
          role="region"
          aria-labelledby="undo-all-h"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              setUndoAllAsked(false);
              scheduleFocus("[data-undo-all]");
            }
          }}
        >
          <h3 id="undo-all-h" tabIndex={-1}>
            {AUTO_LOG_WORDS.undoAllHeading(log.totalInUse)}
          </h3>
          <p>{AUTO_LOG_WORDS.undoAllBody}</p>
          <div className="auto-acts">
            <button
              type="button"
              className="btn mo-press"
              data-cancel-undo-all
              onClick={() => {
                setUndoAllAsked(false);
                scheduleFocus("[data-undo-all]");
              }}
            >
              {AUTO_LOG_WORDS.cancel}
            </button>
            <button
              type="button"
              className="btn mo-press"
              data-confirm-undo-all
              onClick={() => void runSteppedUndo({ all: true }, log.totalInUse, "all")}
            >
              {AUTO_LOG_WORDS.undoAllConfirm(log.totalInUse)}
            </button>
          </div>
        </div>
      )}

      {longUndo && (
        <section
          className={`auto-steps mo-appear${longUndo.phase === "stopped" ? " is-stopped" : ""}`}
          role="status"
          aria-labelledby="steps-h"
        >
          <h3 id="steps-h" tabIndex={-1}>
            {longUndo.phase === "running"
              ? AUTO_LOG_WORDS.undoRunningHeading(longUndo.done, longUndo.total)
              : AUTO_LOG_WORDS.undoStoppedHeading(longUndo.done, longUndo.total)}
          </h3>
          <p className="as-lead">
            {longUndo.phase === "running"
              ? AUTO_LOG_WORDS.undoRunningLead
              : AUTO_LOG_WORDS.undoStoppedLead(longUndo.done, longUndo.left)}
          </p>
          <progress className="auto-bar" max={longUndo.total} value={longUndo.done}>
            {longUndo.phase === "running"
              ? `Undone ${longUndo.done} of ${longUndo.total} lines`
              : `Stopped at ${longUndo.done} of ${longUndo.total} lines`}
          </progress>
          <div className="auto-acts">
            {longUndo.phase === "running" ? (
              <button
                type="button"
                className="btn mo-press"
                data-stop-long-undo
                onClick={() => {
                  stopRef.current = true;
                }}
              >
                {AUTO_LOG_WORDS.stop}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn mo-press"
                  data-go-on-undo
                  onClick={() =>
                    void runSteppedUndo(longUndo.which, longUndo.total, longUndo.scopeKey, {
                      done: longUndo.done,
                      press: longUndo.press,
                      kept: longUndo.kept,
                    })
                  }
                >
                  {AUTO_LOG_WORDS.goOn(longUndo.left)}
                </button>
                {longUndo.press && longUndo.done > 0 && (
                  <button
                    type="button"
                    className="btn mo-press"
                    data-take-again-stopped
                    onClick={() => void runTakeAgainScope({ press: longUndo.press! })}
                  >
                    {AUTO_LOG_WORDS.takeAgainCount(longUndo.done)}
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {keptReceipt && (
        <section className="auto-receipt mo-appear" role="status" aria-labelledby="kept-h">
          <h3 id="kept-h" tabIndex={-1}>
            {AUTO_LOG_WORDS.keptHeading(keptReceipt.undoneCount, keptReceipt.kept.length)}
          </h3>
          <p>{AUTO_LOG_WORDS.keptBody}</p>
          <ul className="auto-list" aria-label="Lines kept because confirmed by you">
            {keptReceipt.kept.map((item) => (
              <li key={item.id}>
                <div className="al-main">
                  <span className="al-name">{item.name ?? AUTO_LOG_WORDS.heldLine}</span>
                </div>
                <span className="auto-reason">{item.reason}</span>
              </li>
            ))}
          </ul>
          {!mirror && keptReceipt.press && keptReceipt.undoneCount > 0 && (
            <div className="auto-acts">
              <button
                type="button"
                className="btn mo-press"
                disabled={busy}
                data-take-again-kept
                onClick={() => void runTakeAgainScope({ press: keptReceipt.press! })}
              >
                {AUTO_LOG_WORDS.takeAgainCount(keptReceipt.undoneCount)}
              </button>
            </div>
          )}
        </section>
      )}

      {againReceipt && (
        <section className="auto-receipt mo-appear" role="status" aria-labelledby="again-h">
          <h3 id="again-h" tabIndex={-1}>
            {AUTO_LOG_WORDS.againHeading(againReceipt.taken, againReceipt.leftOut.length)}
          </h3>
          <p>{AUTO_LOG_WORDS.againBody}</p>
          <ul className="auto-list" aria-label="Lines left out">
            {againReceipt.leftOut.map((item, idx) => (
              <li key={`${item.name ?? "held"}:${item.why}:${idx}`}>
                <div className="al-main">
                  <span className="al-name">{item.name ?? AUTO_LOG_WORDS.heldLine}</span>
                  {item.name === null && <span className="al-detail">Its paper is held or gone — name not shown.</span>}
                </div>
                <span className="auto-reason">{item.why}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {statusBanner && (
        <div className="auto-note mo-appear" role="status">
          <p>{statusBanner}</p>
        </div>
      )}

      {bulkError && (
        <div className="auto-err mo-appear" role="alert">
          <div className="ae-title">
            <CrossIcon /> <span>{bulkError.message}</span>
          </div>
          <p>Nothing further was changed.</p>
          {bulkError.retry && (
            <button type="button" className="btn mo-press" onClick={bulkError.retry}>
              {AUTO_LOG_WORDS.tryAgain}
            </button>
          )}
        </div>
      )}

      {filterPills.length > 1 && (
        <div className="auto-filters" role="group" aria-label="Filter by kind">
          <span className="fl-label">Show:</span>
          {filterPills.map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              data-kind={kind}
              aria-pressed={kindFilter === kind}
              onClick={() => setKindFilter(kind)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {fewMode ? (
        passesBlock
      ) : (
        <div className="auto-grid">
          {passesBlock}
          {!narrow && picked && renderJobLinesBlock(picked.pass, picked.job, false)}
        </div>
      )}
    </div>
  );
}
