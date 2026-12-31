// How you sound (vt-04, design .pHive/design/voice-cards/v3.html): a hand of two cards, two versions of one
// note. The front one is readable; a tap, a sideways drag or an arrow key brings the other forward. Thrown up
// (or "Version N is me") it is the owner. Later puts it off; Neither says neither sounds like them; Fix it
// takes their own words. Save first, move after: a card leaves only once the server has kept the answer,
// and a failed save keeps the card and says so. Rounds of five; no counts of what is left, no score, no
// names of voices or models.
//
// vt-06 adds the two other ways from the same drawings, chosen in Settings and fixed for a whole round:
// both versions on one card (v2.html: show one, throw away the one less like you), and one version at a
// time, yes or no (v1.html: right sounds like me, left not me, up later; the corner turns to the other
// version, which then still comes as its own card). In both, the new words change in place (card-swap,
// a quick fade). The end of a round says one true thing the twin learned, or nothing.
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { ApiError, get, send, type VoiceAnswered, type VoiceCard, type VoiceRound, type VoiceWay } from "../api.ts";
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
/** What an answer said: a yes or no to one version reads as such, never as a pick of two. */
const saysOf = (a: VoiceAnswered) => (a.half === undefined ? SAYS[a.answer] : a.answer === "fixed" ? SAYS.fixed : a.answer === "neither" ? "Not me" : "Sounds like me");
const quoteOf = (a: VoiceAnswered) =>
  a.answer === "fixed" ? (a.words ?? "") : a.half !== undefined ? (a.half === 0 ? a.first : a.second) : a.answer === "second" ? a.second : a.first;
const keyOf = (a: { card: number; half?: 0 | 1 }) => `${a.card}:${a.half ?? ""}`;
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

  // A key or a press since the screen opened: the owner is somewhere, maybe in the menu, and stays there.
  const moved = useRef(false);
  useEffect(() => {
    const move = () => {
      moved.current = true;
    };
    window.addEventListener("keydown", move, true);
    window.addEventListener("pointerdown", move, true);
    return () => {
      window.removeEventListener("keydown", move, true);
      window.removeEventListener("pointerdown", move, true);
    };
  }, []);

  // The screen opens on the card (or the end of the round), so the keys work at once.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !round) return;
    opened.current = true;
    if (moved.current) return;
    (document.getElementById("vc-card") ?? document.getElementById("vc-end-h"))?.focus({ preventScroll: true });
  }, [round]);

  const card: VoiceCard | VoiceAnswered | null = revisit ?? round?.hand[0] ?? null;
  // How this card is shown: one version (a half), both on one card, or a hand. A revisit of a whole
  // answer in a one-card round is shown as a hand.
  const way: VoiceWay = card?.half !== undefined ? "one" : round?.way === "both" ? "both" : "hand";
  // front 1 is the card as dealt: version 1, or in the one way the version it asks about.
  const lead: 1 | 2 = card?.half === 1 ? 2 : 1;
  const at: 1 | 2 = front === 1 ? lead : lead === 1 ? 2 : 1;
  const canTurn = way !== "one" || (!revisit && !!card && "otherOpen" in card && !!card.otherOpen);
  const shown = card ? (at === 1 ? card.first : card.second) : "";
  const other = card ? (at === 1 ? card.second : card.first) : "";
  const place = round ? Math.min(5, round.answered.length + 1) : 1;

  // The focus goes to the card, or to the end of the round, whenever a new one is shown.
  const focusNow = useCallback(() => {
    setTimeout(() => {
      const target = document.getElementById("vc-end-h") ?? document.getElementById("vc-words") ?? document.getElementById("vc-card");
      target?.focus({ preventScroll: true });
    });
  }, []);

  /** Shows version `to` (or the other one). A hand trades its two cards; one card changes its words in place. */
  const swap = useCallback(
    (to?: 1 | 2) => {
      if (!card || fixing || busy.current || !canTurn) return;
      const next = to ?? (at === 1 ? 2 : 1);
      if (next === at) return;
      flushSync(() => {
        setFront(next === lead ? 1 : 2);
        setShowAll(false);
      });
      if (way === "hand") deck.current?.swapped();
      else deck.current?.appear();
      setLive(`Version ${next} shown.`);
    },
    [at, canTurn, card, fixing, lead, way],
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
    const answer = at === 1 ? "first" : "second";
    const said = `Saved: version ${at} is you.`;
    if (revisit) void save({ route: "change", body: { card: card.card, answer }, way: "up", said });
    else void save({ route: "answer", body: { card: card.card, answer }, way: "up", said });
  }, [card, at, revisit, save]);

  /** Both on one card: keep version `keep`, which throws the other away to its own side. */
  const keep = useCallback(
    (keep: 1 | 2, thrown: Step = keep === 1 ? "right" : "left") => {
      if (!card) return;
      const answer = keep === 1 ? "first" : "second";
      const said = `Saved: version ${keep} is you.`;
      void save({ route: revisit ? "change" : "answer", body: { card: card.card, answer }, way: thrown, said });
    },
    [card, revisit, save],
  );

  /** One version: yes, it sounds like me, or no. The answer is about the version shown. */
  const yesNo = useCallback(
    (answer: "yes" | "no") => {
      if (!card) return;
      const said = answer === "yes" ? "Saved: sounds like you." : "Saved: not you.";
      void save({ route: revisit ? "change" : "answer", body: { card: card.card, half: at - 1, answer }, way: answer === "yes" ? "right" : "left", said });
    },
    [at, card, revisit, save],
  );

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
    const body = way === "one" ? { card: card.card, half: card.half, answer: "later" } : { card: card.card, answer: "later" };
    void save({ route: "answer", body, way: way === "hand" ? "down" : "up", said: "Later. It comes back." });
  }, [card, focusNow, revisit, save, way]);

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
    const half = way === "one" ? { half: at - 1 } : {};
    void save(
      revisit
        ? { route: "change", body: { card: card.card, ...half, answer: "fixed", words: fixing.text }, way: "up", said }
        : { route: "fix", body: { card: card.card, ...half, words: fixing.text }, way: "up", said },
    );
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

  // Keys. A hand: ← version 1 forward, → version 2 forward, ↑ the front one is me. Both on one card: ← show
  // version 1, → show version 2, ↑ later. One version: ← not me, → sounds like me, ↑ later. Everywhere
  // Ctrl Z undo, Escape leaves Fix it.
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
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "ArrowUp") return;
      if (e.key === "ArrowUp" && showAll) return;
      e.preventDefault();
      if (way === "one") {
        if (e.key === "ArrowUp") later();
        else yesNo(e.key === "ArrowRight" ? "yes" : "no");
      } else if (e.key === "ArrowLeft") swap(1);
      else if (e.key === "ArrowRight") swap(2);
      else if (way === "both") later();
      else choose();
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
    revisit !== null ? `You said: ${saysOf(revisit)}` : card && "later" in card && card.later ? "You kept this for later" : null;
  const question = way === "one" ? "Does this sound like you?" : way === "both" ? "Which one is less like you?" : "Which one is you?";

  const frontFace = card && (
    <>
      <div className="vc-strip">
        {way === "hand" && <p className="vc-which">Version {at}, in front</p>}
        {way === "both" && !fixing && (
          <div className="vc-sides" role="group" aria-label="Which version is shown">
            {([1, 2] as const).map((n) => (
              <button key={n} type="button" aria-pressed={at === n} onClick={() => swap(n)}>
                {at === n ? `Version ${n} shown` : `Version ${n}`}
              </button>
            ))}
          </div>
        )}
        <h2 id="vc-q" className="vc-q-h">
          {question}
        </h2>
        <p className="vc-to">
          {way === "one" ? (
            `${card.to}. Version ${at}.`
          ) : way === "both" ? (
            <>
              {card.to}. <span className="vc-hint">Throw it away and keep the other.</span>
            </>
          ) : (
            <>
              {card.to}. <span className="vc-hint">Swipe it up.</span>
            </>
          )}
        </p>
        {way === "one" && canTurn && !fixing && (
          <button type="button" className="vc-corner" onClick={() => swap()}>
            See version {at === 1 ? 2 : 1}
          </button>
        )}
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

  const backFace = card && !fixing && way === "hand" && (
    <>
      <button type="button" className={`vc-tab${at === 2 ? " vc-tab-start" : ""}`} onClick={() => swap()}>
        <b>Version {at === 1 ? 2 : 1}</b> <u>bring it to the front</u>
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
              backSide={at === 1 ? 1 : -1}
              under={!revisit && (round?.hand.length ?? 0) > 1}
              swaps={way === "hand"}
              ways={
                fixing
                  ? {}
                  : way === "one"
                    ? { up: later, left: () => yesNo("no"), right: () => yesNo("yes") }
                    : way === "both"
                      ? { up: later, left: () => keep(at === 1 ? 2 : 1, "left"), right: () => keep(at === 1 ? 2 : 1, "right") }
                      : { up: choose, down: later, left: () => swap(), right: () => swap() }
              }
              badges={
                fixing
                  ? {}
                  : way === "one"
                    ? { up: revisit ? "Leave it" : "Later", left: "Not me", right: "Sounds like me" }
                    : way === "both"
                      ? { up: revisit ? "Leave it" : "Later", left: `Keep version ${at === 1 ? 2 : 1}`, right: `Keep version ${at === 1 ? 2 : 1}` }
                      : { up: `Version ${at} is me`, down: revisit ? "Leave it" : "Later", left: `Version ${at === 1 ? 2 : 1}`, right: `Version ${at === 1 ? 2 : 1}` }
              }
              onBack={() => swap()}
              onPress={long ? () => setShowAll((s) => !s) : undefined}
              still={!!fixing}
              frontLabel="vc-pos vc-q"
              frontDescribed="vc-msg"
            />
            {!fixing && way === "one" && (
              <div className="vc-answers vc-three">
                <button type="button" className="btn vc-quiet" onClick={(e) => (e.detail > 1 ? undefined : yesNo("no"))}>
                  <Icon name="no" />
                  Not me
                </button>
                <button type="button" className="btn vc-quiet" onClick={later}>
                  <Icon name="up" />
                  {revisit ? "Leave it" : "Later"}
                </button>
                <button type="button" className="btn vc-yes vc-big-btn" onClick={(e) => (e.detail > 1 ? undefined : yesNo("yes"))}>
                  <Icon name="yes" />
                  Sounds like me
                </button>
              </div>
            )}
            {!fixing && way === "both" && (
              <div className="vc-answers vc-three">
                <button type="button" className="btn vc-yes" onClick={(e) => (e.detail > 1 ? undefined : keep(1))}>
                  Keep version 1
                </button>
                <button type="button" className="btn vc-quiet" onClick={later}>
                  <Icon name="up" />
                  {revisit ? "Leave it" : "Later"}
                </button>
                <button type="button" className="btn vc-yes" onClick={(e) => (e.detail > 1 ? undefined : keep(2))}>
                  Keep version 2
                </button>
                <button type="button" className="btn vc-small" onClick={neither}>
                  <Icon name="no" />
                  Neither
                </button>
              </div>
            )}
            {!fixing && way === "hand" && (
              <div className="vc-answers">
                <button type="button" className="btn vc-yes vc-big-btn" onClick={(e) => (e.detail > 1 ? undefined : choose())}>
                  <Icon name="up" />
                  Version {at} is me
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
        {card && !ended && !fixing && (
          <p className="vc-keys">
            {way === "one"
              ? "← not me, → sounds like me, ↑ later, Ctrl Z undo"
              : way === "both"
                ? "← show version 1, → show version 2, ↑ later, Ctrl Z undo"
                : "← version 1 forward, → version 2 forward, ↑ the front one is me, Ctrl Z undo"}
          </p>
        )}
        {card && !ended && <p className="vc-fine">New work cards: no smileys by rule, not learned style.</p>}
      </div>

      <aside id="vc-earlier" className={`vc-earlier${listOpen ? " vc-open" : ""}`} aria-labelledby="vc-earlier-h">
        <h2 id="vc-earlier-h">Earlier answers</h2>
        {earlier.length === 0 ? (
          <p className="vc-fine">They come here as you give them. You can change every one.</p>
        ) : (
          <ol className="vc-list">
            {earlier.map((item) => (
              <li key={keyOf(item)} aria-current={(revisit && keyOf(revisit) === keyOf(item)) || undefined}>
                <small>{item.to}</small>
                <q className="vc-q">{quoteOf(item)}</q>
                <span className="vc-a">
                  <span>{saysOf(item)}</span>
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

/**
 * The end of a round. One true thing counted from the owner's own answers (the server counts it), or,
 * when there is nothing true to say, no conclusion at all.
 */
function End({ round, onMore }: { round: VoiceRound; onMore: () => void }) {
  const kept = round.answered.length;
  const tests = round.summary?.test.picks ?? 0;
  const lesson = round.summary?.lesson ?? null;
  const counted = `${WORDS[kept] ?? kept} ${kept === 1 ? "answer" : "answers"}`;
  return (
    <section className="vc-end" aria-labelledby="vc-end-h">
      <h2 id="vc-end-h" tabIndex={-1}>
        {lesson ? "Your twin learned something" : kept === 0 ? "Nothing answered this round" : `${counted}, all kept`}
      </h2>
      {lesson ? (
        <>
          <dl className="vc-lesson">
            <dt>You</dt>
            <dd>{lesson.says}</dd>
            <dt>Your twin</dt>
            <dd>{lesson.twin}</dd>
          </dl>
          <p>
            {counted} {kept === 1 ? "is" : "are"} saved. You can change each one under Earlier answers.
          </p>
        </>
      ) : (
        <p>Your twin keeps every answer, and you can change each one under Earlier answers. It draws no conclusion from this round.</p>
      )}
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
