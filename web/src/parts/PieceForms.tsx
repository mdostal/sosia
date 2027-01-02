// The line under the head of an opened page with "Say where" and "These two are one", the form that is open, and the receipt
// of the last one with its Undo (rt-85, PANT-4881).
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError } from "../api.ts";
import { undoJoin } from "../api/join.ts";
import { undoSayWhere } from "../api/say-where.ts";
import { afterSaying, apartWords, CARD_WORDS, JOIN_WORDS, joinedStands, joinedWords, saidWhereWords, untiedWords, WHERE_WORDS } from "./card-words.ts";
import { yearsSaid } from "./dates.ts";
import { FormBox, FormError, whyNot, type FormHeading } from "./FormBox.tsx";
import { Join } from "./Join.tsx";
import { type FormsKeep, type Receipt } from "./piece-forms.ts";
import { SayWhere } from "./SayWhere.tsx";

/** Where the record can hold a place for it. A certificate and a job have none to say here. */
const WHERE = new Set(["skill", "concept", "methodology", "client", "project"]);
/** As src/join.ts: certificates are never joined here, their number and date tell them apart. */
const JOINS = new Set(["skill", "employer", "role", "client", "project"]);
export const hasForms = (kind: string): boolean => WHERE.has(kind) || JOINS.has(kind);

export interface PieceFormsProps {
  fact: { id: number; link: string; kind: string; name: string };
  /** Whether there is anything to press; else only the sentence stands here. */
  offered: boolean;
  /** "Not tied to any work." and its like, where the page has nothing to list. */
  empty: string | null;
  tied: boolean;
  readOnly: boolean;
  level: FormHeading;
  keep?: FormsKeep;
  /** The record changed: read the page and the list again. */
  onChanged?: () => void;
  /** The piece of this page was joined into another: show that one in its place. */
  onReplaced?: (from: string, to: string) => void;
  onSessionEnded?: () => void;
}

export function PieceForms({ fact, offered, empty, tied, readOnly, level, keep, onChanged, onReplaced, onSessionEnded }: PieceFormsProps) {
  const [open, setOpen] = useState<"where" | "join" | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(() => keep?.get(fact.link) ?? null);
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<{ refused: boolean; words: string } | null>(null);
  const openers = { where: useRef<HTMLButtonElement>(null), join: useRef<HTMLButtonElement>(null) };
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => void (live.current = false);
  }, []);
  // A paper was held or forgotten: what a receipt names may be only that paper's.
  const kept = useRef(keep);
  useEffect(() => {
    if (kept.current === keep) return;
    kept.current = keep;
    setReceipt(null);
    setOpen(null);
  }, [keep]);

  const leave = (next: Receipt | null) => {
    setReceipt(next);
    setError(null);
    if (next) keep?.set(fact.link, next);
    else keep?.delete(fact.link);
  };
  const press = (which: "where" | "join") => {
    if (open === which) return close();
    leave(null);
    setOpen(which);
  };
  const close = useCallback(() => {
    setOpen((was) => {
      if (was) queueMicrotask(() => openers[was].current?.focus());
      return null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const undo = async () => {
    if (undoing || !receipt || (receipt.kind !== "said" && receipt.kind !== "joined")) return;
    setUndoing(true);
    setError(null);
    try {
      if (receipt.kind === "said") await undoSayWhere(receipt.said.suggestions);
      else await undoJoin(receipt.join);
      if (!live.current) return;
      leave(receipt.kind === "said" ? { kind: "unsaid", said: receipt.said } : { kind: "apart", keep: receipt.keep, drop: receipt.drop });
      onChanged?.();
    } catch (problem) {
      if (!live.current) return;
      if (problem instanceof ApiError && problem.code === "session_ended") return onSessionEnded?.();
      setError({ refused: problem instanceof ApiError && problem.code === "decided", words: whyNot(problem) });
    } finally {
      if (live.current) setUndoing(false);
    }
  };

  const ended = useCallback(() => onSessionEnded?.(), [onSessionEnded]);
  const where = WHERE.has(fact.kind), joins = JOINS.has(fact.kind);
  const whereWords = tied ? WHERE_WORDS.another : WHERE_WORDS.say;
  const undoButton = <button type="button" className="btn mo-press" aria-disabled={undoing || undefined} onClick={() => void undo()}>{CARD_WORDS.undo}</button>;
  const problem = error && <FormError head={error.refused ? WHERE_WORDS.undoRefused : WHERE_WORDS.undoFailed} body={error.words} />;
  const receiptBox = () => {
    if (!receipt) return null;
    if (receipt.kind === "said" || receipt.kind === "unsaid") {
      const { said } = receipt, years = yearsSaid(said.place);
      const after = receipt.kind === "said" ? afterSaying({ drawn: said.drawn, years: years !== null, leftTray: said.untiedBefore }) : said.fresh ? (said.untiedBefore ? WHERE_WORDS.nothingLeftUntied : WHERE_WORDS.nothingLeft) : WHERE_WORDS.asBefore;
      return (
        <FormBox level={level} title={receipt.kind === "said" ? saidWhereWords(fact, said.place, years) : untiedWords(fact.name, said.place.name, said.fresh)}>
          {after && <p className="soft mo-appear">{after}</p>}
          {problem}
          <div className="pf-acts">
            {receipt.kind === "said" && undoButton}
            <button type="button" className="btn mo-press" onClick={() => press("where")}>{receipt.kind === "said" ? WHERE_WORDS.another : WHERE_WORDS.say}</button>
          </div>
        </FormBox>
      );
    }
    const joined = receipt.kind === "joined";
    return (
      <FormBox level={level} title={joined ? joinedWords(receipt.drop.name, receipt.keep.name) : apartWords(receipt.keep.name, receipt.drop.name)}>
        <p className="soft mo-appear">{joined ? joinedStands(receipt.drop.name, receipt.keep.name, receipt.staysAt) : JOIN_WORDS.apart}</p>
        {problem}
        <div className="pf-acts">{joined ? undoButton : <button type="button" className="btn mo-press" onClick={() => press("join")}>{JOIN_WORDS.open}</button>}</div>
      </FormBox>
    );
  };

  if (!offered) return empty ? <p className="pg-none">{empty}</p> : null;
  return (
    <div className="pf">
      <div className="pf-row">
        {empty && <p className="pg-none">{empty}</p>}
        {where && (
          <button ref={openers.where} type="button" className="btn mo-press" aria-expanded={open === "where"} onClick={() => press("where")}>{whereWords}</button>
        )}
        {joins && (
          <button ref={openers.join} type="button" className={where ? "lk mo-press" : "btn mo-press"} aria-expanded={open === "join"} onClick={() => press("join")}>{JOIN_WORDS.open}</button>
        )}
      </div>
      {open === "where" && (
        <SayWhere
          fact={fact}
          readOnly={readOnly}
          level={level}
          onClose={close}
          onSessionEnded={ended}
          onSaved={(said) => {
            setOpen(null);
            leave({ kind: "said", said });
            onChanged?.();
          }}
        />
      )}
      {open === "join" && (
        <Join
          fact={fact}
          readOnly={readOnly}
          level={level}
          onClose={close}
          onSessionEnded={ended}
          onJoined={(done) => {
            const next: Receipt = { kind: "joined", ...done };
            setOpen(null);
            if (done.keep.link === fact.link || !onReplaced) {
              leave(next);
              onChanged?.();
              return;
            }
            // This page's piece is no more: its receipt stands on the page of the one that stays.
            keep?.delete(fact.link);
            keep?.set(done.keep.link, next);
            onReplaced(fact.link, done.keep.link);
          }}
        />
      )}
      {!open && receiptBox()}
    </div>
  );
}
