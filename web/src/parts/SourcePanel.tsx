// The source behind a claim: it lies over the margin, from the right (mo-source).
// It opens every kind of twin link: a fact, a piece of evidence, a recording at its turn.
// A held piece shows its reason; a held recording's words come only when the owner asks.
// Everything in it is record text, shown as text.
import { useEffect, useRef, useState } from "react";

import { ApiError, get, type Opened, type Recording } from "../api.ts";
import { openHref, recordingHref } from "../route.ts";
import { Mark } from "./Marks.tsx";
import { State } from "./State.tsx";
import { day, heldSays, Turn } from "./Turns.tsx";

type Loaded = { state: "loading" } | { state: "open"; found: Opened } | { state: "failed"; message: string };

const LINK = /^sosia:(fact|evidence|recording)\/(\d+)(?:#(turn|t)=(\d+))?$/;

export function SourcePanel({ link, mirror = false, onClose, onSessionEnded }: { link: string; mirror?: boolean; onClose: () => void; onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    setLoaded({ state: "loading" });
    get<Opened>("/api/open", { link })
      .then((found) => live && setLoaded({ state: "open", found }))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        const code = error instanceof ApiError ? error.code : "";
        setLoaded({
          state: "failed",
          message: code === "not_found" ? "That is not on file. That does not mean no." : code === "bad_request" ? "That is not a link to the twin." : "Sosia could not open this source.",
        });
      });
    return () => {
      live = false;
    };
  }, [link, onSessionEnded]);

  useEffect(() => heading.current?.focus(), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside className="source mo-source" aria-label="Source">
      <div className="source-head">
        <h2 ref={heading} tabIndex={-1}>
          Source
        </h2>
        <button type="button" className="btn mo-press" onClick={onClose}>
          Close
        </button>
      </div>
      {mirror && <State kind="mirror" />}
      {loaded.state === "loading" && <p role="status">Opening…</p>}
      {loaded.state === "failed" && <p role="alert">{loaded.message}</p>}
      {loaded.state === "open" && <Body link={link} found={loaded.found} onSessionEnded={onSessionEnded} />}
    </aside>
  );
}

function Body({ link, found, onSessionEnded }: { link: string; found: Opened; onSessionEnded: () => void }) {
  const [, kind, id, unit, place] = LINK.exec(link) ?? [];
  if (found.fact) {
    const { node, evidence } = found.fact;
    return (
      <div className="source-body">
        <p className="soft">{node.kind}</p>
        <h3>{node.name}</h3>
        {node.summary && <p>{node.summary}</p>}
        {found.withdrawn && <Mark tone="no">Withdrawn</Mark>}
        {evidence.length === 0 ? (
          <p className="soft">Nothing on file shows it yet. That does not mean no.</p>
        ) : (
          <ul className="passages" aria-label="Where it comes from">
            {evidence.map((piece) => (
              <li key={piece.id}>
                <blockquote className="mo-exact">{piece.passage}</blockquote>
                <p className="soft">
                  {piece.sourceKind}: {piece.source}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  if (found.held) {
    return kind === "recording" ? (
      <HeldRecording key={link} id={id!} turn={unit === "turn" ? Number(place) : null} date={found.date ?? null} reason={found.held} onSessionEnded={onSessionEnded} />
    ) : (
      <div className="source-body">
        <Mark tone="held" />
        <p>{heldSays(found.held)} It stays out of every answer, and its words are not shown here.</p>
      </div>
    );
  }
  if (found.evidence) {
    const origin = found.origin;
    return (
      <div className="source-body">
        <p className="soft">Evidence</p>
        <blockquote className="mo-exact">{found.evidence.passage}</blockquote>
        <p className="soft">
          {found.evidence.source_kind}: {found.evidence.source}
        </p>
        {origin?.from === "recording" && origin.link && (
          <p>
            <a className="mo-link" href={openHref(origin.link)}>
              Open the recording it comes from
            </a>
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="source-body">
      {found.title && <h3>{found.title}</h3>}
      {found.date && <p className="soft">{day(found.date)}</p>}
      <ol className="turns" aria-label="Where it was said">
        {found.turns?.map((turn, i) => <Turn key={i} turn={turn} here={turn.here} />)}
      </ol>
      {id && (
        <p>
          <a className="mo-link" href={recordingHref(id, unit === "turn" ? Number(place) : null)}>
            Read the whole recording
          </a>
        </p>
      )}
    </div>
  );
}

type Shown = { state: "asked" } | { state: "loading" } | { state: "shown"; recording: Extract<Recording, { title: string }> } | { state: "failed" };

/** A held recording: its date and reason. Its words come only after a deliberate "Show it to me". */
function HeldRecording({ id, turn, date, reason, onSessionEnded }: { id: string; turn: number | null; date: string | null; reason: string; onSessionEnded: () => void }) {
  const [shown, setShown] = useState<Shown>({ state: "asked" });
  const note = useRef<HTMLParagraphElement>(null);
  const here = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (shown.state !== "shown") return;
    note.current?.focus();
    here.current?.scrollIntoView?.({ block: "center" });
  }, [shown.state]);

  const show = () => {
    setShown({ state: "loading" });
    get<Recording>(`/api/recordings/${id}`, { show: 1 })
      .then((recording) => setShown(recording.turns ? { state: "shown", recording } : { state: "failed" }))
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        setShown({ state: "failed" });
      });
  };

  return (
    <div className="source-body">
      <p className="soft">A recording{date ? ` from ${day(date)}` : ""}</p>
      <p>
        <Mark tone="held" /> {heldSays(reason)}
      </p>
      {shown.state === "asked" && <State kind="held" onAction={show} />}
      {shown.state === "loading" && <p role="status">Opening…</p>}
      {shown.state === "failed" && <p role="alert">Sosia could not show this recording.</p>}
      {shown.state === "shown" && (
        <>
          <p ref={note} tabIndex={-1} className="held-note">
            Shown to you only. It is still held: it stays out of every answer.
          </p>
          <h3>{shown.recording.title}</h3>
          <ol className="turns" aria-label="What was said">
            {shown.recording.turns.map((line, i) => (
              <Turn key={line.link} ref={i === turn ? here : undefined} turn={line} here={i === turn} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
