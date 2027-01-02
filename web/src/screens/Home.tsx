// Home: what is in the twin, and what is missing.
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { ApiError, get, send, type Accepted, type FactRow, type ModelAnswer, type Page, type Status, type VoiceRound, type WaitingRow } from "../api.ts";
import type { OpenQuestionsReply } from "../api/card-questions.ts";
import { HomeQuestions, readQuestions } from "../parts/AskedQuestions.tsx";
import { AutoNotice } from "../parts/AutoNotice.tsx";
import { getStatus, whyNotOpen } from "../parts/cannot-open.ts";
import { useCopy, useFollow } from "../follow.ts";
import { Mark, Shape } from "../parts/Marks.tsx";
import { ModelStopped } from "../parts/ModelStopped.tsx";
import { HomeReadingLine } from "../parts/ReadPapers.tsx";
import { useFocusKept } from "../parts/focus-kept.ts";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { State } from "../parts/State.tsx";
import { OWN_WORDS } from "../parts/states.ts";
import { heldSays } from "../parts/Turns.tsx";
import { askHref, openHref, recordHref } from "../route.ts";
import { FirstRun } from "./FirstRun.tsx";
import { decides, failure, nameOf, OPENS, sayYes } from "./Waiting.tsx";

type Loaded =
  | { state: "loading" }
  | { state: "none"; film: boolean }
  | { state: "newer" }
  | { state: "failed"; why: string }
  | { state: "ready"; twin: Status; waiting: Waits; questions: OpenQuestionsReply | null; made?: boolean };

/** What Home lists of what waits: suggestions (Waiting's order) and facts. */
type Waits = { suggestions: WaitingRow[]; facts: FactRow[] };
const NONE_ASKED: OpenQuestionsReply = { total: 0, questions: [], said: [] };
const NONE_WAIT: Waits = { suggestions: [], facts: [] };
/** How many things Home's list shows; the rest are a link away. */
const SHORT = 5;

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
  const opener = useRef<HTMLElement | null>(null);
  /** Counts what was held, let go or forgotten in the open source: what waits and the questions are read again. */
  const [again, setAgain] = useState(0);
  const papersChanged = useCallback(() => setAgain((n) => n + 1), []);

  const reads = useRef(0);
  const read = useCallback((quiet: boolean) => {
    const mine = ++reads.current;
    const live = () => reads.current === mine;
    (async () => {
      const { twin, opening } = await getStatus<Said>();
      if (!twin) return live() && setLoaded({ state: "none", film: opening === "new" });
      // Every waiting suggestion is read, so the ones ready to decide come first whatever their place (PANT-4401).
      const [facts, suggestions, questions] = await Promise.all([
        twin.facts > twin.factsConfirmed + twin.factsDenied ? get<Page<FactRow>>("/api/facts", { waiting: 1, limit: SHORT }).then((page) => page.items) : [],
        twin.suggestionsWaiting > 0 ? get<Page<WaitingRow>>("/api/waiting", { limit: 100 }).then((page) => page.items) : [],
        // Read with the rest, so the page does not move under the owner. When it fails, Home still opens.
        twin.facts > 0 || twin.suggestionsWaiting > 0
          ? readQuestions().catch((error: unknown) => {
              if (error instanceof ApiError && error.code === "session_ended") throw error;
              return null;
            })
          : NONE_ASKED,
      ]);
      if (live()) setLoaded({ state: "ready", twin, waiting: { facts, suggestions }, questions });
    })().catch((error: unknown) => {
      if (!live()) return;
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      const show = (next: Loaded) => setLoaded((was) => (quiet && was.state === "ready" ? was : next));
      if (error instanceof ApiError && error.code === "newer_format") return show({ state: "newer" });
      if (error instanceof ApiError && error.code === "no_twin") return show({ state: "none", film: false });
      show({ state: "failed", why: whyNotOpen(error) });
    });
  }, [onSessionEnded]);
  useEffect(() => {
    read(false);
    return () => void (reads.current += 1);
  }, [read, again]);
  useFollow(() => read(true), loaded.state === "failed" || loaded.state === "loading");

  useFocusKept(again, loaded, () => document.getElementById("home-h"));
  const close = useCallback(() => {
    setOpen(null);
    // A paper that was held may have taken the question it was opened from with it.
    (opener.current?.isConnected ? opener.current : document.getElementById("home-h"))?.focus();
  }, []);

  const mirror = useCopy(loaded.state === "ready" && loaded.twin.mode === "mirror");

  if (loaded.state === "none") {
    return <FirstRun film={loaded.film} onMade={(twin) => setLoaded({ state: "ready", twin, waiting: NONE_WAIT, questions: NONE_ASKED, made: true })} onLooking={onChanged} onSessionEnded={onSessionEnded} />;
  }

  return (
    <>
      <h1 id="home-h" tabIndex={-1}>Your twin</h1>
      {loaded.state === "ready" && <HomeReadingLine onSessionEnded={onSessionEnded} />}
      {loaded.state === "ready" && <ModelStopped />}
      {loaded.state === "loading" && <p role="status">Opening your twin…</p>}
      {loaded.state === "newer" && <State kind="newer_format" />}
      {loaded.state === "failed" && (
        <p role="alert" className="mo-appear">
          {loaded.why}
        </p>
      )}
      {loaded.state === "ready" && (
        <Ready
          twin={loaded.twin}
          waiting={loaded.waiting}
          questions={loaded.questions}
          again={again}
          made={loaded.made ?? false}
          beside={open !== null}
          onSessionEnded={onSessionEnded}
          onOpen={(link, button) => {
            opener.current = button;
            setOpen(link);
          }}
        />
      )}
      {open && <SourcePanel link={open} mirror={mirror} onChanged={papersChanged} onForgotten={papersChanged} onClose={close} onSessionEnded={onSessionEnded} />}
    </>
  );
}

type Opener = (link: string, button: HTMLElement) => void;

/**
 * Whether the two columns of the drawing have their room (rt-87): a wide window, its text not very large. Measured, as
 * the size of the text counts and the parts also stand in another order then, for the eye and for the Tab key alike.
 */
function useTwoColumns(page: React.RefObject<HTMLElement | null>, drawn: boolean): boolean {
  const [two, setTwo] = useState(false);
  useLayoutEffect(() => {
    if (!page.current) return;
    const look = () => {
      const width = page.current?.clientWidth ?? 0;
      const text = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setTwo(innerWidth >= 1100 && width > 44 * text);
    };
    look();
    const seen = new ResizeObserver(look);
    seen.observe(page.current);
    return () => seen.disconnect();
  }, [page, drawn]);
  return two;
}

function Ready({ twin: first, waiting, questions, again, made, beside, onOpen, onSessionEnded }: { twin: Status; waiting: Waits; questions: OpenQuestionsReply | null; again: number; made: boolean; /** A paper lies open beside it. */ beside: boolean; onOpen: Opener; onSessionEnded: () => void }) {
  // A yes or a no said here changes the counts: they are read again after each one.
  const [twin, setTwin] = useState(first);
  const mirror = useCopy(twin.mode === "mirror");
  /** How many questions are open now, as the block that asks them last read it. */
  const [asked, setAsked] = useState(questions?.total ?? 0);
  const page = useRef<HTMLDivElement>(null);
  const empty = twin.facts === 0 && twin.evidence === 0 && twin.ownPassages === 0;
  const two = useTwoColumns(page, !empty) && !beside;
  // What Home's list counts against: the one count of what waits when it was read (PANT-4039).
  const waits = first.facts - first.factsConfirmed - first.factsDenied + first.suggestionsWaiting;
  // Read again as the records changed hands.
  useEffect(() => setTwin(first), [first]);
  const refreshTwin = useCallback(
    () => get<{ twin: Status | null }>("/api/status").then(({ twin: now }) => now && setTwin(now), () => undefined),
    [],
  );
  if (empty) {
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
  const noLevel = twin.skills - twin.skillsWithLevel - (twin.levelsNotShown ?? 0);
  const held = twin.heldEvidence + Object.values(twin.held).reduce((a, b) => a + b, 0);
  const hidden = twin.hiddenFacts ?? 0;
  const tryIt = (
    <div key="try" className="home-first">
      <TryAQuestion />
    </div>
  );
  const rest = (
    <div key="rest" className="home-rest">
      <div className="home-pair">
        <FirstSteps twin={twin} />
        <HowYouSoundCard />
      </div>
      <section aria-labelledby="in-it">
        <h2 id="in-it">In it</h2>
        <ul className="counts" aria-label="In your twin">
          <Count n={twin.facts} one="fact" many="facts" sub={`${twin.factsConfirmed.toLocaleString("en")} confirmed by you`} href={recordHref({ view: "facts" })} />
          <Count n={twin.skills} one="skill" many="skills" sub={`${twin.skillsWithLevel.toLocaleString("en")} with a level`} href={recordHref({ view: "technologies" })} />
          <Count n={twin.evidence} one="piece of evidence" many="pieces of evidence" href={recordHref({ view: "evidence" })} />
          {/* The passages in your own words are your turns in the recordings. */}
          <Count n={twin.ownPassages} one="passage in your own words" many="passages in your own words" href={recordHref({ view: "recordings" })} />
        </ul>
      </section>
    </div>
  );
  const asks = <HomeQuestions key="questions" first={questions} mirror={mirror} again={again} onOpenSource={onOpen} onChanged={refreshTwin} onTotal={setAsked} onSessionEnded={onSessionEnded} />;
  const missing = (
    <section key="missing" aria-labelledby="missing">
      <h2 id="missing">What is missing</h2>
      <ul className="missing" aria-label="What is missing">
        {toConfirm > 0 && (
          <li>
            <Missing />
            <span>
              <strong>{toConfirm.toLocaleString("en")}</strong> {plural(toConfirm, "fact waits for your yes", "facts wait for your yes")}
            </span>
          </li>
        )}
        {suggested > 0 && (
          <li>
            <Missing />
            <span>
              <strong>{suggested.toLocaleString("en")}</strong> {plural(suggested, "suggestion waits for your yes", "suggestions wait for your yes")}
            </span>
          </li>
        )}
        {noLevel > 0 && (
          <li>
            <Missing />
            <span>
              <strong>{noLevel.toLocaleString("en")}</strong> {plural(noLevel, "skill has no level yet", "skills have no level yet")}
            </span>
          </li>
        )}
        {held > 0 && (
          <li>
            <Missing held />
            <span>
              <strong>{held.toLocaleString("en")}</strong> {plural(held, "piece is held: it stays out of every answer", "pieces are held: they stay out of every answer")}
            </span>
          </li>
        )}
        {hidden > 0 && (
          <li>
            <Missing held />
            <span>
              <strong>{hidden.toLocaleString("en")}</strong> {plural(hidden, "fact is not shown, because what it is known from is held.", "facts are not shown, because what they are known from is held.")}{" "}
              <a className="mo-link" href={recordHref({ view: "held" })}>
                See what is held
              </a>
            </span>
          </li>
        )}
        {toConfirm <= 0 && suggested <= 0 && noLevel <= 0 && held <= 0 && hidden <= 0 && <li>{asked ? "Nothing else waits for you." : "Nothing waits for you."}</li>}
      </ul>
      {toConfirm + suggested > 0 && (
        <p>
          <a className="btn mo-press" href="#/waiting">
            See everything that waits for your yes
          </a>
        </p>
      )}
    </section>
  );
  const after = (
    <Fragment key="after">
      <Asks waiting={waiting} total={waits} mirror={mirror} onOpen={onOpen} onSessionEnded={onSessionEnded} onDecided={refreshTwin} />
      <AutoNotice mirror={mirror} onSessionEnded={onSessionEnded} onChanged={refreshTwin} />
    </Fragment>
  );
  // One list, so a part that stands elsewhere in another window is moved and not made again: its answers stay.
  return (
    <>
      {mirror && (
        <State kind="mirror">
          <a className="lk" href="#/settings#own-records">
            {OWN_WORDS.go}
          </a>
        </State>
      )}
      <div ref={page} className={`home mo-appear${two ? " home-two" : ""}`}>
        {two ? [tryIt, rest, missing, asks, after] : [tryIt, asks, rest, missing, after]}
      </div>
    </>
  );
}

/** The round mark before what is missing: a question in a ring, or the empty dashed square of what is held. Its word is for who cannot see it. */
const Missing = ({ held = false }: { held?: boolean }) => (
  <>
    <span className={`miss-mark${held ? " held" : ""}`} aria-hidden="true">
      {held ? "" : "?"}
    </span>
    <span className="visually-hidden">{held ? "Held: " : "Not known yet: "}</span>
  </>
);

/** One thing that waits: a suggestion or a fact. Its key is its link. */
type Ask = { type: "suggestion"; row: WaitingRow } | { type: "fact"; fact: FactRow };
/** A yes or a no said on Home. A yes to a suggestion keeps the fact it wrote, for the record's link. */
type Answer = { what: "yes"; fact: string } | { what: "no" };

const keyOf = (ask: Ask): string => (ask.type === "fact" ? ask.fact.link : ask.row.link);
/** Ready: one Yes or one No decides it, as in Waiting. A dispute wants a side picked, there. */
const ready = (ask: Ask): boolean => ask.type === "fact" || (decides(ask.row) && ask.row.against.length === 0);
/** Why a thing that is not ready only waits. */
function why(row: WaitingRow): string {
  if (row.held) return heldSays(row.held);
  if (row.type === "proposal") return "Came with the import. Look at it with the rest.";
  if (row.against.length > 0) return "Two sources disagree. Pick the right one with the rest.";
  return "Look at it with the rest.";
}

/**
 * What waits for your yes, the ones ready to decide first, each with its Yes and No (PANT-4401).
 * `total` is the one count of what waits (PANT-4039); the list shows `SHORT` of it and links to the rest.
 */
function Asks({ waiting, total, mirror, onOpen, onDecided, onSessionEnded }: { waiting: Waits; total: number; mirror: boolean; onOpen: Opener; onDecided: () => void; onSessionEnded: () => void }) {
  const [said, setSaid] = useState<Record<string, Answer>>({});
  /** Rows whose words changed since Home opened, by id. */
  const [fresh, setFresh] = useState<Record<number, WaitingRow>>({});
  const [working, setWorking] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [news, setNews] = useState("");
  const [focusOn, setFocusOn] = useState<string | "top" | null>(null);
  const top = useRef<HTMLHeadingElement>(null);
  // Read again as the records changed hands: what waits there has no answer yet, whatever was said here before.
  const listed = useRef(waiting);
  useEffect(() => {
    if (listed.current === waiting) return;
    listed.current = waiting;
    setSaid({});
    setFresh({});
    setFailed(null);
  }, [waiting]);

  const all: Ask[] = [...waiting.suggestions.map((row): Ask => ({ type: "suggestion", row })), ...waiting.facts.map((fact): Ask => ({ type: "fact", fact }))];
  // Each keeps the place it had when Home opened, so one that changed under a yes stays, with why nothing was stored.
  const asks = [...all.filter(ready), ...all.filter((ask) => !ready(ask))].slice(0, SHORT).map((ask): Ask => (ask.type === "suggestion" ? { ...ask, row: fresh[ask.row.id] ?? ask.row } : ask));
  // Counted against the total Home opened with: what is decided here stays in the list with its answer.
  const more = total - asks.length;

  // After a decision the keyboard goes on to the next one ready to decide.
  useEffect(() => {
    if (focusOn === null) return;
    if (focusOn === "top") top.current?.focus();
    else document.querySelector<HTMLElement>(`[data-home-ask="${CSS.escape(focusOn)}"] [data-first]`)?.focus();
    setFocusOn(null);
  }, [focusOn]);

  async function decide(ask: Ask, what: "yes" | "no") {
    const key = keyOf(ask);
    setWorking(key);
    setFailed(null);
    try {
      let done: Answer = { what: "no" };
      if (ask.type === "fact") {
        await send("POST", `/api/facts/${what}`, { id: Number(ask.fact.link.slice("sosia:fact/".length)) });
        if (what === "yes") done = { what: "yes", fact: ask.fact.link };
      } else if (what === "yes") done = { what: "yes", fact: (await sayYes(ask.row, {}, (now) => setFresh((old) => ({ ...old, [now.id]: now })))).fact };
      else await send("POST", "/api/suggestions/refuse", { id: ask.row.id });
      const now = { ...said, [key]: done };
      setSaid(now);
      const name = ask.type === "fact" ? ask.fact.name : nameOf(ask.row);
      setNews(what === "yes" ? `Yes, ${name}. It is on your record now.` : `No, ${name}. ${ask.type === "fact" ? "It is off your record and will not come back." : "It will not be suggested again."}`);
      const at = asks.indexOf(ask);
      const next = asks.filter((other) => ready(other) && !now[keyOf(other)]);
      const after = next.find((other) => asks.indexOf(other) > at) ?? next[0];
      setFocusOn(after ? keyOf(after) : "top");
      onDecided();
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      const code = error instanceof ApiError ? error.code : "";
      setFailed({ key, message: code === "not_found" && ask.type === "fact" ? "This fact is no longer in the twin. Nothing was changed." : failure(error) });
    } finally {
      setWorking(null);
    }
  }

  if (asks.length === 0) return null;
  return (
    <section aria-labelledby="waiting">
      <h2 id="waiting" ref={top} tabIndex={-1}>
        Waiting for your yes
      </h2>
      <p role="status" className="visually-hidden">
        {news}
      </p>
      <ul className="waiting" aria-labelledby="waiting">
        {asks.map((ask) => {
          const key = keyOf(ask);
          const done = said[key];
          const name = ask.type === "fact" ? ask.fact.name : nameOf(ask.row);
          const canDecide = !mirror && ready(ask) && !done;
          return (
            <li key={key} className="home-ask" data-home-ask={key}>
              <What ask={ask} name={name} onOpen={onOpen} />
              {done?.what === "yes" && (
                <p className="mo-appear">
                  <Mark tone="ok" /> Yes. It is on your record now.{" "}
                  <a className="mo-link home-go" href={openHref(done.fact)}>
                    See it on the record
                  </a>
                </p>
              )}
              {done?.what === "no" && (
                <p className="mo-appear">
                  <Mark tone="no" /> No. {ask.type === "fact" ? "It is off your record and will not come back." : "It will not be suggested again."}
                </p>
              )}
              {failed?.key === key && (
                <p role="alert" className="mo-appear">
                  {failed.message}
                </p>
              )}
              {canDecide && (
                <div className="ask-buttons">
                  <button type="button" className="btn btn-yes mo-press" data-first disabled={working !== null} aria-label={`Yes, ${name}`} onClick={() => decide(ask, "yes")}>
                    Yes
                  </button>
                  <button type="button" className="btn mo-press" disabled={working !== null} aria-label={`No, ${name}`} onClick={() => decide(ask, "no")}>
                    No
                  </button>
                </div>
              )}
              {!ready(ask) && ask.type === "suggestion" && (
                <p className="soft">
                  {why(ask.row)}{" "}
                  <a className="mo-link home-go" href="#/waiting">
                    Look at it
                  </a>
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {more > 0 && (
        <p>
          <a className="mo-link home-go" href="#/waiting">
            and {more.toLocaleString("en")} more {plural(more, "waits", "wait")} for your yes
          </a>
        </p>
      )}
    </section>
  );
}

/** What waits, and where it comes from: the name opens its source when the source is in the twin. */
function What({ ask, name, onOpen }: { ask: Ask; name: string; onOpen: Opener }) {
  if (ask.type === "fact") {
    const { fact } = ask;
    return (
      <button type="button" className="row-button mo-press" onClick={(e) => onOpen(fact.link, e.currentTarget)}>
        <span className="fact-name">{name}</span>
        <span className="soft">
          {fact.kind}
          {fact.level ? `, ${fact.level}` : fact.levelNotShown ? ", level not shown" : ", level not set"}
        </span>
      </button>
    );
  }
  const { row } = ask;
  const says = (
    <>
      <span className="fact-name">{name}</span>
      <span className="soft">
        {row.type === "proposal" ? "Came with the import" : "Suggested"} · {row.kind}
        {row.fromName ? ` · from ${row.fromName}` : ""}
      </span>
    </>
  );
  if (row.from && OPENS.test(row.from) && !row.held)
    return (
      <button type="button" className="row-button mo-press" onClick={(e) => onOpen(row.from!, e.currentTarget)}>
        {says}
      </button>
    );
  return <div className="row-text">{says}</div>;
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
    { done: read.model, href: "#/settings#who", says: "Choose who thinks with your twin" },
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
            <li key={step.says} className="done">
              <Shape tone="ok" />
              <span>
                {step.says}
                <span className="visually-hidden">, done</span>
              </span>
            </li>
          ) : (
            <li key={step.says}>
              <span className="to-do" aria-hidden="true" />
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

/** One count, and the record of what it counts one press away (PANT-4401). */
function Count({ n, one, many, sub, href }: { n: number; one: string; many: string; sub?: string; href: string }) {
  return (
    <li>
      <a className="count-card mo-press" href={href}>
        <span className="big">
          <strong>{n.toLocaleString("en")}</strong> {plural(n, one, many)}
        </span>
        {sub && <span className="soft">{sub}</span>}
        <span className="count-go">
          {plural(n, "See it", "See them")} <span aria-hidden="true">→</span>
        </span>
      </a>
    </li>
  );
}

/** What can be done next with an empty twin: each one is enough to begin. */
function NextSteps() {
  return (
    <ul className="next-steps" aria-label="What you can do next">
      <li>
        <a className="mo-link" href="#/settings#who">
          Choose who thinks with your twin
        </a>
      </li>
      <li>
        <a className="mo-link" href="#/add">
          Give it your own writing in Add
        </a>
      </li>
      <li>
        Bring your record in from GigRadar: <code>sosia import gigradar --db &lt;gigs.db&gt; --owner "&lt;your name&gt;"</code>
      </li>
    </ul>
  );
}
