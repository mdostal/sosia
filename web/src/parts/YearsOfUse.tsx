// "What you worked with" on today's timeline (rt-50, briefs A and B).
// Fed by /api/spans (rt-48) and /api/spans/undrawn; states, marks and words come from rt-49.
// Wide chart: rows stand on the timeline's own scale between "What you did" and "What came up".
// Narrow windows (< 1100 px), List view, and undated twins: list form with a thin line of years.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { ApiError, get } from "../api.ts";
import type { Span, SpanRow, SpansAnswer, UndrawnAnswer } from "../api/spans.ts";
import { dateEnd, dateStart, drawn, explainWords, type Piece } from "./explain-words.ts";
import { Explain, Explained } from "./Explain.tsx";
import { MarkKey, SureMark } from "./Marks.tsx";
import { SURE, waitsWords, type SureState } from "./states.ts";

export type SpansLoaded =
  | { state: "loading" }
  | { state: "error" }
  | { state: "ready"; data: SpansAnswer; hasPaper: boolean };

export interface YearsPeriod {
  label: string;
  start: number;
  end: number;
}

export interface YearsWindow {
  label: string;
  periods: YearsPeriod[];
  start: number;
  end: number;
  scale: "years" | "months" | "days";
}

export interface OpenBarRequest {
  id: string;
  link: string;
  about: Piece;
  fromBar: boolean;
  opener: HTMLElement | null;
}

const WIDE_ROWS = 12;
const PHONE_ROWS = 8;
const UNDRAWN_PAGE = 10;
const BAR_HEIGHT = 9;
const OPEN_END_PX = 44;

const up = (text: string) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : "");

/** Parse an ISO date ("2009", "2009-04", "2009-04-12") to UTC ms, matching Timeline.tsx. */
function tsStart(iso: string): number {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(iso);
  if (!m) return Date.UTC(2000, 0, 1);
  return Date.UTC(Number(m[1]), m[2] ? Number(m[2]) - 1 : 0, m[3] ? Number(m[3]) : 1);
}

/** First moment after an ISO period: end of "2012-08" is 1 Sep 2012; end of "2012" is 1 Jan 2013. */
function tsEnd(iso: string): number {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(iso);
  if (!m) return Date.UTC(2000, 0, 1);
  const y = Number(m[1]);
  if (!m[2]) return Date.UTC(y + 1, 0, 1);
  if (!m[3]) return Date.UTC(y, Number(m[2]), 1);
  return Date.UTC(y, Number(m[2]) - 1, Number(m[3]) + 1);
}

const isYearOnly = (iso: string | null | undefined) => Boolean(iso && iso.length === 4);

export function spanKey(span: Span, index: number): string {
  return `use:${span.skill}:${span.work}:${span.edge ?? 0}:${span.suggestion ?? 0}:${index}`;
}

export function skillKey(row: SpanRow): string {
  return `skill:${row.skill}`;
}

function undrawnKey(item: UndrawnAnswer["items"][number], index: number): string {
  return `undrawn:${item.skill}:${item.work}:${index}`;
}

/** Maps a /api/spans span state + conflict flag to rt-49's SureState table. */
export function spanSureState(span: Span): SureState {
  if (span.state === "held") return "held";
  if (span.state === "denied") return "youno";
  if (span.state === "yes") return "yes";
  if (span.conflict) return "conflict";
  if (span.state === "taken_in") return "auto";
  return "waiting";
}

/** Converts one /api/spans Span to rt-49's Piece so every word comes from explainWords(). */
export function spanToPiece(name: string, span: Span, workKinds?: ReadonlyMap<string, string>): Piece {
  const isProject = workKinds ? workKinds.get(span.via) === "project" : span.draw === "filled" && span.state !== "yes";
  return {
    kind: "technology",
    name,
    state: spanSureState(span),
    sources: span.sources,
    from: span.from,
    to: span.end === "ongoing" ? "going" : span.end === "unknown" ? null : span.to,
    project: isProject ? span.viaName : null,
    job: isProject ? null : span.viaName,
  };
}

export function rowToPiece(row: SpanRow, workKinds?: ReadonlyMap<string, string>): Piece {
  return {
    kind: "skill",
    name: row.name,
    uses: row.spans.map((span) => spanToPiece(row.name, span, workKinds)),
  };
}

function undrawnToPiece(item: UndrawnAnswer["items"][number]): Piece {
  return {
    kind: "technology",
    name: item.name,
    state: "waiting",
    sources: 1,
    from: null,
    to: null,
    job: item.workName,
  };
}

/** Best sosia: link to open when a bar is pressed: the paper at its line first, then the skill or work fact. */
export function spanLink(span: Span): string | null {
  if (span.paper) return span.paper;
  if (span.skill > 0) return `sosia:fact/${span.skill}`;
  if (span.via.startsWith("sosia:fact/")) return span.via;
  return null;
}

export function skillLink(row: SpanRow): string | null {
  if (row.skill > 0) return `sosia:fact/${row.skill}`;
  for (const span of row.spans) {
    const link = spanLink(span);
    if (link) return link;
  }
  return null;
}

function rowStartYear(row: SpanRow): number {
  const starts = row.spans.filter((s) => s.from).map((s) => dateStart(s.from!));
  return starts.length ? Math.min(...starts) : Infinity;
}

/** Distinct months of use for sorting only (overlapping years count once; never shown as a number). */
function monthsOfUse(row: SpanRow, nowYear: number): number {
  const months = new Set<number>();
  for (const span of row.spans) {
    if (!span.from) continue;
    const a = dateStart(span.from);
    const b = span.end === "ongoing" ? nowYear : span.end === "unknown" || !span.to ? a + 1 / 12 : dateEnd(span.to);
    for (let m = Math.round(a * 12); m < Math.round(b * 12); m++) months.add(m);
  }
  return months.size;
}

const byStartThenName = (a: SpanRow, b: SpanRow) => {
  const d = rowStartYear(a) - rowStartYear(b);
  return d !== 0 ? d : a.name.localeCompare(b.name, "en");
};

/**
 * Brief B section 2:
 * 1. First one technology for each dated job that has any, earliest job first (most sources on that job, then most years of use).
 * 2. Remaining places up to `limit` go to the most years of use (overlapping years counted once).
 * 3. Shown in order of first year, then by name.
 */
export function pickRows(rows: SpanRow[], nowYear: number, limit: number): { all: number; first: SpanRow[]; rest: SpanRow[] } {
  const drawnRows = rows.filter((row) => row.spans.some((span) => span.from));
  const jobs = new Map<string, number>();
  for (const row of drawnRows) {
    for (const span of row.spans) {
      if (!span.from) continue;
      const key = span.via || span.viaName;
      const t = dateStart(span.from);
      const prev = jobs.get(key);
      if (prev === undefined || t < prev) jobs.set(key, t);
    }
  }

  const sourcesOnJob = (row: SpanRow, jobKey: string) =>
    Math.max(
      0,
      ...row.spans
        .filter((span) => span.from && (span.via || span.viaName) === jobKey)
        .map((span) => Math.max(span.sources, 1)),
    );

  const first = new Set<SpanRow>();
  for (const [jobKey] of [...jobs.entries()].sort((a, b) => a[1] - b[1])) {
    if (first.size >= limit) break;
    const best = drawnRows
      .filter((row) => row.spans.some((span) => span.from && (span.via || span.viaName) === jobKey))
      .sort((a, b) => sourcesOnJob(b, jobKey) - sourcesOnJob(a, jobKey) || monthsOfUse(b, nowYear) - monthsOfUse(a, nowYear) || a.name.localeCompare(b.name, "en"))[0];
    if (best) first.add(best);
  }

  const byMonths = [...drawnRows].sort((a, b) => monthsOfUse(b, nowYear) - monthsOfUse(a, nowYear) || rowStartYear(a) - rowStartYear(b) || a.name.localeCompare(b.name, "en"));
  for (const row of byMonths) {
    if (first.size >= limit) break;
    first.add(row);
  }

  return {
    all: drawnRows.length,
    first: [...first].sort(byStartThenName),
    rest: drawnRows.filter((row) => !first.has(row)).sort(byStartThenName),
  };
}

interface SpanGeom {
  span: Span;
  index: number;
  id: string;
  piece: Piece;
  state: SureState;
  hasShape: boolean;
  open: boolean;
  going: boolean;
  cutLeft: boolean;
  cutRight: boolean;
  aPx: number;
  bPx: number;
  firmPx: number;
  hardPx: number;
  left: number;
  right: number;
  lane: number;
  high: number;
}

/** Lays out bars of one skill row in pixel coordinates aligned with the timeline window. */
function layoutRow(row: SpanRow, win: YearsWindow, plotWidth: number, rem: number, workKinds?: ReadonlyMap<string, string>): { bars: SpanGeom[]; lanes: number; high: number } {
  const high = Math.max(28, rem + 4);
  const spanMs = Math.max(1, win.end - win.start);
  const toPx = (ms: number) => ((Math.min(Math.max(ms, win.start), win.end) - win.start) / spanMs) * plotWidth;
  const nowMs = Math.min(win.end, Date.now());

  const visible: Array<{ span: Span; index: number; aMs: number; bMs: number; open: boolean; going: boolean; cutLeft: boolean; cutRight: boolean }> = [];
  row.spans.forEach((span, index) => {
    if (!span.from) return;
    const rawA = tsStart(span.from);
    const open = span.end === "unknown" || (!span.to && span.end !== "ongoing");
    const going = span.end === "ongoing";
    const rawB = open ? rawA + 30 * 86_400_000 : going ? Math.max(nowMs, rawA + 30 * 86_400_000) : tsEnd(span.to!);
    if (rawB <= win.start || rawA >= win.end) return;
    visible.push({
      span,
      index,
      aMs: Math.max(rawA, win.start),
      bMs: Math.min(rawB, win.end),
      open,
      going: going && rawB <= win.end + 86_400_000,
      cutLeft: rawA < win.start,
      cutRight: !open && rawB > win.end,
    });
  });

  visible.sort((p, q) => p.aMs - q.aMs);

  // Brief B finding B1: a bar without a mark following a bar in another state within 20 px gets its own lane.
  const lines: Array<{ right: number; state: SureState }> = [];
  const bars: SpanGeom[] = visible.map(({ span, index, aMs, bMs, open, going, cutLeft, cutRight }) => {
    const piece = spanToPiece(row.name, span, workKinds);
    const state = drawn(piece, "chart") ?? "waiting";
    const hasShape = Boolean(SURE[state].shape);
    const aPx = toPx(aMs);
    const bPx = open ? Math.min(plotWidth, aPx + OPEN_END_PX) : Math.max(toPx(bMs), aPx + 6);

    let firmPx = aPx;
    let hardPx = bPx;
    if (!open) {
      if (span.conflict) {
        firmPx = bPx;
        hardPx = bPx;
      } else {
        const fromYearEnd = !cutLeft && isYearOnly(span.from) ? toPx(tsEnd(span.from!)) : aPx;
        const toYearStart = !cutRight && !going && isYearOnly(span.to) ? toPx(tsStart(span.to!)) : bPx;
        if (toYearStart <= fromYearEnd) {
          firmPx = bPx;
          hardPx = bPx;
        } else {
          firmPx = fromYearEnd;
          hardPx = toYearStart;
        }
      }
    }

    const slot = hasShape ? rem + 4 : 0;
    const spare = Math.max(0, 24 - slot - (bPx - aPx)) / 2;
    const left = aPx - slot - spare;
    const right = bPx + spare;

    let lane = lines.findIndex((entry) => left >= entry.right + (hasShape ? 4 : entry.state === state ? -0.5 : 20));
    if (lane < 0) lane = lines.length;
    lines[lane] = { right, state };

    return {
      span,
      index,
      id: spanKey(span, index),
      piece,
      state,
      hasShape,
      open,
      going,
      cutLeft,
      cutRight,
      aPx,
      bPx,
      firmPx,
      hardPx,
      left,
      right,
      lane,
      high,
    };
  });

  return { bars, lanes: Math.max(1, lines.length), high };
}

function setPx(el: HTMLElement | SVGSVGElement | null, box: { left?: number; top?: number; width?: number; height?: number }): void {
  if (!el) return;
  if (box.left !== undefined) el.style.left = `${box.left.toFixed(1)}px`;
  if (box.top !== undefined) el.style.top = `${box.top.toFixed(1)}px`;
  if (box.width !== undefined) el.style.width = `${box.width.toFixed(1)}px`;
  if (box.height !== undefined) el.style.height = `${box.height.toFixed(1)}px`;
}

function setStripPct(el: HTMLElement | null, leftPct: number, widthPct?: number, lessPx = 1): void {
  if (!el) return;
  el.style.left = `${leftPct.toFixed(2)}%`;
  if (widthPct !== undefined) el.style.width = `calc(${widthPct.toFixed(2)}% - ${lessPx}px)`;
}

function ArrowIcon() {
  return (
    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}

function TipKeySvg() {
  return (
    <svg className="use-tip" width="28" height="9" viewBox="0 0 28 9" aria-hidden="true" focusable="false">
      <path d="M3 .5H22L27.5 4.5L22 8.5H3Q.5 8.5 .5 6V3Q.5 .5 3 .5Z" />
    </svg>
  );
}

function BarPart({ className, from, to, offset }: { className: string; from: number; to: number; offset: number }) {
  if (to - from <= 0.5) return null;
  return <span className={`s ${className}`} ref={(el) => setPx(el, { left: from - offset, width: to - from })} />;
}

function OngoingTip({ from, to, offset, filled }: { from: number; to: number; offset: number; filled: boolean }) {
  const w = Math.max(10, to - from);
  const p = (w - 6).toFixed(1);
  const q = (w - 1).toFixed(1);
  return (
    <svg
      className={`tip use-tip${filled ? " is-full" : ""}`}
      width={w.toFixed(1)}
      height={BAR_HEIGHT}
      viewBox={`0 0 ${w.toFixed(1)} ${BAR_HEIGHT}`}
      aria-hidden="true"
      focusable="false"
      ref={(el) => setPx(el, { left: from - offset })}
    >
      <path d={`M3 .5H${p}L${q} 4.5L${p} 8.5H3Q.5 8.5 .5 6V3Q.5 .5 3 .5Z`} />
    </svg>
  );
}

/** Thin line of years for the list form (phone, < 1100 px, and List view). */
function UseStrip({ spans, fromYear, toYear }: { spans: Span[]; fromYear: number; toYear: number }) {
  const total = Math.max(0.1, toYear - fromYear);
  const pc = (y: number) => Math.min(100, Math.max(0, ((y - fromYear) / total) * 100));

  return (
    <div className="strip use-strip" aria-hidden="true">
      {spans.map((span, idx) => {
        if (!span.from) return null;
        const a = dateStart(span.from);
        const open = span.end === "unknown" || (!span.to && span.end !== "ongoing");
        const going = span.end === "ongoing";
        if (open) {
          return <i key={idx} className="open" ref={(el) => setStripPct(el, pc(a))} />;
        }
        const b = going ? toYear : dateEnd(span.to!);
        const kind = span.draw === "filled" ? "thin" : "from-job";
        if (span.conflict) {
          return <i key={idx} className="fuzzy" ref={(el) => setStripPct(el, pc(a), Math.max(1, pc(b) - pc(a)))} />;
        }
        const firm = isYearOnly(span.from) ? a + 1 : a;
        const hard = !going && isYearOnly(span.to) ? b - 1 : b;
        if (hard <= firm) {
          return <i key={idx} className="fuzzy" ref={(el) => setStripPct(el, pc(a), Math.max(1, pc(b) - pc(a)))} />;
        }
        return (
          <span key={idx}>
            {firm > a && <i className="fuzzy" ref={(el) => setStripPct(el, pc(a), pc(firm) - pc(a))} />}
            {hard > firm && <i className={kind} ref={(el) => setStripPct(el, pc(firm), Math.max(1, pc(hard) - pc(firm)), going ? 8 : 1)} />}
            {b > hard && <i className="fuzzy" ref={(el) => setStripPct(el, pc(hard), pc(b) - pc(hard))} />}
            {going && (
              <svg className={span.draw === "filled" ? "is-full" : undefined} width="9" height="10" viewBox="0 0 9 10">
                <path d="M0 .75H3L8 5L3 9.25H0" />
              </svg>
            )}
          </span>
        );
      })}
    </div>
  );
}

interface YearsOfUseProps {
  loaded: SpansLoaded;
  workKinds?: ReadonlyMap<string, string>;
  mode: "chart" | "list";
  win: YearsWindow | null;
  mirror: boolean;
  openId: string | null;
  onOpen: (req: OpenBarRequest) => void;
  onCloseOpen?: (returnFocus?: HTMLElement | null) => void;
  onRetry: () => Promise<boolean>;
  onSessionEnded: () => void;
}

export function YearsOfUse({ loaded, workKinds, mode, win, mirror, openId, onOpen, onCloseOpen, onRetry, onSessionEnded }: YearsOfUseProps) {
  const groupRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const allBtnRef = useRef<HTMLButtonElement>(null);
  const undrawnToggleRef = useRef<HTMLButtonElement>(null);
  const axisRef = useRef<HTMLDivElement>(null);
  const plotSampleRef = useRef<HTMLDivElement>(null);

  const [allOpen, setAllOpen] = useState(false);
  const [freshRest, setFreshRest] = useState(false);
  const [plotWidth, setPlotWidth] = useState(798);
  const [rem, setRem] = useState(16);

  // Loading delay (240 ms, motion.yaml)
  const [showWait, setShowWait] = useState(false);
  useEffect(() => {
    if (loaded.state !== "loading") {
      setShowWait(false);
      return;
    }
    const timer = window.setTimeout(() => setShowWait(true), 240);
    return () => window.clearTimeout(timer);
  }, [loaded.state]);

  // Error retry state (keep alert & button as same DOM nodes; "Trying again" after 240 ms)
  const [retrying, setRetrying] = useState(false);
  const [retryingSlow, setRetryingSlow] = useState(false);
  const [errorFresh, setErrorFresh] = useState(true);
  const retryBtnRef = useRef<HTMLButtonElement>(null);
  const retrySlowTimer = useRef<number>(0);
  const focusHeadingAfterRetry = useRef(false);

  useEffect(() => {
    if (focusHeadingAfterRetry.current && loaded.state === "ready") {
      focusHeadingAfterRetry.current = false;
      headingRef.current?.focus();
    }
  }, [loaded.state]);

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    setErrorFresh(false);
    retrySlowTimer.current = window.setTimeout(() => setRetryingSlow(true), 240);
    try {
      const ok = await onRetry();
      window.clearTimeout(retrySlowTimer.current);
      setRetrying(false);
      setRetryingSlow(false);
      if (ok) {
        focusHeadingAfterRetry.current = true;
        headingRef.current?.focus();
      } else {
        retryBtnRef.current?.focus();
      }
    } catch {
      window.clearTimeout(retrySlowTimer.current);
      setRetrying(false);
      setRetryingSlow(false);
      retryBtnRef.current?.focus();
    }
  };

  useEffect(() => () => window.clearTimeout(retrySlowTimer.current), []);

  // Undrawn names pagination (/api/spans/undrawn, 10 at a time, in place)
  const [undrawnOpen, setUndrawnOpen] = useState(false);
  const [undrawnItems, setUndrawnItems] = useState<UndrawnAnswer["items"]>([]);
  const [undrawnNext, setUndrawnNext] = useState<string | null>(null);
  const [undrawnFreshFrom, setUndrawnFreshFrom] = useState(0);
  const [undrawnLoading, setUndrawnLoading] = useState(false);
  const [undrawnError, setUndrawnError] = useState(false);
  const focusUndrawnIndex = useRef<number | null>(null);
  const undrawnBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const undrawnSeq = useRef(0);
  const undrawnMounted = useRef(true);

  useEffect(() => {
    undrawnMounted.current = true;
    return () => {
      undrawnMounted.current = false;
      undrawnSeq.current += 1;
    };
  }, []);

  useEffect(() => {
    if (focusUndrawnIndex.current === null) return;
    const idx = focusUndrawnIndex.current;
    focusUndrawnIndex.current = null;
    undrawnBtnRefs.current[idx]?.focus();
  }, [undrawnItems.length]);

  const loadUndrawn = useCallback(
    async (after?: string) => {
      const seq = ++undrawnSeq.current;
      setUndrawnLoading(true);
      setUndrawnError(false);
      if (!after) setUndrawnNext(null);
      try {
        const res = await get<UndrawnAnswer>("/api/spans/undrawn", after ? { after } : {});
        if (!undrawnMounted.current || undrawnSeq.current !== seq) return;
        setUndrawnItems((prev) => {
          const nextList = after ? [...prev, ...res.items] : res.items;
          setUndrawnFreshFrom(after ? prev.length : 0);
          if (after && res.items.length > 0) focusUndrawnIndex.current = prev.length;
          return nextList;
        });
        setUndrawnNext(res.next);
      } catch (error) {
        if (!undrawnMounted.current || undrawnSeq.current !== seq) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        setUndrawnError(true);
      } finally {
        if (undrawnMounted.current && undrawnSeq.current === seq) setUndrawnLoading(false);
      }
    },
    [onSessionEnded],
  );

  const undrawnIds = useMemo(() => {
    const ids = new Set<string>();
    undrawnItems.forEach((item, index) => ids.add(undrawnKey(item, index)));
    return ids;
  }, [undrawnItems]);

  const toggleUndrawn = () => {
    if (undrawnOpen) {
      if (openId && undrawnIds.has(openId)) onCloseOpen?.(undrawnToggleRef.current);
      setUndrawnOpen(false);
      return;
    }
    setUndrawnOpen(true);
    if (undrawnItems.length === 0) void loadUndrawn();
  };

  // Keep cached undrawn ties in sync whenever /api/spans refreshes (e.g. after holding or releasing a paper in SourcePanel).
  // Do not force-close SourcePanel here so the user keeps Hold/Let go/Forgotten controls, announcements, and focus return.
  const lastSpansData = useRef(loaded.state === "ready" ? loaded.data : null);
  useEffect(() => {
    if (loaded.state !== "ready") return;
    if (lastSpansData.current === loaded.data) return;
    lastSpansData.current = loaded.data;
    if (undrawnOpen) {
      if (loaded.data.undrawn === 0) {
        undrawnSeq.current += 1;
        setUndrawnLoading(false);
        setUndrawnError(false);
        setUndrawnItems([]);
        setUndrawnNext(null);
        setUndrawnOpen(false);
      } else {
        void loadUndrawn();
      }
    } else {
      undrawnSeq.current += 1;
      setUndrawnLoading(false);
      setUndrawnError(false);
      if (undrawnItems.length > 0 || undrawnNext !== null) {
        setUndrawnItems([]);
        setUndrawnNext(null);
      }
    }
  }, [loaded, undrawnOpen, undrawnItems.length, undrawnNext, loadUndrawn]);

  // Measure plot width & root font size for exact bar alignment and 200% text stacking.
  useLayoutEffect(() => {
    const measure = () => {
      const fs = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setRem(fs);
      const sample = plotSampleRef.current ?? groupRef.current?.querySelector<HTMLElement>(".yu-plot-measure");
      if (sample && sample.clientWidth > 0) {
        setPlotWidth(sample.clientWidth);
      } else if (groupRef.current && groupRef.current.clientWidth > 0) {
        setPlotWidth(groupRef.current.clientWidth * ((988 - 150 - 20) / 988));
      }
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro && groupRef.current) ro.observe(groupRef.current);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [mode, loaded.state]);

  const rows = loaded.state === "ready" ? loaded.data.rows : [];
  const held = loaded.state === "ready" ? loaded.data.held : 0;
  const undrawnCount = loaded.state === "ready" ? loaded.data.undrawn : 0;
  const nowYear = useMemo(() => {
    const d = new Date();
    return d.getUTCFullYear() + (d.getUTCMonth() + 1) / 12;
  }, []);

  const inYearZoom = mode === "chart" && win !== null && win.scale !== "years";
  const picked = useMemo(() => {
    if (inYearZoom) return { all: rows.length, first: [...rows].sort(byStartThenName), rest: [] as SpanRow[] };
    return pickRows(rows, nowYear, mode === "chart" ? WIDE_ROWS : PHONE_ROWS);
  }, [rows, nowYear, mode, inYearZoom]);

  const visibleRows = allOpen ? [...picked.first, ...picked.rest] : picked.first;

  const restIds = useMemo(() => {
    const ids = new Set<string>();
    for (const row of picked.rest) {
      ids.add(skillKey(row));
      row.spans.forEach((span, index) => ids.add(spanKey(span, index)));
    }
    return ids;
  }, [picked.rest]);

  const closeAll = useCallback(() => {
    setAllOpen(false);
    if (openId && restIds.has(openId)) {
      onCloseOpen?.(allBtnRef.current);
    } else {
      allBtnRef.current?.focus();
    }
  }, [openId, restIds, onCloseOpen]);

  const explainTop = useCallback(() => Math.max(0, axisRef.current?.getBoundingClientRect().bottom ?? 0), []);

  // Map data-explain id -> Piece & metadata for <Explain>.
  const pieceMap = useMemo(() => {
    const map = new Map<string, { piece: Piece; via?: string; rowElId?: string }>();
    for (const row of visibleRows) {
      map.set(skillKey(row), { piece: rowToPiece(row, workKinds) });
      row.spans.forEach((span, index) => {
        map.set(spanKey(span, index), { piece: spanToPiece(row.name, span, workKinds), via: span.via });
      });
    }
    undrawnItems.forEach((item, index) => {
      map.set(undrawnKey(item, index), { piece: undrawnToPiece(item) });
    });
    return map;
  }, [visibleRows, undrawnItems, workKinds]);

  const pieceById = useCallback((id: string) => pieceMap.get(id)?.piece ?? null, [pieceMap]);
  const outlineFor = useCallback(
    (id: string) => {
      const via = pieceMap.get(id)?.via;
      if (!via) return [];
      return Array.from(document.querySelectorAll(`[data-work="${CSS.escape(via)}"] .job`));
    },
    [pieceMap],
  );
  const avoidFor = useCallback((id: string) => {
    const bar = groupRef.current?.querySelector(`[data-explain="${CSS.escape(id)}"]`);
    const rowEl = bar?.closest(".row");
    if (!rowEl) return [];
    return Array.from(rowEl.querySelectorAll(".skill, .it.use")).filter((el) => el !== bar);
  }, []);

  // Key states and bar shapes present in the drawn rows (only show shapes that appear!).
  const allSpansInRows = useMemo(() => rows.flatMap((r) => r.spans), [rows]);
  const keyStates = useMemo(() => {
    const states = new Set<SureState>();
    for (const span of allSpansInRows) {
      const st = spanSureState(span);
      // In release (b) non-mirror, the sentence right above already explains "?", so omit ask from MarkKey.
      if (!mirror && SURE[st].shape === "ask") continue;
      states.add(st);
    }
    return [...states];
  }, [allSpansInRows, mirror]);

  const hasSolidBody = (s: Span) => {
    if (!s.from || s.end === "unknown" || s.end === "ongoing" || s.conflict) return false;
    if (isYearOnly(s.from) && isYearOnly(s.to) && Number(s.to) - Number(s.from) < 2) return false;
    return true;
  };
  const isProjectSpan = useCallback(
    (s: Span) => (workKinds ? workKinds.get(s.via) === "project" : s.draw === "filled" && s.state !== "yes"),
    [workKinds],
  );
  const hasYes = useMemo(() => allSpansInRows.some((s) => spanSureState(s) === "yes"), [allSpansInRows]);
  const hasFromJob = useMemo(() => allSpansInRows.some((s) => s.draw !== "filled" && hasSolidBody(s)), [allSpansInRows]);
  const hasFilledProject = useMemo(
    () => allSpansInRows.some((s) => s.draw === "filled" && hasSolidBody(s) && isProjectSpan(s)),
    [allSpansInRows, isProjectSpan],
  );
  const hasFilledJob = useMemo(
    () => allSpansInRows.some((s) => s.draw === "filled" && hasSolidBody(s) && !isProjectSpan(s)),
    [allSpansInRows, isProjectSpan],
  );
  const hasConflict = useMemo(() => allSpansInRows.some((s) => s.conflict && s.end !== "unknown"), [allSpansInRows]);
  const hasYearOnly = useMemo(
    () => allSpansInRows.some((s) => !s.conflict && s.end !== "unknown" && (isYearOnly(s.from) || (s.end === "known" && isYearOnly(s.to)))),
    [allSpansInRows],
  );
  const hasOngoing = useMemo(() => allSpansInRows.some((s) => s.end === "ongoing"), [allSpansInRows]);
  const hasOpenEnd = useMemo(() => allSpansInRows.some((s) => s.end === "unknown"), [allSpansInRows]);

  const stripRange = useMemo(() => {
    const starts = allSpansInRows.filter((s) => s.from).map((s) => dateStart(s.from!));
    const ends = allSpansInRows.filter((s) => s.from).map((s) => (s.end === "ongoing" ? nowYear : s.end === "unknown" || !s.to ? dateStart(s.from!) + 1 : dateEnd(s.to)));
    const fromYear = win ? new Date(win.start).getUTCFullYear() : starts.length ? Math.floor(Math.min(...starts)) : new Date().getUTCFullYear();
    const toYear = win ? new Date(win.end).getUTCFullYear() : ends.length ? Math.ceil(Math.max(...ends)) : fromYear + 1;
    const endLabel = hasOngoing ? "today" : String(win ? new Date(win.end - 1).getUTCFullYear() : Math.max(fromYear, toYear - 1));
    return { fromYear, toYear: Math.max(toYear, fromYear + 1), endLabel };
  }, [allSpansInRows, win, nowYear, hasOngoing]);

  const namesAbove = rem >= 24;
  const sectionClass = `yu ${mode === "list" ? "yu-list" : "know2"}${namesAbove ? " names-above" : ""}`;

  // ---- Non-ready or empty states
  if (loaded.state === "loading") {
    return (
      <section ref={groupRef} className={sectionClass} aria-labelledby="yu-h">
        <div className="yu-head" key="yu-head">
          <h2 id="yu-h" ref={headingRef} tabIndex={-1}>
            What you worked with
          </h2>
        </div>
        <p role="status" className="yu-wait">
          {showWait ? <span className="mo-appear">Opening what you worked with…</span> : ""}
        </p>
      </section>
    );
  }

  if (loaded.state === "error") {
    return (
      <section ref={groupRef} className={sectionClass} aria-labelledby="yu-h">
        <div className="yu-head" key="yu-head">
          <h2 id="yu-h" ref={headingRef} tabIndex={-1}>
            What you worked with
          </h2>
        </div>
        <div className="yu-blank">
          <p role="alert" className={errorFresh ? "mo-appear" : undefined}>
            Sosia could not read this just now. Nothing was changed.
          </p>
          <p>
            <button type="button" ref={retryBtnRef} className="btn mo-press" aria-disabled={retrying || undefined} onClick={() => void handleRetry()}>
              {retryingSlow ? "Trying again" : "Try again"}
            </button>
          </p>
        </div>
      </section>
    );
  }

  // Empty before/after paper (no drawn rows, no undrawn, no held)
  if (rows.length === 0 && undrawnCount === 0 && held === 0) {
    return (
      <section ref={groupRef} className={sectionClass} aria-labelledby="yu-h">
        <div className="yu-head" key="yu-head">
          <h2 id="yu-h" ref={headingRef} tabIndex={-1}>
            What you worked with
          </h2>
        </div>
        <div className="yu-blank">
          {loaded.hasPaper ? (
            <p className="mo-appear">Your papers name no technology together with a job. That does not mean there was none.</p>
          ) : (
            <>
              <p className="mo-appear">No source says yet where you used what.</p>
              {mirror ? (
                <p>You can look and open, but not answer here: this twin is still a copy of what GigRadar holds.</p>
              ) : (
                <p>
                  <a className="btn mo-press" href="#/add">
                    Read a paper
                  </a>
                </p>
              )}
            </>
          )}
        </div>
      </section>
    );
  }

  const renderHeading = () => (
    <div className="yu-head" key="yu-head">
      <h2 id="yu-h" ref={headingRef} tabIndex={-1}>
        What you worked with
      </h2>
      {(held > 0 || (mode === "list" && rows.length > 1)) && (
        <p className="cnt">
          {[held > 0 ? `${held} ${held === 1 ? "is" : "are"} held, not shown.` : "", mode === "list" && rows.length > 1 ? "Oldest first." : ""].filter(Boolean).join(" ")}
        </p>
      )}
      {rows.length > 0 && (
        <p className="say1">
          {mirror ? (
            "You can look and open, but not answer here: this twin is still a copy of what GigRadar holds."
          ) : (
            <>
              Sosia found these in your papers. <SureMark state="waiting" alone quiet />
              <span className="visually-hidden">?</span> means: not yet, you have not said yes. This version cannot take your answer yet.
            </>
          )}
        </p>
      )}
      {rows.length > 0 && (
        <div className="keys">
          {keyStates.length > 0 && <MarkKey states={keyStates} canAnswer={false} />}
          {hasYes && (
            <ul className="mk-key" aria-label={keyStates.length > 0 ? "Confirmed mark" : "What the marks mean"}>
              <li className="no-mark">
                <span>No mark: you said yes.</span>
              </li>
            </ul>
          )}
          {mode === "chart" && (hasFromJob || hasFilledProject || hasFilledJob || hasConflict || hasYearOnly || hasOngoing || hasOpenEnd) && (
            <ul className="mk-key bars-key" aria-label="What the bars mean">
              {hasFromJob && (
                <li>
                  <i className="from-job" aria-hidden="true" />
                  <span>Years of the job you used it in</span>
                </li>
              )}
              {(hasFilledProject || hasFilledJob) && (
                <li>
                  <i className="thin" aria-hidden="true" />
                  <span>
                    {hasFilledProject && hasFilledJob
                      ? "Dates of a project, or a job you said yes to"
                      : hasFilledProject
                        ? "Dates of a project"
                        : "Years of a job you said yes to"}
                  </span>
                </li>
              )}
              {(hasConflict || hasYearOnly) && (
                <li>
                  <i className="fuzzy" aria-hidden="true" />
                  <span>{hasConflict && hasYearOnly ? "Sources differ, or only the year is on file" : hasConflict ? "Your sources differ" : "Only the year is on file"}</span>
                </li>
              )}
              {hasOngoing && (
                <li>
                  <TipKeySvg />
                  <span>Still going</span>
                </li>
              )}
              {hasOpenEnd && (
                <li>
                  <i className="open" aria-hidden="true" />
                  <span>End not on file</span>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );

  const renderUndrawn = () => {
    if (undrawnCount <= 0) return null;
    const one = undrawnCount === 1;
    const left = Math.max(0, undrawnCount - undrawnItems.length);
    return (
      <div className="yu-undrawn">
        <p>
          <span>
            {undrawnCount.toLocaleString("en")} {rows.length > 0 ? "more " : ""}
            {one ? "belongs" : "belong"} to a job whose years are not on file, so {one ? "it is" : "they are"} not drawn.
          </span>{" "}
          <button type="button" ref={undrawnToggleRef} className="lk" aria-expanded={undrawnOpen} aria-controls="yu-names" onClick={toggleUndrawn}>
            <ArrowIcon />
            {one ? "Show its name" : "Show their names"}
          </button>
        </p>
        <div id="yu-names" hidden={!undrawnOpen}>
          {undrawnOpen && (
            <>
              {undrawnError && (
                <p role="alert">
                  Sosia could not read these names just now. Nothing was changed.{" "}
                  <button type="button" className="lk" onClick={() => void loadUndrawn(undrawnNext ?? undefined)}>
                    Try again
                  </button>
                </p>
              )}
              {undrawnItems.length > 0 && (
                <ul className="names">
                  {undrawnItems.map((item, i) => {
                    const id = undrawnKey(item, i);
                    const link = item.paper ?? (item.skill > 0 ? `sosia:fact/${item.skill}` : item.work > 0 ? `sosia:fact/${item.work}` : null);
                    const piece = undrawnToPiece(item);
                    const fresh = i >= undrawnFreshFrom;
                    return (
                      <li key={id}>
                        <button
                          type="button"
                          className="nm1"
                          ref={(el) => {
                            undrawnBtnRefs.current[i] = el;
                          }}
                          data-explain={id}
                          aria-expanded={openId === id}
                          onClick={(e) => link && onOpen({ id, link, about: piece, fromBar: true, opener: e.currentTarget })}
                        >
                          <span className={fresh ? "mo-appear" : undefined}>
                            <b>{item.name}</b> <small>used at {item.workName}</small>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {undrawnItems.length > 0 && (
                <p role="status" className={left > 0 ? "cnt" : "visually-hidden"}>
                  {Math.min(undrawnItems.length, undrawnCount)} of {undrawnCount} shown
                </p>
              )}
              {undrawnLoading && (
                <p role="status" className="cnt">
                  Opening…
                </p>
              )}
              {undrawnNext && !undrawnLoading && (
                <button type="button" className="btn mo-press" onClick={() => void loadUndrawn(undrawnNext)}>
                  Show {Math.min(UNDRAWN_PAGE, Math.max(1, left))} more
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  const renderAllToggle = (restContent: React.ReactNode) => {
    if (picked.rest.length === 0) return null;
    return (
      <>
        <button
          type="button"
          ref={allBtnRef}
          className="yu-all"
          aria-expanded={allOpen}
          aria-controls="yu-rest"
          onClick={() => {
            if (allOpen) {
              closeAll();
            } else {
              setFreshRest(true);
              setAllOpen(true);
            }
          }}
        >
          <ArrowIcon />
          <span>All {picked.all} technologies</span>
        </button>
        <div id="yu-rest" hidden={!allOpen}>
          {allOpen && (
            <>
              {restContent}
              <button
                type="button"
                className="lk yu-fewer"
                onClick={closeAll}
              >
                Close the list
              </button>
            </>
          )}
        </div>
      </>
    );
  };

  // ---- List form (phone, < 1100 px, List view, or no dated timeline span)
  if (mode === "list" || !win) {
    const renderListItem = (row: SpanRow, fresh: boolean) => {
      const sId = skillKey(row);
      const sLink = skillLink(row);
      const sPiece = rowToPiece(row, workKinds);
      return (
        <li key={row.skill} className="em">
          <div>
            <h3>
              <button
                type="button"
                className="skill mo-press"
                data-explain={sId}
                aria-expanded={openId === sId}
                onClick={(e) => sLink && onOpen({ id: sId, link: sLink, about: sPiece, fromBar: false, opener: e.currentTarget })}
              >
                <b className={fresh ? "mo-appear" : undefined}>{row.name}</b>
              </button>
            </h3>
            <div className="u">
              <UseStrip spans={row.spans} fromYear={stripRange.fromYear} toYear={stripRange.toYear} />
              <ul>
                {row.spans.map((span, idx) => {
                  const id = spanKey(span, idx);
                  const piece = spanToPiece(row.name, span, workKinds);
                  const words = explainWords(piece, { on: "chart", canAnswer: false });
                  const [whenFirst = "", ...restWhen] = words.whenParts;
                  const st = drawn(piece, "chart") ?? "waiting";
                  const isDispute = st === "conflict" || st === "disagree";
                  const link = spanLink(span);
                  const heard =
                    st === "yes" ? "you said yes" : st === "auto" ? "taken in automatically" : st === "waiting" || st === "one" ? waitsWords(false) : SURE[st].word;
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className="role"
                        data-explain={id}
                        aria-expanded={openId === id}
                        onClick={(e) => link && onOpen({ id, link, about: piece, fromBar: true, opener: e.currentTarget })}
                      >
                        <span className="m">{!isDispute && SURE[st].shape ? <SureMark state={st} alone quiet /> : null}</span>
                        <span className={fresh ? "w mo-appear" : "w"}>
                          <span className="visually-hidden">{row.name}, </span>
                          <b>{up(whenFirst)}</b>
                          <span className="visually-hidden">, </span>
                          <small>
                            {up(restWhen.join(", "))}
                            {isDispute ? (
                              <>
                                {" "}
                                <SureMark state={st} />
                              </>
                            ) : (
                              <span className="visually-hidden">, {heard}</span>
                            )}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </li>
      );
    };

    return (
      <section ref={groupRef} className={sectionClass} aria-labelledby="yu-h">
        {renderHeading()}
        {rows.length > 0 && (
          <>
            <div className="scale" aria-hidden="true">
              <span>{stripRange.fromYear}</span>
              <span>{stripRange.endLabel}</span>
            </div>
            <ul className="yu-items">{picked.first.map((row) => renderListItem(row, false))}</ul>
            {renderAllToggle(
              <ul className="yu-items" aria-label={`The other ${picked.rest.length}, oldest first`}>
                {picked.rest.map((row) => renderListItem(row, freshRest))}
              </ul>,
            )}
          </>
        )}
        {renderUndrawn()}
      </section>
    );
  }

  // ---- Wide chart form (aligned with Timeline.tsx's SVG scale: LEFT=150, RIGHT=968, W=988)
  const renderChartRow = (row: SpanRow, fresh: boolean, isFirstSample: boolean) => {
    const layout = layoutRow(row, win, plotWidth, rem, workKinds);
    if (layout.bars.length === 0) return null;
    const sId = skillKey(row);
    const sLink = skillLink(row);
    const sPiece = rowToPiece(row, workKinds);
    return (
      <li key={row.skill} className="row">
        <h3 className="nm">
          <Explained
            id={sId}
            piece={sPiece}
            open={openId === sId}
            canAnswer={false}
            className="skill mo-press"
            onPress={() => {
              const opener = groupRef.current?.querySelector<HTMLElement>(`[data-explain="${CSS.escape(sId)}"]`) ?? null;
              if (sLink) onOpen({ id: sId, link: sLink, about: sPiece, fromBar: false, opener });
            }}
          >
            <b className={fresh ? "mo-appear" : undefined}>{row.name}</b>
          </Explained>
        </h3>
        <div className={fresh ? "plot yu-plot-measure mo-appear" : "plot yu-plot-measure"} ref={isFirstSample ? plotSampleRef : undefined}>
          <div className="lanes" ref={(el) => setPx(el, { height: layout.lanes * layout.high })}>
            {layout.bars.map((bar) => {
              const link = spanLink(bar.span);
              const kind = bar.span.draw === "filled" ? "thin" : "from-job";
              const cutClass = `${bar.cutLeft ? " cut-l" : ""}${bar.cutRight ? " cut-r" : ""}`;
              return (
                <Explained
                  key={bar.id}
                  id={bar.id}
                  piece={bar.piece}
                  open={openId === bar.id}
                  canAnswer={false}
                  className={`it use${cutClass}`}
                  ref={(el) => setPx(el, { left: bar.left, top: bar.lane * bar.high + 1, width: bar.right - bar.left })}
                  onPress={() => {
                    const opener = groupRef.current?.querySelector<HTMLElement>(`[data-explain="${CSS.escape(bar.id)}"]`) ?? null;
                    if (link) onOpen({ id: bar.id, link, about: bar.piece, fromBar: true, opener });
                  }}
                >
                  {bar.hasShape && <SureMark state={bar.state} alone quiet />}
                  {bar.open ? (
                    <BarPart className="open" from={bar.aPx} to={bar.bPx} offset={bar.left} />
                  ) : (
                    <>
                      <BarPart className="fuzzy thin" from={bar.aPx} to={bar.firmPx} offset={bar.left} />
                      {bar.going ? (
                        <OngoingTip from={bar.firmPx} to={bar.bPx} offset={bar.left} filled={bar.span.draw === "filled"} />
                      ) : (
                        <BarPart className={kind} from={bar.firmPx} to={bar.hardPx <= bar.firmPx ? bar.firmPx : Math.max(bar.hardPx, bar.firmPx + 4)} offset={bar.left} />
                      )}
                      <BarPart className="fuzzy thin" from={bar.hardPx} to={bar.bPx} offset={bar.left} />
                    </>
                  )}
                </Explained>
              );
            })}
          </div>
        </div>
      </li>
    );
  };

  const firstRendered = picked.first.map((row, idx) => renderChartRow(row, false, idx === 0)).filter(Boolean);
  const hiddenCount = inYearZoom ? picked.first.length - firstRendered.length : 0;
  const spanMs = Math.max(1, win.end - win.start);
  const labelStep = [1, 2, 5].find((s) => (plotWidth / Math.max(1, win.periods.length)) * s >= rem * 2.3) ?? 10;

  return (
    <section ref={groupRef} className={sectionClass} aria-labelledby="yu-h">
      <a
        className="yu-skip"
        href="#tl-came-up"
        onClick={(e) => {
          e.preventDefault();
          const target = document.getElementById("tl-came-up");
          target?.scrollIntoView?.({ block: "start" });
          target?.focus();
        }}
      >
        Skip what you worked with
      </a>
      {renderHeading()}
      {rows.length > 0 && (
        <div className="yu-grid-wrap">
          <div className="yu-grid" aria-hidden="true">
            {win.periods.map((p) => {
              const leftPct = ((p.start - win.start) / spanMs) * 100;
              return <i key={p.start} ref={(el) => setStripPct(el, leftPct)} />;
            })}
          </div>
          {/* Sticky period labels aligned to the chart columns; labels via CSS attr(data-label) keep DOM text unique to the SVG. */}
          <div className="yu-axis" ref={axisRef} aria-hidden="true">
            {win.periods.map((p, i) => {
              const showLabel = i % labelStep === 0 && (win.scale !== "days" || i % 2 === 0 || win.periods.length < 20);
              const leftPct = ((p.start - win.start) / spanMs) * 100;
              return <b key={p.start} data-label={showLabel ? p.label : ""} ref={(el) => setStripPct(el, leftPct)} />;
            })}
          </div>
          <ul className="yu-rows">{firstRendered}</ul>
          {renderAllToggle(
            <ul className="yu-rows" aria-label={`The other ${picked.rest.length}, oldest first`}>
              {picked.rest.map((row) => renderChartRow(row, freshRest, false))}
            </ul>,
          )}
          {hiddenCount > 0 && (
            <p className="yu-others">
              {hiddenCount} {hiddenCount === 1 ? "has" : "have"} no use on file in {win.label}.
            </p>
          )}
        </div>
      )}
      {renderUndrawn()}
      <Explain within={groupRef} piece={pieceById} outline={outlineFor} avoid={avoidFor} openId={openId} top={explainTop} canAnswer={false} />
    </section>
  );
}
