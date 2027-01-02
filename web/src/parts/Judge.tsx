// Judging what was taken in (rt-86, design .pHive/design/career-forms/judge.html): a hand of up to 20 lines taken
// in automatically, one card at a time. Right is the owner's yes, wrong takes the line out (unless they worked on it
// since), not sure only keeps the rating, later keeps nothing and the line comes back in the next hand. Save first,
// move after, as in How you sound: a card leaves only once the server kept the rating. The tally at the end is of
// automatic acceptance, never of the owner, and the level is never changed here.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { flushSync } from "react-dom";

import { ApiError, get, send } from "../api.ts";
import { AUTO_REASONS, type AutoLevel, type AutoRated, type AutoRating, type AutoRatingBack, type AutoReason, type JudgeHand, type JudgeLine } from "../api/passes.ts";
import { settingsAutomaticHref } from "../route.ts";
import { Deck, type DeckHandle, type Way } from "./Deck.tsx";
import { SureMark } from "./Marks.tsx";
import { JUDGE_REASON_LABEL, JUDGE_WORDS as W, autoKindWord } from "./states.ts";

export interface JudgeProps {
  /** The hand, when the screen already has it (tests); else it is read on opening. */
  initial?: JudgeHand | null;
  /** A copy of GigRadar: read only, nothing can be rated. */
  mirror: boolean;
  /** The level in use, for the tally. */
  level: AutoLevel;
  onOpenSource: (link: string, button: HTMLElement) => void;
  /** Back to the log, which reads itself again: ratings changed what is in use. */
  onClose: () => void;
  onSessionEnded: () => void;
}

type Said = AutoRating | "later";
interface Judged {
  line: JudgeLine;
  said: Said;
  reason: AutoReason | null;
  /** Why "wrong" left the line as the owner made it. */
  kept: string | null;
}
interface Failed {
  text: string;
  retry: () => void;
}

const WAY: Record<Said, Way> = { right: "right", wrong: "left", not_sure: "up", later: "down" };
const CARD = "jg-card";
const focusId = (id: string) => document.getElementById(id)?.focus({ preventScroll: true });

export function Judge({ initial, mirror, level, onOpenSource, onClose, onSessionEnded }: JudgeProps) {
  const deck = useRef<DeckHandle>(null);
  const busy = useRef(false);
  const reasonChain = useRef<Promise<unknown>>(Promise.resolve());

  const [hand, setHand] = useState<JudgeHand | null>(initial ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [judged, setJudged] = useState<Judged[]>([]);
  /** The wrong just given, its reasons open; the card stays until Next card. */
  const [box, setBox] = useState<Judged | null>(null);
  const [openSrc, setOpenSrc] = useState<Set<number>>(() => new Set());
  const [failed, setFailed] = useState<Failed | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [live, setLive] = useState("");
  const [saving, setSaving] = useState(false);
  /** The hand read again at the end: whether another hand is open, and what the tally suggests now. */
  const [after, setAfter] = useState<JudgeHand | null>(null);

  const trouble = useCallback(
    (e: unknown): boolean => {
      if (e instanceof ApiError && e.code === "session_ended") {
        onSessionEnded();
        return true;
      }
      return false;
    },
    [onSessionEnded],
  );

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const next = await get<JudgeHand>("/api/auto/judge");
      flushSync(() => {
        setHand(next);
        setAt(0);
        setJudged([]);
        setBox(null);
        setOpenSrc(new Set());
        setFailed(null);
        setFeedback(null);
        setAfter(null);
      });
      focusId(next.lines.length ? CARD : "jg-state-h");
    } catch (e) {
      if (!trouble(e)) setLoadError(W.loadFailed);
    }
  }, [trouble]);

  useEffect(() => {
    if (!initial) void load();
    // Read once on opening; "Judge another hand" reads again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lines = hand?.lines ?? [];
  const line: JudgeLine | undefined = lines[at];
  const ended = !!hand && lines.length > 0 && at >= lines.length && !box;

  // At the end, the hand is read again (quietly): another one may be open, and the tally's suggestion may have moved.
  useEffect(() => {
    if (!ended) return;
    let gone = false;
    get<JudgeHand>("/api/auto/judge")
      .then((next) => !gone && setAfter(next))
      .catch((e: unknown) => void trouble(e));
    return () => {
      gone = true;
    };
  }, [ended, trouble]);

  const moveOn = useCallback((way: Way | "aside", said: string) => {
    deck.current?.letGo(way);
    let last = false;
    flushSync(() => {
      setAt((n) => {
        last = n + 1 >= lines.length;
        return n + 1;
      });
      setBox(null);
      setOpenSrc(new Set());
      setFeedback(said);
    });
    if (!last) deck.current?.arrive();
    setLive(said);
    focusId(last ? "jg-tally-h" : CARD);
  }, [lines.length]);

  const rate = useCallback(
    async (said: Said) => {
      if (!line || mirror || busy.current || box) return;
      if (said === "later") {
        setFailed(null);
        setJudged((all) => [...all, { line, said, reason: null, kept: null }]);
        moveOn(WAY.later, W.saidLater);
        return;
      }
      busy.current = true;
      setFailed(null);
      const slow = setTimeout(() => setSaving(true), 240);
      try {
        const kept = await send<AutoRated>("POST", "/api/auto/rate", { id: line.id, rating: said });
        const one: Judged = { line, said, reason: null, kept: kept.kept ?? null };
        setJudged((all) => [...all, one]);
        if (said === "wrong") {
          // The card stays where it is, with the reasons under it, until Next card.
          deck.current?.home();
          flushSync(() => {
            setBox(one);
            setFeedback(one.kept ? W.changedHeading : W.wrongHeading);
          });
          setLive(one.kept ? W.changedBody(line.name, one.kept) : `${W.wrongHeading} ${W.wrongBody(line.name)}`);
          focusId(one.kept ? "jg-changed-h" : "jg-wrong-h");
        } else {
          moveOn(WAY[said], said === "right" ? W.saidRight : W.saidNotSure);
        }
      } catch (e) {
        if (trouble(e)) return;
        deck.current?.home();
        setFailed({ text: W.notSavedBody, retry: () => void rate(said) });
        focusId(CARD);
      } finally {
        clearTimeout(slow);
        setSaving(false);
        busy.current = false;
      }
    },
    [box, line, mirror, moveOn, trouble],
  );

  /** Takes back the last rating (or the last Later): the line is back as before, with no rating. */
  const undo = useCallback(async () => {
    const last = judged.at(-1);
    if (!last || mirror || busy.current) return;
    const wasOpen = box !== null;
    const back = () => {
      flushSync(() => {
        setJudged((all) => all.slice(0, -1));
        if (!wasOpen) setAt((n) => Math.max(0, n - 1));
        setBox(null);
        setOpenSrc(new Set());
        setFailed(null);
        setFeedback(W.saidUndone);
      });
      if (!wasOpen) deck.current?.comeBack(WAY[last.said]);
      setLive(W.saidUndone);
      focusId(CARD);
    };
    if (last.said === "later") return back();
    busy.current = true;
    setFailed(null);
    try {
      const res = await send<AutoRatingBack>("POST", "/api/auto/rate/back", { id: last.line.id });
      back();
      if (!res.back && res.left) {
        const said = W.undoneBackNot(last.line.name, res.left.reason);
        setFeedback(said);
        setLive(said);
      }
    } catch (e) {
      if (!trouble(e)) setFailed({ text: W.notUndone, retry: () => void undo() });
    } finally {
      busy.current = false;
    }
  }, [box, judged, mirror, trouble]);

  /** A reason after wrong, or none: saved at once; arrows in the group only move the pick. */
  const pickReason = useCallback(
    (reason: AutoReason | null) => {
      if (!box || mirror) return;
      const before = box.reason;
      const id = box.line.id;
      const setReason = (r: AutoReason | null) => {
        setBox((b) => (b && b.line.id === id ? { ...b, reason: r } : b));
        setJudged((all) => all.map((j) => (j.line.id === id && j.said === "wrong" ? { ...j, reason: r } : j)));
      };
      setReason(reason);
      setFailed(null);
      const body = reason ? { id, rating: "wrong", reason } : { id, rating: "wrong" };
      reasonChain.current = reasonChain.current
        .then(() => send<AutoRated>("POST", "/api/auto/rate", body))
        .then(() => setLive(reason ? W.saidReason(JUDGE_REASON_LABEL[reason]) : W.saidNoReason))
        .catch((e: unknown) => {
          if (trouble(e)) return;
          setReason(before);
          setFailed({ text: W.reasonNotSaved, retry: () => pickReason(reason) });
        });
    },
    [box, mirror, trouble],
  );

  const next = useCallback(() => {
    if (!box) return;
    moveOn("left", box.kept ? W.changedHeading : W.wrongHeading);
  }, [box, moveOn]);

  // Ctrl or Cmd Z undoes the last rating, wherever the focus is on this screen, but never in a text field.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "z") return;
      if ((e.target as Element | null)?.closest?.("textarea, input, select, [contenteditable]")) return;
      if (ended || !judged.length) return;
      e.preventDefault();
      void undo();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [ended, judged.length, undo]);

  // Escape closes an open source quote first, then the reasons (on to the next card).
  const onRootKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape") return;
    if (openSrc.size) {
      e.preventDefault();
      setOpenSrc(new Set());
      focusId(CARD);
    } else if (box) {
      e.preventDefault();
      next();
    }
  };

  const onReasonKey = (e: ReactKeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const to = AUTO_REASONS[(i + step + AUTO_REASONS.length) % AUTO_REASONS.length]!;
    pickReason(to);
    document.querySelector<HTMLElement>(`[data-reason="${to}"]`)?.focus();
  };

  const toggleSrc = (i: number) =>
    setOpenSrc((open) => {
      const now = new Set(open);
      if (now.has(i)) now.delete(i);
      else now.add(i);
      return now;
    });

  // ---- what shows ----

  const counts = judged.reduce(
    (c, j) => {
      c[j.said] += 1;
      return c;
    },
    { right: 0, wrong: 0, not_sure: 0, later: 0 } as Record<Said, number>,
  );
  const rated = counts.right + counts.wrong + counts.not_sure;

  const copyBanner = mirror && (
    <div className="jg-banner" role="region" aria-label={W.copyHeading}>
      <p>
        <strong>{W.copyHeading}</strong> {W.copyBody}
      </p>
    </div>
  );

  const liveRegion = (
    <p className="visually-hidden" aria-live="polite">
      {live}
    </p>
  );

  const failure = failed && (
    <div className="jg-alert" role="alert">
      <p>
        <strong>{W.notSaved}</strong> {failed.text}
      </p>
      <button type="button" className="btn mo-press" onClick={failed.retry}>
        {W.tryAgain}
      </button>
    </div>
  );

  const backLink = (
    <button type="button" className="lk jg-back" onClick={onClose}>
      {W.back}
    </button>
  );

  if (!hand) {
    return (
      <div className="jg-root">
        {loadError ? (
          <div className="jg-alert" role="alert">
            <p>{loadError}</p>
            <button type="button" className="btn mo-press" onClick={() => void load()}>
              {W.tryAgain}
            </button>
          </div>
        ) : (
          <p role="status">{W.heading}…</p>
        )}
      </div>
    );
  }

  if (!lines.length) {
    const few = hand.open > 0;
    const all = !few && hand.rated > 0;
    return (
      <div className="jg-root">
        {copyBanner}
        <div className="jg-hd">
          <h2 className="jg-h1">{W.heading}</h2>
        </div>
        <section className="jg-tally mo-appear" aria-labelledby="jg-state-h">
          <h3 id="jg-state-h" tabIndex={-1}>
            {few ? W.fewHeading : all ? W.allHeading : W.noneHeading}
          </h3>
          <p>{few ? W.fewBody(hand.open) : all ? W.allBody : W.noneBody}</p>
          {few && <p className="soft">{W.fewSub}</p>}
          <div className="jg-acts">
            {backLink}
            {!few && !all && !mirror && (
              <a className="btn mo-press" href={settingsAutomaticHref()}>
                {W.noneLink}
              </a>
            )}
          </div>
        </section>
        {liveRegion}
      </div>
    );
  }

  const rail = (
    <aside className="jg-rail" aria-label={W.railHeading}>
      <h3>{W.railHeading}</h3>
      <p className="soft sm">{W.railCounts(rated, counts.right, counts.wrong, counts.later)}</p>
      <h3>{W.railRecent}</h3>
      {rated ? (
        <ul>
          {judged
            .filter((j) => j.said !== "later")
            .slice(-5)
            .reverse()
            .map((j) => (
              <li key={j.line.id} className="jg-r-item">
                <b>{j.line.name}</b>
                <span className="soft sm">{j.kept ? W.verdictKept : W.verdict[j.said as AutoRating]}</span>
              </li>
            ))}
        </ul>
      ) : (
        <p className="soft sm">{W.railNothing}</p>
      )}
      <h3>{W.railKeptHeading}</h3>
      <p className="soft sm">{W.railKept}</p>
    </aside>
  );

  if (ended) {
    const suggest = (after ?? hand).suggest;
    const more = (after?.lines.length ?? 0) > 0;
    return (
      <div className="jg-root">
        {copyBanner}
        <div className="jg-wrap">
          <div className="jg-col">
            {backLink}
            <div className="jg-hd">
              <h2 className="jg-h1">{W.heading}</h2>
            </div>
            <section className="jg-tally mo-appear" aria-labelledby="jg-tally-h">
              <h3 id="jg-tally-h" tabIndex={-1}>
                {rated ? W.tallyHeading(counts.right, rated) : W.tallyNone}
              </h3>
              <p>{rated ? W.tallyLead(rated) : W.tallyNoneLead}</p>
              <ul>
                {counts.right > 0 && (
                  <li>
                    <strong>{W.tallyRight(counts.right)}</strong> {W.tallyRightSub(counts.right)}
                  </li>
                )}
                {counts.wrong > 0 && (
                  <li>
                    <strong>{W.tallyWrong(counts.wrong)}</strong> {W.tallyWrongSub}
                  </li>
                )}
                {counts.not_sure > 0 && (
                  <li>
                    <strong>{W.tallyNotSure(counts.not_sure)}</strong> {W.tallyNotSureSub}
                  </li>
                )}
                {counts.later > 0 && (
                  <li>
                    <strong>{W.tallyLater(counts.later)}</strong> {W.tallyLaterSub}
                  </li>
                )}
                <li>
                  <strong>{W.levelSame}</strong> {suggest && suggest !== level ? W.levelSuggest(level, suggest) : W.levelStays(level)}
                </li>
              </ul>
              <p className="soft sm">{W.tallyKept}</p>
              <div className="jg-acts">
                <button type="button" className="btn jg-yes mo-press" onClick={onClose}>
                  {W.done}
                </button>
                {more && (
                  <button type="button" className="btn mo-press" onClick={() => void load()}>
                    {W.nextHand}
                  </button>
                )}
                {!mirror && (
                  <a className="btn mo-press" href={settingsAutomaticHref()}>
                    {W.changeLevel}
                  </a>
                )}
              </div>
            </section>
          </div>
          {rail}
        </div>
        {liveRegion}
      </div>
    );
  }

  const shown = line!;
  const front = (
    <>
      <div className="jg-kind-row">
        <SureMark state="auto" />
        <span className="soft sm">{autoKindWord(shown.kind)}</span>
      </div>
      <h3 className="jg-claim" id="jg-claim-h">
        {shown.name}
      </h3>
      <p className="jg-sub">
        {[shown.job, shown.when, W.detail(shown.level, shown.pass)].filter(Boolean).join(" · ")}
      </p>
      <div className="jg-srcs">
        <p className="jg-srcs-h">{W.sources(shown.sources)}</p>
        {shown.sourcesList.length ? (
          <ul>
            {shown.sourcesList.map((src, i) => (
              <li key={`${src.link}:${i}`}>
                <button type="button" className="lk jg-src" aria-expanded={openSrc.has(i)} onClick={() => toggleSrc(i)}>
                  {src.title}
                  {src.place ? `, ${src.place}` : ""}
                </button>
                {openSrc.has(i) && (
                  <div className="jg-quote mo-appear">
                    {src.passage && <blockquote>“{src.passage}”</blockquote>}
                    <button type="button" className="lk jg-paper" onClick={(e) => onOpenSource(src.link, e.currentTarget)}>
                      {W.openPaper(src.title)}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="soft sm">{W.noSources}</p>
        )}
      </div>
      <p className="jg-note" id="jg-card-note">
        {W.cardNote}
      </p>
    </>
  );

  const can = !mirror && !box;
  const ways: Partial<Record<Way, () => void>> = can
    ? { right: () => void rate("right"), left: () => void rate("wrong"), up: () => void rate("not_sure"), down: () => void rate("later") }
    : {};

  const reasons = box && (
    <section className={`jg-wrong-box mo-appear${box.kept ? " is-changed" : ""}`} aria-labelledby={box.kept ? "jg-changed-h" : "jg-wrong-h"}>
      <div className="jg-wrong-top">
        <div>
          <h3 id={box.kept ? "jg-changed-h" : "jg-wrong-h"} tabIndex={-1}>
            {box.kept ? W.changedHeading : W.wrongHeading}
          </h3>
          <p className="sm">{box.kept ? W.changedBody(box.line.name, box.kept) : W.wrongBody(box.line.name)}</p>
        </div>
        <div className="jg-acts">
          <button type="button" className="btn mo-press" onClick={() => void undo()}>
            {W.undo}
          </button>
          <button type="button" className="btn jg-tw mo-press" onClick={next}>
            {W.next}
          </button>
        </div>
      </div>
      <p className="soft sm jg-hint">{box.kept ? W.changedHint : W.reasonsHint}</p>
      <div className="jg-reasons" role="radiogroup" aria-label={box.kept ? W.changedReasonsLabel : W.reasonsLabel}>
        {AUTO_REASONS.map((r, i) => {
          const checked = box.reason === r;
          const stop = checked || (!box.reason && i === 0);
          return (
            <button
              key={r}
              type="button"
              className="jg-reason"
              role="radio"
              aria-checked={checked}
              tabIndex={stop ? 0 : -1}
              data-reason={r}
              onClick={() => pickReason(checked ? null : r)}
              onKeyDown={(e) => onReasonKey(e, i)}
            >
              {checked && (
                <svg className="jg-tick" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                  <path d="M3 8.5l3 3 7-7" />
                </svg>
              )}
              {JUDGE_REASON_LABEL[r]}
            </button>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="jg-root" onKeyDown={onRootKey}>
      {copyBanner}
      <div className="jg-wrap">
        <div className="jg-col">
          {backLink}
          <div className="jg-hd">
            <h2 className="jg-h1">{W.heading}</h2>
            <div className="jg-pos" role="img" aria-label={W.positionLabel(at + 1, lines.length)}>
              <span aria-hidden="true">{W.position(at + 1, lines.length)}</span>
              <span className="jg-dots" aria-hidden="true">
                {lines.map((l, i) => (
                  <i key={l.id} className={i <= at ? "on" : undefined} />
                ))}
              </span>
            </div>
          </div>

          {failure}

          <div className="jg-deck">
            <Deck
              ref={deck}
              cardId={CARD}
              keysOnCard
              front={front}
              back={null}
              backSide={1}
              under={at + 1 < lines.length}
              swaps={false}
              ways={ways}
              badges={can ? { right: W.right, left: W.wrong, up: W.notSure, down: W.later } : {}}
              frontLabel="jg-claim-h"
              frontDescribed="jg-card-note"
            />
          </div>

          <div className="jg-ans" role="group" aria-label={W.answers}>
            <button type="button" className="btn jg-yes mo-press" disabled={!can} onClick={(e) => (e.detail > 1 ? undefined : void rate("right"))}>
              {W.right}
            </button>
            <button type="button" className="btn mo-press" disabled={!can} onClick={(e) => (e.detail > 1 ? undefined : void rate("wrong"))}>
              {W.wrong}
            </button>
            <button type="button" className="btn mo-press" disabled={!can} onClick={(e) => (e.detail > 1 ? undefined : void rate("not_sure"))}>
              {W.notSure}
            </button>
            <button type="button" className="btn mo-press" disabled={!can} onClick={(e) => (e.detail > 1 ? undefined : void rate("later"))}>
              {W.later}
            </button>
          </div>

          <div className="jg-under">
            <p className="soft sm" id="jg-feedback" tabIndex={-1}>
              {saving ? W.saving : (feedback ?? "")}
            </p>
            {!box && judged.length > 0 && !mirror && (
              <button type="button" className="lk jg-undo" onClick={() => void undo()}>
                {W.undo}
              </button>
            )}
          </div>
          {!mirror && (
            <p className="jg-keys">
              {W.keys}{" "}
              {W.keyList.map((k, i) => (
                <span key={k}>
                  {i > 0 && " · "}
                  <b>{k}</b>
                </span>
              ))}
            </p>
          )}

          {reasons}
        </div>
        {rail}
      </div>
      {liveRegion}
    </div>
  );
}
