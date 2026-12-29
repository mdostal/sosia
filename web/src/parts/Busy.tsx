// What holds the twin's folder right now (ap-10): an import, a restore, an
// upgrade, a backup or the switch. Asked of /api/status every few seconds
// while the window is open, so one that starts later is told too. It also
// tells of a restore that was stopped half way, and where the old twin is.
import { useEffect, useState } from "react";

import { get, type Busy as Holder, type BusyWhat } from "../api.ts";

export const EVERY_MS = 3000;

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

export function Busy() {
  const [busy, setBusy] = useState<Holder | null>(null);
  const [stopped, setStopped] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      get<{ busy?: Holder | null; restoreStopped?: string[] }>("/api/status")
        .then((found) => {
          if (!live) return;
          setBusy(found.busy ?? null);
          setStopped(found.restoreStopped ?? []);
        })
        // The screen says what went wrong with the twin; this only tells what runs.
        .catch(() => live && setBusy(null))
        .finally(() => {
          if (live) timer = setTimeout(look, EVERY_MS);
        });
    };
    look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);
  if (!busy && !stopped.length) return null;
  return (
    <>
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
