// "What you worked with" on today's timeline (rt-50, briefs A and B).
// Fed by /api/spans (rt-48); states, marks and words come from rt-49.
// Wide chart: rows stand on the timeline's own scale between "What you did" and "What came up".
// Narrow windows (< 1100 px), List view, and undated twins: list form with a thin line of years.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import type { Span, SpanRow, SpansAnswer } from "../api/spans.ts";
import { dateEnd, dateStart, drawn, explainWords, type Piece } from "./explain-words.ts";
import { Explain, Explained } from "./Explain.tsx";
import { MarkKey, SureMark } from "./Marks.tsx";
import { SURE, waitsWords, type SureState } from "./states.ts";
import { groupName, groupTechs, skillKey, type TechGroup } from "./tech-groups.ts";
import { visibleAxisLabels } from "./timeline-rows.ts";

export interface WorkPlace {
  kind: string;
  employer: string | null;
  freelance: boolean;
}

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
  suggestion?: number | null;
  opener: HTMLElement | null;
}

/** The opened page, where it stands under a technology's row, and what opens and closes it. */
export interface TechPage {
  /** What is open now, and the row it stands under. */
  link: string | null;
  rowKey: string | null;
  render: (headingLevel: 3 | 4) => ReactNode;
  onOpen: (req: { link: string; rowKey: string; triggerId: string; opener: HTMLElement | null; title?: string }) => void;
  onClose: (to?: HTMLElement | null) => void;
}

const WIDE_ROWS = 12;
const PHONE_ROWS = 8;
/** Names of one group that stand at once; the others are a press away. */
const NAMES_SHOWN = 8;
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
export function spanToPiece(
  name: string,
  span: Span,
  workKinds?: ReadonlyMap<string, string>,
  workPlaces?: ReadonlyMap<string, WorkPlace>,
): Piece {
  const place = workPlaces?.get(span.via) ?? (span.work > 0 ? workPlaces?.get(`sosia:fact/${span.work}`) : undefined);
  const kind = place?.kind ?? workKinds?.get(span.via);
  const isProject = kind ? kind === "project" : span.draw === "filled" && span.state !== "yes";
  const isSoloRole = Boolean(place && !isProject && !place.freelance && !place.employer);
  const jobName = isProject
    ? place?.employer ?? null
    : place
      ? place.freelance
        ? null
        : place.employer
      : span.viaName;
  return {
    kind: "technology",
    name,
    state: spanSureState(span),
    sources: span.sources,
    from: span.from,
    to: span.end === "ongoing" ? "going" : span.end === "unknown" ? null : span.to,
    freelance: Boolean(place?.freelance),
    project: isProject || isSoloRole ? span.viaName : null,
    job: isSoloRole ? null : jobName,
    ...(span.datesHeld && !span.from ? { fromUnsaid: true } : {}),
    ...(span.datesHeld && span.end === "unknown" ? { toUnsaid: true } : {}),
  };
}

export function rowToPiece(
  row: SpanRow,
  workKinds?: ReadonlyMap<string, string>,
  workPlaces?: ReadonlyMap<string, WorkPlace>,
): Piece {
  return {
    kind: "skill",
    name: row.name,
    uses: row.spans.map((span) => spanToPiece(row.name, span, workKinds, workPlaces)),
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
function layoutRow(
  row: SpanRow,
  win: YearsWindow,
  plotWidth: number,
  rem: number,
  workKinds?: ReadonlyMap<string, string>,
  workPlaces?: ReadonlyMap<string, WorkPlace>,
): { bars: SpanGeom[]; lanes: number; high: number } {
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
    const piece = spanToPiece(row.name, span, workKinds, workPlaces);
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
  workPlaces?: ReadonlyMap<string, WorkPlace>;
  mode: "chart" | "list";
  win: YearsWindow | null;
  mirror: boolean;
  openId: string | null;
  onOpen: (req: OpenBarRequest) => void;
  onCloseOpen?: (returnFocus?: HTMLElement | null) => void;
  /** A technology on file opens its own page under its row. Without it, and for one that only waits, the paper opens. */
  page?: TechPage;
  onRetry: () => Promise<boolean>;
  onSessionEnded: () => void;
  /** When true, the parent Timeline owns the single <Explain> box across all rows. */
  explainHandled?: boolean;
  /** Reports current data-explain id -> Piece & work metadata map to the parent Timeline's unified <Explain> and years-from line. */
  onPiecesChange?: (map: ReadonlyMap<string, { piece: Piece; via?: string; work?: number; viaName?: string }>) => void;
}

export function YearsOfUse({ loaded, workKinds, workPlaces, mode, win, mirror, openId, onOpen, onCloseOpen, page, onRetry, explainHandled = false, onPiecesChange }: YearsOfUseProps) {
  const groupRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const allBtnRef = useRef<HTMLButtonElement>(null);
  const axisRef = useRef<HTMLDivElement>(null);
  const plotSampleRef = useRef<HTMLDivElement>(null);

  const [chosenOpen, setChosenOpen] = useState(false);
  const [freshRest, setFreshRest] = useState(false);
  const [plotWidth, setPlotWidth] = useState(798);
  // Known from the first drawing on: what is opened by its address is brought into view before a second one.
  const [rem, setRem] = useState(() => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);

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
  }, [mode, loaded.state, loaded.state === "ready" ? loaded.data.rows.length : 0]);

  const rows = loaded.state === "ready" ? loaded.data.rows : [];
  const held = loaded.state === "ready" ? loaded.data.held : 0;
  const undrawnCount = loaded.state === "ready" ? loaded.data.undrawn : 0;
  const nowYear = useMemo(() => {
    const d = new Date();
    return d.getUTCFullYear() + (d.getUTCMonth() + 1) / 12;
  }, []);

  const inYearZoom = mode === "chart" && win !== null && win.scale !== "years";
  // Technologies of the same work and years are one row; the rows are picked by the first of each.
  const groups = useMemo(() => new Map(groupTechs(rows).map((group) => [group.lead, group])), [rows]);
  const picked = useMemo(() => {
    const leads = [...groups.keys()];
    const found = inYearZoom ? { first: leads.sort(byStartThenName), rest: [] as SpanRow[] } : pickRows(leads, nowYear, mode === "chart" ? WIDE_ROWS : PHONE_ROWS);
    const groupOf = (lead: SpanRow) => groups.get(lead)!;
    const first = found.first.map(groupOf), rest = found.rest.map(groupOf);
    return { all: [...first, ...rest].reduce((n, g) => n + g.rows.length, 0), first, rest };
  }, [groups, nowYear, mode, inYearZoom]);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());

  // A page opened by its address may stand under a row of the closed list.
  const pageInRest = page?.link != null && picked.rest.some(({ lead }) => skillKey(lead) === page.rowKey);
  useEffect(() => {
    if (pageInRest) setChosenOpen(true);
  }, [pageInRest]);
  const allOpen = chosenOpen || pageInRest;
  const visibleRows = allOpen ? [...picked.first, ...picked.rest] : picked.first;

  const restIds = useMemo(() => {
    const ids = new Set<string>();
    for (const { lead, rows: all } of picked.rest) {
      for (const row of all) ids.add(skillKey(row));
      lead.spans.forEach((span, index) => ids.add(spanKey(span, index)));
    }
    return ids;
  }, [picked.rest]);

  const closeAll = useCallback(() => {
    setChosenOpen(false);
    if (pageInRest) page?.onClose(allBtnRef.current);
    else if (openId && restIds.has(openId)) {
      onCloseOpen?.(allBtnRef.current);
    } else {
      allBtnRef.current?.focus();
    }
  }, [openId, restIds, onCloseOpen, page, pageInRest]);

  const pageAt = ({ lead }: TechGroup): boolean => page?.link != null && page.rowKey === skillKey(lead);
  const pageOf = (group: TechGroup, row: SpanRow): boolean => pageAt(group) && page!.link === `sosia:fact/${row.skill}`;
  /** A bar that stands for several opens the work they were used at. */
  const workOf = (group: TechGroup, span: Span): string | null => (page && group.rows.length > 1 && span.via.startsWith("sosia:fact/") ? span.via : null);
  const barOpen = (group: TechGroup, span: Span, id: string): boolean => {
    const work = workOf(group, span);
    return openId === id || (work ? page!.link === work : pageOf(group, group.lead));
  };
  const barPiece = useCallback(
    (group: TechGroup, span: Span): Piece => {
      const one = spanToPiece(groupName(group), span, workKinds, workPlaces);
      // How many sources each has differs, and stands on its own page.
      return group.rows.length > 1 ? { ...one, sources: 0, quiet: true, ...(span.via.startsWith("sosia:fact/") ? { opens: span.viaName } : {}) } : one;
    },
    [workKinds, workPlaces],
  );
  /** A press on a technology's name or on one of its bars. */
  const press = (group: TechGroup, row: SpanRow, req: OpenBarRequest): void => {
    if (page && row.skill > 0) page.onOpen({ link: `sosia:fact/${row.skill}`, rowKey: skillKey(group.lead), triggerId: req.id, opener: req.opener, title: row.name });
    else onOpen(req);
  };
  const pressBar = (group: TechGroup, span: Span, req: OpenBarRequest): void => {
    const work = workOf(group, span);
    if (work) page!.onOpen({ link: work, rowKey: skillKey(group.lead), triggerId: req.id, opener: req.opener, title: span.viaName });
    else press(group, group.lead, req);
  };

  /** The names of a group; of a long one the first, and the others after a press. */
  const namesOf = (group: TechGroup, draw: (row: SpanRow, last: boolean) => ReactNode): ReactNode => {
    const key = skillKey(group.lead);
    const more = group.rows.length - NAMES_SHOWN;
    const all = more <= 1 || unfolded.has(key) || group.rows.slice(NAMES_SHOWN).some((row) => pageOf(group, row));
    const shown = all ? group.rows : group.rows.slice(0, NAMES_SHOWN);
    return (
      <>
        {shown.map((row, i) => draw(row, i === shown.length - 1))}
        {!all && (
          <button
            type="button"
            className="yu-more"
            onClick={(e) => {
              const box = e.currentTarget.parentElement;
              flushSync(() => setUnfolded((was) => new Set(was).add(key)));
              box?.querySelectorAll<HTMLElement>(".skill")[NAMES_SHOWN]?.focus();
            }}
          >
            and {more} more
          </button>
        )}
      </>
    );
  };

  const explainTop = useCallback(() => Math.max(0, axisRef.current?.getBoundingClientRect().bottom ?? 0), []);

  // Map data-explain id -> Piece & metadata for <Explain>.
  const pieceMap = useMemo(() => {
    const map = new Map<string, { piece: Piece; via?: string; work?: number; viaName?: string; rowElId?: string }>();
    for (const group of visibleRows) {
      for (const row of group.rows) map.set(skillKey(row), { piece: rowToPiece(row, workKinds, workPlaces) });
      group.lead.spans.forEach((span, index) => {
        map.set(spanKey(span, index), {
          piece: barPiece(group, span),
          via: span.via,
          work: span.work,
          viaName: span.viaName,
        });
      });
    }
    return map;
  }, [visibleRows, barPiece, workKinds, workPlaces]);

  useEffect(() => {
    onPiecesChange?.(pieceMap);
  }, [onPiecesChange, pieceMap]);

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
  const allSpans = useMemo(() => rows.flatMap((r) => r.spans), [rows]);
  const allSpansInRows = useMemo(
    () =>
      visibleRows
        .flatMap(({ lead }) => lead.spans)
        .filter((s) => {
          if (mode === "list" || !win) return true;
          if (!s.from || tsStart(s.from) >= win.end) return false;
          return s.end === "ongoing" || (s.to && s.end === "known" ? tsEnd(s.to) : tsStart(s.from) + 30 * 86_400_000) > win.start;
        }),
    [visibleRows, mode, win],
  );
  /** A "?" stands on the screen. One source so far has it on a chart as well. */
  const asks = useMemo(() => allSpansInRows.some((s) => SURE[drawn(spanToPiece("", s), "chart") ?? "waiting"].shape === "ask"), [allSpansInRows]);
  const keyStates = useMemo(() => {
    const states = new Set<SureState>();
    for (const span of allSpansInRows) {
      const st = spanSureState(span);
      // The sentence right above already explains "?", so omit ask from MarkKey.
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
  const endsHeld = useMemo(() => allSpansInRows.some((s) => s.end === "unknown" && s.datesHeld), [allSpansInRows]);

  const stripRange = useMemo(() => {
    const starts = allSpans.filter((s) => s.from).map((s) => dateStart(s.from!));
    const ends = allSpans.filter((s) => s.from).map((s) => (s.end === "ongoing" ? nowYear : s.end === "unknown" || !s.to ? dateStart(s.from!) + 1 : dateEnd(s.to)));
    const fromYear = win ? new Date(win.start).getUTCFullYear() : starts.length ? Math.floor(Math.min(...starts)) : new Date().getUTCFullYear();
    const toYear = win ? new Date(win.end).getUTCFullYear() : ends.length ? Math.ceil(Math.max(...ends)) : fromYear + 1;
    // As in the list above it, the line ends today, unless something on file is later.
    const d = new Date();
    const today = d.getUTCFullYear() + (d.getUTCMonth() + d.getUTCDate() / 31) / 12;
    const later = ends.some((end) => end > Math.max(today, dateEnd(String(d.getUTCFullYear()))));
    if (today - fromYear > 0.5 && !later && (win === null || today <= toYear)) return { fromYear, toYear: today, endLabel: "today" };
    const endLabel = String(win ? new Date(win.end - 1).getUTCFullYear() : Math.max(fromYear, toYear - 1));
    return { fromYear, toYear: Math.max(toYear, fromYear + 1), endLabel };
  }, [allSpans, win, nowYear]);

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

  // Nothing drawn (undrawn ties live in the tray of work without dates). What is held is not told here, and not denied either.
  if (rows.length === 0) {
    return (
      <section ref={groupRef} className={sectionClass} aria-labelledby="yu-h">
        <div className="yu-head" key="yu-head">
          <h2 id="yu-h" ref={headingRef} tabIndex={-1}>
            What you worked with
          </h2>
        </div>
        <div className="yu-blank">
          {undrawnCount > 0 ? (
            <p className="mo-appear">The ties on file belong to jobs without dates, so they stand in Work without dates below.</p>
          ) : held > 0 ? (
            <p className="mo-appear">Nothing to show here. That does not mean there was none.</p>
          ) : loaded.hasPaper ? (
            <p className="mo-appear">Your papers name no technology together with a job. That does not mean there was none.</p>
          ) : (
            <>
              <p className="mo-appear">No source says yet where you used what.</p>
              {!mirror && (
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
      {mode === "list" && rows.length > 1 && <p className="cnt">Oldest first.</p>}
      {/* In a copy the banner over the page says it. */}
      {asks && !mirror && (
        <p className="say1">
          Sosia found these in your papers. <SureMark state="waiting" alone quiet />
          <span className="visually-hidden">?</span> means: waiting for your yes. Press a name to see where it is written and answer on its card.
        </p>
      )}
      {rows.length > 0 && (
        <div className="keys">
          {keyStates.length > 0 && <MarkKey states={keyStates} canAnswer={!mirror} />}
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
                  <span>{endsHeld ? "End not on file, or not shown" : "End not on file"}</span>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );

  const restCount = picked.rest.reduce((n, group) => n + group.rows.length, 0);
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
              setChosenOpen(true);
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
    const renderListItem = (group: TechGroup, fresh: boolean) => {
      const row = group.lead;
      const several = group.rows.length > 1;
      return (
        <li key={row.skill} className="em" data-row-key={skillKey(row)}>
          <div>
            <h3 className={several ? "several" : undefined}>
              {namesOf(group, (one, last) => {
                const sId = skillKey(one);
                const sLink = skillLink(one);
                return (
                  <span key={one.skill} className="yu-name">
                    <button
                      type="button"
                      className="skill mo-press"
                      data-explain={sId}
                      aria-expanded={openId === sId || pageOf(group, one)}
                      aria-controls={pageOf(group, one) ? "tl-opened-page" : undefined}
                      onClick={(e) =>
                        sLink && press(group, one, { id: sId, link: sLink, about: rowToPiece(one, workKinds, workPlaces), fromBar: false, opener: e.currentTarget })
                      }
                    >
                      <b className={fresh ? "mo-appear" : undefined}>{one.name}</b>
                    </button>
                    {last ? null : ","}
                  </span>
                );
              })}
            </h3>
            <div className="u">
              <UseStrip spans={row.spans} fromYear={stripRange.fromYear} toYear={stripRange.toYear} />
              <ul>
                {row.spans.map((span, idx) => {
                  const id = spanKey(span, idx);
                  const piece = barPiece(group, span);
                  const opens = barOpen(group, span, id);
                  const words = explainWords(piece, { on: "chart", canAnswer: !mirror });
                  const [whenFirst = "", ...restWhen] = words.whenParts;
                  const st = drawn(piece, "chart") ?? "waiting";
                  const isDispute = st === "conflict" || st === "disagree";
                  const link = spanLink(span);
                  const heard =
                    st === "yes" ? "you said yes" : st === "auto" ? "taken in automatically" : st === "waiting" || st === "one" ? waitsWords(!mirror) : SURE[st].word;
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className="role"
                        data-explain={id}
                        aria-expanded={opens}
                        aria-controls={opens && openId !== id ? "tl-opened-page" : undefined}
                        onClick={(e) => link && pressBar(group, span, { id, link, about: piece, fromBar: true, suggestion: span.suggestion, opener: e.currentTarget })}
                      >
                        <span className="m">{!isDispute && SURE[st].shape ? <SureMark state={st} alone quiet /> : null}</span>
                        <span className={fresh ? "w mo-appear" : "w"}>
                          <span className="visually-hidden">{groupName(group)}, </span>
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
          {pageAt(group) && <div className="tl-em-page">{page!.render(4)}</div>}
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
              <ul className="yu-items" aria-label={`The other ${restCount}, oldest first`}>
                {picked.rest.map((row) => renderListItem(row, freshRest))}
              </ul>,
            )}
          </>
        )}
      </section>
    );
  }

  // ---- Wide chart form (aligned with Timeline.tsx's SVG scale: LEFT=150, RIGHT=968, W=988)
  const renderChartRow = (group: TechGroup, fresh: boolean, isFirstSample: boolean) => {
    const row = group.lead;
    const layout = layoutRow(row, win, plotWidth, rem, workKinds, workPlaces);
    if (layout.bars.length === 0 && !pageAt(group)) return null;
    const several = group.rows.length > 1;
    return (
      <li key={row.skill} className={`row${pageAt(group) ? " is-open" : ""}`} data-row-key={skillKey(row)}>
        <h3 className={several ? "nm several" : "nm"}>
          {namesOf(group, (one, last) => {
            const sId = skillKey(one);
            const sLink = skillLink(one);
            const sPiece = rowToPiece(one, workKinds, workPlaces);
            return (
              <span key={one.skill} className="yu-name">
                <Explained
                  id={sId}
                  piece={sPiece}
                  open={openId === sId || pageOf(group, one)}
                  controls="tl-opened-page"
                  canAnswer={!mirror}
                  className="skill mo-press"
                  onPress={() => {
                    const opener = groupRef.current?.querySelector<HTMLElement>(`[data-explain="${CSS.escape(sId)}"]`) ?? null;
                    if (sLink) press(group, one, { id: sId, link: sLink, about: sPiece, fromBar: false, opener });
                  }}
                >
                  <b className={fresh ? "mo-appear" : undefined}>{one.name}</b>
                </Explained>
                {last ? null : ","}
              </span>
            );
          })}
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
                  piece={barPiece(group, bar.span)}
                  open={barOpen(group, bar.span, bar.id)}
                  controls="tl-opened-page"
                  canAnswer={!mirror}
                  className={`it use${cutClass}`}
                  ref={(el) => setPx(el, { left: bar.left, top: bar.lane * bar.high + 1, width: bar.right - bar.left })}
                  onPress={() => {
                    const opener = groupRef.current?.querySelector<HTMLElement>(`[data-explain="${CSS.escape(bar.id)}"]`) ?? null;
                    if (link) pressBar(group, bar.span, { id: bar.id, link, about: barPiece(group, bar.span), fromBar: true, suggestion: bar.span.suggestion, opener });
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
        {pageAt(group) && <div className="tl-row-page">{page!.render(4)}</div>}
      </li>
    );
  };

  const drawnFirst = picked.first.map((group, idx) => ({ group, drawn: renderChartRow(group, false, idx === 0) }));
  const firstRendered = drawnFirst.map((one) => one.drawn).filter(Boolean);
  const hiddenCount = inYearZoom ? drawnFirst.reduce((n, one) => n + (one.drawn ? 0 : one.group.rows.length), 0) : 0;
  const spanMs = Math.max(1, win.end - win.start);
  const nowMs = Date.now();
  const showTodayOnAxis = nowMs >= win.start && nowMs <= win.end;
  const todayPct = ((nowMs - win.start) / spanMs) * 100;
  const shownAxisLabels = visibleAxisLabels(win.periods, win.start, win.end, plotWidth, Math.max(48, rem * 3.1), showTodayOnAxis ? nowMs : null);

  return (
    <section ref={groupRef} className={sectionClass} aria-labelledby="yu-h">
      <a
        className="yu-skip"
        href="#tl-came-up"
        onClick={(e) => {
          e.preventDefault();
          // "What came up" is there only when something has a date.
          const target = document.getElementById("tl-came-up") ?? document.getElementById("off-h");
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
            {showTodayOnAxis && <i className="is-now" ref={(el) => setStripPct(el, todayPct)} />}
          </div>
          {/* Sticky period labels aligned to the chart columns; labels via CSS attr(data-label) keep DOM text unique to the SVG. */}
          <div className="yu-axis" ref={axisRef} aria-hidden="true">
            {win.periods.map((p) => {
              const showLabel = shownAxisLabels.has(p.start);
              const leftPct = ((p.start - win.start) / spanMs) * 100;
              return <b key={p.start} data-label={showLabel ? p.label : ""} ref={(el) => setStripPct(el, leftPct)} />;
            })}
            {showTodayOnAxis && <b className="is-now" data-label="today" ref={(el) => setStripPct(el, todayPct)} />}
          </div>
          <ul className="yu-rows">{firstRendered}</ul>
          {renderAllToggle(
            <ul className="yu-rows" aria-label={`The other ${restCount}, oldest first`}>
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
      {!explainHandled && <Explain within={groupRef} piece={pieceById} outline={outlineFor} avoid={avoidFor} openId={openId} top={explainTop} canAnswer={!mirror} />}
    </section>
  );
}
