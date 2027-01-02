// First-time Home notice after the first automatic pass takes in lines (rt-28b, Brief D).
// Exact notice text:
// "<N> lines were taken in automatically, because your papers say so. None of it counts as your yes. Look · Undo all · Turn off"
// Goes away after Look, Undo all, Turn off, or Close and never comes back for that pass.
// Zero inline styling; zero waiting-yes / mo-meet / mo-tick motion.
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, send } from "../api.ts";
import type { AutoAgain, AutoLog, AutoNoticeInfo, AutoSetResult, AutoUndo, LeftLine } from "../api/passes.ts";
import { settingsAutomaticHref, waitingAutoHref } from "../route.ts";
import { SureMark } from "./Marks.tsx";
import { AUTO_NOTICE_WORDS } from "./states.ts";

const STEP_SIZE = 50;

type Phase = "loading" | "gone" | "notice" | "undo-ask" | "undoing" | "undo-done" | "turned-off";
type RetryAction = "undo" | "off" | "again" | "close";

function summarizeReasons(kept: readonly LeftLine[]): string {
  const counts = new Map<string, number>();
  for (const item of kept) {
    const reason = item.reason.trim() || "you worked on it since";
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([reason, count]) => (counts.size === 1 ? reason : `${count.toLocaleString("en")} ${reason}`))
    .join("; ");
}

export function AutoNotice({
  mirror,
  onSessionEnded,
  onChanged,
}: {
  mirror: boolean;
  onSessionEnded: () => void;
  onChanged?: () => void;
}) {
  const [phase, setPhase] = useState<Phase>(mirror ? "gone" : "loading");
  const [notice, setNotice] = useState<AutoNoticeInfo | null>(null);
  const [undoProgress, setUndoProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [undoAcc, setUndoAcc] = useState<{ undone: number; kept: LeftLine[]; press: string | null }>({
    undone: 0,
    kept: [],
    press: null,
  });
  const [undoResult, setUndoResult] = useState<{ undone: number; kept: LeftLine[]; press: string | null } | null>(null);
  const [noticeAnswered, setNoticeAnswered] = useState(false);
  const [againNote, setAgainNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorState, setErrorState] = useState<{ title: string; body: string; retry: RetryAction } | null>(null);
  const [liveMsg, setLiveMsg] = useState("");

  const headRef = useRef<HTMLHeadingElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const undoBtnRef = useRef<HTMLButtonElement | null>(null);

  const announce = useCallback((msg: string) => {
    setLiveMsg("");
    queueMicrotask(() => setLiveMsg(msg));
  }, []);

  useEffect(() => {
    if (mirror) {
      setPhase("gone");
      return;
    }
    let live = true;
    get<AutoLog>("/api/auto", { limit: 1 })
      .then((log) => {
        if (!live) return;
        if (log.open && log.notice && log.notice.taken > 0) {
          setNotice(log.notice);
          setPhase("notice");
        } else {
          setPhase("gone");
        }
      })
      .catch((error) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
        setPhase("gone");
      });
    return () => {
      live = false;
    };
  }, [mirror, onSessionEnded]);

  const markAnswered = useCallback(async (pass: number) => {
    await send<{ ok: true; pass: number }>("POST", "/api/auto/notice", { pass });
    setNoticeAnswered(true);
  }, []);

  const focusHomeHeading = () => {
    queueMicrotask(() => {
      document.getElementById("home-h")?.focus({ preventScroll: true });
    });
  };

  const handleClose = useCallback(async () => {
    if (!notice || busy) return;
    if (noticeAnswered) {
      setPhase("gone");
      announce("Notice closed.");
      focusHomeHeading();
      return;
    }
    setBusy(true);
    setErrorState(null);
    try {
      await markAnswered(notice.pass);
      setPhase("gone");
      announce("Notice closed.");
      focusHomeHeading();
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setErrorState({
        title: error instanceof ApiError ? error.message : AUTO_NOTICE_WORDS.failedTitle,
        body: AUTO_NOTICE_WORDS.failedBody,
        retry: "close",
      });
    } finally {
      setBusy(false);
    }
  }, [announce, busy, markAnswered, notice, noticeAnswered, onSessionEnded]);

  const handleLook = useCallback(() => {
    if (!notice) return;
    void markAnswered(notice.pass).catch(() => undefined);
    setPhase("gone");
  }, [markAnswered, notice]);

  const openUndoAsk = useCallback(() => {
    setErrorState(null);
    setPhase("undo-ask");
    queueMicrotask(() => cancelRef.current?.focus());
  }, []);

  const cancelUndoAsk = useCallback(() => {
    setErrorState(null);
    setPhase("notice");
    queueMicrotask(() => undoBtnRef.current?.focus());
  }, []);

  const confirmUndo = useCallback(async () => {
    if (!notice || busy) return;
    setBusy(true);
    setErrorState(null);
    setPhase("undoing");
    let press: string | undefined = undoAcc.press ?? undefined;
    let totalUndone = undoAcc.undone;
    const allKept: LeftLine[] = [...undoAcc.kept];
    const seenKept = new Set<number>(allKept.map((k) => k.id));
    setUndoProgress({ done: totalUndone + allKept.length, total: notice.taken });
    try {
      for (;;) {
        const res = await send<AutoUndo>("POST", "/api/auto/undo", {
          pass: notice.pass,
          limit: STEP_SIZE,
          ...(press ? { press } : {}),
        });
        press = res.press || press;
        totalUndone += res.undone.length;
        for (const k of res.kept) {
          if (!seenKept.has(k.id)) {
            seenKept.add(k.id);
            allKept.push(k);
          }
        }
        setUndoAcc({ undone: totalUndone, kept: [...allKept], press: press ?? null });
        setUndoProgress({ done: totalUndone + allKept.length, total: notice.taken });
        if (res.left <= 0) break;
        if (res.undone.length === 0 && res.kept.length === 0) {
          throw new Error(AUTO_NOTICE_WORDS.failedTitle);
        }
      }
      try {
        await markAnswered(notice.pass);
      } catch (error) {
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      }
      setUndoAcc({ undone: 0, kept: [], press: null });
      setUndoResult({ undone: totalUndone, kept: allKept, press: press ?? null });
      setAgainNote(null);
      setPhase("undo-done");
      onChanged?.();
      queueMicrotask(() => headRef.current?.focus());
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      if (totalUndone > 0) onChanged?.();
      setPhase("undo-ask");
      setErrorState({
        title: error instanceof ApiError ? error.message : AUTO_NOTICE_WORDS.failedTitle,
        body: totalUndone > 0 ? AUTO_NOTICE_WORDS.undoPartialBody(totalUndone) : AUTO_NOTICE_WORDS.failedBody,
        retry: "undo",
      });
    } finally {
      setBusy(false);
    }
  }, [busy, markAnswered, notice, onChanged, onSessionEnded, undoAcc]);

  const handleTurnOff = useCallback(async () => {
    if (!notice || busy) return;
    setBusy(true);
    setErrorState(null);
    try {
      await send<AutoSetResult>("POST", "/api/auto/set", { enabled: false });
      try {
        await markAnswered(notice.pass);
      } catch (error) {
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      }
      setPhase("turned-off");
      queueMicrotask(() => headRef.current?.focus());
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setErrorState({
        title: error instanceof ApiError ? error.message : AUTO_NOTICE_WORDS.failedTitle,
        body: AUTO_NOTICE_WORDS.failedBody,
        retry: "off",
      });
    } finally {
      setBusy(false);
    }
  }, [busy, markAnswered, notice, onSessionEnded]);

  const handleTakeAgain = useCallback(async () => {
    if (!notice || !undoResult || busy) return;
    setBusy(true);
    setErrorState(null);
    try {
      const body = undoResult.press ? { press: undoResult.press } : { pass: notice.pass };
      const res = await send<AutoAgain>("POST", "/api/auto/again", body);
      const msg = AUTO_NOTICE_WORDS.takenAgainNote(res.taken);
      setAgainNote(msg);
      announce(msg);
      onChanged?.();
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setErrorState({
        title: error instanceof ApiError ? error.message : AUTO_NOTICE_WORDS.failedTitle,
        body: AUTO_NOTICE_WORDS.failedBody,
        retry: "again",
      });
    } finally {
      setBusy(false);
    }
  }, [announce, busy, notice, onChanged, onSessionEnded, undoResult]);

  const handleRetry = useCallback(() => {
    const action = errorState?.retry;
    if (action === "undo") void confirmUndo();
    else if (action === "off") void handleTurnOff();
    else if (action === "again") void handleTakeAgain();
    else if (action === "close") void handleClose();
  }, [confirmUndo, errorState, handleClose, handleTakeAgain, handleTurnOff]);

  if (phase === "loading" || phase === "gone" || !notice) return null;

  return (
    <section
      className="home-notice-wrap"
      aria-labelledby="auto-notice-h"
      onKeyDown={(e) => {
        if (e.key === "Escape" && phase === "undo-ask" && !busy) {
          e.preventDefault();
          cancelUndoAsk();
        }
      }}
    >
      <p className="visually-hidden" role="status" aria-live="polite">
        {liveMsg}
      </p>

      {phase === "notice" && (
        <div className="auto-notice">
          <div className="auto-notice-head">
            <h2 id="auto-notice-h" ref={headRef} tabIndex={-1}>
              <SureMark state="auto" />
            </h2>
            <button
              type="button"
              className="auto-notice-close"
              aria-label={AUTO_NOTICE_WORDS.closeLabel}
              disabled={busy}
              onClick={() => void handleClose()}
            >
              {AUTO_NOTICE_WORDS.close}
            </button>
          </div>
          <p className="auto-notice-body">
            <strong>{AUTO_NOTICE_WORDS.lead(notice.taken)}</strong>
            {AUTO_NOTICE_WORDS.rest(notice.taken, notice.answered)}
          </p>
          <div className="auto-notice-acts">
            <a className="lk" href={waitingAutoHref()} onClick={handleLook}>
              {AUTO_NOTICE_WORDS.look}
            </a>
            <span className="auto-notice-sep" aria-hidden="true">
              ·
            </span>
            <button ref={undoBtnRef} type="button" className="lk" disabled={busy} onClick={openUndoAsk}>
              {AUTO_NOTICE_WORDS.undoAll}
            </button>
            <span className="auto-notice-sep" aria-hidden="true">
              ·
            </span>
            <button type="button" className="lk quiet" disabled={busy} onClick={() => void handleTurnOff()}>
              {AUTO_NOTICE_WORDS.turnOff}
            </button>
          </div>
          {errorState && (
            <div className="auto-err mo-appear" role="alert">
              <div className="ae-title">{errorState.title}</div>
              <p>{errorState.body}</p>
              <button type="button" className="btn mo-press" disabled={busy} onClick={handleRetry}>
                {AUTO_NOTICE_WORDS.tryAgain}
              </button>
            </div>
          )}
        </div>
      )}

      {phase === "undo-ask" && (
        <div className="auto-notice mo-appear">
          <div className="auto-notice-head">
            <h2 id="auto-notice-h" ref={headRef} tabIndex={-1}>
              {AUTO_NOTICE_WORDS.undoAskHeading(notice.taken)}
            </h2>
            <button
              type="button"
              className="auto-notice-close"
              aria-label={AUTO_NOTICE_WORDS.closeLabel}
              disabled={busy}
              onClick={() => void handleClose()}
            >
              {AUTO_NOTICE_WORDS.close}
            </button>
          </div>
          <p className="auto-notice-body">{AUTO_NOTICE_WORDS.undoAskBody}</p>
          <div className="auto-acts auto-notice-foot">
            <button ref={cancelRef} type="button" className="btn mo-press" disabled={busy} onClick={cancelUndoAsk}>
              {AUTO_NOTICE_WORDS.cancel}
            </button>
            <button type="button" className="btn mo-press" disabled={busy} onClick={() => void confirmUndo()}>
              {AUTO_NOTICE_WORDS.undoConfirm(notice.taken)}
            </button>
          </div>
          {errorState && (
            <div className="auto-err mo-appear" role="alert">
              <div className="ae-title">{errorState.title}</div>
              <p>{errorState.body}</p>
              <button type="button" className="btn mo-press" disabled={busy} onClick={handleRetry}>
                {AUTO_NOTICE_WORDS.tryAgain}
              </button>
            </div>
          )}
        </div>
      )}

      {phase === "undoing" && (
        <div className="auto-notice mo-appear" role="status">
          <div className="auto-notice-head">
            <h2 id="auto-notice-h" ref={headRef} tabIndex={-1}>
              {AUTO_NOTICE_WORDS.undoingHeading(undoProgress.done, undoProgress.total)}
            </h2>
          </div>
          <p className="auto-notice-body">{AUTO_NOTICE_WORDS.undoingBody}</p>
        </div>
      )}

      {phase === "undo-done" && undoResult && (
        <div className="auto-notice mo-appear" role="status">
          <div className="auto-notice-head">
            <h2 id="auto-notice-h" ref={headRef} tabIndex={-1}>
              {AUTO_NOTICE_WORDS.undoDoneHeading(undoResult.undone)}
            </h2>
            <button
              type="button"
              className="auto-notice-close"
              aria-label={AUTO_NOTICE_WORDS.closeLabel}
              disabled={busy}
              onClick={() => void handleClose()}
            >
              {AUTO_NOTICE_WORDS.close}
            </button>
          </div>
          <p className="auto-notice-body">
            {AUTO_NOTICE_WORDS.wentBack(undoResult.undone)}{" "}
            {undoResult.kept.length > 0 ? (
              <strong>{AUTO_NOTICE_WORDS.stayedSome(undoResult.kept.length, summarizeReasons(undoResult.kept))}</strong>
            ) : (
              AUTO_NOTICE_WORDS.stayedNone
            )}
          </p>
          {againNote && <p className="auto-notice-body">{againNote}</p>}
          <div className="auto-acts auto-notice-foot">
            {!againNote && undoResult.undone > 0 && (
              <button type="button" className="btn mo-press" disabled={busy} onClick={() => void handleTakeAgain()}>
                {AUTO_NOTICE_WORDS.takeAgain}
              </button>
            )}
            <a className="lk" href={waitingAutoHref()}>
              {AUTO_NOTICE_WORDS.openList}
            </a>
          </div>
          {errorState && (
            <div className="auto-err mo-appear" role="alert">
              <div className="ae-title">{errorState.title}</div>
              <p>{errorState.body}</p>
              <button type="button" className="btn mo-press" disabled={busy} onClick={handleRetry}>
                {AUTO_NOTICE_WORDS.tryAgain}
              </button>
            </div>
          )}
        </div>
      )}

      {phase === "turned-off" && (
        <div className="auto-notice mo-appear" role="status">
          <div className="auto-notice-head">
            <h2 id="auto-notice-h" ref={headRef} tabIndex={-1}>
              {AUTO_NOTICE_WORDS.turnedOffHeading}
            </h2>
            <button
              type="button"
              className="auto-notice-close"
              aria-label={AUTO_NOTICE_WORDS.closeLabel}
              disabled={busy}
              onClick={() => void handleClose()}
            >
              {AUTO_NOTICE_WORDS.close}
            </button>
          </div>
          <p className="auto-notice-body">{AUTO_NOTICE_WORDS.turnedOffBody}</p>
          <div className="auto-acts auto-notice-foot">
            <a className="lk" href={waitingAutoHref()}>
              {AUTO_NOTICE_WORDS.openAuto}
            </a>
            <a className="lk" href={settingsAutomaticHref()}>
              {AUTO_NOTICE_WORDS.settings}
            </a>
          </div>
          {errorState && (
            <div className="auto-err mo-appear" role="alert">
              <div className="ae-title">{errorState.title}</div>
              <p>{errorState.body}</p>
              <button type="button" className="btn mo-press" disabled={busy} onClick={handleRetry}>
                {AUTO_NOTICE_WORDS.tryAgain}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
