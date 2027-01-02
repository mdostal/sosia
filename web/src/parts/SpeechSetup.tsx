// One-click setup for writing out local sound and video recordings (story rt-24, PANT-4741).
// Shows what will be downloaded, from where, how big it is, and the licences.
// Nothing is downloaded until the owner clicks "Set up writing out recordings".
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, send, type SpeechSetupStatus } from "../api.ts";
import { useCopy, useFollow } from "../follow.ts";
import { SwitchedOff } from "./SwitchedOff.tsx";

const formatSize = (bytes: number): string => {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const said = (error: unknown, fallback: string) =>
  error instanceof ApiError && error.code !== "internal" ? error.message : fallback;

type Loaded =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "ready"; status: SpeechSetupStatus };

export function SpeechSetup({ ended }: { ended: (error: unknown) => boolean }) {
  const endedRef = useRef(ended);
  endedRef.current = ended;
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [problem, setProblem] = useState<string | null>(null);
  const copy = useCopy(false);

  const fetchStatus = useCallback(async () => {
    try {
      const status = await get<SpeechSetupStatus>("/api/speech/setup");
      setLoaded({ state: "ready", status });
      setProblem(status.error);
      return status;
    } catch (error) {
      if (!endedRef.current(error)) setLoaded({ state: "failed" });
      return null;
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);
  useFollow(() => void fetchStatus(), loaded.state === "failed");

  const running = loaded.state === "ready" && loaded.status.running;

  useEffect(() => {
    if (!running) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const status = await fetchStatus();
      if (!live) return;
      if (status?.running) timer = setTimeout(() => void poll(), 500);
    };
    timer = setTimeout(() => void poll(), 500);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [running, fetchStatus]);

  const start = async () => {
    setProblem(null);
    try {
      const status = await send<SpeechSetupStatus>("POST", "/api/speech/setup");
      setLoaded({ state: "ready", status });
      setProblem(status.error);
    } catch (error) {
      if (!endedRef.current(error)) setProblem(said(error, "Sosia could not start setting up writing out recordings."));
    }
  };

  if (loaded.state === "loading") return null;
  if (loaded.state === "failed") return null;

  const { status } = loaded;
  const pending = status.items.filter((item) => !item.installed);

  if (status.ready) {
    return (
      <section className="folders" aria-label="Sound and video setup">
        <h2>Sound and video</h2>
        <p className="soft">Writing out recordings is set up on this computer.</p>
        {status.notTried && <p>{status.notTried}</p>}
      </section>
    );
  }

  return (
    <section className="folders" aria-label="Sound and video setup">
      <h2>Sound and video</h2>
      <p className="soft">
        Sosia writes out sound and video recordings on this computer, without sending them anywhere. Nothing is downloaded until you click below.
      </p>

      {pending.length > 0 && (
        <>
          <p className="soft">
            Total download: {formatSize(status.totalBytes)}. Every file is checked before it is used, and kept in this twin&apos;s <code>tools/</code> folder. Backups leave it out.
          </p>
          <ul className="added" aria-label="Parts to download">
            {pending.map((item) => (
              <li key={item.id} className="f">
                <span>
                  <b>{item.name}</b> — {formatSize(item.sizeBytes)}, from {item.source}, licence: {item.licence}
                </span>
              </li>
            ))}
          </ul>
          <p>
            <button
              type="button"
              className="btn mo-press"
              disabled={copy || status.running}
              aria-describedby={copy ? "speech-off" : undefined}
              onClick={() => void start()}
            >
              {status.running ? (status.stage ?? "Setting up…") : "Set up writing out recordings"}
            </button>
          </p>
          <SwitchedOff id="speech-off" field={false} off={copy} />
        </>
      )}

      {status.manualSteps.length > 0 && (
        <div>
          <p className="soft">Also needed on this computer:</p>
          <ul className="added" aria-label="Manual steps">
            {status.manualSteps.map((step, i) => (
              <li key={i} className="f">
                <span>{step}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {status.notTried && <p>{status.notTried}</p>}
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
