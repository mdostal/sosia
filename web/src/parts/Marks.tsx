// The marks next to a fact. A shape and a word, never colour alone.
// Mark is for what happened (done, a question, stopped, held). SureMark says how sure a piece of the
// record is (rt-49, .pHive/design/career-marks/brief.md); its words are in states.ts.
import { useLayoutEffect, useRef, useState } from "react";

import { stateOf, type Part } from "./explain-words.ts";
import { keyWords, SURE, sureSpoken, type MarkShape, type SureState, type Tone } from "./states.ts";

const WORDS: Record<Exclude<Tone, "plain">, string> = { ok: "Done", ask: "Not known yet", no: "Stopped", held: "Held" };

/** 16 by 16, in the colour of the text, on whole pixels where it is straight. */
function SureShape({ shape }: { shape: MarkShape }) {
  return (
    <svg className="mk-shape" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {/* The right half is the twin's, and it is there. The left half is the owner's, and still open. */}
      {shape === "half" && <path d="M1 1H15V15H1ZM3 3V13H8V3Z" fill="currentColor" fillRule="evenodd" shapeRendering="crispEdges" />}
      {shape === "ask" && (
        <>
          <circle className="mk-disc" cx="8" cy="8" r="7.25" stroke="currentColor" strokeWidth="1.5" />
          <path d="M5.9 6.5a2.15 2.15 0 1 1 3.2 1.85C8.35 8.8 8 9.05 8 9.7M8 11.3v.9" fill="none" stroke="currentColor" strokeWidth="1.7" />
        </>
      )}
      {shape === "cross" && <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="2.25" />}
      {/* A short pill lying down: eight dashes, the same on every side. A square would be too near to the half square. */}
      {shape === "held" && <rect x="1" y="4" width="14" height="8" rx="4" pathLength="8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray=".6 .4" strokeDashoffset=".3" />}
    </svg>
  );
}

export function Shape({ tone }: { tone: Exclude<Tone, "plain"> }) {
  if (tone === "held") return <SureShape shape="held" />;
  return (
    <svg className="mark-shape" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      {tone === "ok" && <path d="M3 8.5l3 3 7-7" />}
      {tone === "ask" && <path d="M5.5 6a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V11M8 13.2v.3" />}
      {tone === "no" && <path d="M4 4l8 8M12 4l-8 8" />}
    </svg>
  );
}

export function Mark({ tone, children }: { tone: Exclude<Tone, "plain">; children?: string }) {
  return (
    <span className={`mark ${tone}`}>
      <Shape tone={tone} />
      {children ?? WORDS[tone]}
    </span>
  );
}

interface SureMarkProps {
  state: SureState;
  /** The shape by itself, 16 px, named for a screen reader. Yes and "One source so far" have none. */
  alone?: boolean;
  /** The drawing only: its words are already in the name of the button it stands in. */
  quiet?: boolean;
  /** On a teal fill, in Talk. */
  onTwin?: boolean;
}

/** How sure one piece is: a pill, or alone. It stands at the work it is about, never at the name of a skill, and never moves. */
export function SureMark({ state, alone = false, quiet = false, onTwin = false }: SureMarkProps) {
  const { word, shape } = SURE[state];
  const hidden = quiet || undefined;
  if (!shape) return alone ? null : <span className={state === "one" ? "mk-plain soft" : "mk-plain"} aria-hidden={hidden}>{word}</span>;
  const on = onTwin ? " on-twin" : "";
  if (alone) {
    const named = quiet ? { "aria-hidden": true } : { role: "img", "aria-label": sureSpoken(state) };
    return (
      <span className={`mk-alone mk-${shape}${on}`} {...named}>
        <SureShape shape={shape} />
      </span>
    );
  }
  const more = sureSpoken(state).slice(word.length); // "Taken in" is seen, " automatically" is heard
  return (
    <span className={`mk mk-${shape}${on}`} aria-hidden={hidden}>
      {shape === "ask" ? <span aria-hidden="true">?</span> : <SureShape shape={shape} />}{" "}
      <span>
        {word}
        {more && <span className="visually-hidden">{more}</span>}
      </span>
    </span>
  );
}

/**
 * A mark alone that says what it is about: to a pointer and to the keyboard in a small box, to a
 * screen reader as its name. Escape puts the box away without closing anything behind it.
 */
export function ToldMark({ state, says }: { state: SureState; says: string }) {
  const [over, setOver] = useState(false);
  const [focused, setFocused] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const shown = over || focused;
  // Kept inside the window, however near its edge the mark stands.
  useLayoutEffect(() => {
    const tip = box.current;
    if (!shown || !tip) return;
    tip.style.transform = "";
    const past = tip.getBoundingClientRect().right - document.documentElement.clientWidth + 8;
    if (past > 0) tip.style.transform = `translateX(${-past}px)`;
  }, [shown]);
  const { shape } = SURE[state];
  if (!shape) return null;
  const close = () => {
    setOver(false);
    setFocused(false);
  };
  return (
    <span
      className={`mk-alone mk-${shape} mk-told`}
      role="img"
      aria-label={says}
      tabIndex={0}
      onMouseEnter={() => setOver(true)}
      onMouseLeave={() => setOver(false)}
      onFocus={() => setFocused(true)}
      onBlur={close}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !shown) return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <SureShape shape={shape} />
      <span ref={box} className="mk-tip-box" aria-hidden="true" hidden={!shown}>
        {says}
      </span>
    </span>
  );
}

/** After a line in a list, a table or a page: a pill, or soft words. Nothing for the owner's yes. */
export function PieceMark({ piece }: { piece: Part }) {
  const state = stateOf(piece);
  return state && state !== "yes" ? <SureMark state={state} /> : null;
}

/** The column "Your yes". What was taken in is not the owner's yes, and not a task either: soft words, then the pill. */
export function YourYes({ piece }: { piece: Part }) {
  const state = stateOf(piece);
  if (state === "yes") return <SureMark state="yes" />;
  if (state !== "auto") return <PieceMark piece={piece} />;
  return (
    <>
      <span className="mk-plain soft">{SURE.waiting.word}</span> <SureMark state="auto" />
    </>
  );
}

const KEY: Array<[MarkShape, SureState]> = [["half", "auto"], ["ask", "waiting"], ["cross", "saysno"], ["held", "held"]];

/** What the marks mean, right under the heading they belong to. Give it the states as they are drawn on the screen, and only those. */
export function MarkKey({ states, canAnswer = true, label = "What the marks mean" }: { states: SureState[]; canAnswer?: boolean; label?: string }) {
  // One source so far has the "?" on a chart, and only a chart needs a key for it.
  const there = new Set(states.map((state) => (state === "one" ? "ask" : SURE[state].shape)));
  const lines = KEY.filter(([shape]) => there.has(shape));
  if (!lines.length) return null;
  return (
    <ul className="mk-key" aria-label={label}>
      {lines.map(([shape, state]) => (
        <li key={shape}>
          <SureMark state={state} alone quiet />
          <span>{keyWords(shape, canAnswer)}</span>
        </li>
      ))}
    </ul>
  );
}
