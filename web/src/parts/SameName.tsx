// "Are these one?" Two facts of one name that both stand on the record since a
// source was let go (src/same-name.ts). Nothing is put together without an
// answer, and an answer can be taken back.
import { useState } from "react";

import { ApiError, send, type SameName, type SameSide, type Told } from "../api.ts";
import { openHref } from "../route.ts";
import { Mark } from "./Marks.tsx";

type Done = { same: boolean; join?: number };
const BUSY = "Another part of Sosia is using the twin. Nothing was changed. Try again in a moment.";
const keyOf = (pair: SameName): string => `${pair.own.id}-${pair.other.id}`;

const about = (side: SameSide): string =>
  [side.employer ? `at ${side.employer}` : "", side.from || side.to ? `${side.from ?? "start unknown"} to ${side.to ?? "end unknown"}` : "", side.sources === 1 ? "1 source" : `${side.sources} sources`].filter(Boolean).join(" · ");

const SAYS: Record<string, string> = {
  level: "Level",
  life: "Marked",
  since: "Since when, in your words",
  last_practiced_at: "Last used",
  confidence: "How sure its source is",
  evidence_refs: "Notes on its sources",
  issuer: "Given by",
  credentialId: "Number",
  suggestionEmployer: "Employer",
  url: "Address",
};
const LIFE: Record<string, string> = { work: "work", outside: "outside work", both: "work and outside work" };
/** "contractType" → "Contract type": a name nobody gave words to still reads. */
const plain = (what: string): string => {
  const words = what.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const saidAs = (what: string, value: string): string => (what === "life" ? (LIFE[value] ?? value) : value);
const Values = ({ of, label, unconfirmed }: { of: Told[]; label: string; unconfirmed?: boolean }) => (
  <ul aria-label={label}>
    {of.map(({ what, value, yours }) => (
      <li key={`${what} ${value}`}>
        {SAYS[what] ?? plain(what)}: {yours !== undefined && <><strong>{saidAs(what, yours)}</strong> is yours, the other says </>}
        {saidAs(what, value)}
        {unconfirmed && what === "level" ? ", not confirmed by you" : ""}
      </li>
    ))}
  </ul>
);

/** What an answer does, before it is given. */
function Before({ pair }: { pair: SameName }) {
  const { takes = [], differs = [] } = pair;
  if (pair.onlyTwo) return <p>You said no to this name, and yes to the other one. One answer cannot be both, so they can only stay two.</p>;
  if (pair.denied) return <p>“Yes, one” says no to this one too: it is a second no, and you can take it back by itself.</p>;
  return (
    <>
      {takes.length > 0 && (
        <>
          <p>If they are one, the one you said yes to also gets this from the other:</p>
          <Values of={takes} label="What it gets" unconfirmed />
        </>
      )}
      {differs.length > 0 && (
        <>
          <p>The other one says this differently. If they are one, yours stays and this is left out:</p>
          <Values of={differs} label="What is left out" />
        </>
      )}
    </>
  );
}

export function SameNames({ pairs, mirror, onAnswer, onSessionEnded }: { pairs: SameName[]; mirror: boolean; /** What an answer makes of the two: one, two, or not answered (again). */ onAnswer: (pair: SameName, answer: "one" | "two" | null) => void; onSessionEnded: () => void }) {
  const [done, setDone] = useState<Record<string, Done>>({});
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);

  async function say(pair: SameName, key: string, body: unknown, then: (reply: { join?: number }) => Done | null) {
    setWorking(true);
    setFailed(null);
    try {
      const reply = await send<{ join?: number }>("POST", "/api/same-name", body);
      const now = then(reply);
      onAnswer(pair, now && (now.same ? "one" : "two"));
      setDone((old) => (now ? { ...old, [key]: now } : Object.fromEntries(Object.entries(old).filter(([one]) => one !== key))));
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setFailed({ key, message: error instanceof ApiError && error.code === "busy" ? BUSY : error instanceof ApiError && error.code === "decided" ? error.message : "Sosia could not save that. Nothing was changed." });
    } finally {
      setWorking(false);
    }
  }

  return (
    <ul className="asks" aria-label="Are these one?">
      {pairs.map((pair) => {
        const key = keyOf(pair), answer = done[key], name = pair.own.name, both = { own: pair.own.id, other: pair.other.id };
        const undo = answer && (answer.join !== undefined ? { join: answer.join } : both);
        return (
          <li key={key} className="ask" aria-labelledby={`same-${key}`}>
            <div className="ask-head">
              <h2 id={`same-${key}`}>Are these one? {name}</h2>
              <p className="soft">{pair.kind} · It is on your record twice since a source was let go.</p>
            </div>
            <p>
              <a href={openHref(pair.own.link)}>{pair.own.name}</a> · {about(pair.own)} · {pair.denied ? "you said no to it" : "you said yes to it"}
            </p>
            <p>
              <a href={openHref(pair.other.link)}>{pair.other.name}</a> · {about(pair.other)}{pair.onlyTwo && " · you said yes to it"}
            </p>
            {!answer && <Before pair={pair} />}
            <div role="status">
              {answer && (
                <p className="mo-appear">
                  <Mark tone="ok" /> {!answer.same ? "Two. Both stay." : pair.denied ? "One. You said no to both now." : "One. It has the sources of both now."}
                </p>
              )}
            </div>
            {failed?.key === key && (
              <p role="alert" className="mo-appear">
                {failed.message}
              </p>
            )}
            {!mirror && (
              <div className="ask-buttons">
                {!answer && (
                  <>
                    {!pair.onlyTwo && <button type="button" className="btn btn-yes mo-press" aria-label={`Yes, one, ${name}`} disabled={working} onClick={() => void say(pair, key, { ...both, same: true }, ({ join }) => ({ same: true, ...(join === undefined ? {} : { join }) }))}>
                      Yes, one
                    </button>}
                    <button type="button" className="btn mo-press" aria-label={`No, two, ${name}`} disabled={working} onClick={() => void say(pair, key, { ...both, same: false }, () => ({ same: false }))}>
                      No, two
                    </button>
                  </>
                )}
                {undo && (
                  <button type="button" className="btn mo-press" aria-label={`Take it back, ${name}`} disabled={working} onClick={() => void say(pair, key, { takeBack: undo }, () => null)}>
                    Take it back
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
