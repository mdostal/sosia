// "Are these one?" Two facts of one name that both stand on the record since a
// source was let go (src/same-name.ts). Nothing is put together without an
// answer, and an answer can be taken back.
import { useState } from "react";

import { ApiError, send, type SameName, type SameSide } from "../api.ts";
import { openHref } from "../route.ts";
import { Mark } from "./Marks.tsx";

type Done = { same: boolean; join?: number };
const BUSY = "Another part of Sosia is using the twin. Nothing was changed. Try again in a moment.";
const keyOf = (pair: SameName): string => `${pair.own.id}-${pair.other.id}`;

const about = (side: SameSide): string =>
  [side.employer ? `at ${side.employer}` : "", side.from || side.to ? `${side.from ?? "start unknown"} to ${side.to ?? "end unknown"}` : "", side.sources === 1 ? "1 source" : `${side.sources} sources`].filter(Boolean).join(" · ");

export function SameNames({ pairs, mirror, onSessionEnded }: { pairs: SameName[]; mirror: boolean; onSessionEnded: () => void }) {
  const [done, setDone] = useState<Record<string, Done>>({});
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);

  async function say(key: string, body: unknown, then: (reply: { join?: number }) => Done | null) {
    setWorking(true);
    setFailed(null);
    try {
      const reply = await send<{ join?: number }>("POST", "/api/same-name", body);
      const now = then(reply);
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
        // A no given to both is taken back on neither here.
        const undo = answer && (answer.join !== undefined ? { join: answer.join } : answer.same ? null : both);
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
              <a href={openHref(pair.other.link)}>{pair.other.name}</a> · {about(pair.other)}
            </p>
            <div role="status">
              {answer && (
                <p className="mo-appear">
                  <Mark tone="ok" /> {!answer.same ? "Two. Both stay." : pair.denied ? "One. Your no covers both now." : "One. It has the sources of both now."}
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
                    <button type="button" className="btn btn-yes mo-press" aria-label={`Yes, one, ${name}`} disabled={working} onClick={() => void say(key, { ...both, same: true }, ({ join }) => ({ same: true, ...(join === undefined ? {} : { join }) }))}>
                      Yes, one
                    </button>
                    <button type="button" className="btn mo-press" aria-label={`No, two, ${name}`} disabled={working} onClick={() => void say(key, { ...both, same: false }, () => ({ same: false }))}>
                      No, two
                    </button>
                  </>
                )}
                {undo && (
                  <button type="button" className="btn mo-press" aria-label={`Take it back, ${name}`} disabled={working} onClick={() => void say(key, { takeBack: undo }, () => null)}>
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
