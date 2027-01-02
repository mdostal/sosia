// The way back after an update (rt-44, .pHive/design/career-hold/): the part in Settings, and the
// one page a twin that went back gets. Going back is ink on paper; only a failure is marked.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { ApiError, get, isRemoteOrigin, send } from "../api.ts";
import { useFollow } from "../follow.ts";
import type { BackReport, WayBackAnswer } from "../api/upgrade.ts";
import { EVERY_MS } from "./Busy.tsx";
import { Brand } from "./Frame.tsx";
import { Shape } from "./Marks.tsx";

const BACK = "/api/upgrade/back";
const TITLE = "Your twin is as it was before the update";
const RELEASES = "github.com/mdostal/sosia/releases";
const NO_ANSWER = "Sosia does not answer, so this window cannot say how it ended. Start Sosia again to see.";
/** Formats no released Sosia wrote (1–3, 6–7): the named release reads them and updates them when it opens. */
const INTERMEDIATE_FORMATS = new Set([1, 2, 3, 6, 7]);

const isCode = (error: unknown, ...codes: string[]): boolean => error instanceof ApiError && codes.includes(error.code);
/** The second half of a double click presses nothing. */
const once = (work: () => void) => (event: React.MouseEvent) => {
  if (event.detail <= 1) work();
};
/** A key held down presses once. */
const noRepeat = (event: React.KeyboardEvent) => {
  if (event.repeat && event.key === "Enter") event.preventDefault();
};

/** The day of the update, from the time in the name of the file it kept. */
function dayOf(snapshot: string): string {
  const at = /(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)Z/.exec(snapshot);
  return at ? new Date(`${at[1]}T${at[2]}:${at[3]}:${at[4]}Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "the update";
}

function Line({ n, one, many, note }: { n: number; one: string; many: string; note?: string }) {
  return (
    <li>
      <b>{n || "No"}</b>{" "}
      <span>
        {n === 1 ? one : many}
        {n > 0 && note && (
          <>
            {" "}
            <small className="soft">{note}</small>
          </>
        )}
      </span>
    </li>
  );
}

function Losses({ lost }: { lost: BackReport["lost"] }) {
  const them = (n: number) => (n === 1 ? "it" : "them");
  return (
    <ul className="loss" aria-labelledby="way-lost">
      {/* What was taken in automatically is never called a yes. */}
      <Line n={lost.yeses - lost.automatic} one="yes you gave" many="yeses you gave" />
      <Line n={lost.automatic} one="thing taken in automatically" many="things taken in automatically" />
      <Line n={lost.ties} one="place where you used something" many="places where you used something" note="Counted in the two lines above, too." />
      <Line n={lost.noes} one="no you gave" many="noes you gave" />
      <Line n={lost.added} one="paper you added" many="papers you added" />
      <Line n={lost.holds} one="held paper" many="held papers" note={`The older Sosia does not know about holding. It may read ${them(lost.holds)} and show what is in ${them(lost.holds)}.`} />
      <Line n={lost.recordings} one="recording added" many="recordings added" note="Your interviews count here, too." />
      <Line n={lost.heldRecordings} one="recording you held" many="recordings you held" note={`${lost.heldRecordings === 1 ? "It is" : "They are"} not held in the twin from before. What is in ${them(lost.heldRecordings)} may be shown again.`} />
    </ul>
  );
}

function Report({ report }: { report: BackReport }) {
  return (
    <>
      <h3 id="way-lost" tabIndex={-1} data-way="report">
        What you would lose
      </h3>
      {/* The heading has the focus, so it is there at once; the rest fades in. */}
      <div className="mo-appear">
        <p>All of this came after the update:</p>
        <Losses lost={report.lost} />
        <p>
          <small className="soft">Lost too, but not counted: anything else you changed.</small>
        </p>
        <h3>What stays</h3>
        <ul className="stays">
          {["What you made Sosia forget stays forgotten.", "Today’s twin is not deleted. It is kept aside on this computer."].map((words) => (
            <li key={words}>
              <Shape tone="ok" />
              <span>{words}</span>
            </li>
          ))}
        </ul>
        <h3>What you do then</h3>
        {INTERMEDIATE_FORMATS.has(report.to) ? (
          <p>
            Close Sosia and install version {report.installVersion}. No released Sosia kept a twin in that earlier shape, so version {report.installVersion} updates this twin again when it opens — with the older Sosia, without what came after the update.
          </p>
        ) : (
          <p>Close Sosia and install version {report.installVersion}. This version leaves your twin alone until you ask for the update.</p>
        )}
      </div>
    </>
  );
}

type Step = "offer" | "counting" | "not_counted" | "report" | "asked" | "running" | "failed";
/** What has the focus after a step. */
const FOCUS: Partial<Record<Step, string>> = { counting: "counting", not_counted: "count", report: "report", asked: "cancel", running: "running", failed: "ask" };

export function WayBack({ onSessionEnded, onGoneBack }: { onSessionEnded: () => void; onGoneBack: () => void }) {
  const [step, setStep] = useState<Step | null>(null);
  const [report, setReport] = useState<BackReport | null>(null);
  /** One line and no button: why there is nothing to press here. */
  const [line, setLine] = useState<string | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  /** Whether the owner asked for the count: only then is a failure said aloud. */
  const [pressed, setPressed] = useState(false);
  /** The height the question had: the page does not jump while it runs. */
  const room = useRef(0);
  const part = useRef<HTMLElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const focus = useRef<string | null>(null);

  const go = useCallback((next: Step, to = FOCUS[next]) => {
    focus.current = to ?? null;
    setStep(next);
  }, []);
  useLayoutEffect(() => {
    if (end.current) end.current.style.minHeight = step === "running" || step === "failed" ? `${room.current}px` : "";
  }, [step]);
  useEffect(() => {
    const found = focus.current && part.current?.querySelector<HTMLElement>(`[data-way="${focus.current}"]`);
    focus.current = null;
    if (!found) return;
    found.focus({ preventScroll: true });
    // The whole question or failure in view; when the window is too small for it, what has the focus wins.
    const whole = step === "asked" || step === "failed" ? end.current : null;
    whole?.scrollIntoView?.({ block: "nearest" });
    found.scrollIntoView?.({ block: "nearest" });
  }, [step]);

  /** What the server says now. Null when this part has only one line to say. */
  const look = useCallback(async (): Promise<BackReport | null> => {
    try {
      const found = await get<WayBackAnswer>(BACK);
      if (found.goneBack) onGoneBack();
      if (found.report) return found.report;
      setLine(found.olderIsCopy ? "There is nothing to go back to. The twin kept from before the last update is still a copy of what GigRadar holds." : "There is nothing to go back to. No twin from before an update is kept here.");
    } catch (error) {
      if (isCode(error, "session_ended")) onSessionEnded();
      else if (isCode(error, "forbidden")) setLine("Going back to how it was before the update is done at the computer Sosia runs on.");
      else if (isCode(error, "mirror")) setLine("This twin is a copy of what GigRadar holds, so there is nothing to go back to here.");
      else throw error;
    }
    return null;
  }, [onGoneBack, onSessionEnded]);

  useEffect(() => {
    let live = true;
    look()
      .then((found) => {
        if (!live || !found) return;
        setReport(found);
        setStep("offer");
      })
      .catch(() => live && setStep("not_counted"));
    return () => {
      live = false;
    };
  }, [look]);

  // The records changed hands: a copy has nothing to go back to, and its owner may. A question that is open stays.
  useFollow(() => {
    if (step !== null && step !== "offer" && step !== "not_counted") return;
    look()
      .then((found) => {
        if (!found) return;
        setLine(null);
        setReport(found);
        setStep("offer");
      })
      .catch(() => undefined);
  }, step === "not_counted");

  const count = () => {
    setPressed(true);
    go("counting");
    look()
      .then((found) => {
        if (!found) return;
        setReport(found);
        go("report");
      })
      .catch(() => go("not_counted"));
  };

  const goBack = async () => {
    room.current = end.current?.offsetHeight ?? 0;
    go("running");
    try {
      await send<BackReport>("POST", BACK, { yes: true });
      onGoneBack();
    } catch (error) {
      if (isCode(error, "session_ended")) return onSessionEnded();
      if (error instanceof ApiError && error.code !== "decided") setWhy(error.message);
      else {
        // The answer was lost, not the deed, or another window went back first: ask how it stands before saying anything.
        const stands = await get<WayBackAnswer>(BACK).catch(() => null);
        if (stands?.goneBack) return onGoneBack();
        setWhy(error instanceof ApiError ? error.message : stands ? "Something went wrong in Sosia." : null);
      }
      go("failed");
    }
  };

  if (!step && !line) return null;
  const busy = step === "running" || step === "counting";
  const day = report ? dayOf(report.snapshot) : "";
  const counted = step === "report" || step === "asked" || step === "running" || step === "failed";
  return (
    <section ref={part} className="way" aria-labelledby="way-back" onKeyDown={noRepeat}>
      <h2 id="way-back">Before the last update</h2>
      {line && <p>{line}</p>}
      {!line && report && (
        <>
          <p className="soft">An update of Sosia changed how your twin is kept, on {day}. You can go back. Sosia first shows you what you would lose. This is about the update only, not about going back to the copy from GigRadar.</p>
          <p>
            <button type="button" className="btn mo-press" data-way="open" aria-expanded={step !== "offer"} aria-disabled={busy || undefined} onClick={once(() => (busy ? undefined : step === "offer" ? count() : go("offer", "open")))}>
              Go back to how it was before the update
            </button>
          </p>
        </>
      )}
      {!line && step === "counting" && (
        <p className="way-runs" tabIndex={-1} data-way="counting">
          Counting what you would lose. Nothing is changed.
        </p>
      )}
      {!line && step === "not_counted" && (
        <>
          <div className="way-failed" role={pressed ? "alert" : undefined}>
            <p className="mo-appear">
              <Shape tone="no" /> <b>Sosia could not count what you would lose,</b> so it does not offer to go back. Nothing was changed.
            </p>
          </div>
          <p>
            <button type="button" className="btn mo-press" data-way="count" onClick={once(count)}>
              Try again
            </button>
          </p>
        </>
      )}
      {!line && counted && report && (
        <>
          <Report report={report} />
          <div ref={end} className="way-end">
            {(step === "report" || step === "asked") && (
              <p>
                <button type="button" className="btn mo-press" data-way="ask" aria-expanded={step === "asked"} onClick={once(() => (step === "asked" ? go("report", "ask") : go("asked")))}>
                  Go back
                </button>
              </p>
            )}
            {step === "asked" && (
              <div
                role="group"
                className="way-asked"
                aria-labelledby="way-asks"
                aria-describedby="way-asks-what"
                onKeyDown={(event) => {
                  if (event.key !== "Escape") return;
                  event.preventDefault();
                  go("report", "ask");
                }}
              >
                <h3 id="way-asks" className="mo-appear">
                  Go back to how it was before {day}?
                </h3>
                <p id="way-asks-what" className="mo-appear">
                  You lose what came after the update. Once it has begun it cannot be stopped.
                </p>
                <div className="way-acts">
                  <button type="button" className="btn mo-press" data-way="cancel" onClick={once(() => go("report", "ask"))}>
                    Cancel
                  </button>
                  <button type="button" className="btn mo-press" onClick={once(() => void goBack())}>
                    Go back to before the update
                  </button>
                </div>
              </div>
            )}
            {step === "running" && (
              <p className="way-runs" tabIndex={-1} data-way="running">
                Going back. This cannot be stopped now. Keep Sosia open.
              </p>
            )}
            {step === "failed" && (
              <>
                <div className="way-failed" role="alert">
                  <p className="mo-appear">
                    <Shape tone="no" /> <b>Sosia could not go back.</b> {why ?? NO_ANSWER}
                  </p>
                  {why && <p className="mo-appear">Your twin is as it is now, and nothing was changed.</p>}
                </div>
                <p>
                  <button type="button" className="btn mo-press" data-way="ask" onClick={once(() => go("asked"))}>
                    Try again
                  </button>
                </p>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Something the owner can do about it; for any other reason the page's own sentence is enough. */
const CAN_HELP = ["no_room", "in_use", "busy"];

/** The whole window of a twin that went back: what to do now, and the one button. */
export function GoneBack({ onUpdated, onSessionEnded }: { onUpdated: () => void; onSessionEnded: () => void }) {
  const [found, setFound] = useState<Partial<WayBackAnswer> | null>(null);
  const [device, setDevice] = useState(isRemoteOrigin);
  const [step, setStep] = useState<"done" | "running" | "failed">("done");
  const [why, setWhy] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const was = document.title;
    document.title = TITLE;
    // The page came by itself, not by a key.
    title.current?.focus({ focusVisible: false } as FocusOptions);
    return () => {
      document.title = was;
    };
  }, []);

  useEffect(() => {
    if (device) return;
    let live = true;
    get<WayBackAnswer>(BACK)
      .then((answer) => {
        if (!live) return;
        if (answer.goneBack) setFound(answer);
        else onUpdated();
      })
      .catch((error: unknown) => {
        if (!live) return;
        if (isCode(error, "session_ended")) onSessionEnded();
        else if (isCode(error, "forbidden")) setDevice(true);
        else setFound({});
      });
    return () => {
      live = false;
    };
  }, [device, onUpdated, onSessionEnded]);

  // The update may be asked for in another window, or at the computer while this is a phone.
  useEffect(() => {
    if (step === "running") return;
    const timer = setInterval(() => {
      get<{ twin: unknown }>("/api/status")
        .then(({ twin }) => twin && onUpdated())
        .catch((error: unknown) => isCode(error, "session_ended") && onSessionEnded());
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [step, onUpdated, onSessionEnded]);

  useEffect(() => {
    if (step === "running") line.current?.focus();
    if (step === "failed") button.current?.focus();
  }, [step]);

  const again = async () => {
    setStep("running");
    try {
      await send("POST", "/api/upgrade/again", { yes: true });
      onUpdated();
    } catch (error) {
      if (isCode(error, "session_ended")) return onSessionEnded();
      const stands = error instanceof ApiError && error.code !== "decided" ? true : await get<WayBackAnswer>(BACK).then((answer) => answer.goneBack !== null, () => null);
      if (stands === false) return onUpdated();
      setWhy(stands === null ? NO_ANSWER : isCode(error, ...CAN_HELP) ? (error as ApiError).message : null);
      setStep("failed");
    }
  };

  const version = found?.goneBack?.installVersion;
  const intermediate = found?.goneBack?.format !== undefined && INTERMEDIATE_FORMATS.has(found.goneBack.format);
  return (
    <div className="gone-back">
      <main id="main" onKeyDown={noRepeat}>
        <Brand />
        <h1 ref={title} tabIndex={-1}>
          {TITLE}
        </h1>
        {device && <p className="lead">What to do now stands on the computer Sosia runs on.</p>}
        {!device && found && (
          <>
            <p className="lead">This version of Sosia leaves it alone until you ask for the update.</p>
            <ol className="steps">
              <li>
                <b>Close Sosia.</b>
              </li>
              <li>
                <b>{version ? `Install version ${version}.` : "Install the version you had before the update."}</b>
                <small className="soft">
                  {intermediate && version
                    ? `You find it at ${RELEASES}. No released Sosia kept a twin in that earlier shape, so version ${version} will update it when it opens.`
                    : `You find it at ${RELEASES}`}
                </small>
              </li>
              <li>
                <b>Open Sosia again.</b>
                <small className="soft">The twin you had before going back is kept aside in your twin’s folder.</small>
              </li>
            </ol>
            <section aria-labelledby="again">
              <h2 id="again">If you want the update after all</h2>
              <p>{found.version ? `Sosia ${found.version}` : "This version of Sosia"} then updates this twin once more. What you lost by going back does not come back with it.</p>
              {step === "failed" && (
                <div className="way-failed" role="alert">
                  <p className="mo-appear">
                    <Shape tone="no" /> <b>Sosia could not update your twin.</b> {why && `${why} `}
                    {why !== NO_ANSWER && "It is as it was before the update, and nothing was changed."}
                  </p>
                </div>
              )}
              {step === "running" ? (
                <p ref={line} tabIndex={-1}>
                  Updating your twin. Keep Sosia open.
                </p>
              ) : (
                <button ref={button} type="button" className="btn mo-press" onClick={once(() => void again())}>
                  Update again
                </button>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
