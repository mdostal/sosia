// Everything on file: skills, roles, employers, projects, every other kind of fact, evidence, recordings and what is held,
// with search. Read only: nothing here changes the twin. Unknown is "not on file", never "no".
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, type EvidenceRow, type FactRow, type Found, type Level, type Page, type RecordingRow, type Status } from "../api.ts";
import { getStatus, whyNotOpen } from "../parts/cannot-open.ts";
import { Mark } from "../parts/Marks.tsx";
import { notShown } from "../parts/RecordingHold.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { State } from "../parts/State.tsx";
import { Tabs } from "../parts/Tabs.tsx";
import { day, heldSays } from "../parts/Turns.tsx";
import { recordHref, recordingHref, type RecordState } from "../route.ts";

const VIEWS = [
  { id: "skills", label: "Skills" },
  { id: "roles", label: "Roles" },
  { id: "employers", label: "Employers" },
  { id: "projects", label: "Projects" },
  { id: "certificates", label: "Certificates" },
  { id: "other", label: "Other" },
  { id: "facts", label: "All facts" },
  { id: "evidence", label: "Evidence" },
  { id: "recordings", label: "Recordings" },
  { id: "held", label: "Held" },
] as const;
type ViewId = (typeof VIEWS)[number]["id"];

/** Every kind of fact the graph holds without a tab of its own: the Other tab browses them all (PANT-4042). */
const OTHER_KINDS = ["client", "domain", "deployment", "outcome", "education", "coursework", "concept", "methodology", "milestone"] as const;
const KIND_WORDS: Record<string, string> = { methodology: "Way of working", certification: "Certificate" };

const KINDS = [
  { value: "", label: "Everything" },
  { value: "fact", label: "Facts" },
  { value: "evidence", label: "Evidence" },
  { value: "recording", label: "Recordings" },
] as const;

type Twin = { state: "loading" } | { state: "none" } | { state: "newer" } | { state: "failed"; why: string } | { state: "ready"; twin: Status };
type Searched = { q: string; found: Found } | { q: string; failed: true } | null;
type OnOpen = (link: string, button: HTMLElement) => void;

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const kindWords = (kind: string): string => KIND_WORDS[kind] ?? upper(kind);
/** prove()'s proof, in the record's short words. */
const PROOF_WORDS: Record<FactRow["proof"], string> = { 0: "Only mentioned", 1: "On a profile or in a document", 2: "You said it", 3: "Something to show" };

/** Only the facts still without the owner's yes: the one filter, kept in the address. */
const NOT_YET = "not-yet";

const viewOf = (asked: string | null | undefined): ViewId => VIEWS.find((item) => item.id === asked)?.id ?? "skills";

export function Record({ open: asked, view: askedView = null, sort: askedSort = null, only: askedOnly = null, onSessionEnded }: { open: string | null; onSessionEnded: () => void } & Partial<RecordState>) {
  const [twin, setTwin] = useState<Twin>({ state: "loading" });
  // The view, sort and filter follow the address, and a change goes into it: into the address, not the history.
  const [shown, setShown] = useState<RecordState>({ view: askedView, sort: askedSort, only: askedOnly });
  useEffect(() => setShown({ view: askedView, sort: askedSort, only: askedOnly }), [askedView, askedSort, askedOnly]);
  const show = (next: RecordState) => {
    setShown(next);
    history.replaceState(null, "", recordHref(next));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };
  const { sort, only } = shown;
  const view = viewOf(shown.view);
  const sorted = sortOf(sort);
  const notYet = only === NOT_YET;
  const [open, setOpen] = useState<string | null>(asked);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState<{ q: string; kind: string | undefined } | null>(null);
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
    getStatus()
      .then(({ twin }) => live && setTwin(twin ? { state: "ready", twin } : { state: "none" }))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "newer_format") return setTwin({ state: "newer" });
        if (error instanceof ApiError && error.code === "no_twin") return setTwin({ state: "none" });
        failed(error, () => setTwin({ state: "failed", why: whyNotOpen(error) }));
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
    if (location.hash.startsWith("#/record?")) history.replaceState(null, "", recordHref(shown));
    (opener.current?.isConnected ? opener.current : heading.current)?.focus();
  }, [shown]);

  const search = (form: HTMLFormElement) => {
    const data = new FormData(form);
    const q = String(data.get("q") ?? "").trim();
    const kind = String(data.get("kind") ?? "") || undefined;
    setQuery(q ? { q, kind } : null);
    setSearched(null);
  };

  const refresh = () => {
    setSearched(null);
    setRevision((value) => value + 1);
  };

  // Re-run the submitted search, even if the owner has since edited the form.
  useEffect(() => {
    if (!query) return;
    let live = true;
    const { q, kind } = query;
    get<Found>("/api/search", { q, kind, limit: 50 })
      .then((found) => live && setSearched({ q, found }))
      .catch((error: unknown) => {
        if (live) failed(error, () => setSearched({ q, failed: true }));
      });
    return () => {
      live = false;
    };
  }, [query, revision, failed]);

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
          {twin.why}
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
              <span className="find-kind">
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
              </span>
              <button type="submit" className="btn mo-press">
                Search
              </button>
            </div>
          </form>
          {query ? (
            searched ? <Results searched={searched} onOpen={onOpen} onClear={() => setQuery(null)} /> : <p role="status">Searching…</p>
          ) : (
            <>
              <Tabs label="Show" tabs={VIEWS} on={view} onPick={(id) => show({ view: id === "skills" ? null : id, sort: null, only: null })} />
              <View
                key={`${view}-${revision}`}
                view={view}
                hidden={(twin.state === "ready" && twin.twin.hiddenFacts) || 0}
                sorted={sorted}
                notYet={notYet}
                onSort={(next) => show({ ...shown, sort: next })}
                onNotYet={(on) => show({ ...shown, only: on ? NOT_YET : null })}
                onOpen={onOpen}
                failed={failed}
              />
            </>
          )}
          <p className="soft footnote">“Not on file” does not mean no. It means nothing in the twin says it yet.</p>
        </div>
      )}
      {open && <SourcePanel link={open} onForgotten={refresh} onChanged={refresh} mirror={mirror} onClose={close} onSessionEnded={onSessionEnded} />}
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

/** One page after another of a list route. With `all`, every page, so a sort or a filter covers the whole list. */
function usePages<T>(route: string, params: Record<string, string | number | undefined>, failed: Failed, all = false) {
  const [rows, setRows] = useState<Rows<T>>({ state: "loading" });
  const key = JSON.stringify(params);
  const load = useCallback(
    (after?: string) => {
      let live = true;
      const gathered: T[] = [];
      const step = (cursor?: string): void => {
        get<Page<T>>(route, { ...(JSON.parse(key) as Record<string, string | number | undefined>), limit: 100, after: cursor })
          .then((page) => {
            if (!live) return;
            gathered.push(...page.items);
            if (all && page.next) return step(page.next);
            setRows((was) => ({ state: "ready", items: after && was.state === "ready" ? [...was.items, ...gathered] : gathered, next: page.next }));
          })
          .catch((error: unknown) => live && failed(error, () => setRows({ state: "failed" })));
      };
      step(after);
      return () => {
        live = false;
      };
    },
    [route, key, failed, all],
  );
  useEffect(() => load(), [load]);
  return { rows, more: rows.state === "ready" && rows.next && !all ? () => load(rows.next!) : null };
}

type Sorted = { key: SortKey; up: boolean } | null;
type Tools = { sorted: Sorted; notYet: boolean; onSort: (sort: string | null) => void; onNotYet: (on: boolean) => void };

function View({ view, hidden, onOpen, failed, ...tools }: { view: ViewId; /** Facts that show nowhere because of what is held. */ hidden: number; onOpen: OnOpen; failed: Failed } & Tools) {
  if (view === "skills") return <Skills onOpen={onOpen} failed={failed} {...tools} />;
  if (view === "roles") return <Facts kind="role" label="Roles" onOpen={onOpen} failed={failed} {...tools} />;
  if (view === "employers") return <Facts kind="employer" label="Employers" onOpen={onOpen} failed={failed} {...tools} />;
  if (view === "projects") return <Facts kind="project" label="Projects" onOpen={onOpen} failed={failed} {...tools} />;
  if (view === "certificates") return <Facts kind="certification" label="Certificates" onOpen={onOpen} failed={failed} {...tools} />;
  if (view === "other") return <Facts kind={OTHER_KINDS.join(",")} label="Other facts" showKind onOpen={onOpen} failed={failed} {...tools} />;
  // Every fact of every kind: what Home's count of facts counts, so its tile opens here (PANT-4401).
  if (view === "facts") return <Facts label="All facts" showKind onOpen={onOpen} failed={failed} {...tools} />;
  if (view === "evidence") return <Evidence held={false} onOpen={onOpen} failed={failed} />;
  if (view === "recordings") return <Recordings held={undefined} failed={failed} />;
  return (
    <>
      {hidden > 0 && (
        <p>
          <strong>
            {hidden.toLocaleString("en")} {hidden === 1 ? "fact is" : "facts are"} not shown because of what is held.
          </strong>{" "}
          They show again once it is let go. Held papers are listed in <a href="#/add">Add</a>.
        </p>
      )}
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
  fact.withdrawn || fact.answer === "withdrawn" ? "Withdrawn" : fact.confirmed ? "Yes" : fact.answer === "denied by the owner" ? "Denied by you" : fact.saidByGigradar ? "GigRadar says you confirmed this" : "Not yet";

const lastUsed = (fact: FactRow): string => {
  if (fact.fresh.score === null) return "Not on file";
  const when = fact.lastPracticedAt ?? fact.validTo ?? "";
  return `${when}${fact.fresh.rusty ? ", rusty" : ""}`;
};

/** The proof, and beside it the word when sources disagree: prove() then answers "disputed", whatever the proof. */
const ProofCell = ({ fact }: { fact: FactRow }) => (
  <td data-label="Proof">
    {PROOF_WORDS[fact.proof] ?? upper(fact.proofMeans)}
    {fact.answer === "disputed" && (
      <>
        {" "}
        <Mark tone="ask">Disputed</Mark>
      </>
    )}
    {/* Only where there is one: a column of "None on file" would say nothing. */}
    {fact.certificates?.map((c) => <p key={c.link}>{c.name} · Giver: {c.issuer ?? "Not on file"} · Earned {c.validFrom ?? "date not on file"} · {c.validTo ? `ran out in ${c.validTo}` : "Expiry not on file"}</p>)}
  </td>
);

/** The kinds that may be work, outside work or both. */
const LIVED = new Set(["skill", "concept", "methodology", "project"]);

const NameCell = ({ fact, onOpen }: { fact: FactRow; onOpen: OnOpen }) => (
  <th scope="row">
    <button type="button" className="cell-button mo-press" onClick={(e) => onOpen(fact.link, e.currentTarget)}>
      {fact.name}
    </button>
    {LIVED.has(fact.kind) && fact.lifeWords && <p className="soft">{fact.lifeWords}{fact.years != null ? ` ${fact.years} ${fact.years === 1 ? "year" : "years"}.` : ""}{fact.practiceWords ? ` ${fact.practiceWords}` : ""}</p>}
  </th>
);

const LEVEL_ORDER: readonly Level[] = ["entry", "intermediate", "advanced", "expert"];
const YES_ORDER: Record<string, number> = { Withdrawn: 0, "Denied by you": 1, "Not yet": 2, "GigRadar says you confirmed this": 2, Yes: 3 };
/** What a column sorts by. Null is not on file: it goes last whichever way the sort runs, never counted as least. */
const SORTS = {
  level: (fact: FactRow) => (fact.level ? LEVEL_ORDER.indexOf(fact.level as Level) : null),
  proof: (fact: FactRow) => fact.proof,
  used: (fact: FactRow) => (fact.fresh.score === null ? null : (fact.lastPracticedAt ?? fact.validTo ?? null)),
  yes: (fact: FactRow) => YES_ORDER[yesOf(fact)] ?? null,
} satisfies Record<string, (fact: FactRow) => number | string | null>;
type SortKey = keyof typeof SORTS;

/** "level" runs up, "-level" runs down. Anything else is no sort. */
function sortOf(sort: string | null): Sorted {
  const key = sort?.replace(/^-/, "");
  return key && Object.hasOwn(SORTS, key) ? { key: key as SortKey, up: !sort!.startsWith("-") } : null;
}

function arrange(items: FactRow[], sorted: Sorted, notYet: boolean): FactRow[] {
  const shown = notYet ? items.filter((fact) => !fact.confirmed && !fact.withdrawn && fact.answer !== "withdrawn" && fact.answer !== "denied by the owner") : items;
  if (!sorted) return [...shown].sort((a, b) => a.name.localeCompare(b.name));
  const by = SORTS[sorted.key];
  return [...shown].sort((a, b) => {
    const x = by(a);
    const y = by(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const order = x < y ? -1 : x > y ? 1 : 0;
    return order === 0 ? a.name.localeCompare(b.name) : sorted.up ? order : -order;
  });
}

/** A column head that sorts. The first press puts the most first; the next turns it round. */
function SortHead({ id, label, sorted, onSort }: { id: SortKey; label: string } & Pick<Tools, "sorted" | "onSort">) {
  const here = sorted?.key === id ? sorted : null;
  return (
    <th scope="col" aria-sort={here ? (here.up ? "ascending" : "descending") : undefined}>
      <button type="button" className="sort-button mo-press" onClick={() => onSort(here && !here.up ? id : `-${id}`)}>
        {label}
        {here && <span aria-hidden="true">{here.up ? " ↑" : " ↓"}</span>}
      </button>
    </th>
  );
}

const NotYet = ({ notYet, onNotYet }: Pick<Tools, "notYet" | "onNotYet">) => (
  <div className="table-tools">
    <button type="button" className="tab mo-press" aria-pressed={notYet} onClick={() => onNotYet(!notYet)}>
      Only not yet
    </button>
  </div>
);

/** The facts of one kind, or of every kind, every page of them once a sort or the filter is on. */
function useFacts(kind: string | undefined, { sorted, notYet }: Pick<Tools, "sorted" | "notYet">, failed: Failed) {
  const { rows, more } = usePages<FactRow>("/api/facts", { kind }, failed, sorted !== null || notYet);
  return { rows, more, arranged: (items: FactRow[]) => arrange(items, sorted, notYet) };
}

const noneWaits = <p>Nothing here waits for your yes.</p>;

function Skills({ onOpen, failed, ...tools }: { onOpen: OnOpen; failed: Failed } & Tools) {
  const { rows, more, arranged } = useFacts("skill", tools, failed);
  return (
    <Loading rows={rows} more={more}>
      {(items) =>
        items.length === 0 ? (
          <p>No skill is on file yet. That does not mean there are none.</p>
        ) : (
          <>
            <NotYet {...tools} />
            {arranged(items).length === 0 ? (
              noneWaits
            ) : (
              <div className="table-wrap">
                <table className="table" aria-label="Skills">
                  <thead>
                    <tr>
                      <th scope="col">Skill</th>
                      <SortHead id="level" label="Level" {...tools} />
                      <SortHead id="proof" label="Proof" {...tools} />
                      <SortHead id="used" label="Last used" {...tools} />
                      <SortHead id="yes" label="Your yes" {...tools} />
                    </tr>
                  </thead>
                  <tbody>
                    {arranged(items).map((fact) => (
                      <tr key={fact.link}>
                        <NameCell fact={fact} onOpen={onOpen} />
                        <td data-label="Level">{fact.level ? upper(fact.level) : fact.levelNotConfirmed ? `${upper(fact.levelNotConfirmed)}, not confirmed` : "Not set"}</td>
                        <ProofCell fact={fact} />
                        <td data-label="Last used">{lastUsed(fact)}</td>
                        <td data-label="Your yes">{yesOf(fact)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )
      }
    </Loading>
  );
}

const span = (fact: FactRow): string => fact.kind === "certification" ? `Earned ${fact.validFrom ?? "date not on file"}; expiry ${fact.validTo ?? "not on file"}` : (fact.validFrom || fact.validTo || fact.end === "ongoing" ? `${fact.validFrom ?? "?"} – ${fact.validTo ?? (fact.end === "ongoing" ? "still going" : "end not on file")}` : "Not on file");

function Facts({ kind, label, showKind = false, onOpen, failed, ...tools }: { kind?: string; label: string; showKind?: boolean; onOpen: OnOpen; failed: Failed } & Tools) {
  const { rows, more, arranged } = useFacts(kind, tools, failed);
  return (
    <Loading rows={rows} more={more}>
      {(items) =>
        items.length === 0 ? (
          <p>Nothing of this kind is on file yet. That does not mean there is none.</p>
        ) : (
          <>
            <NotYet {...tools} />
            {arranged(items).length === 0 ? (
              noneWaits
            ) : (
              <div className="table-wrap">
                <table className="table" aria-label={label}>
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      {showKind && <th scope="col">Kind</th>}
                      {kind === "certification" && <><th scope="col">Giver</th><th scope="col">Number</th></>}
                      <th scope="col">When</th>
                      <SortHead id="proof" label="Proof" {...tools} />
                      <SortHead id="yes" label="Your yes" {...tools} />
                    </tr>
                  </thead>
                  <tbody>
                    {arranged(items).map((fact) => (
                      <tr key={fact.link}>
                        <NameCell fact={fact} onOpen={onOpen} />
                        {showKind && <td data-label="Kind">{kindWords(fact.kind)}</td>}
                        {kind === "certification" && <><td data-label="Giver">{fact.certificate?.issuer ?? "Not on file"}</td><td data-label="Number">{fact.certificate?.credentialId ?? "Not on file"}</td></>}
                        <td data-label="When">{span(fact)}</td>
                        <ProofCell fact={fact} />
                        <td data-label="Your yes">{yesOf(fact)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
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
                            {[day(row.date), heldSays(row.held), notShown(row.hiddenFacts)].filter(Boolean).join(" · ")}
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
