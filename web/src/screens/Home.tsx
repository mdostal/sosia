// Home: what is in the twin, and what is missing.
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, type FactRow, type ModelAnswer, type Page, type Status, type VoiceRound } from "../api.ts";
import { Mark } from "../parts/Marks.tsx";
import { ModelStopped } from "../parts/ModelStopped.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { State } from "../parts/State.tsx";
import { askHref } from "../route.ts";
import { FirstRun } from "./FirstRun.tsx";

type Loaded =
  | { state: "loading" }
  | { state: "none"; film: boolean }
  | { state: "newer" }
  | { state: "failed" }
  | { state: "ready"; twin: Status; waiting: FactRow[]; made?: boolean };

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** What /api/status says besides the twin's counts. */
interface Said {
  twin: Status | null;
  /** True while the window looks at the made-up twin. */
  demo?: boolean;
  /** "new" until the opening film was played on this computer. */
  opening?: "new";
}

/** `onChanged`: the twin the window shows is another now (the made-up one, looked at); the window starts over. */
export function Home({ onSessionEnded, onChanged = () => location.reload() }: { onSessionEnded: () => void; onChanged?: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [open, setOpen] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const { twin, opening } = await get<Said>("/api/status");
      if (!twin) return live && setLoaded({ state: "none", film: opening === "new" });
      const waiting = twin.facts > twin.factsConfirmed + twin.factsDenied ? (await get<Page<FactRow>>("/api/facts", { waiting: 1, limit: 5 })).items : [];
      if (live) setLoaded({ state: "ready", twin, waiting });
    })().catch((error: unknown) => {
      if (!live) return;
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      if (error instanceof ApiError && error.code === "newer_format") return setLoaded({ state: "newer" });
      if (error instanceof ApiError && error.code === "no_twin") return setLoaded({ state: "none", film: false });
      setLoaded({ state: "failed" });
    });
    return () => {
      live = false;
    };
  }, [onSessionEnded]);

  const close = useCallback(() => {
    setOpen(null);
    opener.current?.focus();
  }, []);

  if (loaded.state === "none") {
    return <FirstRun film={loaded.film} onMade={(twin) => setLoaded({ state: "ready", twin, waiting: [], made: true })} onLooking={onChanged} onSessionEnded={onSessionEnded} />;
  }

  return (
    <>
      <h1>Your twin</h1>
      {loaded.state === "ready" && <ModelStopped />}
      {loaded.state === "loading" && <p role="status">Opening your twin…</p>}
      {loaded.state === "newer" && <State kind="newer_format" />}
      {loaded.state === "failed" && (
        <p role="alert" className="mo-appear">
          Sosia could not read the twin just now. Nothing was changed. Try again in a moment.
        </p>
      )}
      {loaded.state === "ready" && (
        <Ready
          twin={loaded.twin}
          waiting={loaded.waiting}
          made={loaded.made ?? false}
          onOpen={(link, button) => {
            opener.current = button;
            setOpen(link);
          }}
        />
      )}
      {open && <SourcePanel link={open} mirror={loaded.state === "ready" && loaded.twin.mode === "mirror"} onClose={close} onSessionEnded={onSessionEnded} />}
    </>
  );
}

function Ready({ twin, waiting, made, onOpen }: { twin: Status; waiting: FactRow[]; made: boolean; onOpen: (link: string, button: HTMLButtonElement) => void }) {
  if (twin.facts === 0 && twin.evidence === 0 && twin.ownPassages === 0) {
    // Just made: the twin comes to the door once (`first-run` in motion.yaml), with a small 1.
    if (made) {
      return (
        <div className="mo-meet-first just-made">
          <p className="just-made-says">
            <span className="count mo-pop" aria-hidden="true">
              1
            </span>{" "}
            Your twin is made. It is yours, in one folder on this computer.
          </p>
          <State kind="empty">
            <NextSteps />
          </State>
          <div className="home">
            <TryAQuestion />
            <FirstSteps twin={twin} />
          </div>
        </div>
      );
    }
    return (
      <>
        <State kind="empty">
          <NextSteps />
        </State>
        <div className="home mo-appear">
          <TryAQuestion />
          <FirstSteps twin={twin} />
        </div>
      </>
    );
  }
  // A fact the owner denied has its answer; it waits for no yes (PANT-4037).
  const toConfirm = twin.facts - twin.factsConfirmed - twin.factsDenied;
  // Waiting lists suggestions besides facts; Home names each kind so the two screens agree (PANT-4039).
  const suggested = twin.suggestionsWaiting;
  const noLevel = twin.skills - twin.skillsWithLevel;
  const held = twin.heldEvidence + Object.values(twin.held).reduce((a, b) => a + b, 0);
  return (
    <div className="home mo-appear">
      {twin.mode === "mirror" && <State kind="mirror" />}
      <TryAQuestion />
      <FirstSteps twin={twin} />
      <HowYouSoundCard />
      <section aria-labelledby="in-it">
        <h2 id="in-it">In it</h2>
        <ul className="counts" aria-label="In your twin">
          <Count n={twin.facts} one="fact" many="facts" sub={`${twin.factsConfirmed.toLocaleString("en")} confirmed by you`} />
          <Count n={twin.skills} one="skill" many="skills" sub={`${twin.skillsWithLevel.toLocaleString("en")} with a level`} />
          <Count n={twin.evidence} one="piece of evidence" many="pieces of evidence" />
          <Count n={twin.ownPassages} one="passage in your own words" many="passages in your own words" />
        </ul>
      </section>
      <section aria-labelledby="missing">
        <h2 id="missing">What is missing</h2>
        <ul className="missing" aria-label="What is missing">
          {toConfirm > 0 && (
            <li>
              <Mark tone="ask" />
              <span>
                <strong>{toConfirm.toLocaleString("en")}</strong> {plural(toConfirm, "fact waits for your yes", "facts wait for your yes")}
              </span>
            </li>
          )}
          {suggested > 0 && (
            <li>
              <Mark tone="ask" />
              <span>
                <strong>{suggested.toLocaleString("en")}</strong> {plural(suggested, "suggestion waits for your yes", "suggestions wait for your yes")}
              </span>
            </li>
          )}
          {noLevel > 0 && (
            <li>
              <Mark tone="ask" />
              <span>
                <strong>{noLevel.toLocaleString("en")}</strong> {plural(noLevel, "skill has no level yet", "skills have no level yet")}
              </span>
            </li>
          )}
          {held > 0 && (
            <li>
              <Mark tone="held" />
              <span>
                <strong>{held.toLocaleString("en")}</strong> {plural(held, "piece is held: it stays out of every answer", "pieces are held: they stay out of every answer")}
              </span>
            </li>
          )}
          {toConfirm <= 0 && suggested <= 0 && noLevel <= 0 && held <= 0 && <li>Nothing waits for you.</li>}
        </ul>
        {toConfirm + suggested > 0 && (
          <p>
            <a className="btn mo-press" href="#/waiting">
              See everything that waits for your yes
            </a>
          </p>
        )}
        {waiting.length > 0 && (
          <>
            <h3 id="waiting">Facts waiting for your yes</h3>
            <ul className="waiting" aria-labelledby="waiting">
              {waiting.map((fact) => (
                <li key={fact.link}>
                  <button type="button" className="row-button mo-press" onClick={(e) => onOpen(fact.link, e.currentTarget)}>
                    <span className="fact-name">{fact.name}</span>
                    <span className="soft">
                      {fact.kind}
                      {fact.level ? `, ${fact.level}` : ", level not set"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {toConfirm > waiting.length && (
              <p>
                <a className="mo-link" href="#/waiting">
                  and {(toConfirm - waiting.length).toLocaleString("en")} more {plural(toConfirm - waiting.length, "fact", "facts")} in Waiting
                </a>
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/** The question Home offers to try (PANT-4409): it opens Talk with the question in the box, not sent. */
export const SAMPLE_QUESTION = "What am I best at, and what shows it?";

function TryAQuestion() {
  return (
    <section className="homecard" aria-labelledby="try-a-question">
      <h2 id="try-a-question">Try a question</h2>
      <p>
        <a className="mo-link sample-question" href={askHref(SAMPLE_QUESTION)}>
          “{SAMPLE_QUESTION}”
        </a>
      </p>
      <p className="soft">Each sentence of the answer links to where it came from.</p>
    </section>
  );
}

/**
 * Four first steps (PANT-4409), gone once all four are done. Drawn only after the model and the chats
 * were read, so no line pops in later. What could not be read stays a step to do: unknown is never "no".
 */
function FirstSteps({ twin }: { twin: Status }) {
  const [read, setRead] = useState<{ model: boolean; asked: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([
      get<ModelAnswer>("/api/model").then((a) => a.model !== null, () => false),
      get<{ items: unknown[] }>("/api/chats").then((page) => page.items.length > 0, () => false),
    ]).then(([model, asked]) => live && setRead({ model, asked }));
    return () => {
      live = false;
    };
  }, []);
  if (!read) return null;
  const steps = [
    { done: twin.evidence > 0 || twin.ownPassages > 0 || twin.facts > 0, href: "#/add", says: "Add a file" },
    { done: twin.factsConfirmed > 0, href: "#/waiting", says: "Say yes to a fact" },
    { done: read.model, href: "#/settings", says: "Choose who thinks with your twin" },
    { done: read.asked, href: askHref(SAMPLE_QUESTION), says: "Ask your twin something" },
  ];
  const done = steps.filter((step) => step.done).length;
  if (done === steps.length) return null;
  return (
    <section className="homecard" aria-labelledby="first-steps">
      <h2 id="first-steps">First steps</h2>
      <p className="soft">
        {done} of {steps.length} done
      </p>
      <ol className="first-steps" aria-label="First steps">
        {steps.map((step) =>
          step.done ? (
            <li key={step.says}>
              <Mark tone="ok" /> <span>{step.says}</span>
            </li>
          ) : (
            <li key={step.says}>
              <a className="mo-link" href={step.href}>
                {step.says}
              </a>
            </li>
          ),
        )}
      </ol>
    </section>
  );
}

/** Five cards about how you sound (vt-06). Nothing at all when there are no cards to answer. */
function HowYouSoundCard() {
  const [now, setNow] = useState<{ stoppedAt: number | null } | null>(null);
  useEffect(() => {
    let live = true;
    get<VoiceRound | { round: null; waiting: number }>("/api/voice/round")
      .then((found) => {
        if (!live) return;
        const open = found.round !== null && !(found as VoiceRound).ended ? (found as VoiceRound) : null;
        if (open && open.answered.length > 0) return setNow({ stoppedAt: open.answered.length + 1 });
        if (open || found.waiting > 0) setNow({ stoppedAt: null });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!now) return null;
  return (
    <section className="homecard" aria-labelledby="how-you-sound">
      <h2 id="how-you-sound">How you sound</h2>
      <p>{now.stoppedAt ? `You stopped at card ${now.stoppedAt} of 5. It is as you left it.` : "Five short cards about how you sound, about a minute."}</p>
      <a className="btn btn-yes mo-press" href="#/voice">
        {now.stoppedAt ? "Go on" : "Start"}
      </a>
    </section>
  );
}

function Count({ n, one, many, sub }: { n: number; one: string; many: string; sub?: string }) {
  return (
    <li className="count-card">
      <span className="big">
        <strong>{n.toLocaleString("en")}</strong> {plural(n, one, many)}
      </span>
      {sub && <span className="soft">{sub}</span>}
    </li>
  );
}

/** What can be done next with an empty twin: each one is enough to begin. */
function NextSteps() {
  return (
    <ul className="next-steps" aria-label="What you can do next">
      <li>
        <a className="mo-link" href="#/settings">
          Choose who thinks with your twin
        </a>
      </li>
      <li>
        Give it your own writing: <code>sosia writing add</code>
      </li>
      <li>
        Bring your record in from GigRadar: <code>sosia import gigradar --db &lt;gigs.db&gt; --owner "&lt;your name&gt;"</code>
      </li>
    </ul>
  );
}
