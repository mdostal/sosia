// Notes other programs keep about the owner (story rt-20, on the Add screen).
// Lists only titles and dates from a folder of Markdown notes; nothing is
// ticked beforehand and nothing is stored until the owner ticks notes and
// chooses to read them. Folders marked never read are never listed.
import { useState } from "react";

import { ApiError, send, type NotesFolderList, type ReadNotesOutcome } from "../api.ts";
import { Mark } from "./Marks.tsx";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const said = (error: unknown, fallback: string) => (error instanceof ApiError && error.code !== "internal" ? error.message : fallback);

export function NotesFolder({ onRead, ended }: { onRead: () => void; ended: (error: unknown) => boolean }) {
  const [folder, setFolder] = useState("");
  const [listed, setListed] = useState<NotesFolderList | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"listing" | "reading" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ReadNotesOutcome | null>(null);

  const list = async (event: React.FormEvent) => {
    event.preventDefault();
    const target = folder.trim();
    if (!target) return;
    setBusy("listing");
    setProblem(null);
    setOutcome(null);
    setTicked(new Set());
    try {
      const result = await send<NotesFolderList>("POST", "/api/notes/list", { folder: target });
      setListed(result);
    } catch (error) {
      if (!ended(error)) setProblem(said(error, "Sosia could not list that notes folder."));
    } finally {
      setBusy(null);
    }
  };

  const toggle = (notePath: string) => {
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(notePath)) next.delete(notePath);
      else next.add(notePath);
      return next;
    });
  };

  const readTicked = async () => {
    if (!listed || ticked.size === 0) return;
    setBusy("reading");
    setProblem(null);
    setOutcome(null);
    try {
      const result = await send<ReadNotesOutcome>("POST", "/api/notes/read", {
        folder: listed.folder,
        notes: [...ticked],
      });
      setOutcome(result);
      setTicked(new Set());
      onRead();
    } catch (error) {
      if (!ended(error)) setProblem(said(error, "Sosia could not read the ticked notes."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="folders" aria-label="Notes from other programs">
      <h2>Notes from other programs</h2>
      <p className="soft">
        Open a folder of Markdown notes (such as Mnemosyne). Sosia lists only titles and dates and stores nothing until you tick which notes are about you. Folders marked never read are never listed.
      </p>
      <form className="paste" aria-label="List a notes folder" onSubmit={(event) => void list(event)}>
        <label>
          A notes folder's whole path
          <input value={folder} onChange={(event) => setFolder(event.target.value)} maxLength={4096} required />
        </label>
        <button type="submit" className="btn mo-press" disabled={busy !== null || !folder.trim()}>
          {busy === "listing" ? "Listing…" : "List notes"}
        </button>
      </form>

      {problem && <p role="alert">{problem}</p>}

      {listed && listed.refused && (
        <p role="status">
          <Mark tone="held">Never read</Mark> This folder is marked never read, so no titles were listed.
        </p>
      )}

      {listed && !listed.refused && listed.notes.length === 0 && (
        <p className="soft">No Markdown notes found in this folder.</p>
      )}

      {listed && !listed.refused && listed.notes.length > 0 && (
        <>
          <ul className="added" aria-label="Notes in folder">
            {listed.notes.map((note) => (
              <li key={note.path} className="f">
                <label>
                  <input type="checkbox" checked={ticked.has(note.path)} onChange={() => toggle(note.path)} />
                  {" "}
                  <b>{note.title}</b>
                </label>
                <span className="soft">{note.date}</span>
              </li>
            ))}
          </ul>
          <button type="button" className="btn mo-press" disabled={busy !== null || ticked.size === 0} onClick={() => void readTicked()}>
            {busy === "reading" ? "Reading…" : `Read ${plural(ticked.size, "ticked note")}`}
          </button>
        </>
      )}

      {outcome && (
        <p role="status">
          {plural(outcome.read.length, "note")} read.{" "}
          {outcome.suggested > 0 ? (
            <>
              {plural(outcome.suggested, "suggestion waits", "suggestions wait")} for your yes. <a href="#/waiting">See what waits</a>
            </>
          ) : (
            "Nothing new to suggest."
          )}
          {outcome.seen > 0 ? ` ${plural(outcome.seen, "thing was", "things were")} suggested before.` : ""}
        </p>
      )}
    </section>
  );
}
