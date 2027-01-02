// Automatic acceptance switch and level selector in Settings (#automatic, rt-28b, Brief D).
// On by default at careful; wide previews how many more lines it would take before taking anything.
// Zero inline styling; zero waiting-yes / mo-meet / mo-tick motion.
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, send, type Status } from "../api.ts";
import { useFollow } from "../follow.ts";
import type { AutoLevel, AutoLog, AutoLook, AutoPass, AutoSetResult } from "../api/passes.ts";
import { settingsAutomaticHref, waitingAutoHref } from "../route.ts";
import { MarkKey } from "./Marks.tsx";
import { lessMotion } from "./Opening.tsx";
import { AUTO_SWITCH_WORDS } from "./states.ts";
import { day } from "./Turns.tsx";

type LookExample = AutoLook["examples"][number];

function formatExample(ex: LookExample): string {
  const showEmployer = Boolean(ex.employer) && ex.kind !== "employer" && !ex.name.toLowerCase().includes(ex.employer.toLowerCase());
  const base = showEmployer ? `${ex.name} at ${ex.employer}` : ex.name;
  const dates = ex.from && ex.to ? `, ${ex.from}–${ex.to}` : ex.from ? `, from ${ex.from}` : ex.to ? `, until ${ex.to}` : "";
  const srcs = ex.sources === 1 ? "1 source" : `${ex.sources.toLocaleString("en")} sources`;
  return `${base}${dates} (${srcs})`;
}

type RetryAction =
  | { kind: "load" }
  | { kind: "toggle"; next: boolean }
  | { kind: "careful" }
  | { kind: "applyWide" }
  | { kind: "runWide" }
  | { kind: "runPass" };

export function AutoSwitch({ focusNow = false, onSessionEnded }: { focusNow?: boolean; onSessionEnded: () => void }) {
  const [phase, setPhase] = useState<"loading" | "ready" | "hidden" | "load_error">("loading");
  const [mirror, setMirror] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [level, setLevel] = useState<AutoLevel>("careful");
  const [offSince, setOffSince] = useState<string | null>(null);
  const [carefulLook, setCarefulLook] = useState<AutoLook | null>(null);
  const [wideLook, setWideLook] = useState<AutoLook | null>(null);
  const [pendingWide, setPendingWide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [liveMsg, setLiveMsg] = useState("");
  const [errorState, setErrorState] = useState<{ title: string; body: string; retry: RetryAction } | null>(null);

  const sectionRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const switchRef = useRef<HTMLButtonElement | null>(null);
  const carefulRef = useRef<HTMLButtonElement | null>(null);
  const wideRef = useRef<HTMLButtonElement | null>(null);
  const landedRef = useRef(false);
  const pendingFocusRef = useRef<"switch" | "careful" | "wide" | null>(null);

  useEffect(() => {
    if (busy || !pendingFocusRef.current) return;
    const which = pendingFocusRef.current;
    pendingFocusRef.current = null;
    const el = which === "switch" ? switchRef.current : which === "careful" ? carefulRef.current : wideRef.current;
    el?.focus();
  }, [busy, enabled, level, pendingWide, errorState]);

  const announce = useCallback((msg: string) => {
    setLiveMsg("");
    queueMicrotask(() => setLiveMsg(msg));
  }, []);

  const refreshLooks = useCallback(async () => {
    const [careful, wide] = await Promise.all([
      send<AutoLook>("POST", "/api/auto/look", { level: "careful" }),
      send<AutoLook>("POST", "/api/auto/look", { level: "wide" }),
    ]);
    setCarefulLook(careful);
    setWideLook(wide);
  }, []);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) {
      setPhase("loading");
      setErrorState(null);
    }
    try {
      const [log, statusRes] = await Promise.all([
        get<AutoLog>("/api/auto", { limit: 1 }),
        get<{ twin: Status | null }>("/api/status").catch(() => ({ twin: null })),
      ]);
      const isMirror = statusRes.twin?.mode === "mirror";
      setMirror(isMirror);
      setEnabled(log.enabled);
      setLevel(log.level);
      setOffSince(log.offSince);
      if (!isMirror) {
        try {
          await refreshLooks();
        } catch (lookErr) {
          if (lookErr instanceof ApiError && lookErr.code === "mirror") {
            setMirror(true);
          } else {
            throw lookErr;
          }
        }
      }
      if (quiet) setErrorState(null);
      setPhase("ready");
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded();
        return;
      }
      if (error instanceof ApiError && error.code === "not_found") {
        setPhase("hidden");
        return;
      }
      if (quiet) return;
      setErrorState({
        title: error instanceof ApiError ? error.message : AUTO_SWITCH_WORDS.loadFailedTitle,
        body: AUTO_SWITCH_WORDS.loadFailedBody,
        retry: { kind: "load" },
      });
      setPhase("load_error");
    }
  }, [onSessionEnded, refreshLooks]);

  useEffect(() => {
    void load();
  }, [load]);
  // The records changed hands: a question that is open here stays until it is answered.
  useFollow(() => void load(phase === "ready"), phase === "load_error");

  useEffect(() => {
    if (!focusNow || phase === "hidden") return;
    if (landedRef.current && phase !== "ready") return;
    if (sectionRef.current) {
      if (typeof sectionRef.current.scrollIntoView === "function") {
        sectionRef.current.scrollIntoView({ behavior: lessMotion() ? "auto" : "smooth", block: "start" });
      }
      headingRef.current?.focus({ preventScroll: true });
      if (phase === "ready") landedRef.current = true;
    }
  }, [focusNow, phase]);

  const toggleSwitch = useCallback(
    async (next: boolean) => {
      if (busy || mirror) return;
      setBusy(true);
      setErrorState(null);
      try {
        const res = await send<AutoSetResult>("POST", "/api/auto/set", { enabled: next });
        setEnabled(res.enabled);
        setLevel(res.level);
        setPendingWide(false);
        if (res.enabled) {
          setOffSince(null);
          if (res.runError) {
            setStatusNote(null);
            setErrorState({
              title: res.runError,
              body: AUTO_SWITCH_WORDS.turnedOnRunFailedBody,
              retry: { kind: "runPass" },
            });
          } else {
            setStatusNote(AUTO_SWITCH_WORDS.turnedOn(res.level, res.pass?.taken));
            await refreshLooks().catch(() => undefined);
          }
        } else {
          setStatusNote(null);
          const updated = await get<AutoLog>("/api/auto", { limit: 1 }).catch(() => null);
          setOffSince(updated?.offSince ?? new Date().toISOString());
          announce("Automatic acceptance turned off. What was taken in stays.");
        }
        pendingFocusRef.current = "switch";
      } catch (error) {
        if (error instanceof ApiError && error.code === "session_ended") {
          onSessionEnded();
          return;
        }
        setErrorState({
          title: error instanceof ApiError ? error.message : AUTO_SWITCH_WORDS.saveFailedTitle,
          body: AUTO_SWITCH_WORDS.saveFailedBody,
          retry: { kind: "toggle", next },
        });
        pendingFocusRef.current = "switch";
      } finally {
        setBusy(false);
      }
    },
    [announce, busy, mirror, onSessionEnded, refreshLooks],
  );

  const saveCareful = useCallback(async () => {
    if (busy || mirror) return;
    setBusy(true);
    setErrorState(null);
    try {
      const res = await send<AutoSetResult>("POST", "/api/auto/set", { level: "careful" });
      setLevel(res.level);
      setPendingWide(false);
      setStatusNote(AUTO_SWITCH_WORDS.carefulSaved);
      pendingFocusRef.current = "careful";
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded();
        return;
      }
      setErrorState({
        title: error instanceof ApiError ? error.message : AUTO_SWITCH_WORDS.saveFailedTitle,
        body: AUTO_SWITCH_WORDS.saveFailedBody,
        retry: { kind: "careful" },
      });
      pendingFocusRef.current = "careful";
    } finally {
      setBusy(false);
    }
  }, [busy, mirror, onSessionEnded]);

  const runPassAfterOn = useCallback(async () => {
    if (busy || mirror) return;
    setBusy(true);
    setErrorState(null);
    try {
      const pass = await send<AutoPass>("POST", "/api/auto/run", {});
      setStatusNote(AUTO_SWITCH_WORDS.turnedOn(level, pass.taken));
      await refreshLooks().catch(() => undefined);
      pendingFocusRef.current = "switch";
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded();
        return;
      }
      setErrorState({
        title: error instanceof ApiError ? error.message : AUTO_SWITCH_WORDS.saveFailedTitle,
        body: AUTO_SWITCH_WORDS.turnedOnRunFailedBody,
        retry: { kind: "runPass" },
      });
      pendingFocusRef.current = "switch";
    } finally {
      setBusy(false);
    }
  }, [busy, level, mirror, onSessionEnded, refreshLooks]);

  const runWidePass = useCallback(async () => {
    if (busy || mirror) return;
    setBusy(true);
    setErrorState(null);
    try {
      const pass = await send<AutoPass>("POST", "/api/auto/run", { level: "wide" });
      setStatusNote(AUTO_SWITCH_WORDS.wideSaved(pass.taken));
      await refreshLooks().catch(() => undefined);
      pendingFocusRef.current = "wide";
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded();
        return;
      }
      setErrorState({
        title: error instanceof ApiError ? error.message : AUTO_SWITCH_WORDS.wideRunFailedTitle,
        body: AUTO_SWITCH_WORDS.wideRunFailedBody,
        retry: { kind: "runWide" },
      });
      pendingFocusRef.current = "wide";
    } finally {
      setBusy(false);
    }
  }, [busy, mirror, onSessionEnded, refreshLooks]);

  const applyWide = useCallback(async () => {
    if (busy || mirror) return;
    setBusy(true);
    setErrorState(null);
    let savedWide = false;
    try {
      const saved = await send<AutoSetResult>("POST", "/api/auto/set", { level: "wide" });
      savedWide = true;
      setLevel(saved.level);
      setPendingWide(false);
      const pass = await send<AutoPass>("POST", "/api/auto/run", { level: "wide" });
      setStatusNote(AUTO_SWITCH_WORDS.wideSaved(pass.taken));
      await refreshLooks().catch(() => undefined);
      pendingFocusRef.current = "wide";
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded();
        return;
      }
      if (savedWide) {
        setErrorState({
          title: error instanceof ApiError ? error.message : AUTO_SWITCH_WORDS.wideRunFailedTitle,
          body: AUTO_SWITCH_WORDS.wideRunFailedBody,
          retry: { kind: "runWide" },
        });
        pendingFocusRef.current = "wide";
      } else {
        setErrorState({
          title: error instanceof ApiError ? error.message : AUTO_SWITCH_WORDS.saveFailedTitle,
          body: AUTO_SWITCH_WORDS.saveFailedBody,
          retry: { kind: "applyWide" },
        });
      }
    } finally {
      setBusy(false);
    }
  }, [busy, mirror, onSessionEnded, refreshLooks]);

  const pickLevel = useCallback(
    (picked: AutoLevel) => {
      if (!enabled || busy || mirror) return;
      setErrorState(null);
      if (picked === "wide") {
        if (level === "wide") {
          setPendingWide(false);
          wideRef.current?.focus();
          return;
        }
        setPendingWide(true);
        setStatusNote(null);
        const more = carefulLook?.wideWouldAdd ?? wideLook?.wideWouldAdd ?? 0;
        announce(`Wide selected: would take ${more.toLocaleString("en")} more lines than careful. Confirm below to run a pass.`);
        wideRef.current?.focus();
        return;
      }
      if (pendingWide) {
        setPendingWide(false);
        setStatusNote(AUTO_SWITCH_WORDS.stayedCareful);
        carefulRef.current?.focus();
        return;
      }
      if (level !== "careful") {
        void saveCareful();
      } else {
        carefulRef.current?.focus();
      }
    },
    [announce, busy, carefulLook, enabled, level, mirror, pendingWide, saveCareful, wideLook],
  );

  const handleRetry = useCallback(() => {
    const action = errorState?.retry;
    if (!action) return;
    if (action.kind === "load") void load();
    else if (action.kind === "toggle") void toggleSwitch(action.next);
    else if (action.kind === "careful") void saveCareful();
    else if (action.kind === "applyWide") void applyWide();
    else if (action.kind === "runWide") void runWidePass();
    else if (action.kind === "runPass") void runPassAfterOn();
  }, [applyWide, errorState, load, runPassAfterOn, runWidePass, saveCareful, toggleSwitch]);

  if (phase === "hidden") return null;
  if (phase === "loading" && !focusNow) return null;

  const selectedLevel: AutoLevel = pendingWide ? "wide" : level;
  const carefulCount = carefulLook?.counts.take ?? 0;
  const wideCount = wideLook?.counts.take ?? carefulCount;
  const wideMore = carefulLook?.wideWouldAdd ?? wideLook?.wideWouldAdd ?? Math.max(0, wideCount - carefulCount);

  const renderExamples = (look: AutoLook | null) => {
    if (!look) return null;
    const list = look.examples.slice(0, 3);
    if (list.length === 0) {
      return <span className="sw-ex-h">{AUTO_SWITCH_WORDS.noExamples}</span>;
    }
    return (
      <>
        <span className="sw-ex-h">
          {list.length >= 3 ? AUTO_SWITCH_WORDS.examplesHeading : AUTO_SWITCH_WORDS.examplesFewHeading}
        </span>
        <ul className="sw-ex">
          {list.map((ex, i) => (
            <li key={`${ex.kind}-${ex.name}-${i}`}>{formatExample(ex)}</li>
          ))}
        </ul>
      </>
    );
  };

  const renderLevelCard = (key: AutoLevel) => {
    const isWide = key === "wide";
    const name = isWide ? AUTO_SWITCH_WORDS.wideName : AUTO_SWITCH_WORDS.carefulName;
    const sentence = isWide ? AUTO_SWITCH_WORDS.wideSentence : AUTO_SWITCH_WORDS.carefulSentence;
    const look = isWide ? wideLook : carefulLook;
    const count = isWide ? wideCount : carefulCount;
    const isSelected = selectedLevel === key;

    if (mirror) {
      return (
        <div key={key} className="sw-level" role="region" aria-label={name}>
          <div className="sw-level-top">
            <span className="sw-level-name">
              {name}
              {!isWide ? AUTO_SWITCH_WORDS.defaultMark : ""}
            </span>
          </div>
          <span className="sw-level-sent">{sentence}</span>
        </div>
      );
    }

    const badge = !enabled ? null : pendingWide ? (
      key === "careful" ? (
        <span className="mark ok sw-badge">{AUTO_SWITCH_WORDS.inUse}</span>
      ) : (
        <span className="mark sw-badge">{AUTO_SWITCH_WORDS.previewing}</span>
      )
    ) : isSelected ? (
      <span className="mark ok sw-badge">{AUTO_SWITCH_WORDS.inUse}</span>
    ) : null;

    return (
      <button
        key={key}
        ref={isWide ? wideRef : carefulRef}
        type="button"
        className="sw-level"
        role="radio"
        aria-checked={isSelected}
        aria-disabled={!enabled || busy || undefined}
        data-level={key}
        onClick={() => pickLevel(key)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowRight") {
            e.preventDefault();
            pickLevel(isWide ? "careful" : "wide");
          } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
            e.preventDefault();
            pickLevel(isWide ? "careful" : "wide");
          } else if (e.key === "Escape" && pendingWide) {
            e.preventDefault();
            pickLevel("careful");
          }
        }}
      >
        <span className="sw-level-top">
          <span className="sw-level-name">
            {name}
            {badge}
          </span>
          {look && <span className="sw-level-num">{AUTO_SWITCH_WORDS.wouldTake(count)}</span>}
        </span>
        <span className="sw-level-sent">{sentence}</span>
        {isWide && look && <span className="sw-level-more">{AUTO_SWITCH_WORDS.wideMore(wideMore)}</span>}
        {renderExamples(look)}
      </button>
    );
  };

  return (
    <section id="automatic" ref={sectionRef} aria-labelledby="automatic-h" className={mirror ? "sw-readonly" : undefined}>
      <h2 id="automatic-h" ref={headingRef} tabIndex={-1}>
        {AUTO_SWITCH_WORDS.heading}
      </h2>
      <p className="visually-hidden" role="status" aria-live="polite">
        {liveMsg}
      </p>
      <p>{AUTO_SWITCH_WORDS.lead}</p>
      <div className="sw-key-wrap">
        <MarkKey states={["auto"]} />
      </div>

      {phase === "loading" && <p role="status">{AUTO_SWITCH_WORDS.loading}</p>}

      {phase === "load_error" && errorState && (
        <div className="auto-err mo-appear" role="alert">
          <div className="ae-title">{errorState.title}</div>
          <p>{errorState.body}</p>
          <button type="button" className="btn mo-press" onClick={handleRetry}>
            {AUTO_SWITCH_WORDS.tryAgain}
          </button>
        </div>
      )}

      {phase === "ready" && (
        <>
          {mirror ? (
            <>
              <p className="auto-copy">{AUTO_SWITCH_WORDS.copyBanner}</p>
              <p className="soft">{AUTO_SWITCH_WORDS.copySub}</p>
            </>
          ) : (
            <div className="sw-row">
              <div className="sw-copy">
                <b id="sw-label">{enabled ? AUTO_SWITCH_WORDS.onLabel : AUTO_SWITCH_WORDS.offLabel}</b>
                <small>{enabled ? AUTO_SWITCH_WORDS.onSub : AUTO_SWITCH_WORDS.offSub}</small>
              </div>
              <button
                ref={switchRef}
                type="button"
                className="sw-btn"
                role="switch"
                aria-checked={enabled}
                aria-labelledby="sw-label"
                disabled={busy}
                onClick={() => void toggleSwitch(!enabled)}
              >
                <span className="sw-track" aria-hidden="true">
                  <span className="sw-thumb" />
                </span>
                <span>{enabled ? AUTO_SWITCH_WORDS.onWord : AUTO_SWITCH_WORDS.offWord}</span>
              </button>
            </div>
          )}

          {!mirror && !enabled && (
            <div className="sw-off-note" role="status">
              <p>
                {offSince && (
                  <>
                    <strong>{AUTO_SWITCH_WORDS.offSince(day(offSince))}</strong>{" "}
                  </>
                )}
                {AUTO_SWITCH_WORDS.offNote}
              </p>
              <p>
                <a className="lk" href={waitingAutoHref()}>
                  {AUTO_SWITCH_WORDS.openList}
                </a>
              </p>
            </div>
          )}

          {!mirror && enabled && <p className="soft sw-off-hint">{AUTO_SWITCH_WORDS.offNote}</p>}

          {errorState && (
            <div className="auto-err mo-appear" role="alert">
              <div className="ae-title">{errorState.title}</div>
              <p>{errorState.body}</p>
              <button type="button" className="btn mo-press" disabled={busy} onClick={handleRetry}>
                {AUTO_SWITCH_WORDS.tryAgain}
              </button>
            </div>
          )}

          {statusNote && (
            <div className="auto-note mo-appear" role="status">
              <p>{statusNote}</p>
            </div>
          )}

          <div
            className="sw-levels"
            role={mirror ? undefined : "radiogroup"}
            aria-label={mirror ? undefined : AUTO_SWITCH_WORDS.radioGroupLabel}
          >
            {renderLevelCard("careful")}
            {renderLevelCard("wide")}
          </div>

          {!mirror && enabled && pendingWide && (
            <div
              className="sw-confirm mo-appear"
              role="region"
              aria-labelledby="wide-confirm-h"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  pickLevel("careful");
                }
              }}
            >
              <h3 id="wide-confirm-h">{AUTO_SWITCH_WORDS.wideConfirmHeading}</h3>
              <p>{AUTO_SWITCH_WORDS.wideConfirmBody(wideMore, wideCount, carefulCount)}</p>
              <div className="auto-acts">
                <button type="button" className="btn mo-press" disabled={busy} onClick={() => pickLevel("careful")}>
                  {AUTO_SWITCH_WORDS.stayCareful}
                </button>
                <button type="button" className="btn btn-tw mo-press" disabled={busy} onClick={() => void applyWide()}>
                  {AUTO_SWITCH_WORDS.useWideAndRun}
                </button>
              </div>
            </div>
          )}

          <p className="sw-foot-note">
            {AUTO_SWITCH_WORDS.footNote}{" "}
            <a className="lk" href={waitingAutoHref()}>
              {AUTO_SWITCH_WORDS.seeTakenIn}
            </a>
          </p>
        </>
      )}
    </section>
  );
}

export { settingsAutomaticHref };
