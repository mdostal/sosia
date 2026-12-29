// The source behind a claim: it lies over the margin, from the right (mo-source).
// It opens every kind of twin link: a fact, a piece of evidence, a recording at its turn.
// A held piece shows its reason; a held recording's words come only when the owner asks.
// Who may see it, and its side, are the owner's choices, made right here.
// Everything in it is record text, shown as text.
import { useEffect, useId, useRef, useState } from "react";

import { ApiError, get, send, type Opened, type PieceSide, type Recording, type Seen, type SeenAnswer, type Side } from "../api.ts";
import { openHref, recordingHref } from "../route.ts";
import { Mark } from "./Marks.tsx";
import { PieceSideChoice, pieceWhere, sideName } from "./PieceSides.tsx";
import { SEEN_LEVELS, seenFrom } from "./seen.ts";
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
      {loaded.state === "open" && <WhoMaySeeIt key={link} link={link} onSessionEnded={onSessionEnded} />}
      {loaded.state === "open" && <ItsSide key={`side ${link}`} link={link} onSessionEnded={onSessionEnded} />}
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
        {/^sosia:document\/\d+#line=\d+$/.test(found.evidence.source) && (
          <p>
            <a className="mo-link" href={openHref(found.evidence.source)}>
              Open the document at this line
            </a>
          </p>
        )}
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
  if (found.lines) {
    return (
      <div className="source-body">
        <p className="soft">Document</p>
        {found.name && <h3>{found.name}</h3>}
        {found.date && <p className="soft">Added {day(found.date)}</p>}
        {found.note ? (
          <p>The file is kept, but Sosia found no text in it.</p>
        ) : (
          <ol className="doc-at" aria-label="Where it is written">
            {found.lines.map((line) => (
              <li key={line.link} value={line.line} className={line.here ? "here" : undefined} aria-current={line.here ? "true" : undefined}>
                {line.text}
              </li>
            ))}
          </ol>
        )}
        {found.lineCount !== undefined && found.lineCount > 0 && <p className="soft">{found.lineCount.toLocaleString("en")} lines in all.</p>}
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

/**
 * Who may see this piece, for anybody but the owner (so-03): its level and
 * where that comes from, and the owner's choice. A skill has no level of its
 * own; a client is asked "May we name them?". If Sosia cannot tell, nothing
 * shows: the rest of the source still opens.
 */
function WhoMaySeeIt({ link, onSessionEnded }: { link: string; onSessionEnded: () => void }) {
  const [answer, setAnswer] = useState<SeenAnswer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const name = useId();

  useEffect(() => {
    let live = true;
    get<SeenAnswer>("/api/seen", { link })
      .then((found) => live && setAnswer(found))
      .catch((error: unknown) => {
        if (live && error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      });
    return () => {
      live = false;
    };
  }, [link, onSessionEnded]);

  const choose = async (route: string, body: unknown, done: string) => {
    setProblem(null);
    setSaid("");
    try {
      setAnswer(await send<SeenAnswer>("PUT", route, body));
      setSaid(done);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setProblem(error instanceof ApiError ? error.message : "Sosia could not keep that choice.");
    }
  };

  if (!answer) return null;
  return (
    <section className="source-body seen-it" aria-labelledby={`${name}-h`}>
      <h3 id={`${name}-h`}>Who may see it</h3>
      {answer.skill ? (
        <p className="soft">{seenFrom(answer)}</p>
      ) : (
        <fieldset>
          <legend className="soft">For anybody but you. {seenFrom(answer)}</legend>
          {SEEN_LEVELS.map((level) => (
            <label key={level.seen} className="seen-level">
              <input
                type="radio"
                name={name}
                value={level.seen}
                checked={answer.seen === level.seen && !answer.again}
                onChange={() => void choose("/api/seen/pieces", { link, seen: level.seen satisfies Seen }, `This piece: ${level.label}.`)}
              />
              <span>
                <b>{level.label}</b> <span className="soft">{level.says}</span>
              </span>
            </label>
          ))}
          {answer.from === "piece" && (
            <button type="button" className="btn mo-press" onClick={() => void choose("/api/seen/pieces", { link, seen: null }, "This piece follows its source again.")}>
              Follow its source
            </button>
          )}
        </fieldset>
      )}
      {answer.client && (
        <p>
          <button
            type="button"
            className={`o mo-press${answer.client.named ? " on" : ""}`}
            aria-pressed={answer.client.named}
            onClick={() => void choose("/api/seen/clients", { link, yes: !answer.client!.named }, answer.client!.named ? "This client is not named any more." : "This client may be named.")}
          >
            May we name them?
          </button>{" "}
          <span className="soft">{answer.client.named ? "Yes: answers may name them." : `Not yet: answers call them "a client".`}</span>
        </p>
      )}
      {problem && <p role="alert">{problem}</p>}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {said}
      </div>
    </section>
  );
}

/**
 * The piece's side (so-17): its own, or its source's, and the other sides the
 * owner lets see it. A skill belongs to every side. With no side made yet, or
 * if Sosia cannot tell, nothing shows: the rest of the source still opens.
 */
function ItsSide({ link, onSessionEnded }: { link: string; onSessionEnded: () => void }) {
  const [answer, setAnswer] = useState<(PieceSide & { sides: Side[] }) | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const name = useId();

  useEffect(() => {
    let live = true;
    get<PieceSide & { sides: Side[] }>("/api/sides/piece", { link })
      .then((found) => live && setAnswer(found))
      .catch((error: unknown) => {
        if (live && error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      });
    return () => {
      live = false;
    };
  }, [link, onSessionEnded]);

  const choose = async (method: "PUT" | "POST", route: string, body: unknown, done: string) => {
    setProblem(null);
    setSaid("");
    try {
      await send(method, route, body);
      setAnswer(await get<PieceSide & { sides: Side[] }>("/api/sides/piece", { link }));
      setSaid(done);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setProblem(error instanceof ApiError ? error.message : "Sosia could not keep that choice.");
    }
  };

  if (!answer || answer.sides.length === 0) return null;
  const { sides } = answer;
  return (
    <section className="source-body side-it" aria-labelledby={`${name}-h`}>
      <h3 id={`${name}-h`}>Its side</h3>
      <p className="soft">{pieceWhere(sides, answer)}</p>
      <PieceSideChoice
        piece={{ ...answer, title: "this piece" }}
        sides={sides}
        onSide={(side) => void choose("PUT", "/api/sides/pieces", { link, side }, side === null ? "This piece follows its source again." : `This piece: ${sideName(sides, side)}.`)}
        onCross={(side, yes) => void choose("POST", "/api/sides/cross", { link, side: side.id, yes }, yes ? `${side.name} may see this piece.` : `This piece stays out of ${side.name}.`)}
      />
      {problem && <p role="alert">{problem}</p>}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {said}
      </div>
    </section>
  );
}
