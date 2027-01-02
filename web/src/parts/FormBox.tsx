// The box the forms of an opened page stand in, right under its head (rt-85): a title that takes the focus, why nothing can be
// changed in a copy, and the one sentence of an error.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { ApiError } from "../api.ts";
import { CARD_WORDS, WHERE_WORDS } from "./card-words.ts";

export type FormHeading = 3 | 4 | 5;

/** Why it was not written, in the twin's words, and that nothing changed: only said where the twin did answer. */
export function whyNot(problem: unknown): string {
  if (!(problem instanceof ApiError)) return WHERE_WORDS.noAnswer;
  const said = problem.message.replace(/\s*Nothing (?:was|is) changed\.?$/, "");
  return `${said} ${WHERE_WORDS.unchanged}`;
}

type Got<T> = { state: "asking" } | { state: "failed" } | { state: "ready"; value: T };
/** One read for a form, and again on request. */
export function useAsked<T>(ask: () => Promise<T>, on: readonly unknown[], onSessionEnded: () => void): { got: Got<T>; again: () => void } {
  const [got, setGot] = useState<Got<T>>({ state: "asking" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setGot({ state: "asking" });
    ask().then(
      (value) => live && setGot({ state: "ready", value }),
      (problem: unknown) => {
        if (!live) return;
        if (problem instanceof ApiError && problem.code === "session_ended") onSessionEnded();
        else setGot({ state: "failed" });
      },
    );
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...on, attempt]);
  return { got, again: useCallback(() => setAttempt((n) => n + 1), []) };
}

export function FormError({ head, body, onAgain }: { head: string | null; body: string; onAgain?: () => void }) {
  return (
    <div className="qb-err pf-err mo-appear" role="alert">
      <p>
        {head && <strong>{head} </strong>}
        {body}
      </p>
      {onAgain && <button type="button" className="btn mo-press" onClick={onAgain}>{CARD_WORDS.tryAgain}</button>}
    </div>
  );
}

/** `onClose`: Escape closes this layer and no other, wherever the focus is. Left out for a receipt. */
export function FormBox({ title, level, lead, readOnly = false, onClose, className, children }: { title: string; level: FormHeading; lead?: string; readOnly?: boolean; onClose?: () => void; className?: string; children?: ReactNode }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const Heading = `h${level}` as "h3";
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: "nearest" });
  }, [title]);
  const close = useRef(onClose);
  close.current = onClose;
  const closes = Boolean(onClose);
  useEffect(() => {
    if (!closes) return;
    const onKey = (e: KeyboardEvent) => {
      // What lies over the page closes first: a paper, or the words of an explanation.
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".source, [role='dialog']")) return;
      e.preventDefault();
      e.stopPropagation();
      close.current?.();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [closes]);
  return (
    <section className={`pf-box${className ? ` ${className}` : ""}`} aria-labelledby={id}>
      <Heading id={id} ref={heading} tabIndex={-1} className="pf-h">{title}</Heading>
      {lead && <p className="soft pf-lead">{lead}</p>}
      {readOnly && <p className="jc-quiet pf-copy">{CARD_WORDS.mirrorPageNotice}</p>}
      {children}
    </section>
  );
}
