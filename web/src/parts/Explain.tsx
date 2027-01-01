// The explanation box (rt-49, .pHive/design/career-marks/brief.md, parts 2 to 5): point at a thing, or
// go to it with the keys, and see what it is, when and from what, how sure, and what a press does.
// A press closes the box and opens the page, whose head says the same words (ExplainHead).
// It moves as `explain` and `years-from` in .pHive/brand/motion.yaml say.
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import { createPortal } from "react-dom";

import { place, type Rect, type YearsLine } from "./explain-place.ts";
import { dotAfter, explainWords, type Explained as Words, type Piece, type WordsOptions } from "./explain-words.ts";
import { SureMark } from "./Marks.tsx";
import { SURE } from "./states.ts";

const WIDE = "(min-width: 1100px)";
/** ms on a thing before its box comes; ms before it goes; px a hand may shake while it rests. */
const REST = 120;
const GRACE = 120;
const STILL = 4;

let quietly = false;
/** Puts the focus back on a thing without raising its box: after Close, and after Escape. */
export function focusQuietly(el: HTMLElement | SVGElement | null | undefined): void {
  quietly = true;
  try {
    el?.focus({ preventScroll: true });
  } finally {
    quietly = false;
  }
}

// ---- the words, drawn

/** The third line: each state has its shape before it. What follows a question or a colon stays with it. */
function Sure({ parts }: { parts: Words["parts"] }) {
  const groups: Array<Words["parts"]> = [];
  parts.forEach((part, i) => (i && !dotAfter(parts[i - 1]!) ? groups.at(-1)!.push(part) : groups.push([part])));
  return (
    <span className="ex-parts">
      {groups.map((group, i) => (
        <span className="ex-part" key={i}>
          {i > 0 && <span className="ex-dot"> · </span>}
          {group.map((part, j) => {
            const first = i === 0 && j === 0;
            const text = (first ? part.text.charAt(0).toUpperCase() + part.text.slice(1) : part.text).replace(/\d+ says? no$/, (said) => said.replaceAll(" ", "\u00a0"));
            return (
              <Fragment key={j}>
                {j > 0 && " "}
                {part.state && SURE[part.state].shape ? (
                  <span className="ex-state">
                    <SureMark state={part.state} alone quiet /> {text}
                  </span>
                ) : (
                  text
                )}
              </Fragment>
            );
          })}
        </span>
      ))}
    </span>
  );
}

/** The four lines of the box. */
export function ExplainLines({ piece, canAnswer, open }: { piece: Piece; canAnswer?: boolean; open?: boolean }) {
  const words = explainWords(piece, { on: "chart", canAnswer, open });
  return (
    <>
      <p className="ex-name">{words.name}</p>
      <p>{words.when}</p>
      <p>
        <Sure parts={words.parts} />
      </p>
      <p className="ex-press">{words.press}</p>
    </>
  );
}

/** The head of an opened page: the first three lines of the box. `on`: "chart" keeps "waits for your yes" for one source; a page says "One source so far". */
export function ExplainHead({ piece, level = 2, id, ref, on = "page", canAnswer }: WordsOptions & { piece: Piece; level?: 2 | 3; id?: string; ref?: Ref<HTMLHeadingElement> }) {
  const words = explainWords(piece, { on, canAnswer });
  const Heading = `h${level}` as const;
  return (
    <div className="ex-head">
      <Heading id={id} ref={ref} tabIndex={-1}>
        {words.name}
      </Heading>
      <p>{words.when}</p>
      <p>
        <Sure parts={words.parts} />
      </p>
    </div>
  );
}

interface ExplainedProps {
  /** The same id that Explain's functions get. */
  id: string;
  piece: Piece;
  /** Is its page open? */
  open: boolean;
  onPress: () => void;
  /** The words that stand in the button already, part by part. Its name begins with them. */
  seen?: string[];
  /** The button's text says it all (a list): it keeps its own name. */
  ownName?: boolean;
  /** The id of the page it opens. */
  controls?: string;
  canAnswer?: boolean;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
  children?: ReactNode;
}

/** A thing that can be pointed at and pressed: its name and its description are always in the page, whether there is a box or not. */
export function Explained({ id, piece, open, onPress, seen, ownName = false, controls, canAnswer, className, ref, children }: ExplainedProps) {
  const why = useId();
  const { spoken } = explainWords(piece, { on: ownName ? "page" : "chart", canAnswer, seen });
  return (
    <>
      <button
        type="button"
        ref={ref}
        className={className}
        data-explain={id}
        aria-label={ownName ? undefined : spoken.name}
        aria-describedby={spoken.more ? why : undefined}
        aria-expanded={open}
        aria-controls={open ? controls : undefined}
        onClick={onPress}
      >
        {children}
      </button>
      {spoken.more && (
        <span id={why} hidden>
          {spoken.more}
        </span>
      )}
    </>
  );
}

// ---- the box

interface ExplainProps {
  /** The part of the page it speaks for. Everything in it with data-explain="<id>" has a box, HTML or SVG. */
  within: RefObject<HTMLElement | null>;
  piece: (id: string) => Piece | null | undefined;
  /** The shapes of the job the years come from. They get a 2 px ink outline, and the box never lies on them. */
  outline?: (id: string) => Array<Element | null | undefined>;
  /** More that should stay in sight while there is room: the skill's name and its other bars. */
  avoid?: (id: string) => Array<Element | null | undefined>;
  /** The id whose page is open. While there is one, the outline is that page's, whatever is pointed at. */
  openId?: string | null;
  /** Where the fixed row of years ends, in the window. */
  top?: () => number;
  canAnswer?: boolean;
}

const idAt = (target: EventTarget | null) => (target instanceof Element ? (target.closest("[data-explain]")?.getAttribute("data-explain") ?? null) : null);

/** One for a whole chart. A screen reader does not hear it: Explained has the same words in the page. Under 1100 px and on touch there is none. */
export function Explain(props: ExplainProps) {
  const latest = useRef(props);
  const box = useRef<HTMLDivElement>(null);
  const bridge = useRef<HTMLSpanElement>(null);
  const lit = useRef<Element[]>([]);
  const [shown, setShown] = useState<{ id: string; fresh: boolean } | null>(null);
  /** current: whose box is up. near: under the pointer. gone: sent away, until pointer or focus has left it and come back. */
  const now = useRef({ current: null as string | null, near: null as string | null, focus: null as string | null, gone: null as string | null, pointed: null as string | null, x: null as number | null, inBox: false });

  const barOf = (id: string) => latest.current.within.current?.querySelector(`[data-explain="${CSS.escape(id)}"]`) ?? null;

  const light = () => {
    for (const el of lit.current) el.removeAttribute("data-lit");
    const id = latest.current.openId ?? now.current.current ?? now.current.pointed;
    lit.current = id === null ? [] : (latest.current.outline?.(id) ?? []).filter((el) => el != null);
    for (const el of lit.current) el.setAttribute("data-lit", "");
  };

  const hide = () => {
    Object.assign(now.current, { current: null, pointed: null, x: null, inBox: false });
    setShown(null);
    light();
  };

  const put = () => {
    const id = now.current.current;
    const el = box.current;
    if (id === null || !el) return;
    const bar = barOf(id);
    if (!bar) {
      now.current.focus = null; // it was drawn away, and took the focus with it
      return hide();
    }
    const r = bar.getBoundingClientRect();
    const win = { width: document.documentElement.clientWidth, height: window.innerHeight, top: latest.current.top?.() ?? 0 };
    if (r.bottom <= win.top || r.top >= win.height) return hide();
    const gap = now.current.focus === id && bar.matches(":focus-visible") ? 7 : 4; // clear of the focus ring
    const rects = (all: Array<Element | null | undefined> = []): Rect[] =>
      all.flatMap((one) => {
        if (!one) return [];
        const q = (one.closest("[data-explain]") ?? one).getBoundingClientRect();
        return [{ left: q.left, right: q.right, top: q.top + 3, bottom: q.bottom - 3 }];
      });
    const must = rects(latest.current.outline?.(id));
    const size = { width: Math.ceil(el.offsetWidth), height: Math.ceil(el.offsetHeight) };
    const room = (avoid: Rect[]) => place({ gap, avoid, bar: r, box: size, win, x: now.current.x });
    const at = room([...must, ...rects(latest.current.avoid?.(id))]) ?? room(must);
    if (!at) return hide();
    el.style.left = `${at.left + window.scrollX}px`;
    el.style.top = `${at.top + window.scrollY}px`;
    // The unseen bridge from the thing to the box, so that the pointer can cross the gap.
    const pointer = (now.current.x ?? r.left + Math.min(r.width / 2, 60)) - at.left;
    const [from, to] = [Math.min(0, pointer - 8), Math.max(size.width, pointer + 8)];
    const flat = at.side === "below" || at.side === "above";
    const edge = { below: "bottom", above: "top", right: "right", left: "left" }[at.side];
    bridge.current!.style.cssText = `${flat ? `left:${from}px;width:${to - from}px;height:${gap + 1}px` : `top:0;height:${size.height}px;width:${gap + 1}px`};${edge}:100%`;
  };

  // After each drawing: the outline is on what is there now, and the box beside it.
  useLayoutEffect(() => {
    latest.current = props;
    light();
    put();
  });

  useEffect(() => {
    const state = now.current;
    let wait = 0;
    let leave = 0;
    let spot = { x: 0, y: 0 };
    const stop = () => {
      window.clearTimeout(wait);
      window.clearTimeout(leave);
      wait = leave = 0;
    };
    const stopWait = () => {
      window.clearTimeout(wait);
      wait = 0;
    };
    const stopLeave = () => {
      window.clearTimeout(leave);
      leave = 0;
    };
    const wide = () => window.matchMedia(WIDE).matches;
    const mine = (target: EventTarget | null) => (target instanceof Node && latest.current.within.current?.contains(target) ? idAt(target) : null);
    const away = () => {
      stop();
      hide();
    };
    const show = (id: string, x: number | null) => {
      stop();
      if (!wide() || !barOf(id) || !latest.current.piece(id)) return;
      const fresh = state.current === null;
      Object.assign(state, { current: id, x });
      setShown({ id, fresh });
    };
    const rest = (id: string, x: number) => {
      stopWait();
      wait = window.setTimeout(() => state.near === id && show(id, x), REST);
    };
    const letGo = () => {
      stopLeave();
      leave = window.setTimeout(() => !state.inBox && state.near !== state.current && state.focus !== state.current && away(), GRACE);
    };

    const over = (e: PointerEvent) => {
      if (e.target instanceof Node && box.current?.contains(e.target)) {
        state.inBox = true;
        return stop();
      }
      const id = mine(e.target);
      if (id === null || id === state.near || e.pointerType === "touch" || !window.matchMedia("(hover: hover)").matches || !wide()) return;
      state.near = id;
      spot = { x: e.clientX, y: e.clientY };
      if (id === state.current) return stop();
      if (id === state.gone) return;
      if (state.current === null) {
        state.pointed = id;
        light();
      } else stopLeave(); // the box that is up waits to see where the pointer rests
      rest(id, e.clientX);
    };
    const move = (e: PointerEvent) => {
      if (!wait || state.near === null || Math.hypot(e.clientX - spot.x, e.clientY - spot.y) <= STILL) return;
      spot = { x: e.clientX, y: e.clientY };
      rest(state.near, e.clientX);
    };
    const out = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (e.target instanceof Node && box.current?.contains(e.target)) {
        if (e.relatedTarget instanceof Node && box.current.contains(e.relatedTarget)) return;
        state.inBox = false;
        return letGo();
      }
      const id = mine(e.target);
      if (id === null || idAt(e.relatedTarget) === id) return;
      if (state.near === id) state.near = null;
      if (state.gone === id) state.gone = null;
      stopWait();
      if (state.current !== null) return letGo();
      state.pointed = null;
      light();
    };
    const focusIn = (e: FocusEvent) => {
      const id = mine(e.target);
      if (id === null) return;
      state.focus = id;
      if (quietly) {
        away();
        state.gone = id;
      } else if ((e.target as Element).matches(":focus-visible") && id !== state.gone) show(id, null);
    };
    const focusOut = (e: FocusEvent) => {
      const id = mine(e.target);
      if (id === null) return;
      state.focus = null;
      if (state.gone === id) state.gone = null;
      if (mine(e.relatedTarget) !== null) return; // on to another one: its box takes the place of this one, with no gap
      if (state.current === id && state.near !== id && !state.inBox) away();
    };
    // A press ends the box before the page opens. It stays away until pointer or focus has left and come back.
    const press = (e: MouseEvent) => {
      const id = mine(e.target);
      if (id === null) return;
      away();
      state.gone = id;
    };
    // First in line, and the key ends here: one press closes one thing.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || state.current === null) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const id = state.current;
      away();
      state.gone = state.near === id || state.focus === id ? id : null;
    };

    document.addEventListener("pointerover", over);
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerout", out);
    document.addEventListener("focusin", focusIn);
    document.addEventListener("focusout", focusOut);
    document.addEventListener("click", press, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("scroll", put, { passive: true, capture: true });
    window.addEventListener("resize", away);
    return () => {
      stop();
      Object.assign(state, { current: null, near: null, focus: null, gone: null, pointed: null, inBox: false });
      for (const el of lit.current) el.removeAttribute("data-lit");
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("focusin", focusIn);
      document.removeEventListener("focusout", focusOut);
      document.removeEventListener("click", press, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", put, true);
      window.removeEventListener("resize", away);
    };
    // Everything it reads lives in refs, so it listens once.
  }, []);

  // A font that arrives late, or larger text, changes its size: then it is placed anew.
  const up = shown !== null;
  useEffect(() => {
    if (!up || !box.current) return;
    const sized = new ResizeObserver(() => put());
    sized.observe(box.current);
    return () => sized.disconnect();
  }, [up]);

  const piece = shown && props.piece(shown.id);
  if (!piece) return null;
  return createPortal(
    <div ref={box} className={shown.fresh ? "explain mo-appear" : "explain"} role="tooltip" aria-hidden="true">
      <span ref={bridge} className="ex-bridge" />
      <ExplainLines piece={piece} canAnswer={props.canAnswer} open={props.openId === shown.id} />
    </div>,
    document.body,
  );
}

// ---- years-from

/** The lines from a job to the technology that has its years (yearsLines). Put it first in a part with position: relative. play: only right after a press; else they are there whole. */
export function YearsLines({ lines, play = false }: { lines: YearsLine[]; play?: boolean }) {
  return lines.map((line) => (
    <i
      key={line.left}
      aria-hidden="true"
      className={play ? "years-line mo-pin" : "years-line"}
      ref={(el) => {
        if (el) for (const side of ["left", "top", "height"] as const) el.style[side] = `${line[side]}px`;
      }}
    />
  ));
}
