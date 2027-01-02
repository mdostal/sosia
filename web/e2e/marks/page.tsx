// The test page of the marks and the explanation box (marks.spec.ts): no screen of the app has them yet.
// ?part=set, box, chart or edges; &theme=dark; &text=200; &cannot. Everything on it is made up.
import { StrictMode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import "../../src/tokens.css";
import "../../src/motion.css";
import "../../src/app.css";
import "./page.css";

import { yearsLines, type YearsLine } from "../../src/parts/explain-place.ts";
import { counts, dateEnd, dateStart, drawn, type Piece } from "../../src/parts/explain-words.ts";
import { Explain, Explained, ExplainLines, focusQuietly, YearsLines } from "../../src/parts/Explain.tsx";
import { Mark, MarkKey, PieceMark, SureMark, YourYes } from "../../src/parts/Marks.tsx";
import { SourcePanel } from "../../src/parts/SourcePanel.tsx";
import type { SureState } from "../../src/parts/states.ts";
import { applyTheme } from "../../src/theme.ts";
import { BOXES, CHART, EDGES, ORDER } from "./pieces.ts";

const ask = new URLSearchParams(location.search);
const canAnswer = !ask.has("cannot");
const SIX: SureState[] = ["auto", "waiting", "conflict", "saysno", "youno", "held"];

function Marks() {
  return (
    <main className="t-page">
      <h1>How sure, and why</h1>
      <ul className="t-set">
        {SIX.map((state) => (
          <li key={state} data-state={state}>
            <SureMark state={state} />
            <SureMark state={state} alone />
          </li>
        ))}
        <li>
          <SureMark state="yes" /> <SureMark state="one" /> <SureMark state="disagree" />
        </li>
        <li>
          <YourYes piece={ORDER} />
        </li>
        <li>
          <Mark tone="held" /> <Mark tone="no" /> <Mark tone="ask" /> <Mark tone="ok" />
        </li>
      </ul>
      <h2>Side by side</h2>
      {["", "t-lift", "t-field", "t-pale", "t-twin", "t-grey"].map((ground) => (
        <div key={ground} className={`t-ground ${ground}`}>
          {SIX.map((state) => <SureMark key={state} state={state} onTwin={ground === "t-twin"} />)}
          {SIX.map((state) => <SureMark key={state} state={state} alone onTwin={ground === "t-twin"} />)}
        </div>
      ))}
      <h2>The key</h2>
      <MarkKey states={SIX} canAnswer={canAnswer} />
    </main>
  );
}

function Boxes() {
  return (
    <main className="t-page">
      <h1>The box</h1>
      <ul className="t-boxes">
        {BOXES.map(([title, piece, open]) => (
          <li key={title}>
            <h2>{title}</h2>
            <div className="explain">
              <ExplainLines piece={piece} open={open} canAnswer={canAnswer} />
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

const ALL = CHART.flatMap((row) => row.bars);
const NOW = 2027;
const at = (piece: Piece) => ({ from: dateStart(piece.from!), to: piece.to === "going" ? NOW : dateEnd(piece.to!) });
const percent = (year: number) => 20 + ((year - 2008) / (NOW - 2008)) * 78;

function Chart() {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [lines, setLines] = useState<YearsLine[]>([]);
  const [wide, setWide] = useState(() => innerWidth >= 1100);
  useLayoutEffect(() => {
    const size = () => setWide(innerWidth >= 1100);
    addEventListener("resize", size);
    return () => removeEventListener("resize", size);
  }, []);
  const bar = (id: string) => root.current?.querySelector<HTMLElement>(`[data-explain="${id}"]`) ?? null;
  const jobOf = (id: string) => ALL.find((one) => one.id === id)?.job;
  const outline = (id: string) => {
    const job = jobOf(id);
    return job ? [bar(job)?.querySelector("i"), root.current?.querySelector(`[data-shape="${job}"]`)] : [];
  };
  const press = (id: string) => {
    if (open === id) return close();
    const [job, own] = [jobOf(id), bar(id)];
    if (wide && job && own) {
      const o = root.current!.getBoundingClientRect();
      const rel = (el: Element) => ((r) => ({ left: r.left - o.left, right: r.right - o.left, top: r.top - o.top, bottom: r.bottom - o.top }))(el.getBoundingClientRect());
      setLines(yearsLines([rel(bar(job)!.querySelector("i")!)], rel(own.querySelector("i")!)));
    } else setLines([]);
    setOpen(id);
  };
  const close = useCallback(() => {
    setOpen((was) => {
      queueMicrotask(() => was && focusQuietly(bar(was)));
      return null;
    });
    setLines([]);
  }, []);
  /** The skill's name and its other bars. */
  const avoid = (id: string) => [...(bar(id)?.closest(".t-row")?.children ?? [])].filter((el) => el !== bar(id) && !(el as HTMLElement).hidden);
  const piece = (id: string) => ALL.find((one) => one.id === id)?.piece;
  return (
    <main className="t-page">
      <h1>What you worked with</h1>
      <p>{counts(ALL.map((one) => one.piece), { canAnswer }).map((one) => one.text).join(" · ")}</p>
      <MarkKey states={ALL.flatMap((one) => drawn(one.piece) ?? [])} canAnswer={canAnswer} />
      <button type="button" className="btn">Before</button>
      <div ref={root} className="t-chart">
        {open && <YearsLines key={open} lines={lines} play />}
        <div className="t-years" />
        {/* A job drawn in SVG, as today's timeline draws them. */}
        {wide && <svg aria-hidden="true"><rect data-shape="developer" x="30%" y="8" width="14%" height="24" rx="4" /></svg>}
        {CHART.map((row) => (
          <div key={row.row} className="t-row">
            <span className="t-name">{row.row}</span>
            {row.bars.map((one) => {
              const state = drawn(one.piece);
              const when = `${one.piece.from!.slice(0, 4)} to ${one.piece.to!.slice(0, 4)}`;
              return wide ? (
                <Explained
                  key={one.id}
                  id={one.id}
                  piece={one.piece}
                  open={open === one.id}
                  onPress={() => press(one.id)}
                  canAnswer={canAnswer}
                  className="t-bar"
                  ref={(el) => {
                    if (!el) return;
                    const { from, to } = at(one.piece);
                    el.style.left = `${percent(from)}%`;
                    el.style.width = `${percent(to) - percent(from)}%`;
                  }}
                >
                  {state && <SureMark state={state} alone quiet />}
                  <i />
                </Explained>
              ) : (
                <Explained key={one.id} id={one.id} piece={one.piece} open={open === one.id} onPress={() => press(one.id)} canAnswer={canAnswer} ownName className="t-list">
                  {one.piece.name}, {when} <PieceMark piece={one.piece} />
                </Explained>
              );
            })}
          </div>
        ))}
        <Explain within={root} piece={piece} outline={outline} avoid={avoid} openId={open} top={() => root.current!.querySelector(".t-years")!.getBoundingClientRect().bottom} canAnswer={canAnswer} />
      </div>
      <button type="button" className="btn">After</button>
      <div className="t-tall" />
      {open && <SourcePanel key={open} link="sosia:evidence/1" about={piece(open)} canAnswer={canAnswer} onClose={close} onSessionEnded={() => {}} />}
    </main>
  );
}

function Edges() {
  const root = useRef<HTMLDivElement>(null);
  return (
    <main ref={root} className="t-edges">
      <h1 className="visually-hidden">The box stays in the window</h1>
      {EDGES.map((one) => <Explained key={one.id} id={one.id} piece={one.piece} open={false} onPress={() => {}} className="t-edge" />)}
      <Explain within={root} piece={(id) => EDGES.find((one) => one.id === id)?.piece} top={() => 30} />
    </main>
  );
}

const theme = ask.get("theme");
applyTheme(theme === "dark" || theme === "light" ? theme : "system");
if (ask.has("text")) document.documentElement.style.fontSize = `${ask.get("text")}%`;
const Part = { set: Marks, box: Boxes, chart: Chart, edges: Edges }[ask.get("part") ?? "set"] ?? Marks;
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Part />
  </StrictMode>,
);
