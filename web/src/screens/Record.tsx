// Everything on file: Jobs, Projects, Technologies, Certificates, every other kind of fact,
// evidence, recordings and what is held, with search and the opened page (Brief G, rt-82).
// Read only: nothing here changes the twin. Unknown is "Not on file", never "no".
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { ApiError, get, type EvidenceRow, type FactRow, type Found, type Level, type Opened as Linked, type Page as PageData, type RecordingRow, type Status } from "../api.ts";
import { getOpened, type Opened } from "../api/opened.ts";
import { getStatus, whyNotOpen } from "../parts/cannot-open.ts";
import { expiryWords, formatDates, formatShortDate, spansSaid } from "../parts/dates.ts";
import { Mark, MarkKey, Shape, SureMark, YourYes } from "../parts/Marks.tsx";
import { either, missing, paperSeen } from "../parts/missing.ts";
import { Page, type PageLoadState } from "../parts/Page.tsx";
import { notShown } from "../parts/RecordingHold.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { State } from "../parts/State.tsx";
import { Tabs } from "../parts/Tabs.tsx";
import { type SureState } from "../parts/states.ts";
import { day, heldSays } from "../parts/Turns.tsx";
import { recordHref, recordingHref, type RecordState } from "../route.ts";

const VIEWS = [
  { id: "jobs", label: "Jobs" },
  { id: "projects", label: "Projects" },
  { id: "technologies", label: "Technologies" },
  { id: "certificates", label: "Certificates" },
  { id: "other", label: "Other" },
  { id: "facts", label: "All facts" },
  { id: "evidence", label: "Evidence" },
  { id: "recordings", label: "Recordings" },
  { id: "held", label: "Held" },
] as const;
type ViewId = (typeof VIEWS)[number]["id"];

const VIEW_ALIASES: Record<string, ViewId> = {
  roles: "jobs",
  employers: "jobs",
  skills: "technologies",
};

/** Every kind of fact the graph holds without a tab of its own (concept & methodology now live in Technologies). */
const OTHER_KINDS = ["client", "domain", "deployment", "outcome", "education", "coursework", "milestone"] as const;
const TECH_KINDS = "skill,concept,methodology";

/** The tab that lists a fact of this kind. */
const viewFor = (kind: string): ViewId =>
  kind === "role" || kind === "employer" ? "jobs" : kind === "project" ? "projects" : TECH_KINDS.split(",").includes(kind) ? "technologies" : kind === "certification" ? "certificates" : "other";
const KIND_WORDS: Record<string, string> = { methodology: "Way of working", certification: "Certificate" };

const KINDS = [
  { value: "", label: "Everything" },
  { value: "fact", label: "Facts" },
  { value: "evidence", label: "Evidence" },
  { value: "recording", label: "Recordings" },
] as const;

type OnlyFilter = "not-yet" | "taken-in" | "one-source";
const ONLY_FILTERS: ReadonlyArray<{ id: OnlyFilter; label: string }> = [
  { id: "not-yet", label: "Only not yet" },
  { id: "taken-in", label: "Only taken in automatically" },
  { id: "one-source", label: "One source so far" },
];
const ONLY_ORDER: readonly OnlyFilter[] = ["not-yet", "taken-in", "one-source"];

type Twin = { state: "loading" } | { state: "none" } | { state: "newer" } | { state: "failed"; why: string } | { state: "ready"; twin: Status };
type Searched = { q: string; found: Found } | { q: string; failed: true } | null;
type OnOpen = (link: string, button: HTMLElement) => void;
type OpenedEntry = { id: number; link: string; name: string; fact?: FactRow };

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const kindWords = (kind: string): string => KIND_WORDS[kind] ?? upper(kind);
const PROOF_WORDS: Record<FactRow["proof"], string> = { 0: "Only mentioned", 1: "On a profile or in a document", 2: "You said it", 3: "Something to show" };

const factIdOf = (link: string): number | null => {
  const m = /^sosia:fact\/(\d+)$/.exec(link);
  return m ? Number(m[1]) : null;
};

const viewOf = (asked: string | null | undefined): ViewId => {
  if (!asked) return "jobs";
  if (Object.hasOwn(VIEW_ALIASES, asked)) return VIEW_ALIASES[asked]!;
  return VIEWS.find((item) => item.id === asked)?.id ?? "jobs";
};

function parseOnly(raw: string | null | undefined): OnlyFilter[] {
  if (!raw) return [];
  const parts = new Set(raw.split(",").map((s) => s.trim()));
  return ONLY_ORDER.filter((id) => parts.has(id));
}

function formatOnly(filters: OnlyFilter[]): string | null {
  const ordered = ONLY_ORDER.filter((id) => filters.includes(id));
  return ordered.length ? ordered.join(",") : null;
}

export const spanWords = (fact: FactRow, from: string | null | undefined, to: string | null | undefined, lasts = true): string =>
  formatDates(from ?? null, to ?? null, lasts, missing(fact.presence?.end, "end")) ?? missing(either(fact.presence?.start, fact.presence?.end), "cell") ?? "";

/** A job's or a project's years: `to` is "going" when the source says it is. */
export const yearsOf = (fact: FactRow): string =>
  spanWords(fact, fact.from ?? fact.validFrom, fact.to ?? (fact.end === "ongoing" ? "going" : fact.validTo));

/** What is said of a span of use with no end: held work may say it. */
const useEnding = (fact: FactRow): string | null => missing(fact.presence && (fact.presence.used === "not_shown" ? "not_shown" : "none"), "end");

/** The spans of use as they are. More than three: the first, the last and how many more; the page has them all. */
export function formatTechYears(fact: FactRow): string {
  if (!fact.useSpans || fact.useSpans.length === 0) return yearsOf(fact);
  const said = spansSaid(fact.useSpans, useEnding(fact));
  return said.length > 3 ? `${said[0]}; ${said.at(-1)} and ${said.length - 2} more` : said.join("; ");
}

const counted = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** What a cell names, and how many more wait for the owner's yes: "Go, 3 waiting", and alone "3 waiting". */
const andWaiting = (named: string, waiting: number): string => (waiting ? [named, `${waiting.toLocaleString("en")} waiting`].filter(Boolean).join(", ") : named);

/** What stands under "Projects" on a job: its projects, or its clients where no project is on file. */
export const jobWork = (fact: FactRow): string => {
  const named = fact.projects ? counted(fact.projects, "project") : fact.clients ? counted(fact.clients, "client") : "";
  // Only a technology or a client can be waiting for its tie (src/row-waiting.ts): no project is.
  const waiting = fact.projects ? 0 : (fact.waiting?.client ?? 0);
  return andWaiting(named, waiting) || (missing(either(fact.presence?.project, fact.presence?.client), "cell") ?? "");
};

/** The first names and how many more, with the whole number said to a screen reader. */
export function TechList({ fact }: { fact: FactRow }) {
  const list = fact.technologyList;
  const waiting = fact.waiting?.technology ?? 0;
  if (!list || list.names.length === 0) return <>{andWaiting("", waiting) || missing(fact.presence?.technology, "cell")}</>;
  return (
    <>
      {list.names.map((name, i) => (
        <Fragment key={i}>
          {i > 0 && ", "}
          {name}
          {list.kinds?.[i] && <span className="soft"> ({list.kinds[i]})</span>}
        </Fragment>
      ))}
      {list.more > 0 && <span aria-hidden="true"> +{list.more}</span>}
      {list.more > 0 && <span className="visually-hidden">, {counted(fact.technologies ?? 0, "technology", "technologies")}</span>}
      {waiting > 0 && andWaiting(", ", waiting).slice(1)}
    </>
  );
}

export function formatWhere(fact: FactRow): string {
  const where = fact.where;
  const waiting = fact.waiting?.used ?? 0;
  if (!where || where.names.length === 0) return andWaiting("", waiting) || (missing(fact.presence?.used, "cell") ?? "");
  const head = where.names.join(", ");
  return andWaiting(where.more > 0 ? `${head} and ${where.more} more` : head, waiting);
}

export function formatForWhom(fact: FactRow): string {
  const list = fact.forWhom ?? fact.employers;
  const waiting = fact.waiting?.client ?? 0;
  return andWaiting(list.join(", "), waiting) || (missing(either(fact.presence?.client, fact.presence?.employer), "cell") ?? "");
}

export function jobPrimary(fact: FactRow): { main: string; sub: string | null } {
  if (fact.kind === "role" && fact.employers.length > 0) {
    return { main: fact.employers.join(", "), sub: fact.name };
  }
  return { main: fact.name, sub: null };
}

function sureStateOf(fact: FactRow): SureState | null {
  if (fact.withdrawn || fact.answer === "withdrawn") return null;
  if (fact.confirmed || fact.state === "yes") return "yes";
  if (fact.answer === "denied by the owner" || fact.state === "denied") return "youno";
  if (fact.saidByGigradar) return null;
  if (fact.state === "taken_in" || fact.takenIn) return "auto";
  if (fact.state === "gigradar") return null;
  return "waiting";
}

const SAID_BY_GIGRADAR = "GigRadar says you confirmed this";
const FROM_GIGRADAR = "From GigRadar, not confirmed by you";

const yesTextOf = (fact: FactRow): string => {
  if (fact.withdrawn || fact.answer === "withdrawn") return "Withdrawn";
  if (fact.confirmed || fact.state === "yes") return "Yes";
  if (fact.answer === "denied by the owner" || fact.state === "denied") return "Denied by you";
  if (fact.saidByGigradar) return SAID_BY_GIGRADAR;
  if (fact.state === "taken_in" || fact.takenIn) return "Not yet Taken in";
  if (fact.state === "gigradar") return FROM_GIGRADAR;
  return "Not yet";
};

function YourYesCell({ fact }: { fact: FactRow }) {
  if (fact.withdrawn || fact.answer === "withdrawn") return <span className="rec-yes-cell soft">Withdrawn</span>;
  if (fact.confirmed || fact.state === "yes") return <span className="rec-yes-cell"><SureMark state="yes" /></span>;
  if (fact.answer === "denied by the owner" || fact.state === "denied") return <span className="rec-yes-cell">Denied by you</span>;
  // Only GigRadar's own record of a yes is said as one (`saidByGigradar`); its state alone says where the piece came from.
  if (fact.saidByGigradar) return <span className="rec-yes-cell">{SAID_BY_GIGRADAR}</span>;
  if (fact.state === "taken_in" || fact.takenIn) {
    return (
      <span className="rec-yes-cell">
        <YourYes piece={{ state: "auto" }} />
      </span>
    );
  }
  if (fact.state === "gigradar") return <span className="rec-yes-cell soft">{FROM_GIGRADAR}</span>;
  return (
    <span className="rec-yes-cell">
      <SureMark state="waiting" />
    </span>
  );
}

export /** Only where it is on file: the years of use beside it say the rest. */
const lastUsed = (fact: FactRow): string => {
  if (fact.fresh.score === null) return "";
  const when = fact.lastPracticedAt ?? fact.validTo ?? "";
  return `${formatShortDate(when)}${fact.fresh.rusty ? ", rusty" : ""}`;
};

export const certLine = (c: NonNullable<FactRow["certificates"]>[number]): string =>
  `${c.name} · Giver: ${c.issuer ?? missing("none", "cell")} · ${c.validFrom ? `Earned ${formatShortDate(c.validFrom)}` : upper(missing(c.datesHeld ? "not_shown" : "none", "earned")!)} · ${c.validTo ? expiryWords(c.validTo).replace(/^(ran|runs) out /, "$1 out in ") : upper(missing(c.datesHeld ? "not_shown" : "none", "expiry")!)}`;

/** Skill metadata kept on the opened page once Level, Proof and Last used leave the Technologies table (rt-82). */
export function SkillMeta({ fact }: { fact: FactRow }) {
  return (
    <div className="rec-skill-meta">
      {fact.level && (
        <>
          <span>Level: {upper(fact.level)}</span>
          {" · "}
        </>
      )}
      {!fact.level && fact.levelNotConfirmed && (
        <>
          <span>Level: {upper(fact.levelNotConfirmed)}, not confirmed</span>
          {" · "}
        </>
      )}
      <span>
        Proof: {PROOF_WORDS[fact.proof] ?? upper(fact.proofMeans)}
        {fact.answer === "disputed" && (
          <>
            {" "}
            <Mark tone="ask">Disputed</Mark>
          </>
        )}
      </span>
      {lastUsed(fact) && (
        <>
          {" · "}
          <span>Last used: {lastUsed(fact)}</span>
        </>
      )}
      {fact.certificates && fact.certificates.length > 0 && (
        <ul className="rec-skill-certs">
          {fact.certificates.map((c) => (
            <li key={c.link}>
              {certLine(c)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const PHONE = "(max-width: 760px)";

/** On a phone the Search button stands beside the field, so it comes before "Only" in the page too. */
function usePhone(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia?.(PHONE).matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.(PHONE);
    if (!query) return;
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phone;
}

/** Tracks layout mode so exactly one Page renders at a time: split (>=1280 & >50rem), inline (1100-1279 & >50rem), or blocks (<1100 or <=50rem). */
function useRecordLayout(rootRef: React.RefObject<HTMLDivElement | null>, ready: boolean): "split" | "inline" | "blocks" {
  const measure = useCallback((): "split" | "inline" | "blocks" => {
    if (typeof window === "undefined") return "split";
    const measured = rootRef.current?.clientWidth ?? 0;
    // Without a layout engine (e.g. happy-dom unit tests), clientWidth is 0; default to desktop split/table.
    if (measured === 0) return "split";
    const vw = window.innerWidth;
    const rootFont = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    if (vw < 1100 || measured <= 50 * rootFont) return "blocks";
    if (vw >= 1280) return "split";
    return "inline";
  }, [rootRef]);

  const [mode, setMode] = useState<"split" | "inline" | "blocks">(() => measure());

  useLayoutEffect(() => {
    if (!ready) return;
    const update = () => setMode(measure());
    update();
    window.addEventListener("resize", update);
    const ro = typeof ResizeObserver !== "undefined" && rootRef.current ? new ResizeObserver(update) : null;
    if (ro && rootRef.current) ro.observe(rootRef.current);
    const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(update) : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] });
    return () => {
      window.removeEventListener("resize", update);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [measure, rootRef, ready]);

  return mode;
}

export function Record({
  open: asked,
  view: askedView = null,
  sort: askedSort = null,
  only: askedOnly = null,
  onSessionEnded,
}: { open: string | null; onSessionEnded: () => void } & Partial<RecordState>) {
  const [twin, setTwin] = useState<Twin>({ state: "loading" });
  const [shown, setShown] = useState<RecordState>({ view: askedView, sort: askedSort, only: askedOnly });
  useEffect(() => setShown({ view: askedView, sort: askedSort, only: askedOnly }), [askedView, askedSort, askedOnly]);

  // Redirect legacy view aliases (view=roles, view=employers -> view=jobs; view=skills -> view=technologies) in place.
  useEffect(() => {
    if (askedView && Object.hasOwn(VIEW_ALIASES, askedView)) {
      const canonical = VIEW_ALIASES[askedView]!;
      const next: RecordState = { view: canonical, sort: askedSort, only: askedOnly };
      setShown(next);
      history.replaceState(null, "", recordHref(next));
    }
  }, [askedView, askedSort, askedOnly]);

  // A link to one fact names no tab: show the one that lists it, so its row stands beside its source.
  useEffect(() => {
    if (askedView || !asked?.startsWith("sosia:fact/")) return;
    let live = true;
    get<Linked>("/api/open", { link: asked })
      .then(({ fact }) => {
        if (live && fact) setShown((now) => (now.view ? now : { ...now, view: viewFor(fact.node.kind) }));
      })
      // The source panel asks for the same link and says what went wrong.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [asked, askedView]);

  const show = (next: RecordState) => {
    setShown(next);
    history.replaceState(null, "", recordHref(next));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };
  const { sort, only } = shown;
  const view = viewOf(shown.view);
  const sorted = sortOf(sort);
  const onlyFilters = useMemo(() => parseOnly(only), [only]);
  const [openSource, setOpenSource] = useState<string | null>(asked);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState<{ q: string; kind: string | undefined } | null>(null);
  const [searched, setSearched] = useState<Searched>(null);
  const opener = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const layout = useRecordLayout(rootRef, twin.state === "ready");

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
      .then(({ twin: t }) => live && setTwin(t ? { state: "ready", twin: t } : { state: "none" }))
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
    setOpenSource(asked);
  }, [asked]);

  const onOpenSource: OnOpen = useCallback((link, button) => {
    opener.current = button;
    setOpenSource(link);
  }, []);

  const closeSource = useCallback(() => {
    setOpenSource(null);
    if (location.hash.startsWith("#/record?") && location.hash.includes("open=")) {
      history.replaceState(null, "", recordHref(shown));
    }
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

  const toggleFilter = (id: OnlyFilter) => {
    const has = onlyFilters.includes(id);
    const next = has ? onlyFilters.filter((x) => x !== id) : [...onlyFilters, id];
    show({ ...shown, only: formatOnly(next) });
  };

  const clearFilters = () => show({ ...shown, only: null });

  const mirror = twin.state === "ready" && twin.twin.mode === "mirror";
  const phone = usePhone();
  const kindChoice = (
    <span key="kind" className="find-kind">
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
  );
  const submit = (
    <button key="submit" type="submit" className="btn mo-press">
      Search
    </button>
  );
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
        <div ref={rootRef} className="record rec-root mo-appear">
          {mirror && (
            <div className="rec-copy" role="note" aria-label="Copy of GigRadar">
              This twin is a copy of what GigRadar holds. You can read everything here; to answer or change it, make the twin your own.{" "}
              <a className="lk" href="#/settings">
                Make it my own
              </a>
            </div>
          )}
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
              {phone ? [submit, kindChoice] : [kindChoice, submit]}
            </div>
          </form>
          {query ? (
            searched ? <Results searched={searched} onOpen={onOpenSource} onClear={() => setQuery(null)} /> : <p role="status">Searching…</p>
          ) : (
            <>
              <Tabs label="Show" tabs={VIEWS} on={view} onPick={(id) => show({ view: id === "jobs" ? null : id, sort: null, only: null })} />
              <div>
                <View
                  key={`${view}-${revision}`}
                  view={view}
                  hidden={(twin.state === "ready" && twin.twin.hiddenFacts) || 0}
                  sorted={sorted}
                  only={onlyFilters}
                  mirror={mirror}
                  layout={layout}
                  sourceOpen={openSource !== null}
                  onSort={(next) => show({ ...shown, sort: next })}
                  onToggleOnly={toggleFilter}
                  onClearOnly={clearFilters}
                  onOpenSource={onOpenSource}
                  failed={failed}
                />
              </div>
            </>
          )}
          <p className="soft footnote rec-foot">“Not on file” does not mean no. It means nothing in the twin says it yet.</p>
        </div>
      )}
      {openSource && <SourcePanel link={openSource} onForgotten={refresh} onChanged={refresh} mirror={mirror} onClose={closeSource} onSessionEnded={onSessionEnded} />}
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
      <div className="rec-err" role="alert">
        <div className="rec-err-head">Could not search</div>
        <p>Sosia could not search just now. Nothing was changed.</p>
        {clear}
      </div>
    );
  const { hits, meaning } = searched.found;
  if (hits.length === 0)
    return (
      <>
        <State kind="nothing_found" what={searched.q} />
        <div className="rec-acts">{clear}</div>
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
      <div className="rec-acts">{clear}</div>
    </section>
  );
}

type Rows<T> = { state: "loading" } | { state: "failed" } | { state: "ready"; items: T[]; next: string | null };
type Failed = (error: unknown, fallback: () => void) => void;

/** One page of 50 after another (rt-82). With `all`, every page, so a client sort covers the whole list. */
function usePages<T>(route: string, params: Record<string, string | number | undefined>, failed: Failed, all = false) {
  const [rows, setRows] = useState<Rows<T>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify(params);
  const load = useCallback(
    (after?: string, quiet = false) => {
      let live = true;
      if (!after && !quiet) setRows({ state: "loading" });
      const gathered: T[] = [];
      const step = (cursor?: string): void => {
        get<PageData<T>>(route, { ...(JSON.parse(key) as Record<string, string | number | undefined>), limit: 50, after: cursor })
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
  useEffect(() => load(), [load, attempt]);
  const retry = useCallback(() => setAttempt((v) => v + 1), []);
  /** Reads the first page again and keeps the list on screen meanwhile. */
  const refresh = useCallback(() => void load(undefined, true), [load]);
  return { rows, retry, refresh, more: rows.state === "ready" && rows.next && !all ? () => load(rows.next!) : null };
}

type Sorted = { key: SortKey; up: boolean } | null;
type Tools = {
  sorted: Sorted;
  only: OnlyFilter[];
  mirror: boolean;
  layout: "split" | "inline" | "blocks";
  sourceOpen: boolean;
  onSort: (sort: string | null) => void;
  onToggleOnly: (id: OnlyFilter) => void;
  onClearOnly: () => void;
};

function View({ view, hidden, onOpenSource, failed, ...tools }: { view: ViewId; /** Facts that show nowhere because of what is held. */ hidden: number; onOpenSource: OnOpen; failed: Failed } & Tools) {
  if (view === "jobs") return <CareerTab tab="jobs" onOpenSource={onOpenSource} failed={failed} {...tools} />;
  if (view === "projects") return <CareerTab tab="projects" onOpenSource={onOpenSource} failed={failed} {...tools} />;
  if (view === "technologies") return <CareerTab tab="technologies" onOpenSource={onOpenSource} failed={failed} {...tools} />;
  if (view === "certificates") return <CareerTab tab="certificates" onOpenSource={onOpenSource} failed={failed} {...tools} />;
  if (view === "other") return <Facts kind={OTHER_KINDS.join(",")} label="Other facts" showKind onOpen={onOpenSource} failed={failed} {...tools} />;
  if (view === "facts") return <Facts label="All facts" showKind onOpen={onOpenSource} failed={failed} {...tools} />;
  if (view === "evidence") return <Evidence held={false} onOpen={onOpenSource} failed={failed} />;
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
      <Evidence held onOpen={onOpenSource} failed={failed} />
    </>
  );
}

function ErrorBox({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="rec-err mo-appear" role="alert">
      <div className="rec-err-head">
        <Shape tone="no" />
        <span>Could not be read</span>
      </div>
      <p>Sosia could not read this just now. Nothing was changed.</p>
      <button type="button" className="btn mo-press" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

function Loading<T>({
  rows,
  more,
  retry,
  onMore,
  children,
}: {
  rows: Rows<T>;
  more: (() => void) | null;
  retry: () => void;
  onMore?: () => void;
  children: (items: T[]) => React.ReactNode;
}) {
  // Where the caller does not say otherwise, the focus goes to the first row that "Show more" added.
  const box = useRef<HTMLDivElement>(null);
  const before = useRef<number | null>(null);
  const rowsIn = () => box.current?.querySelectorAll<HTMLElement>(":is(tbody th > button, ul.found > li > :is(button, a))") ?? [];
  useLayoutEffect(() => {
    const at = before.current;
    const all = at === null ? [] : rowsIn();
    if (at === null || all.length <= at) return;
    before.current = null;
    all[at]!.focus();
  });
  if (rows.state === "loading") return <p role="status">Opening…</p>;
  if (rows.state === "failed") return <ErrorBox onRetry={retry} />;
  return (
    <div ref={box}>
      {children(rows.items)}
      {more && (
        <div className="rec-more-bar">
          <button
            type="button"
            className="btn mo-press"
            onClick={() => {
              if (onMore) onMore();
              else before.current = rowsIn().length;
              more();
            }}
          >
            Show more
          </button>
        </div>
      )}
    </div>
  );
}

/** The Proof cell, kept for Certificates, Other and All facts. */
const ProofCell = ({ fact }: { fact: FactRow }) => (
  <td data-label="Proof">
    {PROOF_WORDS[fact.proof] ?? upper(fact.proofMeans)}
    {fact.answer === "disputed" && (
      <>
        {" "}
        <Mark tone="ask">Disputed</Mark>
      </>
    )}
    {fact.certificates?.map((c) => (
      <p key={c.link}>
        {certLine(c)}
      </p>
    ))}
  </td>
);

const LASTING = new Set(["role", "employer", "project", "client"]);
const LIVED = new Set(["skill", "concept", "methodology", "project"]);

const NameCell = ({ fact, onOpen }: { fact: FactRow; onOpen: OnOpen }) => (
  <th scope="row">
    <button type="button" className="cell-button mo-press" onClick={(e) => onOpen(fact.link, e.currentTarget)}>
      {fact.name}
    </button>
    {LIVED.has(fact.kind) && fact.lifeWords && (
      <p className="soft">
        {fact.lifeWords}
        {fact.years != null ? ` ${fact.years} ${fact.years === 1 ? "year" : "years"}.` : ""}
        {fact.practiceWords ? ` ${fact.practiceWords}` : ""}
      </p>
    )}
  </th>
);

const LEVEL_ORDER: readonly Level[] = ["entry", "intermediate", "advanced", "expert"];
const YES_ORDER: Record<string, number> = {
  Withdrawn: 0,
  "Denied by you": 1,
  "Not yet": 2,
  "Not yet Taken in": 2,
  [SAID_BY_GIGRADAR]: 2,
  [FROM_GIGRADAR]: 2,
  Yes: 3,
};

/** What a column sorts by. Null is not on file: it goes last whichever way the sort runs, never counted as least. */
const SORTS = {
  level: (fact: FactRow) => (fact.level ? LEVEL_ORDER.indexOf(fact.level as Level) : null),
  proof: (fact: FactRow) => fact.proof,
  used: (fact: FactRow) => (fact.fresh.score === null ? null : (fact.lastPracticedAt ?? fact.validTo ?? null)),
  sources: (fact: FactRow) => fact.sources ?? null,
  yes: (fact: FactRow) => YES_ORDER[yesTextOf(fact)] ?? null,
} satisfies Record<string, (fact: FactRow) => number | string | null>;
type SortKey = keyof typeof SORTS;

function sortOf(sort: string | null): Sorted {
  const key = sort?.replace(/^-/, "");
  return key && Object.hasOwn(SORTS, key) ? { key: key as SortKey, up: !sort!.startsWith("-") } : null;
}

function arrange(items: FactRow[], sorted: Sorted): FactRow[] {
  if (!sorted) return items;
  const by = SORTS[sorted.key];
  return [...items].sort((a, b) => {
    const x = by(a);
    const y = by(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const order = x < y ? -1 : x > y ? 1 : 0;
    return order === 0 ? a.name.localeCompare(b.name) : sorted.up ? order : -order;
  });
}

function SortHead({ id, label, sorted, onSort, className }: { id: SortKey; label: string; className?: string } & Pick<Tools, "sorted" | "onSort">) {
  const here = sorted?.key === id ? sorted : null;
  return (
    <th scope="col" className={className} aria-sort={here ? (here.up ? "ascending" : "descending") : undefined}>
      <button type="button" className="sort-button mo-press" onClick={() => onSort(here && !here.up ? id : `-${id}`)}>
        {label}
        {here && <span aria-hidden="true">{here.up ? " ↑" : " ↓"}</span>}
      </button>
    </th>
  );
}

/** Extended filter bar (keeps NotYet name, adds Only taken in automatically & One source so far, plus optional extra control). */
function NotYet({
  label,
  only,
  onToggleOnly,
  onClearOnly,
  extra,
}: { label: string; extra?: React.ReactNode } & Pick<Tools, "only" | "onToggleOnly" | "onClearOnly">) {
  return (
    <div className="rec-filters" role="group" aria-label={`Filter ${label}`}>
      <span className="rec-filter-lab" aria-hidden="true">Filter</span>
      {ONLY_FILTERS.map((f) => (
        <button
          key={f.id}
          type="button"
          className="rec-filter mo-press"
          aria-pressed={only.includes(f.id)}
          onClick={() => onToggleOnly(f.id)}
        >
          {f.label}
        </button>
      ))}
      {only.length > 0 && (
        <button type="button" className="btn-link rec-clear" onClick={onClearOnly}>
          {only.length > 1 ? "Clear filters" : "Clear filter"}
        </button>
      )}
      {extra}
    </div>
  );
}

function EmptyTab({ noun, mirror }: { noun: string; mirror: boolean }) {
  return (
    <section className="rec-state" aria-label={`No ${noun}`}>
      <h2>No {noun} to show</h2>
      <p>No {noun} to show here. That does not mean there were none.</p>
      {!mirror && (
        <div className="rec-acts">
          <a className="btn mo-press" href="#/add">
            Add a paper
          </a>
          <a className="btn-link" href="#/talk">
            Tell your twin about it
          </a>
        </div>
      )}
    </section>
  );
}

function EmptyFilter({ noun, only, onClear }: { noun: string; only: OnlyFilter[]; onClear: () => void }) {
  const names = ONLY_FILTERS.filter((f) => only.includes(f.id)).map((f) => `“${f.label}”`);
  const joined = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
  return (
    <section className="rec-state" aria-label="Nothing matches this filter">
      <h2>Nothing matches {joined}</h2>
      <p>
        No {noun} match {joined}.
      </p>
      <div className="rec-acts">
        <button type="button" className="btn mo-press" onClick={onClear}>
          {only.length > 1 ? "Clear filters" : "Clear filter"}
        </button>
      </div>
    </section>
  );
}

type CareerTabKind = "jobs" | "projects" | "technologies" | "certificates";

const CAREER_META: Record<CareerTabKind, { title: string; noun: string; params: Record<string, string | undefined>; colCount: number }> = {
  jobs: { title: "Jobs", noun: "jobs", params: { group: "jobs" }, colCount: 6 },
  projects: { title: "Projects", noun: "projects", params: { kind: "project", order: "name" }, colCount: 6 },
  technologies: { title: "Technologies", noun: "technologies", params: { kind: TECH_KINDS, order: "name" }, colCount: 5 },
  certificates: { title: "Certificates", noun: "certificates", params: { kind: "certification", order: "name" }, colCount: 6 },
};

/** Who gave a certificate, or null when not on file. */
const giverOf = (fact: FactRow): string | null => fact.issuer ?? fact.certificate?.issuer ?? null;

/** A giver with this many certificates or more gets a group on the Certificates tab (rt-104). */
const GROUP_AT = 3;
const CLOSED_GIVERS = "sosia.record.closedGivers";

type GiverGroup = { key: string; giver: string; items: FactRow[] };

/** Certificates of a giver with three or more form a group, in the order the list has them; the rest stand alone. */
export function groupByGiver(items: readonly FactRow[]): { groups: GiverGroup[]; alone: FactRow[] } {
  const keyOf = (fact: FactRow) => giverOf(fact)?.trim().toLocaleLowerCase("en") || null;
  const counts = new Map<string, number>();
  for (const fact of items) {
    const key = keyOf(fact);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const groups = new Map<string, GiverGroup>();
  const alone: FactRow[] = [];
  for (const fact of items) {
    const key = keyOf(fact);
    if (!key || (counts.get(key) ?? 0) < GROUP_AT) {
      alone.push(fact);
      continue;
    }
    const group = groups.get(key) ?? { key, giver: giverOf(fact)!.trim(), items: [] };
    group.items.push(fact);
    groups.set(key, group);
  }
  return { groups: [...groups.values()], alone };
}

/** Groups start open. A closed one stays closed for the visit (this tab's sessionStorage). */
function useClosedGivers(): [ReadonlySet<string>, (key: string) => void] {
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => {
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(CLOSED_GIVERS) ?? "[]");
      return new Set(Array.isArray(saved) ? saved.filter((k): k is string => typeof k === "string") : []);
    } catch {
      return new Set();
    }
  });
  const toggle = useCallback((key: string) => {
    setClosed((before) => {
      const next = new Set(before);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        sessionStorage.setItem(CLOSED_GIVERS, JSON.stringify([...next]));
      } catch {
        // Without storage the group still opens and closes; it is only not kept.
      }
      return next;
    });
  }, []);
  return [closed, toggle];
}

/** "4 or 5", or "3, 4 or 5". */
const versionsSaid = (versions: readonly string[]) =>
  versions.length < 2 ? (versions[0] ?? "") : `${versions.slice(0, -1).join(", ")} or ${versions[versions.length - 1]}`;

/** The Version cell: the version in the name, "which one?" when the sources disagree, or not on file. */
function VersionWords({ fact, onAsk }: { fact: FactRow; onAsk: (el: HTMLElement) => void }) {
  if (fact.versions && fact.versions.length > 1) {
    return (
      <button type="button" className="lk rec-version-unsure mo-press" onClick={(e) => onAsk(e.currentTarget)}>
        Version {versionsSaid(fact.versions)}: which one?<span className="visually-hidden">, {fact.name}</span>
      </button>
    );
  }
  return <>{fact.version ? `Version ${fact.version}` : missing("none", "cell")}</>;
}

function GroupChevron() {
  return (
    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}

/** A group's head: the giver and how many certificates, read as "Ledgerline, 3 certificates". */
function GroupName({ group }: { group: GiverGroup }) {
  return (
    <>
      <span className="rec-group-left">
        <GroupChevron />
        <span className="rec-group-name">{group.giver}</span>
      </span>
      <span className="rec-group-count">
        <span className="visually-hidden">, </span>
        {group.items.length} certificates
      </span>
    </>
  );
}

/** A soft note under a certificate whose paper is not on file. A held paper is on file, so it gets none. */
function NoPaperNote({ fact }: { fact: FactRow }) {
  const seen = paperSeen(fact);
  if (seen !== "none") return null;
  return <span className="rec-no-paper-note">{missing(seen, "paper")}</span>;
}

function CareerTab({
  tab,
  onOpenSource,
  failed,
  sorted,
  only,
  mirror,
  layout,
  sourceOpen,
  onSort,
  onToggleOnly,
  onClearOnly,
}: { tab: CareerTabKind; onOpenSource: OnOpen; failed: Failed } & Tools) {
  const meta = CAREER_META[tab];
  const onlyParam = formatOnly(only) ?? undefined;
  const params = useMemo(() => ({ ...meta.params, ...(onlyParam ? { only: onlyParam } : {}) }), [meta.params, onlyParam]);
  const { rows, retry, refresh, more } = usePages<FactRow>("/api/facts", params, failed, sorted !== null);
  const [closedGivers, toggleGiver] = useClosedGivers();

  // Focus management for Show more (moves focus to row 51, i.e., first newly revealed row).
  const focusIndexRef = useRef<number | null>(null);
  const wideBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const blockBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  // Opened page stack for GET /api/opened/<id> (Brief E / Page.tsx).
  const [stack, setStack] = useState<OpenedEntry[]>([]);
  const [openedData, setOpenedData] = useState<Opened | null>(null);
  const [openedState, setOpenedState] = useState<PageLoadState>("ready");
  const [openedAttempt, setOpenedAttempt] = useState(0);
  const [focusBackLink, setFocusBackLink] = useState<string | null>(null);
  const openedOpenerLink = useRef<string | null>(null);
  const openedOpenerEl = useRef<HTMLElement | null>(null);

  const returnFocus = useRef(false);

  const currentOpen = stack.length > 0 ? stack[stack.length - 1]! : null;
  const rootOpen = stack.length > 0 ? stack[0]! : null;

  // Reset opened page when filters change and root item is no longer listed.
  useEffect(() => {
    if (rows.state === "ready" && rootOpen && !rows.items.some((r) => r.link === rootOpen.link)) {
      setStack([]);
    }
  }, [rows, rootOpen]);

  // Fetch /api/opened/<id> whenever top of stack changes.
  useEffect(() => {
    if (!currentOpen) {
      setOpenedData(null);
      return;
    }
    let live = true;
    setOpenedState("opening");
    getOpened(currentOpen.id)
      .then((data) => {
        if (!live) return;
        setOpenedData(data);
        setOpenedState("ready");
        if (!currentOpen.name && data.fact.name) {
          setStack((prev) =>
            prev.map((entry, idx) => (idx === prev.length - 1 && entry.id === currentOpen.id ? { ...entry, name: data.fact.name } : entry)),
          );
        }
      })
      .catch((error: unknown) => {
        if (!live) return;
        failed(error, () => setOpenedState("failed"));
      });
    return () => {
      live = false;
    };
  }, [currentOpen, openedAttempt, failed]);

  const items = useMemo(() => {
    if (rows.state !== "ready") return [];
    // The server gives the order. Only a column the owner picked is sorted here, and then every page is in.
    return sorted ? arrange(rows.items, sorted) : rows.items;
  }, [rows, sorted]);

  const byGiver = useMemo(() => (tab === "certificates" ? groupByGiver(items) : null), [tab, items]);

  // After Show more appends rows, focus the first newly revealed row button.
  useLayoutEffect(() => {
    const idx = focusIndexRef.current;
    if (idx === null || rows.state !== "ready" || items.length <= idx) return;
    focusIndexRef.current = null;
    const target = items[idx]!;
    const btn = layout === "blocks" ? blockBtnRefs.current.get(target.link) : wideBtnRefs.current.get(target.link);
    btn?.focus();
  }, [items, rows.state, layout]);

  const openRow = useCallback((fact: FactRow, el: HTMLElement) => {
    const id = factIdOf(fact.link);
    if (id === null) return;
    openedOpenerLink.current = fact.link;
    openedOpenerEl.current = el;
    setFocusBackLink(null);
    setStack([{ id, link: fact.link, name: fact.name, fact }]);
  }, []);

  const followLink = useCallback(
    (link: string) => {
      const id = factIdOf(link);
      if (id === null) return;
      const found = items.find((r) => r.link === link);
      setFocusBackLink(null);
      setStack((prev) => [...prev, { id, link, name: found?.name ?? "", fact: found }]);
    },
    [items],
  );

  const goBack = useCallback(() => {
    setStack((prev) => {
      if (prev.length <= 1) return prev;
      const popped = prev[prev.length - 1]!;
      setFocusBackLink(popped.link);
      return prev.slice(0, -1);
    });
  }, []);

  const closePage = useCallback(() => {
    setStack([]);
    setOpenedData(null);
    setFocusBackLink(null);
    returnFocus.current = true;
  }, []);

  // Once the page is gone and the whole list is back, the focus returns to the row it was opened from.
  useLayoutEffect(() => {
    if (stack.length > 0 || !returnFocus.current) return;
    returnFocus.current = false;
    const link = openedOpenerLink.current;
    const byLink = link ? (layout === "blocks" ? blockBtnRefs.current.get(link) : wideBtnRefs.current.get(link)) : null;
    if (byLink?.isConnected) byLink.focus();
    else if (openedOpenerEl.current?.isConnected) openedOpenerEl.current.focus();
  }, [stack, layout]);

  // Escape closes one layer when SourcePanel is not on top (Page handles its own open quote first).
  useEffect(() => {
    if (!currentOpen || sourceOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      if (stack.length > 1) goBack();
      else closePage();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [currentOpen, sourceOpen, stack.length, goBack, closePage]);

  const markStates = useMemo(() => {
    const seen: SureState[] = [];
    for (const item of items) {
      const st = sureStateOf(item);
      if (st && st !== "yes" && !seen.includes(st)) seen.push(st);
    }
    return seen;
  }, [items]);

  const renderPage = () => {
    if (!currentOpen) return null;
    const matchedFact = currentOpen.fact ?? items.find((r) => r.link === currentOpen.link);
    const isSkill = matchedFact && (matchedFact.kind === "skill" || matchedFact.kind === "concept" || matchedFact.kind === "methodology");
    const prevEntry = stack.length > 1 ? stack[stack.length - 2] : null;
    return (
      <Page
        opened={openedData}
        state={openedState}
        headTitle={currentOpen.name}
        subtitle={isSkill ? <SkillMeta fact={matchedFact} /> : undefined}
        onOpen={(link) => followLink(link)}
        onBack={prevEntry ? goBack : null}
        backLabel={prevEntry ? `Back to ${prevEntry.name || "previous"}` : undefined}
        onClose={closePage}
        onRetry={() => setOpenedAttempt((v) => v + 1)}
        onOpenSource={onOpenSource}
        canAnswer={!mirror}
        mirror={false}
        focusLink={focusBackLink}
        certificate={
          matchedFact?.kind === "certification" && stack.length === 1
            ? {
                name: openedData?.fact.name ?? matchedFact.name,
                paper: matchedFact.paper ?? null,
                paperHeld: matchedFact.paperHeld ?? false,
                ownWord: matchedFact.ownWord ?? false,
                onAnswered: () => {
                  // The chosen version renames the certificate: the list and the page are read again.
                  refresh();
                  // A new entry reads the page again, and its name comes from what the server sends.
                  setStack((prev) => prev.map((entry) => ({ ...entry, name: "", fact: undefined })));
                },
              }
            : undefined
        }
      />
    );
  };

  const levelSortBtn =
    tab === "technologies" ? (
      <button
        type="button"
        className="rec-filter mo-press"
        aria-pressed={sorted?.key === "level"}
        onClick={() => onSort(sorted?.key === "level" && !sorted.up ? "level" : "-level")}
      >
        Sort by level{sorted?.key === "level" ? (sorted.up ? " ↑" : " ↓") : ""}
      </button>
    ) : undefined;

  const setWideBtn = (link: string, el: HTMLButtonElement | null) => {
    if (el) wideBtnRefs.current.set(link, el);
    else wideBtnRefs.current.delete(link);
  };
  const setBlockBtn = (link: string, el: HTMLButtonElement | null) => {
    if (el) blockBtnRefs.current.set(link, el);
    else blockBtnRefs.current.delete(link);
  };

  /** On the Technologies tab, two rows of one name are told apart by their kind, in quiet words. */
  const kindWords = (fact: FactRow) =>
    tab === "technologies" && items.some((other) => other.link !== fact.link && other.name === fact.name) ? (
      <span className="soft"> ({fact.kind})</span>
    ) : null;

  const renderRowCells = (fact: FactRow) => {
    const isOpen = rootOpen?.link === fact.link;
    if (tab === "jobs") {
      const { main, sub } = jobPrimary(fact);
      const years = yearsOf(fact);
      const techCount = fact.technologies ?? 0;
      return (
        <>
          <th scope="row">
            <button
              ref={(el) => setWideBtn(fact.link, el)}
              type="button"
              className="rec-row-btn mo-press"
              aria-expanded={isOpen}
              onClick={(e) => openRow(fact, e.currentTarget)}
            >
              <span className="rec-row-name">{main}</span>
              {sub && <span className="rec-row-sub">{sub}</span>}
              <span className="rec-fold">
                {techCount ? counted(techCount, "technology", "technologies") : missing(fact.presence?.technology, "technologies")}
              </span>
            </button>
          </th>
          <td data-label="Years">{years}</td>
          <td className="num" data-label="Projects">{jobWork(fact)}</td>
          <td className="col-fold-1" data-label="Technologies"><TechList fact={fact} /></td>
          <td className="num" data-label="Sources">{fact.sources ?? 0}</td>
          <td data-label="Your yes"><YourYesCell fact={fact} /></td>
        </>
      );
    }
    if (tab === "projects") {
      const whom = formatForWhom(fact);
      const years = yearsOf(fact);
      const techCount = fact.technologies ?? 0;
      return (
        <>
          <th scope="row">
            <button
              ref={(el) => setWideBtn(fact.link, el)}
              type="button"
              className="rec-row-btn mo-press"
              aria-expanded={isOpen}
              onClick={(e) => openRow(fact, e.currentTarget)}
            >
              <span className="rec-row-name">{fact.name}</span>
              <span className="rec-fold">
                {techCount ? counted(techCount, "technology", "technologies") : missing(fact.presence?.technology, "technologies")}
              </span>
            </button>
          </th>
          <td data-label="For whom">{whom}</td>
          <td data-label="Years">{years}</td>
          <td className="col-fold-1" data-label="Technologies"><TechList fact={fact} /></td>
          <td className="num" data-label="Sources">{fact.sources ?? 0}</td>
          <td data-label="Your yes"><YourYesCell fact={fact} /></td>
        </>
      );
    }
    if (tab === "certificates") {
      return (
        <>
          <th scope="row">
            <button
              ref={(el) => setWideBtn(fact.link, el)}
              type="button"
              className="rec-row-btn mo-press"
              aria-expanded={isOpen}
              onClick={(e) => openRow(fact, e.currentTarget)}
            >
              <span className="rec-row-name">{fact.name}</span>
              {fact.certificate?.credentialId && <span className="rec-row-sub">Number {fact.certificate.credentialId}</span>}
            </button>
            <NoPaperNote fact={fact} />
          </th>
          <td data-label="Version"><VersionWords fact={fact} onAsk={(el) => openRow(fact, el)} /></td>
          <td data-label="Given by">{giverOf(fact) ?? missing("none", "cell")}</td>
          <td data-label="Date">{span(fact)}</td>
          <td className="num" data-label="Sources">{fact.sources ?? 0}</td>
          <td data-label="Your yes"><YourYesCell fact={fact} /></td>
        </>
      );
    }
    return (
      <>
        <th scope="row">
          <button
            ref={(el) => setWideBtn(fact.link, el)}
            type="button"
            className="rec-row-btn mo-press"
            aria-expanded={isOpen}
            onClick={(e) => openRow(fact, e.currentTarget)}
          >
            <span className="rec-row-name">{fact.name}{kindWords(fact)}</span>
          </button>
        </th>
        <td data-label="Years used">{formatTechYears(fact)}</td>
        <td data-label="Where">{formatWhere(fact)}</td>
        <td className="num" data-label="Sources">{fact.sources ?? 0}</td>
        <td data-label="Your yes"><YourYesCell fact={fact} /></td>
      </>
    );
  };

  const renderBlock = (fact: FactRow) => {
    const isOpen = rootOpen?.link === fact.link;
    const { main, sub } = tab === "jobs" ? jobPrimary(fact) : { main: fact.name, sub: null };
    return (
      <article key={fact.link} className={`rec-block${isOpen ? " is-open" : ""}`}>
        <div className="rec-block-head">
          <button
            ref={(el) => setBlockBtn(fact.link, el)}
            type="button"
            className="rec-block-btn mo-press"
            aria-expanded={isOpen}
            onClick={(e) => openRow(fact, e.currentTarget)}
          >
            <span className="rec-row-name">{main}{kindWords(fact)}</span>
            {sub && <span className="rec-row-sub">{sub}</span>}
          </button>
          {tab === "certificates" && <NoPaperNote fact={fact} />}
        </div>
        <dl className="rec-block-dl">
          {tab === "jobs" && (
            <>
              <div>
                <dt>Years</dt>
                <dd>{yearsOf(fact)}</dd>
              </div>
              <div>
                <dt>Projects</dt>
                <dd>{jobWork(fact)}</dd>
              </div>
              <div>
                <dt>Technologies</dt>
                <dd><TechList fact={fact} /></dd>
              </div>
              <div>
                <dt>Sources</dt>
                <dd>{fact.sources ?? 0}</dd>
              </div>
            </>
          )}
          {tab === "projects" && (
            <>
              <div>
                <dt>For whom</dt>
                <dd>{formatForWhom(fact)}</dd>
              </div>
              <div>
                <dt>Years</dt>
                <dd>{yearsOf(fact)}</dd>
              </div>
              <div>
                <dt>Technologies</dt>
                <dd><TechList fact={fact} /></dd>
              </div>
              <div>
                <dt>Sources</dt>
                <dd>{fact.sources ?? 0}</dd>
              </div>
            </>
          )}
          {tab === "certificates" && (
            <>
              <div>
                <dt>Version</dt>
                <dd><VersionWords fact={fact} onAsk={(el) => openRow(fact, el)} /></dd>
              </div>
              <div>
                <dt>Given by</dt>
                <dd>{giverOf(fact) ?? missing("none", "cell")}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>{span(fact)}</dd>
              </div>
              <div>
                <dt>Sources</dt>
                <dd>{fact.sources ?? 0}</dd>
              </div>
            </>
          )}
          {tab === "technologies" && (
            <>
              <div>
                <dt>Years used</dt>
                <dd>{formatTechYears(fact)}</dd>
              </div>
              <div>
                <dt>Where</dt>
                <dd>{formatWhere(fact)}</dd>
              </div>
              <div>
                <dt>Sources</dt>
                <dd>{fact.sources ?? 0}</dd>
              </div>
            </>
          )}
          <div>
            <dt>Your yes</dt>
            <dd>
              <YourYesCell fact={fact} />
            </dd>
          </div>
        </dl>
        {isOpen && layout === "blocks" && <div className="rec-block-open">{renderPage()}</div>}
      </article>
    );
  };

  const renderTableRow = (fact: FactRow, className?: string) => {
    const isOpen = rootOpen?.link === fact.link;
    return (
      <Fragment key={fact.link}>
        <tr className={className} aria-current={isOpen ? "true" : undefined}>{renderRowCells(fact)}</tr>
        {isOpen && layout === "inline" && (
          <tr className="rec-inline-row">
            <td colSpan={meta.colCount}>{renderPage()}</td>
          </tr>
        )}
      </Fragment>
    );
  };

  const renderListItem = (fact: FactRow) => {
    const active = rootOpen?.link === fact.link;
    const { main, sub } = tab === "jobs" ? jobPrimary(fact) : { main: fact.name, sub: null };
    const subText =
      tab === "jobs"
        ? [sub, yearsOf(fact)].filter(Boolean).join(" · ")
        : tab === "projects"
          ? [formatForWhom(fact), yearsOf(fact)].join(" · ")
          : tab === "certificates"
            ? [giverOf(fact) ?? missing("none", "giver"), fact.versions ? `Version ${versionsSaid(fact.versions)}: which one?` : fact.version ? `Version ${fact.version}` : null].filter(Boolean).join(" · ")
            : formatTechYears(fact);
    return (
      <li key={fact.link} className="rec-list-item">
        <button
          ref={(el) => setWideBtn(fact.link, el)}
          type="button"
          className="rec-list-btn mo-press"
          aria-current={active ? "true" : undefined}
          onClick={(e) => openRow(fact, e.currentTarget)}
        >
          <span className="rec-list-name">{main}{kindWords(fact)}</span>
          <span className="rec-list-sub">{subText}</span>
          <span className="rec-list-meta">
            <span>
              {fact.sources ?? 0} {(fact.sources ?? 0) === 1 ? "source" : "sources"}
            </span>
            <span aria-hidden="true">·</span>
            <YourYesCell fact={fact} />
          </span>
        </button>
      </li>
    );
  };

  return (
    <>
      <NotYet label={meta.noun} only={only} onToggleOnly={onToggleOnly} onClearOnly={onClearOnly} extra={levelSortBtn} />
      <Loading
        rows={rows}
        more={more}
        retry={retry}
        onMore={() => {
          focusIndexRef.current = items.length;
        }}
      >
        {() =>
          items.length === 0 ? (
            only.length > 0 ? (
              <EmptyFilter noun={meta.noun} only={only} onClear={onClearOnly} />
            ) : (
              <EmptyTab noun={meta.noun} mirror={mirror} />
            )
          ) : (
            <>
              <div className="rec-meta-bar">
                <p className="rec-count">
                  {items.length.toLocaleString("en")} {items.length === 1 ? meta.noun.replace(/ies$/, "y").replace(/s$/, "") : meta.noun}
                  {more ? " shown so far" : ""} · Sources counts distinct sources
                </p>
                {markStates.length > 0 && <MarkKey states={markStates} canAnswer={!mirror} />}
              </div>

              {layout === "split" && rootOpen ? (
                <div className="rec-split">
                  <div className="rec-list-col" aria-label={`${meta.title} list`}>
                    {byGiver ? (
                      <>
                        {byGiver.groups.map((group) => {
                          const open = !closedGivers.has(group.key);
                          return (
                            <div key={group.key} className="rec-list-group">
                              <button type="button" className="rec-list-group-btn mo-press" aria-expanded={open} onClick={() => toggleGiver(group.key)}>
                                <GroupName group={group} />
                              </button>
                              {open && <ul className="rec-list">{group.items.map(renderListItem)}</ul>}
                            </div>
                          );
                        })}
                        {byGiver.alone.length > 0 && <ul className="rec-list">{byGiver.alone.map(renderListItem)}</ul>}
                      </>
                    ) : (
                      <ul className="rec-list">{items.map(renderListItem)}</ul>
                    )}
                  </div>
                  <div className="rec-page-col">{renderPage()}</div>
                </div>
              ) : layout !== "blocks" ? (
                <div className="rec-wide-wrap">
                  <table className="rec-table" aria-label={meta.title}>
                    <thead>
                      <tr>
                        {tab === "jobs" && (
                          <>
                            <th scope="col">Employer and title</th>
                            <th scope="col">Years</th>
                            <th scope="col" className="num">Projects</th>
                            <th scope="col" className="col-fold-1">Technologies</th>
                            <SortHead id="sources" label="Sources" className="num" sorted={sorted} onSort={onSort} />
                            <SortHead id="yes" label="Your yes" sorted={sorted} onSort={onSort} />
                          </>
                        )}
                        {tab === "projects" && (
                          <>
                            <th scope="col">Project</th>
                            <th scope="col">For whom</th>
                            <th scope="col">Years</th>
                            <th scope="col" className="col-fold-1">Technologies</th>
                            <SortHead id="sources" label="Sources" className="num" sorted={sorted} onSort={onSort} />
                            <SortHead id="yes" label="Your yes" sorted={sorted} onSort={onSort} />
                          </>
                        )}
                        {tab === "technologies" && (
                          <>
                            <th scope="col">Name</th>
                            <th scope="col">Years used</th>
                            <th scope="col">Where</th>
                            <SortHead id="sources" label="Sources" className="num" sorted={sorted} onSort={onSort} />
                            <SortHead id="yes" label="Your yes" sorted={sorted} onSort={onSort} />
                          </>
                        )}
                        {tab === "certificates" && (
                          <>
                            <th scope="col">Certificate</th>
                            <th scope="col">Version</th>
                            <th scope="col">Given by</th>
                            <th scope="col">Date</th>
                            <SortHead id="sources" label="Sources" className="num" sorted={sorted} onSort={onSort} />
                            <SortHead id="yes" label="Your yes" sorted={sorted} onSort={onSort} />
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {byGiver ? (
                        <>
                          {byGiver.groups.map((group) => {
                            const open = !closedGivers.has(group.key);
                            return (
                              <Fragment key={`group:${group.key}`}>
                                <tr className="rec-group-row">
                                  <td colSpan={meta.colCount}>
                                    <button type="button" className="rec-group-btn mo-press" aria-expanded={open} onClick={() => toggleGiver(group.key)}>
                                      <GroupName group={group} />
                                    </button>
                                  </td>
                                </tr>
                                {open && group.items.map((fact) => renderTableRow(fact, "rec-group-member"))}
                              </Fragment>
                            );
                          })}
                          {byGiver.alone.map((fact) => renderTableRow(fact))}
                        </>
                      ) : (
                        items.map((fact) => renderTableRow(fact))
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rec-blocks-wrap is-active">
                  {byGiver ? (
                    <>
                      {byGiver.groups.map((group) => {
                        const open = !closedGivers.has(group.key);
                        return (
                          <section key={group.key} className="rec-block-group" aria-label={group.giver}>
                            <button type="button" className="rec-block-group-head mo-press" aria-expanded={open} onClick={() => toggleGiver(group.key)}>
                              <GroupName group={group} />
                            </button>
                            {open && <div className="rec-blocks rec-block-group-list">{group.items.map(renderBlock)}</div>}
                          </section>
                        );
                      })}
                      {byGiver.alone.length > 0 && <div className="rec-blocks">{byGiver.alone.map(renderBlock)}</div>}
                    </>
                  ) : (
                    <div className="rec-blocks">{items.map(renderBlock)}</div>
                  )}
                </div>
              )}
            </>
          )
        }
      </Loading>
    </>
  );
}

export const span = (fact: FactRow): string =>
  fact.kind === "certification"
    ? [
        fact.validFrom ? `Earned ${formatShortDate(fact.validFrom)}` : upper(missing(fact.presence?.start, "earned") ?? ""),
        fact.validTo ? `expiry ${formatShortDate(fact.validTo)}` : missing(fact.presence?.end, "expiry"),
      ].filter(Boolean).join("; ")
    : spanWords(fact, fact.validFrom, fact.end === "ongoing" ? "going" : fact.validTo, LASTING.has(fact.kind));

function Facts({
  kind,
  label,
  showKind = false,
  onOpen,
  failed,
  sorted,
  only,
  mirror,
  onSort,
  onToggleOnly,
  onClearOnly,
}: { kind?: string; label: string; showKind?: boolean; onOpen: OnOpen; failed: Failed } & Tools) {
  const onlyParam = formatOnly(only) ?? undefined;
  const params = useMemo(() => ({ order: "name", ...(kind ? { kind } : {}), ...(onlyParam ? { only: onlyParam } : {}) }), [kind, onlyParam]);
  const { rows, retry, more } = usePages<FactRow>("/api/facts", params, failed, sorted !== null);
  const noun = label.toLowerCase();
  return (
    <>
      <NotYet label={noun} only={only} onToggleOnly={onToggleOnly} onClearOnly={onClearOnly} />
      <Loading rows={rows} more={more} retry={retry}>
        {(items) => {
          const shownItems = sorted ? arrange(items, sorted) : items;
          if (shownItems.length === 0) {
            return only.length > 0 ? <EmptyFilter noun={noun} only={only} onClear={onClearOnly} /> : <EmptyTab noun={noun} mirror={mirror} />;
          }
          return (
            <div className="table-wrap">
              <table className="table" aria-label={label}>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    {showKind && <th scope="col">Kind</th>}
                    {kind === "certification" && (
                      <>
                        <th scope="col">Giver</th>
                        <th scope="col">Number</th>
                      </>
                    )}
                    <th scope="col">When</th>
                    <SortHead id="proof" label="Proof" sorted={sorted} onSort={onSort} />
                    <SortHead id="yes" label="Your yes" sorted={sorted} onSort={onSort} />
                  </tr>
                </thead>
                <tbody>
                  {shownItems.map((fact) => (
                    <tr key={fact.link}>
                      <NameCell fact={fact} onOpen={onOpen} />
                      {showKind && <td data-label="Kind">{kindWords(fact.kind)}</td>}
                      {kind === "certification" && (
                        <>
                          <td data-label="Giver">{fact.certificate?.issuer ?? missing("none", "cell")}</td>
                          <td data-label="Number">{fact.certificate?.credentialId ?? missing("none", "cell")}</td>
                        </>
                      )}
                      <td data-label="When">{span(fact)}</td>
                      <ProofCell fact={fact} />
                      <td data-label="Your yes"><YourYesCell fact={fact} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }}
      </Loading>
    </>
  );
}

function Evidence({ held, onOpen, failed }: { held: boolean; onOpen: OnOpen; failed: Failed }) {
  const { rows, retry, more } = usePages<EvidenceRow>("/api/evidence", {}, failed);
  const label = held ? "Held evidence" : "Evidence";
  return (
    <section aria-label={label}>
      {held && <h2>Held evidence</h2>}
      <Loading rows={rows} more={more} retry={retry}>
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
  const { rows, retry, more } = usePages<RecordingRow>("/api/recordings", { held: held ? 1 : undefined }, failed);
  const label = held ? "Held recordings" : "Recordings";
  return (
    <section aria-label={label}>
      {held && <h2>Held recordings</h2>}
      <Loading rows={rows} more={more} retry={retry}>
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
