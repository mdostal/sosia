// The source behind a claim: it lies over the margin, from the right (mo-source).
// It opens every kind of twin link: a piece of evidence, a document at its line, a recording at its turn. A fact has one
// page, the drawn one (Page.tsx): on a screen without a place for it, it stands here as it is.
// A held piece shows its reason; a held recording's words come only when the owner asks.
// Who may see it, and its side, are the owner's choices, made right here.
// Everything in it is record text, shown as text.
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { ApiError, get, send, type Opened, type Recording, type WhatGoes } from "../api.ts";
import { useFollow } from "../follow.ts";
import type { Hold, PaperHoldAnswer, ShownPaper } from "../api/papers.ts";
import { openHref, recordingHref, waitingCardHref } from "../route.ts";
import { sourceCalled } from "./card-words.ts";
import { usePhone } from "./Frame.tsx";
import type { Piece } from "./explain-words.ts";
import { ExplainHead } from "./Explain.tsx";
import { Mark } from "./Marks.tsx";
import { docIdOf, PaperHoldPanel, PaperLiveRegions, PaperWordsBox, usePaperHoldForPanel, type HoldNow } from "./PaperHold.tsx";
import { factIdOf, useOpenedStack } from "./opened-stack.tsx";
import { ItsSide, WhoMaySeeIt } from "./PieceMarks.tsx";
import { RecordingWhy } from "./RecordingHold.tsx";
import { DamagedCopies, damagedIn } from "./DamagedCopies.tsx";
import { State } from "./State.tsx";
import { DAMAGED_COPY } from "./states.ts";
import { day, heldSays, Turn } from "./Turns.tsx";

type Loaded = { state: "loading" } | { state: "open"; found: Opened } | { state: "forgotten"; stillIn: WhatGoes["stillIn"]; marksStay?: string | undefined; copiesLeft?: string[] | undefined } | { state: "failed"; message: string };

const LINK = /^sosia:(evidence|recording)\/(\d+)(?:#(turn|t)=(\d+))?$/;

type SourcePanelProps = { link: string; about?: Piece; canAnswer?: boolean; fromBar?: boolean; suggestion?: number | null; onForgotten?: () => void; onChanged?: () => void; /** A paper was held, let go or forgotten here: what the screen read before is old. */ onPapers?: () => void; onHoldChanged?: (link: string, name: string, nextHold: Hold, nextNow: HoldNow) => void; mirror?: boolean; onClose: () => void; onSessionEnded: () => void };

export function SourcePanel(props: SourcePanelProps) {
  return factIdOf(props.link) === null ? <PaperPanel {...props} /> : <FactPanel {...props} />;
}

/** A fact's drawn page, over the margin. A paper opened from it stands in its place until it is closed: the page waits as it was. */
function FactPanel({ link, mirror = false, onClose, onChanged, onForgotten, onPapers, onSessionEnded }: SourcePanelProps) {
  const pages = useOpenedStack({ first: { id: factIdOf(link)!, link, name: "" }, onSessionEnded, onClosed: onClose, ...(onChanged ? { onChanged } : {}) });
  const { openAt } = pages;
  const [paper, setPaper] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const shown = useRef(link);
  useEffect(() => {
    if (shown.current === link) return;
    shown.current = link;
    setPaper(null);
    openAt([{ id: factIdOf(link)!, link, name: "" }]);
  }, [link, openAt]);
  const back = useRef(false);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (paper !== null || !back.current) return;
    back.current = false;
    if (opener.current?.isConnected) return opener.current.focus();
    // What was held took the button with it: the page says what is there now.
    panel.current?.querySelector<HTMLElement>(".pg-title")?.focus();
  }, [paper]);
  return (
    <>
      <aside ref={panel} className="source mo-source is-page" aria-label="Opened" hidden={paper !== null}>
        {pages.page({
          narrow: true,
          mirror,
          canAnswer: !mirror,
          onOpenSource: (source, button) => {
            opener.current = button;
            setPaper(source);
          },
        })}
      </aside>
      {paper !== null && (
        <PaperPanel
          link={paper}
          mirror={mirror}
          onClose={() => {
            back.current = true;
            setPaper(null);
          }}
          onChanged={() => {
            pages.startOver();
            (onPapers ?? onChanged)?.();
          }}
          onForgotten={() => {
            pages.startOver();
            (onPapers ?? onForgotten)?.();
          }}
          onSessionEnded={onSessionEnded}
        />
      )}
    </>
  );
}

/** about: the piece that was pressed. Then the title and the lines under it are the words of its explanation box, and not only "Source". */
function PaperPanel({ link, about, canAnswer, fromBar = false, suggestion = null, mirror = false, onClose, onSessionEnded, onPapers, onForgotten = onPapers, onChanged = onPapers, onHoldChanged }: SourcePanelProps) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [reloadCount, setReloadCount] = useState(0);
  const panel = useRef<HTMLElement | null>(null);
  const setPanel = useCallback((el: HTMLElement | null) => {
    panel.current = el;
  }, []);
  const heading = useRef<HTMLHeadingElement>(null);
  const restoreInert = useRef<(() => void) | null>(null);
  const phone = usePhone();
  const isDialog = phone && (fromBar || Boolean(about));

  useEffect(() => {
    let live = true;
    if (reloadCount === 0) setLoaded({ state: "loading" });
    get<Opened>("/api/open", { link })
      .then((found) => live && setLoaded({ state: "open", found }))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        const code = error instanceof ApiError ? error.code : "";
        const next: Loaded = {
          state: "failed",
          message: code === "not_found" ? "That is not on file. That does not mean no." : code === "bad_request" ? "That is not a link to the twin." : "Sosia could not open this source.",
        };
        setLoaded((was) => (reloadCount > 0 && was.state === "open" && code !== "not_found" ? was : next));
      });
    return () => {
      live = false;
    };
  }, [link, onSessionEnded, reloadCount]);

  useEffect(() => {
    setReloadCount(0);
  }, [link]);
  // The records changed hands while it lies open.
  useFollow(() => loaded.state !== "forgotten" && setReloadCount((n) => n + 1), loaded.state === "failed");

  const confirmation = useRef<HTMLParagraphElement>(null);
  useEffect(() => heading.current?.focus(), [link]);
  useEffect(() => {
    if (isDialog) heading.current?.focus();
  }, [isDialog]);
  useEffect(() => confirmation.current?.focus(), [loaded.state]);

  // Brief B §4 / B4: up to 760 px the panel fills the screen as a modal dialog and the rest of the page is inert.
  useEffect(() => {
    if (!isDialog) return;
    const node = panel.current;
    if (!node) return;
    const madeInert: HTMLElement[] = [];
    let cur: HTMLElement | null = node;
    while (cur && cur !== document.body) {
      const parent: HTMLElement | null = cur.parentElement;
      if (!parent) break;
      for (const child of Array.from(parent.children)) {
        if (
          child !== cur &&
          child instanceof HTMLElement &&
          !child.inert &&
          !child.hasAttribute("inert") &&
          !child.hasAttribute("aria-live") &&
          child.getAttribute("role") !== "status" &&
          child.getAttribute("role") !== "alert"
        ) {
          child.inert = true;
          child.setAttribute("inert", "");
          madeInert.push(child);
        }
      }
      cur = parent;
    }
    const restore = () => {
      for (const el of madeInert) {
        el.inert = false;
        el.removeAttribute("inert");
      }
      madeInert.length = 0;
      if (restoreInert.current === restore) restoreInert.current = null;
    };
    restoreInert.current = restore;
    return restore;
  }, [isDialog]);

  const closePanel = useCallback(() => {
    // Restore inert synchronously before onClose so the parent can return focus to the opener immediately.
    restoreInert.current?.();
    onClose();
  }, [onClose]);

  const paperSource = loaded.state === "open" ? sourceOf(link, loaded.found) : null;
  const docId = docIdOf(paperSource);
  const fromQuote = loaded.state === "open" && Boolean(loaded.found.evidence);
  const paperHold = usePaperHoldForPanel({
    docId,
    link,
    mirror,
    onChanged: (paperLink, name, nextHold, nextNow) => {
      onHoldChanged?.(paperLink, name, nextHold, nextNow);
      if (nextNow !== "failed") onChanged?.();
    },
    onSessionEnded,
  });

  const showWordsAfterRelease = () => {
    paperHold.setWordsOpened(true);
    if (loaded.state === "open" && !loaded.found.lines && !loaded.found.evidence) {
      setReloadCount((n) => n + 1);
    }
  };

  const forgotten = (goes: WhatGoes) => {
    // A late response must refresh the record without replacing a different source.
    setLoaded((current) => current === loaded ? { state: "forgotten", stillIn: goes.stillIn, marksStay: goes.marksStay, copiesLeft: goes.copiesLeft } : current);
    onForgotten?.();
  };

  useEffect(() => {
    // One press closes one thing: the box over it goes first, and what lies under it stays.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      closePanel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [closePanel]);

  const content = (
    <>
      <div className="source-head">
        {about ? (
          <ExplainHead piece={about} canAnswer={canAnswer} ref={heading} />
        ) : (
          <h2 ref={heading} tabIndex={-1}>
            Source
            {paperHold.info?.name && <span className="visually-hidden">: {paperHold.info.name}</span>}
          </h2>
        )}
        <button type="button" className="btn mo-press" onClick={closePanel}>
          Close
        </button>
      </div>
      {mirror && <State kind="mirror" />}
      {fromBar && mirror && <p className="soft">You cannot answer here: this twin is a copy.</p>}
      {fromBar && !mirror && suggestion != null && suggestion > 0 && (
        <p className="source-answer">
          <a className="btn mo-press" href={waitingCardHref(suggestion)} onClick={() => restoreInert.current?.()}>
            Answer on the card
          </a>
        </p>
      )}
      {loaded.state === "loading" && <p role="status">Opening…</p>}
      {loaded.state === "forgotten" && (
        <p ref={confirmation} tabIndex={-1} role="status" className="source-body">
          This source is forgotten here{loaded.stillIn ? `. It is still in ${loaded.stillIn}` : ""}. If it is added again, it stays out.{loaded.marksStay ? ` ${loaded.marksStay}` : ""}{loaded.copiesLeft?.length ? ` ${DAMAGED_COPY.left(loaded.copiesLeft)}` : ""}
        </p>
      )}
      {loaded.state === "failed" && <p role="alert">{loaded.message}</p>}
      {loaded.state === "open" && (
        <Body
          link={link}
          found={loaded.found}
          paperHold={docId !== null ? { info: paperHold.info, now: paperHold.now, shown: paperHold.shown, showError: paperHold.showError, wordsOpened: paperHold.wordsOpened, onShowWords: showWordsAfterRelease } : null}
          onSessionEnded={onSessionEnded}
        />
      )}
      {fromBar && !mirror && <p className="wrong">Is this wrong? Hold the paper, and what was found in it goes from here.</p>}
      {loaded.state === "open" && docId !== null && (
        <PaperHoldPanel
          info={paperHold.info}
          now={paperHold.now}
          fromQuote={fromQuote}
          mirror={mirror}
          showing={paperHold.shown !== null}
          showBusy={paperHold.showBusy}
          onToggle={() => void paperHold.toggle()}
          onShowHeld={() => void paperHold.showHeld()}
        />
      )}
      {loaded.state === "open" && <WhoMaySeeIt key={link} link={link} onSessionEnded={onSessionEnded} />}
      {loaded.state === "open" && <ItsSide key={`side ${link}`} link={link} onSessionEnded={onSessionEnded} />}
      {loaded.state === "open" && sourceOf(link, loaded.found) && <ForgetIt onForgotten={forgotten} key={`forget ${link}`} source={sourceOf(link, loaded.found)!} onSessionEnded={onSessionEnded} />}
      {!onHoldChanged && docId !== null && <PaperLiveRegions status={paperHold.panelStatus} alert={paperHold.panelAlert} />}
    </>
  );

  return isDialog ? (
    <div ref={setPanel} className="source mo-source" role="dialog" aria-modal={true} aria-label="Source">
      {content}
    </div>
  ) : (
    <aside ref={setPanel} className="source mo-source" aria-label="Source">
      {content}
    </aside>
  );
}

interface PanelPaperHold {
  info: PaperHoldAnswer | null;
  now: HoldNow;
  shown: ShownPaper | null;
  showError: string | null;
  wordsOpened: boolean;
  onShowWords: () => void;
}

function Body({ link, found, paperHold, onSessionEnded }: { link: string; found: Opened; paperHold: PanelPaperHold | null; onSessionEnded: () => void }) {
  const [, kind, id, unit, place] = LINK.exec(link) ?? [];
  const isDocLink = /^sosia:document\/\d+/.test(link);
  if (found.held) {
    if (kind === "recording") {
      return <HeldRecording key={link} id={id!} turn={unit === "turn" ? Number(place) : null} date={found.date ?? null} reason={found.held} onSessionEnded={onSessionEnded} />;
    }
    if (isDocLink && paperHold) {
      const heldNow = paperHold.info ? paperHold.info.state === "held" : true;
      return (
        <div className="source-body">
          <p className="soft">Document</p>
          {paperHold.info?.name && <h3>{paperHold.info.name}</h3>}
          {found.date && <p className="soft">Added {day(found.date)}</p>}
          <PaperWordsBox
            held={heldNow}
            justLetGo={paperHold.now === "free" && !paperHold.wordsOpened}
            wordsOpened={paperHold.wordsOpened}
            fromQuote={false}
            paperName={paperHold.info?.name ?? null}
            shown={paperHold.shown}
            showError={paperHold.showError}
            onShowWords={paperHold.onShowWords}
          >
            <p role="status">Opening…</p>
          </PaperWordsBox>
        </div>
      );
    }
    return (
      <div className="source-body">
        <Mark tone="held" />
        <p>{heldSays(found.held)} It stays out of every answer, and its words are not shown here.</p>
      </div>
    );
  }
  if (found.evidence) {
    const origin = found.origin;
    const quoteHeld = paperHold?.info?.state === "held";
    const quoteJustLetGo = paperHold?.now === "free" && !paperHold.wordsOpened;
    const quoteBody = (
      <>
        {found.context?.map((context, i) => <p key={i} className="soft">{context}</p>)}
        <blockquote className="mo-exact">{found.evidence.passage}</blockquote>
        <p className="soft">
          {found.sourceName ?? sourceCalled(found.evidence.source, found.origin?.from === "recording")}
        </p>
        {/^sosia:document\/\d+#(?:line|slide)=\d+$/.test(found.evidence.source) && (
          <p>
            <a className="mo-link" href={openHref(found.evidence.source)}>
              Open the document at this {found.evidence.source.includes("#slide=") ? "slide" : "line"}
            </a>
          </p>
        )}
        {origin?.from === "recording" && origin.link && (
          <p>
            <a className="mo-link" href={openHref(origin.link)}>
              Open the recording it comes from
            </a>
          </p>
        )}
      </>
    );
    return (
      <div className="source-body">
        <p className="soft">Evidence</p>
        {paperHold ? (
          <PaperWordsBox
            held={Boolean(quoteHeld)}
            justLetGo={Boolean(quoteJustLetGo)}
            wordsOpened={paperHold.wordsOpened}
            fromQuote
            paperName={paperHold.info?.name ?? null}
            shown={paperHold.shown}
            showError={paperHold.showError}
            onShowWords={paperHold.onShowWords}
          >
            {quoteBody}
          </PaperWordsBox>
        ) : (
          quoteBody
        )}
      </div>
    );
  }
  if (found.lines) {
    const docHeld = paperHold?.info?.state === "held";
    const docJustLetGo = paperHold?.now === "free" && !paperHold.wordsOpened;
    const docLines = (
      <>
        {found.note ? (
          <p>{found.note === "pictures only" ? "The file is kept. It holds pictures only; Sosia cannot read their words yet." : "The file is kept, but Sosia found no text in it."}</p>
        ) : (
          <ol className="doc-at" aria-label="Where it is written">
            {found.lines.map((line) => (
              <li key={line.line} value={line.line} className={line.here ? "here" : undefined} aria-current={line.here ? "true" : undefined}>
                {line.text}
              </li>
            ))}
          </ol>
        )}
        {found.lineCount !== undefined && found.lineCount > 0 && <p className="soft">{found.lineCount.toLocaleString("en")} lines in all.</p>}
      </>
    );
    return (
      <div className="source-body">
        <p className="soft">Document</p>
        {(found.name || paperHold?.info?.name) && <h3>{found.name ?? paperHold?.info?.name}</h3>}
        {found.date && <p className="soft">Added {day(found.date)}</p>}
        {paperHold ? (
          <PaperWordsBox
            held={Boolean(docHeld)}
            justLetGo={Boolean(docJustLetGo)}
            wordsOpened={paperHold.wordsOpened}
            fromQuote={false}
            paperName={paperHold.info?.name ?? found.name ?? null}
            shown={paperHold.shown}
            showError={paperHold.showError}
            onShowWords={paperHold.onShowWords}
          >
            {docLines}
          </PaperWordsBox>
        ) : (
          docLines
        )}
      </div>
    );
  }
  return (
    <div className="source-body">
      {found.title && <h3>{found.title}</h3>}
      {found.date && <p className="soft">{day(found.date)}</p>}
      <ol className="turns" aria-label="Where it was said">
        {found.turns?.map((turn, i) => <Turn key={i} turn={turn} here={turn.here} />)}
      </ol>
      {id && (
        <p>
          <a className="mo-link" href={recordingHref(id, unit === "turn" ? Number(place) : null)}>
            Read the whole recording
          </a>
        </p>
      )}
    </div>
  );
}

type Shown = { state: "asked" } | { state: "loading" } | { state: "shown"; recording: Extract<Recording, { title: string }> } | { state: "failed" };

/** A held recording: its date and reason. Its words come only after a deliberate "Show it to me". */
function HeldRecording({ id, turn, date, reason, onSessionEnded }: { id: string; turn: number | null; date: string | null; reason: string; onSessionEnded: () => void }) {
  const [shown, setShown] = useState<Shown>({ state: "asked" });
  const note = useRef<HTMLParagraphElement>(null);
  const here = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (shown.state !== "shown") return;
    note.current?.focus();
    here.current?.scrollIntoView?.({ block: "center" });
  }, [shown.state]);

  const show = () => {
    setShown({ state: "loading" });
    get<Recording>(`/api/recordings/${id}`, { show: 1 })
      .then((recording) => setShown(recording.turns ? { state: "shown", recording } : { state: "failed" }))
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        setShown({ state: "failed" });
      });
  };

  return (
    <div className="source-body">
      <p className="soft">A recording{date ? ` from ${day(date)}` : ""}</p>
      <RecordingWhy held={reason} />
      <p>
        <a className="mo-link" href={recordingHref(id, turn)}>
          Decide on its own page
        </a>
      </p>
      {shown.state === "asked" && (
        <button type="button" className="btn mo-press" onClick={show}>
          Show it to me
        </button>
      )}
      {shown.state === "loading" && <p role="status">Opening…</p>}
      {shown.state === "failed" && <p role="alert">Sosia could not show this recording.</p>}
      {shown.state === "shown" && (
        <>
          <p ref={note} tabIndex={-1} className="held-note">
            Shown to you only. It is still held: its words stay out of every answer.
          </p>
          <h3>{shown.recording.title}</h3>
          <ol className="turns" aria-label="What was said">
            {shown.recording.turns.map((line, i) => (
              <Turn key={line.link} ref={i === turn ? here : undefined} turn={line} here={i === turn} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

const SOURCE = /^sosia:(document|recording|writing)\/(\d+)(?:#.*)?$/;

/** The source a panel shows, if it shows one: a fact is not a source, and is forgotten only with its proof. */
export function sourceOf(link: string, found: Opened): string | null {
  for (const candidate of [link, found.link, found.evidence?.source, found.origin?.from === "recording" ? found.origin.link : undefined]) {
    const match = candidate ? SOURCE.exec(candidate) : null;
    if (match) return `sosia:${match[1]}/${match[2]}`;
  }
  return null;
}

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

type Forgetting = { state: "idle" } | { state: "asking" } | { state: "shown"; goes: WhatGoes } | { state: "forgetting"; goes: WhatGoes };

/**
 * Forget this source (so-16): the button first says what goes with it, and
 * only "Forget it" removes it, from the record, index, files, chats and the
 * writing set, and keeps it from coming back. In a mirror the piece is hidden
 * here and stays in the program it came from.
 */
function ForgetIt({ source, onSessionEnded, onForgotten }: { source: string; onForgotten: (goes: WhatGoes) => void; onSessionEnded: () => void }) {
  const [step, setStep] = useState<Forgetting>({ state: "idle" });
  const [problem, setProblem] = useState<string | null>(null);
  const [damaged, setDamaged] = useState<string[] | null>(null);
  const name = useId();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // A damaged copy that stopped it has the focus itself.
    if (step.state === "shown" && !damaged) heading.current?.focus();
  }, [step.state, damaged]);

  const failed = (error: unknown, fallback: string) => {
    if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
    setProblem(error instanceof ApiError ? error.message : fallback);
  };

  const ask = () => {
    setProblem(null);
    setStep({ state: "asking" });
    get<WhatGoes>("/api/forget", { link: source })
      .then((goes) => setStep({ state: "shown", goes }))
      .catch((error: unknown) => {
        setStep({ state: "idle" });
        failed(error, "Sosia could not tell what goes with it. Nothing was forgotten.");
      });
  };

  const forget = (goes: WhatGoes, leave?: string[]) => {
    setProblem(null);
    setDamaged(null);
    setStep({ state: "forgetting", goes });
    send<{ forgotten: true; goes: WhatGoes }>("POST", "/api/forget", { link: source, ...(leave ? { leave } : {}) })
      .then((done) => onForgotten(done.goes))
      .catch((error: unknown) => {
        setStep({ state: "shown", goes });
        const files = damagedIn(error);
        if (files) return setDamaged(files);
        failed(error, "Sosia could not forget it. Nothing was forgotten.");
      });
  };

  if (step.state === "idle" || step.state === "asking") {
    return (
      <div className="source-body">
        <button type="button" className="btn mo-press" onClick={ask} disabled={step.state === "asking"}>
          Forget this source
        </button>
        {problem && <p role="alert">{problem}</p>}
      </div>
    );
  }
  const { goes } = step;
  const also = [
    goes.evidence && count(goes.evidence, "piece of proof", "pieces of proof"),
    goes.suggestions && count(goes.suggestions, "suggestion"),
    goes.files && count(goes.files, "kept file"),
    goes.chats && count(goes.chats, "chat"),
    goes.writing && count(goes.writing, "piece of writing", "pieces of writing"),
    goes.snapshots && count(goes.snapshots, "older snapshot"),
    goes.backups && count(goes.backups, "backup"),
  ].filter(Boolean) as string[];
  return (
    <section className="source-body forget-it" aria-labelledby={`${name}-h`}>
      <h3 id={`${name}-h`} ref={heading} tabIndex={-1}>
        Forget this source
      </h3>
      <p>
        Forgetting <b>{goes.name}</b> takes it out of the record, the index, its files, the chats that used it and the writing set, and keeps it out if it is added again.
      </p>
      {goes.stillIn && <p>This twin is a mirror: it is hidden here, and it is still in {goes.stillIn}.</p>}
      {goes.facts.gone.length > 0 && <p>Facts that go with it: {goes.facts.gone.join(", ")}.</p>}
      {goes.facts.weaker.length > 0 && <p>Facts that keep other proof, and get weaker: {goes.facts.weaker.join(", ")}.</p>}
      {also.length > 0 && <p>Also: {also.join(", ")}.</p>}
      {goes.publicCopies && goes.publicCopies.length > 0 && (
        <p>
          {goes.publicCopies.length === 1 ? "A public copy you made holds it" : "Public copies you made hold it"}: {goes.publicCopies.map((copy) => copy.file).join(", ")}. Sosia cannot change {goes.publicCopies.length === 1 ? "that file" : "those files"}: write a new copy and put it in {goes.publicCopies.length === 1 ? "its" : "their"} place.
        </p>
      )}
      {goes.marksStay && <p>{goes.marksStay}</p>}
      <p className="soft">{goes.outOfReach}</p>
      <p>
        <button type="button" className="btn mo-press" onClick={() => forget(goes)} disabled={step.state === "forgetting"}>
          Forget it
        </button>{" "}
        <button type="button" className="btn mo-press" onClick={() => { setDamaged(null); setStep({ state: "idle" }); }} disabled={step.state === "forgetting"}>
          Keep it
        </button>
      </p>
      {damaged && <DamagedCopies files={damaged} busy={step.state === "forgetting"} onLeave={() => forget(goes, damaged)} />}
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
