// The owner judges what was taken in automatically, by a hand of cards (rt-86, .pHive/design/career-forms/).
// Right is their yes, wrong takes the line out, not sure and later change nothing. The cards are the ones of
// Deck.tsx, and so are their keys and throws: right, left, up, down. Saving comes first, then the card leaves.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { flushSync } from "react-dom";

import { ApiError, get, send } from "../api.ts";
import type { AutoLevel, AutoRated, AutoRatedBack, AutoRating, AutoReason, JudgeHand, JudgeLine } from "../api/passes.ts";
import { settingsAutomaticHref, waitingAutoHref } from "../route.ts";
import { Deck, type DeckHandle, type Way } from "./Deck.tsx";
import { SureMark } from "./Marks.tsx";
import { AUTO_KIND_WORDS, JUDGE_REASONS, JUDGE_WORDS } from "./states.ts";

const DOTS = 5;
const RECENT = 5;
/** Under this share of right ones, a hand from wide says that careful exists. It never changes the level. */
const POOR = 0.8;

const WAYS: Record<AutoRating | "later", Way | "aside"> = { right: "right", wrong: "left", not_sure: "up", later: "aside" };

/** One answer of this hand. The last one can be taken back, and then the one before it. */
interface Step {
  line: JudgeLine;
  said: AutoRating | "later";
  kept?: string;
  stays?: true;
  reason: AutoReason | null;
}

interface Failed {
  title: string;
  text: string;
  retry: () => void;
}

/** What the line says, in words that hold for every line a pass can take in. */
export function claimOf(line: JudgeLine): string {
  const { ends } = line;
  if (!ends) return line.employer && (line.kind === "role" || line.kind === "project") ? `${line.name} at ${line.employer}` : line.name;
  const { from, to, fromKind, relation } = ends;
  if (relation === "uses_skill") return `${to} was used ${fromKind === "employer" ? "at" : fromKind === "role" ? "as" : "in"} ${from}`;
  if (relation === "practiced_in") return `${from} was used for ${to}`;
  if (relation === "evidenced_by") return `${to} covers ${from}`;
  if (relation === "client_of") return `${from} was a client of ${to}`;
  if (relation === "part_of") return `${from} was done for ${to}`;
  return line.name;
}

function subOf(line: JudgeLine): string {
  const claim = claimOf(line);
  const at = line.employer && !claim.includes(line.employer) ? line.employer : null;
  return [at, line.when, JUDGE_WORDS.takenIn(line.level, line.pass)].filter(Boolean).join(" · ");
}

export interface JudgeProps {
  mirror: boolean;
  /** The level now, for the sentence at the end. Null when it is not known. */
  level: AutoLevel | null;
  /** Whether a pass ever took a line in. */
  everTaken: boolean;
  onOpenSource: (link: string, button: HTMLElement) => void;
  onSessionEnded: () => void;
}

export function Judge({ mirror, level, everTaken, onOpenSource, onSessionEnded }: JudgeProps) {
  const root = useRef<HTMLDivElement>(null);
  const deck = useRef<DeckHandle>(null);
  const busy = useRef(false);
  /** Reasons are sent one after the other, and an Undo waits for them. */
  const reasons = useRef<Promise<void>>(Promise.resolve());

  const [hand, setHand] = useState<JudgeHand | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [box, setBox] = useState(false);
  const [openSources, setOpenSources] = useState<ReadonlySet<number>>(() => new Set());
  const [note, setNote] = useState("");
  const [live, setLive] = useState("");
  const [failed, setFailed] = useState<Failed | null>(null);

  const current = hand?.lines[steps.length] ?? null;
  const last = steps.at(-1) ?? null;
  const total = hand?.lines.length ?? 0;

  const focusOn = (selector: string) => root.current?.querySelector<HTMLElement>(selector)?.focus();

  const messageOf = useCallback(
    (error: unknown): string | null => {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded();
        return null;
      }
      return error instanceof ApiError && error.status < 500 ? error.message : "";
    },
    [onSessionEnded],
  );

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const dealt = await get<JudgeHand>("/api/auto/judge");
      flushSync(() => setHand(dealt));
      focusOn(dealt.lines.length ? "#vc-card" : "#jg-tally-h");
    } catch (error) {
      if (messageOf(error) !== null) setLoadError(JUDGE_WORDS.loadFailed);
    }
  }, [messageOf]);

  useEffect(() => {
    void load();
  }, [load]);

  const answer = useCallback(
    async (said: AutoRating | "later") => {
      if (!current || busy.current || (mirror && said !== "later")) return;
      busy.current = true;
      try {
        const rated = said === "later" ? null : await send<AutoRated>("POST", "/api/auto/rate", { id: current.id, rating: said });
        const step: Step = { line: current, said, reason: null, ...(rated?.kept !== undefined ? { kept: rated.kept } : {}), ...(rated?.stays ? { stays: true as const } : {}) };
        const words = said === "wrong" ? "" : JUDGE_WORDS.said[said];
        deck.current?.letGo(WAYS[said]);
        flushSync(() => {
          setSteps((before) => [...before, step]);
          setBox(said === "wrong");
          setOpenSources(new Set());
          setFailed(null);
          setNote(words);
          setLive(words);
        });
        deck.current?.arrive();
        // Focus leaves the answer at once, so a second press of Enter does not answer the next card.
        if (said === "wrong") focusOn("#jg-box-h");
        else focusOn(root.current?.querySelector("#vc-card") ? "#vc-card" : "#jg-tally-h");
      } catch (error) {
        deck.current?.home();
        const why = messageOf(error);
        if (why === null) return;
        setFailed({ title: JUDGE_WORDS.notSaved, text: why || JUDGE_WORDS.notSavedBody, retry: () => void answer(said) });
      } finally {
        busy.current = false;
      }
    },
    [current, messageOf, mirror],
  );

  const undo = useCallback(async () => {
    if (!last || busy.current) return;
    busy.current = true;
    try {
      await reasons.current;
      const back = last.said === "later" ? null : await send<AutoRatedBack>("POST", "/api/auto/rate/back", { id: last.line.id });
      const words = last.said === "later" ? JUDGE_WORDS.undoneLater : JUDGE_WORDS.undone(back?.left ?? 0);
      flushSync(() => {
        setSteps((before) => before.slice(0, -1));
        setBox(false);
        setOpenSources(new Set());
        setFailed(null);
        setNote(words);
        setLive(words);
      });
      deck.current?.comeBack(WAYS[last.said]);
      focusOn("#vc-card");
    } catch (error) {
      const why = messageOf(error);
      if (why === null) return;
      setFailed({ title: JUDGE_WORDS.notUndone, text: why || JUDGE_WORDS.notUndoneBody, retry: () => void undo() });
    } finally {
      busy.current = false;
    }
  }, [last, messageOf]);

  const giveReason = useCallback(
    (step: Step, reason: AutoReason | null) => {
      const change = (next: (was: Step) => Step) => setSteps((all) => all.map((one) => (one.line.id === step.line.id ? next(one) : one)));
      change((was) => ({ ...was, reason }));
      setFailed(null);
      reasons.current = reasons.current.then(async () => {
        try {
          const rated = await send<AutoRated>("POST", "/api/auto/rate", { id: step.line.id, rating: "wrong", ...(reason ? { reason } : {}) });
          // What kept the line may be gone by now, and then this very answer took it out.
          if (step.kept !== undefined && rated.kept !== step.kept) {
            change(({ kept: _kept, stays: _stays, ...was }) => ({ ...was, ...(rated.kept !== undefined ? { kept: rated.kept } : {}), ...(rated.stays ? { stays: true as const } : {}) }));
          }
          setLive(reason ? JUDGE_WORDS.reasonSaved : JUDGE_WORDS.reasonGone);
        } catch (error) {
          change((was) => (was.reason === reason ? { ...was, reason: step.reason } : was));
          const why = messageOf(error);
          if (why === null) return;
          setFailed({ title: JUDGE_WORDS.notSaved, text: JUDGE_WORDS.reasonNotSaved, retry: () => giveReason(step, reason) });
        }
      });
    },
    [messageOf],
  );

  const closeBox = () => {
    flushSync(() => setBox(false));
    focusOn(root.current?.querySelector("#vc-card") ? "#vc-card" : "#jg-tally-h");
  };

  // Ctrl or Cmd Z works wherever the focus is, but not while typing. The answers' own keys stay on the card.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.repeat || e.key.toLowerCase() !== "z") return;
      if (e.defaultPrevented || !last || (e.target as HTMLElement | null)?.closest?.("textarea, input, select, [contenteditable]")) return;
      e.preventDefault();
      void undo();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [last, undo]);

  /** Escape closes one layer: the box when the focus is in it, then what is open on the card, then the box. */
  const onEscape = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const inBox = !!(e.target as HTMLElement).closest(".jg-box");
    if (openSources.size && !inBox) {
      e.preventDefault();
      const first = Math.min(...openSources);
      flushSync(() => setOpenSources(new Set()));
      focusOn(`[data-jg-src="${first}"]`);
    } else if (box) {
      e.preventDefault();
      closeBox();
    }
  };

  const onReasonKey = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const all = [...e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>("[role='radio']")];
    const next = all[(all.indexOf(e.currentTarget) + step + all.length) % all.length]!;
    for (const one of all) one.tabIndex = one === next ? 0 : -1;
    next.focus();
  };

  const back = (
    <p className="jg-back">
      <a className="lk" href={waitingAutoHref()}>
        {JUDGE_WORDS.back}
      </a>
    </p>
  );
  const heading = <h2 className="jg-h">{JUDGE_WORDS.heading}</h2>;

  if (!hand) {
    return (
      <div ref={root} className="jg-col">
        {back}
        <div className="jg-hd">{heading}</div>
        {loadError ? (
          <div className="auto-err mo-appear" role="alert">
            <p>
              <strong>{loadError}</strong> {JUDGE_WORDS.nothingChanged}
            </p>
            <button type="button" className="btn mo-press" onClick={() => void load()}>
              {JUDGE_WORDS.tryAgain}
            </button>
          </div>
        ) : (
          <p role="status">{JUDGE_WORDS.opening}</p>
        )}
      </div>
    );
  }

  if (!total) {
    const none = hand.open === 0;
    const [title, lead, more] = !none
      ? [JUDGE_WORDS.fewHeading, JUDGE_WORDS.fewLead(hand.open), JUDGE_WORDS.fewMore]
      : hand.rated
        ? [JUDGE_WORDS.allHeading, JUDGE_WORDS.allLead(hand.rated, hand.right), null]
        : everTaken
          ? [JUDGE_WORDS.nothingHeading, JUDGE_WORDS.nothingLead, null]
          : [JUDGE_WORDS.noneHeading, JUDGE_WORDS.noneLead, null];
    return (
      <div ref={root} className="jg-col">
        <div className="jg-hd">{heading}</div>
        <section className="jg-tally" aria-labelledby="jg-tally-h">
          <h3 id="jg-tally-h" tabIndex={-1}>
            {title}
          </h3>
          <p>{lead}</p>
          {more && <p className="soft">{more}</p>}
          <div className="auto-acts">
            <a className="btn mo-press" href={waitingAutoHref()}>
              {JUDGE_WORDS.back}
            </a>
            {none && !everTaken && (
              <a className="btn mo-press" href={settingsAutomaticHref()}>
                {JUDGE_WORDS.openSettings}
              </a>
            )}
          </div>
        </section>
      </div>
    );
  }

  const count = (said: Step["said"]) => steps.filter((step) => step.said === said).length;
  const [right, wrong, notSure, later] = [count("right"), count("wrong"), count("not_sure"), count("later")];
  const keptWrong = steps.filter((step) => step.said === "wrong" && step.kept !== undefined).length;
  const judged = right + wrong;
  const recent = steps.filter((step) => step.said !== "later").slice(-RECENT).reverse();
  const at = steps.length + 1;

  const alert = failed && (
    <div className="auto-err jg-failed mo-appear" role="alert">
      <p>
        <strong>{failed.title}</strong> {failed.text}
      </p>
      <button type="button" className="btn mo-press" onClick={failed.retry}>
        {JUDGE_WORDS.tryAgain}
      </button>
    </div>
  );

  const face = current && (
    <>
      <div className="vc-strip" aria-hidden="true" />
      <div className="jg-kind">
        <SureMark state="auto" />
        <span className="soft sm">{AUTO_KIND_WORDS[current.kind] ?? current.kind}</span>
      </div>
      <h3 className="jg-claim" id="jg-claim">
        {claimOf(current)}
      </h3>
      <p className="jg-sub">{subOf(current)}</p>
      <div className="jg-srcs">
        <p className="jg-srcs-h">{JUDGE_WORDS.sources(current.sourcesList.length)}</p>
        <ul>
          {current.sourcesList.map((source, i) => {
            const open = openSources.has(i);
            const title = source.place ? `${source.title}, ${source.place}` : source.title;
            return (
              <li key={`${source.link}:${i}`}>
                <button
                  type="button"
                  className="lk jg-src"
                  data-jg-src={i}
                  aria-expanded={open}
                  onClick={() =>
                    setOpenSources((before) => {
                      const next = new Set(before);
                      if (!next.delete(i)) next.add(i);
                      return next;
                    })
                  }
                >
                  {title}
                </button>
                {open && (
                  <div className="mo-appear">
                    {source.passage && <blockquote className="jg-quote">“{source.passage}”</blockquote>}
                    <button type="button" className="lk jg-paper" aria-label={`${JUDGE_WORDS.openPaper}: ${title}`} onClick={(e) => onOpenSource(source.link, e.currentTarget)}>
                      {JUDGE_WORDS.openPaper}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <p className="jg-note" id="jg-note">
        {mirror ? JUDGE_WORDS.noteCopy : current.made ? JUDGE_WORDS.noteMade : JUDGE_WORDS.noteAdded}
      </p>
    </>
  );

  const press = (said: AutoRating | "later") => (e: React.MouseEvent) => {
    if (e.detail < 2) void answer(said);
  };

  return (
    <div ref={root} className="jg" onKeyDown={onEscape}>
      <p role="status" aria-live="polite" className="visually-hidden">
        {live}
      </p>
      <div className="jg-col">
        {back}
        <div className="jg-hd">
          {heading}
          {current && (
            <p className="jg-pos" id="jg-pos">
              <span>{JUDGE_WORDS.position(at, total)}</span>
              <span className="jg-dots" aria-hidden="true">
                {Array.from({ length: DOTS }, (_, i) => (
                  <i key={i} className={i < Math.ceil((at / total) * DOTS) ? "on" : undefined} />
                ))}
              </span>
            </p>
          )}
        </div>

        {alert}

        {current ? (
          <>
            <div className="jg-deck">
              <Deck
                ref={deck}
                front={face}
                back={null}
                backSide={1}
                under={false}
                swaps={false}
                ways={mirror ? { down: () => void answer("later") } : { right: () => void answer("right"), left: () => void answer("wrong"), up: () => void answer("not_sure"), down: () => void answer("later") }}
                badges={mirror ? { down: JUDGE_WORDS.later } : { right: JUDGE_WORDS.right, left: JUDGE_WORDS.wrong, up: JUDGE_WORDS.notSure, down: JUDGE_WORDS.later }}
                frontLabel="jg-pos jg-claim"
                frontDescribed="jg-note"
              />
            </div>
            <div className="jg-ans" role="group" aria-label={JUDGE_WORDS.answers}>
              <button type="button" className="btn btn-yes mo-press" data-jg="right" disabled={mirror} onClick={press("right")}>
                {JUDGE_WORDS.right}
              </button>
              <button type="button" className="btn mo-press" data-jg="wrong" disabled={mirror} onClick={press("wrong")}>
                {JUDGE_WORDS.wrong}
              </button>
              <button type="button" className="btn mo-press" data-jg="not_sure" disabled={mirror} onClick={press("not_sure")}>
                {JUDGE_WORDS.notSure}
              </button>
              <button type="button" className="btn mo-press" data-jg="later" onClick={press("later")}>
                {JUDGE_WORDS.later}
              </button>
            </div>
          </>
        ) : (
          <section className="jg-tally mo-appear" aria-labelledby="jg-tally-h">
            <h3 id="jg-tally-h" tabIndex={-1}>
              {judged ? JUDGE_WORDS.tally(right, judged) : JUDGE_WORDS.tallyNone}
            </h3>
            {judged > 0 && <p>{JUDGE_WORDS.tallyLead(judged)}</p>}
            <ul>
              {right > 0 && (
                <li>
                  <strong>{JUDGE_WORDS.nRight(right)}</strong>: {JUDGE_WORDS.nRightMeans(right)}
                </li>
              )}
              {wrong - keptWrong > 0 && (
                <li>
                  <strong>{JUDGE_WORDS.nWrong(wrong - keptWrong)}</strong>: {JUDGE_WORDS.nWrongMeans}
                </li>
              )}
              {keptWrong > 0 && (
                <li>
                  <strong>{JUDGE_WORDS.nWrong(keptWrong)}</strong>: {JUDGE_WORDS.nKeptMeans}
                </li>
              )}
              {notSure > 0 && (
                <li>
                  <strong>{JUDGE_WORDS.nNotSure(notSure)}</strong>: {JUDGE_WORDS.nNotSureMeans}
                </li>
              )}
              {later > 0 && (
                <li>
                  <strong>{JUDGE_WORDS.nLater(later)}</strong>: {JUDGE_WORDS.nLaterMeans}
                </li>
              )}
              {level && judged > 0 && (
                <li>
                  <strong>{JUDGE_WORDS.levelSame(level)}</strong> {level === "wide" && right / judged < POOR ? JUDGE_WORDS.tryCareful : JUDGE_WORDS.levelYours}
                </li>
              )}
            </ul>
            <p className="soft sm">{JUDGE_WORDS.kept}</p>
            <div className="auto-acts">
              <a className="btn btn-yes mo-press" href={waitingAutoHref()}>
                {JUDGE_WORDS.done}
              </a>
              <a className="btn mo-press" href={settingsAutomaticHref()}>
                {JUDGE_WORDS.changeLevel}
              </a>
            </div>
          </section>
        )}

        <div className="jg-under">
          <p className="soft sm">{note}</p>
          {last && !box && (
            <button type="button" className="lk" data-jg-undo onClick={() => void undo()}>
              {JUDGE_WORDS.undo}
            </button>
          )}
        </div>
        {current && !mirror && (
          <p className="jg-keys">
            {JUDGE_WORDS.keysLead}{" "}
            {JUDGE_WORDS.keys.map((key, i) => (
              <span key={key}>
                {i > 0 && " · "}
                <b>{key}</b>
              </span>
            ))}
          </p>
        )}

        {box && last && (
          <section className={`jg-box${last.kept !== undefined ? " is-kept" : ""}`} aria-labelledby="jg-box-h">
            <div className="jg-box-top">
              <div>
                <h3 id="jg-box-h" tabIndex={-1} aria-describedby="jg-box-p">
                  {last.kept === undefined ? JUDGE_WORDS.takenOut : last.kept === "edited by the owner" ? JUDGE_WORDS.keptChanged : JUDGE_WORDS.keptOther}
                </h3>
                <p className="sm mo-appear" id="jg-box-p">
                  {last.kept !== undefined ? JUDGE_WORDS.keptWhy(claimOf(last.line), last.kept) : last.stays ? JUDGE_WORDS.addedOut(claimOf(last.line)) : JUDGE_WORDS.lineOut(claimOf(last.line))}
                </p>
              </div>
              <div className="auto-acts">
                <button type="button" className="btn mo-press" data-jg-undo onClick={() => void undo()}>
                  {JUDGE_WORDS.undo}
                </button>
                <button type="button" className="btn btn-twin mo-press" data-jg-next onClick={closeBox}>
                  {current ? JUDGE_WORDS.next : JUDGE_WORDS.close}
                </button>
              </div>
            </div>
            <p className="jg-why">{JUDGE_WORDS.sayWhy}</p>
            <div className="jg-reasons" role="radiogroup" aria-label={JUDGE_WORDS.reasonsLabel}>
              {JUDGE_REASONS.map(([id, label], i) => (
                <button
                  key={`${last.line.id}:${id}`}
                  type="button"
                  role="radio"
                  className="jg-reason mo-press"
                  aria-checked={last.reason === id}
                  tabIndex={(last.reason ? last.reason === id : i === 0) ? 0 : -1}
                  onKeyDown={onReasonKey}
                  onClick={() => giveReason(last, last.reason === id ? null : id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      <aside className="jg-rail" aria-label={JUDGE_WORDS.hand}>
        <h3>{JUDGE_WORDS.hand}</h3>
        <p className="soft sm">{JUDGE_WORDS.handSoFar(right, wrong, notSure, later)}</p>
        {recent.length > 0 && (
          <>
            <h3>{JUDGE_WORDS.recent}</h3>
            <ul>
              {recent.map((step) => (
                <li key={step.line.id}>
                  <b>{claimOf(step.line)}</b> <span className="soft sm">{step.said === "right" ? JUDGE_WORDS.right : step.said === "not_sure" ? JUDGE_WORDS.notSure : step.kept !== undefined ? JUDGE_WORDS.wrongKept : JUDGE_WORDS.wrong}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        <h3>{JUDGE_WORDS.whatIsKept}</h3>
        <p className="soft sm">{JUDGE_WORDS.kept}</p>
      </aside>
    </div>
  );
}
