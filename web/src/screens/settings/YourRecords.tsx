// Settings, Your records: what is taken in by itself, the copies that are kept, and the way back.
import { useEffect, useId, useRef, useState } from "react";

import { ApiError, backUp, get, restore, send } from "../../api.ts";
import type { OwnView } from "../../api/own.ts";
import { useFollow } from "../../follow.ts";
import { AutoSwitch } from "../../parts/AutoSwitch.tsx";
import { OwnRecords } from "../../parts/OwnRecords.tsx";
import { WayBack } from "../../parts/WayBack.tsx";

export function YourRecords({ section, onSessionEnded, onGoneBack, onOwnChanged, holder, onHolder }: { section: string | null; onSessionEnded: () => void; onGoneBack: () => void; onOwnChanged: () => void; holder: OwnView["mode"] | null; onHolder?: (mode: OwnView["mode"]) => void }) {
  // Another owner of the records is another twin for the parts beside it: each reads again in place (follow.ts).
  return (
    <div className="set-cols">
      <div className="set-stack">
        <OwnRecords holder={holder} onHolder={onHolder} onChanged={onOwnChanged} onSessionEnded={onSessionEnded} />
        <AutoSwitch focusNow={section === "automatic"} onSessionEnded={onSessionEnded} />
      </div>
      <div className="set-stack">
        <AutomaticBackups onSessionEnded={onSessionEnded} />
        <BackUp onSessionEnded={onSessionEnded} />
        <WayBack onSessionEnded={onSessionEnded} onGoneBack={onGoneBack} />
      </div>
    </div>
  );
}

type Restore = { file: File; asking: boolean } | null;

/**
 * Back up and move (ap-10): the whole folder in one file, and that file read
 * back on another computer. The model key and the owner token stay out of it,
 * so a restored twin asks for its model again and makes a new owner token;
 * the neighbours move with it. A restore over a twin asks first, and keeps the
 * twin that was there aside, whole.
 */
export function BackUp({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [working, setWorking] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [keyNeeded, setKeyNeeded] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [pending, setPending] = useState<Restore>(null);
  const fileId = useId();
  const askId = useId();

  const failed = (error: unknown) => {
    if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
    setRefused(error instanceof ApiError ? error.message : "Something went wrong in Sosia.");
  };

  const makeOne = async () => {
    setWorking(true);
    setSaid(null);
    setRefused(null);
    try {
      const { blob, name } = await backUp();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      setSaid(`Saved ${name}. A copy stays in the twin's folder, under backups.`);
    } catch (error) {
      failed(error);
    } finally {
      setWorking(false);
    }
  };

  const putBack = async (file: File, replace: boolean) => {
    setWorking(true);
    setSaid(null);
    setRefused(null);
    setKeyNeeded(false);
    try {
      const done = await restore(file, replace);
      setPending(null);
      setSaid(`Restored ${done.files} ${done.files === 1 ? "file" : "files"}.${done.aside ? ` The twin that was here is kept aside, whole, in ${done.aside}.` : ""}${done.newOwnerToken ? " Your own chat got a new token; the old one no longer works." : ""}`);
      setKeyNeeded(done.keyNeeded);
    } catch (error) {
      if (!replace && error instanceof ApiError && /already holds a twin/.test(error.message)) setPending({ file, asking: true });
      else {
        setPending(null);
        failed(error);
      }
    } finally {
      setWorking(false);
    }
  };

  return (
    <section aria-labelledby="back-up">
      <h2 id="back-up">Back up and move</h2>
      <small className="soft">Everything your twin holds goes in one file, to keep or to open on another computer. The model key is never in it; you give it again there. Your own chat's token is never in it either; a new one is made there. The programs you let in under Neighbours move with it and keep working.</small>
      <p>
        <button type="button" className="btn mo-press" disabled={working} onClick={() => void makeOne()}>
          Back up
        </button>
      </p>
      <p>
        {/* The browser's own input takes the keyboard and the screen reader; the label is what shows. */}
        <span className="file-pick">
          <input
            id={fileId}
            className="visually-hidden"
            type="file"
            accept=".sosia"
            disabled={working}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void putBack(file, false);
            }}
          />
          <label htmlFor={fileId} className="btn mo-press">
            Restore from a backup file
          </label>
        </span>
      </p>
      {pending?.asking && (
        <div role="alertdialog" aria-labelledby={askId} className="backup-ask mo-appear">
          <p id={askId}>
            <b>Replace this twin?</b>
          </p>
          <p>The backup takes the place of the twin here. The twin here is not deleted: it is kept aside, whole, next to this folder.</p>
          <p>
            <button type="button" className="btn mo-press" disabled={working} onClick={() => void putBack(pending.file, true)}>
              Replace it
            </button>{" "}
            <button type="button" className="btn mo-press" disabled={working} onClick={() => setPending(null)}>
              Keep this twin
            </button>
          </p>
        </div>
      )}
      {said && <p className="said">{said}</p>}
      {keyNeeded && <p className="todo">The backup holds no model key. Choose your model again under Who thinks before you talk to your twin.</p>}
      {refused && <p role="alert">{refused}</p>}
    </section>
  );
}

type AutomaticBackup = { destination: string; lastSuccess: string | null; lastFile: string | null; error: string | null; warning: string | null };

const backedUpAt = (iso: string) => new Date(iso).toLocaleString("en", { dateStyle: "long", timeStyle: "short" });

/** Copies belong to this computer, so another disk is chosen by its local folder path. */
export function AutomaticBackups({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [view, setView] = useState<AutomaticBackup | null>(null);
  const [folder, setFolder] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const again = useRef<() => void>(() => undefined);
  // The switch makes a copy of its own. The folder that is typed here stays.
  useFollow(() => again.current(), view === null);
  useEffect(() => {
    let live = true;
    let first = true;
    const refresh = () => get<AutomaticBackup>("/api/backup/automatic").then(found => {
      if (!live) return;
      setView(found);
      if (first) { setFolder(found.destination); first = false; }
    }).catch(error => {
      if (!live) return;
      if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      setProblem(error instanceof ApiError ? error.message : "The backup settings could not be read.");
    });
    again.current = () => void refresh();
    void refresh();
    const timer = setInterval(() => void refresh(), 60_000);
    return () => { live = false; clearInterval(timer); };
  }, [onSessionEnded]);
  const save = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const found = await send<AutomaticBackup>("PUT", "/api/backup/automatic", { destination: folder });
      setView(found);
      setFolder(found.destination);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      setProblem(error instanceof ApiError ? error.message : "The backup folder could not be saved.");
    } finally { setSaving(false); }
  };
  return <section aria-labelledby="automatic-backups">
    <h2 id="automatic-backups">Automatic backups</h2>
    <p>Sosia makes a copy of a twin of its own once a day, when you pause, and checks that it can be put back. The last seven days and the first copy of each month stay. Backups you make yourself are never removed.</p>
    {view && <>
      <p>Last checked backup: {view.lastSuccess ? <time dateTime={view.lastSuccess}>{backedUpAt(view.lastSuccess)}</time> : "none yet"}</p>
      <label htmlFor={id}>Backup folder</label>
      <input id={id} value={folder} onChange={event => setFolder(event.target.value)} disabled={saving} />
      <p className="soft">The full path of a folder, best on another disk. Sosia makes its own private folder “Sosia backups” in it.</p>
      <button type="button" className="btn mo-press" disabled={saving} onClick={() => void save()}>Use backup folder</button>
      {view.warning && <p>{view.warning}</p>}
      {view.error && <p role="alert">{view.error}</p>}
    </>}
    {problem && <p role="alert">{problem}</p>}
  </section>;
}
