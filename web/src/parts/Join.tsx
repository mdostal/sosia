// "These two are one" (rt-85, PANT-4881): find the other name, read both side by side, pick which name stays, join.
import { useId } from "react";

import type { JoinSide } from "../api/join.ts";
import { CARD_WORDS, compareWith, findOther, JOIN_WORDS, moreToFind, noOther, nothingMatches, otherRowWords, papersWords, pieceKind, sameTiesWords } from "./card-words.ts";
import { yearsSaid } from "./dates.ts";
import { FormBox, FormError, type FormHeading } from "./FormBox.tsx";
import { factId, found, type JoinForm } from "./piece-forms.ts";
import type { FormProps } from "./SayWhere.tsx";

/** So many at first; the rest is found by typing. */
const SHOWN = 12;

type Props = FormProps<JoinForm>;
export function Join(props: Props) {
  return props.form.other ? <Compare {...props} /> : <Find {...props} />;
}

function Find({ link, fact, readOnly, level, keep, again, form: { others: got, typed } }: Props) {
  const uid = useId();
  const onClose = () => keep.close(link);
  const others = got.state === "ready" ? got.value : [];
  const hits = found(others, typed, (o) => o.at ?? "", fact.name);
  return (
    <FormBox title={JOIN_WORDS.find} level={level} lead={JOIN_WORDS.findLead} readOnly={readOnly} onClose={onClose}>
      {got.state === "asking" && <p className="soft mo-wait" role="status">{JOIN_WORDS.reading}</p>}
      {got.state === "failed" && <FormError head={null} body={JOIN_WORDS.notRead} onAgain={() => keep.read(link)} />}
      {got.state === "ready" && !others.length && <p>{noOther(fact.kind)}</p>}
      {others.length > 0 && (
        <div className={again ? undefined : "mo-appear"}>
          <div className="pf-field">
            <label htmlFor={`${uid}-f`}>{findOther(fact.kind)}</label>
            <input id={`${uid}-f`} data-pf="search" type="search" autoComplete="off" value={typed} placeholder={JOIN_WORDS.example} onChange={(e) => keep.type(link, e.target.value)} />
          </div>
          <ul className="pf-list pf-others">
            {hits.slice(0, SHOWN).map((o) => (
              <li key={o.id}>
                <span>
                  <b>{o.name}</b>
                  <small>{otherRowWords(o, yearsSaid(o))}</small>
                </span>
                <button type="button" data-pf={`with-${o.id}`} className="btn mo-press" aria-label={`${o.name}: ${compareWith(fact.name)}`} onClick={() => keep.compare(link, o)}>{compareWith(fact.name)}</button>
              </li>
            ))}
          </ul>
          <p className="soft pf-none" role="status">{!hits.length ? nothingMatches(typed.trim()) : hits.length > SHOWN ? moreToFind(hits.length - SHOWN) : ""}</p>
        </div>
      )}
      <div className="pf-acts">
        <button type="button" data-pf="close" className="btn mo-press" onClick={onClose}>{got.state === "ready" && !others.length ? CARD_WORDS.close : CARD_WORDS.cancel}</button>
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

function Compare({ link, readOnly, level, keep, again, form: { look: got, stays, saving: joining, error } }: Props) {
  const uid = useId();
  const onClose = () => keep.close(link);
  const sides = got.state === "ready" ? [got.value.keep, got.value.drop] : [];
  const refused = got.state === "ready" ? got.value.refused : null;

  // Two of one name are told apart by what else is known of them.
  const nameOf = (side: JoinSide): string => {
    const same = sides[0]?.name === sides[1]?.name;
    return same ? [side.name, side.employer ? `at ${side.employer}` : papersWords(side.sources), yearsSaid(side)].filter(Boolean).join(", ") : side.name;
  };
  return (
    <FormBox title={JOIN_WORDS.check} level={level} lead={JOIN_WORDS.checkLead} readOnly={readOnly} onClose={onClose}>
      {got.state === "asking" && <p className="soft mo-wait" role="status">{JOIN_WORDS.reading}</p>}
      {got.state === "failed" && <FormError head={null} body={JOIN_WORDS.notRead} onAgain={() => keep.read(link)} />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!readOnly) void keep.save(link);
        }}
      >
        {got.state === "ready" && (
          <div className={again ? undefined : "mo-appear"}>
            <div className="pf-two">{sides.map((side) => <Side key={side.link} side={side} level={level} />)}</div>
            {got.value.doubled > 0 && <p className="soft pf-hint">{sameTiesWords(got.value.doubled)}</p>}
            {!(refused && !readOnly) && (
              <fieldset className="pf-stays">
                <legend>{JOIN_WORDS.which}</legend>
                {sides.map((side) => (
                  <label key={side.link}>
                    <input type="radio" data-pf={`stays-${factId(side.link)}`} name={`${uid}-stays`} checked={stays === factId(side.link)} disabled={readOnly || joining} onChange={() => keep.stay(link, factId(side.link))} />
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
            <button type="submit" data-pf="save" className="btn btn-yes mo-press" disabled={stays === null || readOnly} aria-disabled={joining || undefined} aria-describedby={stays === null && !readOnly ? `${uid}-hint` : undefined}>
              {joining ? JOIN_WORDS.joining : error ? CARD_WORDS.tryAgain : JOIN_WORDS.join}
            </button>
          )}
          <button type="button" data-pf="other" className="btn mo-press" onClick={() => keep.compare(link, null)}>{JOIN_WORDS.other}</button>
          <button type="button" data-pf="close" className="btn mo-press" onClick={onClose}>{CARD_WORDS.cancel}</button>
        </div>
        {got.state === "ready" && !refused && stays === null && !readOnly && <p id={`${uid}-hint`} className="soft pf-hint">{JOIN_WORDS.hint}</p>}
      </form>
    </FormBox>
  );
}
