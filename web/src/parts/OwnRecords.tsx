// "Make your twin hold its own records" (rt-87): what changes, the one button, a line per check while it runs, what
// stopped it, and for 14 days the way back. Nothing of it shows for a twin that never was a copy of GigRadar.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { ApiError, get, makeOwn, send } from "../api.ts";
import { OWN_STEPS, type OwnAnswer, type OwnGoneBack, type OwnInput, type OwnLost, type OwnRefused, type OwnRunning, type OwnView, type WrittenKind } from "../api/own.ts";
import { Shape } from "./Marks.tsx";
import { OWN_REFUSALS, OWN_WORDS as W } from "./states.ts";

const LOOK_MS = 1000;
/** So much of what Sosia itself said is shown; a list of links can be long. */
const FOUND_MAX = 300;
const day = (iso: string | null): string => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "");

type Runs = OwnRunning["running"];
/** `aloud`: it ended while this window only looked on, so it is said and the focus stays where it is. */
type Stop = OwnRefused & { what: "own" | "back"; aloud?: boolean };
type Back = "offer" | "looking" | "asked";

const Less = () => (
  <svg className="mark-shape" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <path d="M8 3v10M4 9l4 4 4-4" />
  </svg>
);
const Returns = () => (
  <svg className="mark-shape" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <path d="M6 3L3 6l3 3M3 6h6.5a3.5 3.5 0 0 1 0 7H7" />
  </svg>
);

function Refused({ stop }: { stop: Stop }) {
  const words = OWN_REFUSALS[stop.code] ?? OWN_REFUSALS.unknown;
  return (
    <div className="way-failed" tabIndex={-1} data-own="refused" role={stop.aloud ? "alert" : undefined}>
      <div className="mo-appear">
        {stop.what === "back" && (
          <p>
            <Shape tone="no" /> <b>{W.notBack}</b> {words.what}.
          </p>
        )}
        <p>
          <b>{W.todo}</b> {words.todo} {stop.what === "back" ? W.asItIs : W.asItWas}
        </p>
        {words.words && stop.message && (
          <p>
            <small>
              {W.found} {stop.message.length > FOUND_MAX ? `${stop.message.slice(0, FOUND_MAX)}…` : stop.message}
            </small>
          </p>
        )}
      </div>
    </div>
  );
}

export function OwnRecords({ holder, onHolder, onChanged, onSessionEnded }: { holder: OwnView["mode"] | null; onHolder?: (mode: OwnView["mode"]) => void; onChanged: () => void; onSessionEnded: () => void }) {
  const [view, setView] = useState<OwnView | null>(null);
  const [runs, setRuns] = useState<Runs | null>(null);
  const [stop, setStop] = useState<Stop | null>(null);
  /** How far the last try came: its lines stay above what stopped it. */
  const [came, setCame] = useState<Runs["done"]>([]);
  const [broken, setBroken] = useState<number | null>(null);
  const [lostTouch, setLostTouch] = useState(false);
  const [back, setBack] = useState<Back>("offer");
  const [lost, setLost] = useState<WrittenKind[]>([]);
  const [source, setSource] = useState("");
  const [gigradar, setGigradar] = useState("");
  const [never, setNever] = useState(false);
  /** This window pressed: the focus goes along. Otherwise the page only tells. */
  const [mine, setMine] = useState(false);
  const working = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  const part = useRef<HTMLElement>(null);
  const focus = useRef<string | null>(null);
  const was = useRef<OwnView["mode"] | null>(null);
  /** The folder is held by something else, so the state cannot be read yet. */
  const [waits, setWaits] = useState(false);
  const seenRunning = useRef(false);

  const ended = useCallback((error: unknown) => error instanceof ApiError && error.code === "session_ended" && (onSessionEnded(), true), [onSessionEnded]);

  /** Takes what the server says now. Everybody else hears of it when the records changed hands. */
  const settle = useCallback(
    (now: OwnView) => {
      // The owner left while it ran: the window above follows it, and must not take it for seen.
      if (!here.current) return;
      setRuns(null);
      setLostTouch(false);
      setView(now);
      // A look that finds the same owner closes no question.
      if (was.current !== now.mode) setBack("offer");
      if (was.current && was.current !== now.mode) onChanged();
      was.current = now.mode;
      onHolder?.(now.mode);
    },
    [onChanged, onHolder],
  );

  const look = useCallback(async (): Promise<OwnAnswer | null> => {
    try {
      const found = await get<OwnAnswer>("/api/own");
      setWaits(false);
      if ("running" in found) {
        seenRunning.current = true;
        setRuns(found.running);
      } else {
        settle(found);
        setStop(found.refused ? { ...found.refused, aloud: seenRunning.current && !working.current } : null);
        seenRunning.current = false;
      }
      return found;
    } catch (error) {
      setWaits(error instanceof ApiError && error.code === "busy");
      ended(error);
      return null;
    }
  }, [ended, settle]);

  useEffect(() => void look(), [look]);
  // Somebody else made the change: the window heard of it first.
  useEffect(() => {
    if (holder && was.current && holder !== was.current && !working.current) void look();
  }, [holder, look]);

  // A switch somebody else started, or one whose answer was lost: asked again until it ends.
  const following = (runs !== null || waits) && !mine;
  useEffect(() => {
    if (!following) return;
    let timer: ReturnType<typeof setTimeout>;
    let live = true;
    const again = () => {
      timer = setTimeout(() => void look().then(() => live && again()), runs ? LOOK_MS : LOOK_MS * 3);
    };
    again();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [following, runs === null, look]);

  useLayoutEffect(() => {
    const found = focus.current && part.current?.querySelector<HTMLElement>(`[data-own="${focus.current}"]`);
    if (!found) return;
    focus.current = null;
    found.focus({ preventScroll: true });
    found.scrollIntoView?.({ block: "nearest" });
  });

  /** An answer that never came says nothing about the deed: the server is asked how it stands. */
  const afterSilence = async (what: "own" | "back", said: OwnRefused | null) => {
    const now = await look();
    if (now === null) {
      setRuns(null);
      setLostTouch(true);
      focus.current = "silent";
    } else if (!("running" in now)) {
      const done = now.mode === (what === "own" ? "own" : "mirror");
      focus.current = done ? "title" : "refused";
      if (!done) setStop((kept) => (said ? { ...said, what } : (kept ?? { code: "died", message: "", what })));
      else setStop(null);
    }
  };
  const problem = (error: unknown): OwnRefused | null => {
    if (!(error instanceof ApiError)) return null;
    const refused = (error.body as { refused?: OwnRefused } | undefined)?.refused;
    if (refused) return refused;
    return error.code === "busy" ? { code: "busy", message: error.message } : error.code === "decided" ? null : { code: "unknown", message: error.message };
  };
  const during = async (what: "own" | "back", work: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setMine(true);
    setStop(null);
    setCame([]);
    setBroken(null);
    setLostTouch(false);
    setRuns({ what, done: [] });
    focus.current = "running";
    try {
      await work();
    } catch (error) {
      if (!ended(error)) await afterSilence(what, problem(error));
    } finally {
      working.current = false;
      setMine(false);
    }
  };

  const ready = source.trim() !== "" && (never || gigradar.trim() !== "");
  const own = () =>
    ready &&
    during("own", async () => {
      const input: OwnInput = { source: source.trim(), ...(never ? { neverAsked: true } : { gigradar: gigradar.trim() }) };
      let last = false;
      await makeOwn(input, (line) => {
        if ("step" in line) {
          setCame((now) => [...now, line.step]);
          return setRuns((now) => now && { ...now, done: [...now.done, line.step] });
        }
        last = true;
        if (line.done) {
          setBroken(line.brokenBefore);
          focus.current = "title";
          return settle(line.state);
        }
        if (!line.state) {
          setRuns(null);
          setLostTouch(true);
          focus.current = "silent";
          return;
        }
        setStop({ ...line.refused, what: "own" });
        focus.current = "refused";
        settle(line.state);
      });
      if (!last) await afterSilence("own", null);
    });
  const goBack = () =>
    during("back", async () => {
      const { state } = await send<OwnGoneBack>("POST", "/api/own/back", { yes: true });
      focus.current = "title";
      settle(state);
    });
  const askBack = async () => {
    setStop(null);
    setMine(true);
    setBack("looking");
    try {
      setLost((await send<OwnLost>("POST", "/api/own/back", { yes: false })).writtenSince);
      focus.current = "keep";
      setBack("asked");
    } catch (error) {
      setBack("offer");
      if (!ended(error)) {
        setStop({ ...(problem(error) ?? { code: "unknown", message: W.noAnswer }), what: "back" });
        focus.current = "refused";
      }
    } finally {
      setMine(false);
    }
  };
  const closeBack = () => {
    focus.current = "back";
    setBack("offer");
  };

  // Most installs never had GigRadar: they see nothing of this.
  if (!runs && !lostTouch && (!view || (view.mode === "own" && !view.switchedAt))) return null;

  const mirror = runs ? runs.what !== "back" : view?.mode === "mirror";
  const steps = runs?.done ?? [];
  const next = OWN_STEPS[steps.length];
  const lines = (done: Runs["done"]) =>
    done.map((step) => (
      <li key={step} className="mo-appear">
        <Shape tone="ok" />
        <span>{W.steps[step].done}</span>
      </li>
    ));
  const title = (
    <h2 id="own-records" data-own="title" tabIndex={-1}>
      {mirror ? W.copyTitle : W.ownTitle}
    </h2>
  );

  if (lostTouch)
    return (
      <section ref={part} className="own" aria-labelledby="own-records">
        {title}
        <div className="way-failed" tabIndex={-1} data-own="silent">
          <p>{W.noAnswer}</p>
        </div>
      </section>
    );

  if (runs)
    return (
      <section ref={part} className="own" aria-labelledby="own-records">
        {title}
        {runs.what === "own" && (
          <>
            <p tabIndex={-1} data-own="running">
              {steps.includes("links") ? W.passed : W.checking}
            </p>
            <ul className="own-lines" role="list" aria-label={W.passedList} hidden={steps.length === 0}>
              {lines(steps)}
            </ul>
            <p role="status">{next && `${W.now} ${W.steps[next].now}`}</p>
            <p className="soft">{W.noStop}</p>
          </>
        )}
        {runs.what !== "own" && (
          <p className="way-runs" tabIndex={-1} data-own="running" role={mine ? undefined : "status"}>
            {runs.what === "back" ? W.going : W.elsewhere}
          </p>
        )}
      </section>
    );
  if (!view) return null;

  if (view.mode === "mirror")
    return (
      <section ref={part} className="own" aria-labelledby="own-records">
        {title}
        <p className="soft">{stop?.what === "own" ? W.stopped : W.copyNow}</p>
        {stop?.what === "own" ? (
          <>
            <ul className="own-lines" role="list">
              {lines(came)}
              <li className="stops">
                <Shape tone="no" />
                <span>{OWN_REFUSALS[stop.code]?.what ?? OWN_REFUSALS.unknown.what}</span>
              </li>
            </ul>
            <Refused stop={stop} />
          </>
        ) : (
          <>
            <h3>{W.changes}</h3>
            <ul className="own-lines" role="list">
              {W.changed.map(([mark, says]) => (
                <li key={says}>
                  {mark === "ok" ? <Shape tone="ok" /> : mark === "less" ? <Less /> : <Returns />}
                  <span>{says}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {view.here ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void own();
            }}
          >
            <label htmlFor="own-file">{W.file}</label>
            <input id="own-file" value={source} onChange={(event) => setSource(event.target.value)} spellCheck={false} autoCapitalize="off" autoComplete="off" aria-describedby="own-paths" />
            <label htmlFor="own-folder">{W.folder}</label>
            <input id="own-folder" value={gigradar} onChange={(event) => setGigradar(event.target.value)} spellCheck={false} autoCapitalize="off" autoComplete="off" disabled={never} aria-describedby="own-paths" />
            <p id="own-paths" className="soft">
              <small>{W.paths}</small>
            </p>
            <label className="tick">
              <input type="checkbox" checked={never} onChange={(event) => setNever(event.target.checked)} aria-describedby="own-never" /> {W.never}
            </label>
            <p id="own-never" className="soft">
              <small>{W.neverMore}</small>
            </p>
            <button type="submit" className="btn btn-yes mo-press" disabled={!ready}>
              {stop?.what === "own" ? W.again : W.go}
            </button>
            {stop?.what !== "own" && (
              <p className="soft">
                <small>{W.first}</small>
              </p>
            )}
          </form>
        ) : (
          <p>{W.onlyThere}</p>
        )}
      </section>
    );

  return (
    <section ref={part} className="own" aria-labelledby="own-records">
      {title}
      <p className="soft">{W.since(day(view.switchedAt))}</p>
      {broken !== null && (
        <p className="own-whole mo-appear">
          <Shape tone="ok" /> {broken === 0 ? W.linksWhole : W.linksBefore(broken)}
        </p>
      )}
      {view.wayBack && (
        <p>
          {W.shorter} <a href="#/waiting">{W.shorterLink}</a>.
        </p>
      )}
      <h3>{W.back}</h3>
      {!view.wayBack ? <p>{W.closed(day(view.wayBackUntil))}</p> : <p>{view.here ? W.until(day(view.wayBackUntil)) : `${W.untilShort(day(view.wayBackUntil))} ${W.onlyThere}`}</p>}
      {view.wayBack && view.here && back !== "asked" && (
        <p>
          <button type="button" className="btn mo-press" data-own="back" aria-disabled={back === "looking" || undefined} onClick={() => back === "offer" && void askBack()}>
            {W.goBack}
          </button>
        </p>
      )}
      <p role="status" className={back === "looking" ? undefined : "visually-hidden"}>
        {back === "looking" && W.looking}
      </p>
      {view.wayBack && back === "asked" && (
        <div
          role="group"
          className="way-asked"
          aria-labelledby="own-asks"
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            closeBack();
          }}
        >
          <h3 id="own-asks" className="mo-appear">
            {W.asks}
          </h3>
          {lost.length === 0 ? (
            <p>{W.nothingLost}</p>
          ) : (
            <>
              <p id="own-lost">{W.lost}</p>
              <ul className="own-lines" role="list" aria-labelledby="own-lost">
                {lost.map((one) => (
                  <li key={one.kind}>
                    <Less />
                    <span>{W.kind(one)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p>{W.aside}</p>
          <div className="way-acts">
            <button type="button" className="btn mo-press" data-own="keep" onClick={closeBack}>
              {W.keep}
            </button>
            <button
              type="button"
              className="btn mo-press"
              onClick={(event) => {
                // The second half of a double click presses nothing.
                if (event.detail <= 1) void goBack();
              }}
            >
              {W.goBack}
            </button>
          </div>
        </div>
      )}
      {stop?.what === "back" && <Refused stop={stop} />}
    </section>
  );
}
