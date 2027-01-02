// The window: trades the start page's code for a key, then shows the screen the address names.
// A window without a key says so and takes the code the terminal shows.
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, getKey, onGoneBack, start, takeCodeFromAddress, type Page, type Status } from "./api.ts";
import { applyMotionChoice } from "./motion.ts";
import { applyTheme, type Theme } from "./theme.ts";
import { Busy } from "./parts/Busy.tsx";
import { CodeForm } from "./parts/CodeForm.tsx";
import { Brand, Frame, type NavId } from "./parts/Frame.tsx";
import { State } from "./parts/State.tsx";
import { Update } from "./parts/Update.tsx";
import { GoneBack } from "./parts/WayBack.tsx";
import { certificateKeep } from "./parts/certificate-form.ts";
import { HandsContext, useHands } from "./follow.ts";
import { useRoute, type Route } from "./route.ts";
import { Add } from "./screens/Add.tsx";
import { Chat } from "./screens/Chat.tsx";
import { Home } from "./screens/Home.tsx";
import { HowYouSound } from "./screens/HowYouSound.tsx";
import { SkillMap } from "./screens/Map.tsx";
import { Neighbours } from "./screens/Neighbours.tsx";
import { Public } from "./screens/Public.tsx";
import { Record } from "./screens/Record.tsx";
import { Recording } from "./screens/Recording.tsx";
import { Settings } from "./screens/Settings.tsx";
import { Sides } from "./screens/Sides.tsx";
import { WhoMaySee } from "./screens/WhoMaySee.tsx";
import { Timeline } from "./screens/Timeline.tsx";
import { Waiting } from "./screens/Waiting.tsx";

/** checking: key in hand, checking status before mounting the frame (so a gone-back twin never flashes it). ended: a key stopped working. code_needed: no key and no code. code_used: the code in the address was refused. */
type Phase = "starting" | "checking" | "ready" | "ended" | "code_needed" | "code_used";
/** As many as the Waiting screen reads of each list. */
const WAITING_LIMIT = 100;

export function App() {
  const [phase, setPhase] = useState<Phase>("starting");
  const [round, setRound] = useState(0);
  const [goneBack, setGoneBack] = useState(false);
  const begun = useRef(false);
  const route = useRoute();

  useEffect(() => {
    applyMotionChoice();
    if (begun.current) return;
    begun.current = true;
    const code = takeCodeFromAddress();
    if (!code) return setPhase(getKey() ? "checking" : "code_needed");
    start(code)
      .then(() => setPhase("checking"))
      .catch((failure) => setPhase(getKey() ? "checking" : failure instanceof ApiError ? "code_used" : "code_needed"));
  }, []);

  // Check whether the twin went back before showing the normal window or running screen requests.
  useEffect(() => {
    if (phase !== "checking") return;
    let live = true;
    get<{ twin: unknown }>("/api/status")
      .then(() => live && setPhase("ready"))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "session_ended") return setPhase("ended");
        if (error instanceof ApiError && error.code === "gone_back") {
          setGoneBack(true);
          return setPhase("ready");
        }
        setPhase("ready");
      });
    return () => {
      live = false;
    };
  }, [phase, round]);

  // Light or dark as chosen in Settings, kept in the twin's folder; until it is read, the computer's.
  useEffect(() => {
    if (phase !== "ready") return;
    get<{ theme: Theme }>("/api/theme")
      .then(({ theme }) => applyTheme(theme))
      .catch(() => undefined);
  }, [phase]);

  // Who holds the records can change while a page is open: the switch and the way back (rt-87) go on without the page that
  // started them, and another window may start them. Busy asks the server on every page; the pages read it in follow.ts.
  const { hands, heard, forget } = useHands();
  // Settings saw a run end before Busy asked again.
  const settled = useCallback((mode: Status["mode"]) => heard(mode), [heard]);

  // A page reads again in place. When that takes away what had the focus, the focus goes to the title; else it stays.
  const hadFocus = useRef<Element | null>(null);
  useEffect(() => {
    const into = (event: FocusEvent) => void (hadFocus.current = event.target instanceof Element ? event.target.closest("#main") && event.target : null);
    // Nothing took it, and it still stands there: the owner pressed beside it.
    const out = (event: FocusEvent) => void setTimeout(() => event.target === hadFocus.current && hadFocus.current?.isConnected && document.activeElement !== hadFocus.current && (hadFocus.current = null));
    document.addEventListener("focusin", into);
    document.addEventListener("focusout", out);
    return () => {
      document.removeEventListener("focusin", into);
      document.removeEventListener("focusout", out);
    };
  }, []);
  useEffect(() => {
    const at = hadFocus.current;
    if (!hands.changes || !at) return;
    const gone = () => (!at.isConnected || at.matches(":disabled")) && (seen.disconnect(), focusTitle(true));
    const seen = new MutationObserver(gone);
    seen.observe(document.body, { childList: true, subtree: true, attributeFilter: ["disabled"] });
    gone();
    const stop = setTimeout(() => seen.disconnect(), 3000);
    return () => {
      seen.disconnect();
      clearTimeout(stop);
    };
  }, [hands.changes]);

  // A receipt of a typed certificate names something of the twin it was typed into. What is typed stays.
  useEffect(() => void (hands.changes && certificateKeep.drop()), [hands.changes]);

  // The menu offers How you sound only when there are cards: a round dealt, or cards waiting.
  const [voice, setVoice] = useState(false);
  useEffect(() => {
    if (phase !== "ready" || goneBack) return;
    let live = true;
    get<{ round: unknown; waiting: number }>("/api/voice/round")
      .then((r) => live && setVoice(r.round !== null || r.waiting > 0))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [phase, goneBack, round, route.screen]);

  // More carries the count of what waits for the owner's yes, as the Waiting screen counts it: facts and
  // suggestions, read again on every screen. A full page of either shows as "100+".
  const [waiting, setWaiting] = useState({ n: 0, more: false });
  useEffect(() => {
    if (phase !== "ready" || goneBack) return;
    let live = true;
    // With no twin yet (first run, a restore under way) there is nothing to count, and nothing is asked.
    get<{ twin: unknown }>("/api/status")
      .then(async ({ twin }) => {
        if (!twin) return live && setWaiting({ n: 0, more: false });
        const [facts, suggestions] = await Promise.all([get<Page<unknown>>("/api/facts", { waiting: 1, limit: WAITING_LIMIT }), get<Page<unknown>>("/api/waiting", { limit: WAITING_LIMIT })]);
        if (live) setWaiting({ n: facts.items.length + suggestions.items.length, more: facts.next !== null || suggestions.next !== null });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [phase, goneBack, round, route.screen, hands.changes]);

  const ended = useCallback(() => setPhase("ended"), []);
  const started = useCallback(() => {
    setRound((r) => r + 1);
    setPhase("checking");
  }, []);
  // The twin the window shows is another now (the made-up one looked at, or left): start over at Home.
  const changed = useCallback(() => {
    forget();
    if (location.hash.startsWith("#/")) location.hash = "#/";
    started();
  }, [forget, started]);

  // The owner took the update back (rt-44): every route says so, and the window is one page until the update is asked for.
  const wentBack = useCallback(() => setGoneBack(true), []);
  useEffect(() => onGoneBack(wentBack), [wentBack]);
  const updated = useCallback(() => {
    setGoneBack(false);
    setRound((r) => r + 1);
    setPhase("ready");
    focusTitle();
  }, []);

  if (goneBack && (phase === "ready" || phase === "checking")) return <GoneBack onUpdated={updated} onSessionEnded={ended} />;
  if (phase === "starting" || phase === "checking") {
    return (
      <div className="gone-back">
        <main id="main">
          <Brand />
          <h1>Your twin</h1>
          <p role="status">Opening…</p>
        </main>
      </div>
    );
  }
  return (
    <Frame current={phase === "ready" ? navOf(route) : null} voice={voice || route.screen === "voice"} waiting={waiting.n} waitingMore={waiting.more}>
      {phase === "ready" && <Busy key={`busy-${round}`} onLeft={changed} onHolder={heard} />}
      {phase === "ready" && <Update />}
      {phase === "ready" && (
        <HandsContext.Provider value={hands}>
          <Screen key={round} route={route} holder={hands.mode} onHolder={settled} onSessionEnded={ended} onChanged={changed} onGoneBack={wentBack} />
        </HandsContext.Provider>
      )}
      {(phase === "ended" || phase === "code_needed" || phase === "code_used") && (
        <>
          <h1>Your twin</h1>
          <State kind={phase === "ended" ? "session_ended" : phase}>
            <CodeForm onStarted={started} />
          </State>
        </>
      )}
    </Frame>
  );
}

/** The focus on the title of the page that opens. A screen that is still being read has its title made again: then once more. */
function focusTitle(now = false): void {
  const put = () => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const title = document.querySelector<HTMLElement>("#main h1");
    if (!title) return;
    title.tabIndex = -1;
    title.focus({ focusVisible: false } as FocusOptions);
  };
  if (now) put();
  const seen = new MutationObserver(put);
  seen.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => seen.disconnect(), 3000);
}

const navOf = (route: Route): NavId => (route.screen === "recording" ? "record" : route.screen === "sides" || route.screen === "seen" || route.screen === "public" || route.screen === "neighbours" ? "settings" : route.screen);

function Screen({ route, holder, onHolder, onSessionEnded, onChanged, onGoneBack: wentBack }: { route: Route; holder: Status["mode"] | null; onHolder: (mode: Status["mode"]) => void; onSessionEnded: () => void; onChanged: () => void; onGoneBack: () => void }) {
  if (route.screen === "record") return <Record open={route.open} view={route.view} sort={route.sort} only={route.only} onSessionEnded={onSessionEnded} />;
  if (route.screen === "talk") return <Chat ask={route.ask} onSessionEnded={onSessionEnded} />;
  if (route.screen === "map") return <SkillMap onSessionEnded={onSessionEnded} />;
  if (route.screen === "add") return <Add open={route.open ?? null} focusReading={Boolean(route.read)} forFact={route.forFact ?? null} onSessionEnded={onSessionEnded} />;
  if (route.screen === "waiting") return <Waiting card={route.card ?? null} tab={route.tab ?? null} judge={route.judge ?? false} onSessionEnded={onSessionEnded} />;
  if (route.screen === "voice") return <HowYouSound onSessionEnded={onSessionEnded} />;
  if (route.screen === "timeline") return <Timeline at={route.at} open={route.open} onSessionEnded={onSessionEnded} />;
  if (route.screen === "settings") return <Settings section={route.section ?? null} group={route.group ?? null} holder={holder} onHolder={onHolder} onSessionEnded={onSessionEnded} onGoneBack={wentBack} />;
  if (route.screen === "sides") return <Sides onSessionEnded={onSessionEnded} />;
  if (route.screen === "seen") return <WhoMaySee onSessionEnded={onSessionEnded} />;
  if (route.screen === "public") return <Public onSessionEnded={onSessionEnded} />;
  if (route.screen === "neighbours") return <Neighbours onSessionEnded={onSessionEnded} />;
  if (route.screen === "recording") return <Recording key={route.id} id={route.id} turn={route.turn} onSessionEnded={onSessionEnded} />;
  return <Home onSessionEnded={onSessionEnded} onChanged={onChanged} />;
}
