// Reusable "Which one is right?" question block (rt-18, Brief F: .pHive/design/career-questions).
// Handles all 6 card question kinds: dates, one_or_two, employer_spelling, source_no, version, which_stay.
// No side is ever preselected. Factual choices play waiting-yes (jc-join); "I don't know", "Later", and Undo play note-saved (jc-quiet).
import { useEffect, useId, useRef, useState } from "react";

import { ApiError, send, type Question as QuestionData } from "../api.ts";
import type { AnswerQuestionReply, TakeBackQuestionReply } from "../api/card-questions.ts";
import { CARD_WORDS, QUESTION_LEAD, sourceSays } from "./card-words.ts";

export interface QuestionProps {
  question: QuestionData;
  lineName?: string;
  readOnly?: boolean;
  onOpenSource?: (link: string, opener: HTMLElement) => void;
  onAnswered?: (reply: AnswerQuestionReply, choice: string) => void;
  onUndone?: (question: QuestionData) => void;
  /** Optional custom value saver for "Something else" (e.g., typing another date/value). */
  onSomethingElse?: (value: string) => Promise<void>;
  onSessionEnded?: () => void;
}

type QuestionPhase =
  | { kind: "open" }
  | { kind: "saving"; choice: string; label: string }
  | { kind: "saved_factual"; choice: string; label: string }
  | { kind: "saved_quiet"; choice: "unknown" | "later" }
  | { kind: "error"; choice: string; label: string; message: string; isCustom?: boolean };

const DATE_PATTERN = /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/;

function supportsSomethingElse(kind: QuestionData["kind"], hasHandler: boolean): boolean {
  if (hasHandler) return true;
  return kind === "dates" || kind === "employer_spelling" || kind === "version";
}

function somethingElseLabel(kind: QuestionData["kind"]): string {
  if (kind === "dates") return "Other dates (for example 2019 or 2019-03)";
  if (kind === "employer_spelling") return "Another employer name";
  if (kind === "version") return "Another certificate name";
  return "Your own answer";
}

export function Question({
  question,
  lineName,
  readOnly = false,
  onOpenSource,
  onAnswered,
  onUndone,
  onSomethingElse,
  onSessionEnded,
}: QuestionProps) {
  const uid = useId();
  const [phase, setPhase] = useState<QuestionPhase>({ kind: "open" });
  const [undoneNote, setUndoneNote] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customValue, setCustomValue] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const receiptRef = useRef<HTMLParagraphElement>(null);
  const otherBtnRef = useRef<HTMLButtonElement>(null);
  const customInputRef = useRef<HTMLInputElement>(null);
  const restoreOtherFocus = useRef(false);

  // Move focus cleanly to receipt after saving, or back to heading after Undo.
  useEffect(() => {
    if (phase.kind === "saved_factual" || phase.kind === "saved_quiet") {
      receiptRef.current?.focus();
    } else if (phase.kind === "open" && undoneNote) {
      headingRef.current?.focus();
    }
  }, [phase.kind, undoneNote]);

  // Focus input when "Something else" opens, or return focus to trigger when closed.
  useEffect(() => {
    if (customOpen) {
      customInputRef.current?.focus();
    } else if (restoreOtherFocus.current) {
      restoreOtherFocus.current = false;
      otherBtnRef.current?.focus();
    }
  }, [customOpen]);

  const submitChoice = async (choice: string, label: string) => {
    if (readOnly || phase.kind === "saving") return;
    setUndoneNote(false);
    setPhase({ kind: "saving", choice, label });
    try {
      const reply = await send<AnswerQuestionReply>("POST", "/api/career-cards/answer-question", {
        print: question.print,
        question: question.question,
        choice,
      });
      if (choice === "unknown" || choice === "later") {
        setPhase({ kind: "saved_quiet", choice });
      } else {
        setPhase({ kind: "saved_factual", choice, label });
      }
      onAnswered?.(reply, choice);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded?.();
        return;
      }
      const message =
        error instanceof ApiError && (error.code === "changed" || error.code === "decided")
          ? error.message
          : CARD_WORDS.couldNotSave;
      setPhase({ kind: "error", choice, label, message });
    }
  };

  const handleUndo = async () => {
    if (readOnly || undoing) return;
    setUndoing(true);
    try {
      await send<TakeBackQuestionReply>("POST", "/api/career-cards/answer-question", {
        print: question.print,
        question: question.question,
        takeBack: true,
      });
      setPhase({ kind: "open" });
      setUndoneNote(true);
      onUndone?.(question);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded?.();
        return;
      }
      setPhase({
        kind: "error",
        choice: "",
        label: "",
        message: CARD_WORDS.couldNotSave,
      });
    } finally {
      setUndoing(false);
    }
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customValue.trim();
    if (!trimmed) {
      setCustomError("Write your answer before saving.");
      customInputRef.current?.focus();
      return;
    }
    if (question.kind === "dates" && !DATE_PATTERN.test(trimmed)) {
      setCustomError("Use a year or month like 2019 or 2019-03.");
      customInputRef.current?.focus();
      return;
    }
    setCustomError(null);
    if (onSomethingElse) {
      setPhase({ kind: "saving", choice: "custom", label: trimmed });
      try {
        await onSomethingElse(trimmed);
        setCustomOpen(false);
        setPhase({ kind: "saved_factual", choice: "custom", label: trimmed });
      } catch (error) {
        if (error instanceof ApiError && error.code === "session_ended") {
          onSessionEnded?.();
          return;
        }
        setPhase({
          kind: "error",
          choice: trimmed,
          label: trimmed,
          message: CARD_WORDS.couldNotSave,
          isCustom: true,
        });
      }
      return;
    }
    // Fallback when no custom saver is wired: send "other" if available on this question, else show inline validation.
    if (question.choices.some((c) => c.choice === "other")) {
      setCustomOpen(false);
      await submitChoice("other", trimmed);
    } else {
      setCustomError("Pick one of the choices above, or choose I don't know or Later.");
    }
  };

  const closeCustom = () => {
    restoreOtherFocus.current = true;
    setCustomOpen(false);
    setCustomError(null);
  };

  const busy = phase.kind === "saving";
  const showOther = !readOnly && supportsSomethingElse(question.kind, Boolean(onSomethingElse));

  if (phase.kind === "saved_factual") {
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
              Saved: {phase.label}
            </p>
            <p className="soft">{CARD_WORDS.undoUntilLeave}</p>
            {phase.choice !== "custom" && (
              <button type="button" className="lk mo-press" disabled={undoing} onClick={() => void handleUndo()}>
                {CARD_WORDS.undo}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (phase.kind === "saved_quiet") {
    return (
      <div className="qb qb-done">
        <div className="jc-quiet mo-appear" role="status" aria-live="polite">
          <p ref={receiptRef} tabIndex={-1}>
            {phase.choice === "unknown" ? CARD_WORDS.notedUnknown : CARD_WORDS.notedLater}
          </p>
          <button type="button" className="lk mo-press" disabled={undoing} onClick={() => void handleUndo()}>
            {CARD_WORDS.undo}
          </button>
        </div>
      </div>
    );
  }

  return (
    <section
      className="qb"
      aria-labelledby={`${uid}-qh`}
      data-question-kind={question.kind}
    >
      <div className="qb-head">
        <h4 id={`${uid}-qh`} ref={headingRef} tabIndex={-1} className="qb-h">
          {CARD_WORDS.whichOne}
          {lineName && <span className="visually-hidden"> — {lineName}</span>}
        </h4>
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
          {phase.choice && (
            <button
              type="button"
              className="btn mo-press"
              onClick={() => {
                if (phase.isCustom && onSomethingElse) {
                  setCustomOpen(true);
                  setPhase({ kind: "open" });
                } else {
                  void submitChoice(phase.choice, phase.label);
                }
              }}
            >
              {CARD_WORDS.tryAgain}
            </button>
          )}
        </div>
      )}

      <div className="qb-sides">
        {question.choices.map((c) => {
          const btnText = c.choice === "other" ? c.label : `Choose ${c.label}`;
          return (
            <div key={c.choice} className="qb-side">
              <p className="qb-side-label">{c.label}</p>
              {c.sources.length > 0 && <p className="qb-side-count soft">{sourceSays(c.sources.length)}</p>}
              {c.sources.length > 0 && (
                <ul className="qb-quotes">
                  {c.sources.slice(0, 3).map((src, idx) => (
                    <li key={`${src.link}-${idx}`} className="qb-quote-item">
                      <blockquote className="qb-quote">{src.passage}</blockquote>
                      <div className="qb-quote-meta">
                        <span className="soft">{src.name ?? "Paper"}</span>
                        {onOpenSource && (
                          <button
                            type="button"
                            className="lk mo-press"
                            onClick={(e) => onOpenSource(src.link, e.currentTarget)}
                          >
                            {CARD_WORDS.openThePaper}
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {!readOnly && (
                <button
                  type="button"
                  className="btn mo-press qb-pick"
                  disabled={busy}
                  onClick={() => void submitChoice(c.choice, c.label)}
                >
                  {btnText}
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
            onClick={() => void submitChoice("unknown", CARD_WORDS.iDontKnow)}
          >
            {CARD_WORDS.iDontKnow}
          </button>
          <button
            type="button"
            className="lk mo-press"
            disabled={busy}
            onClick={() => void submitChoice("later", CARD_WORDS.later)}
          >
            {CARD_WORDS.later}
          </button>
        </div>
      )}

      {!readOnly && customOpen && (
        <form
          className="qb-custom mo-appear"
          onSubmit={(e) => void handleCustomSubmit(e)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              closeCustom();
            }
          }}
        >
          <label htmlFor={`${uid}-custom`}>{somethingElseLabel(question.kind)}</label>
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
            <button type="submit" className="btn mo-press" disabled={busy}>
              {CARD_WORDS.saveValue}
            </button>
            <button type="button" className="lk mo-press" onClick={closeCustom}>
              {CARD_WORDS.cancel}
            </button>
          </div>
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
