// Talk to the twin (story ap-17): a question, the answer as it comes, and
// then each sentence as Sosia checked it. A claim opens its source beside the
// answer with one press; a claim without a good link stands between daggers
// and says why. Under each answer: what was sent, and to whom.
// While an answer comes it says it is not checked yet, and a screen reader
// hears it once, when it is done, never word by word.
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get, talk, type ChatEvent, type Claim as Checked, type ModelAnswer, type ModelView, type Side, type SidesView } from "../api.ts";
import { timelineHref } from "../route.ts";
import { Claim, hasWords, plainWords, sentences, Words } from "../parts/Claim.tsx";
import { DraftCheck, PasteDraft } from "../parts/DraftCheck.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";

type End = { kind: "done" } | { kind: "stopped" } | { kind: "error"; code: string; message: string };

interface Turn {
  question: string;
  /** Asked as a draft for the chat's side (ap-12): then it can be checked and copied, never sent. */
  draft: boolean;
  text: string;
  sent: string[];
  claims: Checked[] | null;
  /** The model that answered, by name, when the server said so. */
  model: string | null;
  end: End | null;
}

type Model = { state: "loading" } | { state: "none"; problem: string | null } | { state: "set"; view: ModelView } | { state: "unknown" };

const FIX_IN_SETTINGS = new Set(["no_model", "bad_key", "not_signed_in", "too_many", "unknown_model", "model_not_running"]);

export function Chat({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [model, setModel] = useState<Model>({ state: "loading" });
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [sides, setSides] = useState<Side[]>([]);
  const [side, setSide] = useState<number | null>(null);
  const [draft, setDraft] = useState(false);
  const chatId = useRef<string | null>(null);
  const stopper = useRef<AbortController | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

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

  useEffect(() => heading.current?.focus(), []);

  /** Asks in this chat. The turn is kept here as it grows and shown after each line. */
  const ask = async (question: string, at: number, asDraft: boolean) => {
    const stop = new AbortController();
    stopper.current = stop;
    setBusy(true);
    setAnnounce("");
    let turn: Turn = { question, draft: asDraft, text: "", sent: [], claims: null, model: null, end: null };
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
      const id = await talk({ ...(chatId.current ? { id: chatId.current } : {}), text: question, ...(side === null ? {} : { side }), ...(asDraft ? { draft: true } : {}) }, stop.signal, onEvent, (id) => (chatId.current = id));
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
    }
    setAnnounce(spoken(turn));
  };

  const submit = (form: HTMLFormElement) => {
    const box = form.elements.namedItem("question") as HTMLInputElement;
    const text = box.value.trim();
    if (!text || busy) return;
    box.value = "";
    const at = turns.length;
    setTurns((all) => [...all, { question: text, draft, text: "", sent: [], claims: null, model: null, end: null }]);
    void ask(text, at, draft);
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
      {model.state === "none" && (
        <>
          <NoModel problem={model.problem} />
          <PasteDraft sides={sides} onSessionEnded={onSessionEnded} />
        </>
      )}
      {(model.state === "set" || model.state === "unknown") && (
        <div className="talk mo-appear">
          {model.state === "unknown" && <p className="soft">Sosia could not read which model is chosen. You can still ask.</p>}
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
                      chatId.current = null;
                      setTurns([]);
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
                <Answer turn={turn} to={model.state === "set" ? model.view : null} onOpen={onOpen} />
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
            <input name="question" aria-label="Ask your twin" placeholder="Ask your twin…" maxLength={8000} autoComplete="off" />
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
          <PasteDraft sides={sides} onSessionEnded={onSessionEnded} />
          <p className="soft footnote">“Not on file” does not mean no. It means nothing in the twin says it yet.</p>
        </div>
      )}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true" data-testid="announce">
        {announce}
      </div>
      {open && <SourcePanel link={open} onClose={close} onSessionEnded={onSessionEnded} />}
    </>
  );
}

function NoModel({ problem }: { problem: string | null }) {
  return (
    <div className="talk-none mo-appear">
      <p>No model is chosen yet, so your twin cannot talk. Search and your record work without one.</p>
      {problem && <p className="soft">{problem}</p>}
      <p className="talk-ways">
        <a className="btn btn-twin mo-press" href="#/settings">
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

function Answer({ turn, to, onOpen }: { turn: Turn; to: ModelView | null; onOpen: (link: string, from: HTMLElement) => void }) {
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
            <a className="mo-link" href="#/settings">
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

function Sent({ sent, to, coming }: { sent: string[]; to: ModelView | null; coming: boolean }) {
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
