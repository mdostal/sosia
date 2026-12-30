// First run (ap-02): the owner's name, and then there is one empty twin. Nothing
// else is asked first: no account, no address, no model. The other way in is a
// look at a made-up twin, which lives in a folder of its own and can be left.
import { useEffect, useId, useState } from "react";
import { Desktop } from "../parts/Desktop.tsx";

import { ApiError, send, type Status } from "../api.ts";
import logoDark from "../parts/logo-color-dark.svg";
import logo from "../parts/logo-color.svg";
import { lessMotion, Opening } from "../parts/Opening.tsx";

/** The longest name the server takes (src/first-run.ts). */
export const MAX_NAME = 120;

export function FirstRun({ film, onMade, onLooking, onSessionEnded }: { film: boolean; onMade: (twin: Status) => void; onLooking: () => void; onSessionEnded: () => void }) {
  // With less motion the film is never played: the logo stands there from the start.
  const [playing, setPlaying] = useState(() => film && !lessMotion());
  const [name, setName] = useState("");
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const nameId = useId();
  const hintId = useId();
  const problemId = useId();

  const failed = (error: unknown) => {
    setWorking(false);
    if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
    setProblem(error instanceof ApiError ? error.message : "Something went wrong in Sosia. Nothing was made.");
  };

  const make = (event: React.FormEvent) => {
    event.preventDefault();
    if (working) return;
    if (!/\p{L}/u.test(name)) return setProblem("Write the name your documents use, with at least one letter.");
    setWorking(true);
    setProblem(null);
    send<{ twin: Status }>("POST", "/api/twin", { name })
      .then(({ twin }) => onMade(twin))
      .catch(failed);
  };

  const look = () => {
    if (working) return;
    setWorking(true);
    setProblem(null);
    send("POST", "/api/demo")
      .then(() => onLooking())
      .catch(failed);
  };

  // Played once (or left out for less motion): a later start opens at once.
  // If this is not kept, the film may play once more; nothing else is lost.
  const markSeen = () => void send("POST", "/api/opening").catch(() => undefined);
  const filmEnded = () => {
    setPlaying(false);
    markSeen();
  };
  useEffect(() => {
    if (film && lessMotion()) markSeen();
    // Once, for the start this screen was opened on.
  }, []);

  return (
    <div className="first-run">
      {playing && <Opening onDone={filmEnded} />}
      <div className="first-run-you">
        <div className="first-run-lead">
          <img className="logo-light first-run-logo" src={logo} width="900" height="780" alt="Two people face each other, a book between them" />
          <img className="logo-dark first-run-logo" src={logoDark} width="900" height="780" alt="Two people face each other, a book between them" />
          <b className="first-run-word">Sosia</b>
        </div>
        <div className="first-run-say">
          <h1>Make the other you.</h1>
          <p>It knows what you know, shows where it got it, and says “not on file” when it does not.</p>
        </div>
      </div>
      <form className="first-run-form" onSubmit={make} aria-label="Make your twin" noValidate>
        <div className="first-run-step">
          <h2>
            <label htmlFor={nameId}>What are you called?</label>
          </h2>
          <small id={hintId} className="soft">
            The name your documents and transcripts use. Only you see it.
          </small>
          <input
            id={nameId}
            name="name"
            autoComplete="name"
            maxLength={MAX_NAME}
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-describedby={problem ? `${hintId} ${problemId}` : hintId}
            aria-invalid={problem ? true : undefined}
          />
        </div>
        <div className="first-run-step">
          <div className="row">
            <button type="submit" className="btn btn-twin mo-press" disabled={working}>
              Make my twin
            </button>
            <button type="button" className="text-button" onClick={look} disabled={working}>
              Look at a made-up one first
            </button>
          </div>
          {problem && (
            <p id={problemId} role="alert" className="mo-appear first-run-problem">
              {problem}
            </p>
          )}
          <Desktop first />
          <small className="soft">Everything is kept in one folder on this computer. No account.</small>
        </div>
      </form>
    </div>
  );
}
