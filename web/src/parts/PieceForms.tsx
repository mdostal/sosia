// The line under the head of an opened page with "Say where" and "These two are one", the form that is open, and the receipt
// of the last one with its Undo (rt-85, PANT-4881). What they hold is in piece-forms.ts.
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore, type FocusEvent } from "react";

import { afterSaying, apartWords, CARD_WORDS, JOIN_WORDS, joinedStands, joinedWords, saidWhereWords, untiedWords, WHERE_WORDS } from "./card-words.ts";
import { yearsSaid } from "./dates.ts";
import { FormBox, FormError, type FormHeading } from "./FormBox.tsx";
import { Join } from "./Join.tsx";
import { FormsKeep, type FormsTell } from "./piece-forms.ts";
import { SayWhere } from "./SayWhere.tsx";

/** Where the record can hold a place for it. A certificate and a job have none to say here. */
const WHERE = new Set(["skill", "concept", "methodology", "client", "project"]);
/** As src/join.ts: certificates are never joined here, their number and date tell them apart. */
const JOINS = new Set(["skill", "employer", "role", "client", "project"]);
export const hasForms = (kind: string): boolean => WHERE.has(kind) || JOINS.has(kind);

/** `onChanged`: the record changed, read the page and the list again. `onReplaced`: this page's piece was joined into another, show that one in its place. */
export interface PieceFormsProps extends FormsTell {
  fact: { id: number; link: string; kind: string; name: string };
  /** Whether there is anything to press; else only the sentence stands here. */
  offered: boolean;
  /** "Not tied to any work." and its like, where the page has nothing to list. */
  empty: string | null;
  tied: boolean;
  readOnly: boolean;
  level: FormHeading;
  keep?: FormsKeep;
}

export function PieceForms({ fact, offered, empty, tied, readOnly, level, keep: given, onChanged, onReplaced, onSessionEnded }: PieceFormsProps) {
  const [own] = useState(() => new FormsKeep());
  const keep = given ?? own, { link } = fact;
  const { open, receipt, undoing, error } = useSyncExternalStore(useCallback((tell) => keep.hear(link, tell), [keep, link]), () => keep.of(link), () => keep.of(link));
  const root = useRef<HTMLDivElement>(null);
  /** What stood here already when the page was drawn anew does not come in a second time. */
  const came = useRef({ form: open?.form, receipt });
  const again = (open !== null || receipt !== null) && came.current.form === open?.form && came.current.receipt === receipt;
  // Before anything can be pressed: a key that comes between the drawing and the focus would go to the top of the window.
  useLayoutEffect(() => {
    keep.tell(link, { onChanged, onReplaced, onSessionEnded });
    if (root.current) keep.settle(link, root.current);
  });
  const blurred = (e: FocusEvent<HTMLElement>) => {
    const from = e.target, to = e.relatedTarget;
    if (to instanceof Node) return void (root.current?.contains(to) || keep.left(link));
    // Nothing took it: a press beside it, unless the page is being drawn anew or the whole window lost the focus.
    setTimeout(() => void (from.isConnected && document.hasFocus() && document.activeElement === document.body && keep.left(link)));
  };

  const where = WHERE.has(fact.kind), joins = JOINS.has(fact.kind);
  const undoButton = <button type="button" data-pf="undo" className="btn mo-press" aria-disabled={undoing || undefined} onClick={() => void keep.undo(link)}>{CARD_WORDS.undo}</button>;
  const problem = error && <FormError head={error.head} body={error.words} />;
  const receiptBox = () => {
    if (!receipt) return null;
    if (receipt.kind === "said" || receipt.kind === "unsaid") {
      const { said } = receipt, years = yearsSaid(said.place);
      const after = receipt.kind === "said" ? afterSaying({ drawn: said.drawn, years: years !== null, leftTray: said.untiedBefore }) : said.fresh ? (said.untiedBefore ? WHERE_WORDS.nothingLeftUntied : WHERE_WORDS.nothingLeft) : WHERE_WORDS.asBefore;
      return (
        <FormBox level={level} title={receipt.kind === "said" ? saidWhereWords(fact, said.place, years) : untiedWords(fact.name, said.place.name, said.fresh)}>
          {after && <p className={again ? "soft" : "soft mo-appear"}>{after}</p>}
          {problem}
          <div className="pf-acts">
            {receipt.kind === "said" && undoButton}
            <button type="button" data-pf="again" className="btn mo-press" onClick={() => keep.press(link, "where")}>{receipt.kind === "said" ? WHERE_WORDS.another : WHERE_WORDS.say}</button>
          </div>
        </FormBox>
      );
    }
    const joined = receipt.kind === "joined";
    return (
      <FormBox level={level} title={joined ? joinedWords(receipt.drop.name, receipt.keep.name) : apartWords(receipt.keep.name, receipt.drop.name)}>
        <p className={again ? "soft" : "soft mo-appear"}>{joined ? joinedStands(receipt.drop.name, receipt.keep.name, receipt.staysAt) : JOIN_WORDS.apart}</p>
        {problem}
        <div className="pf-acts">{joined ? undoButton : <button type="button" data-pf="again" className="btn mo-press" onClick={() => keep.press(link, "join")}>{JOIN_WORDS.open}</button>}</div>
      </FormBox>
    );
  };

  if (!offered) return empty ? <p className="pg-none">{empty}</p> : null;
  const form = { link, fact, readOnly, level, keep, again };
  return (
    <div
      ref={root}
      className="pf"
      onFocus={(e) => {
        const on = e.target.dataset["pf"];
        if (on) keep.focused(link, on);
      }}
      onBlur={blurred}
    >
      <div className="pf-row">
        {empty && <p className="pg-none">{empty}</p>}
        {where && (
          <button type="button" data-pf="open-where" className="btn mo-press" aria-expanded={open?.form === "where"} onClick={() => keep.press(link, "where")}>{tied ? WHERE_WORDS.another : WHERE_WORDS.say}</button>
        )}
        {joins && (
          <button type="button" data-pf="open-join" className={where ? "lk mo-press" : "btn mo-press"} aria-expanded={open?.form === "join"} onClick={() => keep.press(link, "join")}>{JOIN_WORDS.open}</button>
        )}
      </div>
      {open?.form === "where" && <SayWhere {...form} form={open} />}
      {open?.form === "join" && <Join {...form} form={open} />}
      {!open && receiptBox()}
    </div>
  );
}
