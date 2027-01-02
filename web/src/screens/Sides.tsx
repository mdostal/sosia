// Sides of one life (story so-17, 9-settings.html "Your sides"). Work, a hobby
// and private life are sides of the same twin: each has a name and its own
// tone rules. Skills cross between sides; a piece is seen from another side
// only with the owner's yes. A whole source can get its side at once.
//
// Everything here is the owner's choice, kept in choices.db by link: nothing
// in the twin changes. A piece without a side stays out of every side. Each
// source opens to its pieces, so any one of them can get its own side or be
// let into another, whichever side its source gave it.
import { useCallback, useEffect, useId, useState } from "react";

import { ApiError, get, send, type Side, type SidesView, type SourcePieces } from "../api.ts";
import { PieceSideChoice, pieceWhere } from "../parts/PieceSides.tsx";
import { useFollow } from "../follow.ts";
import { State } from "../parts/State.tsx";
import { ToneRules } from "../parts/ToneRules.tsx";

type Loaded = { state: "loading" } | { state: "error"; message: string } | { state: "newer" } | { state: "ready"; view: SidesView };
type Ended = (error: unknown) => string;

const nameOf = (sides: Side[], id: number | null): string => (id === null ? "No side" : (sides.find((s) => s.id === id)?.name ?? "not on file"));
const pieces = (n: number) => `${n} ${n === 1 ? "piece" : "pieces"}`;

/** The first words of a piece, so two pieces with one title can be told apart. */
const firstWords = (text: string, many = 6): string => {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length > many ? `${words.slice(0, many).join(" ")}…` : words.join(" ");
};

/**
 * A name of its own for each picker in one list (PANT-4076). Several pieces can
 * share a title, and a screen reader must not hear one name for different
 * controls: a title that repeats gets the piece's first words, and names that
 * still repeat get their place among them.
 */
const pickNames = (
  items: Array<{ link: string; title: string; text?: string }>,
  prefix: string,
  used = new Set<string>(),
): Map<string, string> => {
  const count = (names: string[]) => names.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map<string, number>());
  const cleanTitle = (title: string) => title.trim().replace(/\s+/g, " ");
  const titles = count(items.map((i) => cleanTitle(i.title)));
  const named = items.map((i) => {
    const title = cleanTitle(i.title);
    const words = i.text ? firstWords(i.text) : "";
    return (titles.get(title) ?? 0) > 1 && words ? `${title}, ${words}` : title;
  });
  const left = count(named);
  const seen = new Map<string, number>();
  return new Map(
    items.map((item, at) => {
      const n = named[at] ?? item.title;
      const of = left.get(n) ?? 0;
      const place = (seen.get(n) ?? 0) + 1;
      seen.set(n, place);
      const base = `${prefix} ${n}${of > 1 ? ` (${place} of ${of})` : ""}`;
      // A title can itself match a source label or a numbered name.
      let label = base;
      let index = 1;
      while (used.has(label)) label = `${base} (piece ${index++})`;
      used.add(label);
      return [item.link, label];
    }),
  );
};

export function Sides({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [said, setSaid] = useState("");
  const [error, setError] = useState<string | null>(null);

  const ended = useCallback<Ended>(
    (e) => {
      if (e instanceof ApiError && e.code === "session_ended") onSessionEnded();
      return e instanceof ApiError ? e.message : "Something went wrong in Sosia.";
    },
    [onSessionEnded],
  );

  const load = useCallback((quiet = false) => {
    get<SidesView>("/api/sides")
      .then((view) => setLoaded({ state: "ready", view }))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.code === "newer_format") return setLoaded({ state: "newer" });
        const message = ended(e);
        setLoaded((was) => (quiet && was.state === "ready" ? was : { state: "error", message }));
      });
  }, [ended]);

  useEffect(() => load(), [load]);
  useFollow(() => load(true), loaded.state !== "ready");

  /** Runs one change. A change that answers with the whole view shows it; a side's own change loads it again. */
  const change = async (doing: () => Promise<SidesView | unknown>, done: string) => {
    setError(null);
    setSaid("");
    try {
      const answer = await doing();
      if (answer && typeof answer === "object" && "sides" in answer && "again" in answer) setLoaded({ state: "ready", view: answer as SidesView });
      else load();
      setSaid(done);
      return true;
    } catch (e) {
      setError(ended(e));
      return false;
    }
  };

  return (
    <div className="settings sides">
      <h1>Your sides</h1>
      <p className="soft">
        <a className="mo-link back" href="#/settings#your-sides">
          Back to settings
        </a>
      </p>
      {loaded.state === "loading" && <p role="status">Opening…</p>}
      {loaded.state === "newer" && <State kind="newer_format" />}
      {loaded.state === "error" && <p role="alert">{loaded.message}</p>}
      {loaded.state === "ready" && <Ready view={loaded.view} change={change} />}
      {error && (
        <p role="alert" className="sides-problem">
          {error}
        </p>
      )}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {said}
      </div>
    </div>
  );
}

type Change = (doing: () => Promise<unknown>, done: string) => Promise<boolean>;

function Ready({ view, change }: { view: SidesView; change: Change }) {
  const { sides } = view;
  const sourceNames = new Set(view.sources.map((source) => `Side for ${source.label}`));
  const waitingNames = pickNames(view.waitingPieces, "Side for", sourceNames);
  const againNames = pickNames(view.again.filter((piece) => piece.what === "side"), "Review side for");
  return (
    <>
      <section aria-labelledby="sides-list" className="mo-appear">
        <h2 id="sides-list">Sides</h2>
        <small className="soft">Skills cross between them. Pieces only with your yes.</small>
        {sides.length === 0 && <p className="todo">No side yet. Give your first one a name, for example Work.</p>}
        <ul className="rws">
          {sides.map((side) => (
            <SideRow key={side.id} side={side} change={change} />
          ))}
        </ul>
        <AddSide change={change} />
      </section>

      {sides.length > 0 && (
        <>
          <section aria-labelledby="sides-waiting">
            <h2 id="sides-waiting">Waiting for a side</h2>
            <p className={view.waiting ? "waits" : "soft"}>{view.waiting ? `${pieces(view.waiting)} wait for a side. Until then no side sees them.` : "No piece waits for a side."}</p>
            {view.waitingPieces.length > 0 && (
              <ul className="rws">
                {view.waitingPieces.map((piece) => (
                  <li key={piece.link} className="rw">
                    <span>
                      <b>{piece.title}</b>
                      <span className="soft">{piece.text}</span>
                    </span>
                    <SidePick label={waitingNames.get(piece.link) ?? `Side for ${piece.title}`} sides={sides} value={null} onPick={(side) => change(() => send("PUT", "/api/sides/pieces", { link: piece.link, side }), `${piece.title}: ${nameOf(sides, side)}.`)} />
                  </li>
                ))}
              </ul>
            )}
            {view.waiting > view.waitingPieces.length && <p className="soft">The first {view.waitingPieces.length} are shown. A whole source can get its side at once, below.</p>}
          </section>

          <section aria-labelledby="sides-sources">
            <h2 id="sides-sources">Whole sources</h2>
            <small className="soft">Old and new pieces from a source take its side. A piece&apos;s own side comes first.</small>
            <ul className="rws">
              {view.sources.map((source) => (
                <SourceRow key={source.source} source={source} sides={sides} change={change} />
              ))}
            </ul>
          </section>

          {view.again.length > 0 && (
            <section aria-labelledby="sides-again">
              <h2 id="sides-again">Look again</h2>
              <small className="soft">These pieces changed since you chose. Until you look, the stricter choice holds: no side sees them.</small>
              <ul className="rws">
                {view.again.map((piece) => (
                  <li key={`${piece.link} ${piece.what}`} className="rw">
                    <span>
                      <b>{piece.title}</b>
                      <span className="soft">{piece.what === "side" ? `Was in ${nameOf(sides, piece.side)}` : `Was seen from ${nameOf(sides, piece.side)}`}</span>
                    </span>
                    {piece.what === "side" ? (
                      <SidePick label={againNames.get(piece.link) ?? `Review side for ${piece.title}`} sides={sides} value={null} onPick={(side) => change(() => send("PUT", "/api/sides/pieces", { link: piece.link, side }), `${piece.title}: ${nameOf(sides, side)}.`)} />
                    ) : (
                      <span className="rw-do">
                        <button type="button" className="btn mo-press" onClick={() => void change(() => send("POST", "/api/sides/cross", { link: piece.link, side: piece.side, yes: true }), `${piece.title} is seen from ${nameOf(sides, piece.side)} again.`)}>
                          Yes, again
                        </button>
                        <button type="button" className="btn mo-press" onClick={() => void change(() => send("POST", "/api/sides/cross", { link: piece.link, side: piece.side, yes: false }), `${piece.title} stays out of ${nameOf(sides, piece.side)}.`)}>
                          No
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(view.letIn?.length ?? 0) > 0 && (
            <section aria-labelledby="sides-let-in">
              <h2 id="sides-let-in">Let in, whatever its mark</h2>
              <small className="soft">These are marked work or outside work. You let them into a side about the other.</small>
              <ul className="rws">
                {view.letIn!.map((piece) => (
                  <li key={piece.link} className="rw">
                    <b>{piece.title}</b>
                    <span className="rw-do">
                      {piece.crosses.map((side) => (
                        <button key={side} type="button" className="o on mo-press" aria-pressed onClick={() => void change(() => send("POST", "/api/sides/cross", { link: piece.link, side, yes: false }), `${piece.title} stays out of ${nameOf(sides, side)}.`)}>
                          {nameOf(sides, side)} may see it
                        </button>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(sides.length > 1 ? view.pieces.length > 0 : view.pieces.some((piece) => piece.crosses.length > 0)) && (
            <section aria-labelledby="sides-cross">
              <h2 id="sides-cross">Seen from another side</h2>
              <small className="soft">A piece stays in its side. Say yes to let another side see it.</small>
              <ul className="rws">
                {view.pieces.map((piece) => (
                  <li key={piece.link} className="rw">
                    <span>
                      <b>{piece.title}</b>
                      <span className="soft">
                        In {nameOf(sides, piece.side)}
                        {piece.from === "source" ? ", as its source" : ""}
                      </span>
                    </span>
                    <span className="rw-do">
                      {sides
                        .filter((s) => s.id !== piece.side || piece.crosses.includes(s.id))
                        .map((s) => {
                          const yes = piece.crosses.includes(s.id);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              className={`o mo-press${yes ? " on" : ""}`}
                              aria-pressed={yes}
                              onClick={() => void change(() => send("POST", "/api/sides/cross", { link: piece.link, side: s.id, yes: !yes }), yes ? `${piece.title} stays out of ${s.name}.` : `${s.name} may see ${piece.title}.`)}
                            >
                              {s.name} may see it
                            </button>
                          );
                        })}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}

type SourceLine = SidesView["sources"][number];
type Pieces = { state: "loading" } | { state: "failed" } | { state: "open"; page: SourcePieces };
const PAGE = 50;

/** A whole source: its side, and its pieces when the owner opens it, a page at a time. */
function SourceRow({ source, sides, change }: { source: SourceLine; sides: Side[]; change: Change }) {
  /** Where the open page starts; null while the pieces are closed. */
  const [from, setFrom] = useState<number | null>(null);
  const [read, setRead] = useState(0);
  const [shown, setShown] = useState<Pieces>({ state: "loading" });
  const list = useId();

  // Read again after every choice and every new side for the whole source: one choice can change more than one line.
  useEffect(() => {
    if (from === null) return;
    let live = true;
    get<SourcePieces>(`/api/sides/sources/${source.source}`, { from, list: PAGE })
      .then((page) => live && setShown({ state: "open", page }))
      .catch(() => live && setShown({ state: "failed" }));
    return () => {
      live = false;
    };
  }, [from, read, source.source, source.side]);

  const choose = async (doing: () => Promise<unknown>, done: string) => {
    if (await change(doing, done)) setRead((n) => n + 1);
  };
  const turn = (to: number) => {
    setShown({ state: "loading" });
    setFrom(to);
  };

  const prefix = `In ${source.label}, side for`;
  const names = shown.state === "open" ? pickNames(shown.page.pieces.filter((piece) => !piece.skill), prefix) : null;
  return (
    <li className="rw rw-source">
      <span>
        <b>{source.label}</b>
        <span className="soft">{pieces(source.count)}</span>
      </span>
      <span className="rw-do">
        <SidePick label={`Side for ${source.label}`} sides={sides} value={source.side} onPick={(side) => change(() => send("PUT", "/api/sides/sources", { source: source.source, side }), `${source.label}: ${nameOf(sides, side)}.`)} />
        <button type="button" className="btn mo-press" aria-expanded={from !== null} aria-controls={list} onClick={() => (from === null ? turn(0) : setFrom(null))}>
          {from === null ? "Its pieces" : "Close its pieces"}
        </button>
      </span>
      {from !== null && (
        <div id={list} role="region" aria-label={`Pieces from ${source.label}`} className="source-pieces mo-appear">
          {shown.state === "loading" && <p role="status">Opening…</p>}
          {shown.state === "failed" && <p role="alert">Sosia could not read these pieces.</p>}
          {shown.state === "open" && (
            <>
              {shown.page.pieces.length === 0 && <p className="soft">No piece comes from it now.</p>}
              <ul className="rws">
                {shown.page.pieces.map((piece) => (
                  <li key={piece.link} className="rw">
                    <span>
                      <b>{piece.title}</b>
                      <span className="soft">{pieceWhere(sides, piece)}</span>
                    </span>
                    <PieceSideChoice
                      piece={piece}
                      label={names?.get(piece.link) ?? `${prefix} ${piece.title}`}
                      sides={sides}
                      onSide={(side) => void choose(() => send("PUT", "/api/sides/pieces", { link: piece.link, side }), side === null ? `${piece.title} follows its source again.` : `${piece.title}: ${nameOf(sides, side)}.`)}
                      onCross={(side, yes) => void choose(() => send("POST", "/api/sides/cross", { link: piece.link, side: side.id, yes }), yes ? `${side.name} may see ${piece.title}.` : `${piece.title} stays out of ${side.name}.`)}
                    />
                  </li>
                ))}
              </ul>
              {shown.page.count > PAGE && (
                <p className="rw-do">
                  <span className="soft">
                    {shown.page.from + 1} to {shown.page.from + shown.page.pieces.length} of {shown.page.count}
                  </span>
                  {shown.page.from > 0 && (
                    <button type="button" className="btn mo-press" onClick={() => turn(Math.max(0, shown.page.from - PAGE))}>
                      Earlier pieces
                    </button>
                  )}
                  {shown.page.from + shown.page.pieces.length < shown.page.count && (
                    <button type="button" className="btn mo-press" onClick={() => turn(shown.page.from + PAGE)}>
                      Next pieces
                    </button>
                  )}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </li>
  );
}

function SidePick({ label, sides, value, onPick }: { label: string; sides: Side[]; value: number | null; onPick: (side: number | null) => void }) {
  return (
    <select aria-label={label} value={value === null ? "" : String(value)} onChange={(event) => onPick(event.target.value === "" ? null : Number(event.target.value))}>
      <option value="">No side</option>
      {sides.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </select>
  );
}

function SideForm({ name, tone, asks, button, onSave, children }: { name: string; tone: string; button: string; asks?: Side["asks"]; onSave: (name: string, tone: string, asks: Side["asks"]) => Promise<boolean>; children?: React.ReactNode }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="pick"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = form.elements;
        const newName = (fields.namedItem("name") as HTMLInputElement).value.trim();
        const newTone = (fields.namedItem("tone") as HTMLTextAreaElement).value.trim();
        if (!newName) return;
        setBusy(true);
        const about = (fields.namedItem("asks") as HTMLSelectElement | null)?.value;
        void onSave(newName, newTone, about === "work" || about === "outside" ? about : null).then((ok) => {
          setBusy(false);
          if (ok && !name) form.reset();
        });
      }}
    >
      <label htmlFor={`${id}-name`}>Name</label>
      <input id={`${id}-name`} name="name" defaultValue={name} maxLength={60} required autoComplete="off" />
      <label htmlFor={`${id}-tone`}>Its tone rules</label>
      <textarea id={`${id}-tone`} name="tone" defaultValue={tone} maxLength={2000} rows={3} />
      <p className="soft">How your twin talks in this side, for example: short, plain, no jokes.</p>
      {asks !== undefined && (
        <>
          <label htmlFor={`${id}-asks`}>This side is about</label>
          <select id={`${id}-asks`} name="asks" defaultValue={asks ?? ""}>
            <option value="">Not said</option>
            <option value="work">Work</option>
            <option value="outside">Life outside work</option>
          </select>
          <p className="soft">What you marked outside work stays out of a side about work, and out of this one until you say what it is about.</p>
        </>
      )}
      <span className="rw-do">
        <button type="submit" className="btn mo-press" disabled={busy}>
          {button}
        </button>
        {children}
      </span>
    </form>
  );
}

function AddSide({ change }: { change: Change }) {
  return <SideForm name="" tone="" button="Add this side" onSave={(name, tone) => change(() => send("POST", "/api/sides", { name, tone }), `${name} is a side now.`)} />;
}

function SideRow({ side, change }: { side: Side; change: Change }) {
  const [editing, setEditing] = useState(false);
  return (
    <li className="rw">
      <span>
        <b>{side.name}</b>
        {side.asks && <span className="soft">About {side.asks === "work" ? "work" : "life outside work"}</span>}
        <ToneRules tone={side.tone} />
      </span>
      {!editing && (
        <button type="button" className="btn mo-press" aria-label={`Change ${side.name}`} onClick={() => setEditing(true)}>
          Change
        </button>
      )}
      {editing && (
        <SideForm
          name={side.name}
          tone={side.tone}
          asks={side.asks ?? null}
          button="Save"
          onSave={async (name, tone, asks) => {
            const ok = await change(() => send("PUT", `/api/sides/${side.id}`, { name, tone, asks }), `${name} is saved.`);
            if (ok) setEditing(false);
            return ok;
          }}
        >
          <button type="button" className="btn mo-press" onClick={() => setEditing(false)}>
            Keep as it was
          </button>
          <button type="button" className="btn mo-press" onClick={() => void change(() => send("DELETE", `/api/sides/${side.id}`), `${side.name} is gone. Its pieces wait for a side.`)}>
            Remove {side.name}
          </button>
        </SideForm>
      )}
    </li>
  );
}
