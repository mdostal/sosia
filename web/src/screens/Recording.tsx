// One whole recording, opened at its turn. A held one says when and why it waits;
// its title and words come only after a deliberate "Show it to me".
import { useEffect, useRef, useState } from "react";

import { ApiError, get, type Recording as Whole } from "../api.ts";
import { Mark } from "../parts/Marks.tsx";
import { State } from "../parts/State.tsx";
import { day, heldSays, Turn } from "../parts/Turns.tsx";

type Loaded = { state: "loading" } | { state: "failed"; message: string } | { state: "held"; recording: Whole; asked: boolean } | { state: "open"; recording: Extract<Whole, { title: string }> };

export function Recording({ id, turn, onSessionEnded }: { id: number; turn: number | null; onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const here = useRef<HTMLLIElement>(null);

  const read = (show: boolean) => {
    let live = true;
    get<Whole>(`/api/recordings/${id}`, show ? { show: 1 } : {})
      .then((recording) => {
        if (!live) return;
        if (recording.turns) setLoaded({ state: "open", recording });
        else setLoaded({ state: "held", recording, asked: false });
      })
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        setLoaded({ state: "failed", message: error instanceof ApiError && error.code === "not_found" ? "That recording is not on file. That does not mean no." : "Sosia could not open this recording." });
      });
    return () => {
      live = false;
    };
  };

  useEffect(() => {
    setLoaded({ state: "loading" });
    return read(false);
  }, [id]);

  useEffect(() => {
    if (loaded.state !== "open" || !here.current) return;
    here.current.focus();
    here.current.scrollIntoView?.({ block: "center" });
  }, [loaded.state, turn]);

  if (loaded.state === "loading")
    return (
      <>
        <h1>A recording</h1>
        <p role="status">Opening…</p>
      </>
    );
  if (loaded.state === "failed")
    return (
      <>
        <h1>A recording</h1>
        <p role="alert">{loaded.message}</p>
        <p>
          <a className="mo-link" href="#/record">
            Back to everything on file
          </a>
        </p>
      </>
    );
  if (loaded.state === "held")
    return (
      <>
        <h1>A held recording</h1>
        <p className="soft">{day(loaded.recording.date)}</p>
        <p>
          <Mark tone="held" /> {heldSays(loaded.recording.held!)}
        </p>
        {loaded.asked ? <p role="status">Opening…</p> : <State kind="held" onAction={() => (setLoaded({ ...loaded, asked: true }), read(true))} />}
      </>
    );
  const { recording } = loaded;
  return (
    <div className="recording mo-appear">
      <h1>{recording.held ? "A held recording" : recording.title}</h1>
      {recording.held && (
        <>
          <p>
            <Mark tone="held" /> {heldSays(recording.held)}
          </p>
          <p className="held-note">Shown to you only. It is still held: it stays out of every answer.</p>
          <h2>{recording.title}</h2>
        </>
      )}
      <p className="soft">
        {day(recording.date)} · {recording.turns.length.toLocaleString("en")} {recording.turns.length === 1 ? "turn" : "turns"}
      </p>
      <p className="soft">Only your own words are searched. What others said is kept for context.</p>
      {recording.turns.length === 0 && recording.text ? (
        <p className="recording-text">{recording.text}</p>
      ) : (
        <ol className="turns" aria-label="What was said">
          {recording.turns.map((line, i) => (
            <Turn key={line.link} ref={i === turn ? here : undefined} turn={line} here={i === turn} />
          ))}
        </ol>
      )}
    </div>
  );
}
