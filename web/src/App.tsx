// The window: trades the start page's code for a key, then shows home, or the
// screen the address names (#/settings).
// A window without a key says so and takes the code the terminal shows.
import { useCallback, useEffect, useRef, useState } from "react";

import { getKey, start, takeCodeFromAddress } from "./api.ts";
import { applyMotionChoice } from "./motion.ts";
import { CodeForm } from "./parts/CodeForm.tsx";
import { Frame } from "./parts/Frame.tsx";
import { State } from "./parts/State.tsx";
import type { NavId } from "./parts/Frame.tsx";
import { Home } from "./screens/Home.tsx";
import { Settings } from "./screens/Settings.tsx";

type Phase = "starting" | "ready" | "ended";

const screenFor = (hash: string): NavId => (hash === "#/settings" ? "settings" : "home");

export function App() {
  const [phase, setPhase] = useState<Phase>("starting");
  const [round, setRound] = useState(0);
  const begun = useRef(false);
  const [screen, setScreen] = useState<NavId>(() => screenFor(location.hash));

  useEffect(() => {
    const moved = () => setScreen(screenFor(location.hash));
    window.addEventListener("hashchange", moved);
    return () => window.removeEventListener("hashchange", moved);
  }, []);

  useEffect(() => {
    applyMotionChoice();
    if (begun.current) return;
    begun.current = true;
    const code = takeCodeFromAddress();
    if (!code) return setPhase(getKey() ? "ready" : "ended");
    start(code)
      .then(() => setPhase("ready"))
      .catch(() => setPhase(getKey() ? "ready" : "ended"));
  }, []);

  const ended = useCallback(() => setPhase("ended"), []);
  const started = useCallback(() => {
    setRound((r) => r + 1);
    setPhase("ready");
  }, []);

  return (
    <Frame current={phase === "ready" ? screen : null}>
      {phase === "starting" && (
        <>
          <h1>Your twin</h1>
          <p role="status">Opening…</p>
        </>
      )}
      {phase === "ready" && screen === "home" && <Home key={round} onSessionEnded={ended} />}
      {phase === "ready" && screen === "settings" && <Settings key={round} onSessionEnded={ended} />}
      {phase === "ended" && (
        <>
          <h1>Your twin</h1>
          <State kind="session_ended">
            <CodeForm onStarted={started} />
          </State>
        </>
      )}
    </Frame>
  );
}
