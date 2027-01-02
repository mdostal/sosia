// Review by talking (story so-05): what waits, about eight at a time, skill
// levels first, repeats of one fact as one question. The owner answers in
// their own words; Sosia reads back what it will store and what stays
// waiting, and stores only on the owner's yes to that read-back. No answer is
// never an answer: closing this or saying nothing changes nothing.
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, send, type ReviewReadBack, type ReviewTalk } from "../api.ts";
import { useCopy, useFollow } from "../follow.ts";
import { SwitchedOff } from "./SwitchedOff.tsx";

type State = { kind: "none" } | { kind: "talk"; talk: ReviewTalk } | { kind: "read"; talk: ReviewTalk; read: ReviewReadBack };

export function Review({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [state, setState] = useState<State>({ kind: "none" });
  const [skip, setSkip] = useState(0);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const stands = useRef({ kind: state.kind, typed: false });
  stands.current = { kind: state.kind, typed: answer.trim() !== "" };
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const failed = useCallback(
    (error: unknown, quiet = false) => {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      if (!quiet) setProblem(error instanceof ApiError ? error.message : "Sosia could not reach its server. Nothing was changed.");
    },
    [onSessionEnded],
  );

  const load = useCallback(
    (at: number, quiet = false) => {
      get<{ talk: ReviewTalk | null; mirror?: boolean }>("/api/review", at ? { skip: at } : {})
        .then(({ talk, mirror }) => {
          if (!alive.current) return;
          // The records changed hands: what is answered here stays. A copy only switches it off, and a read-back is
          // checked by the server when it is stored.
          if (quiet && (mirror || stands.current.kind === "read" || (!talk && stands.current.typed))) return;
          setSkip(at);
          setState(talk ? { kind: "talk", talk } : { kind: "none" });
        })
        // Without the review the chat still works: a twin with nothing waiting, a mirror, or no twin shows no review.
        .catch((error: unknown) => alive.current && failed(error, true));
    },
    [failed],
  );
  useEffect(() => load(0), [load]);
  const copy = useCopy(false);
  useFollow(() => load(skip, true), state.kind === "none");

  if (state.kind === "none" && !done) return null;

  const readIt = async () => {
    if (state.kind === "none") return;
    setBusy(true);
    setProblem(null);
    try {
      const { readBack } = await send<{ readBack: ReviewReadBack }>("POST", "/api/review", { answer, ...(skip ? { skip } : {}) });
      if (alive.current) setState({ kind: "read", talk: state.talk, read: readBack });
    } catch (error) {
      failed(error);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const store = async () => {
    if (state.kind !== "read") return;
    setBusy(true);
    setProblem(null);
    try {
      const { stored, talk } = await send<{ stored: { yes: unknown[]; no: number[] }; talk: ReviewTalk | null }>("POST", "/api/review", { answer: state.read.answer, ...(skip ? { skip } : {}), yes: state.read.token });
      if (!alive.current) return;
      const count = stored.yes.length + stored.no.length;
      setDone(`Stored. ${count === 1 ? "One suggestion was" : `${count} suggestions were`} settled, with your words as proof.`);
      setAnswer("");
      setState(talk ? { kind: "talk", talk } : { kind: "none" });
    } catch (error) {
      if (error instanceof ApiError && error.code === "changed" && alive.current) {
        setProblem(error.message);
        setState({ kind: "talk", talk: state.talk });
        return;
      }
      failed(error);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const talk = state.kind === "none" ? null : state.talk;
  return (
    <section className="review mo-appear" aria-label="What waits for you">
      <h2>What waits for you</h2>
      {done && (
        <p role="status" className="soft">
          {done}
        </p>
      )}
      {problem && (
        <p role="alert" className="talk-error">
          {problem}
        </p>
      )}
      {talk && (
        <>
          <p className="soft">
            {talk.left === 1 ? "One question waits." : `${talk.left} questions wait.`} Talk {talk.skip + 1} of {talk.talks}. Nothing is stored until you say yes to what Sosia reads back.
          </p>
          <p className="review-question">{talk.question}</p>
          <ul className="review-items">
            {talk.items.map((item) => (
              <li key={item.ids[0]}>
                <strong>{item.name}</strong>
                {item.suggested.length > 0 && <span className="soft"> (suggested: {item.suggested.join(", ")})</span>}
                {item.ids.length > 1 && <span className="soft"> · from {item.ids.length} places</span>}
              </li>
            ))}
          </ul>
          {state.kind === "talk" && (
            <form
              className="review-answer"
              aria-label="Your answer"
              onSubmit={(event) => {
                event.preventDefault();
                void readIt();
              }}
            >
              <label htmlFor="review-answer">In your own words</label>
              <textarea id="review-answer" value={answer} maxLength={4000} rows={3} onChange={(event) => setAnswer(event.target.value)} />
              <p className="draft-actions">
                <button type="submit" className="btn btn-twin mo-press" disabled={copy || busy || answer.trim() === ""} aria-describedby={copy ? "review-off" : undefined}>
                  Read it back
                </button>
                {talk.skip + 1 < talk.talks && (
                  <button type="button" className="text-button mo-press" disabled={copy || busy} onClick={() => load(talk.skip + 1)}>
                    Later: the next questions
                  </button>
                )}
              </p>
              <SwitchedOff id="review-off" off={copy} />
            </form>
          )}
          {state.kind === "read" && (
            <div className="review-readback" aria-label="What Sosia read">
              <p>{state.read.said}</p>
              {state.read.store.length > 0 && (
                <ul aria-label="Will be stored">
                  {state.read.store.map((item) => (
                    <li key={item.ids[0]}>
                      {item.name}: {item.level ?? item.answer}
                    </li>
                  ))}
                </ul>
              )}
              {state.read.unclear.length > 0 && (
                <ul aria-label="Stays waiting">
                  {state.read.unclear.map((item) => (
                    <li key={item.ids[0]} className="soft">
                      {item.name}: {item.reason}
                    </li>
                  ))}
                </ul>
              )}
              <p className="draft-actions">
                {state.read.store.length > 0 && (
                  <button type="button" className="btn btn-twin mo-press" disabled={copy || busy} aria-describedby={copy ? "review-off" : undefined} onClick={() => void store()}>
                    Yes, store this
                  </button>
                )}
                <button type="button" className="text-button mo-press" disabled={busy} onClick={() => setState({ kind: "talk", talk: state.talk })}>
                  Say it again
                </button>
              </p>
              <SwitchedOff id="review-off" off={copy} />
            </div>
          )}
        </>
      )}
    </section>
  );
}
