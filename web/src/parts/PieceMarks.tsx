// What the owner says of a piece itself: work or outside work, since when, who may see it, and its side. The same on a
// drawn page and beside an opened source. Nothing is read from the twin before the owner opens it on a page.
import { useEffect, useId, useRef, useState } from "react";

import { ApiError, get, send, type Opened, type PieceSide, type Seen, type SeenAnswer, type Side } from "../api.ts";
import { CARD_WORDS } from "./card-words.ts";
import { PieceSideChoice, pieceWhere, sideName } from "./PieceSides.tsx";
import { SEEN_LEVELS, seenFrom } from "./seen.ts";
import { SwitchedOff } from "./SwitchedOff.tsx";

const MARKED = new Set(["skill", "concept", "methodology", "project"]);
type Life = "work" | "outside" | "both" | null;
const LIVES: Array<{ life: Life; label: string }> = [
  { life: "work", label: "Work" },
  { life: "outside", label: "Outside work" },
  { life: "both", label: "Both" },
  { life: null, label: "Not said" },
];

/**
 * Whether a skill or a project is work, outside work or both, and since when
 * (rt-21). Only the owner says it. Marked outside work, it stays out of
 * resumes, job answers and every side about work.
 */
function LifeMark({ id, mirror, life, sinceWords, onChanged, onSessionEnded }: { id: number; mirror: boolean; life: unknown; sinceWords: unknown; onChanged: () => void; onSessionEnded: () => void }) {
  const [mark, setMark] = useState<Life>(LIVES.find((one) => one.life === life)?.life ?? null);
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const name = useId();
  const save = async (what: { life: Life } | { since: string | null }, done: string) => {
    setProblem(null);
    setSaid("");
    try {
      await send("POST", "/api/facts/life", { id, ...what });
      if ("life" in what) setMark(what.life);
      setSaid(done);
      onChanged();
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setProblem(error instanceof ApiError ? error.message : "Sosia could not keep that.");
    }
  };
  return (
    <section className="source-body seen-it" aria-labelledby={`${name}-h`}>
      <h3 id={`${name}-h`}>Work or outside work</h3>
      <fieldset>
        <legend className="soft">Outside work stays out of resumes, job answers and your sides about work.</legend>
        {LIVES.map((one) => (
          <label key={one.label} className="seen-level">
            <input type="radio" name={name} checked={mark === one.life} disabled={mirror} onChange={() => void save({ life: one.life }, `Saved: ${one.label}.`)} />
            <span>{one.label}</span>
          </label>
        ))}
      </fieldset>
      <form
        className="pick"
        onSubmit={(event) => {
          event.preventDefault();
          const words = (event.currentTarget.elements.namedItem("since") as HTMLInputElement).value.trim();
          void save({ since: words || null }, words ? "Saved, as your own word." : "Since when is not said any more.");
        }}
      >
        <label htmlFor={`${name}-since`}>Since when</label>
        <input id={`${name}-since`} name="since" defaultValue={typeof sinceWords === "string" ? sinceWords : ""} maxLength={200} placeholder="since 2009" autoComplete="off" />
        <span className="rw-do">
          <button type="submit" className="btn mo-press" disabled={mirror}>
            Save since when
          </button>
        </span>
      </form>
      <SwitchedOff off={mirror} />
      {problem && <p role="alert">{problem}</p>}
      <p aria-live="polite" aria-atomic="true" className="soft">
        {said}
      </p>
    </section>
  );
}

/**
 * Who may see this piece, for anybody but the owner (so-03): its level and
 * where that comes from, and the owner's choice. A skill starts described;
 * a client is asked "May we name them?". If Sosia cannot tell, nothing
 * shows: the rest of the source still opens.
 */
export function WhoMaySeeIt({ link, onSessionEnded }: { link: string; onSessionEnded: () => void }) {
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
      <fieldset>
          <legend className="soft">For anybody but you. {seenFrom(answer)}</legend>
          {SEEN_LEVELS.filter(level => !answer.skill || level.seen !== "public").map((level) => (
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
            <button type="button" className="btn mo-press" onClick={() => void choose("/api/seen/pieces", { link, seen: null }, answer.skill ? "This skill may be described again." : "This piece follows its source again.")}>
              {answer.skill ? "Use the skill default" : "Follow its source"}
            </button>
          )}
        </fieldset>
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
 * owner lets see it. A skill belongs to every side its mark allows. With no side made yet, or
 * if Sosia cannot tell, nothing shows: the rest of the source still opens.
 */
export function ItsSide({ link, onSessionEnded }: { link: string; onSessionEnded: () => void }) {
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

/** On a drawn page: closed, so that the page stays short. */
export function PieceMarks({ id, link, kind, readOnly, onChanged, onSessionEnded }: { id: number; link: string; kind: string; readOnly: boolean; onChanged?: () => void; onSessionEnded: () => void }) {
  const [open, setOpen] = useState(false);
  const [node, setNode] = useState<NonNullable<Opened["fact"]>["node"] | "failed" | null>(null);
  /** Marking a piece changes which sides may see it, so that part reads again. */
  const [marks, setMarks] = useState(0);
  const body = useId();
  // A copy has none of this, unless it stood here already: then it stays, switched off, with what was typed.
  const begun = useRef(false);
  if (!open) begun.current = false;
  else if (!readOnly && node !== null && node !== "failed") begun.current = true;
  const marked = MARKED.has(kind) && (!readOnly || begun.current);
  useEffect(() => {
    if (!open || !marked) return;
    let live = true;
    get<Opened>("/api/open", { link })
      .then((found) => live && setNode(found.fact?.node ?? "failed"))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        setNode("failed");
      });
    return () => {
      live = false;
    };
  }, [open, marked, link, onSessionEnded]);
  return (
    <div className="pg-marks">
      <button type="button" className="lk mo-press pg-all" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)}>
        {marked ? CARD_WORDS.marksOfPiece : CARD_WORDS.whoMaySeeIt}
      </button>
      <div id={body} hidden={!open}>
        {open && (
          <div className="mo-appear">
            {marked && node === null && <p role="status">Opening…</p>}
            {marked && node === "failed" && <p role="alert">{CARD_WORDS.marksFailed}</p>}
            {marked && node !== null && node !== "failed" && (
              <LifeMark
                id={id}
                mirror={readOnly}
                life={node.attributes?.life}
                sinceWords={node.attributes?.sinceWords}
                onChanged={() => {
                  setMarks((n) => n + 1);
                  onChanged?.();
                }}
                onSessionEnded={onSessionEnded}
              />
            )}
            <WhoMaySeeIt link={link} onSessionEnded={onSessionEnded} />
            <ItsSide key={marks} link={link} onSessionEnded={onSessionEnded} />
          </div>
        )}
      </div>
    </div>
  );
}
