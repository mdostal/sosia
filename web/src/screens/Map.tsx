// The map of skills and knowledge (ap-28): what the owner is made of, as words.
// A bigger word comes up more, a thicker line means two meet more often, a solid
// outline means strong evidence (the owner said it, or something to show) and a dashed
// one weaker, and a tick means the owner said yes. Words stay where they are: the layout
// is worked out, never simulated. The list holds the same words, numbers and connections.
// Nothing here changes a fact. "Strong, but hardly shown" (ap-29) may make a suggestion that waits for the
// owner's yes, or keep the owner's choices about the two lists. Unknown is "not on file", never "no".
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { ApiError, get, send, type Connection, type HardlyShown, type PieceState, type Reason, type Status, type Theme } from "../api.ts";
import { useCopy, useFollow } from "../follow.ts";
import { sourceCalled } from "../parts/card-words.ts";
import { getStatus, whyNotOpen } from "../parts/cannot-open.ts";
import { useFocusKept } from "../parts/focus-kept.ts";
import { fontSize, GAP, layout, MAX_WORDS, NARROW, pill, WIDE, WIDE_FROM, type Layout, type Placed } from "../parts/layout.ts";
import { Mark, SureMark } from "../parts/Marks.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { State } from "../parts/State.tsx";
import type { SureState } from "../parts/states.ts";
import { Tabs } from "../parts/Tabs.tsx";
import { day } from "../parts/Turns.tsx";
import { openHref } from "../route.ts";

/** At most this many lines before a word is picked: more is a hairball. */
export const MAX_LINES = 40;
const PROOF_SAYS: Record<Theme["proof"], string> = { 0: "Only mentioned", 1: "On a profile or in a document", 2: "You said it", 3: "There is something to show" };
/** Not on the map: the owner said no, or took it back. The list still has them. */
const OFF_MAP = new Set<Theme["answer"]>(["denied by the owner", "withdrawn"]);

type Twin = { state: "loading" } | { state: "none" } | { state: "newer" } | { state: "failed"; why: string } | { state: "ready"; twin: Status };
type Data = { state: "loading" } | { state: "failed"; why: string } | { state: "ready"; themes: Theme[]; connections: Connection[] };
type Picked = { word: string } | { line: string } | null;
type Hidden = { state: "loading" } | { state: "failed" } | { state: "ready"; list: HardlyShown };
type OnOpen = (link: string, from: HTMLElement) => void;

const weightOf = (theme: Theme): number => theme.moments.length;
const proven = (theme: Theme): boolean => theme.answer === "proven";
/** The outline shows how strong the evidence is, nothing else: the owner's yes has its own tick. */
const strongEvidence = (theme: Theme): boolean => theme.proof >= 2;
/** The outline in words, for the label: which outline, and the proof it stands for. Never "strong", which is isStrong(). */
const outlineSays = (theme: Theme): string => `${strongEvidence(theme) ? "solid" : "dashed"} outline: ${PROOF_SAYS[theme.proof].toLowerCase()}`;
const lineKey = (c: Connection): string => `${c.a.link} ${c.b.link}`;
const together = (c: Connection): number => c.reasons.filter((r) => r.why !== "edge" && r.why !== "close in meaning").length;
const year = (iso: string | null): string | null => (iso ? iso.slice(0, 4) : null);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** How two are joined, in words: times together, and a link on file. */
function joined(c: Connection): string {
  const times = together(c);
  const edge = c.reasons.some((r) => r.why === "edge");
  const parts = [times ? `together ${plural(times, "time")}` : "", edge ? "linked on file" : ""].filter(Boolean);
  return parts.join(", ") || plural(c.reasons.length, "reason");
}

/** The name of where it came from: a recording reads as one, a document by its name. */
const sourceName = ({ source, sourceName: name }: { source: string; sourceName?: string | null }): string => name ?? sourceCalled(source).replace(/^(Recording|A paper|Your own word)/, (word) => word.toLowerCase());

function edgeSureState(state: PieceState): SureState {
  if (state === "yes") return "yes";
  if (state === "taken_in") return "auto";
  if (state === "held") return "held";
  if (state === "denied") return "youno";
  return "waiting";
}

function reasonSays(reason: Reason): string {
  if (reason.why === "same passage") return `In the same passage of ${sourceName(reason)}${reason.date ? `, ${day(reason.date)}` : ""}`;
  if (reason.why === "within 10 turns") return `${plural(reason.turns, "turn")} apart in ${sourceName(reason)}${reason.date ? `, ${day(reason.date)}` : ""}`;
  if (reason.why === "same document") return `In the same document, ${sourceName(reason)}`;
  if (reason.why === "edge") {
    const base = `On file: ${reason.relation.replace(/_/g, " ")}${reason.rationale ? `. ${reason.rationale}` : ""}`;
    return reason.state ? base : `${base} (${reason.confirmation.replace(/_/g, " ")})`;
  }
  return "Close in meaning, found by meaning, not by words";
}

function ReasonItem({ reason, onOpen }: { reason: Reason; onOpen: OnOpen }) {
  return (
    <>
      <SourceLink link={reason.link} onOpen={onOpen}>
        {reasonSays(reason)}
      </SourceLink>
      {reason.why === "edge" && reason.state && (
        <>
          {" "}
          <SureMark state={edgeSureState(reason.state)} />
          {reason.state === "gigradar" && <span className="mk-plain soft"> From GigRadar</span>}
        </>
      )}
    </>
  );
}

/** The years the slider stops at, from the first dated moment to the last. */
function yearsOf(themes: Theme[]): string[] {
  const dated = themes.flatMap((t) => [year(t.first), year(t.last)]).filter((y): y is string => y !== null);
  if (dated.length === 0) return [];
  const from = Number(dated.reduce((a, b) => (a < b ? a : b)));
  const to = Number(dated.reduce((a, b) => (a > b ? a : b)));
  return Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
}

export function SkillMap({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [twin, setTwin] = useState<Twin>({ state: "loading" });
  const [today, setToday] = useState<Data>({ state: "loading" });
  const [then, setThen] = useState<Data | null>(null);
  const [until, setUntil] = useState<string | null>(null);
  const [view, setView] = useState<"map" | "list">("map");
  const [picked, setPicked] = useState<Picked>(null);
  const [centre, setCentre] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Hidden>({ state: "loading" });
  const opener = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const failed = useCallback(
    (error: unknown, fallback: () => void) => {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      fallback();
    },
    [onSessionEnded],
  );

  /** One more for each time the records changed hands: what is drawn stays until the new one is there, or for good. */
  const [again, setAgain] = useState(0);
  /** A paper was held, let go or forgotten in the open source: what was drawn before may say what only it gave, so it does not stay. */
  const held = useRef(false);
  const papersChanged = useCallback(() => {
    held.current = true;
    setAgain((n) => n + 1);
  }, []);
  useFollow(() => setAgain((n) => n + 1), twin.state === "failed" || today.state === "failed" || hidden.state === "failed" || then?.state === "failed");
  useEffect(() => {
    let live = true;
    const show = (next: Twin) => setTwin((was) => (was.state === "ready" ? was : next));
    getStatus()
      .then(({ twin }) => live && setTwin(twin ? { state: "ready", twin } : { state: "none" }))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "newer_format") return show({ state: "newer" });
        if (error instanceof ApiError && error.code === "no_twin") return show({ state: "none" });
        failed(error, () => show({ state: "failed", why: whyNotOpen(error) }));
      });
    return () => {
      live = false;
    };
  }, [failed, again]);

  const ready = twin.state === "ready";
  useEffect(() => {
    if (!ready) return;
    let live = true;
    Promise.all([get<Theme[]>("/api/themes"), get<Connection[]>("/api/connections")])
      .then(([themes, connections]) => live && setToday({ state: "ready", themes, connections }))
      .catch((error: unknown) => live && failed(error, () => setToday((was) => (was.state === "ready" && !held.current ? was : { state: "failed", why: whyNotOpen(error) }))));
    return () => {
      live = false;
    };
  }, [ready, failed, again]);

  useEffect(() => {
    if (!ready) return;
    let live = true;
    get<HardlyShown>("/api/hardly-shown")
      .then((list) => live && setHidden({ state: "ready", list }))
      .catch((error: unknown) => live && failed(error, () => setHidden((was) => (was.state === "ready" && !held.current ? was : { state: "failed" }))));
    return () => {
      live = false;
    };
  }, [ready, failed, again]);
  const hiddenLinks = useMemo(() => new Set(hidden.state === "ready" ? hidden.list.skills.map((s) => s.link) : []), [hidden]);

  const drawnUntil = useRef<string | null>(null);
  // Going back in time asks again with `until`: only what was on file by then is counted.
  useEffect(() => {
    const moved = drawnUntil.current !== until;
    drawnUntil.current = until;
    if (until === null) return setThen(null);
    let live = true;
    if (moved) setThen({ state: "loading" });
    Promise.all([get<Theme[]>("/api/themes", { until }), get<Connection[]>("/api/connections", { until })])
      .then(([themes, connections]) => live && setThen({ state: "ready", themes, connections }))
      .catch((error: unknown) => live && failed(error, () => setThen((was) => (was?.state === "ready" && !held.current ? was : { state: "failed", why: whyNotOpen(error) }))));
    return () => {
      live = false;
    };
  }, [until, failed, again]);

  useFocusKept(again, today, () => heading.current);

  const onOpen: OnOpen = useCallback((link, from) => {
    opener.current = from;
    setOpen(link);
  }, []);
  const close = useCallback(() => {
    setOpen(null);
    (opener.current?.isConnected ? opener.current : heading.current)?.focus();
  }, []);

  const mirror = useCopy(ready && twin.twin.mode === "mirror");
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        What you are made of
      </h1>
      {twin.state === "loading" && <p role="status">Opening your twin…</p>}
      {twin.state === "none" && <State kind="no_twin" />}
      {twin.state === "newer" && <State kind="newer_format" />}
      {(twin.state === "failed" || today.state === "failed") && (
        <p role="alert" className="mo-appear">
          {twin.state === "failed" ? twin.why : today.state === "failed" && today.why}
        </p>
      )}
      {ready && today.state === "loading" && <p role="status">Drawing the map…</p>}
      {ready && today.state === "ready" && (
        <div className="skill-map mo-appear">
          {mirror && <State kind="mirror" />}
          {today.themes.length === 0 ? (
            <p>Nothing on file to map yet. Skills, roles and projects come up here once they are in the twin.</p>
          ) : (
            <Drawn
              today={today}
              then={then}
              until={until}
              onUntil={(y) => {
                setUntil(y);
                setPicked(null);
              }}
              view={view}
              onView={setView}
              picked={picked}
              onPick={setPicked}
              centre={centre}
              onCentre={setCentre}
              onOpen={onOpen}
              hidden={hiddenLinks}
            />
          )}
          <HardlyShownPanel hidden={hidden} mirror={mirror} onChange={(list) => setHidden({ state: "ready", list })} onOpen={onOpen} onSessionEnded={onSessionEnded} />
          <p className="soft footnote">“Not on file” does not mean no. It means nothing in the twin says it yet.</p>
        </div>
      )}
      {open && <SourcePanel link={open} mirror={mirror} onPapers={papersChanged} onClose={close} onSessionEnded={onSessionEnded} />}
    </>
  );
}

interface DrawnProps {
  today: Extract<Data, { state: "ready" }>;
  then: Data | null;
  until: string | null;
  onUntil: (year: string | null) => void;
  view: "map" | "list";
  onView: (view: "map" | "list") => void;
  picked: Picked;
  onPick: (picked: Picked) => void;
  centre: string | null;
  onCentre: (link: string | null) => void;
  onOpen: OnOpen;
  /** Strong, but hardly shown: these get the thick ink outline. */
  hidden: ReadonlySet<string>;
}

function Drawn({ today, then, until, onUntil, view, onView, picked, onPick, centre, onCentre, onOpen, hidden }: DrawnProps) {
  const years = useMemo(() => yearsOf(today.themes), [today.themes]);
  // What is counted: today, or what was on file by the slider's year.
  const shown = until !== null && then?.state === "ready" ? then : today;
  const byLink = useMemo(() => new Map(shown.themes.map((t) => [t.link, t])), [shown.themes]);
  const onMap = useMemo(
    () =>
      today.themes
        .filter((t) => !OFF_MAP.has(t.answer))
        .sort((a, b) => weightOf(b) - weightOf(a) || (a.name < b.name ? -1 : 1))
        .slice(0, MAX_WORDS),
    [today.themes],
  );
  const pickedTheme = picked && "word" in picked ? (byLink.get(picked.word) ?? null) : null;
  const pickedLine = picked && "line" in picked ? (shown.connections.find((c) => lineKey(c) === picked.line) ?? null) : null;

  return (
    <>
      <Tabs
        label="Show"
        tabs={[
          { id: "map", label: "Map" },
          { id: "list", label: "List" },
        ]}
        on={view}
        onPick={onView}
      />
      <p className="map-key">
        <span>Bigger: comes up more</span> <span>Thicker line: they meet more often</span> <span>Solid outline: strong evidence. Dashed: weaker evidence</span> <span>Tick: you said yes</span>
        {hidden.size > 0 && <span> Thick ink outline: strong, but hardly shown</span>}
      </p>
      {years.length > 0 ? (
        <TimeSlider years={years} until={until} onUntil={onUntil} />
      ) : (
        <p className="soft">Nothing on file has a date, so the map cannot go back in time.</p>
      )}
      {until !== null && then?.state === "loading" && <p role="status">Going back to {until}…</p>}
      {until !== null && then?.state === "failed" && <p role="alert">Sosia could not go back to {until} just now. This is today.</p>}
      {view === "map" ? (
        <>
          <WordMap onMap={onMap} counted={shown} past={until !== null} picked={picked} onPick={onPick} centre={centre} hidden={hidden} />
          {pickedTheme && (
            <WordAbout
              theme={pickedTheme}
              connections={shown.connections}
              centred={centre === pickedTheme.link}
              onCentre={() => onCentre(centre === pickedTheme.link ? null : pickedTheme.link)}
              onPick={onPick}
              onOpen={onOpen}
            />
          )}
          {pickedLine && <LineAbout line={pickedLine} onPick={onPick} onOpen={onOpen} />}
          {!picked && <p className="soft">Pick a word to see what it meets and how it is proven, or a line to see why two are joined.</p>}
        </>
      ) : (
        <WordList themes={shown.themes} onMapCount={onMap.length} connections={shown.connections} past={until !== null} onOpen={onOpen} />
      )}
    </>
  );
}

function TimeSlider({ years, until, onUntil }: { years: string[]; until: string | null; onUntil: (year: string | null) => void }) {
  const at = until === null ? years.length : Math.max(0, years.indexOf(until));
  const says = (i: number) => (i >= years.length ? "Today" : `Up to the end of ${years[i]}`);
  return (
    <div className="map-time">
      <label htmlFor="map-time">Drag to see how it grew</label>
      <div className="map-time-row">
        <span aria-hidden="true">{years[0]}</span>
        <input
          id="map-time"
          type="range"
          min={0}
          max={years.length}
          step={1}
          value={at}
          aria-valuetext={says(at)}
          onChange={(event) => {
            const i = Number(event.currentTarget.value);
            onUntil(i >= years.length ? null : years[i]!);
          }}
        />
        <span aria-hidden="true">Today</span>
      </div>
      <output htmlFor="map-time">{says(at)}</output>
    </div>
  );
}

/** Lays out at the width the map gets: wide from WIDE_FROM, narrow below it. */
function useLayoutWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(WIDE);
  useLayoutEffect(() => {
    const measure = () => {
      const w = box.current?.clientWidth ?? 0;
      setWidth(w > 0 && w < WIDE_FROM ? NARROW : WIDE);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return [box, width];
}

interface WordMapProps {
  onMap: Theme[];
  counted: { themes: Theme[]; connections: Connection[] };
  past: boolean;
  picked: Picked;
  onPick: (picked: Picked) => void;
  centre: string | null;
  hidden: ReadonlySet<string>;
}

function WordMap({ onMap, counted, past, picked, onPick, centre, hidden }: WordMapProps) {
  const [box, width] = useLayoutWidth();
  const svg = useRef<SVGSVGElement>(null);
  const today = useMemo(() => new Map(onMap.map((t) => [t.link, t])), [onMap]);
  const counts = useMemo(() => new Map(counted.themes.map((t) => [t.link, t])), [counted.themes]);
  // Words not on file yet at the slider's year are left out; the rest keep today's place.
  const visible = useMemo(() => new Set(onMap.filter((t) => !past || (counts.get(t.link)?.moments.length ?? 0) > 0).map((t) => t.link)), [onMap, counts, past]);
  const lines = useMemo(() => counted.connections.filter((c) => visible.has(c.a.link) && visible.has(c.b.link)), [counted.connections, visible]);

  const neighbours = useCallback(
    (link: string) =>
      lines
        .filter((c) => c.a.link === link || c.b.link === link)
        .map((c) => (c.a.link === link ? c.b.link : c.a.link)),
    [lines],
  );
  const placed: Layout = useMemo(
    () => layout(onMap.map((t) => ({ id: t.link, label: t.name, weight: weightOf(t) })), width, { centre, neighbours: centre ? neighbours(centre) : [] }),
    [onMap, width, centre, neighbours],
  );
  const at = useMemo(() => new Map(placed.words.map((p) => [p.id, p])), [placed]);
  const heaviest = Math.max(1, ...onMap.map(weightOf));

  const word = picked && "word" in picked ? picked.word : null;
  const near = useMemo(() => new Set(word ? neighbours(word) : []), [word, neighbours]);
  // Until a word is picked, only the strongest lines; then only the picked word's lines.
  const drawn = word ? lines.filter((c) => c.a.link === word || c.b.link === word) : lines.slice(0, MAX_LINES);

  // A last guard: a word wider than its pill in the font this window has is squeezed into it.
  useLayoutEffect(() => {
    for (const text of svg.current?.querySelectorAll<SVGTextElement>("text[data-room]") ?? []) {
      text.removeAttribute("textLength");
      const room = Number(text.dataset.room);
      if (typeof text.getComputedTextLength === "function" && text.getComputedTextLength() > room) {
        text.setAttribute("textLength", String(room));
        text.setAttribute("lengthAdjust", "spacingAndGlyphs");
      }
    }
  });

  const shownCount = onMap.filter((t) => visible.has(t.link)).length;
  return (
    <div className="map-box" ref={box}>
      <svg ref={svg} className="map-svg" viewBox={`0 0 ${placed.width} ${placed.height}`} role="group" aria-label={`Map of ${plural(shownCount, "word")}. Bigger comes up more. The same is in the list.`}>
        <g className="map-lines">
          {drawn.map((c) => {
            const a = at.get(c.a.link);
            const b = at.get(c.b.link);
            if (!a || !b) return null;
            const key = lineKey(c);
            const on = picked && "line" in picked && picked.line === key;
            const thick = Math.min(9, 1.5 + c.reasons.length);
            const pick = () => onPick(on ? null : { line: key });
            return (
              <g
                key={key}
                className={`map-line${word ? " near" : ""}${on ? " picked" : ""}`}
                role="button"
                tabIndex={0}
                aria-pressed={Boolean(on)}
                aria-label={`${c.a.name} and ${c.b.name}: ${joined(c)}`}
                onClick={pick}
                onKeyDown={(event) => pressed(event, pick)}
              >
                {/* As wide as the gap between words, so the stretch between them is a full target. */}
                <line className="map-line-hit" x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={GAP} />
                <line className="map-line-ink" x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={thick} />
              </g>
            );
          })}
        </g>
        {placed.words.map((p) => {
          const theme = today.get(p.id)!;
          if (!visible.has(p.id)) return null;
          const now = counts.get(p.id) ?? theme;
          return <Word key={p.id} p={p} theme={now} hidden={hidden.has(p.id)} heaviest={heaviest} width={width} past={past} picked={word === p.id} back={word !== null && word !== p.id && !near.has(p.id)} onPick={() => onPick(word === p.id ? null : { word: p.id })} />;
        })}
      </svg>
    </div>
  );
}

const pressed = (event: React.KeyboardEvent, act: () => void) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  act();
};

function Word({ p, theme, hidden, heaviest, width, past, picked, back, onPick }: { p: Placed; theme: Theme; hidden: boolean; heaviest: number; width: number; past: boolean; picked: boolean; back: boolean; onPick: () => void }) {
  // In the past a word is drawn at that year's size, inside today's pill, so nothing moves.
  const size = past ? Math.min(p.fontSize, fontSize(weightOf(theme), heaviest, width)) : p.fontSize;
  const then = pill(theme.name, size, p.bold);
  const w = past ? Math.min(p.w, then.w) : p.w;
  const h = past ? Math.min(p.h, then.h) : p.h;
  const cls = ["map-word", strongEvidence(theme) ? "solid" : "dashed", theme.confirmed ? "confirmed" : "", theme.strong ? "strong" : "", hidden ? "hidden" : "", picked ? "picked" : "", back ? "back" : "", p.bold ? "bold" : ""].filter(Boolean).join(" ");
  const label = `${theme.name}: ${plural(weightOf(theme), "moment")}, ${proven(theme) ? "proven" : "not proven yet"}, ${outlineSays(theme)}${theme.confirmed ? ", you said yes" : ""}${theme.strong ? ", strong" : ""}${hidden ? ", hardly shown" : ""}`;
  return (
    <g className={cls} role="button" tabIndex={0} aria-pressed={picked} aria-label={label} data-word={theme.name} onClick={onPick} onKeyDown={(event) => pressed(event, onPick)}>
      <rect className="map-word-hit" x={p.box.x} y={p.box.y} width={p.box.w} height={p.box.h} />
      <rect className="map-word-pill" x={p.x - w / 2} y={p.y - h / 2} width={w} height={h} rx={h / 2} />
      <text x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" fontSize={size} data-room={Math.max(1, w - 16)}>
        {theme.name}
      </text>
      {theme.confirmed && (
        // The owner's yes: a tick on the pill's corner, in the same shape as the "done" mark.
        <g className="map-word-yes" transform={`translate(${p.x + w / 2 - 4} ${p.y - h / 2 + 3})`} aria-hidden="true">
          <circle r={8} />
          <path d="M-4 0.5l2.5 2.5 5-5" />
        </g>
      )}
    </g>
  );
}

/** What it meets, most often first. */
function meetsOf(link: string, connections: Connection[]) {
  return connections
    .filter((c) => c.a.link === link || c.b.link === link)
    .map((c) => ({ c, other: c.a.link === link ? c.b : c.a }))
    .sort((x, y) => y.c.reasons.length - x.c.reasons.length || (x.other.name < y.other.name ? -1 : 1));
}

function Facts({ theme }: { theme: Theme }) {
  const since = year(theme.first);
  return (
    <dl className="map-facts">
      <dt>Comes up</dt>
      <dd>
        {plural(theme.moments.length, "moment")} in {plural(theme.sources, "source")}
        {since ? ` since ${since}` : ""}
        {theme.undated ? `, ${theme.undated.toLocaleString("en")} without a date` : ""}
      </dd>
      <dt>Level</dt>
      <dd>{theme.level ? theme.level.charAt(0).toUpperCase() + theme.level.slice(1) : theme.levelNotShown ? "Not shown" : "No level set"}</dd>
      <dt>Proof</dt>
      <dd>{PROOF_SAYS[theme.proof]}</dd>
      <dt>Last used</dt>
      <dd>{theme.lastUsed ? day(theme.lastUsed) : theme.lastUsedNotShown ? "Not shown" : "Not on file"}</dd>
      <dt>Your yes</dt>
      <dd>{theme.confirmed ? "Confirmed by you" : theme.answer === "denied by the owner" ? "Denied by you" : theme.answer === "withdrawn" ? "Withdrawn" : "Not confirmed by you yet"}</dd>
    </dl>
  );
}

/** What is missing, with the way to add it. Until the owner can add it here, that way is the record. */
function Stronger({ theme }: { theme: Theme }) {
  const missing = [theme.proof < 2 ? "Nothing to show for it yet" : "", theme.level || theme.levelNotShown ? "" : "No level set", theme.confirmed ? "" : "Not confirmed by you yet"].filter(Boolean);
  if (missing.length === 0 || OFF_MAP.has(theme.answer)) return null;
  return (
    <section className="map-stronger" aria-label={`Make ${theme.name} stronger`}>
      <h3>Make it stronger</h3>
      <ul>
        {missing.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
      <a className="btn mo-press" href={openHref(theme.link)}>
        Open {theme.name} in the record
      </a>
    </section>
  );
}

function Moments({ theme, onOpen }: { theme: Theme; onOpen: OnOpen }) {
  if (theme.moments.length === 0) return <p className="soft">Not on file in any recording or document yet.</p>;
  return (
    <ul className="map-moments" aria-label={`Where ${theme.name} came up`}>
      {theme.moments.slice(0, 12).map((m, i) => (
        <li key={`${m.link} ${i}`}>
          <SourceLink link={m.link} onOpen={onOpen}>
            {sourceName(m)}
          </SourceLink>
          <span className="soft">
            {" "}
            · {m.date ? day(m.date) : "no date"} · {m.found === "by name" ? "named" : "on the fact"}
          </span>
        </li>
      ))}
      {theme.moments.length > 12 && <li className="soft">and {plural(theme.moments.length - 12, "more moment")} in the record</li>}
    </ul>
  );
}

function SourceLink({ link, onOpen, children }: { link: string; onOpen: OnOpen; children: React.ReactNode }) {
  return (
    <a
      className="mo-link"
      href={openHref(link)}
      onClick={(event) => {
        event.preventDefault();
        onOpen(link, event.currentTarget);
      }}
    >
      {children}
    </a>
  );
}

interface WordAboutProps {
  theme: Theme;
  connections: Connection[];
  centred: boolean;
  onCentre: () => void;
  onPick: (picked: Picked) => void;
  onOpen: OnOpen;
}

function WordAbout({ theme, connections, centred, onCentre, onPick, onOpen }: WordAboutProps) {
  const meets = meetsOf(theme.link, connections);
  return (
    <section className="map-about mo-appear" aria-labelledby="map-about-title">
      <h2 id="map-about-title">{theme.name}</h2>
      <p>
        <Mark tone={proven(theme) ? "ok" : "ask"}>{proven(theme) ? "Proven" : "Not proven yet"}</Mark>
        {theme.strong && <span className="map-strong"> Strong</span>}
      </p>
      <Facts theme={theme} />
      <h3>Meets most often</h3>
      {meets.length === 0 ? (
        <p className="soft">Nothing on file meets it yet.</p>
      ) : (
        <ul className="map-meets">
          {meets.slice(0, 8).map(({ c, other }) => (
            <li key={lineKey(c)}>
              <button type="button" className="row-button mo-press" onClick={() => onPick({ line: lineKey(c) })}>
                <span className="fact-name">{other.name}</span>
                <span className="soft">{joined(c)}. Why?</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <h3>Where it came up</h3>
      <Moments theme={theme} onOpen={onOpen} />
      <Stronger theme={theme} />
      <div className="map-actions">
        <button type="button" className="btn mo-press" onClick={onCentre} aria-pressed={centred}>
          {centred ? "Back to the usual places" : "Put it in the middle"}
        </button>
        <button type="button" className="btn mo-press" onClick={() => onPick(null)}>
          Close
        </button>
      </div>
    </section>
  );
}

function LineAbout({ line, onPick, onOpen }: { line: Connection; onPick: (picked: Picked) => void; onOpen: OnOpen }) {
  return (
    <section className="map-about mo-appear" aria-labelledby="map-line-title">
      <h2 id="map-line-title">
        Why {line.a.name} and {line.b.name} are joined
      </h2>
      <p>{joined(line).replace(/^./, (c) => c.toUpperCase())}.</p>
      <ul className="map-reasons">
        {line.reasons.map((reason, i) => (
          <li key={`${reason.link} ${i}`}>
            <ReasonItem reason={reason} onOpen={onOpen} />
          </li>
        ))}
      </ul>
      <div className="map-actions">
        <button type="button" className="btn mo-press" onClick={() => onPick({ word: line.a.link })}>
          {line.a.name}
        </button>
        <button type="button" className="btn mo-press" onClick={() => onPick({ word: line.b.link })}>
          {line.b.name}
        </button>
        <button type="button" className="btn mo-press" onClick={() => onPick(null)}>
          Close
        </button>
      </div>
    </section>
  );
}

/** Everything the map has, and the words the map leaves out, as a list for keyboards and screen readers. */
function WordList({ themes, onMapCount, connections, past, onOpen }: { themes: Theme[]; onMapCount: number; connections: Connection[]; past: boolean; onOpen: OnOpen }) {
  const [opened, setOpened] = useState<string | null>(null);
  const listed = [...themes].filter((t) => !past || weightOf(t) > 0).sort((a, b) => weightOf(b) - weightOf(a) || (a.name < b.name ? -1 : 1));
  return (
    <>
      <h2>Every word</h2>
      <p className="soft">
        {plural(listed.length, "word")}. The map shows the {plural(onMapCount, "one")} that come up most; denied and withdrawn ones are only here.
      </p>
      <ul className="map-list" aria-label="Words">
        {listed.map((theme) => {
          const meets = meetsOf(theme.link, connections);
          const expanded = opened === theme.link;
          return (
            <li key={theme.link}>
              <button type="button" className="row-button mo-press" aria-expanded={expanded} onClick={() => setOpened(expanded ? null : theme.link)}>
                <span className="fact-name">{theme.name}</span>
                <span>
                  {plural(weightOf(theme), "moment")} · <Mark tone={proven(theme) ? "ok" : "ask"}>{proven(theme) ? "Proven" : "Not proven yet"}</Mark>
                  {` · ${PROOF_SAYS[theme.proof]}`}
                  {theme.confirmed ? " · You said yes" : ""}
                  {theme.strong ? " · Strong" : ""}
                </span>
                <span className="soft">{meets.length ? `Meets ${meets.map(({ c, other }) => `${other.name} (${joined(c)})`).join(", ")}` : "Meets nothing on file yet"}</span>
              </button>
              {expanded && (
                <div className="map-list-about">
                  <Facts theme={theme} />
                  {meets.length > 0 && (
                    <>
                      <h3>Why they are joined</h3>
                      <ul className="map-reasons">
                        {meets.map(({ c, other }) => (
                          <li key={lineKey(c)}>
                            <span className="fact-name">{other.name}</span>
                            <ul>
                              {c.reasons.map((reason, i) => (
                                <li key={`${reason.link} ${i}`}>
                                  <ReasonItem reason={reason} onOpen={onOpen} />
                                </li>
                              ))}
                            </ul>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  <h3>Where it came up</h3>
                  <Moments theme={theme} onOpen={onOpen} />
                  <Stronger theme={theme} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

const KIND_SAYS: Record<HardlyShown["publicSources"][number]["kind"], string> = { linkedin: "LinkedIn", site: "website", resume: "resume" };
const sourceSays = (s: { kind: keyof typeof KIND_SAYS; name: string }) => (s.kind === "linkedin" ? `LinkedIn (${s.name})` : `${s.name}, your ${KIND_SAYS[s.kind]}`);

interface HardlyShownPanelProps {
  hidden: Hidden;
  mirror: boolean;
  onChange: (list: HardlyShown) => void;
  onOpen: OnOpen;
  onSessionEnded: () => void;
}

/**
 * Strong, but hardly shown (ap-29): strong skills a public source on file leaves out, and words that come
 * up often and are not on file as a skill. A word becomes a suggestion only when the owner asks, and a
 * fact only with the owner's yes in the record. Nothing here writes profile text: GigRadar makes those.
 */
function HardlyShownPanel({ hidden, mirror, onChange, onOpen, onSessionEnded }: HardlyShownPanelProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (hidden.state === "loading") return <p role="status">Looking for what is hardly shown…</p>;
  if (hidden.state === "failed") return <p className="soft">Sosia could not look for what is hardly shown just now. Nothing was changed.</p>;
  const { list } = hidden;

  const act = async (key: string, method: "POST" | "PUT", route: string, body: unknown, done: (answer: HardlyShown & { suggestion?: string }) => string) => {
    setBusy(key);
    setError(null);
    setSaid(null);
    try {
      const answer = await send<HardlyShown & { suggestion?: string }>(method, route, body);
      onChange(answer);
      setSaid(done(answer));
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "session_ended") return onSessionEnded();
      setError(failure instanceof ApiError ? failure.message : "Nothing was changed. Try again in a moment.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="hidden-panel mo-appear" aria-labelledby="hidden-title">
      <h2 id="hidden-title">Strong, but hardly shown</h2>
      {!list.known ? (
        <div className="hidden-unknown">
          <p>{list.say}</p>
          {list.offer && (
            <a className="btn mo-press" href={list.offer.to}>
              {list.offer.label}
            </a>
          )}
        </div>
      ) : list.skills.length === 0 ? (
        <p>Every strong skill is named in a public source on file.</p>
      ) : (
        <ul className="hidden-skills" aria-label="Strong, but hardly shown">
          {list.skills.map((skill) => (
            <li key={skill.link} className="hidden-skill">
              <h3 className="fact-name">{skill.name}</h3>
              <p className="soft">
                {PROOF_SAYS[skill.proof as Theme["proof"]] ?? "Proven"}
                {skill.level ? `, ${skill.level}` : ""}, in {plural(skill.sources, "source")}
              </p>
              <p>Missing from:</p>
              <ul aria-label={`Where ${skill.name} is missing`}>
                {skill.missingFrom.map((s) => (
                  <li key={s.link}>
                    <SourceLink link={s.link} onOpen={onOpen}>
                      {sourceSays(s)}
                    </SourceLink>
                  </li>
                ))}
              </ul>
              <p>What backs it:</p>
              <ul className="map-moments" aria-label={`What backs ${skill.name}`}>
                {skill.moments.slice(0, 6).map((m, i) => (
                  <li key={`${m.link} ${i}`}>
                    <SourceLink link={m.link} onOpen={onOpen}>
                      {sourceName(m)}
                    </SourceLink>
                    <span className="soft"> · {m.date ? day(m.date) : "no date"}</span>
                  </li>
                ))}
              </ul>
              {!mirror && (
                <button
                  type="button"
                  className="btn mo-press"
                  disabled={busy !== null}
                  onClick={() => void act(skill.link, "POST", "/api/hardly-shown/shown", { link: skill.link }, () => `${skill.name} is named in other words. It stays off this list.`)}
                >
                  It is there, in other words
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <h2 id="often-title">You talk about this often</h2>
      <p className="soft">Words in at least 5 of your sources that are not on file as a skill. Suggesting one does not make it true: it waits for your yes in the record.</p>
      {list.words.length === 0 ? (
        <p>No word comes up that often yet.</p>
      ) : (
        <ul className="hidden-words" aria-labelledby="often-title">
          {list.words.map((w) => (
            <li key={w.word} className="hidden-word">
              <span className="fact-name">{w.word}</span>
              <span className="soft">
                {" "}
                in {plural(w.sources, "source")} ·{" "}
                <SourceLink link={w.from.link} onOpen={onOpen}>
                  where it came up
                </SourceLink>
              </span>
              {w.state === "waiting" ? (
                <p className="soft">Suggested. It waits for your yes in the record.</p>
              ) : (
                !mirror && (
                  <div className="map-actions">
                    <button type="button" className="btn mo-press" disabled={busy !== null} onClick={() => void act(w.word, "POST", "/api/hardly-shown/suggest", { word: w.word }, () => `${w.word} is a suggestion now. It is no skill until you say yes in the record.`)}>
                      Suggest {w.word} as a skill
                    </button>
                    <button type="button" className="btn mo-press" disabled={busy !== null} onClick={() => void act(w.word, "POST", "/api/hardly-shown/refuse", { word: w.word }, () => `${w.word} will not be offered again.`)}>
                      Never offer {w.word}
                    </button>
                  </div>
                )
              )}
            </li>
          ))}
        </ul>
      )}

      {!mirror && list.documents.length > 0 && (
        <details className="hidden-documents">
          <summary className="mo-press">Which of your documents are public?</summary>
          <p className="soft">A resume or a website counts as shown. Other documents stay private.</p>
          <ul>
            {list.documents.map((d) => (
              <li key={d.link}>
                <label>
                  <span className="fact-name">{d.name}</span>{" "}
                  <select
                    value={d.as ?? ""}
                    disabled={busy !== null}
                    aria-label={`What ${d.name} is`}
                    onChange={(event) => {
                      const as = event.currentTarget.value === "" ? null : (event.currentTarget.value as "site" | "resume");
                      void act(d.link, "PUT", "/api/hardly-shown/public", { document: d.link, as }, () => (as ? `${d.name} counts as your ${KIND_SAYS[as]}.` : `${d.name} is private again.`));
                    }}
                  >
                    <option value="">Private</option>
                    <option value="resume">My resume</option>
                    <option value="site">My website</option>
                  </select>
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
      {said && (
        <p role="status" className="mo-appear">
          {said}
        </p>
      )}
      {error && (
        <p role="alert" className="mo-appear">
          {error}
        </p>
      )}
    </section>
  );
}
