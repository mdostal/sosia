// The words one paper says, on a job card: one paper can back many lines, each with words of its own.
// A few at a time; the rest opens under its button. Each opens its own place in the paper.
import { useState } from "react";

import type { Place } from "../api.ts";
import { CARD_WORDS } from "./card-words.ts";

const FIRST = 3;

export function SaidWords({ places, onOpen }: { places: readonly Place[]; onOpen?: ((link: string, opener: HTMLElement) => void) | undefined }) {
  const [all, setAll] = useState(false);
  const shown = all || places.length <= FIRST + 1 ? places : places.slice(0, FIRST);
  return (
    <>
      {shown.map((one) => (
        <div key={`${one.link}|${one.passage}|${one.against ? 1 : 0}`} className="pg-said">
          <blockquote className="pg-quote">{one.passage}</blockquote>
          {places.length > 1 && (
            <p className="soft sm">
              {one.name ?? "Paper"}
              {one.against ? ", says no" : ""}
            </p>
          )}
          {onOpen && (
            <button type="button" className="lk mo-press" aria-label={places.length > 1 && one.name ? `${CARD_WORDS.openThePaper}: ${one.name}` : undefined} onClick={(e) => onOpen(one.link, e.currentTarget)}>
              {CARD_WORDS.openThePaper}
            </button>
          )}
        </div>
      ))}
      {shown.length < places.length && (
        <button type="button" className="lk mo-press" onClick={() => setAll(true)}>
          Show all {places.length.toLocaleString("en")}
        </button>
      )}
    </>
  );
}
