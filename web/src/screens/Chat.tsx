// Talk to the twin (story ap-17): a question, the answer as it comes, and
// then each sentence as Sosia checked it. A claim opens its source beside the
// answer with one press; a claim without a good link stands between daggers
// and says why. Under each answer: what was sent, and to whom.
// While an answer comes it says it is not checked yet, and a screen reader
// hears it once, when it is done, never word by word.
// Chats are kept on this computer (ap-18): the owner can go on with one, or
// delete it. Pasted text is noted; it goes as material, not as the owner's words.
// What waits for the owner is asked here too, in short talks (so-05, parts/Review.tsx).
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, send, talk, type ChatEvent, type ChatSummary, type KeptChat, type Claim as Checked, type ModelAnswer, type ModelView, type SentTo, type Side, type SidesView } from "../api.ts";
import { useCopy, useFollow } from "../follow.ts";
import { timelineHref } from "../route.ts";
import { Claim, hasWords, plainWords, sentences, Words } from "../parts/Claim.tsx";
import { DraftCheck, PasteDraft } from "../parts/DraftCheck.tsx";
import { ModelStopped } from "../parts/ModelStopped.tsx";
import { Review } from "../parts/Review.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";

type End = { kind: "done" } | { kind: "stopped" } | { kind: "error"; code: string; message: string };

interface Turn {
  question: string;
  pasted?: boolean;
  /**
   * Asked as a draft for the chat's side (ap-12): then it can be checked and copied, never sent.
   * A kept chat does not keep this flag, so a reopened turn has no check row: the check reads the
   * twin as it is now, and the owner can check that text again under "Check a draft you wrote".
   */
  draft?: boolean;
  text: string;
  sent: string[];
  claims: Checked[] | null;
  /** The model that answered, by name, when the server said so. */
  model: string | null;
  destination: SentTo | null;
  end: End | null;
}

type Model = { state: "loading" } | { state: "none"; problem: string | null } | { state: "set"; view: ModelView } | { state: "unknown" };

const FIX_IN_SETTINGS = new Set(["no_model", "bad_key", "not_signed_in", "too_many", "unknown_model", "model_not_running"]);

/** `ask`: a question put in the box, not sent (Home's sample question). */
export function Chat({ ask: asked = null, onSessionEnded }: { ask?: string | null; onSessionEnded: () => void }) {
  const [model, setModel] = useState<Model>({ state: "loading" });
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [sides, setSides] = useState<Side[]>([]);
  const [side, setSide] = useState<number | null>(null);
  const chatId = useRef<string | null>(null);
  const stopper = useRef<AbortController | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [pasted, setPasted] = useState(false);
  const [draft, setDraft] = useState(false);
  const [kept, setKept] = useState<ChatSummary[] | null>(null);
  const [keptProblem, setKeptProblem] = useState<string | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  /** How many answers have ended: after each one, whether the model runs is asked again. */
  const [ended, setEnded] = useState(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /** The kept chats, newest first. */
  const loadKept = useCallback(() => {
    if (!alive.current) return;
    get<{ items: ChatSummary[] }>("/api/chats")
      .then((page) => {
        if (!alive.current) return;
        setKept(page.items);
        setKeptProblem(null);
      })
      .catch((error: unknown) => {
        if (!alive.current) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        setKeptProblem(error instanceof ApiError ? error.message : "Sosia could not read your chats.");
      });
  }, [onSessionEnded]);
  useEffect(() => loadKept(), [loadKept]);

  useEffect(() => {
    let live = true;
    get<ModelAnswer>("/api/model")
      .then((answer) => live && setModel(answer.model ? { state: "set", view: answer.model } : { state: "none", problem: answer.problem ?? null }))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        setModel({ state: "unknown" });
      });
    get<SidesView>("/api/sides")
      .then((view) => live && setSides(view.sides))
      .catch(() => undefined);
    return () => {
      live = false;
      stopper.current?.abort();
    };
  }, [onSessionEnded]);

  // The chats and the sides are not the records, so only what could not be read while the switch ran is read again.
  const copy = useCopy(false);
  useFollow(() => {
    if (keptProblem) loadKept();
  }, keptProblem !== null);

  useEffect(() => heading.current?.focus(), []);

  /** Asks in this chat. The turn is kept here as it grows and shown after each line. */
  const ask = async (initial: Turn, at: number) => {
    const { question, pasted: wasPasted, draft: asDraft } = initial;
    const stop = new AbortController();
    stopper.current = stop;
    setBusy(true);
    setAnnounce("");
    let turn = initial;
    const show = (next: Turn) => {
      turn = next;
      setTurns((all) => all.map((t, i) => (i === at ? next : t)));
    };
    const onEvent = (event: ChatEvent) => {
      if (event.kind === "text") show({ ...turn, text: turn.text + event.text });
      else if (event.kind === "looked") show({ ...turn, sent: [...new Set([...turn.sent, ...event.passages.map((p) => p.link)])] });
      else if (event.kind === "claims") show({ ...turn, claims: event.claims });
      else if (event.kind === "model") show({ ...turn, model: event.model });
      else show({ ...turn, end: event });
    };
    try {
      const body = { ...(chatId.current ? { id: chatId.current } : {}), text: question, ...(wasPasted ? { pasted: true } : {}), ...(side === null ? {} : { side }), ...(asDraft ? { draft: true } : {}) };
      const id = await talk(body, stop.signal, onEvent, (id) => {
        chatId.current = id;
        setCurrent(id);
      });
      if (id) chatId.current = id;
      if (!turn.end) show({ ...turn, end: { kind: "done" } });
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      if (!turn.end)
        show({
          ...turn,
          end: stop.signal.aborted
            ? { kind: "stopped" }
            : error instanceof ApiError
              ? { kind: "error", code: error.code, message: error.message }
              : { kind: "error", code: "failed", message: "Sosia could not reach its server. Nothing was changed." },
        });
    } finally {
      stopper.current = null;
      setBusy(false);
      setEnded((n) => n + 1);
      loadKept();
    }
    setAnnounce(spoken(turn));
  };

  const submit = (form: HTMLFormElement) => {
    const box = form.elements.namedItem("question") as HTMLInputElement;
    const text = box.value.trim();
    if (!text || busy) return;
    box.value = "";
    const wasPasted = pasted;
    setPasted(false);
    const at = turns.length;
    const turn: Turn = {
      question: text, ...(wasPasted ? { pasted: true } : {}), ...(draft ? { draft: true } : {}), text: "", sent: [], claims: null, end: null,
      model: null, destination: model.state === "set" ? model.view : null,
    };
    setTurns((all) => [...all, turn]);
    void ask(turn, at);
  };

  /** Goes on with a kept chat: its turns come back, and the next question goes into it. */
  const goOn = async (id: string) => {
    if (busy) return;
    try {
      const chat = await get<KeptChat>(`/api/chats/${encodeURIComponent(id)}`);
      chatId.current = chat.id;
      setCurrent(chat.id);
      setSide(chat.side ?? null);
      setTurns(turnsOf(chat));
      setAnnounce(`Going on with: ${chat.title}`);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setKeptProblem(error instanceof ApiError ? error.message : "Sosia could not open that chat.");
      loadKept();
    }
  };

  const fresh = () => {
    if (busy) return;
    chatId.current = null;
    setCurrent(null);
    setTurns([]);
  };

  /** Deletes a kept chat, and with it the owner's words from it in writing.db. */
  const remove = async (id: string) => {
    try {
      await send<null>("DELETE", `/api/chats/${encodeURIComponent(id)}`);
      if (chatId.current === id) fresh();
      setAnnounce("The chat is deleted.");
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setKeptProblem(error instanceof ApiError ? error.message : "Sosia could not delete that chat.");
    }
    loadKept();
  };

  const onOpen = useCallback((link: string, from: HTMLElement) => {
    opener.current = from;
    setOpen(link);
  }, []);
  const close = useCallback(() => {
    setOpen(null);
    opener.current?.focus();
  }, []);

  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Talk to your twin
      </h1>
      {model.state === "loading" && <p role="status">Opening…</p>}
      {model.state !== "loading" && <Review onSessionEnded={onSessionEnded} />}
      {model.state === "none" && (
        <>
          {asked && <p className="talk-asked">To ask “{asked}”, your twin needs a model first.</p>}
          <NoModel problem={model.problem} />
          <PasteDraft sides={sides} onSessionEnded={onSessionEnded} />
        </>
      )}
      {(model.state === "set" || model.state === "unknown") && (
        <div className="talk mo-appear">
          {model.state === "unknown" && <p className="soft">Sosia could not read which model is chosen. You can still ask.</p>}
          <ModelStopped again={ended} />
          <Kept chats={kept} problem={keptProblem} current={current} busy={busy} onGoOn={goOn} onDelete={remove} onNew={fresh} />
          {sides.length > 0 && (
            <p className="talk-side">
              <label htmlFor="talk-side">Ask from</label>
              <select id="talk-side" value={side === null ? "" : String(side)} disabled={turns.length > 0} onChange={(event) => setSide(event.target.value === "" ? null : Number(event.target.value))}>
                <option value="">All of your life</option>
                {sides.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              {turns.length > 0 && (
                <>
                  <span className="soft">A chat stays in its side.</span>
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() => {
                      fresh();
                      setAnnounce("A new chat. Pick its side.");
                    }}
                  >
                    Start a new chat
                  </button>
                </>
              )}
            </p>
          )}
          <ol className="talk-turns" aria-label="This chat">
            {turns.map((turn, i) => (
              <li key={i}>
                <h2 className="talk-question">{turn.question}</h2>
                {turn.pasted && <p className="soft talk-pasted">You pasted this. It went as material, not as your words.</p>}
                <Answer turn={turn} to={turn.destination} onOpen={onOpen} />
                {turn.draft && turn.end?.kind === "done" && hasWords(turn.text) && <DraftCheck text={turn.text} side={side} sideName={sides.find((s) => s.id === side)?.name ?? null} onSessionEnded={onSessionEnded} />}
              </li>
            ))}
          </ol>
          <form
            className="talk-ask"
            aria-label="Ask"
            onSubmit={(event) => {
              event.preventDefault();
              submit(event.currentTarget);
            }}
          >
            <input
              name="question"
              aria-label="Ask your twin"
              aria-describedby={pasted ? "talk-pasted-note" : undefined}
              placeholder="Ask your twin…"
              defaultValue={asked ?? undefined}
              maxLength={8000}
              autoComplete="off"
              onPaste={() => setPasted(true)}
              onChange={(event) => event.currentTarget.value.trim() === "" && setPasted(false)}
            />
            <label className="talk-draft">
              <input type="checkbox" checked={draft} onChange={(event) => setDraft(event.target.checked)} /> A draft
            </label>
            {busy ? (
              <button type="button" className="btn mo-press" onClick={() => stopper.current?.abort()}>
                Stop
              </button>
            ) : (
              <button type="submit" className="btn btn-twin mo-press">
                Ask
              </button>
            )}
          </form>
          {pasted && (
            <p id="talk-pasted-note" className="talk-pasted" role="note">
              Something is pasted in. It goes to the model as material, not as your words, and it does not teach your own model how you write unless you say so.
            </p>
          )}
          <PasteDraft sides={sides} onSessionEnded={onSessionEnded} />
          <p className="soft footnote">“Not on file” does not mean no. It means nothing in the twin says it yet.</p>
          <p className="soft footnote">Chats are kept on this computer, with links to your record, not copies. What you type teaches your own model how you write; the model’s words never do.</p>
        </div>
      )}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true" data-testid="announce">
        {announce}
      </div>
      {open && <SourcePanel link={open} mirror={copy} onClose={close} onSessionEnded={onSessionEnded} />}
    </>
  );
}

/** A kept chat as turns again: each question with the answer that came to it. */
function turnsOf(chat: KeptChat): Turn[] {
  const out: Turn[] = [];
  for (const said of chat.turns) {
    if (said.by === "owner") out.push({ question: said.text, ...(said.pasted ? { pasted: true } : {}), text: "", sent: [], claims: [], model: null, destination: null, end: { kind: "done" } });
    else if (out.length) out[out.length - 1] = { ...out[out.length - 1]!, text: said.text, sent: said.sent ?? [], claims: said.claims ?? [], model: said.answeredBy ?? null, destination: said.sentTo ?? null };
  }
  return out;
}

/** The kept chats: go on with one, or delete it after one more press. */
function Kept({ chats, problem, current, busy, onGoOn, onDelete, onNew }: { chats: ChatSummary[] | null; problem: string | null; current: string | null; busy: boolean; onGoOn: (id: string) => void; onDelete: (id: string) => void; onNew: () => void }) {
  const [asking, setAsking] = useState<string | null>(null);
  if (!chats?.length && !problem) return null;
  return (
    <section className="talk-chats" aria-label="Your chats">
      <h2>Your chats</h2>
      {problem && <p role="alert" className="talk-error">{problem}</p>}
      {current && (
        <button type="button" className="btn mo-press" onClick={onNew} disabled={busy}>
          New chat
        </button>
      )}
      <ul>
        {(chats ?? []).map((chat) => (
          <li key={chat.id} className="talk-chat">
            <button type="button" className="text-button mo-press" onClick={() => onGoOn(chat.id)} disabled={busy} aria-current={chat.id === current ? "true" : undefined}>
              Go on: {chat.title}
            </button>
            <span className="soft">{new Date(chat.updatedAt).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })}</span>
            {asking === chat.id ? (
              <span className="talk-chat-confirm" role="group" aria-label={`Delete ${chat.title}?`}>
                <span>Delete it? Its words go from this computer.</span>
                <button type="button" className="btn mo-press" onClick={() => { setAsking(null); onDelete(chat.id); }} disabled={busy && chat.id === current}>
                  Delete
                </button>
                <button type="button" className="text-button mo-press" onClick={() => setAsking(null)}>
                  Keep it
                </button>
              </span>
            ) : (
              <button type="button" className="text-button mo-press" aria-label={`Delete ${chat.title}`} onClick={() => setAsking(chat.id)}>
                Delete
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function NoModel({ problem }: { problem: string | null }) {
  return (
    <div className="talk-none mo-appear">
      <p>No model is chosen yet, so your twin cannot talk. Search and your record work without one.</p>
      {problem && <p className="soft">{problem}</p>}
      <p className="talk-ways">
        <a className="btn btn-twin mo-press" href="#/settings#who">
          Choose a model in Settings
        </a>{" "}
        <a className="btn mo-press" href="#/record">
          Search your record
        </a>
      </p>
    </div>
  );
}

/** What a screen reader hears, once, when the answer is done. */
function spoken(turn: Turn): string {
  const words = plainWords(turn.text).trim();
  if (turn.end?.kind === "error") return `${words ? `${words} ` : ""}${turn.end.message}`;
  if (turn.end?.kind === "stopped") return `${words ? `${words} ` : ""}Stopped. What came is kept.`;
  const bad = turn.claims?.filter((claim) => !claim.good).length ?? 0;
  return `${words}${bad ? ` ${bad === 1 ? "One sentence is" : `${bad} sentences are`} not from your twin.` : ""}`;
}

function Answer({ turn, to, onOpen }: { turn: Turn; to: SentTo | null; onOpen: (link: string, from: HTMLElement) => void }) {
  const coming = turn.end === null;
  const notes = (turn.claims ?? []).filter((claim) => claim.good);
  return (
    <article className="talk-answer" aria-label={`Answer to: ${turn.question}`} aria-busy={coming}>
      {coming && (
        <p className="talk-unchecked">
          <span className="mark-word">Not checked yet.</span> The links are checked when the answer is done.
        </p>
      )}
      {turn.claims ? <Checked text={turn.text} claims={turn.claims} onOpen={onOpen} /> : turn.text && <Raw text={turn.text} />}
      {!turn.claims && turn.end?.kind === "stopped" && <p className="talk-unchecked">Not checked: it was stopped before Sosia could check it.</p>}
      {turn.end?.kind === "stopped" && <p className="soft">Stopped. What came is kept.</p>}
      {turn.end?.kind === "error" && (
        <p role="alert" className="talk-error">
          {turn.end.message}{" "}
          {FIX_IN_SETTINGS.has(turn.end.code) && (
            <a className="mo-link" href="#/settings#who">
              Settings
            </a>
          )}
        </p>
      )}
      {notes.length > 0 && (
        <ol className="talk-notes" aria-label="Sources">
          {notes.map((claim, i) => (
            <li key={i}>
              <span className="claim-number">{i + 1}</span>{" "}
              {claim.links.map((link) => (
                <span key={link} className="talk-note-links">
                  <button type="button" className="text-button mo-press" onClick={(event) => onOpen(link, event.currentTarget)}>
                    Open {link}
                  </button>{" "}
                  <a className="mo-link" href={timelineHref(link)}>
                    On the timeline
                  </a>{" "}
                </span>
              ))}
            </li>
          ))}
        </ol>
      )}
      {turn.model && <p className="soft talk-model">Answered by {turn.model}.</p>}
      <Sent sent={turn.sent} to={to} coming={coming} />
    </article>
  );
}

function Sent({ sent, to, coming }: { sent: string[]; to: SentTo | null; coming: boolean }) {
  const where = to ? (to.online ? to.to : `${to.model} on this computer`) : "the model";
  const what = sent.length === 0 ? "Nothing from your twin" : sent.length === 1 ? "1 passage from your twin" : `${sent.length.toLocaleString("en")} passages from your twin`;
  const verb = coming ? (sent.length === 1 ? "has been" : "have been") : sent.length === 1 || sent.length === 0 ? "was" : "were";
  return (
    <details className="talk-sent">
      <summary>
        {what} {verb} sent to {where}.
      </summary>
      {sent.length > 0 ? (
        <ul>
          {sent.map((link) => (
            <li key={link}>
              <code>{link}</code>
            </li>
          ))}
        </ul>
      ) : (
        <p className="soft">Only your question went.</p>
      )}
    </details>
  );
}

/** The answer while it comes: words only, nothing loaded, not yet checked. */
function Raw({ text }: { text: string }) {
  return (
    <div className="talk-text">
      {text.split(/\n{2,}/).map((part, i) => (
        <p key={i}>
          <Words text={part} />
        </p>
      ))}
    </div>
  );
}

/** The answer once checked: each sentence lined up with the server's claim for it, in order. */
function Checked({ text, claims, onOpen }: { text: string; claims: Checked[]; onOpen: (link: string, from: HTMLElement) => void }) {
  let next = 0;
  let number = 0;
  const paragraphs = text.split(/\n{2,}/).map((part, p) => {
    const out: React.ReactNode[] = [];
    for (const [s, piece] of sentences(part).entries()) {
      const claim = claims[next];
      if (claim && (claim.text === piece || claim.text.startsWith(`${piece} `))) {
        next += 1;
        out.push(<Claim key={s} claim={claim} number={claim.good ? ++number : null} onOpen={onOpen} />);
      } else if (hasWords(piece)) {
        out.push(
          <span key={s}>
            <Words text={piece} />{" "}
          </span>,
        );
      }
    }
    return out.length ? <p key={p}>{out}</p> : null;
  });
  const rest = claims.slice(next);
  return (
    <div className="talk-text">
      {paragraphs}
      {rest.length > 0 && (
        <p>
          {rest.map((claim, i) => (
            <Claim key={i} claim={claim} number={claim.good ? ++number : null} onOpen={onOpen} />
          ))}
        </p>
      )}
    </div>
  );
}
