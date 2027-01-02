// The box the forms of an opened page stand in, right under its head (rt-85): a title that takes the focus, why nothing can be
// changed in a copy, and the one sentence of an error. `data-pf` is the name the focus is given back by (piece-forms.ts).
import { useEffect, useId, useRef, type ReactNode } from "react";

import { CARD_WORDS } from "./card-words.ts";

export type FormHeading = 2 | 3 | 4 | 5;

export function FormError({ head, body, onAgain }: { head: string | null; body: string; onAgain?: () => void }) {
  return (
    <div className="qb-err pf-err mo-appear" role="alert">
      <p>
        {head && <strong>{head} </strong>}
        {body}
      </p>
      {onAgain && <button type="button" data-pf="reread" className="btn mo-press" onClick={onAgain}>{CARD_WORDS.tryAgain}</button>}
    </div>
  );
}

/** `onClose`: Escape closes this layer and no other, wherever the focus is. Left out for a receipt. */
export function FormBox({ title, level, lead, readOnly = false, onClose, className, children }: { title: string; level: FormHeading; lead?: string; readOnly?: boolean; onClose?: () => void; className?: string; children?: ReactNode }) {
  const id = useId();
  const Heading = `h${level}` as "h3";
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
      <Heading id={id} data-pf="title" tabIndex={-1} className="pf-h">{title}</Heading>
      {lead && <p className="soft pf-lead">{lead}</p>}
      {readOnly && <p className="jc-quiet pf-copy">{CARD_WORDS.mirrorPageNotice}</p>}
      {children}
    </section>
  );
}
