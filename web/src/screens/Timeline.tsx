// The drawn timeline with the opened job (rt-80, PANT-4875, Brief E & Brief A).
// Employer rows on top (still-going first, newest start first, unknown start last),
// "What you worked with" (rt-50) in the same measures, "What came up" ribbons below,
// and undated / untied trays (rt-05) at the bottom.
// Pressing an employer name or a bar opens its Page (rt-79) directly under its row.
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { ApiError, get, type FactRow, type Moment, type Opened as SourceOpened, type Page as ApiPage, type Status, type Theme } from "../api.ts";
import { getOpened, type Opened as FactOpened } from "../api/opened.ts";
import type { SpansAnswer } from "../api/spans.ts";
import type { AskedKeep } from "../parts/asked.ts";
import { FormsKeep } from "../parts/piece-forms.ts";
import { useCopy, useFollow } from "../follow.ts";
import { getStatus, whyNotOpen } from "../parts/cannot-open.ts";
import { yearsLines, type Rect, type YearsLine } from "../parts/explain-place.ts";
import { drawn, explainWords, timeSaid, type Piece } from "../parts/explain-words.ts";
import { Explain, Explained, YearsLines, focusQuietly } from "../parts/Explain.tsx";
import { SureMark } from "../parts/Marks.tsx";
import { mapSureState, sourcesSaid } from "../parts/head-words.ts";
import { CopyNote } from "../parts/CopyNote.tsx";
import { Page } from "../parts/Page.tsx";
import { NAMED, rowFact, rowHolds, stripLanes, techsByWork, type RowHolds } from "../parts/row-holds.ts";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { State } from "../parts/State.tsx";
import { SURE, type SureState } from "../parts/states.ts";
import { Tabs } from "../parts/Tabs.tsx";
import {
  BAR_HEIGHT_PX,
  BAR_MIN_PX,
  OPEN_END_PX,
  centerFocusForYears,
  employerRows,
  employersNamed,
  trayLeft,
  findRowForOpenLink,
  focusForScale,
  isExcludedFact,
  isFreelanceName,
  layoutRowBars,
  parseEnd,
  parseWhen,
  timelineSummary,
  undatedJumpLabel,
  visibleAxisLabels,
  type EmployerRow,
  type EmployerRowsResult,
  type LaidBar,
  type TimelineScale,
} from "../parts/timeline-rows.ts";
import { Trays } from "../parts/Trays.tsx";
import { heldSays } from "../parts/Turns.tsx";
import { techRowKeys } from "../parts/tech-groups.ts";
import { spanToPiece, YearsOfUse, type OpenBarRequest, type SpansLoaded, type TechPage, type WorkPlace } from "../parts/YearsOfUse.tsx";
import { missing } from "../parts/missing.ts";
import { readRoute } from "../route.ts";

type Loaded =
  | { state: "loading" }
  | { state: "none" }
  | { state: "newer" }
  | { state: "failed"; why: string }
  | { state: "ready"; twin: Status; themes: Theme[]; did: FactRow[] };

const SCALES: Array<{ id: TimelineScale; label: string }> = [
  { id: "years", label: "Years" },
  { id: "months", label: "Months" },
  { id: "days", label: "Days" },
];
const DEPTH: Record<TimelineScale, number> = { years: 0, months: 1, days: 2 };
const SHOWN = 5;
const DID_KINDS = ["employer", "role", "project", "education", "certification"] as const;

// SVG ribbon measures for "What came up" aligned with the 264 px names column and 56 px right gutter.
const NAMES_PX = 264;
const GUT_PX = 56;
const CAME_ROW = 40;
const CAME_THICK = 18;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const yearOf = (iso: string) => iso.slice(0, 4);

const shortDate = (iso: string): string => {
  const w = parseWhen(iso);
  if (!w) return iso;
  const d = new Date(w.t);
  if (w.known === 1) return String(d.getUTCFullYear());
  if (w.known === 2) return `${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

const longDay = (iso: string): string => {
  const w = parseWhen(iso);
  if (!w) return iso;
  const d = new Date(w.t);
  if (w.known === 1) return String(d.getUTCFullYear());
  if (w.known === 2) return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/** A side whose date is held: the years say nothing of it, neither that it is there nor that there is none. */
const unsaid = (...facts: Array<FactRow | null | undefined>): { fromUnsaid?: true; toUnsaid?: true } => ({
  ...(facts.some((f) => f && !f.validFrom && f.presence?.start === "not_shown") ? { fromUnsaid: true as const } : {}),
  ...(facts.some((f) => f && !f.validTo && f.end !== "ongoing" && f.presence?.end === "not_shown") ? { toUnsaid: true as const } : {}),
});
const unsaidOfRow = (row: EmployerRow<FactRow>) => unsaid(row.employerFact, ...row.roles, ...row.projects);
/** Under an employer's name, in the chart and in the list. */
const rowYears = (row: EmployerRow<FactRow>) => timeSaid({ kind: "job", name: row.name, from: row.fromIso, to: row.toIso, ...unsaidOfRow(row) });
/** A role with no employer to name: what Record says of it. Where one is held the years say nothing, neither that it is there nor that there is none. */
const employerMissing = (fact: FactRow): string => {
  const seen = fact.presence?.employer ?? "none";
  return seen === "not_shown" ? "" : (missing(seen, "employer") ?? "");
};
const noEmployer = (row: EmployerRow<FactRow>) => (row.key.startsWith("solo:") && row.roles[0] ? employerMissing(row.roles[0]) : "");
const DIFFER_WORDS = "sources name different years";

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const sourceSays = (m: Moment) => (m.source.startsWith("sosia:recording/") ? "a recording" : m.source);
/** What can stand on the years: one without a dated moment has nothing to draw there. */
const ribbonFor = (theme: Theme) => theme.moments.some((m) => m.date !== null && parseWhen(m.date)) && theme.kind !== "role" && theme.kind !== "project" && theme.factKind !== "education" && theme.factKind !== "certification";

function factIdFromLink(link: string): number | null {
  const m = /^sosia:fact\/(\d+)$/.exec(link.trim());
  return m ? Number(m[1]) : null;
}

/** Distinct sources, the number its page and the Record give. */
const sourcesOf = (fact: FactRow): number => fact.sources ?? fact.evidence;
/** The number for the box. Where there is none to count and one is not shown or waits, "only your own word" would not be true: nothing is said. */
const counted = (fact: FactRow): { sources: number; quiet?: true } => {
  const sources = sourcesOf(fact), seen = fact.presence?.sources;
  return { sources, ...(!sources && seen && seen !== "none" ? { quiet: true as const } : {}) };
};

function factSureState(fact: FactRow | null | undefined): SureState {
  if (!fact) return "waiting";
  // The same mark as the head of its page. A server before `state` tells only whether the owner said yes.
  if (fact.state) return mapSureState(fact.state, Boolean(fact.takenIn), undefined, sourcesOf(fact));
  return fact.confirmed || fact.confirmation === "owner_confirmed" ? "yes" : "waiting";
}

// What is held beside a piece is told on its page only: a box that counted it would tell that it is there.
function rowToPiece(row: EmployerRow<FactRow>): Piece {
  // Work with no employer stands by itself, and says what it is.
  if (row.key.startsWith("solo:")) return factToPiece(row.datedItems[0] ?? row.roles[0] ?? row.projects[0]!, row);
  const basis = rowFact(row);
  return {
    kind: "job",
    name: row.name,
    freelance: row.free,
    from: row.fromIso,
    to: row.toIso,
    ...unsaidOfRow(row),
    roles: row.roles.length,
    projects: row.projects.length,
    state: row.differs ? "conflict" : factSureState(basis),
    ...(basis ? counted(basis) : { sources: 0 }),
    lines: row.roles.map((r) => ({
      state: factSureState(r),
      ...counted(r),
    })),
  };
}

/** How many sources say a job, in the words of its page's head. That one is held is told on the page only. */
function rowSources(row: EmployerRow<FactRow>): string {
  const fact = rowFact(row);
  const seen = fact?.presence?.sources;
  return fact ? sourcesSaid(sourcesOf(fact), seen === "not_shown" ? undefined : seen, factSureState(fact) === "yes") ?? "" : "";
}

function isPastCertification(fact: FactRow, nowMs: number): boolean {
  if (fact.kind !== "certification" || !fact.validTo) return false;
  const end = parseEnd(fact.validTo);
  return end !== null && end <= nowMs;
}

function factToPiece(fact: FactRow, row?: EmployerRow<FactRow>): Piece {
  // The bar of an employer is the employer, not a role at itself.
  if (fact.kind === "employer" && row) return rowToPiece(row);
  const endDisputed = row?.disputedEnds.has(fact.link) ?? false;
  const state = endDisputed ? "conflict" : factSureState(fact);
  const solo = Boolean(row?.key.startsWith("solo:"));
  const names = employersNamed(fact, row && !row.free && !solo ? row.name : null);
  const at = names.length ? names.join(" and ") : null;
  if (fact.kind === "certification") {
    return {
      kind: "certificate",
      name: fact.name,
      who: fact.certificate?.issuer ?? fact.employers[0] ?? null,
      at: fact.validFrom,
      past: fact.validTo,
      state,
      ...counted(fact),
    };
  }
  if (fact.kind === "education") {
    return {
      kind: "school",
      name: fact.name,
      who: fact.employers[0] ?? null,
      from: fact.validFrom,
      to: fact.validTo,
      at: fact.validFrom,
      state,
      ...counted(fact),
    };
  }
  const to = fact.end === "ongoing" ? "going" : fact.validTo ?? null;
  if (fact.kind === "project") {
    return { kind: "project", name: fact.name, job: at, from: fact.validFrom, to, ...unsaid(fact), endDisputed, state, ...counted(fact) };
  }
  // Without an employer a role is never "at <role>", and "freelance" only where it really is.
  const free = row ? row.free : fact.employers.length === 0 && isFreelanceName(fact.name);
  return {
    kind: "role",
    name: fact.name,
    who: free && names.length < 2 ? null : at,
    whoMissing: employerMissing(fact),
    freelance: free && names.length < 2,
    from: fact.validFrom,
    to,
    ...unsaid(fact),
    endDisputed,
    state,
    ...counted(fact),
  };
}

/** Where the server names employers by id, the ids are used: two of one name stay two. A held or denied one is not named. */
function withEmployerRefs(f: FactRow): FactRow & { employerLinks?: string[] } {
  if (!Array.isArray(f.employerRefs)) return f;
  return { ...f, employers: f.employerRefs.map((r) => r.name), employerLinks: f.employerRefs.map((r) => r.link) };
}

/** An employer's page says the years its row says, and work whose end is disputed says so there too. */
function asTheRowSays(opened: FactOpened, grouped: EmployerRowsResult<FactRow>): FactOpened {
  const row = opened.fact.kind === "employer" ? grouped.rows.find((r) => r.employerFact?.link === opened.fact.link) : undefined;
  const disputed = (link: string) => grouped.disputedEnds.has(link);
  return {
    ...opened,
    fact: {
      ...opened.fact,
      ...(row ? { from: row.fromIso, to: row.toIso, differs: row.differs } : {}),
      ...(disputed(opened.fact.link) ? { endDisputed: true } : {}),
    },
    groups: opened.groups.map((g) => ({ ...g, lines: g.lines.map((line) => (disputed(line.link) ? { ...line, endDisputed: true } : line)) })),
  };
}

function setPx(el: HTMLElement | SVGSVGElement | null, box: { left?: number; top?: number; width?: number; height?: number }): void {
  if (!el) return;
  if (box.left !== undefined) el.style.left = `${box.left.toFixed(1)}px`;
  if (box.top !== undefined) el.style.top = `${box.top.toFixed(1)}px`;
  if (box.width !== undefined) el.style.width = `${box.width.toFixed(1)}px`;
  if (box.height !== undefined) el.style.height = `${box.height.toFixed(1)}px`;
}

function setPct(el: HTMLElement | null, leftPct: number, widthPct?: number): void {
  if (!el) return;
  el.style.left = `${leftPct.toFixed(2)}%`;
  if (widthPct !== undefined) el.style.width = `${Math.max(0.6, widthPct).toFixed(2)}%`;
}

interface Period {
  label: string;
  start: number;
  end: number;
}
interface Window {
  label: string;
  periods: Period[];
  start: number;
  end: number;
  needs: 1 | 2 | 3;
}

function windowOf(scale: TimelineScale, focus: number, first: number, last: number): Window {
  const f = new Date(focus);
  if (scale === "years") {
    const periods: Period[] = [];
    for (let y = first; y <= last; y++) periods.push({ label: String(y), start: Date.UTC(y, 0, 1), end: Date.UTC(y + 1, 0, 1) });
    return { label: first === last ? String(first) : `${first} to ${last}`, periods, start: periods[0]!.start, end: periods.at(-1)!.end, needs: 1 };
  }
  const y = f.getUTCFullYear();
  if (scale === "months") {
    const periods = MONTHS.map((name, i) => ({ label: name.slice(0, 3), start: Date.UTC(y, i, 1), end: Date.UTC(y, i + 1, 1) }));
    return { label: String(y), periods, start: periods[0]!.start, end: periods.at(-1)!.end, needs: 2 };
  }
  const mo = f.getUTCMonth();
  const days = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const periods = Array.from({ length: days }, (_, i) => ({ label: String(i + 1), start: Date.UTC(y, mo, i + 1), end: Date.UTC(y, mo, i + 2) }));
  return { label: `${MONTHS[mo]} ${y}`, periods, start: periods[0]!.start, end: periods.at(-1)!.end, needs: 3 };
}

const periodName = (scale: TimelineScale, win: Window, i: number) =>
  scale === "years" ? win.periods[i]!.label : scale === "months" ? `${MONTHS[i]} ${win.label}` : `${win.periods[i]!.label} ${win.label}`;

function stepFocus(scale: TimelineScale, focus: number, by: number): number {
  const f = new Date(focus);
  return scale === "months" ? Date.UTC(f.getUTCFullYear() + by, f.getUTCMonth(), 1) : Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + by, 1);
}

/** `from`: the piece a followed page was reached from, so that its row is known after a reload. */
function buildTimelineHash(at: string | null, open: string | null, from: string | null = null): string {
  const params = new URLSearchParams();
  if (at) params.set("at", at);
  if (open) params.set("open", open);
  if (open && from && from !== open) params.set("from", from);
  const qs = params.toString();
  return qs ? `#/timeline?${qs}` : "#/timeline";
}

function useWide(): boolean {
  const query = "(min-width: 1100px)";
  const [wide, setWide] = useState(() => (typeof window.matchMedia === "function" ? window.matchMedia(query).matches : true));
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    setWide(mq.matches);
    const on = (e: MediaQueryListEvent) => {
      if (window.innerWidth > 0 && window.innerWidth < 100) return;
      setWide(e.matches);
    };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

interface Pick {
  theme: string;
  link: string;
}

interface OpenSource {
  link: string;
  id: string | null;
  about?: Piece;
  fromBar: boolean;
  suggestion?: number | null;
}

interface StackEntry {
  link: string;
  title?: string;
}

interface OpenedPageState {
  link: string;
  state: "opening" | "ready" | "failed";
  data?: FactOpened;
  error?: string;
}

/** Where the focus goes once what an action changed is on the screen: the page's title, or the button of a closed page. */
type WantFocus =
  | { kind: "title"; link: string; left?: string; first?: HTMLElement }
  | { kind: "button"; link: string; opener?: HTMLElement | null; triggerId?: string | null }
  | { kind: "row"; key: string | null };

function elementFor(want: WantFocus, state: OpenedPageState["state"] | undefined): HTMLElement | null {
  if (want.kind === "title") {
    const page = document.getElementById("tl-opened-page");
    // The page's own Back returns to the link it left by.
    const left = want.left && state === "ready" ? page?.querySelector<HTMLElement>(`[data-link="${CSS.escape(want.left)}"]`) : null;
    return left ?? page?.querySelector<HTMLElement>(".pg-title") ?? null;
  }
  const q = (selector: string) => document.querySelector<HTMLElement>(selector);
  const heading = () => q(".tl-sect-h[tabindex]") ?? q("h1");
  if (want.kind === "row") return (want.key ? q(`[data-row-key="${CSS.escape(want.key)}"] :is([data-explain^="emp:"], [data-explain^="skill:"])`) : null) ?? heading();
  if (want.opener?.isConnected) return want.opener;
  const link = CSS.escape(want.link);
  return (
    (want.triggerId ? q(`[data-explain="${CSS.escape(want.triggerId)}"]`) : null) ??
    q(`[data-explain="${CSS.escape(`work:${want.link}`)}"]`) ??
    q(`[data-employer="${link}"] [data-explain^="emp:"]`) ??
    q(`[data-works~="${link}"] [data-explain^="emp:"]`) ??
    q(`[data-explain="${CSS.escape(want.link.replace("sosia:fact/", "skill:"))}"]`) ??
    // A piece without a bar or a row, opened by its address: once its page is gone, the heading over the list.
    (q("#tl-opened-page") ? null : heading())
  );
}

/**
 * What the focus went to has to be seen, and the rows stay where they are: nothing moves while it is in view, and else
 * only as far as it must. The pressed row stands just above the title, so it stays in view with it. The page's own
 * scrolling (`Page.tsx`, used by the Record) would put the title at the top and the row out of sight.
 */
function bringIntoView(el: HTMLElement): void {
  const { top, bottom, height } = el.getBoundingClientRect();
  if (height === 0) return;
  const axis = document.querySelector(".tl-axis") ? 46 : 8;
  // A phone's bottom bar covers what stands under nine tenths; then there is room for the first lines as well.
  const by = top < axis ? top - axis : bottom > window.innerHeight * 0.9 ? Math.min(bottom - window.innerHeight * 0.7, top - axis) : 0;
  if (by) window.scrollBy({ top: by, behavior: "instant" as ScrollBehavior });
}

/** What a press opens, and the row it was pressed in. `from`: the job that names it, where the piece has no row of its own there. */
interface PageRequest {
  link: string;
  rowKey: string;
  triggerId: string;
  opener: HTMLElement | null;
  title?: string;
  from?: string;
}

/** A name in a job's row, and the same name in another job's are two buttons. */
const heldId = (rowKey: string, link: string) => `in:${rowKey}:${link}`;
/** The name of the open piece in the row its page stands under, for when nothing else tells where the focus goes. */
const nameOfOpen = (link: string): string | null => {
  const key = document.getElementById("tl-opened-page")?.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey;
  return key ? heldId(key, link) : null;
};

/** What was pressed to open the page of this entry of the browser's history. It is kept there, so that Back, Forward and a reload know it. */
const pressedHere = (): string | null => {
  const state: unknown = window.history.state;
  return state !== null && typeof state === "object" && "pressed" in state && typeof state.pressed === "string" ? state.pressed : null;
};

/** What was pressed, so that closing goes back to it. Which row holds the page is never kept: the address says. */
interface PageAnchor {
  link: string;
  triggerId: string | null;
  opener: HTMLElement | null;
}

export function Timeline({ at, open: openProp = null, onSessionEnded }: { at: string | null; open?: string | null; onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [spansLoaded, setSpansLoaded] = useState<SpansLoaded>({ state: "loading" });
  const [shown, setShown] = useState<string[]>([]);
  const [scale, setScale] = useState<TimelineScale>("years");
  const [zoom, setZoom] = useState<"" | "mo-closer" | "mo-further">("");
  const [focus, setFocus] = useState<number | null>(null);
  const [theme, setTheme] = useState<string | null>(null);
  const [picked, setPicked] = useState<Pick | null>(null);
  const [openSourceState, setOpenSourceState] = useState<OpenSource | null>(null);

  // Opened job/piece Page state (one Page at a time, directly under its employer row).
  const [pageStack, setPageStack] = useState<StackEntry[]>([]);
  const [pageAnchor, setPageAnchor] = useState<PageAnchor | null>(null);
  const [pageState, setPageState] = useState<OpenedPageState | null>(null);
  const [pageFocusLink, setPageFocusLink] = useState<string | null>(null);
  const [freshPageLink, setFreshPageLink] = useState<string | null>(null);
  const pendingScrollAnchor = useRef<{ rowKey: string; beforeTop: number } | null>(null);
  const openedCache = useRef<Map<string, FactOpened>>(new Map());
  const askedKeep = useRef<AskedKeep>(new Map());
  const [formsKeep] = useState(() => new FormsKeep());
  useFollow(() => formsKeep.moved());
  const pageReqSeq = useRef(0);
  /** The addresses this screen wrote whose change has not been heard yet, oldest first. */
  const written = useRef<string[]>([]);
  /** What was pressed for the page that is open now; after a Back the history tells only that of the entry it came to. */
  const pressed = useRef<string | null>(pressedHere());
  // The one place that moves the focus for the opened page: every open, close, Back and Forward says what it wants here.
  const wantFocus = useRef<WantFocus | null>(null);
  /** Whether a piece has a row by itself. One that has none keeps, in the address, the piece it was followed from. */
  const hasRow = useRef<(link: string) => boolean>(() => false);
  const openNow = useRef<string | null>(null);
  openNow.current = pageStack.at(-1)?.link ?? null;
  const route = readRoute(window.location.hash);
  const addressFrom = route.screen === "timeline" ? route.from ?? null : null;

  useEffect(() => {
    const want = wantFocus.current;
    if (!want || (want.kind === "title" && pageState?.link !== want.link)) return;
    const now = document.activeElement;
    if (want.kind === "title" && want.first && now && now !== want.first && now !== document.body) {
      // The owner went on while the page was opening: the focus stays where they put it.
      wantFocus.current = null;
      return;
    }
    const target = elementFor(want, pageState?.state);
    if (!target) return;
    if (document.activeElement !== target) focusQuietly(target);
    bringIntoView(target);
    // While the page is still opening its title is only the first stop.
    if (want.kind === "title" && pageState?.state === "opening") want.first = target;
    else wantFocus.current = null;
  });

  // Settle entry animation flag once opened so resizing the window never replays .mo-appear.
  useEffect(() => {
    if (!freshPageLink) return;
    const timer = window.setTimeout(() => setFreshPageLink(null), 350);
    return () => window.clearTimeout(timer);
  }, [freshPageLink]);

  const opener = useRef<HTMLElement | null>(null);
  const openerId = useRef<string | null>(null);
  const openerFallback = useRef<HTMLElement | null>(null);
  const openerInPage = useRef(false);
  /** The row the opened page stands under, for when the page is gone. */
  const pageRow = useRef<string | null>(null);
  const loadSeq = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      loadSeq.current += 1;
      pageReqSeq.current += 1;
    };
  }, []);

  const fetchSpans = useCallback(async (): Promise<SpansLoaded> => {
    try {
      const data = await get<SpansAnswer>("/api/spans");
      let hasPaper = false;
      if (data.rows.length === 0 && data.undrawn === 0 && data.held === 0) {
        try {
          const added = await get<ApiPage<{ kind: string }>>("/api/added", { limit: 20 });
          hasPaper = added.items.some((item) => item.kind === "document");
        } catch {
          hasPaper = false;
        }
      }
      return { state: "ready", data, hasPaper };
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded();
        return { state: "loading" };
      }
      return { state: "error" };
    }
  }, [onSessionEnded]);

  const tiedCheck = useCallback((spans: SpansLoaded) => {
    const links = new Set<string>();
    const names = new Set<string>();
    if (spans.state === "ready") {
      for (const row of spans.data.rows) {
        if (row.skill > 0) links.add(`sosia:fact/${row.skill}`);
        names.add(row.name.toLowerCase());
      }
    }
    return (t: Theme) => links.has(t.link) || names.has(t.name.toLowerCase());
  }, []);

  /** `quietly`: what is on the screen stays until the new one is there, also when that does not come. */
  const loadAll = useCallback(async (quietly = false) => {
    const seq = ++loadSeq.current;
    try {
      const { twin } = await getStatus();
      if (!mounted.current || loadSeq.current !== seq) return;
      if (!twin) return setLoaded({ state: "none" });
      const all = async (kind: string) => {
        const items: FactRow[] = [];
        let after: string | undefined;
        do {
          const page: ApiPage<FactRow> = await get<ApiPage<FactRow>>("/api/facts", { kind, limit: 200, after });
          items.push(...page.items);
          after = page.next ?? undefined;
        } while (after);
        return items;
      };
      const [rawThemes, spansRes, ...did] = await Promise.all([get<Theme[]>("/api/themes"), fetchSpans(), ...DID_KINDS.map(all)]);
      if (!mounted.current || loadSeq.current !== seq) return;
      const themes = rawThemes.filter((t) => t.answer !== "denied by the owner" && t.answer !== "withdrawn");
      const facts = did.flat().filter((f) => !isExcludedFact(f)).map(withEmployerRefs);
      const isTied = tiedCheck(spansRes);
      setSpansLoaded((was) => (quietly && spansRes.state !== "ready" && was.state === "ready" ? was : spansRes));
      setShown((current) => {
        const kept = current.filter((link) => {
          const found = themes.find((t) => t.link === link);
          return found ? ribbonFor(found) && !isTied(found) : false;
        });
        if (kept.length >= SHOWN) return kept;
        const more = themes
          .filter((t) => ribbonFor(t) && !isTied(t) && !kept.includes(t.link))
          .slice(0, SHOWN - kept.length)
          .map((t) => t.link);
        return [...kept, ...more];
      });
      setLoaded({ state: "ready", twin, themes, did: facts });
    } catch (error: unknown) {
      if (!mounted.current || loadSeq.current !== seq) return;
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      const show = (next: Loaded) => setLoaded((was) => (quietly && was.state === "ready" ? was : next));
      if (error instanceof ApiError && error.code === "newer_format") return show({ state: "newer" });
      if (error instanceof ApiError && error.code === "no_twin") return show({ state: "none" });
      show({ state: "failed", why: whyNotOpen(error) });
    }
  }, [fetchSpans, onSessionEnded, tiedCheck]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const retrySpans = useCallback(async (): Promise<boolean> => {
    const seq = ++loadSeq.current;
    const res = await fetchSpans();
    if (!mounted.current || loadSeq.current !== seq) return false;
    setSpansLoaded(res);
    if (res.state === "ready" && loaded.state === "ready") {
      const isTied = tiedCheck(res);
      setShown((current) => {
        const kept = current.filter((link) => {
          const found = loaded.themes.find((t) => t.link === link);
          return found ? !isTied(found) : false;
        });
        if (kept.length >= SHOWN) return kept;
        const more = loaded.themes
          .filter((t) => ribbonFor(t) && !isTied(t) && !kept.includes(t.link))
          .slice(0, SHOWN - kept.length)
          .map((t) => t.link);
        return [...kept, ...more];
      });
    }
    return res.state === "ready";
  }, [fetchSpans, loaded, tiedCheck]);

  const themes = loaded.state === "ready" ? loaded.themes : [];
  const isTied = useMemo(() => tiedCheck(spansLoaded), [spansLoaded, tiedCheck]);

  const writeHash = useCallback(
    (nextOpen: string | null, from: string | null = null, by: string | null = null) => {
      const next = buildTimelineHash(at, nextOpen, from);
      if (window.location.hash !== next) {
        written.current.push(next);
        window.location.hash = next;
        window.history.replaceState(by ? { pressed: by } : null, "");
        pressed.current = by;
      }
    },
    [at],
  );

  const loadOpenedPage = useCallback(
    async (link: string, force = false, onGone?: () => void, quietly = false) => {
      const seq = ++pageReqSeq.current;
      if (!force) {
        const cached = openedCache.current.get(link);
        if (cached) {
          setPageState({ link, state: "ready", data: cached });
          return;
        }
      }
      const factId = factIdFromLink(link);
      if (factId === null) {
        setPageState({ link, state: "failed", error: "Sosia could not find this piece on file. Nothing was changed." });
        return;
      }
      // After an answer on the page it stays as it is until the new one is there.
      if (!quietly) setPageState({ link, state: "opening" });
      try {
        const data = await getOpened(factId);
        if (!mounted.current || pageReqSeq.current !== seq) return;
        // An address of before a join opens the piece that stayed, in the same place and under its own address.
        const shown = data.fact.link;
        if (shown !== link) {
          const from = readRoute(window.location.hash);
          window.history.replaceState(window.history.state, "", buildTimelineHash(at, shown, from.screen === "timeline" ? from.from ?? null : null));
          if (wantFocus.current && wantFocus.current.kind !== "row" && wantFocus.current.link === link) wantFocus.current.link = shown;
          setFreshPageLink((was) => (was === link ? shown : was));
          setPageAnchor((prev) => (prev?.link === link ? { ...prev, link: shown } : prev));
          setPageStack((prev) => prev.map((entry) => (entry.link === link ? { link: shown } : entry)).filter((entry, i, all) => i === 0 || entry.link !== all[i - 1]!.link));
        }
        openedCache.current.set(shown, data);
        setPageState({ link: shown, state: "ready", data });
      } catch (error: unknown) {
        if (!mounted.current || pageReqSeq.current !== seq) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        if (onGone && error instanceof ApiError && error.status === 404) return onGone();
        if (quietly) return;
        const msg =
          error instanceof ApiError && error.status === 404
            ? "Sosia could not find this piece on file. Nothing was changed."
            : "Sosia could not open this page just now. Nothing was changed.";
        setPageState({ link, state: "failed", error: msg });
      }
    },
    [at, onSessionEnded],
  );

  // Sync from URL prop (`openProp` from App.tsx) and browser Back/Forward (`hashchange`).
  const syncFromOpenLink = useCallback(
    (targetLink: string | null, by: string | null = null) => {
      const was = openNow.current;
      wantFocus.current = targetLink ? { kind: "title", link: targetLink } : was ? { kind: "button", link: was, triggerId: by ?? nameOfOpen(was) } : null;
      if (!targetLink) {
        setPageStack([]);
        setPageAnchor(null);
        setPageState(null);
        setPageFocusLink(null);
        setFreshPageLink(null);
        return;
      }
      setFreshPageLink(targetLink);
      setPageStack((prev) => {
        const idx = prev.findIndex((e) => e.link === targetLink);
        if (idx >= 0) {
          const popped = prev[idx + 1];
          setPageFocusLink(popped?.link ?? null);
          // As the page's own Back: to the link it was left by. Going to the title would push that link under a phone's bar.
          if (popped) wantFocus.current = { kind: "title", link: targetLink, left: popped.link };
          return prev.slice(0, idx + 1);
        }
        setPageFocusLink(null);
        return [{ link: targetLink }];
      });
      void loadOpenedPage(targetLink);
    },
    [loadOpenedPage],
  );

  // Initial / prop-driven #/timeline?open=<link>
  useEffect(() => {
    const initial = openProp ?? (readRoute(window.location.hash).screen === "timeline" ? (readRoute(window.location.hash) as { open?: string | null }).open ?? null : null);
    if (!initial) return;
    if (pageStack.at(-1)?.link === initial) return;
    syncFromOpenLink(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openProp]);

  // Browser Back / Forward while on Timeline.
  useEffect(() => {
    const onHash = (event: HashChangeEvent) => {
      // The event's own address: by the time it is heard, a quick Back may have changed the window's.
      const heard = event.newURL ? new URL(event.newURL).hash : window.location.hash;
      if (written.current[0] === heard) {
        written.current.shift();
        return;
      }
      written.current = [];
      const route = readRoute(window.location.hash);
      if (route.screen !== "timeline") return;
      const by = pressed.current;
      pressed.current = pressedHere();
      syncFromOpenLink(route.open, by);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [syncFromOpenLink]);

  const openJobPage = useCallback(
    (req: PageRequest) => {
      const rowEl =
        req.opener?.closest<HTMLElement>("[data-row-key]") ??
        document.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(req.rowKey)}"]`);
      if (rowEl) {
        pendingScrollAnchor.current = { rowKey: req.rowKey, beforeTop: rowEl.getBoundingClientRect().top };
      }
      const currentTop = pageStack.at(-1)?.link;
      // A technology's page may stand open under a job it was followed from: a press on its own row brings it here.
      const elsewhere = !hasRow.current(req.link) && document.getElementById("tl-opened-page")?.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey !== req.rowKey;
      if (currentTop === req.link && !elsewhere) {
        // Pressing the already-open row/bar toggles it closed and restores focus.
        setPageStack([]);
        setPageAnchor(null);
        setPageState(null);
        setPageFocusLink(null);
        setFreshPageLink(null);
        wantFocus.current = { kind: "button", link: req.link, opener: req.opener, triggerId: req.triggerId };
        writeHash(null);
        return;
      }
      wantFocus.current = { kind: "title", link: req.link };
      setPageFocusLink(null);
      setFreshPageLink(req.link);
      setPageAnchor({ link: req.link, triggerId: req.triggerId, opener: req.opener });
      setPageStack([{ link: req.link, title: req.title }]);
      writeHash(req.link, req.from, req.triggerId);
      void loadOpenedPage(req.link);
    },
    [loadOpenedPage, pageStack, writeHash],
  );

  const followPageLink = useCallback(
    (nextLink: string) => {
      setPageFocusLink(null);
      setFreshPageLink(nextLink);
      setPageStack((prev) => {
        const top = prev.at(-1);
        const topTitle = pageState?.state === "ready" && pageState.data ? pageState.data.fact.name ?? undefined : top?.title;
        const updated = prev.length > 0 ? [...prev.slice(0, -1), { ...top!, title: topTitle }] : [];
        return [...updated, { link: nextLink }];
      });
      wantFocus.current = { kind: "title", link: nextLink };
      writeHash(nextLink, hasRow.current(nextLink) ? null : addressFrom ?? pageStack.at(-1)?.link ?? null);
      void loadOpenedPage(nextLink);
    },
    [addressFrom, loadOpenedPage, pageStack, pageState, writeHash],
  );

  const backPage = useCallback(() => {
    setPageStack((prev) => {
      if (prev.length <= 1) return prev;
      const popped = prev.at(-1)!;
      const next = prev.slice(0, -1);
      const target = next.at(-1)!;
      setPageFocusLink(popped.link);
      setFreshPageLink(target.link);
      wantFocus.current = { kind: "title", link: target.link, left: popped.link };
      writeHash(target.link, hasRow.current(target.link) ? null : addressFrom ?? prev[0]!.link);
      void loadOpenedPage(target.link);
      return next;
    });
  }, [addressFrom, loadOpenedPage, writeHash]);

  /** `to`: what was pressed, where that is not the page's own Close. */
  const closePage = useCallback((to?: HTMLElement | null) => {
    const link = pageStack[0]?.link ?? "";
    const anchor = pageAnchor?.link === link ? pageAnchor : null;
    wantFocus.current = link ? { kind: "button", link, opener: to ?? anchor?.opener, triggerId: anchor?.triggerId ?? pressed.current ?? nameOfOpen(link) } : null;
    askedKeep.current.clear();
    formsKeep.clear();
    setPageStack([]);
    setPageAnchor(null);
    setPageState(null);
    setPageFocusLink(null);
    setFreshPageLink(null);
    writeHash(null);
  }, [formsKeep, pageAnchor, pageStack, writeHash]);

  /** A paper was held, let go or forgotten: nothing that was read before it may stand or come back, no name of a page to go back to either. */
  const changed = useCallback(() => {
    askedKeep.current.clear();
    formsKeep.clear();
    openedCache.current.clear();
    pageReqSeq.current += 1; // What is still being read was asked before the change.
    void loadAll();
    const top = openNow.current;
    if (!top) return;
    pageRow.current = document.getElementById("tl-opened-page")?.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey ?? pageRow.current;
    setPageStack([{ link: top }]);
    setPageFocusLink(null);
    void loadOpenedPage(top, true, () => {
      // The panel over it keeps the focus while it is open; closing it comes to the same place.
      if (!document.querySelector(".source")) wantFocus.current = { kind: "row", key: pageRow.current };
      setPageStack([]);
      setPageAnchor(null);
      setPageState(null);
      setPageFocusLink(null);
      setFreshPageLink(null);
      writeHash(null);
    });
  }, [formsKeep, loadAll, loadOpenedPage, writeHash]);

  const onAnswered = useCallback(() => {
    openedCache.current.clear();
    void loadAll();
    const top = openNow.current;
    if (top) void loadOpenedPage(top, true, undefined, true);
  }, [loadAll, loadOpenedPage]);

  // The records changed hands: the open page stays, with its forms and what is typed in them, and says what is true now.
  useFollow(() => {
    openedCache.current.clear();
    void loadAll(true);
    const top = openNow.current;
    if (top) void loadOpenedPage(top, true, undefined, true);
  }, loaded.state === "failed" || spansLoaded.state === "error" || pageState?.state === "failed");

  /** The open piece was joined into another: that one stands in its place, also on the way back. Its receipt takes the focus. */
  const onReplaced = useCallback(
    (from: string, to: string) => {
      if (!mounted.current) return;
      openedCache.current.clear();
      // The owner went on to another page while it was joined: that page stays, and only the way back leads to the kept one.
      if (openNow.current !== from) {
        setPageStack((prev) => prev.map((entry) => (entry.link === from ? { link: to } : entry)));
        return onAnswered();
      }
      wantFocus.current = null;
      setPageFocusLink(null);
      setPageAnchor((prev) => (prev?.link === from ? { ...prev, link: to } : prev));
      setPageStack((prev) => prev.map((entry) => (entry.link === from ? { link: to } : entry)).filter((entry, i, all) => i === 0 || entry.link !== all[i - 1]!.link));
      writeHash(to);
      void loadAll();
      void loadOpenedPage(to, true);
    },
    [loadAll, loadOpenedPage, onAnswered, writeHash],
  );

  const retryPage = useCallback(() => {
    const top = pageStack.at(-1)?.link;
    if (!top) return;
    wantFocus.current = { kind: "title", link: top };
    void loadOpenedPage(top, true);
  }, [loadOpenedPage, pageStack]);

  // A claim's link (?at=<link>): pick its moment, and show its theme if it was not among the five.
  useEffect(() => {
    if (!at || loaded.state !== "ready") return;
    const owner = loaded.themes.find((t) => t.moments.some((m) => m.link === at));
    if (!owner) return;
    setShown((list) => (list.includes(owner.link) ? list : [...list, owner.link]));
    setTheme(owner.link);
    setPicked({ theme: owner.link, link: at });
    const date = owner.moments.find((m) => m.link === at)?.date;
    if (date) {
      const parsed = parseWhen(date);
      if (parsed) setFocus(parsed.t);
    }
  }, [at, loaded]);

  const pick = useCallback((p: Pick, date: string | null) => {
    setPicked(p);
    setTheme(p.theme);
    if (date) {
      const parsed = parseWhen(date);
      if (parsed) setFocus(parsed.t);
    }
  }, []);

  const rescale = useCallback(
    (next: TimelineScale, currentFocus: number) => {
      const nextFocus = focusForScale(scale, next, currentFocus);
      if (nextFocus === null) return; // Re-pressing the active scale changes nothing.
      setFocus(nextFocus);
      setZoom(DEPTH[next] > DEPTH[scale] ? "mo-closer" : "mo-further");
      setScale(next);
    },
    [scale],
  );

  const closeSource = useCallback(() => {
    setOpenSourceState(null);
    const el = opener.current?.isConnected
      ? opener.current
      : openerId.current
        ? document.querySelector<HTMLElement>(`[data-explain="${CSS.escape(openerId.current)}"]`)
        : openerFallback.current?.isConnected
          ? openerFallback.current
          : null;
    if (el) focusQuietly(el);
    else if (openerInPage.current) {
      // The page was read again or closed: to its title, or to the row it stood under. The effect does it once that is drawn.
      const top = openNow.current;
      wantFocus.current = top ? { kind: "title", link: top } : { kind: "row", key: pageRow.current };
    } else if (openerId.current) focusQuietly(document.getElementById("yu-h"));
    else if (openerFallback.current) focusQuietly(document.getElementById("off-h") ?? document.getElementById("yu-h"));
    opener.current = null;
    openerId.current = null;
    openerFallback.current = null;
  }, []);

  const closeBar = useCallback((returnTo?: HTMLElement | null) => {
    setOpenSourceState(null);
    opener.current = null;
    openerId.current = null;
    openerFallback.current = null;
    if (returnTo?.isConnected) returnTo.focus();
  }, []);

  const openSource = useCallback((link: string, from: HTMLElement) => {
    opener.current = from;
    openerId.current = null;
    openerInPage.current = from.closest("#tl-opened-page") !== null;
    const trayPanel = from.closest<HTMLElement>("[id^='tray-']");
    openerFallback.current =
      trayPanel?.previousElementSibling?.querySelector<HTMLElement>("button") ??
      (from.closest(".off") ? document.getElementById("off-h") : null);
    setOpenSourceState({ link, id: null, fromBar: false });
  }, []);

  const openBar = useCallback((req: OpenBarRequest) => {
    opener.current = req.opener;
    openerId.current = req.id;
    openerInPage.current = false;
    openerFallback.current = null;
    setOpenSourceState({ link: req.link, id: req.id, about: req.about, fromBar: req.fromBar, suggestion: req.suggestion });
  }, []);

  const mirror = useCopy(loaded.state === "ready" && loaded.twin.mode === "mirror");

  return (
    <>
      <h1 tabIndex={-1}>Your life, and what keeps coming back</h1>
      {loaded.state === "loading" && <p role="status">Opening your twin…</p>}
      {loaded.state === "none" && <State kind="no_twin" />}
      {loaded.state === "newer" && <State kind="newer_format" />}
      {loaded.state === "failed" && (
        <div className="tl-error mo-appear" role="alert">
          <p>{loaded.why}</p>
          {!/nothing was changed/i.test(loaded.why) && <p>Nothing was changed.</p>}
          <p>
            <button type="button" className="btn mo-press" onClick={() => void loadAll()}>
              Try again
            </button>
          </p>
        </div>
      )}
      {loaded.state === "ready" && (
        <div className="timeline mo-appear">
          {mirror && <CopyNote />}
          <Drawn
            themes={themes}
            did={loaded.did}
            spansLoaded={spansLoaded}
            isTied={isTied}
            mirror={mirror}
            openId={openSourceState?.id ?? null}
            openLink={openSourceState?.link ?? null}
            pageStack={pageStack}
            addressFrom={addressFrom}
            hasRow={hasRow}
            pageState={pageState}
            pageFocusLink={pageFocusLink}
            freshPageLink={freshPageLink}
            onPageEntryDone={() => setFreshPageLink(null)}
            pendingScrollAnchor={pendingScrollAnchor}
            onOpenJobPage={openJobPage}
            onFollowPage={followPageLink}
            onBackPage={backPage}
            onClosePage={closePage}
            onRetryPage={retryPage}
            onAnswered={onAnswered}
            askedKeep={askedKeep.current}
            formsKeep={formsKeep}
            onReplaced={onReplaced}
            shown={shown}
            scale={scale}
            zoom={zoom}
            focus={focus}
            theme={theme}
            picked={picked}
            onScale={rescale}
            onFocus={setFocus}
            onTheme={setTheme}
            onPick={pick}
            onShow={(link) => setShown((list) => (list.includes(link) ? list : [...list, link]))}
            onOpen={openSource}
            onOpenBar={openBar}
            onCloseBar={closeBar}
            onRetrySpans={retrySpans}
            onSessionEnded={onSessionEnded}
          />
        </div>
      )}
      {openSourceState && (
        <SourcePanel
          link={openSourceState.link}
          about={openSourceState.about}
          canAnswer={openSourceState.about ? !mirror : undefined}
          fromBar={openSourceState.fromBar}
          suggestion={openSourceState.suggestion}
          mirror={mirror}
          onChanged={changed}
          onForgotten={changed}
          onClose={closeSource}
          onSessionEnded={onSessionEnded}
        />
      )}
    </>
  );
}

interface DrawnProps {
  themes: Theme[];
  did: FactRow[];
  spansLoaded: SpansLoaded;
  isTied: (t: Theme) => boolean;
  mirror: boolean;
  openId: string | null;
  openLink: string | null;
  pageStack: StackEntry[];
  addressFrom: string | null;
  hasRow: React.MutableRefObject<(link: string) => boolean>;
  pageState: OpenedPageState | null;
  pageFocusLink: string | null;
  freshPageLink: string | null;
  onPageEntryDone: () => void;
  pendingScrollAnchor: React.MutableRefObject<{ rowKey: string; beforeTop: number } | null>;
  onOpenJobPage: (req: PageRequest) => void;
  onFollowPage: (link: string) => void;
  onBackPage: () => void;
  onClosePage: (to?: HTMLElement | null) => void;
  onRetryPage: () => void;
  onAnswered: () => void;
  askedKeep: AskedKeep;
  formsKeep: FormsKeep;
  onReplaced: (from: string, to: string) => void;
  shown: string[];
  scale: TimelineScale;
  zoom: "" | "mo-closer" | "mo-further";
  focus: number | null;
  theme: string | null;
  picked: Pick | null;
  onScale: (scale: TimelineScale, currentFocus: number) => void;
  onFocus: (t: number) => void;
  onTheme: (link: string) => void;
  onPick: (p: Pick, date: string | null) => void;
  onShow: (link: string) => void;
  onOpen: (link: string, from: HTMLElement) => void;
  onOpenBar: (req: OpenBarRequest) => void;
  onCloseBar: (returnTo?: HTMLElement | null) => void;
  onRetrySpans: () => Promise<boolean>;
  onSessionEnded: () => void;
}

function Drawn(props: DrawnProps) {
  const {
    themes,
    did,
    spansLoaded,
    isTied,
    mirror,
    openId,
    openLink,
    pageStack,
    addressFrom,
    hasRow,
    pageState,
    pageFocusLink,
    freshPageLink,
    onPageEntryDone,
    pendingScrollAnchor,
    onOpenJobPage,
    onFollowPage,
    onBackPage,
    onClosePage,
    onRetryPage,
    onAnswered,
    askedKeep,
    formsKeep,
    onReplaced,
    shown,
    scale,
    zoom,
    focus,
    theme,
    picked,
    onScale,
    onFocus,
    onTheme,
    onPick,
    onShow,
    onOpen,
    onOpenBar,
    onCloseBar,
    onRetrySpans,
    onSessionEnded,
  } = props;

  const [trayRequest, setTrayRequest] = useState<{ id: "work"; seq: number; only: string[]; what: string } | null>(null);
  const ribbons = useMemo(() => shown.map((link) => themes.find((t) => t.link === link)).filter((t): t is Theme => t !== undefined && ribbonFor(t)), [shown, themes]);
  const repoLinks = useMemo(
    () => new Set(spansLoaded.state === "ready" ? (spansLoaded.data.trays?.projectsFromRepositories ?? []).map((r) => r.link) : []),
    [spansLoaded],
  );

  const visibleDid = useMemo(() => did.filter((f) => !isExcludedFact(f)), [did]);
  const grouped: EmployerRowsResult<FactRow> = useMemo(() => employerRows(visibleDid, { excludeLinks: repoLinks }), [visibleDid, repoLinks]);
  const datedRows = useMemo(() => grouped.rows.filter((r) => r.datedItems.length > 0), [grouped.rows]);

  // Years span from the earliest dated thing to the latest (plus today if anything is ongoing).
  const nowMs = useMemo(() => Date.now(), []);
  const nowYear = useMemo(() => new Date(nowMs).getUTCFullYear(), [nowMs]);

  const span = useMemo(() => {
    const years: number[] = [];
    for (const row of datedRows) {
      for (const item of row.datedItems) {
        const s = parseWhen(item.validFrom);
        if (s) years.push(new Date(s.t).getUTCFullYear());
        if (item.end === "ongoing") years.push(nowYear);
        else if (item.validTo) {
          const e = parseEnd(item.validTo);
          if (e) years.push(new Date(e - 1).getUTCFullYear());
        }
      }
    }
    for (const item of grouped.learned) {
      const s = parseWhen(item.validFrom);
      if (s) years.push(new Date(s.t).getUTCFullYear());
      if (item.kind === "education" && item.validTo) {
        const e = parseEnd(item.validTo);
        if (e) years.push(new Date(e - 1).getUTCFullYear());
      }
    }
    for (const t of themes) for (const m of t.moments) if (m.date) years.push(Number(yearOf(m.date)));
    if (spansLoaded.state === "ready") {
      for (const row of spansLoaded.data.rows) {
        for (const s of row.spans) {
          if (s.from) years.push(Number(yearOf(s.from)));
          if (s.end === "ongoing") years.push(nowYear);
          else if (s.to && s.end === "known") years.push(Number(yearOf(s.to)));
        }
      }
    }
    return years.length ? { first: Math.min(...years), last: Math.max(...years) } : null;
  }, [datedRows, grouped.learned, themes, spansLoaded, nowYear]);

  const defaultFocus = useMemo(() => (span ? centerFocusForYears(span.first, span.last) : 0), [span]);
  const effectiveFocus = focus ?? defaultFocus;
  const fullWin = useMemo(() => (span ? windowOf("years", defaultFocus, span.first, span.last) : null), [defaultFocus, span]);
  const workKinds = useMemo(() => new Map(visibleDid.map((f) => [f.link, f.kind])), [visibleDid]);
  const workPlaces = useMemo(() => {
    const map = new Map<string, WorkPlace>();
    for (const f of visibleDid) {
      if (f.kind === "employer") {
        const free = isFreelanceName(f.name);
        map.set(f.link, { kind: f.kind, employer: free ? null : f.name, freelance: free });
      } else {
        const names = employersNamed(f);
        const emp = names.length ? names.join(" and ") : null;
        const free = Boolean(emp && isFreelanceName(emp)) || (!emp && isFreelanceName(f.name));
        map.set(f.link, { kind: f.kind, employer: free ? null : emp, freelance: free });
      }
    }
    return map;
  }, [visibleDid]);

  // Resolve which row hosts the opened Page (for both clicks and direct #/timeline?open=<link> loads).
  const activePageLink = pageStack.at(-1)?.link ?? null;
  hasRow.current = (link) => findRowForOpenLink(grouped, link) !== null;

  /** Each technology that has a row under "What you worked with", by its link. */
  const techRows = useMemo(
    () => techRowKeys(spansLoaded.state === "ready" ? spansLoaded.data.rows : []),
    [spansLoaded],
  );
  // The one way a row is found, for a press, Back, Forward and a direct address alike: the opened
  // piece's own row, else that of the page it was followed from.
  const resolvedPageRowKey = useMemo(() => {
    if (!activePageLink) return null;
    const data = pageState?.link === activePageLink ? pageState.data : undefined;
    const aJob = data?.fact.kind === "employer" || data?.fact.kind === "role";
    const own = findRowForOpenLink(grouped, activePageLink, aJob ? data.groups : undefined);
    if (own) return own;
    const before = [...pageStack.map(({ link }) => link).reverse(), ...(addressFrom ? [addressFrom] : [])];
    for (const link of before) {
      const row = findRowForOpenLink(grouped, link);
      if (row) return row;
    }
    // Under no job: the row of the technology itself, or of the one it was followed from.
    for (const link of before) if (techRows.has(link)) return techRows.get(link)!;
    return data ? findRowForOpenLink(grouped, activePageLink, data.groups) : null;
  }, [activePageLink, addressFrom, grouped, pageStack, pageState, techRows]);

  const holds = useMemo(() => {
    const byWork = techsByWork(spansLoaded.state === "ready" ? spansLoaded.data.rows : []);
    return new Map(datedRows.map((row) => [row.key, rowHolds(row, byWork)]));
  }, [datedRows, spansLoaded]);

  const summary = useMemo(() => timelineSummary(grouped, span), [grouped, span]);
  // The tray of work without dates holds what the chart does not show, and nothing it does.
  const trayed = useMemo<SpansLoaded>(() => {
    if (spansLoaded.state !== "ready" || !spansLoaded.data.trays) return spansLoaded;
    const trays = spansLoaded.data.trays;
    return { ...spansLoaded, data: { ...spansLoaded.data, trays: { ...trays, undated: trayLeft(trays.undated ?? [], grouped.placed) } } };
  }, [grouped.placed, spansLoaded]);
  // Jobs and certificates without a date, each counted by its own name.
  const jumps = useMemo(() => {
    const undated = trayed.state === "ready" ? trayed.data.trays?.undated ?? [] : [];
    return [["role", "project"], ["certification"]].flatMap((kinds) => {
      const items = [...new Map(undated.filter((item) => kinds.includes(item.kind)).map((item) => [item.link, item])).values()];
      const label = undatedJumpLabel(items);
      return label ? [{ label, only: items.map((item) => item.link) }] : [];
    });
  }, [trayed]);

  const backEntry = pageStack.length > 1 ? pageStack.at(-2) : undefined;
  const backLabel = backEntry?.title ? `Back to ${backEntry.title}` : "Back";

  const renderOpenedPage = (narrow: boolean, headingLevel: 2 | 3 | 4 = 4) => {
    if (!activePageLink || !pageState) return null;
    const opened = pageState.data ? asTheRowSays(pageState.data, grouped) : null;
    return (
      <Page
        id="tl-opened-page"
        opened={opened}
        state={pageState.state}
        errorMessage={pageState.error}
        headTitle={pageStack.at(-1)?.title}
        headingLevel={headingLevel}
        narrow={narrow}
        mirror={mirror}
        canAnswer={!mirror}
        animate={freshPageLink === activePageLink}
        onEntryDone={onPageEntryDone}
        focusLink={pageFocusLink}
        focusByParent
        backLabel={backLabel}
        onBack={pageStack.length > 1 ? onBackPage : undefined}
        onClose={() => onClosePage()}
        onOpen={onFollowPage}
        onRetry={onRetryPage}
        onOpenSource={onOpen}
        onAnswered={onAnswered}
        askedKeep={askedKeep}
        formsKeep={formsKeep}
        onReplaced={onReplaced}
        onSessionEnded={onSessionEnded}
      />
    );
  };

  const techPage: TechPage = {
    link: activePageLink,
    rowKey: resolvedPageRowKey,
    render: (level) => renderOpenedPage(false, level),
    onOpen: onOpenJobPage,
    onClose: onClosePage,
  };

  return (
    <>
      <p className="tl-say">
        {summary}
        {jumps.map(({ label, only }) => (
          <Fragment key={label}>
            {" "}
            <button type="button" className="tl-jump mo-press" onClick={() => setTrayRequest((last) => ({ id: "work", seq: (last?.seq ?? 0) + 1, only, what: label }))}>
              {label}
            </button>
            .
          </Fragment>
        ))}
      </p>
      {span && fullWin ? (
        <Chart
          grouped={grouped}
          datedRows={datedRows}
          holds={holds}
          techRows={techRows}
          ribbons={ribbons}
          workKinds={workKinds}
          workPlaces={workPlaces}
          spansLoaded={spansLoaded}
          mirror={mirror}
          openId={openId}
          activePageLink={activePageLink}
          resolvedPageRowKey={resolvedPageRowKey}
          pendingScrollAnchor={pendingScrollAnchor}
          renderOpenedPage={renderOpenedPage}
          onOpenJobPage={onOpenJobPage}
          onClosePage={onClosePage}
          win={windowOf(scale, effectiveFocus, span.first, span.last)}
          fullWin={fullWin}
          scale={scale}
          zoom={zoom}
          nowMs={nowMs}
          theme={theme}
          picked={picked}
          onScale={(next) => onScale(next, effectiveFocus)}
          onStep={(by) => onFocus(stepFocus(scale, effectiveFocus, by))}
          onTheme={onTheme}
          onPick={onPick}
          onOpenBar={onOpenBar}
          onCloseBar={onCloseBar}
          onRetrySpans={onRetrySpans}
          onSessionEnded={onSessionEnded}
        />
      ) : (
        <>
          {activePageLink && pageState && !resolvedPageRowKey?.startsWith("skill:") && <div className="tl-page-solo">{renderOpenedPage(false, 2)}</div>}
          <YearsOfUse
            loaded={spansLoaded}
            workKinds={workKinds}
            workPlaces={workPlaces}
            mode="list"
            win={null}
            mirror={mirror}
            openId={openId}
            onOpen={onOpenBar}
            onCloseOpen={onCloseBar}
            page={techPage}
            onRetry={onRetrySpans}
            onSessionEnded={onSessionEnded}
          />
        </>
      )}
      {(ribbons.length > 0 || picked) && (
        <div className="tl-below">
          <MomentWords themes={themes} picked={picked} onOpen={onOpen} onSessionEnded={onSessionEnded} />
          <ThemeAbout theme={themes.find((t) => t.link === theme) ?? null} />
        </div>
      )}
      <AddTheme themes={themes} shown={shown} isTied={isTied} onShow={onShow} />
      <Trays
        loaded={trayed}
        mirror={mirror}
        openLink={openLink}
        openTrayRequest={trayRequest}
        onOpen={onOpen}
        onRetry={onRetrySpans}
      />
    </>
  );
}

interface ChartProps {
  grouped: EmployerRowsResult<FactRow>;
  datedRows: EmployerRow<FactRow>[];
  holds: ReadonlyMap<string, RowHolds>;
  techRows: ReadonlyMap<string, string>;
  ribbons: Theme[];
  workKinds: ReadonlyMap<string, FactRow["kind"]>;
  workPlaces: ReadonlyMap<string, WorkPlace>;
  spansLoaded: SpansLoaded;
  mirror: boolean;
  openId: string | null;
  activePageLink: string | null;
  resolvedPageRowKey: string | null;
  pendingScrollAnchor: React.MutableRefObject<{ rowKey: string; beforeTop: number } | null>;
  renderOpenedPage: (narrow: boolean, headingLevel?: 2 | 3 | 4) => React.ReactNode;
  onOpenJobPage: (req: PageRequest) => void;
  win: Window;
  fullWin: Window;
  scale: TimelineScale;
  zoom: "" | "mo-closer" | "mo-further";
  nowMs: number;
  theme: string | null;
  picked: Pick | null;
  onScale: (scale: TimelineScale) => void;
  onStep: (by: number) => void;
  onTheme: (link: string) => void;
  onPick: (p: Pick, date: string | null) => void;
  onClosePage: (to?: HTMLElement | null) => void;
  onOpenBar: (req: OpenBarRequest) => void;
  onCloseBar: (returnTo?: HTMLElement | null) => void;
  onRetrySpans: () => Promise<boolean>;
  onSessionEnded: () => void;
}

function BarOngoingTip({ from, to, offset, high }: { from: number; to: number; offset: number; high: number }) {
  const w = Math.max(18, to - from);
  const p = (w - 11).toFixed(1);
  const q = (w - 1).toFixed(1);
  return (
    <svg
      className="tl-bar-tip"
      width={w.toFixed(1)}
      height={high}
      viewBox={`0 0 ${w.toFixed(1)} ${high}`}
      aria-hidden="true"
      focusable="false"
      ref={(el) => setPx(el, { left: from - offset })}
    >
      <path d={`M4 .75H${p}L${q} ${high / 2}L${p} ${high - 0.75}H4Q.75 ${high - 0.75} .75 ${high - 4}V4Q.75 .75 4 .75Z`} />
    </svg>
  );
}

function Chart(props: ChartProps) {
  const {
    grouped,
    datedRows,
    holds,
    techRows,
    ribbons,
    workKinds,
    workPlaces,
    spansLoaded,
    mirror,
    openId,
    activePageLink,
    resolvedPageRowKey,
    pendingScrollAnchor,
    renderOpenedPage,
    onOpenJobPage,
    win,
    fullWin,
    scale,
    zoom,
    nowMs,
    theme,
    picked,
    onScale,
    onStep,
    onTheme,
    onPick,
    onClosePage,
    onOpenBar,
    onCloseBar,
    onRetrySpans,
    onSessionEnded,
  } = props;

  const wide = useWide();
  const [chosen, setChosen] = useState<"chart" | "list">("chart");
  // Under 1100 px, list is what there is — no chart toggle and no hover box.
  const view: "chart" | "list" = wide ? chosen : "list";

  const surfaceRef = useRef<HTMLDivElement>(null);
  const axisRef = useRef<HTMLDivElement>(null);
  const plotSampleRef = useRef<HTMLDivElement>(null);
  const stretch = useRef<SVGGElement>(null);
  const svg = useRef<SVGSVGElement>(null);

  const [plotWidth, setPlotWidth] = useState(820);
  // Known from the first drawing on: what is opened by its address is brought into view before a second one.
  const [rem, setRem] = useState(() => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
  const barHigh = barHighPx(rem);
  const names = useMemo(
    () => new Map(datedRows.map((row) => [row.key, namesHeld(row, holds.get(row.key), workKinds, workPlaces, wide && view === "chart" ? "chart" : "list")])),
    [datedRows, holds, workKinds, workPlaces, wide, view],
  );
  // The same function for as long as the chart stands: an opening draws again only the row it is in.
  const openJob = useRef(onOpenJobPage);
  openJob.current = onOpenJobPage;
  const openHeld = useCallback((req: PageRequest) => openJob.current(req), []);
  const yuPiecesRef = useRef<ReadonlyMap<string, { piece: Piece; via?: string; work?: number; viaName?: string }>>(new Map());
  const handleYuPiecesChange = useCallback(
    (map: ReadonlyMap<string, { piece: Piece; via?: string; work?: number; viaName?: string }>) => {
      yuPiecesRef.current = map;
    },
    [],
  );

  // Preserve viewport position of the pressed row when closing a tall Page above it (blocker 3).
  // Runs BEFORE computeYearsLines so years-from measures the post-scroll coordinates.
  useLayoutEffect(() => {
    const anchor = pendingScrollAnchor.current;
    if (!anchor) return;
    pendingScrollAnchor.current = null;
    const rowEl = document.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(anchor.rowKey)}"]`);
    if (!rowEl) return;
    const delta = rowEl.getBoundingClientRect().top - anchor.beforeTop;
    if (Math.abs(delta) > 0.5 && typeof window.scrollBy === "function") {
      window.scrollBy({ top: delta, behavior: "instant" as ScrollBehavior });
    }
  }, [activePageLink, resolvedPageRowKey, pendingScrollAnchor]);

  // Measure plot width & root font size for exact bar alignment and 200% text stacking.
  useLayoutEffect(() => {
    const measure = () => {
      const fs = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setRem(fs);
      const sample = plotSampleRef.current ?? surfaceRef.current?.querySelector<HTMLElement>(".tl-plot-measure");
      if (sample && sample.clientWidth > 0) {
        setPlotWidth(sample.clientWidth);
      } else if (surfaceRef.current && surfaceRef.current.clientWidth > 0) {
        setPlotWidth(Math.max(240, surfaceRef.current.clientWidth - NAMES_PX - GUT_PX));
      }
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro && surfaceRef.current) ro.observe(surfaceRef.current);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [view, datedRows.length, grouped.learned.length]);

  const spanMs = Math.max(1, win.end - win.start);
  const cameLeft = NAMES_PX;
  const cameRight = cameLeft + plotWidth;
  const cameWidth = cameRight + GUT_PX;
  const xSvg = (t: number) => cameLeft + ((Math.min(Math.max(t, win.start), win.end) - win.start) / spanMs) * plotWidth;
  const inWin = (t: number) => t >= win.start && t < win.end;

  // Shared bar text, placement ("in" | "beside" | "below"), and horizontal footprint calculator
  // so lane packing, lane heights, and bar rendering agree to the pixel.
  const barTextLayout = useCallback(
    (
      item: FactRow,
      geom: { aPx: number; bPx: number; isPoint: boolean; isOpenEnd: boolean; isOngoing: boolean; isYearOnlySpan: boolean; firmPx: number; hardPx: number },
      row?: EmployerRow<FactRow>,
    ) => {
      const piece = factToPiece(item, row);
      const barState = drawn(piece, "chart") ?? "waiting";
      const hasMark = Boolean(SURE[barState].shape);
      const visualWidth = geom.bPx - geom.aPx;
      // A name stands in one piece of the bar: the edge of a dashed end never runs through it.
      const firm = geom.hardPx > geom.firmPx;
      const inLeft = firm ? geom.firmPx - geom.aPx : 0;
      const inWidth = (firm ? geom.hardPx - geom.firmPx : visualWidth) - (geom.isOngoing ? 10 : 0);
      const isSoloDup = Boolean(row && row.key.startsWith("solo:") && row.name === item.name);
      // School and a certificate say whose they are, as drawn.
      const who = !row && (piece.kind === "certificate" || piece.kind === "school") ? piece.who : null;
      const nameText = isSoloDup ? "" : who ? `${item.name}, ${who}` : item.name;
      // A lone role's years stand under the employer: its name inside the bar needs none.
      const lone = Boolean(row && row.datedItems.length === 1);
      const isPastCert = isPastCertification(item, nowMs);
      let extraText = "";
      if (geom.isOpenEnd) {
        extraText = piece.toUnsaid ? timeSaid(piece) : "end not on file";
      } else if (geom.isPoint) {
        const whenPart = item.validFrom ? shortDate(item.validFrom) : "";
        extraText = isPastCert && item.validTo ? `${whenPart}, ran out ${shortDate(item.validTo)}` : whenPart;
      } else {
        extraText = timeSaid(piece);
      }
      // A lone role has the years its employer shows beside it. They are not said twice.
      if (lone && !geom.isOpenEnd && row && nameText && extraText === rowYears(row)) extraText = "";

      const markPx = hasMark ? 20 : 0;
      const namePx = nameText ? nameText.length * (rem * 0.49) + markPx + 16 : markPx;
      const extraPx = extraText ? extraText.length * (rem * 0.44) + 10 : 0;
      const fullPx = namePx + extraPx;

      let placement: "in" | "beside" | "below";
      let showExtra: boolean;
      // With no name in it, the bar holds only its dates, and only if they fit.
      if (!geom.isPoint && !geom.isOpenEnd && (nameText === "" ? inWidth >= fullPx + 16 : !lone && inWidth >= fullPx)) {
        placement = "in";
        showExtra = Boolean(extraText);
      } else if (!geom.isPoint && !geom.isOpenEnd && nameText && inWidth >= namePx) {
        placement = "in";
        showExtra = false;
      } else {
        const besideOffset = geom.isPoint ? Math.max(22, visualWidth + 8) : Math.max(geom.isOpenEnd ? OPEN_END_PX : 12, visualWidth) + 8;
        const needed = showExtraCheck(namePx, extraPx, fullPx);
        if (geom.aPx + besideOffset + needed <= plotWidth + GUT_PX - 6) {
          placement = "beside";
          showExtra = Boolean(extraText);
        } else {
          placement = "below";
          showExtra = Boolean(extraText);
        }
      }

      const besideOffset = geom.isPoint ? Math.max(22, visualWidth + 8) : Math.max(geom.isOpenEnd ? OPEN_END_PX : 12, visualWidth) + 8;
      const usedLabelPx = showExtra ? fullPx : namePx;
      // A name below its bar starts with it, and moves left only as far as it must to end inside the screen.
      const belowMax = plotWidth + GUT_PX - 8;
      const belowLeft = Math.max(-geom.aPx, Math.min(0, belowMax - geom.aPx - usedLabelPx));
      const belowLines = Math.max(1, Math.ceil(usedLabelPx / Math.max(1, belowMax)));
      const footLeft = placement === "below" ? geom.aPx + belowLeft : geom.aPx;
      const footRight =
        placement === "beside"
          ? geom.aPx + besideOffset + usedLabelPx
          : placement === "below"
            ? Math.max(geom.bPx, footLeft + Math.min(belowMax, usedLabelPx))
            : geom.bPx;

      return {
        piece,
        barState,
        hasMark,
        isPastCert,
        nameText,
        extraText,
        showExtra,
        placement,
        inLeft,
        inWidth,
        besideOffset,
        usedLabelPx,
        belowLeft,
        belowMax,
        belowLines,
        footLeft,
        footRight,
      };
    },
    [nowMs, plotWidth, rem],
  );

  // Compute row bar layouts (pure functions from timeline-rows.ts).
  const rowLayouts = useMemo(
    () =>
      datedRows.map((row) => ({
        row,
        layout: layoutRowBars(row.datedItems, win, plotWidth, nowMs, {
          labelFootprint: (item, geom) => {
            const m = barTextLayout(item, geom, row);
            return { left: m.footLeft, right: m.footRight };
          },
        }),
      })),
    [barTextLayout, datedRows, win, plotWidth, nowMs],
  );

  const learnedLayout = useMemo(
    () =>
      layoutRowBars(grouped.learned, win, plotWidth, nowMs, {
        labelFootprint: (item, geom) => {
          const m = barTextLayout(item, geom, undefined);
          return { left: m.footLeft, right: m.footRight };
        },
      }),
    [barTextLayout, grouped.learned, win, plotWidth, nowMs],
  );

  // Moments per period for "What came up" ribbons.
  const counts = useMemo(
    () =>
      ribbons.map((t) =>
        win.periods.map(
          (p) =>
            t.moments.filter((m) => m.date !== null && (parseWhen(m.date)?.known ?? 0) >= win.needs && parseWhen(m.date)!.t >= p.start && parseWhen(m.date)!.t < p.end).length,
        ),
      ),
    [ribbons, win],
  );
  const most = Math.max(1, ...counts.flat());
  const cameTop = 18;
  const ribbonsTop = cameTop + 10;
  const bottomHeight = ribbonsTop + Math.max(ribbons.length, 1) * CAME_ROW + 8;

  const dots = useMemo(
    () =>
      ribbons.map((t, row) => {
        const placed: number[] = [];
        return t.moments
          .filter((m) => m.date !== null && (parseWhen(m.date)?.known ?? 0) >= win.needs && inWin(parseWhen(m.date)!.t))
          .map((m) => {
            let cx = xSvg(parseWhen(m.date!)!.t);
            while (placed.some((p) => Math.abs(p - cx) < 6)) cx += 6;
            placed.push(cx);
            return { theme: t, moment: m, cx, cy: ribbonsTop + row * CAME_ROW + CAME_ROW / 2, key: `${t.link}|${m.link}` };
          });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ribbons, win, ribbonsTop, plotWidth],
  );
  const pin = picked ? dots.flat().find((d) => d.theme.link === picked.theme && d.moment.link === picked.link) : undefined;

  useLayoutEffect(() => {
    stretch.current?.style.setProperty("--mo-x", `${pin?.cx ?? (cameLeft + cameRight) / 2}px`);
  });

  // Unified Piece registry for the single <Explain> box across ALL rows (employer names, job/role/cert bars,
  // YearsOfUse technology bars & names, and What came up ribbons/moments).
  const chartPieces = useMemo(() => {
    const map = new Map<string, { piece: Piece; via?: string }>();
    for (const row of datedRows) {
      map.set(`emp:${row.key}`, { piece: rowToPiece(row) });
      for (const item of row.datedItems) {
        map.set(`work:${item.link}`, { piece: factToPiece(item, row) });
      }
      for (const { id, piece } of names.get(row.key) ?? []) map.set(id, { piece });
    }
    for (const item of grouped.learned) {
      map.set(`work:${item.link}`, { piece: factToPiece(item) });
    }
    ribbons.forEach((t, rowIdx) => {
      const total = t.moments.length;
      map.set(`theme:${t.link}`, {
        piece: { kind: "talk", name: t.name, at: t.last?.slice(0, 7) ?? null, of: total, tied: false },
      });
      dots[rowIdx]?.forEach((d, idx) => {
        map.set(`moment:${d.key}`, {
          piece: { kind: "talk", name: t.name, at: d.moment.date?.slice(0, 7) ?? null, nth: idx + 1, of: total, tied: false },
        });
      });
    });
    return map;
  }, [datedRows, grouped.learned, names, ribbons, dots]);

  const pieceById = useCallback((id: string) => chartPieces.get(id)?.piece ?? yuPiecesRef.current.get(id)?.piece ?? null, [chartPieces]);

  // Match technology span -> job target strictly by work id (never by name, blocker 4).
  // Exact role/bar hit frames that bar's shape ([data-work-bar]); project/employer hit frames
  // the employer row's single [data-row-span] target (one ink line to the row).
  const findJobBarEls = useCallback((entry: { via?: string; work?: number; viaName?: string } | undefined): HTMLElement[] => {
    const root = surfaceRef.current;
    if (!root || !entry) return [];
    const links: string[] = [];
    if (entry.work && entry.work > 0) links.push(`sosia:fact/${entry.work}`);
    if (entry.via && entry.via.startsWith("sosia:fact/") && !links.includes(entry.via)) links.push(entry.via);
    for (const link of links) {
      const directShape = root.querySelector<HTMLElement>(`[data-work="${CSS.escape(link)}"] [data-work-bar]`);
      if (directShape) return [directShape];
      const rowEl =
        root.querySelector<HTMLElement>(`li.tl-row-group[data-works~="${CSS.escape(link)}"]`) ??
        root.querySelector<HTMLElement>(`li.tl-row-group[data-employer="${CSS.escape(link)}"]`);
      if (rowEl) {
        const spanEl = rowEl.querySelector<HTMLElement>("[data-row-span]");
        if (spanEl) return [spanEl];
        const firstBar = rowEl.querySelector<HTMLElement>("[data-work-bar]");
        if (firstBar) return [firstBar];
      }
    }
    return [];
  }, []);

  const outlineFor = useCallback(
    (id: string) => {
      const entry = chartPieces.get(id) ?? yuPiecesRef.current.get(id);
      return findJobBarEls(entry);
    },
    [chartPieces, findJobBarEls],
  );

  const avoidFor = useCallback((id: string) => {
    const root = surfaceRef.current;
    if (!root) return [];
    const bar = root.querySelector(`[data-explain="${CSS.escape(id)}"]`);
    const rowEl = bar?.closest(".row, .tl-row");
    if (!rowEl) return [];
    return Array.from(rowEl.querySelectorAll(".skill, .it.use, .tl-emp, .tl-it, .tl-held")).filter((el) => el !== bar);
  }, []);

  const explainTop = useCallback(() => {
    const stuckBottom = (el: Element | null | undefined) => {
      if (!el) return 0;
      const r = el.getBoundingClientRect();
      return r.top <= 4 && r.bottom > 0 ? r.bottom : 0;
    };
    const tlAxis = stuckBottom(axisRef.current);
    const yuAxis = stuckBottom(surfaceRef.current?.querySelector(".yu-axis"));
    return Math.max(0, tlAxis, yuAxis);
  }, []);

  // ---- years-from ink line (Brief A / rt-80):
  // When a technology's bar is pointed at or focused (on >= 1100 px chart), draw a thin ink line
  // from it to the job its years come from (mo-pin). No line when the job is out of view.
  const [activeTechBarId, setActiveTechBarId] = useState<string | null>(null);
  const [yearsFromLines, setYearsFromLines] = useState<YearsLine[]>([]);
  const [yearsFromPlay, setYearsFromPlay] = useState(false);
  const prevTechBarId = useRef<string | null>(null);

  useEffect(() => {
    if (!wide || view !== "chart") {
      setActiveTechBarId(null);
      return;
    }
    const root = surfaceRef.current;
    if (!root) return;

    const techIdAt = (target: EventTarget | null): string | null => {
      if (!(target instanceof Element)) return null;
      const el = target.closest<HTMLElement>('[data-explain^="use:"]');
      return el && root.contains(el) ? el.getAttribute("data-explain") : null;
    };

    let hovered: string | null = null;
    let focused: string | null = null;
    let hoverTimer = 0;
    const sync = () => setActiveTechBarId(focused ?? hovered ?? null);

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const id = techIdAt(e.target);
      if (id === hovered) return;
      window.clearTimeout(hoverTimer);
      if (!id) {
        hovered = null;
        sync();
        return;
      }
      hoverTimer = window.setTimeout(() => {
        hovered = id;
        sync();
      }, 120);
    };
    const onOut = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const id = techIdAt(e.target);
      if (id && techIdAt(e.relatedTarget) !== id) {
        window.clearTimeout(hoverTimer);
        if (hovered === id) {
          hovered = null;
          sync();
        }
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      focused = techIdAt(e.target);
      sync();
    };
    const onFocusOut = (e: FocusEvent) => {
      if (techIdAt(e.target)) {
        focused = techIdAt(e.relatedTarget);
        sync();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      window.clearTimeout(hoverTimer);
      if (hovered !== null || focused !== null) {
        hovered = null;
        focused = null;
        sync();
      }
    };

    root.addEventListener("pointerover", onOver);
    root.addEventListener("pointerout", onOut);
    root.addEventListener("focusin", onFocusIn);
    root.addEventListener("focusout", onFocusOut);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(hoverTimer);
      root.removeEventListener("pointerover", onOver);
      root.removeEventListener("pointerout", onOut);
      root.removeEventListener("focusin", onFocusIn);
      root.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [wide, view]);

  const effectiveTechId = wide && view === "chart" ? (activeTechBarId ?? (openId?.startsWith("use:") ? openId : null)) : null;

  const computeYearsLines = useCallback(
    (animate: boolean) => {
      const updateLines = (next: YearsLine[]) => {
        setYearsFromLines((prev) => {
          if (
            prev.length === next.length &&
            prev.every((p, i) => p.left === next[i]!.left && p.top === next[i]!.top && p.height === next[i]!.height)
          ) {
            return prev;
          }
          return next;
        });
      };
      const root = surfaceRef.current;
      if (!root || !effectiveTechId || !wide || view !== "chart") {
        updateLines([]);
        return;
      }
      const entry = yuPiecesRef.current.get(effectiveTechId);
      if (!entry) {
        updateLines([]);
        return;
      }
      const techBtn = root.querySelector<HTMLElement>(`[data-explain="${CSS.escape(effectiveTechId)}"]`);
      const jobBtns = findJobBarEls(entry);
      if (!techBtn || jobBtns.length === 0) {
        updateLines([]);
        return;
      }

      const surf = root.getBoundingClientRect();
      const rel = (r: DOMRect): Rect => ({
        left: r.left - surf.left,
        right: r.right - surf.left,
        top: r.top - surf.top,
        bottom: r.bottom - surf.top,
      });

      const techShape = techBtn.querySelector<HTMLElement>(".s, .tip") ?? techBtn;
      const techRect = rel(techShape.getBoundingClientRect());
      const jobRects = jobBtns.map((btn) => {
        const shape = btn.querySelector<HTMLElement>("[data-work-bar]") ?? btn;
        return rel(shape.getBoundingClientRect());
      });

      const axisBottom = Math.max(0, axisRef.current?.getBoundingClientRect().bottom ?? 0);
      const viewRect: Rect = {
        left: -surf.left,
        right: document.documentElement.clientWidth - surf.left,
        top: axisBottom - surf.top,
        bottom: window.innerHeight - surf.top,
      };

      const next = yearsLines(jobRects, techRect, viewRect);
      // A scroll or a resize moves the line; it never takes away a movement that has begun.
      if (animate) setYearsFromPlay(true);
      updateLines(next);
    },
    [effectiveTechId, findJobBarEls, view, wide],
  );

  useLayoutEffect(() => {
    const fresh = effectiveTechId !== null && effectiveTechId !== prevTechBarId.current;
    prevTechBarId.current = effectiveTechId;
    computeYearsLines(fresh);
  }, [computeYearsLines, effectiveTechId, plotWidth, scale, win.start, activePageLink]);

  useEffect(() => {
    if (!effectiveTechId) return;
    const onScrollOrResize = () => computeYearsLines(false);
    window.addEventListener("scroll", onScrollOrResize, { passive: true, capture: true });
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [computeYearsLines, effectiveTechId]);

  const keyOnDot = (event: React.KeyboardEvent, row: number, i: number) => {
    const list = dots[row]!;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onPick({ theme: list[i]!.theme.link, link: list[i]!.moment.link }, list[i]!.moment.date);
      return;
    }
    const to = event.key === "ArrowRight" ? i + 1 : event.key === "ArrowLeft" ? i - 1 : -1;
    if (to < 0 || to >= list.length || (event.key !== "ArrowRight" && event.key !== "ArrowLeft")) return;
    event.preventDefault();
    const next = list[to]!;
    onPick({ theme: next.theme.link, link: next.moment.link }, next.moment.date);
    svg.current?.querySelector<SVGGElement>(`[data-dot="${CSS.escape(next.key)}"]`)?.focus();
  };

  const units =
    scale === "years"
      ? plural(win.periods.length, "year", "years")
      : scale === "months"
        ? `${win.periods.length} months of ${win.label}`
        : `${win.periods.length} days of ${win.label}`;
  const label = `${units}: what you did${ribbons.length > 0 ? `, and how often ${plural(ribbons.length, "theme", "themes")} came up` : ""}`;
  const yearsWin = useMemo(() => ({ label: win.label, periods: win.periods, start: win.start, end: win.end, scale }), [win, scale]);
  const fullYearsWin = useMemo(
    () => ({ label: fullWin.label, periods: fullWin.periods, start: fullWin.start, end: fullWin.end, scale: "years" as const }),
    [fullWin],
  );
  const namesAbove = rem >= 24;
  const showToday = nowMs >= win.start && nowMs <= win.end;
  const todayPct = ((Math.min(Math.max(nowMs, win.start), win.end) - win.start) / spanMs) * 100;
  const shownAxisLabels = useMemo(
    () => visibleAxisLabels(win.periods, win.start, win.end, plotWidth, Math.max(48, rem * 3.1), showToday ? nowMs : null),
    [win.periods, win.start, win.end, plotWidth, rem, showToday, nowMs],
  );

  // Legend items: show only the shapes that actually appear on the screen.
  const legend = useMemo(() => {
    const allWorkBars = rowLayouts.flatMap((r) => r.layout.bars);
    const allLearnedBars = learnedLayout.bars;
    const allBars = [...allWorkBars, ...allLearnedBars];
    const hasEnded = allWorkBars.some((b) => !b.isOngoing && !b.isOpenEnd && !b.isPoint && !b.isYearOnlySpan);
    const hasGoing = allWorkBars.some((b) => b.isOngoing);
    const hasOpenEnd = allWorkBars.some((b) => b.isOpenEnd);
    const hasYearOnly = allBars.some((b) => b.isYearOnlySpan || b.firmPx > b.aPx || b.bPx > b.hardPx);
    const hasSchool = allLearnedBars.some((b) => b.item.kind === "education");
    const hasActiveCert = allLearnedBars.some((b) => b.item.kind === "certification" && !isPastCertification(b.item, nowMs));
    const hasPastCert = allLearnedBars.some((b) => b.item.kind === "certification" && isPastCertification(b.item, nowMs));
    const shapes = new Set([
      ...allWorkBars.map((b) => b.item).concat(allLearnedBars.map((b) => b.item)).map((item) => SURE[drawn(factToPiece(item), "chart") ?? "waiting"].shape),
      ...rowLayouts.flatMap(({ row, layout }) => (layout.bars.length || layout.offWindowOpen.length ? names.get(row.key) ?? [] : [])).map(({ state }) => SURE[state].shape),
    ]);
    const hasWaiting = shapes.has("ask");
    const hasTaken = shapes.has("half");
    return {
      any: hasEnded || hasGoing || hasOpenEnd || hasYearOnly || hasSchool || hasActiveCert || hasPastCert || hasWaiting || hasTaken,
      hasEnded,
      hasGoing,
      hasOpenEnd,
      hasYearOnly,
      hasSchool,
      hasActiveCert,
      hasPastCert,
      hasWaiting,
      hasTaken,
    };
  }, [learnedLayout.bars, names, nowMs, rowLayouts]);

  // Determine which explain id currently has an open Page/SourcePanel.
  const activeExplainOpenId = useMemo(() => {
    if (openId) return openId;
    if (!activePageLink) return null;
    for (const row of datedRows) {
      if (row.openLink === activePageLink) return `emp:${row.key}`;
      if (row.datedItems.some((item) => item.link === activePageLink)) return `work:${activePageLink}`;
    }
    if (grouped.learned.some((l) => l.link === activePageLink)) return `work:${activePageLink}`;
    if (resolvedPageRowKey && techRows.get(activePageLink) === resolvedPageRowKey) return activePageLink.replace("sosia:fact/", "skill:");
    return resolvedPageRowKey ? heldId(resolvedPageRowKey, activePageLink) : null;
  }, [activePageLink, datedRows, grouped.learned, openId, resolvedPageRowKey, techRows]);

  const renderBarButton = (bar: LaidBar<FactRow>, rowKey: string, row?: EmployerRow<FactRow>, laneTops?: number[]) => {
    const id = `work:${bar.item.link}`;
    const m = barTextLayout(bar.item, bar, row);
    const isOpen = activePageLink === bar.item.link;
    const visualWidth = bar.bPx - bar.aPx;
    const topPx = laneTops ? laneTops[bar.lane]! : bar.lane * (barHigh + 26);
    const heightPx = m.placement === "below" ? barHigh + 2 + belowLinePx(rem) * m.belowLines : barHigh + 2;
    const btnWidth =
      m.placement === "beside"
        ? Math.max(bar.width, m.besideOffset + m.usedLabelPx)
        : Math.max(bar.width, m.placement === "in" ? bar.width : Math.min(visualWidth, plotWidth - bar.left));
    const wraps = m.placement === "below" && m.belowLines > 1;
    const visibleLabel = [m.nameText, m.showExtra ? m.extraText : ""].filter(Boolean).join(" ");

    return (
      <Explained
        key={bar.item.link}
        id={id}
        piece={m.piece}
        seen={visibleLabel ? [visibleLabel] : undefined}
        open={isOpen}
        controls={isOpen ? "tl-opened-page" : undefined}
        canAnswer={!mirror}
        className={`tl-it mo-press${bar.isOpenEnd ? " is-open-end" : ""}${bar.isOngoing ? " is-going" : ""}${bar.cutLeft ? " cut-l" : ""}${bar.cutRight ? " cut-r" : ""}`}
        ref={(el) => {
          if (el) {
            el.setAttribute("data-work", bar.item.link);
            setPx(el, { left: bar.left, top: topPx, width: btnWidth, height: heightPx });
          }
        }}
        onPress={() => {
          const openerEl = surfaceRef.current?.querySelector<HTMLElement>(`[data-explain="${CSS.escape(id)}"]`) ?? null;
          onOpenJobPage({ link: bar.item.link, rowKey, triggerId: id, opener: openerEl, title: bar.item.name });
        }}
      >
        <span
          className="tl-bar-track"
          data-work-bar=""
          ref={(el) => setPx(el, { left: 0, width: Math.max(bar.isOpenEnd ? OPEN_END_PX : bar.isPoint ? 20 : 12, visualWidth), height: barHigh })}
        >
          {bar.isPoint ? (
            <>
              {bar.isYearOnlySpan && (
                <span className="tl-bar-s tl-bar-fuzzy" ref={(el) => setPx(el, { left: 0, width: Math.max(12, visualWidth), height: barHigh })} />
              )}
              <span
                className={`tl-pt${bar.item.kind === "education" ? " is-school" : ""}${m.isPastCert ? " is-past" : ""}`}
                aria-hidden="true"
              />
            </>
          ) : bar.isOpenEnd ? (
            <span className="tl-bar-s tl-bar-open" ref={(el) => setPx(el, { left: 0, width: OPEN_END_PX, height: barHigh })} />
          ) : (
            <>
              {bar.firmPx > bar.aPx && (
                <span className="tl-bar-s tl-bar-fuzzy" ref={(el) => setPx(el, { left: 0, width: Math.max(4, bar.firmPx - bar.aPx), height: barHigh })} />
              )}
              {bar.isOngoing && !bar.cutRight ? (
                <BarOngoingTip from={bar.firmPx} to={bar.bPx} offset={bar.aPx} high={barHigh} />
              ) : (
                bar.hardPx > bar.firmPx && (
                  <span
                    className={`tl-bar-s tl-bar-solid${bar.cutLeft ? " cut-l" : ""}${bar.cutRight ? " cut-r" : ""}`}
                    ref={(el) => setPx(el, { left: bar.firmPx - bar.aPx, width: Math.max(6, bar.hardPx - bar.firmPx), height: barHigh })}
                  />
                )
              )}
              {bar.bPx > bar.hardPx && (
                <span
                  className="tl-bar-s tl-bar-fuzzy"
                  ref={(el) => setPx(el, { left: bar.hardPx - bar.aPx, width: Math.max(4, bar.bPx - bar.hardPx), height: barHigh })}
                />
              )}
            </>
          )}
        </span>
        {(m.hasMark || m.nameText || (m.showExtra && m.extraText)) && (
          <span
            className={`tl-bar-label${m.placement === "in" ? " is-in" : m.placement === "beside" ? " is-beside" : " is-below"}${wraps ? " is-wrapped" : ""}`}
            ref={(el) => {
              if (!el) return;
              el.style.left = m.placement === "beside" ? `${m.besideOffset}px` : m.placement === "below" ? `${m.belowLeft.toFixed(1)}px` : `${(m.inLeft + 8).toFixed(1)}px`;
              el.style.width = wraps ? `${m.belowMax.toFixed(1)}px` : "";
              el.style.maxWidth = m.placement === "in" ? `${Math.max(0, m.inWidth - 12).toFixed(1)}px` : "";
            }}
          >
            {m.hasMark && <SureMark state={m.barState} alone quiet />}
            {m.nameText && <span>{m.nameText}</span>}
            {m.nameText && m.showExtra && m.extraText && " "}
            {m.showExtra && m.extraText && <small className="tl-bar-extra">{m.extraText}</small>}
          </span>
        )}
      </Explained>
    );
  };

  const computeLaneMetrics = (bars: LaidBar<FactRow>[], lanes: number, row?: EmployerRow<FactRow>) => {
    const laneHeights = Array.from({ length: lanes }, () => barHigh + 8);
    for (const bar of bars) {
      const m = barTextLayout(bar.item, bar, row);
      if (m.placement === "below") {
        laneHeights[bar.lane] = Math.max(laneHeights[bar.lane]!, barHigh + 8 + belowLinePx(rem) * m.belowLines);
      }
    }
    const laneTops: number[] = [];
    let total = 0;
    for (const h of laneHeights) {
      laneTops.push(total);
      total += h;
    }
    return { laneTops, totalHeight: Math.max(barHigh + 8, total) };
  };

  const renderCameUpSvg = () => {
    if (ribbons.length === 0) return null;
    return (
      <svg ref={svg} id="tl-came-up" tabIndex={-1} className="tl-chart tl-chart-bottom" viewBox={`0 0 ${cameWidth} ${bottomHeight}`}>
        <defs>
          <clipPath id="tl-names">
            <rect x="0" y="0" width={cameLeft - 8} height={bottomHeight} />
          </clipPath>
        </defs>
        <rect className="tl-came-plot-measure" x={cameLeft} y={0} width={plotWidth} height={bottomHeight} fill="none" pointerEvents="none" />
        {win.periods.map((p) => (
          <line key={p.start} className="tl-grid" x1={xSvg(p.start)} x2={xSvg(p.start)} y1={0} y2={bottomHeight} />
        ))}
        <text className="lab" x="0" y={cameTop}>
          What came up
        </text>
        <g ref={stretch} key={`${scale}|${win.start}`} className={`tl-ribbons ${zoom}`.trim()} aria-hidden="true">
          {ribbons.map((t, row) => (
            <path
              key={t.link}
              className={t.link === theme ? "tl-ribbon is-picked" : "tl-ribbon"}
              d={ribbonPath(win, xSvg, counts[row]!, most, ribbonsTop + row * CAME_ROW + CAME_ROW / 2, CAME_THICK, cameLeft, cameRight)}
            />
          ))}
        </g>
        {ribbons.map((t, row) => {
          const n = counts[row]!.reduce((a, b) => a + b, 0);
          const cy = ribbonsTop + row * CAME_ROW + CAME_ROW / 2;
          return (
            <g
              key={t.link}
              data-explain={`theme:${t.link}`}
              className="tl-theme"
              role="button"
              tabIndex={0}
              aria-label={`${t.name}, ${plural(n, "moment", "moments")} shown`}
              aria-pressed={t.link === theme}
              onClick={() => onTheme(t.link)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                onTheme(t.link);
              }}
            >
              <rect className="hit" x="0" y={cy - CAME_ROW / 2} width={cameWidth} height={CAME_ROW} />
              <line className="tl-base" x1={cameLeft} x2={cameRight} y1={cy} y2={cy} />
              <text className={t.link === theme ? "tl-name is-picked" : "tl-name"} x="0" y={cy + 5} clipPath="url(#tl-names)">
                {t.name}
              </text>
            </g>
          );
        })}
        {pin && <line key={pin.key} className="tl-pin mo-pin" x1={pin.cx} x2={pin.cx} y1={pin.cy} y2={bottomHeight} />}
        {dots.map((list, row) =>
          list.map((d, i) => {
            const on = picked?.link === d.moment.link;
            return (
              <g
                key={d.key}
                data-dot={d.key}
                data-explain={`moment:${d.key}`}
                className="tl-moment"
                role="button"
                tabIndex={0}
                aria-label={`${d.theme.name}: ${longDay(d.moment.date!)}, ${sourceSays(d.moment)}`}
                aria-pressed={on}
                onClick={() => onPick({ theme: d.theme.link, link: d.moment.link }, d.moment.date)}
                onKeyDown={(e) => keyOnDot(e, row, i)}
              >
                <circle className="tl-hit" cx={d.cx} cy={d.cy} r="9" />
                <circle key={on ? "on" : "off"} className={on ? "tl-dot is-picked mo-pop" : "tl-dot"} cx={d.cx} cy={d.cy} r={on ? 4 : 2.5} />
              </g>
            );
          }),
        )}
      </svg>
    );
  };

  const techPage: TechPage = {
    link: activePageLink,
    rowKey: resolvedPageRowKey,
    render: (level) => renderOpenedPage(!wide, level),
    onOpen: onOpenJobPage,
    onClose: onClosePage,
  };

  // Unmatched opened page (e.g. direct #/timeline?open=<link> for an undated piece not in any dated row)
  const pageInUnmatchedSlot =
    activePageLink !== null &&
    resolvedPageRowKey !== "learned" &&
    !resolvedPageRowKey?.startsWith("skill:") &&
    !datedRows.some((r) => r.key === resolvedPageRowKey);

  return (
    <>
      {wide && (
        <div id="tl-years-view" tabIndex={-1} className="tl-controls">
          <Tabs
            label="Show"
            tabs={[
              { id: "chart", label: "Chart" },
              { id: "list", label: "List" },
            ]}
            on={view}
            onPick={setChosen}
          />
          {view === "chart" && (
            <div className="tl-tools">
              <Tabs label="How close" tabs={SCALES} on={scale} onPick={onScale} />
              <p className="tl-window">{win.label}</p>
              {scale !== "years" && (
                <div className="tl-steps">
                  <button type="button" className="btn mo-press" onClick={() => onStep(-1)}>
                    Earlier
                  </button>
                  <button type="button" className="btn mo-press" onClick={() => onStep(1)}>
                    Later
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {pageInUnmatchedSlot && <div className="tl-page-solo">{renderOpenedPage(!wide, 2)}</div>}

      {view === "list" ? (
        <>
          <EmployerList
            datedRows={datedRows}
            holds={holds}
            names={names}
            openHeld={openHeld}
            learned={grouped.learned}
            win={fullWin}
            nowMs={nowMs}
            mirror={mirror}
            activePageLink={activePageLink}
            resolvedPageRowKey={resolvedPageRowKey}
            renderOpenedPage={(level) => renderOpenedPage(!wide, level)}
            onOpenJobPage={onOpenJobPage}
          />
          <YearsOfUse
            loaded={spansLoaded}
            workKinds={workKinds}
            workPlaces={workPlaces}
            mode="list"
            win={fullYearsWin}
            mirror={mirror}
            openId={openId}
            onOpen={onOpenBar}
            onCloseOpen={onCloseBar}
            page={techPage}
            onRetry={onRetrySpans}
            onSessionEnded={onSessionEnded}
          />
          <CameUpList ribbons={ribbons} win={fullWin} theme={theme} picked={picked} onTheme={onTheme} onPick={onPick} />
        </>
      ) : (
        <div ref={surfaceRef} className={`tl-surface${namesAbove ? " tl-names-above" : ""}`} role="group" aria-label={label}>
          <YearsLines lines={yearsFromLines} play={yearsFromPlay} />
          {datedRows.length > 0 && <h2 className="tl-sect-h tl-worked-h" tabIndex={-1}>Where you worked</h2>}
          <div className="tl-jobs-wrap">
            <div className="tl-grid-bg" aria-hidden="true">
              {win.periods.map((p) => {
                const leftPct = ((p.start - win.start) / spanMs) * 100;
                return <i key={p.start} ref={(el) => setPct(el, leftPct)} />;
              })}
              {showToday && <i className="is-now" ref={(el) => setPct(el, todayPct)} />}
            </div>
            <div className="tl-axis" ref={axisRef} aria-hidden="true">
              <span className="tl-axis-names" />
              <div className="tl-axis-plot">
                {win.periods.map((p) => {
                  const showLabel = shownAxisLabels.has(p.start);
                  const leftPct = ((p.start - win.start) / spanMs) * 100;
                  return (
                    <b key={p.start} ref={(el) => setPct(el, leftPct)}>
                      {showLabel ? p.label : ""}
                    </b>
                  );
                })}
                {showToday && (
                  <b className="is-now" ref={(el) => setPct(el, todayPct)}>
                    today
                  </b>
                )}
              </div>
            </div>

            {datedRows.length > 0 && (
              <>
                <ul className="tl-rows" aria-label="Where you worked: still going first, then the newest start">
                  {rowLayouts.map(({ row, layout }, rowIdx) => {
                    const isRowPageOpen = resolvedPageRowKey === row.key && activePageLink !== null;
                    const isEmpOpen = activePageLink === row.openLink;
                    const empId = `emp:${row.key}`;
                    const empPiece = rowToPiece(row);
                    const { laneTops, totalHeight } = computeLaneMetrics(layout.bars, layout.lanes, row);
                    const subParts = [
                      rowYears(row),
                      noEmployer(row),
                      rowSources(row),
                      row.differs ? DIFFER_WORDS : "",
                    ].filter(Boolean);
                    const hasVisibleBars = layout.bars.length > 0 || layout.offWindowOpen.length > 0;
                    if (!hasVisibleBars && !isRowPageOpen) return null;

                    const rowSpanLeft = layout.bars.length > 0 ? Math.min(...layout.bars.map((b) => b.left)) : 0;
                    const rowSpanRight = layout.bars.length > 0 ? Math.max(...layout.bars.map((b) => b.bPx)) : 0;
                    const rowSpanWidth = Math.max(BAR_MIN_PX, rowSpanRight - rowSpanLeft);

                    return (
                      <li
                        key={row.key}
                        className={`tl-row-group${isRowPageOpen ? " is-open" : ""}`}
                        data-row-key={row.key}
                        data-employer={row.openLink}
                        data-works={row.allLinks.join(" ")}
                      >
                        <div className="tl-row">
                          <h3 className="tl-nm">
                            <Explained
                              id={empId}
                              piece={empPiece}
                              seen={[subParts.length ? `${row.name} ${subParts.join(" · ")}` : row.name]}
                              open={isEmpOpen}
                              controls={isEmpOpen ? "tl-opened-page" : undefined}
                              canAnswer={!mirror}
                              className="tl-emp mo-press"
                              onPress={() => {
                                const openerEl = surfaceRef.current?.querySelector<HTMLElement>(`[data-explain="${CSS.escape(empId)}"]`) ?? null;
                                onOpenJobPage({ link: row.openLink, rowKey: row.key, triggerId: empId, opener: openerEl, title: row.name });
                              }}
                            >
                              <b>{row.name}</b>{" "}
                              {subParts.length > 0 && (
                                <small>
                                  {row.differs && <SureMark state="conflict" alone quiet />} {subParts.join(" · ")}
                                </small>
                              )}
                            </Explained>
                          </h3>
                          <div className="tl-plot tl-plot-measure" ref={rowIdx === 0 ? plotSampleRef : undefined}>
                            {layout.bars.length > 0 && (
                              <div className="tl-lanes" ref={(el) => setPx(el, { height: totalHeight })}>
                                <span
                                  className="tl-row-span"
                                  data-row-span=""
                                  aria-hidden="true"
                                  ref={(el) => setPx(el, { left: rowSpanLeft, top: 0, width: rowSpanWidth, height: totalHeight })}
                                />
                                {layout.bars.map((bar) => renderBarButton(bar, row.key, row, laneTops))}
                              </div>
                            )}
                            {layout.offWindowOpen.map((item) => (
                              <p key={item.link} className="tl-off-note">
                                <span>
                                  {item.name} began in {shortDate(item.validFrom!)}.
                                  {unsaid(item).toUnsaid ? "" : ` Whether it was still going in ${win.label} is not on file.`}
                                </span>
                              </p>
                            ))}
                            <Holds rowKey={row.key} rowLink={row.openLink} holds={holds.get(row.key)} names={names.get(row.key)} boxed mirror={mirror} openLink={isRowPageOpen ? activePageLink : null} onOpen={openHeld} />
                          </div>
                        </div>
                        {isRowPageOpen && <div className="tl-row-page">{renderOpenedPage(false, 4)}</div>}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}

            {grouped.learned.length > 0 && (learnedLayout.bars.length > 0 || resolvedPageRowKey === "learned") && (() => {
              const { laneTops, totalHeight } = computeLaneMetrics(learnedLayout.bars, learnedLayout.lanes, undefined);
              const isLearnedPageOpen = resolvedPageRowKey === "learned" && activePageLink !== null;
              return (
                <ul className="tl-rows tl-rows-learned" aria-label="School and certificates">
                  <li className={`tl-row-group${isLearnedPageOpen ? " is-open" : ""}`} data-row-key="learned">
                    <div className="tl-row">
                      <h2 className="tl-nm">
                        <span className="tl-fix">
                          <b>School and certificates</b>
                        </span>
                      </h2>
                      <div className="tl-plot tl-plot-measure" ref={datedRows.length === 0 ? plotSampleRef : undefined}>
                        <div className="tl-lanes" ref={(el) => setPx(el, { height: totalHeight })}>
                          {learnedLayout.bars.map((bar) => renderBarButton(bar, "learned", undefined, laneTops))}
                        </div>
                      </div>
                    </div>
                    {isLearnedPageOpen && <div className="tl-row-page">{renderOpenedPage(false, 2)}</div>}
                  </li>
                </ul>
              );
            })()}
          </div>

          {legend.any && (
            <div className="tl-key" aria-hidden="true">
              {legend.hasEnded && (
                <span>
                  <i className="k-solid" /> It ended
                </span>
              )}
              {legend.hasGoing && (
                <span>
                  <svg className="k-tip" width="24" height="12" viewBox="0 0 24 12">
                    <path d="M2 1H16L22.5 6L16 11H2Q1 11 1 9.5V2.5Q1 1 2 1Z" />
                  </svg>{" "}
                  Still going: a source says so
                </span>
              )}
              {legend.hasOpenEnd && (
                <span>
                  <i className="k-open" /> It may have ended or not
                </span>
              )}
              {legend.hasYearOnly && (
                <span>
                  <i className="k-fuzzy" /> Some time in that year
                </span>
              )}
              {legend.hasSchool && (
                <span>
                  <i className="k-sq" /> School
                </span>
              )}
              {legend.hasActiveCert && (
                <span>
                  <i className="k-dm" /> Certificate
                </span>
              )}
              {legend.hasPastCert && (
                <span>
                  <i className="k-dm k-dm-past" /> Certificate that ran out
                </span>
              )}
              {legend.hasTaken && (
                <span>
                  <SureMark state="auto" alone quiet /> Taken in automatically
                </span>
              )}
              {legend.hasWaiting && (
                <span>
                  <SureMark state="waiting" alone quiet /> {mirror ? "Not yet confirmed" : "Waiting for your yes"}
                </span>
              )}
            </div>
          )}

          <YearsOfUse
            loaded={spansLoaded}
            workKinds={workKinds}
            workPlaces={workPlaces}
            mode="chart"
            win={yearsWin}
            mirror={mirror}
            openId={openId}
            onOpen={onOpenBar}
            onCloseOpen={onCloseBar}
            page={techPage}
            onRetry={onRetrySpans}
            onSessionEnded={onSessionEnded}
            explainHandled
            onPiecesChange={handleYuPiecesChange}
          />

          {renderCameUpSvg()}

          <Explain
            within={surfaceRef}
            piece={pieceById}
            outline={outlineFor}
            avoid={avoidFor}
            openId={activeExplainOpenId}
            top={explainTop}
            canAnswer={!mirror}
          />
        </div>
      )}

      {view === "chart" && (
        <div className="tl-table">
          <table>
            <caption>{ribbons.length > 0 ? "The same years and themes, as a table: moments in each period" : "The same years, as a table"}</caption>
            <thead>
              <tr>
                <th scope="col">{scale === "years" ? "Year" : scale === "months" ? "Month" : "Day"}</th>
                <th scope="col">What you did</th>
                {ribbons.map((t) => (
                  <th key={t.link} scope="col">
                    {t.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {win.periods.map((p, i) => {
                const itemsInPeriod = [
                  ...datedRows.flatMap((r) => r.datedItems),
                  ...grouped.learned,
                ]
                  .filter((item) => {
                    const s = parseWhen(item.validFrom);
                    if (!s) return false;
                    const isPoint = item.kind === "certification" || (item.kind === "education" && (!item.validTo || item.validTo === item.validFrom));
                    if (isPoint && s.known < win.needs) return false;
                    const isOpenEnd = !isPoint && item.end !== "ongoing" && !item.validTo;
                    // Open-ended jobs count ONLY in the period they began, never in later periods (blocker 2).
                    if (isOpenEnd) return s.t >= p.start && s.t < p.end;
                    const e = isPoint ? s.t + 1 : item.end === "ongoing" ? nowMs : parseEnd(item.validTo)!;
                    return s.t < p.end && e > p.start;
                  })
                  .map((item) => {
                    const isPoint = item.kind === "certification" || (item.kind === "education" && (!item.validTo || item.validTo === item.validFrom));
                    const isOpenEnd = !isPoint && item.end !== "ongoing" && !item.validTo;
                    return isOpenEnd && !unsaid(item).toUnsaid ? `${item.name}, end not on file` : item.name;
                  });
                return (
                  <tr key={p.start}>
                    <th scope="row">{periodName(scale, win, i)}</th>
                    <td>{itemsInPeriod.join("; ")}</td>
                    {counts.map((c, row) => (
                      <td key={ribbons[row]!.link}>{c[i]}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** One line of a name under its bar: var(--text-xs) at 1.25, with the step the text size takes. */
/** A bar is as high as its name needs: 24 px, and more with larger text. */
const barHighPx = (rem: number) => Math.max(BAR_HEIGHT_PX, Math.ceil(rem * 1.5));
const belowLinePx = (rem: number) => Math.ceil(rem * 1.25);

function showExtraCheck(namePx: number, extraPx: number, fullPx: number): number {
  return extraPx > 0 ? fullPx : namePx;
}

interface HeldName {
  id: string;
  link: string;
  name: string;
  piece: Piece;
  state: SureState;
  what: "project" | "technology";
}

/** The names that stand in a job's row, each with the words and the mark it has everywhere else. */
function namesHeld(row: EmployerRow<FactRow>, holds: RowHolds | undefined, workKinds: ReadonlyMap<string, string>, workPlaces: ReadonlyMap<string, WorkPlace>, on: keyof typeof NAMED = "chart"): HeldName[] {
  if (!holds) return [];
  const named = (link: string, what: HeldName["what"], piece: Piece): HeldName => ({ id: heldId(row.key, link), link, name: piece.name, piece, state: drawn(piece, "chart") ?? "waiting", what });
  // Those with a mark after those without one: no name without a mark follows one, and seems to have it too.
  const markedLast = (names: HeldName[]) => [...names].sort((a, b) => Number(Boolean(SURE[a.state].shape)) - Number(Boolean(SURE[b.state].shape)));
  return [
    ...markedLast(holds.projects.slice(0, NAMED[on].project).map((p) => named(p.link, "project", factToPiece(p, row)))),
    ...markedLast(holds.techs.slice(0, NAMED[on].technology).map((t) => named(t.link, "technology", spanToPiece(t.name, t.span, workKinds, workPlaces)))),
  ];
}

/** What a job holds, at rest: its first projects and its most used technologies, each a press away. The rest stands on the job's page. */
const Holds = memo(function Holds({
  rowKey,
  rowLink,
  holds,
  names = [],
  boxed = false,
  mirror,
  openLink,
  onOpen,
}: {
  rowKey: string;
  rowLink: string;
  holds: RowHolds | undefined;
  names: HeldName[] | undefined;
  /** In the chart: each name has the explanation box. */
  boxed?: boolean;
  mirror: boolean;
  /** What is open under this row. */
  openLink: string | null;
  onOpen: (req: PageRequest) => void;
}) {
  if (!holds || names.length === 0) return null;
  const line = (what: HeldName["what"], label: string, total: number) => {
    const all = names.filter((one) => one.what === what);
    if (all.length === 0) return null;
    const more = total - all.length;
    return (
      <p className={`tl-holds-${what}`}>
        <span className="tl-holds-what">{label}</span>{" "}
        {all.map((one, i) => {
          const open = openLink === one.link;
          const press = (opener: HTMLElement | null) =>
            onOpen({ link: one.link, rowKey, triggerId: one.id, opener, title: one.name, ...(what === "technology" ? { from: rowLink } : {}) });
          const inside = (
            <>
              {SURE[one.state].shape && <SureMark state={one.state} alone quiet />}
              <span>{one.name}</span>
            </>
          );
          return (
            <Fragment key={one.link}>
              <span className="tl-held-at">
                {boxed ? (
                  <Explained
                    id={one.id}
                    piece={one.piece}
                    open={open}
                    controls="tl-opened-page"
                    canAnswer={!mirror}
                    className="tl-held"
                    onPress={() => press(document.querySelector<HTMLElement>(`[data-explain="${CSS.escape(one.id)}"]`))}
                  >
                    {inside}
                  </Explained>
                ) : (
                  <button type="button" className="tl-held" data-explain={one.id} aria-expanded={open} aria-controls={open ? "tl-opened-page" : undefined} onClick={(e) => press(e.currentTarget)}>
                    {inside}
                    {SURE[one.state].shape && <span className="visually-hidden">, {SURE[one.state].spoken ?? SURE[one.state].word}</span>}
                  </button>
                )}
                {i < all.length - 1 && ","}
              </span>{" "}
            </Fragment>
          );
        })}
        {more > 0 && <span className="tl-held-at">and {more.toLocaleString("en")} more</span>}
      </p>
    );
  };
  return (
    <div className="tl-holds">
      {line("project", holds.projects.length === 1 ? "Project" : "Projects", holds.projects.length)}
      {line("technology", "Used", holds.techs.length)}
    </div>
  );
});

interface EmployerListProps {
  datedRows: EmployerRow<FactRow>[];
  holds: ReadonlyMap<string, RowHolds>;
  names: ReadonlyMap<string, HeldName[]>;
  openHeld: (req: PageRequest) => void;
  learned: FactRow[];
  win: Window;
  nowMs: number;
  mirror: boolean;
  activePageLink: string | null;
  resolvedPageRowKey: string | null;
  renderOpenedPage: (headingLevel?: 3 | 4) => React.ReactNode;
  onOpenJobPage: (req: PageRequest) => void;
}

/** List view (used under 1100 px and when List is chosen on wide screens). Jobs first, full year window, no clamped bars. */
function EmployerList({
  datedRows,
  holds,
  names,
  openHeld,
  learned,
  win,
  nowMs,
  mirror,
  activePageLink,
  resolvedPageRowKey,
  renderOpenedPage,
  onOpenJobPage,
}: EmployerListProps) {
  // The line ends today, as the word over it says, unless something on file is later.
  const later = datedRows.some((row) => row.datedItems.some((item) => item.end !== "ongoing" && (parseEnd(item.validTo ?? item.validFrom) ?? 0) > nowMs));
  const toToday = nowMs > win.start && nowMs <= win.end && !later;
  const spanMs = Math.max(1, (toToday ? nowMs : win.end) - win.start);
  const pct = (ms: number) => Math.min(100, Math.max(0, ((ms - win.start) / spanMs) * 100));
  const visibleLearned = learned.filter((item) => {
    const w = parseWhen(item.validFrom);
    return Boolean(w && w.known >= win.needs);
  });

  return (
    <div id="tl-worked-list" tabIndex={-1} className="tl-list-wrap">
      {datedRows.length > 0 && (
        <section aria-labelledby="tl-worked-h">
          <h2 id="tl-worked-h" className="tl-sect-h" tabIndex={-1}>
            Where you worked
          </h2>
          <div className="tl-list-scale" aria-hidden="true">
            <span>{win.periods[0]?.label}</span>
            <span>{toToday ? "today" : win.periods.at(-1)?.label}</span>
          </div>
          <ol className="tl-em-list" aria-label="Where you worked: still going first, then the newest start">
            {datedRows.map((row) => {
              const isRowPageOpen = resolvedPageRowKey === row.key && activePageLink !== null;
              const isEmpOpen = activePageLink === row.openLink;
              const empId = `emp:${row.key}`;
              const years = rowYears(row);
              // What is the row itself is named and dated in its head already.
              const itself = row.datedItems.filter((item) => item.link === row.openLink);
              const under = row.datedItems.filter((item) => item.link !== row.openLink);
              const alone = itself.map((item) => drawn(factToPiece(item, row), "page") ?? "waiting").find((state) => SURE[state].shape);
              const { lane, lanes } = stripLanes(row.datedItems, nowMs);
              return (
                <li key={row.key} className="tl-em" data-row-key={row.key} data-employer={row.openLink} data-works={row.allLinks.join(" ")}>
                  <div className="tl-emh">
                    <h3>
                      <button
                        type="button"
                        className="tl-emp-btn mo-press"
                        data-explain={empId}
                        aria-expanded={isEmpOpen}
                        aria-controls={isEmpOpen ? "tl-opened-page" : undefined}
                        onClick={(e) =>
                          onOpenJobPage({ link: row.openLink, rowKey: row.key, triggerId: empId, opener: e.currentTarget, title: row.name })
                        }
                      >
                        {row.name}
                      </button>
                    </h3>
                    <span className="soft">
                      {[years, noEmployer(row), rowSources(row)].filter(Boolean).join(" · ")}
                      {alone && (
                        <>
                          {" · "}
                          <SureMark state={alone} alone quiet /> {SURE[alone].word}
                        </>
                      )}
                      {row.differs && (
                        <>
                          {" · "}
                          <SureMark state="conflict" alone quiet /> {DIFFER_WORDS}
                        </>
                      )}
                    </span>
                  </div>
                  <div className="tl-strip" aria-hidden="true" ref={(el) => el?.style.setProperty("--lanes", String(lanes))}>
                    {row.datedItems.map((item) => {
                      const s = parseWhen(item.validFrom);
                      if (!s) return null;
                      const isOpenEnd = item.end !== "ongoing" && !item.validTo;
                      const e = item.end === "ongoing" ? nowMs : item.validTo ? parseEnd(item.validTo)! : s.t + 30 * 86_400_000;
                      // Never clamp out-of-window bars to 0% or 100% (blocker 6).
                      if (isOpenEnd ? s.t < win.start || s.t >= win.end : e <= win.start || s.t >= win.end) return null;
                      return (
                        <i
                          key={item.link}
                          className={isOpenEnd ? "is-open-end" : item.end === "ongoing" ? "is-bar is-going" : "is-bar"}
                          ref={(el) => {
                            setPct(el, pct(s.t), isOpenEnd ? undefined : pct(e) - pct(s.t));
                            el?.style.setProperty("--lane", String(lane.get(item.link) ?? 0));
                          }}
                        />
                      );
                    })}
                  </div>
                  {under.length > 0 && (
                  <ul className="tl-em-roles">
                    {under.map((item) => {
                      const id = `work:${item.link}`;
                      const piece = factToPiece(item, row);
                      const words = explainWords(piece, { on: "page", canAnswer: !mirror });
                      const st = drawn(piece, "page") ?? "waiting";
                      const isOpen = activePageLink === item.link;
                      // The head has the employer, and for a lone role its years as well.
                      const time = timeSaid(piece);
                      const when = employersNamed(item, null).length > 1 ? words.when : row.datedItems.length === 1 && time === years ? "" : time;
                      return (
                        <li key={item.link}>
                          <button
                            type="button"
                            className="tl-role-btn mo-press"
                            data-explain={id}
                            aria-expanded={isOpen}
                            aria-controls={isOpen ? "tl-opened-page" : undefined}
                            onClick={(e) =>
                              onOpenJobPage({ link: item.link, rowKey: row.key, triggerId: id, opener: e.currentTarget, title: item.name })
                            }
                          >
                            <b>{item.name}</b>
                            {(when || SURE[st].shape) && (
                              <small>
                                {when}
                                {SURE[st].shape ? (
                                  <>
                                    {when && " · "}
                                    <SureMark state={st} alone quiet /> {SURE[st].word}
                                  </>
                                ) : null}
                              </small>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  )}
                  <Holds rowKey={row.key} rowLink={row.openLink} holds={holds.get(row.key)} names={names.get(row.key)} mirror={mirror} openLink={isRowPageOpen ? activePageLink : null} onOpen={openHeld} />
                  {isRowPageOpen && <div className="tl-em-page">{renderOpenedPage(4)}</div>}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {visibleLearned.length > 0 && (
        <section aria-labelledby="tl-learned-h" data-row-key="learned">
          <h2 id="tl-learned-h" className="tl-sect-h">
            School and certificates
          </h2>
          <ul className="tl-em-roles">
            {visibleLearned.map((item) => {
              const id = `work:${item.link}`;
              const piece = factToPiece(item);
              const words = explainWords(piece, { on: "page", canAnswer: !mirror });
              const isOpen = activePageLink === item.link;
              return (
                <li key={item.link}>
                  <button
                    type="button"
                    className="tl-role-btn mo-press"
                    data-explain={id}
                    aria-expanded={isOpen}
                    aria-controls={isOpen ? "tl-opened-page" : undefined}
                    onClick={(e) =>
                      onOpenJobPage({ link: item.link, rowKey: "learned", triggerId: id, opener: e.currentTarget, title: item.name })
                    }
                  >
                    <b>{item.name}</b>
                    <small>{words.when}</small>
                  </button>
                </li>
              );
            })}
          </ul>
          {resolvedPageRowKey === "learned" && activePageLink !== null && <div className="tl-em-page">{renderOpenedPage(3)}</div>}
        </section>
      )}
    </div>
  );
}

function CameUpList({
  ribbons,
  win,
  theme,
  picked,
  onTheme,
  onPick,
}: {
  ribbons: Theme[];
  win: Window;
  theme: string | null;
  picked: Pick | null;
  onTheme: (link: string) => void;
  onPick: (p: Pick, date: string | null) => void;
}) {
  const [openTheme, setOpenTheme] = useState<string | null>(null);
  if (ribbons.length === 0) return null;
  return (
    <section id="tl-came-up" tabIndex={-1} aria-labelledby="tl-came-h" className="tl-came-list-sec">
      <h2 id="tl-came-h" className="tl-sect-h">
        What came up
      </h2>
      <ul className="tl-list-came">
        {ribbons.map((t) => {
          const moments = t.moments.filter((m) => m.date !== null && (parseWhen(m.date)?.known ?? 0) >= win.needs && parseWhen(m.date)!.t >= win.start && parseWhen(m.date)!.t < win.end);
          if (moments.length === 0) return null;
          const expanded = openTheme === t.link || (openTheme === null && picked?.theme === t.link);
          return (
            <li key={t.link}>
              <button
                type="button"
                className={t.link === theme ? "row-button mo-press is-picked" : "row-button mo-press"}
                aria-expanded={expanded}
                onClick={() => {
                  setOpenTheme(expanded ? "" : t.link);
                  onTheme(t.link);
                }}
              >
                <span className="fact-name">{t.name}</span>
                <span>{plural(moments.length, "moment", "moments")}</span>
              </button>
              {expanded && (
                <ul className="tl-list-moments">
                  {moments.map((m) => (
                    <li key={m.link}>
                      <button
                        type="button"
                        className="text-button"
                        aria-pressed={picked?.theme === t.link && picked.link === m.link}
                        onClick={() => onPick({ theme: t.link, link: m.link }, m.date)}
                      >
                        {`${longDay(m.date!)}, ${sourceSays(m)}`}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A smooth band around its middle line, half as thick above as below, from the moments in each period. */
function ribbonPath(win: Window, x: (t: number) => number, counts: number[], most: number, y: number, thick = CAME_THICK, left = NAMES_PX, right = 932): string {
  const pts = [{ x: left, h: 0 }, ...win.periods.map((p, i) => ({ x: (x(p.start) + x(p.end)) / 2, h: (counts[i]! / most) * (thick / 2) })), { x: right, h: 0 }];
  const r = (n: number) => Math.round(n * 10) / 10;
  const edge = (list: typeof pts, sign: 1 | -1) =>
    list
      .slice(1)
      .map((p, i) => {
        const q = list[i]!;
        const mid = r((q.x + p.x) / 2);
        return `C${mid},${r(y + sign * q.h)} ${mid},${r(y + sign * p.h)} ${r(p.x)},${r(y + sign * p.h)}`;
      })
      .join(" ");
  const back = [...pts].reverse();
  return `M${left},${y} ${edge(pts, -1)} L${r(back[0]!.x)},${y} ${edge(back, 1)} Z`;
}

function MomentWords({ themes, picked, onOpen, onSessionEnded }: { themes: Theme[]; picked: Pick | null; onOpen: (link: string, from: HTMLElement) => void; onSessionEnded: () => void }) {
  const [found, setFound] = useState<{ link: string; opened: SourceOpened | null; failed: boolean } | null>(null);
  const link = picked?.link ?? null;

  useEffect(() => {
    if (!link) return;
    let live = true;
    setFound({ link, opened: null, failed: false });
    get<SourceOpened>("/api/open", { link })
      .then((opened) => live && setFound({ link, opened, failed: false }))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        setFound({ link, opened: null, failed: true });
      });
    return () => {
      live = false;
    };
  }, [link, onSessionEnded]);

  if (!picked) {
    return (
      <section className="tl-moment-words" aria-label="The moment">
        <p className="soft">Pick a moment to see its words. Pick a theme to see when it came up.</p>
      </section>
    );
  }
  const owner = themes.find((t) => t.link === picked.theme);
  const moment = owner?.moments.find((m) => m.link === picked.link);
  const opened = found?.link === picked.link ? found.opened : null;
  const date = moment?.date ?? opened?.date ?? null;
  const title = opened?.title ?? (opened?.evidence ? opened.evidence.source : moment ? sourceSays(moment) : "");
  const words = opened?.held ? null : (opened?.turns?.find((t) => t.here)?.text ?? opened?.evidence?.passage ?? null);
  const sameDay = date
    ? new Set(themes.flatMap((t) => t.moments.filter((m) => m.date !== null && m.date.slice(0, 10) === date.slice(0, 10) && m.link !== picked.link).map((m) => m.link))).size
    : 0;

  return (
    <section className="tl-moment-words mo-appear" key={picked.link} aria-label="The moment">
      <h2>{date ? `${longDay(date)}, ${title}` : title}</h2>
      {found?.link === picked.link && found.failed && <p role="alert">Sosia could not open this moment.</p>}
      {opened?.held && <p>{heldSays(opened.held)} Its words are not shown here.</p>}
      {words && <p className="q">{words}</p>}
      {!opened && !found?.failed && <p role="status">Opening…</p>}
      <p className="soft">
        {owner?.name}
        {moment && moment.mentions > 1 ? `, named ${moment.mentions} times` : ""}
        {moment?.found === "by name" ? ", found by its name: a mention, not proof" : ""}
        {sameDay > 0 ? `, with ${plural(sameDay, "more moment", "more moments")} that day` : ""}
      </p>
      <button type="button" className="btn mo-press" onClick={(e) => onOpen(picked.link, e.currentTarget)}>
        Open its source
      </button>
    </section>
  );
}

function ThemeAbout({ theme }: { theme: Theme | null }) {
  if (!theme) return <section className="tl-theme-about" aria-label="The theme" />;
  const dated = theme.moments.length - theme.undated;
  return (
    <section className="tl-theme-about mo-appear" key={theme.link} aria-label="The theme">
      <h2>{theme.name}</h2>
      {theme.first && theme.last ? (
        yearOf(theme.first) === yearOf(theme.last) ? (
          <p>Came up only in {yearOf(theme.first)}.</p>
        ) : (
          <p>
            First came up in {yearOf(theme.first)}, most often in {theme.peak?.year}, last in {theme.last ? yearOf(theme.last) : ""}.
          </p>
        )
      ) : (
        <p>None of its moments has a date, so it stands in no year. That does not mean it never came up.</p>
      )}
      <p className="soft">
        {plural(theme.moments.length, "moment", "moments")}
        {theme.undated > 0 ? `, ${theme.undated.toLocaleString("en")} without a date` : ""}
        {dated > 0 && theme.undated === 0 ? ", all with a date" : ""}
      </p>
    </section>
  );
}

function AddTheme({ themes, shown, isTied, onShow }: { themes: Theme[]; shown: string[]; isTied: (t: Theme) => boolean; onShow: (link: string) => void }) {
  const [query, setQuery] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const rest = themes.filter((t) => ribbonFor(t) && !isTied(t) && !shown.includes(t.link));
  if (rest.length === 0) return null;
  const add = (event: React.FormEvent) => {
    event.preventDefault();
    const q = query.trim().toLowerCase();
    const found = rest.find((t) => t.name.toLowerCase() === q) ?? rest.find((t) => t.name.toLowerCase().includes(q));
    if (!q || !found) return setSaid("No other theme goes by that name. That does not mean it never came up.");
    onShow(found.link);
    setQuery("");
    setSaid(`${found.name} is shown.`);
  };
  return (
    <form className="tl-add" onSubmit={add}>
      <label htmlFor="tl-add">Add a theme</label>
      <input id="tl-add" type="text" list="tl-rest" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
      <datalist id="tl-rest">
        {rest.map((t) => (
          <option key={t.link} value={t.name} />
        ))}
      </datalist>
      <button type="submit" className="btn mo-press">
        Add
      </button>
      <p role="status" className="soft">
        {said ?? `${plural(rest.length, "more theme", "more themes")} can be added.`}
      </p>
    </form>
  );
}
