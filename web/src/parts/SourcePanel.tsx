// The source behind a claim: it lies over the margin, from the right (mo-source).
// Everything in it is record text, shown as text.
import { useEffect, useRef, useState } from "react";

import { ApiError, get, type Opened } from "../api.ts";
import { Mark } from "./Marks.tsx";

type Loaded = { state: "loading" } | { state: "open"; found: Opened } | { state: "failed"; message: string };

export function SourcePanel({ link, onClose, onSessionEnded }: { link: string; onClose: () => void; onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    setLoaded({ state: "loading" });
    get<Opened>("/api/open", { link })
      .then((found) => live && setLoaded({ state: "open", found }))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        setLoaded({ state: "failed", message: error instanceof ApiError && error.code === "not_found" ? "That is no longer in the twin." : "Sosia could not open this source." });
      });
    return () => {
      live = false;
    };
  }, [link, onSessionEnded]);

  useEffect(() => heading.current?.focus(), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside className="source mo-source" aria-label="Source">
      <div className="source-head">
        <h2 ref={heading} tabIndex={-1}>
          Source
        </h2>
        <button type="button" className="btn mo-press" onClick={onClose}>
          Close
        </button>
      </div>
      {loaded.state === "loading" && <p role="status">Opening…</p>}
      {loaded.state === "failed" && <p role="alert">{loaded.message}</p>}
      {loaded.state === "open" && <Body found={loaded.found} />}
    </aside>
  );
}

function Body({ found }: { found: Opened }) {
  if (found.fact) {
    const { node, evidence } = found.fact;
    return (
      <div className="source-body">
        <h3>{node.name}</h3>
        {node.summary && <p>{node.summary}</p>}
        {found.withdrawn && <Mark tone="no">Withdrawn</Mark>}
        {evidence.length === 0 ? (
          <p className="soft">Nothing on file shows it yet. That does not mean no.</p>
        ) : (
          <ul className="passages" aria-label="Where it comes from">
            {evidence.map((piece) => (
              <li key={piece.id}>
                <blockquote className="mo-exact">{piece.passage}</blockquote>
                <p className="soft">
                  {piece.sourceKind}: {piece.source}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  if (found.held) {
    return (
      <div className="source-body">
        <Mark tone="held" />
        <p>This is held. It stays out of every answer.</p>
      </div>
    );
  }
  return (
    <div className="source-body">
      {found.title && <h3>{found.title}</h3>}
      {found.evidence && <blockquote className="mo-exact">{found.evidence.passage}</blockquote>}
      {found.turns?.map((turn, i) => (
        <p key={i} className={turn.here ? "turn here" : "turn"}>
          {turn.speaker ?? "Somebody"}: {turn.text}
        </p>
      ))}
    </div>
  );
}
