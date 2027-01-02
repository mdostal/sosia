// "These two are one" (rt-85, PANT-4881): find the other name, read both side by side, pick which name stays, join.
import { useEffect, useId, useRef, useState } from "react";

import { ApiError } from "../api.ts";
import { getOthers, join, lookAtBoth, type JoinSide, type OtherPiece } from "../api/join.ts";
import { CARD_WORDS, compareWith, findOther, JOIN_WORDS, moreToFind, noOther, nothingMatches, otherRowWords, papersWords, pieceKind, sameTiesWords } from "./card-words.ts";
import { yearsSaid } from "./dates.ts";
import { FormBox, FormError, useAsked, whyNot, type FormHeading } from "./FormBox.tsx";
import { factId, found, type Ends } from "./piece-forms.ts";

/** So many at first; the rest is found by typing. */
const SHOWN = 12;

export interface JoinProps {
  fact: { id: number; kind: string; name: string };
  readOnly: boolean;
  level: FormHeading;
  onClose: () => void;
  onJoined: (done: { join: number; staysAt?: string } & Ends) => void;
  onSessionEnded: () => void;
}

export function Join(props: JoinProps) {
  const [other, setOther] = useState<OtherPiece | null>(null);
  const [typed, setTyped] = useState("");
  return other ? <Compare {...props} other={other} onOther={() => setOther(null)} /> : <Find {...props} typed={typed} onTyped={setTyped} onPick={setOther} />;
}

function Find({ fact, readOnly, level, onClose, onSessionEnded, typed, onTyped, onPick }: JoinProps & { typed: string; onTyped: (typed: string) => void; onPick: (other: OtherPiece) => void }) {
  const uid = useId();
  const { got, again } = useAsked(() => getOthers(fact.id), [fact.id], onSessionEnded);
  const others = got.state === "ready" ? got.value.others : [];
  const hits = found(others, typed, (o) => o.at ?? "", fact.name);
  return (
    <FormBox title={JOIN_WORDS.find} level={level} lead={JOIN_WORDS.findLead} readOnly={readOnly} onClose={onClose}>
      {got.state === "asking" && <p className="soft mo-wait" role="status">{JOIN_WORDS.reading}</p>}
      {got.state === "failed" && <FormError head={null} body={JOIN_WORDS.notRead} onAgain={again} />}
      {got.state === "ready" && !others.length && <p>{noOther(fact.kind)}</p>}
      {others.length > 0 && (
        <div className="mo-appear">
          <div className="pf-field">
            <label htmlFor={`${uid}-f`}>{findOther(fact.kind)}</label>
            <input id={`${uid}-f`} type="search" autoComplete="off" value={typed} placeholder={JOIN_WORDS.example} onChange={(e) => onTyped(e.target.value)} />
          </div>
          <ul className="pf-list pf-others">
            {hits.slice(0, SHOWN).map((o) => (
              <li key={o.id}>
                <span>
                  <b>{o.name}</b>
                  <small>{otherRowWords(o, yearsSaid(o))}</small>
                </span>
                <button type="button" className="btn mo-press" aria-label={`${o.name}: ${compareWith(fact.name)}`} onClick={() => onPick(o)}>{compareWith(fact.name)}</button>
              </li>
            ))}
          </ul>
          <p className="soft pf-none" role="status">{!hits.length ? nothingMatches(typed.trim()) : hits.length > SHOWN ? moreToFind(hits.length - SHOWN) : ""}</p>
        </div>
      )}
      <div className="pf-acts">
        <button type="button" className="btn mo-press" onClick={onClose}>{got.state === "ready" && !others.length ? CARD_WORDS.close : CARD_WORDS.cancel}</button>
      </div>
    </FormBox>
  );
}

function Side({ side, level }: { side: JoinSide; level: FormHeading }) {
  const Name = `h${level + 1}` as "h4";
  const id = useId(), years = yearsSaid(side), kind = pieceKind(side.kind);
  return (
    <article className="pf-side" aria-labelledby={id}>
      <Name id={id}>{side.name}</Name>
      <p className="soft">{`${kind[0]!.toUpperCase()}${kind.slice(1)}${side.employer ? ` at ${side.employer}` : ""}`}</p>
      <dl>
        <dt>{JOIN_WORDS.ties}</dt>
        <dd>
          {side.tied.length ? (
            <ul>{side.tied.map((tie) => <li key={tie.link}>{yearsSaid(tie) ? `${tie.name} (${yearsSaid(tie)})` : tie.name}</li>)}</ul>
          ) : (
            JOIN_WORDS.noTies
          )}
        </dd>
        <dt>{JOIN_WORDS.sources}</dt>
        <dd>{papersWords(side.sources)}</dd>
        <dt>{JOIN_WORDS.dates}</dt>
        <dd>{years ?? JOIN_WORDS.noDates}</dd>
        <dt>{JOIN_WORDS.yes}</dt>
        <dd>{side.yes ? JOIN_WORDS.hasYes : JOIN_WORDS.noYes}</dd>
      </dl>
    </article>
  );
}

function Compare({ fact, other, readOnly, level, onClose, onOther, onJoined, onSessionEnded }: JoinProps & { other: OtherPiece; onOther: () => void }) {
  const uid = useId();
  const { got, again } = useAsked(() => lookAtBoth(fact.id, other.id), [fact.id, other.id], onSessionEnded);
  const [stays, setStays] = useState<number | null>(null);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => void (live.current = false);
  }, []);
  const sides = got.state === "ready" ? [got.value.keep, got.value.drop] : [];
  const refused = got.state === "ready" ? got.value.refused : null;

  const save = async () => {
    const keep = sides.find((s) => factId(s.link) === stays), drop = sides.find((s) => factId(s.link) !== stays);
    if (!keep || !drop || joining || readOnly || refused) return;
    // Two projects of two employers: a piece has one employer, so the kept one keeps its own.
    const staysAt = keep.employer && drop.employer && keep.employer !== drop.employer ? keep.employer : undefined;
    setJoining(true);
    setError(null);
    try {
      const done = await join(factId(keep.link), factId(drop.link));
      if (live.current) onJoined({ join: done.join, keep: { link: keep.link, name: keep.name }, drop: { link: drop.link, name: drop.name }, ...(staysAt && { staysAt }) });
    } catch (problem) {
      if (!live.current) return;
      if (problem instanceof ApiError && problem.code === "session_ended") return onSessionEnded();
      setError(whyNot(problem));
      setJoining(false);
    }
  };

  // Two of one name are told apart by what else is known of them.
  const nameOf = (side: JoinSide): string => {
    const same = sides[0]?.name === sides[1]?.name;
    return same ? [side.name, side.employer ? `at ${side.employer}` : papersWords(side.sources), yearsSaid(side)].filter(Boolean).join(", ") : side.name;
  };
  return (
    <FormBox title={JOIN_WORDS.check} level={level} lead={JOIN_WORDS.checkLead} readOnly={readOnly} onClose={onClose}>
      {got.state === "asking" && <p className="soft mo-wait" role="status">{JOIN_WORDS.reading}</p>}
      {got.state === "failed" && <FormError head={null} body={JOIN_WORDS.notRead} onAgain={again} />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {got.state === "ready" && (
          <div className="mo-appear">
            <div className="pf-two">{sides.map((side) => <Side key={side.link} side={side} level={level} />)}</div>
            {got.value.doubled > 0 && <p className="soft pf-hint">{sameTiesWords(got.value.doubled)}</p>}
            {!(refused && !readOnly) && (
              <fieldset className="pf-stays">
                <legend>{JOIN_WORDS.which}</legend>
                {sides.map((side) => (
                  <label key={side.link}>
                    <input type="radio" name={`${uid}-stays`} checked={stays === factId(side.link)} disabled={readOnly || joining} onChange={() => setStays(factId(side.link))} />
                    <span>{nameOf(side)}</span>
                  </label>
                ))}
              </fieldset>
            )}
            {refused && !readOnly && <FormError head={JOIN_WORDS.notJoined} body={refused} />}
          </div>
        )}
        {error && <FormError head={JOIN_WORDS.notJoined} body={error} />}
        <div className="pf-acts">
          {got.state === "ready" && !refused && (
            <button type="submit" className="btn btn-yes mo-press" disabled={stays === null || readOnly} aria-disabled={joining || undefined} aria-describedby={stays === null && !readOnly ? `${uid}-hint` : undefined}>
              {joining ? JOIN_WORDS.joining : error ? CARD_WORDS.tryAgain : JOIN_WORDS.join}
            </button>
          )}
          <button type="button" className="btn mo-press" onClick={onOther}>{JOIN_WORDS.other}</button>
          <button type="button" className="btn mo-press" onClick={onClose}>{CARD_WORDS.cancel}</button>
        </div>
        {got.state === "ready" && !refused && stays === null && !readOnly && <p id={`${uid}-hint`} className="soft pf-hint">{JOIN_WORDS.hint}</p>}
      </form>
    </FormBox>
  );
}
