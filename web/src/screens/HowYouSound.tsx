// How you sound (vt-04, design .pHive/design/voice-cards/v3.html): a hand of two cards, two versions of one
// note. The front one is readable; a tap, a sideways drag or an arrow key brings the other forward. Thrown up
// (or "Version N is me") it is the owner. Later puts it off; Neither says neither sounds like them; Fix it
// takes their own words. Save first, move after: a card leaves only once the server has kept the answer,
// and a failed save keeps the card and says so. Rounds of five; no counts of what is left, no score, no
// names of voices or models.
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { ApiError, get, send, type VoiceAnswered, type VoiceCard, type VoiceRound } from "../api.ts";
import { Deck, type DeckHandle, type Way } from "../parts/Deck.tsx";

const ICON = {
  up: "M10 16V4M5 9l5-5 5 5",
  down: "M10 4v12M5 11l5 5 5-5",
  no: "M5 5l10 10M15 5L5 15",
  pen: "M4 16l1-4 8-8 3 3-8 8z",
  undo: "M8 4L4 8l4 4M4 8h8a4 4 0 0 1 0 8H9",
  yes: "M4 10.5l4 4 8-9",
};
const Icon = ({ name }: { name: keyof typeof ICON }) => (
  <svg className="vc-ic" viewBox="0 0 20 20" aria-hidden="true">
    <path d={ICON[name]} />
  </svg>
);

const WORDS = ["No", "One", "Two", "Three", "Four", "Five"];
const SAYS: Record<VoiceAnswered["answer"], string> = { first: "Version 1 is me", second: "Version 2 is me", neither: "Neither", fixed: "In your own words" };
const quoteOf = (a: VoiceAnswered) => (a.answer === "second" ? a.second : a.answer === "fixed" ? (a.words ?? "") : a.first);
const CUT_AT = 420;

type Step = Way | "aside";
type Failed = { retry: () => void };
type Fixing = { start: string; text: string; err: boolean; ask: boolean };
/** One answer as sent: which route, what body, and how the card leaves. */
type Send = { route: "answer" | "fix" | "change"; body: Record<string, unknown>; way: Step; said: string };

export function HowYouSound({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [round, setRound] = useState<VoiceRound | null>(null);
  const [none, setNone] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [earlier, setEarlier] = useState<VoiceAnswered[]>([]);
  const [listOpen, setListOpen] = useState(false);
  const [front, setFront] = useState<1 | 2>(1);
  const [revisit, setRevisit] = useState<VoiceAnswered | null>(null);
  const [fixing, setFixing] = useState<Fixing | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [live, setLive] = useState("");
  const deck = useRef<DeckHandle>(null);
  const busy = useRef(false);
  const ways = useRef<Step[]>([]);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const trouble = useCallback(
    (error: unknown): boolean => {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded();
        return true;
      }
      return false;
    },
    [onSessionEnded],
  );

  const loadEarlier = useCallback(() => {
    get<{ items: VoiceAnswered[] }>("/api/voice/earlier")
      .then((r) => setEarlier(r.items))
      .catch((e: unknown) => void trouble(e));
  }, [trouble]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const now = await get<VoiceRound | { round: null; waiting: number }>("/api/voice/round");
        let view: VoiceRound | null = now.round === null ? null : (now as VoiceRound);
        if (!view && now.waiting > 0) view = await send<VoiceRound | { round: null }>("POST", "/api/voice/round").then((r) => (r.round === null ? null : (r as VoiceRound)));
        if (!alive) return;
        setRound(view);
        setNone(!view);
      } catch (e) {
        if (alive && !trouble(e)) setLoadError(e instanceof Error ? e.message : "Something went wrong in Sosia.");
      }
    })();
    loadEarlier();
    return () => {
      alive = false;
    };
  }, [loadEarlier, trouble]);

  // The screen opens on the card (or the end of the round), so the keys work at once.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !round) return;
    opened.current = true;
    (document.getElementById("vc-card") ?? document.getElementById("vc-end-h"))?.focus({ preventScroll: true });
  }, [round]);

  const card: VoiceCard | VoiceAnswered | null = revisit ?? round?.hand[0] ?? null;
  const shown = card ? (front === 1 ? card.first : card.second) : "";
  const other = card ? (front === 1 ? card.second : card.first) : "";
  const place = round ? Math.min(5, round.answered.length + 1) : 1;

  // The focus goes to the card, or to the end of the round, whenever a new one is shown.
  const focusNow = useCallback(() => {
    setTimeout(() => {
      const target = document.getElementById("vc-end-h") ?? document.getElementById("vc-words") ?? document.getElementById("vc-card");
      target?.focus({ preventScroll: true });
    });
  }, []);

  const swap = useCallback(
    (to?: 1 | 2) => {
      if (!card || fixing || busy.current) return;
      const next = to ?? (front === 1 ? 2 : 1);
      if (next === front) return;
      flushSync(() => {
        setFront(next);
        setShowAll(false);
      });
      deck.current?.swapped();
      setLive(`Version ${next} shown.`);
    },
    [card, fixing, front],
  );

  const save = useCallback(
    async (one: Send) => {
      if (busy.current) return;
      busy.current = true;
      setFailed(null);
      setSaved(false);
      const slow = setTimeout(() => setSaving(true), 240);
      try {
        const next = await send<VoiceRound>("POST", `/api/voice/${one.route}`, one.body);
        const wasRevisit = one.route === "change";
        deck.current?.letGo(one.way);
        if (!wasRevisit) ways.current.push(one.way);
        flushSync(() => {
          setRound(next);
          setFront(1);
          setRevisit(null);
          setFixing(null);
          setShowAll(false);
          setSaved(true);
        });
        if (wasRevisit) deck.current?.appear();
        else deck.current?.arrive();
        setLive(one.said);
        // Focus leaves the answer button at once, so a second press of Enter lands on the new card, not on an answer.
        (document.getElementById("vc-end-h") ?? document.getElementById("vc-card"))?.focus({ preventScroll: true });
        loadEarlier();
      } catch (e) {
        if (trouble(e)) return;
        deck.current?.home();
        setFailed({ retry: () => void save(one) });
      } finally {
        clearTimeout(slow);
        setSaving(false);
        busy.current = false;
      }
    },
    [loadEarlier, trouble],
  );

  const choose = useCallback(() => {
    if (!card) return;
    const answer = front === 1 ? "first" : "second";
    const said = `Saved: version ${front} is you.`;
    if (revisit) void save({ route: "change", body: { card: card.card, answer }, way: "up", said });
    else void save({ route: "answer", body: { card: card.card, answer }, way: "up", said });
  }, [card, front, revisit, save]);

  const later = useCallback(() => {
    if (!card) return;
    if (revisit) {
      setRevisit(null);
      setFixing(null);
      setLive("Left as it was.");
      deck.current?.appear();
      focusNow();
      return;
    }
    void save({ route: "answer", body: { card: card.card, answer: "later" }, way: "down", said: "Later. It comes back." });
  }, [card, focusNow, revisit, save]);

  const neither = useCallback(() => {
    if (!card) return;
    const said = "Saved: neither sounds like you.";
    void save(revisit ? { route: "change", body: { card: card.card, answer: "neither" }, way: "aside", said } : { route: "answer", body: { card: card.card, answer: "neither" }, way: "aside", said });
  }, [card, revisit, save]);

  const undo = useCallback(async () => {
    if (busy.current || !round?.undo) return;
    busy.current = true;
    setFailed(null);
    try {
      const next = await send<VoiceRound>("POST", "/api/voice/undo");
      const way = ways.current.pop() ?? "up";
      flushSync(() => {
        setRound(next);
        setFront(1);
        setRevisit(null);
        setFixing(null);
        setShowAll(false);
        setSaved(false);
      });
      deck.current?.comeBack(way);
      setLive("Undone.");
      focusNow();
      loadEarlier();
    } catch (e) {
      if (!trouble(e)) setFailed({ retry: () => void undo() });
    } finally {
      busy.current = false;
    }
  }, [focusNow, loadEarlier, round?.undo, trouble]);

  const startFix = () => {
    if (!card) return;
    const typing = "typing" in card ? card.typing : null;
    const start = revisit?.answer === "fixed" ? (revisit.words ?? shown) : (typing ?? shown);
    setFixing({ start: shown, text: start, err: false, ask: false });
    setTimeout(() => document.getElementById("vc-words")?.focus());
  };
  const type = (text: string) => {
    setFixing((f) => (f ? { ...f, text, err: false, ask: false } : f));
    if (!card || revisit) return;
    if (typingTimer.current) clearTimeout(typingTimer.current);
    const id = card.card;
    typingTimer.current = setTimeout(() => {
      send("PUT", "/api/voice/typing", { card: id, words: text }).catch((e: unknown) => void trouble(e));
    }, 400);
  };
  const saveWords = () => {
    if (!card || !fixing) return;
    if (!fixing.text.trim()) return setFixing({ ...fixing, err: true });
    if (typingTimer.current) clearTimeout(typingTimer.current);
    const said = "Saved: your own words.";
    void save(revisit ? { route: "change", body: { card: card.card, answer: "fixed", words: fixing.text }, way: "up", said } : { route: "fix", body: { card: card.card, words: fixing.text }, way: "up", said });
  };
  const cancelFix = () => {
    if (!fixing) return;
    if (fixing.text !== fixing.start && !fixing.ask) return setFixing({ ...fixing, ask: true });
    dropFix();
  };
  const dropFix = () => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    if (card && !revisit && fixing && fixing.text !== fixing.start) send("PUT", "/api/voice/typing", { card: card.card, words: "" }).catch(() => undefined);
    setFixing(null);
    focusNow();
  };

  const change = (item: VoiceAnswered) => {
    if (busy.current) return;
    setRevisit(item);
    setFront(1);
    setFixing(null);
    setShowAll(false);
    setFailed(null);
    setTimeout(() => {
      deck.current?.appear();
      document.getElementById("vc-card")?.focus();
    });
  };

  const fiveMore = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const next = await send<VoiceRound | { round: null }>("POST", "/api/voice/round");
      if (next.round !== null) {
        flushSync(() => {
          setRound(next as VoiceRound);
          setFront(1);
          setSaved(false);
        });
        deck.current?.arrive();
        ways.current = [];
        focusNow();
      }
    } catch (e) {
      if (!trouble(e)) setFailed({ retry: () => void fiveMore() });
    } finally {
      busy.current = false;
    }
  };

  // Keys: ← version 1 forward, → version 2 forward, ↑ the front one is me, Ctrl Z undo, Escape leaves Fix it.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target?.closest("textarea, input, select");
      if (e.key === "Escape" && fixing) {
        e.preventDefault();
        return cancelFix();
      }
      if (typing || e.altKey || e.repeat) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        return void undo();
      }
      if (e.ctrlKey || e.metaKey || fixing || !card) return;
      const inside = !target || target === document.body || !!target.closest("main, .vc");
      if (!inside) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        swap(1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        swap(2);
      } else if (e.key === "ArrowUp") {
        if (showAll) return;
        e.preventDefault();
        choose();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  if (loadError)
    return (
      <div className="vc">
        <h1 className="vc-h1">How you sound</h1>
        <p role="alert">{loadError}</p>
      </div>
    );
  if (!round && !none)
    return (
      <div className="vc">
        <h1 className="vc-h1">How you sound</h1>
        <p role="status">Dealing the cards…</p>
      </div>
    );

  const long = shown.length > CUT_AT;
  const size = shown.length < 105 ? " vc-huge" : shown.length < 200 ? " vc-big" : "";
  const said =
    revisit !== null ? `You said: ${SAYS[revisit.answer]}` : card && "later" in card && card.later ? "You kept this for later" : null;

  const frontFace = card && (
    <>
      <div className="vc-strip">
        <p className="vc-which">Version {front}, in front</p>
        <h2 id="vc-q" className="vc-q-h">
          Which one is you?
        </h2>
        <p className="vc-to">
          {card.to}. <span className="vc-hint">Swipe it up.</span>
        </p>
      </div>
      {fixing ? (
        <div className="vc-fix">
          <label htmlFor="vc-words">How would you say it?</label>
          <textarea id="vc-words" value={fixing.text} onChange={(e) => type(e.target.value)} aria-describedby="vc-fix-hint" aria-invalid={fixing.err || undefined} />
          <p id="vc-fix-hint" className="vc-fine">
            {revisit ? "Nothing changes until you save." : "What you type is kept as you go."}
          </p>
          {fixing.err && (
            <p className="vc-err" role="alert">
              Write something first, or cancel.
            </p>
          )}
          {fixing.ask ? (
            <div className="vc-row" role="group" aria-label="Drop what you changed?">
              <p className="vc-ask">Drop what you changed?</p>
              <button type="button" className="btn" onClick={dropFix}>
                Drop it
              </button>
              <button type="button" className="btn" onClick={() => setFixing({ ...fixing, ask: false })}>
                Keep writing
              </button>
            </div>
          ) : (
            <div className="vc-row">
              <button type="button" className="btn vc-yes" onClick={saveWords}>
                Save my words
              </button>
              <button type="button" className="btn" onClick={cancelFix}>
                Cancel
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <blockquote id="vc-msg" className={`vc-msg${size}${long && !showAll ? " vc-cut" : ""}`}>
            {shown}
          </blockquote>
          <div className="vc-tools">
            {long && (
              <button type="button" className="lk" aria-expanded={showAll} aria-controls="vc-msg" onClick={() => setShowAll((s) => !s)}>
                {showAll ? "Show less" : "Show all"}
              </button>
            )}
            <button type="button" className="lk" onClick={startFix}>
              <Icon name="pen" />
              Fix it
            </button>
          </div>
          {said && <p className="vc-said">{said}</p>}
        </>
      )}
    </>
  );

  const backFace = card && !fixing && (
    <>
      <button type="button" className={`vc-tab${front === 2 ? " vc-tab-start" : ""}`} onClick={() => swap()}>
        <b>Version {front === 1 ? 2 : 1}</b> <u>bring it to the front</u>
      </button>
      <p className="vc-back-text" aria-hidden="true">
        {other}
      </p>
    </>
  );

  const ended = !!round?.ended && !revisit;

  return (
    <div className="vc">
      <div className="vc-main">
        <header className="vc-head">
          <h1 className="vc-h1">How you sound</h1>
          {card && !ended && (
            <p className="vc-pos">
              <span id="vc-pos">{revisit ? "Earlier answer" : `Card ${place} of 5`}</span>
              {!revisit && (
                <span className="vc-dots" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <i key={n} className={n < place ? "vc-dot vc-dot-done" : n === place ? "vc-dot vc-dot-now" : "vc-dot"} />
                  ))}
                </span>
              )}
            </p>
          )}
        </header>

        {none && <p>There are no cards yet. They come when your twin has drafts to show you.</p>}

        {failed && (
          <div className="vc-alert" role="alert">
            <p>Not saved. Your answer is still here.</p>
            <button type="button" className="btn" onClick={failed.retry}>
              Try again
            </button>
          </div>
        )}

        {ended && round && <End round={round} onMore={() => void fiveMore()} />}

        {card && !ended && (
          <>
            <Deck
              ref={deck}
              front={frontFace}
              back={backFace || null}
              backSide={front === 1 ? 1 : -1}
              under={!revisit && (round?.hand.length ?? 0) > 1}
              ways={fixing ? {} : { up: choose, down: later, left: () => swap(), right: () => swap() }}
              badges={fixing ? {} : { up: `Version ${front} is me`, down: revisit ? "Leave it" : "Later", left: `Version ${front === 1 ? 2 : 1}`, right: `Version ${front === 1 ? 2 : 1}` }}
              onBack={() => swap()}
              onPress={long ? () => setShowAll((s) => !s) : undefined}
              still={!!fixing}
              frontLabel="vc-pos vc-q"
              frontDescribed="vc-msg"
            />
            {!fixing && (
              <div className="vc-answers">
                <button type="button" className="btn vc-yes vc-big-btn" onClick={(e) => (e.detail > 1 ? undefined : choose())}>
                  <Icon name="up" />
                  Version {front} is me
                </button>
                <div className="vc-side">
                  <button type="button" className="btn vc-quiet" onClick={later}>
                    <Icon name="down" />
                    {revisit ? "Leave it" : "Later"}
                  </button>
                  <button type="button" className="btn vc-small" onClick={neither}>
                    <Icon name="no" />
                    Neither
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        <div className="vc-foot">
          {round?.undo && !ended ? (
            <button type="button" className="lk" onClick={() => void undo()}>
              <Icon name="undo" />
              Undo
            </button>
          ) : (
            !ended && (
              <button type="button" className="lk" aria-disabled="true">
                <Icon name="undo" />
                Nothing to undo
              </button>
            )
          )}
          {saving && <span className="vc-fine">Saving…</span>}
          {saved && !saving && !failed && (
            <span className="mark ok vc-saved">
              <Icon name="yes" />
              Saved
            </span>
          )}
          <button type="button" className="lk vc-more" aria-expanded={listOpen} aria-controls="vc-earlier" onClick={() => setListOpen((o) => !o)}>
            Earlier answers
          </button>
        </div>
        {card && !ended && !fixing && <p className="vc-keys">← version 1 forward, → version 2 forward, ↑ the front one is me, Ctrl Z undo</p>}
      </div>

      <aside id="vc-earlier" className={`vc-earlier${listOpen ? " vc-open" : ""}`} aria-labelledby="vc-earlier-h">
        <h2 id="vc-earlier-h">Earlier answers</h2>
        {earlier.length === 0 ? (
          <p className="vc-fine">They come here as you give them. You can change every one.</p>
        ) : (
          <ol className="vc-list">
            {earlier.map((item) => (
              <li key={item.card} aria-current={revisit?.card === item.card || undefined}>
                <small>{item.to}</small>
                <q className="vc-q">{quoteOf(item)}</q>
                <span className="vc-a">
                  <span>{SAYS[item.answer]}</span>
                  <button type="button" className="lk" aria-label={`Change: ${quoteOf(item).slice(0, 40)}`} onClick={() => change(item)}>
                    Change
                  </button>
                </span>
              </li>
            ))}
          </ol>
        )}
      </aside>

      <p className="visually-hidden" role="status">
        {live}
      </p>
    </div>
  );
}

function End({ round, onMore }: { round: VoiceRound; onMore: () => void }) {
  const kept = round.answered.length;
  const tests = round.summary?.test.picks ?? 0;
  return (
    <section className="vc-end" aria-labelledby="vc-end-h">
      <h2 id="vc-end-h" tabIndex={-1}>
        {kept === 0 ? "Nothing answered this round" : `${WORDS[kept] ?? kept} ${kept === 1 ? "answer" : "answers"}, all kept`}
      </h2>
      <p>Your twin keeps every answer, and you can change each one under Earlier answers. One round is not enough for it to draw a conclusion.</p>
      {tests > 0 && <p className="vc-fine">One of them only checked how well your twin is doing. It learns nothing from that one.</p>}
      {round.waiting === 0 && <p>That was all there is for now.</p>}
      <div className="vc-row">
        {round.waiting > 0 && (
          <button type="button" className="btn vc-yes" onClick={onMore}>
            Five more
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => {
            location.hash = "#/";
          }}
        >
          Done
        </button>
      </div>
    </section>
  );
}
