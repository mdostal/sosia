// Add (story ap-09, design 5-add): the owner gives the twin files, pasted text
// or a transcript. Each file is sent on its own, so one that fails says why
// and leaves the others. A document waits for the owner to mark its lines; a
// transcript may be held until the owner names their voice or releases it.
// Nothing here makes a fact: marked lines become a suggestion that waits for a yes.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { addFile, ApiError, get, send, type AddAs, type Added, type AddedDocument, type AddedItem, type AddedPage, type AddedRecording, type Opened, type OpenedDocument, type ReadByModel } from "../api.ts";
import { addForWords } from "../parts/card-words.ts";
import { Folders } from "../parts/Folders.tsx";
import { NotesFolder } from "../parts/NotesFolder.tsx";
import { SpeechSetup } from "../parts/SpeechSetup.tsx";
import { useCopy, useFollow } from "../follow.ts";
import { Mark } from "../parts/Marks.tsx";
import { SwitchedOff } from "../parts/SwitchedOff.tsx";
import { notShown } from "../parts/RecordingHold.tsx";
import { HeldPapers, holdOfAdded, PaperHoldButton, PaperHoldNotSaved, PaperHoldStatusCell, PaperLiveRegions, usePaperHolds, type PaperHoldStore } from "../parts/PaperHold.tsx";
import { ReadPapers } from "../parts/ReadPapers.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { HOLD_DOES_ADDED } from "../parts/states.ts";
import { addOpenHref, openHref, recordingHref } from "../route.ts";
import { heldSays } from "../parts/Turns.tsx";

type Sent = { name: string; state: "sending" } | { name: string; state: "done"; added: Added } | { name: string; state: "failed"; message: string };
type List = { state: "loading" } | { state: "failed"; why: string } | { state: "ready"; items: AddedItem[] };

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** What one sent file came to, in the screen's words. */
function outcome(added: Added): string {
  if (added.as === "linkedin") {
    const before = added.seen ? ` ${plural(added.seen, "thing was", "things were")} suggested before.` : "";
    if (!added.suggested) return `LinkedIn export: nothing new.${before}`;
    return `LinkedIn export: ${plural(added.suggested, "suggestion waits", "suggestions wait")} for your yes. Messages and contacts were not read.${before}`;
  }
  if (added.as === "recording") {
    const was = added.added ? `${plural(added.turns, "turn")} read` : "Already here";
    return added.held ? `${was}. ${heldSays(added.held)}` : `${was}. Searchable.`;
  }
  if (!added.added) return "Already here: the same file was added before.";
  if (added.note) return `Kept, but ${added.note.replace(/\.$/, "")}.`;
  return `${plural(added.lines, "line")} read. Mark the lines that show something.`;
}

const said = (error: unknown, fallback: string) => (error instanceof ApiError && error.code !== "internal" ? error.message : fallback);

export function Add({ open = null, focusReading = false, forFact = null, onSessionEnded }: { open?: string | null; focusReading?: boolean; /** The certificate whose own paper is to be added (rt-104). */ forFact?: number | null; onSessionEnded: () => void }) {
  const [sent, setSent] = useState<Sent[]>([]);
  const [list, setList] = useState<List>({ state: "loading" });
  const [pasting, setPasting] = useState(false);
  const [addingPage, setAddingPage] = useState(false);
  const [over, setOver] = useState(false);
  const [read, setRead] = useState(false);
  const mirror = useCopy(read);
  const [openLink, setOpenLink] = useState<string | null>(open);
  const [readingTick, setReadingTick] = useState(0);
  const [narrow, setNarrow] = useState(() => (typeof matchMedia === "function" ? matchMedia("(max-width: 1099px)").matches : false));
  const openerRef = useRef<HTMLElement | null>(null);
  const latelyHeadingRef = useRef<HTMLHeadingElement>(null);
  const addedDoesId = useId();

  useEffect(() => {
    setOpenLink(open);
  }, [open]);

  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia("(max-width: 1099px)");
    const changed = () => setNarrow(mq.matches);
    changed();
    mq.addEventListener?.("change", changed);
    return () => mq.removeEventListener?.("change", changed);
  }, []);

  const ended = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded();
        return true;
      }
      return false;
    },
    [onSessionEnded],
  );

  useEffect(() => {
    let live = true;
    get<{ twin: { mode?: "own" | "mirror" } | null }>("/api/status")
      .then((res) => live && setRead(res.twin?.mode === "mirror"))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // Only names it: what is added here is read as any paper, and is tied to nothing by itself.
  const [forName, setForName] = useState<string | null>(null);
  useEffect(() => {
    setForName(null);
    if (forFact === null) return;
    let live = true;
    get<Opened>("/api/open", { link: `sosia:fact/${forFact}` })
      .then(({ fact }) => live && fact?.node.kind === "certification" && setForName(fact.node.name))
      .catch(ended);
    return () => {
      live = false;
    };
  }, [forFact, ended]);

  const load = useCallback(() => {
    get<{ items: AddedItem[] }>("/api/added", { limit: 50 })
      .then(({ items }) => setList({ state: "ready", items }))
      .catch((error: unknown) => ended(error) || setList((was) => (was.state === "ready" ? was : { state: "failed", why: said(error, "Sosia could not list what was added.") })));
  }, [ended]);
  useEffect(load, [load]);

  const bumpReading = useCallback(() => setReadingTick((n) => n + 1), []);
  const onSynced = useCallback(() => {
    load();
    bumpReading();
  }, [load, bumpReading]);
  const holds = usePaperHolds({ ended, onSynced });

  const openPaper = useCallback((link: string, trigger: HTMLElement | null) => {
    openerRef.current = trigger;
    setOpenLink(link);
  }, []);

  const closePaper = useCallback(() => {
    const link = openLink;
    setOpenLink(null);
    if (location.hash.startsWith("#/add?")) {
      history.replaceState(null, "", "#/add");
    }
    setTimeout(() => {
      if (openerRef.current?.isConnected) {
        openerRef.current.focus();
      } else if (link) {
        const match = document.querySelector<HTMLElement>(`a[href="${addOpenHref(link)}"]`);
        (match ?? latelyHeadingRef.current)?.focus();
      } else {
        latelyHeadingRef.current?.focus();
      }
      openerRef.current = null;
    }, 0);
  }, [openLink]);

  // Under 1100 px the paper lies over the page, and main behind it cannot be reached (inert).
  useEffect(() => {
    const main = document.getElementById("main");
    const frame = document.querySelector(".frame");
    if (!main || !frame) return;
    const active = Boolean(openLink) && narrow;
    main.inert = active;
    return () => {
      main.inert = false;
    };
  }, [openLink, narrow]);

  const reloadAll = useCallback(() => {
    load();
    holds.refresh();
    bumpReading();
  }, [holds, load, bumpReading]);

  // A paper that lies open stays too, and so does everything typed below.
  useFollow(reloadAll, list.state === "failed");

  /** Sends the files one after another: a failure is that file's own. */
  const take = async (files: File[]) => {
    if (!files.length) return;
    const start = sent.length;
    setSent((before) => [...before, ...files.map((file): Sent => ({ name: file.name, state: "sending" }))]);
    for (const [i, file] of files.entries()) {
      let next: Sent;
      try {
        next = { name: file.name, state: "done", added: await addFile(file, file.name) };
      } catch (error) {
        if (ended(error)) return;
        next = { name: file.name, state: "failed", message: said(error, "Sosia could not add this file.") };
      }
      setSent((before) => before.map((one, j) => (j === start + i ? next : one)));
    }
    reloadAll();
  };

  const panelHost = typeof document !== "undefined" ? document.querySelector(".frame") : null;
  const panelNode = openLink ? (
    <>
      {narrow && <div className="paper-veil" aria-hidden="true" onClick={closePaper} />}
      <SourcePanel
        link={openLink}
        mirror={mirror}
        onClose={closePaper}
        onSessionEnded={onSessionEnded}
        onForgotten={() => {
          reloadAll();
        }}
        onHoldChanged={holds.syncFromPanel}
      />
    </>
  ) : null;

  return (
    <div className="add">
      <h1>Give your twin something to learn from</h1>
      {forName && (
        <p className="add-for mo-appear" role="status">
          {addForWords(forName)}
        </p>
      )}
      <div
        className={`dz${over ? " over" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (mirror) return;
          void take([...event.dataTransfer.files]);
        }}
      >
        <div>
          <h2>Drop files here</h2>
          <p>Papers, talks, notes, documents, transcripts, a LinkedIn export. PDF, Word (.doc and .docx), slides (.pptx and .odp), OpenDocument, RTF, HTML, text, or LinkedIn's zip.</p>
        </div>
        {/* The browser's own input takes the keyboard and the screen reader; the label is what shows. */}
        <span className="file-pick">
          <input
            id="add-files"
            className="visually-hidden"
            type="file"
            multiple
            disabled={mirror}
            aria-describedby={mirror ? "add-off" : undefined}
            accept=".pdf,.docx,.doc,.odt,.pptx,.odp,.rtf,.html,.htm,.txt,.md,.vtt,.srt,.zip,application/pdf,text/plain,application/zip"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              void take(files);
            }}
          />
          <label htmlFor="add-files" className="btn mo-press">
            Choose files
          </label>
        </span>
        <SwitchedOff id="add-off" field={false} off={mirror} />
      </div>

      {sent.length > 0 && (
        <ul className="sent" aria-label="Files sent">
          {sent.map((one, i) => (
            <li key={i} className="f">
              <b>{one.name}</b>
              {one.state === "sending" && <span role="status">Reading…</span>}
              {one.state === "done" && (
                <span>
                  {outcome(one.added)}
                  {one.added.as === "linkedin" && one.added.suggested > 0 && (
                    <>
                      {" "}
                      <a href="#/waiting">See what waits</a>
                    </>
                  )}
                </span>
              )}
              {one.state === "failed" && (
                <span role="alert">
                  <Mark tone="no">Not added</Mark> {one.message}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="ways">
        <a href="#/talk">
          <b>Just talk</b>
          <span>Tell a story. Your twin listens.</span>
        </a>
        <button type="button" className="way" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>
          <b>Paste text</b>
          <span>A document, or a transcript of a talk.</span>
        </button>
        <button type="button" className="way" aria-expanded={addingPage} onClick={() => setAddingPage(!addingPage)}>
          <b>Add a web page</b>
          <span>One of your own public pages, by its address.</span>
        </button>
        <a href="#/waiting">
          <b>Answer questions</b>
          <span>What waits for your yes or no.</span>
        </a>
        <a href="#/settings#neighbours">
          <b>Connect</b>
          <span>Other programs, if you have them.</span>
        </a>
      </div>
      {pasting && <Paste mirror={mirror} onAdded={reloadAll} ended={ended} />}
      {addingPage && <AddPageForm mirror={mirror} onAdded={reloadAll} ended={ended} />}

      <ReadPapers holds={holds} mirror={mirror} focusReading={focusReading} refreshKey={readingTick} onOpenPaper={openPaper} onChooseFiles={() => document.getElementById("add-files")?.click()} onAddPage={() => setAddingPage(true)} onChanged={reloadAll} ended={ended} />

      <HeldPapers store={holds} mirror={mirror} onOpenPaper={openPaper} />

      <SpeechSetup ended={ended} />
      <Folders mirror={mirror} onRead={reloadAll} ended={ended} />
      <NotesFolder mirror={mirror} onRead={reloadAll} ended={ended} />

      <h2 ref={latelyHeadingRef} tabIndex={-1}>
        Added lately
      </h2>
      {!mirror && (
        <p className="soft sm" id={addedDoesId}>
          {HOLD_DOES_ADDED}
        </p>
      )}
      <SwitchedOff id="added-off" field={false} off={mirror && list.state === "ready" && list.items.length > 0} />
      {list.state === "loading" && <p role="status">Opening…</p>}
      {list.state === "failed" && <p role="alert">{list.why}</p>}
      {list.state === "ready" && list.items.length === 0 && <p className="soft">Nothing added yet.</p>}
      {list.state === "ready" && list.items.length > 0 && (
        <ul className="added" aria-label="Added lately">
          {list.items.map((item) =>
            item.kind === "document" ? (
              <DocumentRow
                key={item.link}
                item={item}
                holds={holds}
                mirror={mirror}
                doesId={addedDoesId}
                onOpenPaper={openPaper}
                onChanged={reloadAll}
                ended={ended}
              />
            ) : (
              <RecordingRow key={item.link} item={item} mirror={mirror} onChanged={load} ended={ended} />
            ),
          )}
        </ul>
      )}
      {panelNode && (panelHost ? createPortal(panelNode, panelHost) : panelNode)}
      <PaperLiveRegions status={holds.liveStatus} alert={holds.liveAlert} />
    </div>
  );
}

function Paste({ mirror, onAdded, ended }: { mirror: boolean; onAdded: () => void; ended: (error: unknown) => boolean }) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [as, setAs] = useState<AddAs>("document");
  const [state, setState] = useState<{ busy: boolean; said: string | null; failed: boolean }>({ busy: false, said: null, failed: false });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setState({ busy: true, said: null, failed: false });
    try {
      const added = await send<Added>("POST", "/api/documents/text", { text, as, ...(name.trim() ? { name: name.trim() } : {}) });
      setState({ busy: false, said: outcome(added), failed: false });
      setText("");
      setName("");
      onAdded();
    } catch (error) {
      if (ended(error)) return;
      setState({ busy: false, said: said(error, "Sosia could not add this text."), failed: true });
    }
  };

  return (
    <form className="paste" onSubmit={submit} aria-label="Paste text">
      <label>
        Its name
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={400} />
      </label>
      <fieldset>
        <legend>It is</legend>
        <label>
          <input type="radio" name="as" checked={as === "document"} onChange={() => setAs("document")} /> A document
        </label>
        <label>
          <input type="radio" name="as" checked={as === "transcript"} onChange={() => setAs("transcript")} /> A transcript: each turn starts with who speaks
        </label>
      </fieldset>
      <label>
        The text
        <textarea value={text} onChange={(event) => setText(event.target.value)} rows={8} required />
      </label>
      <button type="submit" className="btn mo-press" disabled={mirror || state.busy || !text.trim()} aria-describedby={mirror ? "paste-off" : undefined}>
        Add it
      </button>
      <SwitchedOff id="paste-off" off={mirror} />
      {state.said && <p role={state.failed ? "alert" : "status"}>{state.said}</p>}
    </form>
  );
}

/** Fetches one public https page by the address the owner typed, showing its text before anything is suggested. */
function AddPageForm({ mirror, onAdded, ended }: { mirror: boolean; onAdded: () => void; ended: (error: unknown) => boolean }) {
  const [url, setUrl] = useState("");
  const [state, setState] = useState<{ busy: boolean; said: string | null; failed: boolean; fetched: AddedPage | null }>({ busy: false, said: null, failed: false, fetched: null });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setState({ busy: true, said: null, failed: false, fetched: null });
    try {
      const fetched = await send<AddedPage>("POST", "/api/documents/page", { url: url.trim() });
      const summary = fetched.added
        ? `${plural(fetched.lines, "line")} read from ${fetched.url} (${fetched.fetchedAt.slice(0, 10)}).`
        : `Already here: ${fetched.url} has not changed since ${fetched.fetchedAt.slice(0, 10)}.`;
      setState({ busy: false, said: summary, failed: false, fetched });
      onAdded();
    } catch (error) {
      if (ended(error)) return;
      setState({ busy: false, said: said(error, "Sosia could not fetch that address."), failed: true, fetched: null });
    }
  };

  return (
    <form className="paste" onSubmit={submit} aria-label="Add a web page">
      <label>
        Web address (https://)
        <input type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://..." maxLength={2048} required />
      </label>
      <p className="soft">Sosia fetches only this address over https, never local addresses, and follows no links.</p>
      <button type="submit" className="btn mo-press" disabled={mirror || state.busy || !url.trim()} aria-describedby={mirror ? "page-off" : undefined}>
        {state.busy ? "Fetching…" : "Fetch page"}
      </button>
      <SwitchedOff id="page-off" off={mirror} />
      {state.said && <p role={state.failed ? "alert" : "status"}>{state.said}</p>}
      {state.fetched && (
        <FetchedText page={state.fetched} />
      )}
    </form>
  );
}

/** What came back from a web page: its address, the date and its words. */
function FetchedText({ page }: { page: AddedPage }) {
  return (
    <div className="page-preview">
      <p className="soft">
        {page.url} · {page.fetchedAt.slice(0, 10)}
      </p>
      <pre>{page.text}</pre>
    </div>
  );
}

/** What the model's reading came to, in the screen's words. */
function readSays(read: Extract<ReadByModel, { ok: true }>): string {
  const kept = read.suggestions.length;
  const parts: string[] = [];
  if (typeof read.ties === "number" && read.ties > 0) {
    parts.push(kept ? `${plural(kept, "suggestion")} ${kept === 1 ? "waits" : "wait"} for you.` : "The model suggested nothing new.");
    parts.push(`${plural(read.ties, "place")} where you used something ${read.ties === 1 ? "is" : "are"} on the timeline, with ?.`)
  } else {
    parts.push(kept ? `${plural(kept, "suggestion")} ${kept === 1 ? "waits" : "wait"} for your yes in Waiting.` : "The model suggested nothing new.");
  }
  if (read.dropped) parts.push(`${plural(read.dropped, "was", "were")} dropped: ${read.dropped === 1 ? "its words are" : "their words are"} not in the document.`);
  if (read.repeats) parts.push(`${plural(read.repeats, "was", "were")} already suggested.`);
  if (read.unreadable) parts.push(`${plural(read.unreadable, "answer")} could not be read.`);
  return parts.join(" ");
}

function DocumentRow({
  item,
  holds,
  mirror,
  doesId,
  onOpenPaper,
  onChanged,
  ended,
}: {
  item: AddedDocument;
  holds: PaperHoldStore;
  mirror: boolean;
  doesId: string;
  onOpenPaper: (link: string, trigger: HTMLElement | null) => void;
  onChanged: () => void;
  ended: (error: unknown) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState<{ busy: boolean; said: string | null; failed: boolean }>({ busy: false, said: null, failed: false });
  const [fetching, setFetching] = useState(false);
  const [fetched, setFetched] = useState<AddedPage | null>(null);
  const { waiting, kept } = item.suggestions;
  const hold = holds.holdFor(item.link, holdOfAdded(item));
  const now = holds.nowFor(item.link);
  const loud = holds.loudFor(item.link, "added");
  const isHeld = hold.state === "held";
  const isFree = hold.state === "free";
  const seenName = useRef<string | null>(item.name);
  if (item.name) seenName.current = item.name;
  const displayName = item.name ?? holds.names.get(item.link) ?? seenName.current ?? "A held paper";

  // The owner's model reads it and suggests; nothing it says is a fact until the owner says yes.
  const readIt = async () => {
    setReading({ busy: true, said: null, failed: false });
    try {
      const read = await send<ReadByModel>("POST", `/api/documents/${item.id}/read`);
      if (!read.ok) return setReading({ busy: false, said: read.error.message, failed: true });
      setReading({ busy: false, said: readSays(read), failed: false });
      onChanged();
    } catch (error) {
      if (ended(error)) return;
      setReading({ busy: false, said: said(error, "Sosia could not have this read."), failed: true });
    }
  };

  const fetchAgain = async () => {
    if (!item.url) return;
    setFetching(true);
    setFetched(null);
    setReading({ busy: false, said: null, failed: false });
    try {
      const page = await send<AddedPage>("POST", "/api/documents/page", { url: item.url });
      setReading({
        busy: false,
        said: page.added ? `New version kept (${plural(page.lines, "line")}).` : "No change since the last fetch.",
        failed: false,
      });
      setFetched(page);
      onChanged();
    } catch (error) {
      if (ended(error)) return;
      setReading({ busy: false, said: said(error, "Sosia could not fetch that address."), failed: true });
    } finally {
      setFetching(false);
    }
  };
  return (
    <li className="f" data-row={`added-${item.id}`}>
      <b>
        <a
          className="mo-link"
          href={addOpenHref(item.link)}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onOpenPaper(item.link, event.currentTarget);
          }}
        >
          {displayName}
        </a>
      </b>
      <PaperHoldStatusCell hold={hold} now={now} loud={loud} hiddenFacts={item.hiddenFacts}>
        {item.note ? (
          <>
            <Mark tone="ask">{item.note === "pictures only" ? "Pictures only" : "No text"}</Mark> {item.note === "pictures only" ? "The file is kept. It holds pictures only; Sosia cannot read their words yet." : "The file is kept, but Sosia found no text in it."}
          </>
        ) : waiting + kept > 0 ? (
          `${plural(waiting + kept, "suggestion")}, ${kept.toLocaleString("en")} kept`
        ) : (
          plural(item.lineCount, "line")
        )}
        {isFree && now !== "free" && item.onTheMap.length > 0 && <small className="soft">On the map: {item.onTheMap.join(", ")}</small>}
      </PaperHoldStatusCell>
      <span className="do">
        {!mirror && (
          <PaperHoldButton
            name={displayName}
            hold={hold}
            now={now}
            describedBy={doesId}
            onPress={() => void holds.toggle(item.id, displayName, hold, "added")}
          />
        )}
        {!item.note && !isHeld && (
          <button type="button" className="lk" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Close it" : "Read and mark"}
          </button>
        )}
        {!item.note && isFree && (
          <button type="button" className="lk" disabled={mirror || reading.busy} aria-describedby={mirror ? "added-off" : undefined} onClick={readIt}>
            {reading.busy ? "Reading…" : "Read it for me"}
          </button>
        )}
        {!item.note && isFree && item.url && (
          <button type="button" className="lk" disabled={mirror || fetching} aria-describedby={mirror ? "added-off" : undefined} onClick={fetchAgain}>
            {fetching ? "Fetching…" : "Fetch again"}
          </button>
        )}
      </span>
      {loud && now === "failed" && (
        <PaperHoldNotSaved name={displayName} hold={hold} onRetry={() => void holds.toggle(item.id, displayName, hold, "added")} />
      )}
      {reading.said && <p className="spare" role={reading.failed ? "alert" : "status"}>{reading.said}</p>}
      {fetched && <FetchedText page={fetched} />}
      {open && !isHeld && <Lines id={item.id} name={displayName} mirror={mirror} ended={ended} />}
    </li>
  );
}

type Whole = { state: "loading" } | { state: "failed" } | { state: "open"; doc: OpenedDocument };

/** The whole document. The owner marks lines and says what they show: a suggestion, not a fact. */
function Lines({ id, name, mirror, ended }: { id: number; name: string; mirror: boolean; ended: (error: unknown) => boolean }) {
  const [whole, setWhole] = useState<Whole>({ state: "loading" });
  const [from, setFrom] = useState<number | null>(null);
  const [to, setTo] = useState<number | null>(null);
  const [skill, setSkill] = useState("");
  const [result, setResult] = useState<{ said: string; failed: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    get<OpenedDocument>(`/api/documents/${id}`)
      .then((doc) => live && setWhole({ state: "open", doc }))
      .catch((error: unknown) => live && !ended(error) && setWhole({ state: "failed" }));
    return () => {
      live = false;
    };
  }, [id, ended]);

  const mark = (line: number) => {
    setResult(null);
    if (from === null || to !== null || line < from) {
      setFrom(line);
      setTo(null);
    } else setTo(line);
  };
  const marked = (line: number) => from !== null && line >= from && line <= (to ?? from);

  const suggest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (from === null) return;
    try {
      const answer = await send<{ state: "added" | "seen" }>("POST", `/api/documents/${id}/suggest`, { from, ...(to !== null && to !== from ? { to } : {}), change: { do: "fact", kind: "skill", name: skill.trim() } });
      setResult({ said: answer.state === "seen" ? "That was suggested before." : "Suggested. It waits for your yes in Waiting.", failed: false });
      setFrom(null);
      setTo(null);
      setSkill("");
    } catch (error) {
      if (ended(error)) return;
      setResult({ said: said(error, "Sosia could not make this suggestion."), failed: true });
    }
  };

  if (whole.state === "loading") return <p role="status">Opening…</p>;
  if (whole.state === "failed") return <p role="alert">Sosia could not open this document.</p>;
  const { doc } = whole;
  const first = doc.lines.find((line) => line.line === from);
  return (
    <div className="doc-lines">
      <p className="soft">Mark a line, or a first and a last line, then say what they show.</p>
      <ol aria-label={`The lines of ${name}`}>
        {doc.lines.map((line) => (
          <li key={line.line} value={line.line}>
            <label className={marked(line.line) ? "marked" : undefined}>
              <input type="checkbox" checked={marked(line.line)} onChange={() => mark(line.line)} aria-label={`Line ${line.line}`} />
              <span>{line.text}</span>
            </label>
          </li>
        ))}
      </ol>
      {doc.lines.length < doc.lineCount && <p className="soft">The first {plural(doc.lines.length, "line")} of {doc.lineCount.toLocaleString("en")} are shown.</p>}
      {from !== null && (
        <form className="suggest-lines" onSubmit={suggest}>
          <label>
            {to !== null && to !== from ? `Lines ${from} to ${to} show the skill` : `Line ${from} shows the skill`}
            <input value={skill} onChange={(event) => setSkill(event.target.value)} maxLength={200} required />
          </label>
          <button type="submit" className="btn mo-press" disabled={mirror || !skill.trim()} aria-describedby={mirror ? "lines-off" : undefined}>
            Suggest it
          </button>
          <a className="mo-link" href={openHref(first?.link ?? `sosia:document/${id}#line=${from}`)}>
            Open at {first?.slide ? `slide ${first.slide}` : `line ${from}`}
          </a>
          <SwitchedOff id="lines-off" off={mirror} />
        </form>
      )}
      {result && <p role={result.failed ? "alert" : "status"}>{result.said}</p>}
    </div>
  );
}

function RecordingRow({ item, mirror, onChanged, ended }: { item: AddedRecording; mirror: boolean; onChanged: () => void; ended: (error: unknown) => boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const [working, setBusy] = useState(false);
  const busy = mirror || working;
  const choose = async (route: string, body?: unknown) => {
    setBusy(true);
    setFailed(null);
    try {
      await send("POST", `/api/recordings/${item.id}/${route}`, body);
      onChanged();
    } catch (error) {
      if (!ended(error)) setFailed(said(error, "Sosia could not change this recording."));
    } finally {
      setBusy(false);
    }
  };
  const named = item.speakers.some((speaker) => speaker.owner);
  return (
    <li className="f">
      <b>
        <a className="mo-link" href={recordingHref(item.id)}>
          {item.name ?? "A held recording"}
        </a>
      </b>
      <span>{item.held ? <Mark tone="held">{heldSays(item.held)}</Mark> : <Mark tone="ok">Searchable</Mark>}{item.held && notShown(item.hiddenFacts) && <small> {notShown(item.hiddenFacts)}</small>}</span>
      <span className="choices">
        {item.onTheMap.length > 0 && <span>On the map: {item.onTheMap.join(", ")}</span>}
        {item.speakers[0]?.atSeconds !== undefined
          ? <a className="mo-link" href={recordingHref(item.id)}>Read the passages and choose your voice</a>
          : !named && item.speakers.length > 0 && <span className="soft">Which of these is you?</span>}
        {item.speakers[0]?.atSeconds === undefined && item.speakers.map((speaker) =>
          speaker.owner ? (
            <button key={speaker.name} type="button" className="btn mo-press" disabled={busy} onClick={() => choose("unname", { speaker: speaker.name })}>
              {speaker.name} is not me
            </button>
          ) : (
            (!named || speaker.atSeconds !== undefined) && (
              <button key={speaker.name} type="button" className="btn mo-press" disabled={busy} onClick={() => choose("speaker", { speaker: speaker.name })}>
                {speaker.name}{speaker.atSeconds !== undefined && ` at ${speaker.atSeconds}s`}: that is me
              </button>
            )
          ),
        )}
        {item.held && !item.heldByOwner && !item.released && (
          <button type="button" className="btn mo-press" disabled={busy} onClick={() => choose("release")}>
            It is not private
          </button>
        )}
        {(!item.held || item.released) && !item.heldByOwner && (
          <button type="button" className="btn mo-press" disabled={busy} onClick={() => choose("hold")}>
            Hold it
          </button>
        )}
        {item.heldByOwner && (
          <button type="button" className="btn mo-press" disabled={busy} onClick={() => choose("release")}>
            Let it be searched
          </button>
        )}
        {failed && <span role="alert">{failed}</span>}
      </span>
    </li>
  );
}
