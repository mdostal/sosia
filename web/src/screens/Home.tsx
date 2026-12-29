// Home: what is in the twin, and what is missing.
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, type FactRow, type Page, type Status } from "../api.ts";
import { Mark } from "../parts/Marks.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { State } from "../parts/State.tsx";

type Loaded =
  | { state: "loading" }
  | { state: "none" }
  | { state: "newer" }
  | { state: "failed" }
  | { state: "ready"; twin: Status; waiting: FactRow[] };

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function Home({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [open, setOpen] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const { twin } = await get<{ twin: Status | null }>("/api/status");
      if (!twin) return live && setLoaded({ state: "none" });
      const waiting = twin.facts > twin.factsConfirmed ? (await get<Page<FactRow>>("/api/facts", { waiting: 1, limit: 5 })).items : [];
      if (live) setLoaded({ state: "ready", twin, waiting });
    })().catch((error: unknown) => {
      if (!live) return;
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      if (error instanceof ApiError && error.code === "newer_format") return setLoaded({ state: "newer" });
      if (error instanceof ApiError && error.code === "no_twin") return setLoaded({ state: "none" });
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

  return (
    <>
      <h1>Your twin</h1>
      {loaded.state === "loading" && <p role="status">Opening your twin…</p>}
      {loaded.state === "none" && <State kind="no_twin" />}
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

function Ready({ twin, waiting, onOpen }: { twin: Status; waiting: FactRow[]; onOpen: (link: string, button: HTMLButtonElement) => void }) {
  if (twin.facts === 0 && twin.evidence === 0 && twin.ownPassages === 0) return <State kind="empty" />;
  const toConfirm = twin.facts - twin.factsConfirmed;
  const noLevel = twin.skills - twin.skillsWithLevel;
  const held = twin.heldEvidence + Object.values(twin.held).reduce((a, b) => a + b, 0);
  return (
    <div className="home mo-appear">
      {twin.mode === "mirror" && <State kind="mirror" />}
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
          {toConfirm <= 0 && noLevel <= 0 && held <= 0 && <li>Nothing waits for you.</li>}
        </ul>
        {waiting.length > 0 && (
          <>
            <h3 id="waiting">Waiting for your yes</h3>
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
          </>
        )}
      </section>
    </div>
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
