// "Say where" (rt-85, PANT-4881): the jobs newest first, then their projects; one is chosen and saved as the owner's word.
import { useId } from "react";

import type { Place } from "../api/say-where.ts";
import { CARD_WORDS, nothingMatches, WHERE_WORDS, whereWords } from "./card-words.ts";
import { yearsSaid } from "./dates.ts";
import { FormBox, FormError, type FormHeading } from "./FormBox.tsx";
import { found, type FormsKeep, type WhereForm } from "./piece-forms.ts";

/** From this many places on there is a field to filter them. */
export const FILTER_FROM = 10;
const GROUPS = [
  ["jobs", ["employer", "role"]],
  ["projects", ["project"]],
  ["clients", ["client"]],
] as const;

const under = (place: Place): string =>
  [place.titles?.join(", "), place.kind === "project" && place.at ? `Project at ${place.at}` : null, yearsSaid(place)].filter(Boolean).join(" · ");

export interface FormProps<F> {
  link: string;
  fact: { id: number; kind: string; name: string };
  readOnly: boolean;
  level: FormHeading;
  keep: FormsKeep;
  form: F;
  /** It stood open already when the page was drawn anew: it does not come in a second time. */
  again: boolean;
}

export function SayWhere({ link, fact, readOnly, level, keep, form, again }: FormProps<WhereForm>) {
  const uid = useId();
  const words = whereWords(fact.kind, fact.name);
  const { got, typed, picked, saving, error } = form;
  const onClose = () => keep.close(link);
  const places = got.state === "ready" ? got.value : [];
  const hits = found(places, typed, under);
  const Group = `h${level + 1}` as "h4";
  return (
    <FormBox title={words.title} level={level} lead={places.length ? words.lead : undefined} readOnly={readOnly} onClose={onClose}>
      {got.state === "asking" && <p className="soft mo-wait" role="status">{WHERE_WORDS.reading}</p>}
      {got.state === "failed" && <FormError head={null} body={WHERE_WORDS.notRead} onAgain={() => keep.read(link)} />}
      {got.state === "ready" && !places.length && <p>{words.none}</p>}
      {got.state !== "ready" || !places.length ? (
        <div className="pf-acts">
          <button type="button" data-pf="close" className="btn mo-press" onClick={onClose}>{CARD_WORDS.close}</button>
        </div>
      ) : (
        <form
          className={again ? undefined : "mo-appear"}
          onSubmit={(e) => {
            e.preventDefault();
            if (!readOnly) void keep.save(link);
          }}
        >
          {places.length >= FILTER_FROM && (
            <div className="pf-field">
              <label htmlFor={`${uid}-f`}>{words.filter(places.length)}</label>
              <input id={`${uid}-f`} data-pf="search" type="search" autoComplete="off" value={typed} placeholder={words.example} onChange={(e) => keep.type(link, e.target.value)} onKeyDown={(e) => void (e.key === "Enter" && e.preventDefault())} />
            </div>
          )}
          <div className="pf-list" role="radiogroup" aria-label={WHERE_WORDS.list}>
            {GROUPS.map(([id, kinds]) => {
              const group = hits.filter((p) => (kinds as readonly string[]).includes(p.kind));
              return group.length ? (
                <div key={id} role="group" aria-labelledby={`${uid}-${id}`}>
                  <Group id={`${uid}-${id}`} className="pf-group">{WHERE_WORDS[id]}</Group>
                  {group.map((place) => (
                    <label key={place.id} className="pf-pick">
                      <input type="radio" data-pf={`to-${place.id}`} name={`${uid}-to`} checked={picked?.id === place.id} disabled={readOnly || saving} onChange={() => keep.pick(link, place)} />
                      <span>
                        <b>{place.name}</b>
                        {under(place) && <small>{under(place)}</small>}
                      </span>
                    </label>
                  ))}
                </div>
              ) : null;
            })}
          </div>
          <p className="soft pf-none" role="status">{hits.length ? "" : nothingMatches(typed.trim())}</p>
          {picked && !hits.includes(picked) && <p className="pf-hint">{`Chosen: ${picked.name}`}</p>}
          {error && <FormError head={WHERE_WORDS.notSaved} body={error} />}
          <div className="pf-acts">
            <button type="submit" data-pf="save" className="btn btn-yes mo-press" disabled={!picked || readOnly} aria-disabled={saving || undefined} aria-describedby={picked || readOnly ? undefined : `${uid}-hint`}>
              {saving ? WHERE_WORDS.saving : error ? CARD_WORDS.tryAgain : WHERE_WORDS.save}
            </button>
            <button type="button" data-pf="close" className="btn mo-press" onClick={onClose}>{CARD_WORDS.cancel}</button>
          </div>
          {!picked && !readOnly && <p id={`${uid}-hint`} className="soft pf-hint">{WHERE_WORDS.hint}</p>}
        </form>
      )}
    </FormBox>
  );
}
