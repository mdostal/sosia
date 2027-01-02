// Settings, This app: how it looks, its updates, where it runs, and the opening film.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ApiError, get, send } from "../../api.ts";
import { Desktop } from "../../parts/Desktop.tsx";
import { lessMotion, Opening } from "../../parts/Opening.tsx";
import { Tabs } from "../../parts/Tabs.tsx";
import { switchTheme, type Theme } from "../../theme.ts";

export function ThisApp({ onSessionEnded }: { onSessionEnded: () => void }) {
  const ended = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      return error instanceof ApiError ? error.message : "Something went wrong in Sosia.";
    },
    [onSessionEnded],
  );
  return (
    <div className="set-cols">
      <LightAndDark onSessionEnded={onSessionEnded} />
      <div className="set-stack">
        <Updates ended={ended} />
        <Desktop />
        <OpeningAgain />
      </div>
    </div>
  );
}

const THEMES: { theme: Theme; title: string; says: string }[] = [
  { theme: "system", title: "System", says: "Light or dark as this computer is." },
  { theme: "light", title: "Light", says: "Always light." },
  { theme: "dark", title: "Dark", says: "Always dark." },
];

/** Light or dark (PANT-4406), kept in the twin's folder. A change is drawn over the page (`theme-switch` in motion.yaml). */
function LightAndDark({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    get<{ theme: Theme }>("/api/theme")
      .then((found) => live && setTheme(found.theme))
      .catch(() => live && setTheme("system"));
    return () => {
      live = false;
    };
  }, []);
  if (!theme) return null;
  const choose = async (next: Theme) => {
    if (next === theme) return;
    try {
      const saved = await send<{ theme: Theme }>("PUT", "/api/theme", { theme: next });
      setTheme(saved.theme);
      switchTheme(saved.theme);
      setSaid(null);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setSaid(error instanceof ApiError ? error.message : "It could not be saved. Try again.");
    }
  };
  return (
    <section aria-labelledby="light-and-dark">
      <h2 id="light-and-dark">Light and dark</h2>
      <small className="soft">Kept with your twin, so it stays the same at every start.</small>
      <Tabs
        label="Light and dark"
        tabs={THEMES.map((o) => ({ id: o.theme, label: o.title, hint: o.says, mark: theme === o.theme && <span className="chip ok">In use</span> }))}
        on={theme}
        onPick={(id) => void choose(id)}
      />
      {said && <p role="alert">{said}</p>}
    </section>
  );
}

type UpdateAnswer = {
  on: boolean;
  looked: boolean;
  why?: string;
  say: string;
  upToDate?: boolean;
  package: string;
  offer?: { version: string; kind: string; summary: string; changes: string[]; breaks: { plain: string }[] };
  installed?: boolean;
  restartAvailable?: boolean;
  waiting?: boolean;
  how?: string;
};

/** What a checked release means, and the switch that stops looking. A private release page is "can't reach releases", never "up to date". */
export function Updates({ ended }: { ended: (error: unknown) => string }) {
  const [view, setView] = useState<UpdateAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const refresh = () => get<UpdateAnswer>("/api/update")
      .then((found) => live && setView(found))
      .catch(() => live && setView({ on: true, looked: false, why: "unreachable", say: "Can't reach releases.", package: "none" }));
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 30_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [ended]);
  const agree = () => {
    send<UpdateAnswer>("POST", "/api/update", { agree: true, version: view?.offer?.version })
      .then(setView)
      .catch((err: unknown) => setError(ended(err)));
  };
  const toggle = () => {
    if (!view) return;
    send<UpdateAnswer>("PUT", "/api/update", { on: !view.on })
      .then(setView)
      .catch((err: unknown) => setError(ended(err)));
  };
  const act = (action: "look" | "restart") => {
    setError(null);
    send<UpdateAnswer>("POST", "/api/update", { [action]: true })
      .then((found) => {
        if (!here.current) return;
        setView(found);
        if (action === "restart") hearBack(8);
      })
      .catch((err: unknown) => setError(ended(err)));
  };
  // A restart ends this page. While it is still here, it asks how that went: a refusal is said at once.
  const again = useRef<number | undefined>(undefined);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      window.clearTimeout(again.current);
    };
  }, []);
  const hearBack = (times: number) => {
    window.clearTimeout(again.current);
    again.current = window.setTimeout(() => {
      get<UpdateAnswer>("/api/update").then(
        (found) => here.current && setView(found),
        () => here.current && times > 1 && hearBack(times - 1),
      );
    }, 1000);
  };
  const offer = view?.offer;
  const changes = offer?.changes.filter(change => change !== offer.summary) ?? [];
  return (
    <section aria-labelledby="updates">
      <h2 id="updates">Updates</h2>
      {error && <p role="alert">{error}</p>}
      {!view && !error && <p aria-live="polite">Looking for a release…</p>}
      {view && (
        <>
          <p aria-live="polite">{view.why === "unreachable" ? "Can't reach releases." : view.say}</p>
          {offer && (
            <p>
              {offer.version}, {offer.kind}. {offer.summary}
            </p>
          )}
          {changes.length > 0 && (
            <ul>
              {changes.map((change, i) => <li key={i}>{change}</li>)}
            </ul>
          )}
          {offer?.breaks.map((change, i) => <p key={i}>{change.plain}</p>)}
          {view.how && <p>{view.how}</p>}
          {view.installed && view.restartAvailable && (
            <p><button type="button" className="btn mo-press" onClick={() => act("restart")}>Restart to use {offer?.version}</button></p>
          )}
          {!view.installed && <p><button type="button" className="btn" disabled={!view.on} onClick={() => act("look")}>Look now</button></p>}
          {view.waiting && (
            <p>
              <button type="button" className="btn mo-press" onClick={agree}>
                Install this update
              </button>
            </p>
          )}
          <p>
            <button type="button" className="btn" onClick={toggle}>
              {view.on ? "Turn updates off" : "Turn updates on"}
            </button>
          </p>
        </>
      )}
    </section>
  );
}

/** The opening film, played again when asked (`opening` in motion.yaml). Never with less motion. */
export function OpeningAgain() {
  const [playing, setPlaying] = useState(false);
  const [still, setStill] = useState(false);
  const again = useRef<HTMLButtonElement>(null);
  return (
    <section aria-labelledby="opening-again">
      <h2 id="opening-again">The opening film</h2>
      <small className="soft">The short film Sosia opened with the first time. It plays only when you ask.</small>
      <p>
        <button
          ref={again}
          type="button"
          className="btn mo-press"
          onClick={() => {
            if (lessMotion()) return setStill(true);
            setPlaying(true);
          }}
        >
          Play the opening again
        </button>
      </p>
      {still && <p role="status">Less motion is asked for on this computer, so the film is not played.</p>}
      {/* Over the whole window, whatever box this part stands in. */}
      {playing &&
        createPortal(
          <Opening
            onDone={() => {
              setPlaying(false);
              setTimeout(() => again.current?.focus(), 0);
            }}
          />,
          document.body,
        )}
    </section>
  );
}
