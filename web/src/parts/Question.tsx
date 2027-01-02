// Reusable "Which one is right?" question block (rt-18, Brief F: .pHive/design/career-questions).
// Handles all 6 card question kinds: dates, one_or_two, employer_spelling, source_no, version, which_stay.
// No side is ever preselected. Factual choices play waiting-yes (jc-join); "I don't know", "Later", and Undo play note-saved (jc-quiet).
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { ApiError, send, type Question as QuestionData } from "../api.ts";
import type { AnswerQuestionReply, TakeBackQuestionReply } from "../api/card-questions.ts";
import { CARD_WORDS, isOwnWord, ownDates, papersOf, parseCustomDateInput, pickedWords, pickWords, QUESTION_LEAD, showAllSources, sourceSays, undoFailedWords, youChoseWords } from "./card-words.ts";
import { SwitchedOff } from "./SwitchedOff.tsx";

export type QuestionSavedPhase =
  | { kind: "saved_factual"; choice: string; label: string }
  | { kind: "saved_quiet"; choice: "unknown" | "later" };

export interface QuestionReceiptProps {
  question: QuestionData;
  saved: QuestionSavedPhase;
  /** What was asked about, where nothing around the receipt says so. */
  about?: ReactNode;
  readOnly?: boolean;
  /** Focus the receipt immediately on mount (used when Question transitions to saved). */
  autoFocus?: boolean;
  /** Focus the receipt on mount only if focus was dropped to body during a live card refresh. */
  autoFocusIfLost?: boolean;
  onUndone?: (question: QuestionData) => void;
  onSessionEnded?: () => void;
}

/**
 * Receipt and Undo control for an answered question (both inline inside Question and persisted
 * on JobCard across live card refreshes). Keeps a dedicated undo-error state so Try again
 * strictly retries Undo, never Save.
 */
export function QuestionReceipt({
  question,
  saved,
  about,
  readOnly = false,
  autoFocus = false,
  autoFocusIfLost = false,
  onUndone,
  onSessionEnded,
}: QuestionReceiptProps) {
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const receiptRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (autoFocus) {
      receiptRef.current?.focus();
    } else if (autoFocusIfLost && (!document.activeElement || document.activeElement === document.body)) {
      receiptRef.current?.focus();
    }
  }, [autoFocus, autoFocusIfLost]);

  const canUndo = !readOnly;

  const runUndo = async () => {
    if (undoing || !canUndo) return;
    setUndoing(true);
    try {
      try {
        await send<TakeBackQuestionReply>("POST", "/api/career-cards/answer-question", {
          print: question.print,
          question: question.question,
          takeBack: true,
        });
      } catch (error) {
        if (error instanceof ApiError && error.code === "session_ended") {
          onSessionEnded?.();
          return;
        }
        // What rests on the answer now is said as it is; anything else just did not work.
        setUndoError(error instanceof ApiError && error.code === "decided" ? error.message : undoFailedWords(0, 1, 1));
        return;
      }

      setUndoError(null);
      onUndone?.(question);
    } finally {
      setUndoing(false);
    }
  };

  if (saved.kind === "saved_factual") {
    return (
      <div className="qb qb-done">
        <div className="jc-join mo-still" role="status" aria-live="polite">
          <span className="jc-join-mark mo-meet" aria-hidden="true">
            <svg className="jc-tick mo-tick" viewBox="0 0 20 20" width="20" height="20" focusable="false">
              <path pathLength={1} d="M4 10.5l4 4 8-8.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <div className="jc-join-body">
            <p ref={receiptRef} tabIndex={-1} className="jc-join-h">
              Saved: {saved.label}
            </p>
            {about && <p className="qb-about">{about}</p>}
            <p className="soft">{CARD_WORDS.undoUntilLeave}</p>
            {canUndo && !undoError && (
              <button type="button" className="lk mo-press" disabled={undoing} onClick={() => void runUndo()}>
                {CARD_WORDS.undo}
              </button>
            )}
          </div>
        </div>
        {undoError && (
          <div className="qb-err" role="alert">
            <p>{undoError}</p>
            <button type="button" className="btn mo-press" disabled={undoing} onClick={() => void runUndo()}>
              {CARD_WORDS.tryAgain}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="qb qb-done">
      <div className="jc-quiet mo-appear" role="status" aria-live="polite">
        <p ref={receiptRef} tabIndex={-1}>
          {saved.choice === "unknown" ? CARD_WORDS.notedUnknown : CARD_WORDS.notedLater}
        </p>
        {about && <p className="qb-about">{about}</p>}
        {canUndo && !undoError && (
          <button type="button" className="lk mo-press" disabled={undoing} onClick={() => void runUndo()}>
            {CARD_WORDS.undo}
          </button>
        )}
      </div>
      {undoError && (
        <div className="qb-err" role="alert">
          <p>{undoError}</p>
          <button type="button" className="btn mo-press" disabled={undoing} onClick={() => void runUndo()}>
            {CARD_WORDS.tryAgain}
          </button>
        </div>
      )}
    </div>
  );
}

export interface QuestionProps {
  question: QuestionData;
  lineName?: string;
  readOnly?: boolean;
  initialUndoneNote?: boolean;
  /** Already answered as it comes: its receipt, drawn in another place than before. */
  initialSaved?: QuestionSavedPhase;
  onOpenSource?: (link: string, opener: HTMLElement) => void;
  onAnswered?: (reply: AnswerQuestionReply, choice: string, label: string) => void;
  onUndone?: (question: QuestionData) => void;
  onSessionEnded?: () => void;
  /** The heading's level where it stands: a card's line has 4, Home 3. */
  level?: 3 | 4 | 5;
  /** Other words than "Which one is right?". */
  heading?: string;
  /** What it is about, under the heading, where no line above it says so. */
  about?: ReactNode;
  /** The number a source has on the page around it. */
  numberOf?: (link: string) => number | undefined;
  /** Comes in place of others the owner asked for: the focus goes to its heading. */
  focusOnMount?: boolean;
  /** An answer is on its way: the question must stay where it is. */
  onSaving?: () => void;
  /** Dates are typed and not sent yet, or not any more. */
  onTyped?: (typed: boolean) => void;
  /** It was not saved. `stale`: something changed since it was read, so it should be read again. */
  onNotSaved?: (message: string, stale: boolean) => void;
}

const changedMeanwhile = (error: unknown): boolean => error instanceof ApiError && (error.code === "changed" || error.code === "decided");

type QuestionPhase =
  | { kind: "open" }
  | { kind: "saving"; choice: string; label: string }
  | QuestionSavedPhase
  | { kind: "error"; answer: Answer; label: string; picked: string; message: string };

/** One of the choices, or dates they typed. `label` is what the receipt says was taken. */
type Answer = { choice: string } | { dates: { from?: string; to?: string | null } };
/** The choice a receipt names when the owner typed the dates. */
const OWN = "own";

const QUOTES_FIRST = 3;

/** What the papers of one side say: three at first, and every one of them can be opened. */
function Quotes({ sources, numberOf, onOpenSource }: { sources: QuestionData["choices"][number]["sources"] } & Pick<QuestionProps, "numberOf" | "onOpenSource">) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    // The button is gone: the focus goes to the first paper it brought.
    if (all) (list.current?.children[QUOTES_FIRST]?.querySelector("button") as HTMLElement | null)?.focus();
  }, [all]);
  return (
    <>
      <ul className="qb-quotes" ref={list}>
        {(all ? sources : sources.slice(0, QUOTES_FIRST)).map((src, idx) => {
          const n = numberOf?.(src.link);
          return (
            <li key={`${src.link}-${idx}`} className="qb-quote-item">
              {n !== undefined && <span className="pg-src-n">{n}</span>}
              <blockquote className="qb-quote">{src.passage}</blockquote>
              <div className="qb-quote-meta">
                <span className="soft">{isOwnWord(src.link) ? CARD_WORDS.ownWord : (src.name ?? "Paper")}</span>
                {onOpenSource && !isOwnWord(src.link) && (
                  <button type="button" className="lk mo-press" onClick={(e) => onOpenSource(src.link, e.currentTarget)}>
                    {CARD_WORDS.openThePaper}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!all && sources.length > QUOTES_FIRST && (
        <button type="button" className="lk mo-press qb-all" onClick={() => setAll(true)}>
          {showAllSources(sources.length)}
        </button>
      )}
    </>
  );
}

export function Question({
  question,
  lineName,
  readOnly = false,
  initialUndoneNote = false,
  initialSaved,
  onOpenSource,
  onAnswered,
  onUndone,
  onSessionEnded,
  level = 4,
  heading = CARD_WORDS.whichOne,
  about,
  numberOf,
  focusOnMount = false,
  onSaving,
  onTyped,
  onNotSaved,
}: QuestionProps) {
  const uid = useId();
  const Heading = `h${level}` as const;
  const [phase, setPhase] = useState<QuestionPhase>(initialSaved ?? { kind: "open" });
  const moved = useRef(Boolean(initialSaved));
  const [undoneNote, setUndoneNote] = useState(initialUndoneNote);
  const [customOpen, setCustomOpen] = useState(false);
  const [customValue, setCustomValue] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const otherBtnRef = useRef<HTMLButtonElement>(null);
  const customInputRef = useRef<HTMLInputElement>(null);
  const restoreOtherFocus = useRef(false);

  // Move focus cleanly back to heading after Undo.
  useEffect(() => {
    if (phase.kind === "open" && undoneNote) {
      headingRef.current?.focus();
    }
  }, [phase.kind, undoneNote]);

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus();
    // Only as it comes: a later render must not pull the focus back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Focus input when "Something else" opens, or return focus to trigger when closed.
  useEffect(() => {
    if (customOpen) {
      customInputRef.current?.focus();
    } else if (restoreOtherFocus.current) {
      restoreOtherFocus.current = false;
      otherBtnRef.current?.focus();
    }
  }, [customOpen]);

  const typed = customOpen && customValue.trim() !== "";
  const told = useRef({ typed: false, onTyped });
  told.current.onTyped = onTyped;
  useEffect(() => {
    if (told.current.typed === typed) return;
    told.current.typed = typed;
    told.current.onTyped?.(typed);
  }, [typed]);

  const submit = async (answer: Answer, label: string, picked = label) => {
    if (readOnly || phase.kind === "saving") return;
    const choice = "choice" in answer ? answer.choice : OWN;
    setUndoneNote(false);
    setPhase({ kind: "saving", choice, label });
    onSaving?.();
    try {
      const reply = await send<AnswerQuestionReply>("POST", "/api/career-cards/answer-question", { print: question.print, question: question.question, ...answer });
      setCustomOpen(false);
      setPhase(choice === "unknown" || choice === "later" ? { kind: "saved_quiet", choice } : { kind: "saved_factual", choice, label });
      onAnswered?.(reply, choice, label);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded?.();
        return;
      }
      // What they typed does not fit: said at the field, where they can change it.
      if (choice === OWN && error instanceof ApiError && error.code === "bad_request") {
        setPhase({ kind: "open" });
        setCustomError(error.message);
        customInputRef.current?.focus();
        onNotSaved?.(error.message, false);
        return;
      }
      const stale = changedMeanwhile(error);
      const message = stale ? (error as ApiError).message : CARD_WORDS.couldNotSave;
      // The screen around it says once that this came too late, and reads it again: nothing here to try once more.
      if (stale && onNotSaved) setPhase({ kind: "open" });
      else setPhase({ kind: "error", answer, label, picked, message });
      onNotSaved?.(message, stale);
    }
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customValue.trim(), typed = parseCustomDateInput(trimmed);
    const own = typed ? ownDates(question.ends, typed) : null;
    const wrong = !trimmed ? "Write your answer before saving." : !own ? CARD_WORDS.datesLike : "missing" in own ? own.missing : null;
    setCustomError(wrong);
    if (wrong || !own || "missing" in own) {
      customInputRef.current?.focus();
      return;
    }
    void submit({ dates: own.dates }, own.label, trimmed);
  };

  const closeCustom = () => {
    restoreOtherFocus.current = true;
    setCustomOpen(false);
    setCustomError(null);
  };

  const busy = phase.kind === "saving";
  // Only dates can be something else than what the sources say: they are two fixed fields, and nobody has to read them.
  // What was typed stays when the twin becomes a copy meanwhile: only the button is off.
  const showOther = question.kind === "dates";

  if (phase.kind === "saved_factual" || phase.kind === "saved_quiet") {
    return (
      <QuestionReceipt
        question={question}
        saved={phase}
        about={about}
        readOnly={readOnly}
        autoFocus={!moved.current}
        autoFocusIfLost
        onUndone={(q) => {
          moved.current = false;
          setPhase({ kind: "open" });
          setUndoneNote(true);
          onUndone?.(q);
        }}
        onSessionEnded={onSessionEnded}
      />
    );
  }

  return (
    <section
      className="qb"
      aria-labelledby={`${uid}-qh`}
      data-question-kind={question.kind}
    >
      <div className="qb-head">
        <Heading id={`${uid}-qh`} ref={headingRef} tabIndex={-1} className="qb-h">
          {heading}
          {lineName && <span className="visually-hidden"> — {lineName}</span>}
        </Heading>
        {about && <p className="qb-about">{about}</p>}
        <p className="qb-lead soft">{QUESTION_LEAD[question.kind]}</p>
      </div>

      {undoneNote && (
        <p className="jc-quiet mo-appear" role="status" aria-live="polite">
          {CARD_WORDS.undone}
        </p>
      )}

      {phase.kind === "error" && (
        <div className="qb-err" role="alert">
          <p>{phase.message}</p>
          <p>{youChoseWords(phase.picked)}</p>
          <button type="button" className="btn mo-press" disabled={readOnly} onClick={() => void submit(phase.answer, phase.label, phase.picked)}>
            {CARD_WORDS.tryAgain}
          </button>
        </div>
      )}

      <div className="qb-sides">
        {question.choices.map((c) => {
          return (
            <div key={c.choice} className="qb-side">
              <p className="qb-side-label">{c.label}</p>
              {c.yours && <p className="qb-side-count">{CARD_WORDS.yourAnswer}</p>}
              {papersOf(c.sources) > 0 && <p className="qb-side-count soft">{c.unsaid ? CARD_WORDS.noneNamesTheYear : sourceSays(papersOf(c.sources))}</p>}
              {c.sources.length > 0 && <Quotes sources={c.sources} numberOf={numberOf} onOpenSource={onOpenSource} />}
              {!readOnly && (
                <button
                  type="button"
                  className="btn mo-press qb-pick"
                  disabled={busy}
                  onClick={() => void submit({ choice: c.choice }, pickedWords(question.kind, c.choice, c.label), c.label)}
                >
                  {pickWords(question.kind, c.choice, c.label)}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {!readOnly && (
        <div className="qb-more">
          {showOther && !customOpen && (
            <button
              ref={otherBtnRef}
              type="button"
              className="lk mo-press"
              disabled={busy}
              onClick={() => setCustomOpen(true)}
            >
              {CARD_WORDS.somethingElse}
            </button>
          )}
          <button
            type="button"
            className="lk mo-press"
            disabled={busy}
            onClick={() => void submit({ choice: "unknown" }, CARD_WORDS.iDontKnow)}
          >
            {CARD_WORDS.iDontKnow}
          </button>
          <button
            type="button"
            className="lk mo-press"
            disabled={busy}
            onClick={() => void submit({ choice: "later" }, CARD_WORDS.later)}
          >
            {CARD_WORDS.later}
          </button>
        </div>
      )}

      {showOther && customOpen && (
        <form
          className="qb-custom mo-appear"
          onSubmit={handleCustomSubmit}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              closeCustom();
            }
          }}
        >
          <label htmlFor={`${uid}-custom`}>{CARD_WORDS.otherDates}</label>
          <div className="qb-custom-row">
            <input
              id={`${uid}-custom`}
              ref={customInputRef}
              type="text"
              value={customValue}
              onChange={(e) => {
                setCustomValue(e.target.value);
                if (customError) setCustomError(null);
              }}
              aria-invalid={customError ? "true" : undefined}
              aria-describedby={customError ? `${uid}-custom-err` : undefined}
            />
            <button type="submit" className="btn mo-press" disabled={busy || readOnly} aria-describedby={readOnly ? `${uid}-off` : undefined}>
              {CARD_WORDS.saveValue}
            </button>
            <button type="button" className="lk mo-press" onClick={closeCustom}>
              {CARD_WORDS.cancel}
            </button>
          </div>
          <SwitchedOff id={`${uid}-off`} off={readOnly} />
          {customError && (
            <p id={`${uid}-custom-err`} role="alert" className="qb-custom-err">
              {customError}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
