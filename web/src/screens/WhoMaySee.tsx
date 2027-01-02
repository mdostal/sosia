// Who may see each piece (story so-03). For anybody but the owner, a piece is
// private, may be described, or public: by its own choice or its whole
// source's. A website, a profile or a repository is public from the first
// read; everything else starts private. A client is named only after the
// owner's yes. Everything here is kept in choices.db; the twin stays as it is.
import { useCallback, useEffect, useState } from "react";

import { ApiError, get, send, type Seen, type SeenView } from "../api.ts";
import { SEEN_LEVELS, seenLabel } from "../parts/seen.ts";
import { useFollow } from "../follow.ts";
import { State } from "../parts/State.tsx";
import { openHref } from "../route.ts";

type Loaded = { state: "loading" } | { state: "error"; message: string } | { state: "newer" } | { state: "ready"; view: SeenView };

const pieces = (n: number) => `${n} ${n === 1 ? "piece" : "pieces"}`;

export function WhoMaySee({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [said, setSaid] = useState("");
  const [error, setError] = useState<string | null>(null);

  const ended = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.code === "session_ended") onSessionEnded();
      return e instanceof ApiError ? e.message : "Something went wrong in Sosia.";
    },
    [onSessionEnded],
  );

  const load = useCallback((quiet = false) => {
    get<SeenView>("/api/seen/sources")
      .then((view) => setLoaded({ state: "ready", view }))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.code === "newer_format") return setLoaded({ state: "newer" });
        const message = ended(e);
        setLoaded((was) => (quiet && was.state === "ready" ? was : { state: "error", message }));
      });
  }, [ended]);

  useEffect(() => load(), [load]);
  useFollow(() => load(true), loaded.state !== "ready");

  const change = async (doing: () => Promise<unknown>, done: string) => {
    setError(null);
    setSaid("");
    try {
      const answer = await doing();
      if (answer && typeof answer === "object" && "sources" in answer && "clients" in answer) setLoaded({ state: "ready", view: answer as SeenView });
      else load();
      setSaid(done);
    } catch (e) {
      setError(ended(e));
    }
  };

  return (
    <div className="settings seen">
      <h1>Who may see it</h1>
      <p className="soft">
        <a className="mo-link back" href="#/settings#who-may-see">
          Back to settings
        </a>
      </p>
      <p className="soft">This is for anybody but you: a neighbour, an agent, the twin answering for you. You always see everything.</p>
      {loaded.state === "loading" && <p role="status">Opening…</p>}
      {loaded.state === "newer" && <State kind="newer_format" />}
      {loaded.state === "error" && <p role="alert">{loaded.message}</p>}
      {loaded.state === "ready" && <Ready view={loaded.view} change={change} />}
      {error && <p role="alert">{error}</p>}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {said}
      </div>
    </div>
  );
}

type Change = (doing: () => Promise<unknown>, done: string) => Promise<void>;

function Ready({ view, change }: { view: SeenView; change: Change }) {
  return (
    <>
      <section aria-labelledby="seen-sources" className="mo-appear">
        <h2 id="seen-sources">Whole sources</h2>
        <small className="soft">Old and new pieces take their source&apos;s level. A piece&apos;s own level comes first.</small>
        {view.sources.length === 0 && <p className="soft">The twin has nothing yet.</p>}
        <ul className="rws">
          {view.sources.map((source) => (
            <li key={source.source} className="rw">
              <span>
                <b>{source.label}</b>
                <span className="soft">
                  {pieces(source.count)}, {source.from === "you" ? "your choice" : "as first read"}
                </span>
              </span>
              <SeenPick
                label={`Who may see ${source.label}`}
                value={source.seen}
                onPick={(seen) => change(() => send("PUT", "/api/seen/sources", { source: source.source, seen }), `${source.label}: ${seenLabel(seen)}.`)}
                onReset={source.from === "you" ? () => change(() => send("PUT", "/api/seen/sources", { source: source.source, seen: null }), `${source.label} is as first read again.`) : undefined}
                resetLabel="As first read"
              />
            </li>
          ))}
        </ul>
      </section>

      {view.clients.length > 0 && (
        <section aria-labelledby="seen-clients">
          <h2 id="seen-clients">Clients</h2>
          <small className="soft">A client is called &quot;a client&quot; in every answer until you say it may be named.</small>
          <ul className="rws">
            {view.clients.map((client) => (
              <li key={client.link} className="rw">
                <span>
                  <b>{client.name}</b>
                  <span className="soft">{client.named ? "May be named" : "Not named"}</span>
                </span>
                <button
                  type="button"
                  className={`o mo-press${client.named ? " on" : ""}`}
                  aria-pressed={client.named}
                  onClick={() => void change(() => send("PUT", "/api/seen/clients", { link: client.link, yes: !client.named }), client.named ? `${client.name} is not named any more.` : `${client.name} may be named.`)}
                >
                  May we name them?
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {view.again.length > 0 && (
        <section aria-labelledby="seen-again">
          <h2 id="seen-again">Look again</h2>
          <small className="soft">These pieces changed since you chose. Until you look, they are private.</small>
          <ul className="rws">
            {view.again.map((piece) => (
              <li key={piece.link} className="rw">
                <span>
                  <a className="mo-link" href={openHref(piece.link)}>
                    {piece.title}
                  </a>
                  <span className="soft">Was {seenLabel(piece.seen).toLowerCase()}</span>
                </span>
                <SeenPick label={`Who may see ${piece.title}`} value="private" onPick={(seen) => change(() => send("PUT", "/api/seen/pieces", { link: piece.link, seen }), `${piece.title}: ${seenLabel(seen)}.`)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {view.pieces.length > 0 && (
        <section aria-labelledby="seen-pieces">
          <h2 id="seen-pieces">Pieces with their own level</h2>
          <ul className="rws">
            {view.pieces.map((piece) => (
              <li key={piece.link} className="rw">
                <span>
                  <a className="mo-link" href={openHref(piece.link)}>
                    {piece.title}
                  </a>
                </span>
                <SeenPick
                  label={`Who may see ${piece.title}`}
                  value={piece.seen}
                  onPick={(seen) => change(() => send("PUT", "/api/seen/pieces", { link: piece.link, seen }), `${piece.title}: ${seenLabel(seen)}.`)}
                  onReset={() => change(() => send("PUT", "/api/seen/pieces", { link: piece.link, seen: null }), `${piece.title} follows its source again.`)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function SeenPick({ label, value, onPick, onReset, resetLabel = "Follow the source" }: { label: string; value: Seen; onPick: (seen: Seen) => void; onReset?: (() => void) | undefined; resetLabel?: string }) {
  return (
    <span className="rw-do">
      <select aria-label={label} value={value} onChange={(event) => onPick(event.target.value as Seen)}>
        {SEEN_LEVELS.map((level) => (
          <option key={level.seen} value={level.seen}>
            {level.label}
          </option>
        ))}
      </select>
      {onReset && (
        <button type="button" className="btn mo-press" onClick={onReset}>
          {resetLabel}
        </button>
      )}
    </span>
  );
}
