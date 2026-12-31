// One whole recording, opened at its turn. A held one says when and why it waits;
// its title and words come only after a deliberate "Show it to me".
import { useEffect, useRef, useState } from "react";

import { ApiError, get, send, type Recording as Whole } from "../api.ts";
import { whyNotOpen } from "../parts/cannot-open.ts";
import { Mark } from "../parts/Marks.tsx";
import { State } from "../parts/State.tsx";
import { day, heldSays, Turn } from "../parts/Turns.tsx";

type Loaded = { state: "loading" } | { state: "failed"; message: string } | { state: "held"; recording: Whole; asked: boolean } | { state: "open"; recording: Extract<Whole, { title: string }> };

export function Recording({ id, turn, onSessionEnded }: { id: number; turn: number | null; onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const here = useRef<HTMLLIElement>(null);
  const [visible, setVisible] = useState(20);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const choose = async (speaker: string, owner: boolean) => {
    setBusy(true); setProblem(null);
    try {
      await send("POST", `/api/recordings/${id}/${owner ? "unname" : "speaker"}`, { speaker });
      read(true);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      else setProblem("Sosia could not change this passage.");
    } finally { setBusy(false); }
  };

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
        setLoaded({ state: "failed", message: error instanceof ApiError && error.code === "not_found" ? "That recording is not on file. That does not mean no." : whyNotOpen(error) });
      });
    return () => {
      live = false;
    };
  };

  useEffect(() => {
    setLoaded({ state: "loading" });
    setVisible(Math.max(20, (turn ?? 0) + 1));
    return read(false);
  }, [id]);

  useEffect(() => {
    if (turn !== null) setVisible(n => Math.max(n, turn + 1));
  }, [turn]);

  useEffect(() => {
    if (loaded.state !== "open" || !here.current) return;
    here.current.focus();
    here.current.scrollIntoView?.({ block: "center" });
  }, [loaded.state, turn, visible]);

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
      {recording.localMedia && <p className="soft">Check the original. Choose only passages where every word is yours.</p>}
      {problem && <p role="alert">{problem}</p>}
      {recording.turns.length === 0 && recording.text ? (
        <p className="recording-text">{recording.text}</p>
      ) : (
        <ol className="turns" aria-label="What was said">
          {(recording.localMedia ? recording.turns.slice(0, visible) : recording.turns).map((line, i) => (
            <Turn key={line.link} ref={i === turn ? here : undefined} turn={line} here={i === turn}>
              {recording.localMedia && line.speaker && <button type="button" className="btn mo-press" disabled={busy} onClick={() => void choose(line.speaker!, line.owner)}>
                {line.owner ? "That is not me" : "That is me"}
              </button>}
            </Turn>
          ))}
        </ol>
      )}
      {recording.localMedia && visible < recording.turns.length && <button type="button" className="btn mo-press" onClick={() => setVisible(n => n + 20)}>Show more</button>}
    </div>
  );
}
