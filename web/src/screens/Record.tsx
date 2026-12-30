// Everything on file: skills, roles, projects, evidence, recordings and what is held,
// with search. Read only: nothing here changes the twin. Unknown is "not on file", never "no".
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, type EvidenceRow, type FactRow, type Found, type Page, type RecordingRow, type Status } from "../api.ts";
import { Mark } from "../parts/Marks.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { State } from "../parts/State.tsx";
import { day, heldSays } from "../parts/Turns.tsx";
import { recordingHref } from "../route.ts";

const VIEWS = [
  { id: "skills", label: "Skills" },
  { id: "roles", label: "Roles" },
  { id: "projects", label: "Projects" },
  { id: "evidence", label: "Evidence" },
  { id: "recordings", label: "Recordings" },
  { id: "held", label: "Held" },
] as const;
type ViewId = (typeof VIEWS)[number]["id"];

const KINDS = [
  { value: "", label: "Everything" },
  { value: "fact", label: "Facts" },
  { value: "evidence", label: "Evidence" },
  { value: "recording", label: "Recordings" },
] as const;

type Twin = { state: "loading" } | { state: "none" } | { state: "newer" } | { state: "failed" } | { state: "ready"; twin: Status };
type Searched = { q: string; found: Found } | { q: string; failed: true } | null;
type OnOpen = (link: string, button: HTMLElement) => void;

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** prove()'s proof, in the record's short words. */
const PROOF_WORDS: Record<FactRow["proof"], string> = { 0: "Only mentioned", 1: "On a profile or in a document", 2: "You said it", 3: "Something to show" };

export function Record({ open: asked, onSessionEnded }: { open: string | null; onSessionEnded: () => void }) {
  const [twin, setTwin] = useState<Twin>({ state: "loading" });
  const [view, setView] = useState<ViewId>("skills");
  const [open, setOpen] = useState<string | null>(asked);
  const [searched, setSearched] = useState<Searched>(null);
  const opener = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const failed = useCallback(
    (error: unknown, fallback: () => void) => {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      fallback();
    },
    [onSessionEnded],
  );

  useEffect(() => {
    let live = true;
    get<{ twin: Status | null }>("/api/status")
      .then(({ twin }) => live && setTwin(twin ? { state: "ready", twin } : { state: "none" }))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "newer_format") return setTwin({ state: "newer" });
        if (error instanceof ApiError && error.code === "no_twin") return setTwin({ state: "none" });
        failed(error, () => setTwin({ state: "failed" }));
      });
    return () => {
      live = false;
    };
  }, [failed]);

  useEffect(() => {
    opener.current = null;
    setOpen(asked);
  }, [asked]);

  const onOpen: OnOpen = useCallback((link, button) => {
    opener.current = button;
    setOpen(link);
  }, []);

  const close = useCallback(() => {
    setOpen(null);
    if (location.hash.startsWith("#/record?")) history.replaceState(null, "", "#/record");
    (opener.current ?? heading.current)?.focus();
  }, []);

  const search = (form: HTMLFormElement) => {
    const data = new FormData(form);
    const q = String(data.get("q") ?? "").trim();
    const kind = String(data.get("kind") ?? "") || undefined;
    if (!q) return setSearched(null);
    get<Found>("/api/search", { q, kind, limit: 50 })
      .then((found) => setSearched({ q, found }))
      .catch((error: unknown) => failed(error, () => setSearched({ q, failed: true })));
  };

  const mirror = twin.state === "ready" && twin.twin.mode === "mirror";
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Everything on file
      </h1>
      {twin.state === "loading" && <p role="status">Opening your twin…</p>}
      {twin.state === "none" && <State kind="no_twin" />}
      {twin.state === "newer" && <State kind="newer_format" />}
      {twin.state === "failed" && (
        <p role="alert" className="mo-appear">
          Sosia could not read the twin just now. Nothing was changed. Try again in a moment.
        </p>
      )}
      {twin.state === "ready" && (
        <div className="record mo-appear">
          {mirror && <State kind="mirror" />}
          <form
            className="find"
            role="search"
            aria-label="Search the twin"
            onSubmit={(event) => {
              event.preventDefault();
              search(event.currentTarget);
            }}
          >
            <label htmlFor="find-q">Search the twin</label>
            <div className="find-row">
              <input id="find-q" name="q" type="search" maxLength={500} autoComplete="off" />
              <label htmlFor="find-kind" className="find-kind-label">
                Only
              </label>
              <select id="find-kind" name="kind" defaultValue="">
                {KINDS.map((kind) => (
                  <option key={kind.value} value={kind.value}>
                    {kind.label}
                  </option>
                ))}
              </select>
              <button type="submit" className="btn mo-press">
                Search
              </button>
            </div>
          </form>
          {searched ? (
            <Results searched={searched} onOpen={onOpen} onClear={() => setSearched(null)} />
          ) : (
            <>
              <div className="views" role="group" aria-label="Show">
                {VIEWS.map((item) => (
                  <button key={item.id} type="button" className="view mo-press" aria-pressed={item.id === view} onClick={() => setView(item.id)}>
                    {item.label}
                  </button>
                ))}
              </div>
              <View key={view} view={view} onOpen={onOpen} failed={failed} />
            </>
          )}
          <p className="soft footnote">“Not on file” does not mean no. It means nothing in the twin says it yet.</p>
        </div>
      )}
      {open && <SourcePanel link={open} mirror={mirror} onClose={close} onSessionEnded={onSessionEnded} />}
    </>
  );
}

function Results({ searched, onOpen, onClear }: { searched: NonNullable<Searched>; onOpen: OnOpen; onClear: () => void }) {
  const clear = (
    <button type="button" className="btn mo-press" onClick={onClear}>
      Back to everything
    </button>
  );
  if ("failed" in searched)
    return (
      <>
        <p role="alert">Sosia could not search just now. Nothing was changed.</p>
        {clear}
      </>
    );
  const { hits, meaning } = searched.found;
  if (hits.length === 0)
    return (
      <>
        <State kind="nothing_found" what={searched.q} />
        {clear}
      </>
    );
  return (
    <section aria-labelledby="found-title">
      <h2 id="found-title">
        {hits.length.toLocaleString("en")} found for “{searched.q}”
      </h2>
      {!meaning.on && <p className="soft">Found by its words.</p>}
      <ul className="found" aria-label="Found">
        {hits.map((hit) => (
          <li key={hit.link}>
            <button type="button" className="row-button mo-press" onClick={(e) => onOpen(hit.link, e.currentTarget)}>
              <span className="fact-name">{hit.title}</span>
              {hit.text && <span>{hit.text}</span>}
              <span className="soft">
                {hit.kind} · {hit.standing}
                {hit.date ? ` · ${day(hit.date)}` : ""}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {clear}
    </section>
  );
}

type Rows<T> = { state: "loading" } | { state: "failed" } | { state: "ready"; items: T[]; next: string | null };
type Failed = (error: unknown, fallback: () => void) => void;

/** One page after another of a list route. */
function usePages<T>(route: string, params: Record<string, string | number | undefined>, failed: Failed) {
  const [rows, setRows] = useState<Rows<T>>({ state: "loading" });
  const key = JSON.stringify(params);
  const load = useCallback(
    (after?: string) => {
      get<Page<T>>(route, { ...(JSON.parse(key) as Record<string, string | number | undefined>), limit: 100, after })
        .then((page) => setRows((was) => ({ state: "ready", items: after && was.state === "ready" ? [...was.items, ...page.items] : page.items, next: page.next })))
        .catch((error: unknown) => failed(error, () => setRows({ state: "failed" })));
    },
    [route, key, failed],
  );
  useEffect(() => load(), [load]);
  return { rows, more: rows.state === "ready" && rows.next ? () => load(rows.next!) : null };
}

function View({ view, onOpen, failed }: { view: ViewId; onOpen: OnOpen; failed: Failed }) {
  if (view === "skills") return <Skills onOpen={onOpen} failed={failed} />;
  if (view === "roles") return <Facts kind="role" label="Roles" onOpen={onOpen} failed={failed} />;
  if (view === "projects") return <Facts kind="project" label="Projects" onOpen={onOpen} failed={failed} />;
  if (view === "evidence") return <Evidence held={false} onOpen={onOpen} failed={failed} />;
  if (view === "recordings") return <Recordings held={undefined} failed={failed} />;
  return (
    <>
      <Recordings held failed={failed} />
      <Evidence held onOpen={onOpen} failed={failed} />
    </>
  );
}

function Loading<T>({ rows, more, children }: { rows: Rows<T>; more: (() => void) | null; children: (items: T[]) => React.ReactNode }) {
  if (rows.state === "loading") return <p role="status">Opening…</p>;
  if (rows.state === "failed") return <p role="alert">Sosia could not read this just now. Nothing was changed.</p>;
  return (
    <>
      {children(rows.items)}
      {more && (
        <button type="button" className="btn mo-press" onClick={more}>
          Show more
        </button>
      )}
    </>
  );
}

const yesOf = (fact: FactRow): string =>
  fact.withdrawn || fact.answer === "withdrawn" ? "Withdrawn" : fact.confirmed ? "Yes" : fact.answer === "denied by the owner" ? "Denied by you" : "Not yet";

const lastUsed = (fact: FactRow): string => {
  if (fact.fresh.score === null) return "Not on file";
  const when = fact.lastPracticedAt ?? fact.validTo ?? "";
  return `${when}${fact.fresh.rusty ? ", rusty" : ""}`;
};

const NameCell = ({ fact, onOpen }: { fact: FactRow; onOpen: OnOpen }) => (
  <th scope="row">
    <button type="button" className="cell-button mo-press" onClick={(e) => onOpen(fact.link, e.currentTarget)}>
      {fact.name}
    </button>
  </th>
);

function Skills({ onOpen, failed }: { onOpen: OnOpen; failed: Failed }) {
  const { rows, more } = usePages<FactRow>("/api/facts", { kind: "skill" }, failed);
  return (
    <Loading rows={rows} more={more}>
      {(items) =>
        items.length === 0 ? (
          <p>No skill is on file yet. That does not mean there are none.</p>
        ) : (
          <div className="table-wrap">
            <table className="table" aria-label="Skills">
              <thead>
                <tr>
                  <th scope="col">Skill</th>
                  <th scope="col">Level</th>
                  <th scope="col">Proof</th>
                  <th scope="col">Last used</th>
                  <th scope="col">Your yes</th>
                </tr>
              </thead>
              <tbody>
                {items.map((fact) => (
                  <tr key={fact.link}>
                    <NameCell fact={fact} onOpen={onOpen} />
                    <td data-label="Level">{fact.level ? upper(fact.level) : "Not set"}</td>
                    <td data-label="Proof">{PROOF_WORDS[fact.proof] ?? upper(fact.proofMeans)}</td>
                    <td data-label="Last used">{lastUsed(fact)}</td>
                    <td data-label="Your yes">{yesOf(fact)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    </Loading>
  );
}

const span = (fact: FactRow): string => (fact.validFrom || fact.validTo ? `${fact.validFrom ?? "?"} – ${fact.validTo ?? "now"}` : "Not on file");

function Facts({ kind, label, onOpen, failed }: { kind: string; label: string; onOpen: OnOpen; failed: Failed }) {
  const { rows, more } = usePages<FactRow>("/api/facts", { kind }, failed);
  return (
    <Loading rows={rows} more={more}>
      {(items) =>
        items.length === 0 ? (
          <p>Nothing of this kind is on file yet. That does not mean there is none.</p>
        ) : (
          <div className="table-wrap">
            <table className="table" aria-label={label}>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">When</th>
                  <th scope="col">Proof</th>
                  <th scope="col">Your yes</th>
                </tr>
              </thead>
              <tbody>
                {items.map((fact) => (
                  <tr key={fact.link}>
                    <NameCell fact={fact} onOpen={onOpen} />
                    <td data-label="When">{span(fact)}</td>
                    <td data-label="Proof">{PROOF_WORDS[fact.proof] ?? upper(fact.proofMeans)}</td>
                    <td data-label="Your yes">{yesOf(fact)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    </Loading>
  );
}

function Evidence({ held, onOpen, failed }: { held: boolean; onOpen: OnOpen; failed: Failed }) {
  const { rows, more } = usePages<EvidenceRow>("/api/evidence", {}, failed);
  const label = held ? "Held evidence" : "Evidence";
  return (
    <section aria-label={label}>
      {held && <h2>Held evidence</h2>}
      <Loading rows={rows} more={more}>
        {(all) => {
          const items = held ? all.filter((row) => row.held) : all;
          if (items.length === 0) return <p>{held ? "No evidence on this page is held." : "No evidence is on file yet."}</p>;
          return (
            <ul className="found" aria-label={label}>
              {items.map((row) => (
                <li key={row.link}>
                  <button type="button" className="row-button mo-press" onClick={(e) => onOpen(row.link, e.currentTarget)}>
                    {row.held ? (
                      <span>
                        <Mark tone="held" /> {heldSays(row.held)}
                      </span>
                    ) : (
                      <span>{row.says}</span>
                    )}
                    <span className="soft">
                      {row.from}
                      {row.source ? `: ${row.source}` : ""} · {day(row.date)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          );
        }}
      </Loading>
    </section>
  );
}

function Recordings({ held, failed }: { held: boolean | undefined; failed: Failed }) {
  const { rows, more } = usePages<RecordingRow>("/api/recordings", { held: held ? 1 : undefined }, failed);
  const label = held ? "Held recordings" : "Recordings";
  return (
    <section aria-label={label}>
      {held && <h2>Held recordings</h2>}
      <Loading rows={rows} more={more}>
        {(items) =>
          items.length === 0 ? (
            <p>{held ? "No recording is held." : "No recording is on file yet."}</p>
          ) : (
            <ul className="found" aria-label={label}>
              {items.map((row) => {
                const id = row.link.split("/")[1]!;
                return (
                  <li key={row.link}>
                    <a className="row-button mo-press" href={recordingHref(id)}>
                      {row.held === null ? (
                        <>
                          <span className="fact-name">{row.title}</span>
                          <span className="soft">
                            {day(row.date)} · {row.turns.toLocaleString("en")} turns, {row.ownTurns.toLocaleString("en")} yours
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="fact-name">A held recording</span>
                          <span className="soft">
                            {day(row.date)} · {heldSays(row.held)}
                          </span>
                        </>
                      )}
                    </a>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loading>
    </section>
  );
}
