// Why a recording waits, what hangs on that, and the owner's decision about it: the same for a recording from any
// program. Each sentence is true only of its own case: one that may be private hides facts, a voice nobody named
// hides words alone.
import { useState } from "react";

import { ApiError, send, type RecordingChoice } from "../api.ts";
import { Mark } from "./Marks.tsx";
import { heldSays } from "./Turns.tsx";

const OWNER = "held by the owner", PRIVATE = "may be private", VOICE = "owner's voice not named", NO_WORDS = "no transcript";
export type Speaker = { name: string; owner: boolean; /** The owner said so here, and can say otherwise. */ said?: boolean };

const HIDES = "Its words stay out of every answer, and what is known only from it is not shown.";
const WHY: Record<string, { says: string; todo?: string }> = {
  [OWNER]: { says: `You held it. ${HIDES}`, todo: "Let it go when it may be used." },
  [PRIVATE]: { says: `Something in it looks private. ${HIDES}`, todo: "Look at it, and say whether it is private." },
  [VOICE]: { says: "Nobody in it is named as you, so its words stay out of every answer. This hides no fact: what is known from it shows." },
  [NO_WORDS]: { says: "No spoken words of it are on file, so there are none to search. This hides no fact: what is known from it shows." },
};

/** "3 facts are not shown while this is held." Nothing when there is none. */
export const notShown = (n: number | undefined): string | null => (n ? `${n.toLocaleString("en")} ${n === 1 ? "fact is" : "facts are"} not shown while this is held.` : null);

/** Why it waits and how many facts that hides. */
export function RecordingWhy({ held, hiddenFacts }: { held: string; hiddenFacts?: number | undefined }) {
  const count = notShown(hiddenFacts);
  return (
    <>
      <p>
        <Mark tone="held" /> {heldSays(held)}
      </p>
      {WHY[held] && <p>{WHY[held].says}</p>}
      {count && (
        <p>
          <strong>{count}</strong>
        </p>
      )}
    </>
  );
}

/** What became of it, read out after the press. */
const became = (what: Choice, held: string | null, searched: boolean, speaker?: string): string => {
  const words = held === VOICE ? "Its words still wait, until you are named in it." : held === NO_WORDS ? "No spoken words of it are on file." : searched ? "Your own words in it can be searched." : "";
  if (what === "hold") return `Saved. You hold it. ${HIDES}`;
  if (what === "release") return `Saved. It is not held as private. What is known from it shows. ${words}`.trim();
  const named = what === "speaker" ? `Saved. ${speaker} is you.` : `Saved. ${speaker} is not you.`;
  return held === OWNER || held === PRIVATE ? `${named} It is still held.` : `${named} ${words}`.trim();
};
type Choice = "release" | "hold" | "speaker" | "unname";

export function RecordingChoices({ id, held, choice, speakers, asked, onShow, onDone, onSessionEnded }: {
  id: number;
  held: string | null;
  choice: RecordingChoice & { searched?: boolean };
  /** Who speaks in it, once its words are shown. Empty where nobody is to be named here. */
  speakers: Speaker[];
  /** Its words are on the page, or on their way. */
  asked: boolean;
  onShow: () => void;
  onDone: (said: string) => void;
  onSessionEnded: () => void;
}) {
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState<string | null>(null);
  const choose = async (what: Choice, speaker?: string) => {
    setBusy(true);
    setFailed(null);
    try {
      const now = await send<{ held: string | null; searchable: number }>("POST", `/api/recordings/${id}/${what}`, speaker === undefined ? undefined : { speaker });
      onDone(became(what, now.held, now.searchable > 0, speaker));
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setFailed(error instanceof ApiError && error.code === "busy" ? "Another part of Sosia is using the twin. Nothing was changed. Try again in a moment." : "Sosia could not change this recording. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  };
  const button = (words: string, press: () => void, yes = false) => (
    <button key={words} type="button" className={`btn mo-press${yes ? " btn-yes" : ""}`} disabled={busy} onClick={press}>
      {words}
    </button>
  );
  const can = choice.canChange === true, named = speakers.some((one) => one.owner), show = !asked && button("Show it to me", onShow);
  const toName = can && held !== null && !named && speakers.length > 0;
  const voice = can ? speakers.filter((one) => one.said || toName) : [];
  const who = voice.length > 0 && (
    <>
      {toName && held !== VOICE && <p>Which of these is you?</p>}
      <div className="ask-buttons" role="group" aria-label="Who in it is you">
        {voice.map((one) => (one.owner ? button(`${one.name} is not me`, () => void choose("unname", one.name)) : button(`${one.name}: that is me`, () => void choose("speaker", one.name))))}
      </div>
    </>
  );
  return (
    <section className="recording-choice" aria-label="Your decision">
      {held !== null && can && (
        <p className="soft">
          {held === VOICE ? (asked ? (speakers.length ? "Say which of these is you, and its words wait no more." : "Say below which passages are yours.") : "Look at it, and say who in it is you.") : WHY[held]?.todo}
        </p>
      )}
      {held !== null && !can && (
        <p className="soft">
          This twin is a copy of what GigRadar holds, so this cannot be decided here. Change the recording in the program it comes from, and the next import brings it. Or make the twin your own first, in <a href="#/settings#own-records">Settings, Your records</a>.
        </p>
      )}
      {held === VOICE && who}
      <div className="ask-buttons">
        {show}
        {can && held === PRIVATE && button("It is not private", () => void choose("release"))}
        {can && held === PRIVATE && button("Keep it held", () => void choose("hold"))}
        {can && held === OWNER && button("Let it go", () => void choose("release"))}
        {can && held !== PRIVATE && held !== OWNER && button("Hold it", () => void choose("hold"))}
      </div>
      {held !== VOICE && who}
      {failed && <p role="alert">{failed}</p>}
    </section>
  );
}
