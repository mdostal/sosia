// The timeline of a life (ap-26), as drawn in .pHive/design/app-look/3-timeline.html.
// On top what the owner did (roles, projects, study) as bars; below what came up, one ribbon per theme,
// as thick as its moments in each period and nothing else. A date that is not on file is never guessed:
// undated pieces are counted and listed, and stand in no year. A year with nothing in it is left empty.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { ApiError, get, type FactRow, type Moment, type Opened, type Page, type Status, type Theme } from "../api.ts";
import type { SpansAnswer } from "../api/spans.ts";
import { getStatus, whyNotOpen } from "../parts/cannot-open.ts";
import type { Piece } from "../parts/explain-words.ts";
import { focusQuietly } from "../parts/Explain.tsx";
import { usePhone } from "../parts/Frame.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { State } from "../parts/State.tsx";
import { Tabs } from "../parts/Tabs.tsx";
import { heldSays } from "../parts/Turns.tsx";
import { YearsOfUse, type OpenBarRequest, type SpansLoaded } from "../parts/YearsOfUse.tsx";

type Loaded = { state: "loading" } | { state: "none" } | { state: "newer" } | { state: "failed"; why: string } | { state: "ready"; twin: Status; themes: Theme[]; did: FactRow[] };
type Scale = "years" | "months" | "days";
const SCALES: Array<{ id: Scale; label: string }> = [
  { id: "years", label: "Years" },
  { id: "months", label: "Months" },
  { id: "days", label: "Days" },
];
const DEPTH: Record<Scale, number> = { years: 0, months: 1, days: 2 };
const SHOWN = 5;
const DID = ["role", "project", "education", "certification"] as const;

// The drawing's measures (viewBox 988 wide; names to the left of x = 150).
const W = 988;
const LEFT = 150;
const RIGHT = 968;
const LANE = 36;
const BAR = 30;
const ROW = 60;
const THICK = 24;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A date as written on file, with how much of it is known. Never filled in. */
interface When {
  t: number;
  /** 1: only the year, 2: the month, 3: the day. */
  known: 1 | 2 | 3;
}
// Placed on the day as written: "2024-12-31T20:00:00-08:00" stays on 31 December 2024, whatever the zone or
// the reader's clock. The written time only orders moments within that day.
function when(iso: string | null | undefined): When | null {
  const m = iso ? /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(iso) : null;
  if (!m) return null;
  const day = Date.UTC(Number(m[1]), m[2] ? Number(m[2]) - 1 : 0, m[3] ? Number(m[3]) : 1);
  const clock = m[3] && m[4] ? ((Number(m[4]) * 60 + Number(m[5])) * 60 + Number(m[6] ?? 0)) * 1000 : 0;
  return { t: day + Math.min(clock, 86_399_000), known: m[3] ? 3 : m[2] ? 2 : 1 };
}
/** The first moment after a period written on file: the end of "2020-11" is the start of December 2020. */
function endOf(iso: string): number | null {
  const w = when(iso);
  if (!w) return null;
  const d = new Date(w.t);
  const y = d.getUTCFullYear();
  if (w.known === 1) return Date.UTC(y + 1, 0, 1);
  if (w.known === 2) return Date.UTC(y, d.getUTCMonth() + 1, 1);
  return Date.UTC(y, d.getUTCMonth(), d.getUTCDate() + 1);
}
const yearOf = (iso: string) => iso.slice(0, 4);
const longDay = (iso: string) => {
  const w = when(iso)!;
  const d = new Date(w.t);
  if (w.known === 1) return String(d.getUTCFullYear());
  if (w.known === 2) return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const rangeOf = (fact: FactRow) => fact.kind === "certification" ? `earned ${longDay(fact.validFrom!)}; expiry ${fact.validTo ? longDay(fact.validTo) : "not on file"}` : `from ${longDay(fact.validFrom!)}${fact.validTo ? ` to ${longDay(fact.validTo)}` : fact.end === "ongoing" ? ", still going" : "; the end is not on file"}`;
/** "Title, Employer", as drawn. The title alone when no employer is on file, or when it names the employer itself. */
function nameOf(fact: FactRow): string {
  // Whole words only: "Architect" does not name the employer Arc.
  const words = (text: string) => ` ${text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? ""} `;
  const said = words(fact.name);
  const at = fact.kind === "role" ? fact.employers.filter((name) => !said.includes(words(name))) : [];
  return [fact.name, ...at].join(", ");
}
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const sourceSays = (m: Moment) => (m.source.startsWith("sosia:recording/") ? "a recording" : m.source);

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
  /** A moment must be known at least this well to stand in one of its periods. */
  needs: 1 | 2 | 3;
}

function windowOf(scale: Scale, focus: number, first: number, last: number): Window {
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

/** A period's full name: "2023", "March 2023", "12 March 2023". */
const periodName = (scale: Scale, win: Window, i: number) =>
  scale === "years" ? win.periods[i]!.label : scale === "months" ? `${MONTHS[i]} ${win.label}` : `${win.periods[i]!.label} ${win.label}`;

/** Moves the window one step earlier or later. */
function step(scale: Scale, focus: number, by: number): number {
  const f = new Date(focus);
  return scale === "months" ? Date.UTC(f.getUTCFullYear() + by, 0, 1) : Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + by, 1);
}

interface Bar {
  fact: FactRow;
  start: number;
  /** Null when it still goes on, or when the end is not on file: the bar runs to the edge and says which. */
  end: number | null;
  lane: number;
}

/** No end on file. A bar the source calls current has a plain edge instead. */
const openEnd = (bar: Bar) => bar.end === null && bar.fact.end !== "ongoing";

function barsOf(did: FactRow[]): { bars: Bar[]; undated: FactRow[] } {
  const undated: FactRow[] = [];
  const dated: Array<Omit<Bar, "lane">> = [];
  for (const fact of did) {
    const start = when(fact.validFrom);
    if (!start) undated.push(fact);
    else dated.push({ fact, start: start.t, end: fact.kind === "certification" ? start.t + 1 : fact.validTo ? endOf(fact.validTo) : null });
  }
  dated.sort((a, b) => a.start - b.start);
  const lanes: number[] = [];
  const bars = dated.map((bar) => {
    let lane = lanes.findIndex((free) => free <= bar.start);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = bar.fact.kind === "certification" ? Infinity : bar.end ?? Infinity;
    return { ...bar, lane };
  });
  return { bars, undated };
}

const ribbonFor = (theme: Theme) => theme.kind !== "role" && theme.kind !== "project" && theme.factKind !== "education" && theme.factKind !== "certification";

function useWide(): boolean {
  const query = "(min-width: 1100px)";
  const [wide, setWide] = useState(() => (typeof window.matchMedia === "function" ? window.matchMedia(query).matches : true));
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    setWide(mq.matches);
    const on = (e: MediaQueryListEvent) => setWide(e.matches);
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
}

export function Timeline({ at, onSessionEnded }: { at: string | null; onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [spansLoaded, setSpansLoaded] = useState<SpansLoaded>({ state: "loading" });
  const [shown, setShown] = useState<string[]>([]);
  const [scale, setScale] = useState<Scale>("years");
  const [zoom, setZoom] = useState<"" | "mo-closer" | "mo-further">("");
  const [focus, setFocus] = useState<number | null>(null);
  const [theme, setTheme] = useState<string | null>(null);
  const [picked, setPicked] = useState<Pick | null>(null);
  const [open, setOpen] = useState<OpenSource | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const openerId = useRef<string | null>(null);
  const loadSeq = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      loadSeq.current += 1;
    };
  }, []);

  const fetchSpans = useCallback(async (): Promise<SpansLoaded> => {
    try {
      const data = await get<SpansAnswer>("/api/spans");
      let hasPaper = false;
      if (data.rows.length === 0 && data.undrawn === 0 && data.held === 0) {
        try {
          const added = await get<Page<{ kind: string }>>("/api/added", { limit: 20 });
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

  useEffect(() => {
    const seq = ++loadSeq.current;
    (async () => {
      const { twin } = await getStatus();
      if (!mounted.current || loadSeq.current !== seq) return;
      if (!twin) return setLoaded({ state: "none" });
      const all = async (kind: string) => {
        const items: FactRow[] = [];
        let after: string | undefined;
        do {
          const page: Page<FactRow> = await get<Page<FactRow>>("/api/facts", { kind, limit: 200, after });
          items.push(...page.items);
          after = page.next ?? undefined;
        } while (after);
        return items;
      };
      const [themes, spansRes, ...did] = await Promise.all([get<Theme[]>("/api/themes"), fetchSpans(), ...DID.map(all)]);
      if (!mounted.current || loadSeq.current !== seq) return;
      const isTied = tiedCheck(spansRes);
      setSpansLoaded(spansRes);
      setShown(themes.filter((t) => ribbonFor(t) && !isTied(t)).slice(0, SHOWN).map((t) => t.link));
      setLoaded({ state: "ready", twin, themes, did: did.flat().filter((f) => !f.withdrawn) });
    })().catch((error: unknown) => {
      if (!mounted.current || loadSeq.current !== seq) return;
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      if (error instanceof ApiError && error.code === "newer_format") return setLoaded({ state: "newer" });
      if (error instanceof ApiError && error.code === "no_twin") return setLoaded({ state: "none" });
      setLoaded({ state: "failed", why: whyNotOpen(error) });
    });
    return () => {
      if (loadSeq.current === seq) loadSeq.current += 1;
    };
  }, [fetchSpans, onSessionEnded, tiedCheck]);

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
        const more = loaded.themes.filter((t) => ribbonFor(t) && !isTied(t) && !kept.includes(t.link)).slice(0, SHOWN - kept.length).map((t) => t.link);
        return [...kept, ...more];
      });
    }
    return res.state === "ready";
  }, [fetchSpans, loaded, tiedCheck]);

  const themes = loaded.state === "ready" ? loaded.themes : [];
  const isTied = useMemo(() => tiedCheck(spansLoaded), [spansLoaded, tiedCheck]);

  // A claim's link: pick its moment, and show its theme if it was not among the five.
  useEffect(() => {
    if (!at || loaded.state !== "ready") return;
    const owner = loaded.themes.find((t) => t.moments.some((m) => m.link === at));
    if (!owner) return;
    setShown((list) => (list.includes(owner.link) ? list : [...list, owner.link]));
    setTheme(owner.link);
    setPicked({ theme: owner.link, link: at });
    const date = owner.moments.find((m) => m.link === at)?.date;
    if (date) setFocus(when(date)!.t);
  }, [at, loaded]);

  const pick = useCallback((p: Pick, date: string | null) => {
    setPicked(p);
    setTheme(p.theme);
    if (date) setFocus(when(date)!.t);
  }, []);

  const rescale = (next: Scale) => {
    if (next === scale) return;
    setZoom(DEPTH[next] > DEPTH[scale] ? "mo-closer" : "mo-further");
    setScale(next);
  };

  const close = useCallback(() => {
    setOpen(null);
    const el = opener.current?.isConnected
      ? opener.current
      : openerId.current
        ? document.querySelector<HTMLElement>(`[data-explain="${CSS.escape(openerId.current)}"]`)
        : null;
    if (el) focusQuietly(el);
    else if (openerId.current) focusQuietly(document.getElementById("yu-h"));
    opener.current = null;
    openerId.current = null;
  }, []);
  const closeBar = useCallback((returnTo?: HTMLElement | null) => {
    setOpen(null);
    opener.current = null;
    openerId.current = null;
    if (returnTo?.isConnected) returnTo.focus();
  }, []);
  const openSource = (link: string, from: HTMLElement) => {
    opener.current = from;
    openerId.current = null;
    setOpen({ link, id: null, fromBar: false });
  };
  const openBar = (req: OpenBarRequest) => {
    opener.current = req.opener;
    openerId.current = req.id;
    setOpen({ link: req.link, id: req.id, about: req.about, fromBar: req.fromBar });
  };

  const refreshTimeline = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const { twin } = await getStatus();
      if (!mounted.current || loadSeq.current !== seq) return;
      if (!twin) return setLoaded({ state: "none" });
      const all = async (kind: string) => {
        const items: FactRow[] = [];
        let after: string | undefined;
        do {
          const page: Page<FactRow> = await get<Page<FactRow>>("/api/facts", { kind, limit: 200, after });
          items.push(...page.items);
          after = page.next ?? undefined;
        } while (after);
        return items;
      };
      const [themes, spansRes, ...did] = await Promise.all([get<Theme[]>("/api/themes"), fetchSpans(), ...DID.map(all)]);
      if (!mounted.current || loadSeq.current !== seq) return;
      const isTied = tiedCheck(spansRes);
      setSpansLoaded(spansRes);
      setShown((current) => {
        const kept = current.filter((link) => {
          const found = themes.find((t) => t.link === link);
          return found ? ribbonFor(found) && !isTied(found) : false;
        });
        if (kept.length >= SHOWN) return kept;
        const more = themes.filter((t) => ribbonFor(t) && !isTied(t) && !kept.includes(t.link)).slice(0, SHOWN - kept.length).map((t) => t.link);
        return [...kept, ...more];
      });
      setLoaded({ state: "ready", twin, themes, did: did.flat().filter((f) => !f.withdrawn) });
    } catch (error: unknown) {
      if (!mounted.current || loadSeq.current !== seq) return;
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setSpansLoaded({ state: "error" });
    }
  }, [fetchSpans, onSessionEnded, tiedCheck]);

  const mirror = loaded.state === "ready" && loaded.twin.mode === "mirror";
  return (
    <>
      <h1>Your life, and what keeps coming back</h1>
      {loaded.state === "loading" && <p role="status">Opening your twin…</p>}
      {loaded.state === "none" && <State kind="no_twin" />}
      {loaded.state === "newer" && <State kind="newer_format" />}
      {loaded.state === "failed" && (
        <p role="alert" className="mo-appear">
          {loaded.why}
        </p>
      )}
      {loaded.state === "ready" && (
        <div className="timeline mo-appear">
          {mirror && <State kind="mirror" />}
          <Drawn
            themes={themes}
            did={loaded.did}
            spansLoaded={spansLoaded}
            isTied={isTied}
            mirror={mirror}
            openId={open?.id ?? null}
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
      {open && (
        <SourcePanel
          link={open.link}
          about={open.about}
          canAnswer={open.about ? false : undefined}
          fromBar={open.fromBar}
          mirror={mirror}
          onChanged={() => void refreshTimeline()}
          onForgotten={() => void refreshTimeline()}
          onClose={close}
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
  shown: string[];
  scale: Scale;
  zoom: "" | "mo-closer" | "mo-further";
  focus: number | null;
  theme: string | null;
  picked: Pick | null;
  onScale: (scale: Scale) => void;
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
  const { themes, did, spansLoaded, isTied, mirror, openId, shown, scale, zoom, focus, theme, picked, onScale, onFocus, onTheme, onPick, onShow, onOpen, onOpenBar, onCloseBar, onRetrySpans, onSessionEnded } = props;
  const ribbons = useMemo(() => shown.map((link) => themes.find((t) => t.link === link)).filter((t): t is Theme => t !== undefined), [shown, themes]);
  const { bars, undated: notDrawn } = useMemo(() => barsOf(did), [did]);

  // The years run from the first dated thing to the last one on file. A bar whose end is not on file adds no year.
  const span = useMemo(() => {
    const years: number[] = [];
    for (const bar of bars) {
      years.push(new Date(bar.start).getUTCFullYear());
      if (bar.end !== null) years.push(new Date(bar.end - 1).getUTCFullYear());
    }
    for (const t of themes) for (const m of t.moments) if (m.date) years.push(Number(yearOf(m.date)));
    if (spansLoaded.state === "ready") {
      for (const row of spansLoaded.data.rows) {
        for (const s of row.spans) {
          if (s.from) years.push(Number(yearOf(s.from)));
          if (s.to && s.end === "known") years.push(Number(yearOf(s.to)));
        }
      }
    }
    return years.length ? { first: Math.min(...years), last: Math.max(...years) } : null;
  }, [bars, themes, spansLoaded]);

  const latest = useMemo(() => {
    const dates = ribbons.flatMap((t) => t.moments.flatMap((m) => (m.date ? [when(m.date)!.t] : [])));
    return dates.length ? Math.max(...dates) : span ? Date.UTC(span.last, 0, 1) : 0;
  }, [ribbons, span]);

  const undated = useMemo(() => {
    const pieces = new Map<string, { moment: Moment; themes: string[] }>();
    for (const t of themes) {
      for (const m of t.moments) {
        if (m.date !== null) continue;
        const piece = pieces.get(m.link) ?? { moment: m, themes: [] };
        piece.themes.push(t.name);
        pieces.set(m.link, piece);
      }
    }
    return [...pieces.values()];
  }, [themes]);

  const workKinds = useMemo(() => new Map(did.map((f) => [f.link, f.kind])), [did]);

  return (
    <>
      {span ? (
        <Chart
          ribbons={ribbons}
          bars={bars}
          workKinds={workKinds}
          spansLoaded={spansLoaded}
          mirror={mirror}
          openId={openId}
          win={windowOf(scale, focus ?? latest, span.first, span.last)}
          scale={scale}
          zoom={zoom}
          theme={theme}
          picked={picked}
          onScale={onScale}
          onStep={(by) => onFocus(step(scale, focus ?? latest, by))}
          onTheme={onTheme}
          onPick={onPick}
          onOpenBar={onOpenBar}
          onCloseBar={onCloseBar}
          onRetrySpans={onRetrySpans}
          onSessionEnded={onSessionEnded}
        />
      ) : (
        <>
          <YearsOfUse
            loaded={spansLoaded}
            workKinds={workKinds}
            mode="list"
            win={null}
            mirror={mirror}
            openId={openId}
            onOpen={onOpenBar}
            onCloseOpen={onCloseBar}
            onRetry={onRetrySpans}
            onSessionEnded={onSessionEnded}
          />
          <p>Nothing on file has a date yet, so there are no years to show. That does not mean nothing happened.</p>
        </>
      )}
      {notDrawn.length > 0 && (
        <p className="soft">
          {notDrawn.length.toLocaleString("en")} of what you did has no date, so it is not drawn: {notDrawn.map(nameOf).join("; ")}.
        </p>
      )}
      <div className="tl-below">
        <MomentWords themes={themes} picked={picked} onOpen={onOpen} onSessionEnded={onSessionEnded} />
        <ThemeAbout theme={themes.find((t) => t.link === theme) ?? null} />
      </div>
      <AddTheme themes={themes} shown={shown} isTied={isTied} onShow={onShow} />
      <Undated pieces={undated} onOpen={onOpen} />
    </>
  );
}

interface ChartProps {
  ribbons: Theme[];
  bars: Bar[];
  workKinds: ReadonlyMap<string, FactRow["kind"]>;
  spansLoaded: SpansLoaded;
  mirror: boolean;
  openId: string | null;
  win: Window;
  scale: Scale;
  zoom: "" | "mo-closer" | "mo-further";
  theme: string | null;
  picked: Pick | null;
  onScale: (scale: Scale) => void;
  onStep: (by: number) => void;
  onTheme: (link: string) => void;
  onPick: (p: Pick, date: string | null) => void;
  onOpenBar: (req: OpenBarRequest) => void;
  onCloseBar: (returnTo?: HTMLElement | null) => void;
  onRetrySpans: () => Promise<boolean>;
  onSessionEnded: () => void;
}

function Chart({ ribbons, bars, workKinds, spansLoaded, mirror, openId, win, scale, zoom, theme, picked, onScale, onStep, onTheme, onPick, onOpenBar, onCloseBar, onRetrySpans, onSessionEnded }: ChartProps) {
  const stretch = useRef<SVGGElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  // A phone gets the same years as a list, newest first, as the map does; the chart is one press away.
  const phone = usePhone();
  const wide = useWide();
  const [chosen, setChosen] = useState<"chart" | "list" | null>(null);
  const view = chosen ?? (phone ? "list" : "chart");
  const x = (t: number) => LEFT + ((Math.min(Math.max(t, win.start), win.end) - win.start) / (win.end - win.start)) * (RIGHT - LEFT);
  const inWin = (t: number) => t >= win.start && t < win.end;

  const seen = bars.filter((b) => b.start < win.end && (b.end === null || b.end > win.start) && (b.fact.kind !== "certification" || when(b.fact.validFrom)!.known >= win.needs));
  const lanes = seen.length ? Math.max(...seen.map((b) => b.lane)) + 1 : 0;
  const barsTop = 60;
  const splitChart = wide && view === "chart";
  const cameRow = splitChart ? 40 : ROW;
  const cameThick = splitChart ? 18 : THICK;
  const topHeight = barsTop + Math.max(lanes, 1) * LANE + 6;
  const cameTop = splitChart ? 18 : barsTop + Math.max(lanes, 1) * LANE + 20;
  const ribbonsTop = splitChart ? cameTop + 10 : cameTop + 16;
  const bottomHeight = ribbonsTop + Math.max(ribbons.length, 1) * cameRow + 8;
  const height = bottomHeight;

  // Moments per period, the only thing a ribbon's thickness says.
  const counts = ribbons.map((t) =>
    win.periods.map((p) => t.moments.filter((m) => m.date !== null && when(m.date)!.known >= win.needs && when(m.date)!.t >= p.start && when(m.date)!.t < p.end).length),
  );
  const most = Math.max(1, ...counts.flat());

  const dots = ribbons.map((t, row) => {
    const placed: number[] = [];
    return t.moments
      .filter((m) => m.date !== null && when(m.date)!.known >= win.needs && inWin(when(m.date)!.t))
      .map((m) => {
        let cx = x(when(m.date!)!.t);
        while (placed.some((p) => Math.abs(p - cx) < 6)) cx += 6;
        placed.push(cx);
        return { theme: t, moment: m, cx, cy: ribbonsTop + row * cameRow + cameRow / 2, key: `${t.link}|${m.link}` };
      });
  });
  const pin = picked ? dots.flat().find((d) => d.theme.link === picked.theme && d.moment.link === picked.link) : undefined;

  // On a narrow window the chart is wider than the page: open it on the newest end, where the latest life is.
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && box.scrollWidth > box.clientWidth) box.scrollLeft = box.scrollWidth;
  }, [scale, win.label]);

  useLayoutEffect(() => {
    stretch.current?.style.setProperty("--mo-x", `${pin?.cx ?? (LEFT + RIGHT) / 2}px`);
  });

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

  const units = scale === "years" ? plural(win.periods.length, "year", "years") : scale === "months" ? `${win.periods.length} months of ${win.label}` : `${win.periods.length} days of ${win.label}`;
  const label = `${units}: what you did, and how often ${plural(ribbons.length, "theme", "themes")} came up`;
  const yearsWin = useMemo(() => ({ label: win.label, periods: win.periods, start: win.start, end: win.end, scale }), [win, scale]);

  const didBars = seen.map((bar) => {
    const x1 = x(bar.start);
    const x2 = bar.end === null ? RIGHT : x(bar.end);
    const y = barsTop + bar.lane * LANE;
    const id = `tl-bar-${bar.fact.link.replace(/\W/g, "-")}`;
    const range = rangeOf(bar.fact);
    return (
      <g key={bar.fact.link} data-work={bar.fact.link} className={openEnd(bar) ? "tl-bar tl-open" : "tl-bar"}>
        <title>{`${nameOf(bar.fact)}, ${range}`}</title>
        <clipPath id={id}>
          <rect x={x1} y={y} width={bar.fact.kind === "certification" ? Math.max(RIGHT - x1, 1) : Math.max(x2 - x1, 1)} height={BAR} />
        </clipPath>
        {bar.fact.kind === "certification" ? <circle className="job" cx={x1} cy={y + BAR / 2} r={6} /> : <rect className="job" x={x1} y={y} width={Math.max(x2 - x1, 1)} height={BAR} rx="4" />}
        <text className="tl-job-name" x={x1 + 8} y={y + 20} clipPath={`url(#${id})`}>
          {nameOf(bar.fact)}
        </text>
      </g>
    );
  });

  const cameUpBody = (
    <>
      <text className="lab" x="0" y={cameTop}>
        What came up
      </text>
      <g ref={stretch} key={`${scale}|${win.start}`} className={`tl-ribbons ${zoom}`.trim()} aria-hidden="true">
        {ribbons.map((t, row) => (
          <path key={t.link} className={t.link === theme ? "tl-ribbon is-picked" : "tl-ribbon"} d={ribbonPath(win, x, counts[row]!, most, ribbonsTop + row * cameRow + cameRow / 2, cameThick)} />
        ))}
      </g>
      {ribbons.map((t, row) => {
        const n = counts[row]!.reduce((a, b) => a + b, 0);
        const cy = ribbonsTop + row * cameRow + cameRow / 2;
        return (
          <g
            key={t.link}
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
            <rect className="hit" x="0" y={cy - cameRow / 2} width={W} height={cameRow} />
            <line className="tl-base" x1={LEFT} x2={RIGHT} y1={cy} y2={cy} />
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
    </>
  );

  return (
    <>
      {!wide && (
        <>
          <p className="yu-to-years">
            <a
              className="to-years"
              href="#tl-years-view"
              onClick={(e) => {
                e.preventDefault();
                const target = document.getElementById("tl-years-view");
                target?.scrollIntoView?.({ block: "start" });
                target?.focus();
              }}
            >
              Skip to your jobs, year by year
            </a>
          </p>
          <YearsOfUse
            loaded={spansLoaded}
            workKinds={workKinds}
            mode="list"
            win={yearsWin}
            mirror={mirror}
            openId={openId}
            onOpen={onOpenBar}
            onCloseOpen={onCloseBar}
            onRetry={onRetrySpans}
            onSessionEnded={onSessionEnded}
          />
        </>
      )}
      <div id="tl-years-view" tabIndex={-1}>
        <Tabs
          label="Show"
          tabs={[
            { id: "chart", label: "Chart" },
            { id: "list", label: "List" },
          ]}
          on={view}
          onPick={setChosen}
        />
      </div>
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
      {wide && view === "list" && (
        <YearsOfUse
          loaded={spansLoaded}
          workKinds={workKinds}
          mode="list"
          win={yearsWin}
          mirror={mirror}
          openId={openId}
          onOpen={onOpenBar}
          onCloseOpen={onCloseBar}
          onRetry={onRetrySpans}
          onSessionEnded={onSessionEnded}
        />
      )}
      {view === "list" ? (
        <PeriodList ribbons={ribbons} bars={bars} win={win} scale={scale} units={units} theme={theme} picked={picked} onTheme={onTheme} onPick={onPick} />
      ) : splitChart ? (
        <div className="tl-scroll tl-scroll-split" ref={scroller}>
          <div className="tl-chart-wrap" role="group" aria-label={label}>
            <svg className="tl-chart tl-chart-top" viewBox={`0 0 ${W} ${topHeight}`}>
              {win.periods.map((p, i) => (
                <g key={p.start}>
                  <line className="tl-grid" x1={x(p.start)} x2={x(p.start)} y1={26} y2={topHeight} />
                  {(scale !== "days" || i % 2 === 0 || win.periods.length < 20) && (
                    <text className="yr" x={x(p.start) + 4} y={18}>
                      {p.label}
                    </text>
                  )}
                </g>
              ))}
              <text className="lab" x="0" y={barsTop + 20}>
                What you did
              </text>
              {didBars}
            </svg>
            <YearsOfUse
              loaded={spansLoaded}
              workKinds={workKinds}
              mode="chart"
              win={yearsWin}
              mirror={mirror}
              openId={openId}
              onOpen={onOpenBar}
              onCloseOpen={onCloseBar}
              onRetry={onRetrySpans}
              onSessionEnded={onSessionEnded}
            />
            <svg ref={svg} id="tl-came-up" tabIndex={-1} className="tl-chart tl-chart-bottom" viewBox={`0 0 ${W} ${bottomHeight}`}>
              <defs>
                <clipPath id="tl-names">
                  <rect x="0" y="0" width={LEFT - 8} height={bottomHeight} />
                </clipPath>
              </defs>
              {win.periods.map((p) => (
                <line key={p.start} className="tl-grid" x1={x(p.start)} x2={x(p.start)} y1={0} y2={bottomHeight} />
              ))}
              {cameUpBody}
            </svg>
          </div>
        </div>
      ) : (
      <>
      <p className="tl-slide soft">Slide the chart sideways to see every year. It opens on the newest.</p>
      <div className="tl-scroll" ref={scroller}>
        <svg ref={svg} className="tl-chart" viewBox={`0 0 ${W} ${height}`} role="group" aria-label={label}>
          <defs>
            <clipPath id="tl-names">
              <rect x="0" y="0" width={LEFT - 8} height={height} />
            </clipPath>
          </defs>
          {win.periods.map((p, i) => (
            <g key={p.start}>
              <line className="tl-grid" x1={x(p.start)} x2={x(p.start)} y1={26} y2={height} />
              {(scale !== "days" || i % 2 === 0 || win.periods.length < 20) && (
                <text className="yr" x={x(p.start) + 4} y={18}>
                  {p.label}
                </text>
              )}
            </g>
          ))}
          <text className="lab" x="0" y={barsTop + 20}>
            What you did
          </text>
          {didBars}
          {cameUpBody}
        </svg>
        {/* On a narrow window the names stay at the left edge while the years slide under them. */}
        <svg className="tl-pinned" viewBox={`0 0 ${LEFT} ${height}`} aria-hidden="true">
          <rect className="tl-pinned-bg" x="0" y="0" width={LEFT} height={height} />
          <text className="lab" x="0" y={barsTop + 20}>
            What you did
          </text>
          <text className="lab" x="0" y={cameTop}>
            What came up
          </text>
          {ribbons.map((t, row) => (
            <text key={t.link} className={t.link === theme ? "tl-name is-picked" : "tl-name"} x="0" y={ribbonsTop + row * ROW + ROW / 2 + 5} clipPath="url(#tl-names)">
              {t.name}
            </text>
          ))}
        </svg>
      </div>
      </>
      )}
      {view === "chart" && (
      <div className="tl-table">
        <table>
          <caption>The same years and themes, as a table: moments in each period</caption>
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
            {win.periods.map((p, i) => (
              <tr key={p.start}>
                <th scope="row">{periodName(scale, win, i)}</th>
                <td>
                  {bars
                    .filter((b) => b.start < p.end && (b.end === null || b.end > p.start) && (b.fact.kind !== "certification" || when(b.fact.validFrom)!.known >= win.needs))
                    .map((b) => nameOf(b.fact))
                    .join("; ")}
                </td>
                {counts.map((c, row) => (
                  <td key={ribbons[row]!.link}>{c[i]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </>
  );
}

interface PeriodListProps {
  ribbons: Theme[];
  bars: Bar[];
  win: Window;
  scale: Scale;
  units: string;
  theme: string | null;
  picked: Pick | null;
  onTheme: (link: string) => void;
  onPick: (p: Pick, date: string | null) => void;
}

/** The chart's periods as a list, newest first: what the owner did, then what came up and its moments. */
function PeriodList({ ribbons, bars, win, scale, units, theme, picked, onTheme, onPick }: PeriodListProps) {
  const [open, setOpen] = useState<string | null>(null);
  const periods = win.periods.map((p, i) => {
    const did = bars.filter((b) => b.start < p.end && (b.end === null || b.end > p.start) && (b.fact.kind !== "certification" || when(b.fact.validFrom)!.known >= win.needs));
    const came = ribbons
      .map((t) => ({ theme: t, moments: t.moments.filter((m) => m.date !== null && when(m.date)!.known >= win.needs && when(m.date)!.t >= p.start && when(m.date)!.t < p.end) }))
      .filter((c) => c.moments.length > 0);
    return { period: p, name: periodName(scale, win, i), did, came };
  });
  const filled = periods.filter((p) => p.did.length > 0 || p.came.length > 0).reverse();
  const empty = periods.length - filled.length;
  const unit = scale === "years" ? ["year", "years"] : scale === "months" ? ["month", "months"] : ["day", "days"];

  return (
    <>
      {filled.length === 0 ? (
        <p>Nothing on file has a date in {win.label}.</p>
      ) : (
        <ol className="tl-list" aria-label={`${units}, newest first`}>
          {filled.map(({ period, name, did, came }) => (
            <li key={period.start}>
              <h2 className="tl-list-when">{name}</h2>
              {did.length > 0 && (
                <>
                  <h3 className="tl-list-lab">What you did</h3>
                  <ul className="tl-list-did">
                    {did.map((b) => (
                      <li key={b.fact.link} className={openEnd(b) ? "tl-open" : undefined}>
                        <span className="fact-name">{nameOf(b.fact)}</span> <span className="soft">{rangeOf(b.fact)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {came.length > 0 && (
                <>
                  <h3 className="tl-list-lab">What came up</h3>
                  <ul className="tl-list-came">
                    {came.map(({ theme: t, moments }) => {
                      const key = `${period.start}|${t.link}`;
                      const expanded = open === key || (open === null && picked !== null && picked.theme === t.link && moments.some((m) => m.link === picked.link));
                      return (
                        <li key={t.link}>
                          <button
                            type="button"
                            className={t.link === theme ? "row-button mo-press is-picked" : "row-button mo-press"}
                            aria-expanded={expanded}
                            onClick={() => {
                              setOpen(expanded ? "" : key);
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
                </>
              )}
            </li>
          ))}
        </ol>
      )}
      {filled.length > 0 && empty > 0 && (
        <p className="soft">
          {plural(empty, unit[0]!, unit[1]!)} of {win.label} {empty === 1 ? "has" : "have"} nothing on file, so {empty === 1 ? "it is" : "they are"} not listed.
        </p>
      )}
    </>
  );
}

/** A smooth band around its middle line, half as thick above as below, from the moments in each period. */
function ribbonPath(win: Window, x: (t: number) => number, counts: number[], most: number, y: number, thick = THICK): string {
  const pts = [{ x: LEFT, h: 0 }, ...win.periods.map((p, i) => ({ x: (x(p.start) + x(p.end)) / 2, h: (counts[i]! / most) * (thick / 2) })), { x: RIGHT, h: 0 }];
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
  return `M${LEFT},${y} ${edge(pts, -1)} L${r(back[0]!.x)},${y} ${edge(back, 1)} Z`;
}

function MomentWords({ themes, picked, onOpen, onSessionEnded }: { themes: Theme[]; picked: Pick | null; onOpen: (link: string, from: HTMLElement) => void; onSessionEnded: () => void }) {
  const [found, setFound] = useState<{ link: string; opened: Opened | null; failed: boolean } | null>(null);
  const link = picked?.link ?? null;

  useEffect(() => {
    if (!link) return;
    let live = true;
    setFound({ link, opened: null, failed: false });
    get<Opened>("/api/open", { link })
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
            First came up in {yearOf(theme.first)}, most often in {theme.peak?.year}, last in {yearOf(theme.last)}.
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

function Undated({ pieces, onOpen }: { pieces: Array<{ moment: Moment; themes: string[] }>; onOpen: (link: string, from: HTMLElement) => void }) {
  const [listed, setListed] = useState(false);
  if (pieces.length === 0) return null;
  return (
    <div className="tl-undated">
      <button type="button" className="btn mo-press" aria-expanded={listed} onClick={() => setListed((v) => !v)}>
        {pieces.length === 1 ? "1 piece has no date" : `${pieces.length.toLocaleString("en")} pieces have no date`}: they stand in no year. {listed ? "Hide them" : "List them"}
      </button>
      {listed && (
        <ul className="tl-undated-list mo-appear" aria-label="Without a date">
          {pieces.map(({ moment, themes }) => (
            <li key={moment.link}>
              <span>
                {sourceSays(moment)} · {themes.join(", ")}
              </span>{" "}
              <button type="button" className="btn mo-press" onClick={(e) => onOpen(moment.link, e.currentTarget)}>
                Open
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
