// One whole recording, opened at its turn. A held one says when and why it waits;
// its title and words come only after a deliberate "Show it to me".
import { useEffect, useRef, useState } from "react";

import { ApiError, get, send, type Recording as Whole } from "../api.ts";
import { useCopy, useFollow } from "../follow.ts";
import { whyNotOpen } from "../parts/cannot-open.ts";
import { RecordingChoices, RecordingWhy } from "../parts/RecordingHold.tsx";
import { day, Turn } from "../parts/Turns.tsx";

type Loaded = { state: "loading" } | { state: "failed"; message: string } | { state: "held"; recording: Whole; asked: boolean } | { state: "open"; recording: Extract<Whole, { title: string }> };

export function Recording({ id, turn, onSessionEnded }: { id: number; turn: number | null; onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const here = useRef<HTMLLIElement>(null);
  const [visible, setVisible] = useState(20);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // What the last decision came to: read out, and where the keyboard goes, since the button that was pressed is gone.
  const [became, setBecame] = useState("");
  const note = useRef<HTMLParagraphElement>(null), toNote = useRef(false);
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

  const current = useRef(id);
  current.current = id;
  const read = (show: boolean, quiet = false) => {
    let live = true;
    get<Whole>(`/api/recordings/${id}`, show ? { show: 1 } : {})
      .then((recording) => {
        if (!live || current.current !== id) return;
        if (recording.turns) setLoaded({ state: "open", recording });
        else setLoaded({ state: "held", recording, asked: false });
      })
      .catch((error: unknown) => {
        if (!live || current.current !== id) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        const next: Loaded = { state: "failed", message: error instanceof ApiError && error.code === "not_found" ? "That recording is not on file. That does not mean no." : whyNotOpen(error) };
        setLoaded((was) => (quiet && (was.state === "open" || was.state === "held") ? was : next));
      });
    return () => {
      live = false;
    };
  };

  useEffect(() => {
    setLoaded({ state: "loading" });
    setBecame("");
    setVisible(Math.max(20, (turn ?? 0) + 1));
    return read(false);
  }, [id]);

  // The records changed hands: its words stay open, and it says what is true now.
  useFollow(() => void read(loaded.state === "open", true), loaded.state === "failed");
  const copy = useCopy(false);

  useEffect(() => {
    if (turn !== null) setVisible(n => Math.max(n, turn + 1));
  }, [turn]);

  useEffect(() => {
    if (!toNote.current || !became || !note.current) return;
    toNote.current = false;
    note.current.focus();
  }, [became, loaded]);

  useEffect(() => {
    if (loaded.state !== "open" || !here.current || became) return;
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
  const decided = (said: string, shown: boolean) => {
    toNote.current = true;
    setBecame(said);
    read(shown);
  };
  const status = (
    <p role="status" ref={note} tabIndex={-1} className={became ? "held-note" : "visually-hidden"}>
      {became}
    </p>
  );
  if (loaded.state === "held")
    return (
      <div className="recording">
        <h1>A held recording</h1>
        <p className="soft">{day(loaded.recording.date)}</p>
        {status}
        <RecordingWhy held={loaded.recording.held!} hiddenFacts={loaded.recording.hiddenFacts} />
        {loaded.asked && <p role="status">Opening…</p>}
        <RecordingChoices id={id} held={loaded.recording.held} choice={loaded.recording} speakers={[]} asked={loaded.asked} onShow={() => (setLoaded({ ...loaded, asked: true }), read(true))} onDone={(said) => decided(said, false)} onSessionEnded={onSessionEnded} />
      </div>
    );
  const { recording } = loaded;
  return (
    <div className="recording mo-appear">
      <h1>{recording.held ? "A held recording" : recording.title}</h1>
      {status}
      {recording.held && (
        <>
          <RecordingWhy held={recording.held} hiddenFacts={recording.hiddenFacts} />
          <p className="held-note">Shown to you only.</p>
        </>
      )}
      <RecordingChoices id={id} held={recording.held} choice={recording} speakers={recording.localMedia ? [] : (recording.speakers ?? [])} asked onShow={() => undefined} onDone={(said) => decided(said, true)} onSessionEnded={onSessionEnded} />
      {recording.held && <h2>{recording.title}</h2>}
      <p className="soft">
        {day(recording.date)} · {recording.turns.length.toLocaleString("en")} {recording.turns.length === 1 ? "turn" : "turns"}
      </p>
      {!recording.held && <p className="soft">{recording.searched === false ? "It is kept for you to read: your twin does not search recordings from this program." : "Only your own words are searched. What others said is kept for context."}</p>}
      {recording.localMedia && recording.canChange !== false && <p className="soft">Check the original. Choose only passages where every word is yours.</p>}
      {problem && <p role="alert">{problem}</p>}
      {recording.turns.length === 0 && recording.text ? (
        <p className="recording-text">{recording.text}</p>
      ) : (
        <ol className="turns" aria-label="What was said">
          {(recording.localMedia ? recording.turns.slice(0, visible) : recording.turns).map((line, i) => (
            <Turn key={line.link} ref={i === turn ? here : undefined} turn={line} here={i === turn}>
              {recording.localMedia && recording.canChange !== false && line.speaker && <button type="button" className="btn mo-press" disabled={copy || busy} onClick={() => void choose(line.speaker!, line.owner)}>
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
