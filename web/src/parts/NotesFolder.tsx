// Notes other programs keep about the owner (story rt-20, on the Add screen).
// Lists only titles and dates from a folder of Markdown notes; nothing is
// ticked beforehand and nothing is stored until the owner ticks notes and
// chooses to read them. Folders marked never read leave no trace here.
import { useState } from "react";

import { ApiError, send, type NotesFolderList, type ReadNotesOutcome } from "../api.ts";
import { SwitchedOff } from "./SwitchedOff.tsx";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const said = (error: unknown, fallback: string) => (error instanceof ApiError && error.code !== "internal" ? error.message : fallback);

export function NotesFolder({ onRead, ended, mirror = false }: { onRead: () => void; mirror?: boolean; ended: (error: unknown) => boolean }) {
  const [folder, setFolder] = useState("");
  const [listedFolder, setListedFolder] = useState<string | null>(null);
  const [program, setProgram] = useState("mnemosyne");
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
      setListedFolder(target);
    } catch (error) {
      if (!ended(error)) setProblem(said(error, "Sosia could not list that notes folder."));
    } finally {
      setBusy(null);
    }
  };

  const toggle = (noteId: string) => {
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) next.delete(noteId);
      else next.add(noteId);
      return next;
    });
  };

  const readTicked = async () => {
    if (!listed || !listedFolder || ticked.size === 0) return;
    setBusy("reading");
    setProblem(null);
    setOutcome(null);
    try {
      const chosenProgram = program.trim();
      const result = await send<ReadNotesOutcome>("POST", "/api/notes/read", {
        folder: listedFolder,
        notes: [...ticked],
        ...(chosenProgram ? { program: chosenProgram } : {}),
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
        Open a folder of Markdown notes (such as Mnemosyne). Sosia lists only titles and dates and stores nothing until you tick which notes are about you.
      </p>
      <form className="paste" aria-label="List a notes folder" onSubmit={(event) => void list(event)}>
        <label>
          A notes folder's whole path
          <input value={folder} onChange={(event) => setFolder(event.target.value)} maxLength={4096} required />
        </label>
        <label>
          Program name
          <input value={program} onChange={(event) => setProgram(event.target.value)} maxLength={100} />
        </label>
        <button type="submit" className="btn mo-press" disabled={busy !== null || !folder.trim()}>
          {busy === "listing" ? "Listing…" : "List notes"}
        </button>
      </form>

      {problem && <p role="alert">{problem}</p>}

      {listed && listed.notes.length === 0 && (
        <p className="soft">No Markdown notes found in this folder.</p>
      )}

      {listed && listed.notes.length > 0 && (
        <>
          <ul className="added" aria-label="Notes in folder">
            {listed.notes.map((note) => (
              <li key={note.id} className="f">
                <label>
                  <input type="checkbox" checked={ticked.has(note.id)} onChange={() => toggle(note.id)} />
                  {" "}
                  <b>{note.title}</b>
                </label>
                <span className="soft">{note.date}</span>
              </li>
            ))}
          </ul>
          <button type="button" className="btn mo-press" disabled={mirror || busy !== null || ticked.size === 0} aria-describedby={mirror ? "notes-off" : undefined} onClick={() => void readTicked()}>
            {busy === "reading" ? "Reading…" : `Read ${plural(ticked.size, "ticked note")}`}
          </button>
          <SwitchedOff id="notes-off" off={mirror} />
        </>
      )}

      {outcome && (
        <>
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
          {outcome.skipped.length > 0 && (
            <ul className="added" aria-label="Skipped items">
              {outcome.skipped.map((item, i) => (
                <li key={`${item.id}-${i}`} className="f">
                  <b>{item.title}</b>
                  <span className="soft">{item.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
