// What holds the twin's folder right now (ap-10): an import, a restore, an
// upgrade, a backup or the switch. Asked of /api/status every few seconds
// while the window is open, so one that starts later is told too. It also
// tells of a restore that was stopped half way, and where the old twin is.
import { useEffect, useState } from "react";

import { ApiError, get, send, type Busy as Holder, type BusyWhat, type Status } from "../api.ts";

export const EVERY_MS = 3000;
/** While the switch runs: what is on the page is about to be another. */
const SWITCH_MS = 1000;

const SAYS: Record<BusyWhat, string> = {
  import: "An import runs. Your twin answers as it was until the import is done.",
  restore: "A restore runs. Your twin is back when it is done.",
  upgrade: "Your twin is being upgraded. It is back when the upgrade is done.",
  switch: "The switch runs. Your twin is back when it is done.",
  backup: "A backup is being written. Your twin answers as before.",
};

/** What the window says of a restore stopped half way; `folder` is the name of the folder beside the twin's. */
export const stoppedSays = (folder: string): string =>
  `A restore was stopped before it was done. The twin that was here before is safe, whole, in the folder ${folder} next to this one. Nothing was deleted. Restore the backup again, or move the old twin's files back from that folder.`;

/**
 * `onLeft`: the made-up twin was left; the window starts over at first run. `onHolder`: who holds the records, as often as
 * it is asked, and whether the switch runs.
 */
export function Busy({ onLeft = () => location.reload(), onHolder }: { onLeft?: () => void; onHolder?: (mode: Status["mode"] | null, switching: boolean) => void } = {}) {
  const [busy, setBusy] = useState<Holder | null>(null);
  const [stopped, setStopped] = useState<string[]>([]);
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wait = EVERY_MS;
    const look = () => {
      get<{ twin?: Status | null; busy?: Holder | null; restoreStopped?: string[]; demo?: boolean }>("/api/status")
        .then((found) => {
          if (!live) return;
          setBusy(found.busy ?? null);
          const switching = found.busy?.what === "switch";
          wait = switching ? SWITCH_MS : EVERY_MS;
          onHolder?.(found.twin?.mode ?? null, switching);
          setStopped(found.restoreStopped ?? []);
          setDemo(found.demo === true);
        })
        // The screen says what went wrong with the twin; this only tells what runs.
        .catch(() => live && setBusy(null))
        .finally(() => {
          if (live) timer = setTimeout(look, wait);
        });
    };
    look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [onHolder]);
  if (!busy && !stopped.length && !demo) return null;
  return (
    <>
      {demo && <DemoBar onLeft={onLeft} />}
      {busy && (
        <p role="status" className="busy-note mo-appear" data-what={busy.what}>
          {SAYS[busy.what] ?? SAYS.import}
        </p>
      )}
      {stopped.map((folder) => (
        <p key={folder} role="alert" className="busy-note mo-appear" data-what="restore-stopped">
          {stoppedSays(folder)}
        </p>
      ))}
    </>
  );
}

/** While the window looks at the made-up twin: says so, and leaves it. Leaving deletes its folder. */
export function DemoBar({ onLeft }: { onLeft: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const leave = () => {
    setLeaving(true);
    send("DELETE", "/api/demo")
      .then(() => onLeft())
      .catch((error: unknown) => {
        setLeaving(false);
        setProblem(error instanceof ApiError ? error.message : "Something went wrong in Sosia. You are still looking at the made-up twin.");
      });
  };
  return (
    <section className="demo-bar mo-appear" aria-label="Made-up twin">
      <p>You are looking at a made-up twin. Nobody in it is real, and nothing in it is about you.</p>
      <button type="button" className="btn mo-press" onClick={leave} disabled={leaving}>
        Leave it and make mine
      </button>
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
