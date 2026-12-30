// What waits for the owner's yes: suggestions and facts not yet confirmed, each to say yes or no to, and proposals
// that came with an import. Each suggestion stands beside the words it was read from, and its source opens.
// One button decides one suggestion: there is no yes to everything (ap-23). On a mirror nothing has a button.
// Shown as cards or as rows, and each button has a key that works while the focus is in the list (PANT-4398).
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import {
  ApiError,
  get,
  send,
  type Accepted,
  type AgainstRow,
  type Change,
  type FactRow,
  type Level,
  type Page,
  type Status,
  type WaitingRow,
} from "../api.ts";
import { openHref } from "../route.ts";
import { Mark } from "../parts/Marks.tsx";
import { FromWebsite } from "../parts/FromWebsite.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { State } from "../parts/State.tsx";
import { day, heldSays } from "../parts/Turns.tsx";

type Loaded =
  | { state: "loading" }
  | { state: "none" }
  | { state: "newer" }
  | { state: "failed" }
  | {
      state: "ready";
      twin: Status;
      facts: Page<FactRow>;
      suggestions: Page<WaitingRow>;
    };
/** What the owner decided here, by suggestion id. A yes keeps the fact it wrote, for the record's link. */
type Decided = { state: "yes"; fact: string } | { state: "no"; kept?: boolean };
type Opener = (link: string, button: HTMLButtonElement) => void;

const LIMIT = 100;
const LEVELS: Level[] = ["entry", "intermediate", "advanced", "expert"];
/** The links the source panel opens: a document opens at its line. An address is shown as it is. */
const OPENS = /^sosia:(fact|evidence|recording|document)\/\d+/;
/** Cards or rows: the owner's pick is kept on this computer. */
type View = "cards" | "rows";
const VIEW_KEY = "sosia.waiting.view";
const VIEWS: { id: View; label: string }[] = [
  { id: "cards", label: "Cards" },
  { id: "rows", label: "Rows" },
];
const storedView = (): View =>
  localStorage.getItem(VIEW_KEY) === "rows" ? "rows" : "cards";

/** A button's key, seen beside its word. A screen reader hears it from aria-keyshortcuts instead. */
const Key = ({ k }: { k: string }) => (
  <kbd className="key" aria-hidden="true">
    {k.toUpperCase()}
  </kbd>
);

/** The focus goes to an item's first button, or to the item when it has none. */
function land(item: HTMLElement) {
  (
    item.querySelector<HTMLElement>("[data-first]") ??
    item.querySelector<HTMLElement>("button, a[href]") ??
    item
  ).focus();
}

/** J and K (or the arrows) move between items; a letter presses the button in this item that has it. */
function onKeys(event: KeyboardEvent<HTMLUListElement>) {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const target = event.target as HTMLElement;
  if (target.closest("form, input, select, textarea")) return;
  const item = target.closest<HTMLElement>("li.ask");
  if (!item) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const step =
    key === "j" || key === "ArrowDown"
      ? 1
      : key === "k" || key === "ArrowUp"
        ? -1
        : 0;
  // A held key moves, but never decides one item after another (ap-23): a held letter does nothing,
  // a held Enter does not click again. Every other held key (Tab, Page Down) is the browser's.
  if (event.repeat && !step) {
    if (key === "Enter") event.preventDefault();
    return;
  }
  if (step) {
    const items = [
      ...event.currentTarget.querySelectorAll<HTMLElement>(":scope > li.ask"),
    ];
    const next = items[items.indexOf(item) + step];
    if (next) {
      event.preventDefault();
      land(next);
    }
    return;
  }
  const button = [
    ...item.querySelectorAll<HTMLButtonElement>("button[aria-keyshortcuts]"),
  ].find((b) => b.getAttribute("aria-keyshortcuts") === key);
  if (button && !button.disabled) {
    event.preventDefault();
    button.click();
  }
}

function title(loaded: Loaded, left: number): string {
  if (loaded.state !== "ready") return "Waiting for your yes";
  const more = loaded.facts.next !== null || loaded.suggestions.next !== null;
  if (left === 0) return "Nothing waits for your yes";
  if (more)
    return `More than ${left.toLocaleString("en")} things wait for your yes`;
  return left === 1
    ? "One thing waits for your yes"
    : `${left.toLocaleString("en")} things wait for your yes`;
}

/** Only a suggestion whose words can be read gets buttons: a proposal from an import and a held one only wait. */
const decides = (row: WaitingRow): boolean =>
  row.type === "suggestion" && row.held === null && row.change !== null;

function failure(error: unknown): string {
  const code = error instanceof ApiError ? error.code : "";
  if (code === "busy")
    return "Another part of Sosia is using the twin. Nothing was changed. Try again in a moment.";
  if (code === "decided")
    return "This was decided already. Nothing was changed.";
  if (code === "not_found")
    return "This suggestion is no longer in the twin. Nothing was changed.";
  if (code === "mirror") return "GigRadar owns this twin. Nothing was changed.";
  return "Sosia could not save that. Nothing was changed.";
}

export function Waiting({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [open, setOpen] = useState<string | null>(null);
  const [decided, setDecided] = useState<Record<number, Decided>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const [working, setWorking] = useState<number | null>(null);
  const [failed, setFailed] = useState<{ id: number; message: string } | null>(
    null,
  );
  const [focusOn, setFocusOn] = useState<number | "top" | null>(null);
  const [view, setView] = useState<View>(storedView);
  /** What the owner decided here on a fact that waits, by its link (PANT-4410). */
  const [factDecided, setFactDecided] = useState<Record<string, "yes" | "no">>(
    {},
  );
  const [factWorking, setFactWorking] = useState<string | null>(null);
  const [factFailed, setFactFailed] = useState<{
    link: string;
    message: string;
  } | null>(null);
  const [factFocus, setFactFocus] = useState<string | "top" | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const top = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const { twin } = await get<{ twin: Status | null }>("/api/status");
      if (!twin) return live && setLoaded({ state: "none" });
      const [facts, suggestions] = await Promise.all([
        get<Page<FactRow>>("/api/facts", { waiting: 1, limit: LIMIT }),
        get<Page<WaitingRow>>("/api/waiting", { limit: LIMIT }),
      ]);
      if (live) setLoaded({ state: "ready", twin, facts, suggestions });
    })().catch((error: unknown) => {
      if (!live) return;
      if (error instanceof ApiError && error.code === "session_ended")
        return onSessionEnded();
      if (error instanceof ApiError && error.code === "newer_format")
        return setLoaded({ state: "newer" });
      if (error instanceof ApiError && error.code === "no_twin")
        return setLoaded({ state: "none" });
      setLoaded({ state: "failed" });
    });
    return () => {
      live = false;
    };
  }, [onSessionEnded]);

  // After a decision the keyboard goes on to the next suggestion that waits, so the owner never needs the mouse.
  useEffect(() => {
    if (focusOn === null) return;
    if (focusOn === "top") top.current?.focus();
    else
      document
        .querySelector<HTMLElement>(`[data-ask="${focusOn}"] [data-first]`)
        ?.focus();
    setFocusOn(null);
  }, [focusOn]);
  useEffect(() => {
    if (factFocus === null) return;
    if (factFocus === "top") top.current?.focus();
    else
      document
        .querySelector<HTMLElement>(`[data-fact="${factFocus}"] [data-first]`)
        ?.focus();
    setFactFocus(null);
  }, [factFocus]);

  const onOpen: Opener = (link, button) => {
    opener.current = button;
    setOpen(link);
  };
  const close = useCallback(() => {
    setOpen(null);
    opener.current?.focus();
  }, []);

  const rows = loaded.state === "ready" ? loaded.suggestions.items : [];
  const mirror = loaded.state === "ready" && loaded.twin.mode === "mirror";
  /** The other waiting suggestions on the far side of a dispute: they get a no with this one's yes. */
  const othersOf = (row: WaitingRow, now = decided): number[] =>
    row.against.flatMap((side) =>
      side.suggestion !== null && !now[side.suggestion]
        ? [side.suggestion]
        : [],
    );

  /** The next suggestion after `id` that still waits, given what was just decided. */
  const nextAfter = (
    id: number,
    now: Record<number, Decided>,
  ): number | "top" => {
    const waiting = rows.filter(
      (row) => !mirror && decides(row) && !now[row.id],
    );
    const at = rows.findIndex((row) => row.id === id);
    return (
      (waiting.find((row) => rows.indexOf(row) > at) ?? waiting[0])?.id ?? "top"
    );
  };

  /** One decision: `work` sends it and says how the decisions change. */
  async function decide(
    id: number,
    work: () => Promise<
      (now: Record<number, Decided>) => Record<number, Decided>
    >,
    then: "next" | "here" = "next",
  ) {
    setWorking(id);
    setFailed(null);
    try {
      const change = await work();
      const now = change(decided);
      setDecided(now);
      setEditing(null);
      setFocusOn(then === "next" ? nextAfter(id, now) : id);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended")
        return onSessionEnded();
      setFailed({ id, message: failure(error) });
    } finally {
      setWorking(null);
    }
  }

  const yes = (
    row: WaitingRow,
    opts: { change?: Change; refuse?: number[] } = {},
    from = row.id,
  ) =>
    decide(from, async () => {
      const refuse = opts.refuse?.length ? { refuse: opts.refuse } : {};
      const done = await send<Accepted>("POST", "/api/suggestions/accept", {
        id: row.id,
        ...(opts.change ? { change: opts.change } : {}),
        ...refuse,
      });
      return (now) => ({
        ...now,
        [row.id]: { state: "yes", fact: done.fact },
        ...Object.fromEntries(
          done.refused.map((other) => [other, { state: "no" } as Decided]),
        ),
      });
    });
  const no = (row: WaitingRow, kept = false) =>
    decide(row.id, async () => {
      await send("POST", "/api/suggestions/refuse", { id: row.id });
      return (now) => ({ ...now, [row.id]: { state: "no", kept } });
    });
  const takeBack = (row: WaitingRow) =>
    decide(
      row.id,
      async () => {
        await send("POST", "/api/suggestions/take-back", { id: row.id });
        return (now) =>
          Object.fromEntries(
            Object.entries(now).filter(([key]) => Number(key) !== row.id),
          );
      },
      "here",
    );
  /** In a dispute, the owner picks the side that is right: null is this suggestion. */
  const pick = (row: WaitingRow, side: AgainstRow | null) => {
    if (side === null) return yes(row, { refuse: othersOf(row) });
    const other =
      side.suggestion === null
        ? undefined
        : rows.find((candidate) => candidate.id === side.suggestion);
    if (other)
      return yes(
        other,
        { refuse: [row.id, ...othersOf(row).filter((id) => id !== other.id)] },
        row.id,
      );
    return no(row, true);
  };

  const show = (next: View) => {
    localStorage.setItem(VIEW_KEY, next);
    setView(next);
  };
  const rowsView = view === "rows";

  const facts = loaded.state === "ready" ? loaded.facts.items : [];
  /** The owner's yes or no to one fact that waits; the keyboard goes on to the next one. */
  async function decideFact(fact: FactRow, what: "yes" | "no") {
    setFactWorking(fact.link);
    setFactFailed(null);
    try {
      await send("POST", `/api/facts/${what}`, {
        id: Number(fact.link.slice("sosia:fact/".length)),
      });
      const now = { ...factDecided, [fact.link]: what };
      setFactDecided(now);
      const at = facts.indexOf(fact);
      const waiting = facts.filter((other) => !now[other.link]);
      setFactFocus(
        (waiting.find((other) => facts.indexOf(other) > at) ?? waiting[0])
          ?.link ?? "top",
      );
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended")
        return onSessionEnded();
      const code = error instanceof ApiError ? error.code : "";
      setFactFailed({
        link: fact.link,
        message:
          code === "not_found"
            ? "This fact is no longer in the twin. Nothing was changed."
            : failure(error),
      });
    } finally {
      setFactWorking(null);
    }
  }

  const left =
    loaded.state === "ready"
      ? facts.filter((fact) => !factDecided[fact.link]).length +
        rows.filter((row) => !decided[row.id]).length
      : 0;
  const busy = working !== null || factWorking !== null;

  return (
    <>
      <h1 ref={top} tabIndex={-1}>
        {title(loaded, left)}
      </h1>
      {loaded.state === "loading" && <p role="status">Opening your twin…</p>}
      {loaded.state === "none" && <State kind="no_twin" />}
      {loaded.state === "newer" && <State kind="newer_format" />}
      {loaded.state === "failed" && (
        <p role="alert" className="mo-appear">
          Sosia could not read the twin just now. Nothing was changed. Try again
          in a moment.
        </p>
      )}
      {loaded.state === "ready" && (
        <div className="waiting-page mo-appear">
          {mirror && <State kind="mirror" />}
          <div className="views" role="group" aria-label="Show as">
            {VIEWS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="view mo-press"
                aria-pressed={item.id === view}
                onClick={() => show(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          {!mirror && (
            <p className="soft keys">
              Keys: <Key k="j" /> and <Key k="k" /> move · <Key k="y" /> yes ·{" "}
              <Key k="n" /> no · <Key k="c" /> change it first · <Key k="u" />{" "}
              take it back
            </p>
          )}
          {rowsView && (
            <p className="soft">
              <Mark tone="ask" /> Nothing is true until you say so.
            </p>
          )}
          <ul
            className={rowsView ? "asks rows" : "asks"}
            aria-label="Waiting for your yes"
            onKeyDown={mirror ? undefined : onKeys}
          >
            {rows.map((row) => {
              const done = decided[row.id];
              const heading = `ask-${row.id}`;
              const canDecide = !mirror && decides(row);
              const disputed = canDecide && row.against.length > 0;
              return (
                <li
                  key={row.link}
                  className="ask"
                  data-ask={row.id}
                  aria-labelledby={heading}
                  tabIndex={-1}
                >
                  <div className="ask-head">
                    <h2 id={heading}>
                      {row.label ?? "A suggestion from a held recording"}
                    </h2>
                    <p className="soft">
                      {row.type === "proposal"
                        ? "Came with the import"
                        : "Suggested"}{" "}
                      · {row.kind} · {day(row.date)}
                    </p>
                  </div>
                  {row.held && (
                    <p>
                      <Mark tone="held" /> {heldSays(row.held)} What it suggests
                      stays hidden.
                    </p>
                  )}
                  {disputed ? (
                    <Dispute
                      row={row}
                      onOpen={onOpen}
                      onPick={done ? null : (side) => pick(row, side)}
                      busy={busy}
                    />
                  ) : (
                    <Words row={row} onOpen={onOpen} />
                  )}
                  {!done && !rowsView && (
                    <p className="soft">
                      <Mark tone="ask" /> Nothing is true until you say so.
                      {row.type === "proposal" &&
                        !mirror &&
                        " Sosia cannot say yes to what came with an import yet."}
                    </p>
                  )}
                  {!done && rowsView && row.type === "proposal" && !mirror && (
                    <p className="soft">
                      Sosia cannot say yes to what came with an import yet.
                    </p>
                  )}
                  {done?.state === "yes" && (
                    <p role="status" className="mo-appear">
                      <Mark tone="ok" /> Yes. It is on your record now.{" "}
                      <a className="mo-link" href={openHref(done.fact)}>
                        See it on the record
                      </a>
                    </p>
                  )}
                  {done?.state === "no" && (
                    <p role="status" className="mo-appear">
                      <Mark tone="no" /> No.{" "}
                      {done.kept
                        ? "What was on file stands."
                        : "It will not be suggested again."}
                    </p>
                  )}
                  {failed?.id === row.id && (
                    <p role="alert" className="mo-appear">
                      {failed.message}
                    </p>
                  )}
                  {canDecide && !done && editing !== row.id && (
                    <div className="ask-buttons">
                      {!disputed && (
                        <>
                          <button
                            type="button"
                            className="btn btn-yes mo-press"
                            data-first
                            disabled={busy}
                            aria-describedby={heading}
                            aria-keyshortcuts="y"
                            onClick={() => yes(row)}
                          >
                            Yes <Key k="y" />
                          </button>
                          <button
                            type="button"
                            className="btn mo-press"
                            disabled={busy}
                            aria-describedby={heading}
                            aria-keyshortcuts="n"
                            onClick={() => no(row)}
                          >
                            No <Key k="n" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="btn mo-press"
                        disabled={busy}
                        aria-describedby={heading}
                        aria-keyshortcuts="c"
                        onClick={() => setEditing(row.id)}
                      >
                        Change it first <Key k="c" />
                      </button>
                    </div>
                  )}
                  {canDecide && !done && editing === row.id && row.change && (
                    <ChangeForm
                      change={row.change}
                      busy={busy}
                      onCancel={() => {
                        setEditing(null);
                        setFocusOn(row.id);
                      }}
                      onSave={(change) =>
                        yes(row, { change, refuse: othersOf(row) })
                      }
                    />
                  )}
                  {canDecide && done?.state === "yes" && (
                    <div className="ask-buttons">
                      <button
                        type="button"
                        className="btn mo-press"
                        data-first
                        disabled={busy}
                        aria-describedby={heading}
                        aria-keyshortcuts="u"
                        onClick={() => takeBack(row)}
                      >
                        Take it back <Key k="u" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
            {facts.map((fact) => {
              const done = factDecided[fact.link];
              const heading = `fact-${fact.link.slice("sosia:fact/".length)}`;
              return (
                <li
                  key={fact.link}
                  className="ask"
                  data-fact={fact.link}
                  aria-labelledby={heading}
                  tabIndex={-1}
                >
                  <div className="ask-head">
                    <h2 id={heading}>{fact.name}</h2>
                    <p className="soft">
                      {fact.kind}
                      {fact.level
                        ? `, ${fact.level}`
                        : ", level not set"} · {fact.proofMeans}
                    </p>
                  </div>
                  {!done && !rowsView && (
                    <p>
                      <Mark tone="ask" /> Nothing is true until you say so.
                    </p>
                  )}
                  {done === "yes" && (
                    <p role="status" className="mo-appear">
                      <Mark tone="ok" /> Yes. It is on your record now.{" "}
                      <a className="mo-link" href={openHref(fact.link)}>
                        See it on the record
                      </a>
                    </p>
                  )}
                  {done === "no" && (
                    <p role="status" className="mo-appear">
                      <Mark tone="no" /> No. It is off your record and will not
                      come back.
                    </p>
                  )}
                  {factFailed?.link === fact.link && (
                    <p role="alert" className="mo-appear">
                      {factFailed.message}
                    </p>
                  )}
                  <div className="ask-buttons">
                    {!mirror && !done && (
                      <>
                        <button
                          type="button"
                          className="btn btn-yes mo-press"
                          data-first
                          disabled={busy}
                          aria-describedby={heading}
                          aria-keyshortcuts="y"
                          onClick={() => decideFact(fact, "yes")}
                        >
                          Yes <Key k="y" />
                        </button>
                        <button
                          type="button"
                          className="btn mo-press"
                          disabled={busy}
                          aria-describedby={heading}
                          aria-keyshortcuts="n"
                          onClick={() => decideFact(fact, "no")}
                        >
                          No <Key k="n" />
                        </button>
                      </>
                    )}
                    {done !== "no" && (
                      <button
                        type="button"
                        className="btn mo-press"
                        aria-describedby={heading}
                        onClick={(e) => onOpen(fact.link, e.currentTarget)}
                      >
                        Where it comes from
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <FromWebsite onSessionEnded={onSessionEnded} />
        </div>
      )}
      {open && (
        <SourcePanel
          link={open}
          mirror={mirror}
          onClose={close}
          onSessionEnded={onSessionEnded}
        />
      )}
    </>
  );
}

/**
 * Where a suggestion or a side comes from: a twin link, a document included, opens in the source panel; an address is shown as it is.
 * A document says its name and line, and that name is what opens it.
 */
function Source({
  from,
  name,
  onOpen,
}: {
  from: string | null;
  name: string | null;
  onOpen: Opener;
}) {
  if (!from) return null;
  if (OPENS.test(from) && name)
    return (
      <p className="soft source-body">
        From{" "}
        <button
          type="button"
          className="text-button mo-press"
          onClick={(e) => onOpen(from, e.currentTarget)}
        >
          {name}
        </button>
      </p>
    );
  if (OPENS.test(from))
    return (
      <button
        type="button"
        className="btn mo-press"
        onClick={(e) => onOpen(from, e.currentTarget)}
      >
        Where it comes from
      </button>
    );
  return <p className="soft source-body">From {from}</p>;
}

/** The words a suggestion was read from, beside it. */
function Words({ row, onOpen }: { row: WaitingRow; onOpen: Opener }) {
  return (
    <div className="ask-words">
      {row.passage && (
        <blockquote>
          “{row.passage}”
          {row.place && <small className="soft"> {row.place}</small>}
        </blockquote>
      )}
      <Source from={row.from} name={row.fromName} onOpen={onOpen} />
    </div>
  );
}

/** Two sources that disagree, side by side. The owner picks the one that is right; the other still opens. */
function Dispute({
  row,
  onOpen,
  onPick,
  busy,
}: {
  row: WaitingRow;
  onOpen: Opener;
  onPick: ((side: AgainstRow | null) => void) | null;
  busy: boolean;
}) {
  const says = (stance: "affirms" | "denies") =>
    stance === "denies" ? "Says no" : "Says yes";
  const mine =
    row.change?.do === "evidence" && row.change.stance === "denies"
      ? "denies"
      : "affirms";
  return (
    <div className="dispute" role="group" aria-label="Two sources disagree">
      <p className="soft">
        Two sources disagree.{" "}
        {onPick
          ? "Pick the one that is right; the other still opens."
          : "The other still opens."}
      </p>
      <div className="dispute-sides">
        <section className="dispute-side">
          <h3>{says(mine)}: this suggestion</h3>
          <Words row={row} onOpen={onOpen} />
          {onPick && (
            <button
              type="button"
              className="btn btn-yes mo-press"
              data-first
              disabled={busy}
              onClick={() => onPick(null)}
            >
              This one is right
            </button>
          )}
        </section>
        {row.against.map((side) => (
          <section key={side.link} className="dispute-side">
            <h3>
              {says(side.stance)}:{" "}
              {side.suggestion !== null ? "another suggestion" : "on file"}
            </h3>
            {side.held ? (
              <p>
                <Mark tone="held" /> {heldSays(side.held)}
              </p>
            ) : (
              side.says && <blockquote>“{side.says}”</blockquote>
            )}
            <Source
              from={side.suggestion !== null ? side.source : side.link}
              name={side.suggestion !== null ? side.sourceName : null}
              onOpen={onOpen}
            />
            {onPick && (
              <button
                type="button"
                className="btn mo-press"
                disabled={busy}
                onClick={() => onPick(side)}
              >
                This one is right
              </button>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

/** The owner's own wording, then the yes. */
function ChangeForm({
  change,
  busy,
  onSave,
  onCancel,
}: {
  change: Change;
  busy: boolean;
  onSave: (change: Change) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(change.name);
  const [level, setLevel] = useState<Level>(
    change.do === "level" || change.do === "test"
      ? change.level
      : "intermediate",
  );
  const [summary, setSummary] = useState(
    change.do === "fact" ? (change.summary ?? "") : "",
  );
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const named = name.trim();
    if (!named) return;
    if (change.do === "level" || change.do === "test")
      return onSave({ ...change, name: named, level });
    if (change.do === "fact") {
      const { summary: _old, ...rest } = change;
      return onSave({
        ...rest,
        name: named,
        ...(summary.trim() ? { summary: summary.trim() } : {}),
      });
    }
    onSave({ ...change, name: named });
  };
  return (
    <form
      className="ask-change mo-appear"
      aria-label="Change it first"
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
    >
      <label>
        Name
        <input
          ref={first}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={200}
        />
      </label>
      {(change.do === "level" || change.do === "test") && (
        <label>
          Level
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value as Level)}
          >
            {LEVELS.map((one) => (
              <option key={one} value={one}>
                {one}
              </option>
            ))}
          </select>
        </label>
      )}
      {change.do === "fact" && (
        <label>
          In a line
          <input
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            maxLength={400}
          />
        </label>
      )}
      <div className="ask-buttons">
        <button
          type="submit"
          className="btn btn-yes mo-press"
          disabled={busy || !name.trim()}
        >
          Yes, as changed
        </button>
        <button type="button" className="btn mo-press" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
