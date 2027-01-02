// The folders new material lands from (story so-09, on the Add screen). The
// owner names folders to read and folders never to open; "Read now" takes what
// is new in them. A refused folder wins, even inside a named one, and links are
// never followed. Recordings still wait for the owner's voice to be named.
import { useCallback, useEffect, useState, useRef } from "react";

import { ApiError, get, send, type FolderKind, type IntakeLists, type SyncReport, type IntakeStatus } from "../api.ts";
import { useFollow } from "../follow.ts";
import { Mark } from "./Marks.tsx";
import { SwitchedOff } from "./SwitchedOff.tsx";
import { heldSays } from "./Turns.tsx";

const KINDS: Array<{ as: FolderKind; says: string }> = [
  { as: "any", says: "Anything in it" },
  { as: "recordings", says: "Recordings" },
  { as: "archive", says: "Sound and video — keep an archive copy" },
  { as: "documents", says: "Documents" },
  { as: "mail", says: "Mail" },
];
const kindSays = (as: FolderKind) => KINDS.find((kind) => kind.as === as)?.says ?? as;
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const said = (error: unknown, fallback: string) => (error instanceof ApiError && error.code !== "internal" ? error.message : fallback);

/** The report of one read, in the screen's words. */
export function reportSays(report: SyncReport): string[] {
  const lines: string[] = [];
  const added = report.added.filter((one) => one.added);
  lines.push(added.length ? `${plural(added.length, "new file")} added.` : "Nothing new.");
  if (report.unchanged) lines.push(`${plural(report.unchanged, "file")} read before and not changed.`);
  if (report.refused) lines.push(`${plural(report.refused, "refused folder")} left closed.`);
  if (report.links) lines.push(`${plural(report.links, "link")} not followed.`);
  if (report.notFromOwner) lines.push(`${plural(report.notFromOwner, "mail")} somebody else sent, left out.`);
  if (report.skipped) lines.push(`${plural(report.skipped, "file")} of a kind Sosia does not read.`);
  if (report.missing) lines.push(`${plural(report.missing, "named folder")} not there.`);
  return lines;
}

type Lists = { state: "loading" } | { state: "failed" } | { state: "ready"; lists: IntakeLists };

export function Folders({ onRead, ended, mirror = false }: { onRead: () => void; mirror?: boolean; ended: (error: unknown) => boolean }) {
  const handlers = useRef({ onRead, ended });
  handlers.current = { onRead, ended };
  const [lists, setLists] = useState<Lists>({ state: "loading" });
  const [folder, setFolder] = useState("");
  const [kind, setKind] = useState<FolderKind>("any");
  const [refuse, setRefuse] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  const [report, setReport] = useState<SyncReport | null>(null);

  const load = useCallback(() => {
    get<IntakeLists>("/api/intake")
      .then((got) => setLists({ state: "ready", lists: got }))
      .catch((error: unknown) => ended(error) || setLists((was) => (was.state === "ready" ? was : { state: "failed" })));
  }, [ended]);
  useEffect(load, [load]);
  useFollow(load, lists.state !== "ready");

  /** Keeps the whole new lists; the server says when a path is not a whole one. */
  const keep = useCallback(
    async (next: IntakeLists) => {
      setProblem(null);
      try {
        setLists({ state: "ready", lists: await send<IntakeLists>("PUT", "/api/intake", next) });
        return true;
      } catch (error) {
        if (!ended(error)) setProblem(said(error, "Sosia could not keep these folders."));
        return false;
      }
    },
    [ended],
  );

  const showStatus = useCallback((status: IntakeStatus) => {
    setReading(status.running);
    setCurrent(status.file ? `Writing out ${status.file} at ${Math.floor(status.at / 60)}:${String(status.at % 60).padStart(2, "0")}…` : null);
    if (status.error) setProblem(status.error);
    if (status.report) setReport(status.report);
  }, []);

  useEffect(() => {
    if (lists.state !== "ready" || !lists.lists.folders.length) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const status = await get<IntakeStatus>("/api/intake/status");
        if (!live) return;
        showStatus(status);
        if (status.running) timer = setTimeout(() => void poll(), 750);
        else if (reading && status.report) handlers.current.onRead();
      } catch (error) {
        if (live && !handlers.current.ended(error)) { setReading(false); setProblem("Sosia could not check the reading progress."); }
      }
    };
    void poll();
    return () => { live = false; clearTimeout(timer); };
  }, [reading, showStatus, lists]);

  const read = async () => {
    setProblem(null); setReport(null);
    try {
      showStatus(await send<IntakeStatus>("POST", "/api/intake/sync"));
    } catch (error) {
      setReading(false);
      if (!ended(error)) setProblem(said(error, "Sosia could not read the folders."));
    }
  };

  if (lists.state === "loading") return <p role="status">Opening…</p>;
  if (lists.state === "failed") return <p role="alert">Sosia could not list the folders it reads.</p>;
  const { folders, refuse: refused } = lists.lists;

  return (
    <section className="folders" aria-label="Folders">
      <h2>Folders Sosia reads</h2>
      <p className="soft">New recordings, mail you sent and documents in these folders are added when you read them. A folder you refuse is never opened, even inside one you named, and links are not followed.</p>
      {folders.length === 0 ? (
        <p className="soft">No folders yet.</p>
      ) : (
        <ul className="added" aria-label="Folders read">
          {folders.map((one) => (
            <li key={one.path} className="f">
              <b>{one.path}</b>
              <span>{kindSays(one.as)}</span>
              <span>
                <button type="button" className="lk" onClick={() => void keep({ folders: folders.filter((other) => other.path !== one.path), refuse: refused })}>
                  Stop reading it
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        className="paste"
        aria-label="Read a folder"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await keep({ folders: [...folders.filter((other) => other.path !== folder.trim()), { path: folder.trim(), as: kind }], refuse: refused })) setFolder("");
        }}
      >
        <label>
          A folder's whole path
          <input value={folder} onChange={(event) => setFolder(event.target.value)} maxLength={4096} required />
        </label>
        <label>
          It holds
          <select value={kind} onChange={(event) => setKind(event.target.value as FolderKind)}>
            {KINDS.map((one) => (
              <option key={one.as} value={one.as}>
                {one.says}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn mo-press" disabled={!folder.trim()}>
          Read this folder
        </button>
      </form>

      <h3>Never read</h3>
      {refused.length === 0 ? (
        <p className="soft">No refused folders.</p>
      ) : (
        <ul className="added" aria-label="Folders never read">
          {refused.map((one) => (
            <li key={one} className="f">
              <b>{one}</b>
              <span>
                <Mark tone="held">Never opened</Mark>
              </span>
              <span>
                <button type="button" className="lk" onClick={() => void keep({ folders, refuse: refused.filter((other) => other !== one) })}>
                  Allow it
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        className="paste"
        aria-label="Refuse a folder"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await keep({ folders, refuse: [...refused.filter((other) => other !== refuse.trim()), refuse.trim()] })) setRefuse("");
        }}
      >
        <label>
          A folder never to open
          <input value={refuse} onChange={(event) => setRefuse(event.target.value)} maxLength={4096} required />
        </label>
        <button type="submit" className="btn mo-press" disabled={!refuse.trim()}>
          Never read it
        </button>
      </form>

      <button type="button" className="btn mo-press" disabled={mirror || reading || folders.length === 0} aria-describedby={mirror ? "folders-off" : undefined} onClick={() => void read()}>
        Read now
      </button>
      <SwitchedOff id="folders-off" off={mirror} />
      {reading && <p role="status">{current ?? "Reading the folders…"}</p>}
      {problem && <p role="alert">{problem}</p>}
      {report && (
        <div className="read-report" role="status">
          {reportSays(report).map((line) => (
            <p key={line}>{line}</p>
          ))}
          {(report.added.length > 0 || report.failed.length > 0) && (
            <ul className="added" aria-label="What was read">
              {report.added.map((one, i) => (
                <li key={`a${i}`} className="f">
                  <b>{one.name}</b>
                  <span>{one.as === "mail" ? "Mail you sent" : one.as === "recording" ? "Recording" : "Document"}</span>
                  <span>{one.note === "pictures only" ? <Mark tone="ask">Pictures only; file kept</Mark> : one.note === "no text" ? <Mark tone="ask">No readable text; file kept</Mark> : one.held ? <Mark tone="held">{heldSays(one.held)}</Mark> : one.as === "recording" ? <Mark tone="ok">Searchable</Mark> : one.added ? "Added" : "Already here"}</span>
                </li>
              ))}
              {report.failed.map((one, i) => (
                <li key={`f${i}`} className="f">
                  <b>{one.name}</b>
                  <span>
                    <Mark tone="no">Not added</Mark>
                  </span>
                  <span>{one.why}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
