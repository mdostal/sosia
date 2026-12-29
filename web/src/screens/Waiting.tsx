// What waits for the owner's yes: facts not yet confirmed and suggestions from recordings.
// Read only for now: it shows what waits and where it comes from; nothing here says yes or no.
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, type FactRow, type Page, type Status, type WaitingRow } from "../api.ts";
import { Mark } from "../parts/Marks.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { State } from "../parts/State.tsx";
import { day, heldSays } from "../parts/Turns.tsx";

type Loaded = { state: "loading" } | { state: "none" } | { state: "newer" } | { state: "failed" } | { state: "ready"; twin: Status; facts: Page<FactRow>; suggestions: Page<WaitingRow> };

const LIMIT = 100;

function title(loaded: Loaded): string {
  if (loaded.state !== "ready") return "Waiting for your yes";
  const n = loaded.facts.items.length + loaded.suggestions.items.length;
  const more = loaded.facts.next !== null || loaded.suggestions.next !== null;
  if (n === 0) return "Nothing waits for your yes";
  if (more) return `More than ${n.toLocaleString("en")} things wait for your yes`;
  return n === 1 ? "One thing waits for your yes" : `${n.toLocaleString("en")} things wait for your yes`;
}

export function Waiting({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [open, setOpen] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const { twin } = await get<{ twin: Status | null }>("/api/status");
      if (!twin) return live && setLoaded({ state: "none" });
      const [facts, suggestions] = await Promise.all([get<Page<FactRow>>("/api/facts", { waiting: 1, limit: LIMIT }), get<Page<WaitingRow>>("/api/waiting", { limit: LIMIT })]);
      if (live) setLoaded({ state: "ready", twin, facts, suggestions });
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

  const onOpen = (link: string, button: HTMLButtonElement) => {
    opener.current = button;
    setOpen(link);
  };
  const close = useCallback(() => {
    setOpen(null);
    opener.current?.focus();
  }, []);

  const mirror = loaded.state === "ready" && loaded.twin.mode === "mirror";
  return (
    <>
      <h1>{title(loaded)}</h1>
      {loaded.state === "loading" && <p role="status">Opening your twin…</p>}
      {loaded.state === "none" && <State kind="no_twin" />}
      {loaded.state === "newer" && <State kind="newer_format" />}
      {loaded.state === "failed" && (
        <p role="alert" className="mo-appear">
          Sosia could not read the twin just now. Nothing was changed. Try again in a moment.
        </p>
      )}
      {loaded.state === "ready" && (
        <div className="waiting-page mo-appear">
          {mirror && <State kind="mirror" />}
          <p className="soft">Saying yes comes in a later Sosia. For now this shows what waits, and where each one comes from.</p>
          <ul className="asks" aria-label="Waiting for your yes">
            {loaded.facts.items.map((fact) => (
              <li key={fact.link} className="ask">
                <h2>{fact.name}</h2>
                <p className="soft">
                  {fact.kind}
                  {fact.level ? `, ${fact.level}` : ", level not set"} · {fact.proofMeans}
                </p>
                <p>
                  <Mark tone="ask" /> Nothing is true until you say so.
                </p>
                <button type="button" className="btn mo-press" onClick={(e) => onOpen(fact.link, e.currentTarget)}>
                  Where it comes from
                </button>
              </li>
            ))}
            {loaded.suggestions.items.map((row) => (
              <li key={row.link} className="ask">
                <h2>{row.label ?? "A suggestion from a held recording"}</h2>
                <p className="soft">
                  Suggested {row.kind} · {day(row.date)}
                </p>
                {row.held && (
                  <p>
                    <Mark tone="held" /> {heldSays(row.held)} What it suggests stays hidden.
                  </p>
                )}
                <p>
                  <Mark tone="ask" /> Nothing is true until you say so.
                </p>
                {row.from && (
                  <button type="button" className="btn mo-press" onClick={(e) => onOpen(row.from!, e.currentTarget)}>
                    Where it comes from
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {open && <SourcePanel link={open} mirror={mirror} onClose={close} onSessionEnded={onSessionEnded} />}
    </>
  );
}
