// A new release, told on every screen: being fetched, ready to restart into, or waiting for the owner.
// The same request tells the server that somebody is looking, so it never restarts by itself under their eyes.
import { useEffect, useState } from "react";

import { ApiError, send } from "../api.ts";

export const LOOK_MS = 10_000;
/** A restart ends this page. Still here after this long, it did not happen. */
export const RESTART_MS = 10_000;

export type Notice = { state: "getting" | "ready" | "reopen" | "asks" | "shown"; version: string };

const SAYS: Record<Notice["state"], (version: string) => string> = {
  getting: (v) => `Update available: Sosia ${v}. Getting it now; you can keep working.`,
  ready: (v) => `Update available: Sosia ${v} is ready. Restarting takes a few seconds.`,
  reopen: (v) => `Update available: Sosia ${v} is ready. Quit Sosia and open it again to use it.`,
  asks: (v) => `Update available: Sosia ${v} changes how things work, so it waits for your yes.`,
  shown: (v) => `Update available: Sosia ${v}.`,
};

export function Update() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const present = () => {
      if (document.visibilityState !== "visible") return;
      send<{ update?: Notice }>("POST", "/api/update", { present: true })
        .then((found) => live && setNotice(found.update ?? null))
        .catch(() => undefined);
    };
    present();
    const timer = window.setInterval(present, LOOK_MS);
    document.addEventListener("visibilitychange", present);
    return () => {
      live = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", present);
    };
  }, []);
  useEffect(() => {
    if (!restarting) return;
    const timer = window.setTimeout(() => {
      setRestarting(false);
      setProblem("Sosia did not restart. Settings, Updates says why.");
    }, RESTART_MS);
    return () => window.clearTimeout(timer);
  }, [restarting]);
  const restart = () => {
    setProblem(null);
    setRestarting(true);
    send("POST", "/api/update", { restart: true }).catch((error: unknown) => {
      setRestarting(false);
      setProblem(error instanceof ApiError ? error.message : "Sosia did not restart. Settings, Updates says why.");
    });
  };
  if (!notice || !(notice.state in SAYS)) return null;
  return (
    <section className="update-note mo-appear" aria-label="Update">
      <p role="status">{restarting ? "Restarting Sosia…" : SAYS[notice.state](notice.version)}</p>
      {notice.state === "ready" && (
        <button type="button" className="btn mo-press" onClick={restart} disabled={restarting}>
          Restart now
        </button>
      )}
      {(notice.state === "asks" || notice.state === "shown") && (
        <a className="mo-link" href="#/settings#updates">
          {notice.state === "asks" ? "See what changes" : "How to install it"}
        </a>
      )}
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
