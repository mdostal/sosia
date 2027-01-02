// How you sound (vt-04, vt-06, rt-07, design .pHive/design/real-twin/source/cards.html): three ways to
// judge the twin's drafts — a hand of two cards, both versions side by side on one card, or one version
// yes or no. Save first, move after: a card leaves only once the server has kept the answer, and a failed
// save keeps the card and says so. Rounds of five; no counts of what is left, no score, no names of voices
// or models.
//
// rt-07 adds two optional ticks under each shown version (For work, For friends) saved at once via
// POST /api/voice/fits without answering the card, moves arrows and W/F onto the card itself (WCAG 2.1.4),
// makes down / ↓ Later in all three ways, shows both versions side by side in the both way, and scrolls
// opened long messages inside the card so the answers stay put.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { flushSync } from "react-dom";

import {
  ApiError,
  get,
  send,
  type VoiceAnswered,
  type VoiceAudience,
  type VoiceCard,
  type VoiceFits,
  type VoiceRound,
  type VoiceWay,
} from "../api.ts";
import { useFollow } from "../follow.ts";
import { Deck, type DeckHandle, type Way } from "../parts/Deck.tsx";

const ICON = {
  up: "M10 16V4M5 9l5-5 5 5",
  down: "M10 4v12M5 11l5 5 5-5",
  left: "M16 10H4M9 5l-5 5 5 5",
  right: "M4 10h12M11 5l5 5-5 5",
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
const AUDIENCES: { id: VoiceAudience; label: string }[] = [
  { id: "work", label: "For work" },
  { id: "friends", label: "For friends" },
];

/** What an answer said: a yes or no to one version reads as such, never as a pick of two. */
const saysOf = (a: VoiceAnswered) => (a.half === undefined ? SAYS[a.answer] : a.answer === "fixed" ? SAYS.fixed : a.answer === "neither" ? "Not me" : "Sounds like me");
const quoteOf = (a: VoiceAnswered) =>
  a.answer === "fixed" ? (a.words ?? "") : a.half !== undefined ? (a.half === 0 ? a.first : a.second) : a.answer === "second" ? a.second : a.first;
const keyOf = (a: { card: number; half?: 0 | 1 }) => `${a.card}:${a.half ?? ""}`;
const emptyFits = (): VoiceFits => ({ first: [], second: [] });
const fitsOf = (c: { fits?: VoiceFits } | null | undefined): VoiceFits => c?.fits ?? emptyFits();
const hasFit = (c: { fits?: VoiceFits } | null | undefined, half: 0 | 1, audience: VoiceAudience): boolean =>
  (half === 0 ? fitsOf(c).first : fitsOf(c).second).includes(audience);
const withFit = (fits: VoiceFits, half: 0 | 1, audience: VoiceAudience, marked: boolean): VoiceFits => {
  const key = half === 0 ? "first" : "second";
  const list = fits[key];
  const next = marked ? (list.includes(audience) ? list : [...list, audience]) : list.filter((a) => a !== audience);
  return { ...fits, [key]: next };
};
/** Which half an earlier answer is about, for its optional ticks. */
const halfOfEarlier = (item: VoiceAnswered): 0 | 1 | null =>
  item.answer === "fixed" ? null : item.half !== undefined ? item.half : item.answer === "first" ? 0 : item.answer === "second" ? 1 : null;
/** An earlier answer named by what the list shows. Its number in the store is never shown anywhere. */
const earlierWhere = (item: VoiceAnswered) => `earlier answer \u201c${item.to}\u201d`;

const CUT_AT = 420;
const isLongText = (text: string) => text.length > CUT_AT || text.split("\n").length > 4;
const CLOSED_ALL = { 1: false, 2: false } as const;

type Step = Way | "aside";
type Failed = { retry: () => void };
type FitFailed = { text: string; retry: () => void };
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
  const [fitFailed, setFitFailed] = useState<FitFailed | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedLabel, setSavedLabel] = useState<string | null>(null);
  const [showAll, setShowAll] = useState<{ 1: boolean; 2: boolean }>({ ...CLOSED_ALL });
  const [live, setLive] = useState("");
  const deck = useRef<DeckHandle>(null);
  const busy = useRef(false);
  const fitBusy = useRef(new Set<string>());
  /** What the owner pressed last, for each tick that is being saved: a press meanwhile is kept and sent next. */
  const fitWanted = useRef(new Map<string, boolean>());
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

  // The cards are not the records: a card and what is written on it stay. Only what could not be read is read again.
  const [again, setAgain] = useState(0);
  useFollow(() => {
    if (loadError !== null) setAgain((n) => n + 1);
  }, loadError !== null);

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
        setLoadError(null);
      } catch (e) {
        if (alive && !trouble(e)) setLoadError(e instanceof Error ? e.message : "Something went wrong in Sosia.");
      }
    })();
    loadEarlier();
    return () => {
      alive = false;
    };
  }, [loadEarlier, trouble, again]);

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
  // How a message names this card: the place the strip shows, or the earlier answer that was opened.
  const where = revisit ? earlierWhere(revisit) : `card ${place}`;

  // A failed tick springs back at once; on a small phone its message can be below the view.
  const fitAlert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (fitFailed) fitAlert.current?.scrollIntoView?.({ block: "nearest" });
  }, [fitFailed]);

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
        setShowAll({ ...CLOSED_ALL });
      });
      if (way === "hand") deck.current?.swapped();
      else deck.current?.appear();
      setLive(`Version ${next} shown.`);
    },
    [at, canTurn, card, fixing, lead, way],
  );

  const applyFits = useCallback((cardId: number, update: (prev: VoiceFits) => VoiceFits) => {
    setRound((r) =>
      r
        ? {
            ...r,
            hand: r.hand.map((c) => (c.card === cardId ? { ...c, fits: update(fitsOf(c)) } : c)),
            answered: r.answered.map((c) => (c.card === cardId ? { ...c, fits: update(fitsOf(c)) } : c)),
          }
        : r,
    );
    setEarlier((items) => items.map((c) => (c.card === cardId ? { ...c, fits: update(fitsOf(c)) } : c)));
    setRevisit((rev) => (rev && rev.card === cardId ? { ...rev, fits: update(fitsOf(rev)) } : rev));
  }, []);

  const toggleFit = useCallback(
    async (cardId: number, half: 0 | 1, audience: VoiceAudience, marked: boolean, where: string) => {
      const k = `${cardId}:${half}:${audience}`;
      fitWanted.current.set(k, marked);
      setFitFailed(null);
      setSavedLabel(null);
      applyFits(cardId, (prev) => withFit(prev, half, audience, marked));
      if (fitBusy.current.has(k)) return;
      fitBusy.current.add(k);
      let stored = !marked;
      let asked = marked;
      try {
        let res: { fits: VoiceFits };
        do {
          asked = fitWanted.current.get(k)!;
          res = await send<{ fits: VoiceFits }>("POST", "/api/voice/fits", { card: cardId, half, audience, marked: asked });
          stored = asked;
        } while (fitWanted.current.get(k) !== asked);
        const othersPending = [...fitBusy.current].some((otherKey) => otherKey !== k && otherKey.startsWith(`${cardId}:`));
        applyFits(cardId, (prev) =>
          othersPending
            ? withFit(prev, half, audience, (half === 0 ? res.fits.first : res.fits.second).includes(audience))
            : res.fits,
        );
        setSavedLabel("Mark saved");
        setLive("Mark saved.");
      } catch (e) {
        const wanted = fitWanted.current.get(k)!;
        applyFits(cardId, (prev) => withFit(prev, half, audience, stored));
        // Pressed back to what is stored: nothing is lost, so nothing is said.
        if (trouble(e) || wanted === stored) return;
        const who = audience === "work" ? "For work" : "For friends";
        setFitFailed({
          text: `Not saved: ${who}, version ${half + 1}, ${where}. Your tick is as it was.`,
          retry: () => void toggleFit(cardId, half, audience, wanted, where),
        });
      } finally {
        fitBusy.current.delete(k);
        fitWanted.current.delete(k);
      }
    },
    [applyFits, trouble],
  );

  const save = useCallback(
    async (one: Send) => {
      if (busy.current) return;
      busy.current = true;
      setFailed(null);
      setFitFailed(null);
      setSavedLabel(null);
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
          setShowAll({ ...CLOSED_ALL });
          setSavedLabel("Saved");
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

  /** Both on one card: pick version 1 (left) or version 2 (right). */
  const keep = useCallback(
    (picked: 1 | 2, thrown: Step = picked === 1 ? "left" : "right") => {
      if (!card) return;
      const answer = picked === 1 ? "first" : "second";
      const said = `Saved: version ${picked} is you.`;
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
    void save({ route: "answer", body, way: "aside", said: "Later. It comes back." });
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
    setFitFailed(null);
    try {
      const next = await send<VoiceRound>("POST", "/api/voice/undo");
      const lastWay = ways.current.pop() ?? "up";
      flushSync(() => {
        setRound(next);
        setFront(1);
        setRevisit(null);
        setFixing(null);
        setShowAll({ ...CLOSED_ALL });
        setSavedLabel(null);
      });
      deck.current?.comeBack(lastWay);
      setLive("Undone.");
      focusNow();
      loadEarlier();
    } catch (e) {
      if (!trouble(e)) setFailed({ retry: () => void undo() });
    } finally {
      busy.current = false;
    }
  }, [focusNow, loadEarlier, round?.undo, trouble]);

  const startFix = (version?: 1 | 2) => {
    if (!card) return;
    const base = version === 2 ? card.second : version === 1 ? card.first : shown;
    const typing = "typing" in card ? card.typing : null;
    const start = revisit?.answer === "fixed" ? (revisit.words ?? base) : (typing ?? base);
    setFixing({ start: base, text: start, err: false, ask: false });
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
    setShowAll({ ...CLOSED_ALL });
    setFailed(null);
    setFitFailed(null);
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
          setSavedLabel(null);
          setShowAll({ ...CLOSED_ALL });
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

  const toggleAll = (v: 1 | 2) => {
    const nextOpen = !showAll[v];
    setShowAll((s) => ({ ...s, [v]: nextOpen }));
    if (nextOpen) {
      const id = way === "both" && v === 2 ? "vc-msg-2" : "vc-msg";
      setTimeout(() => document.getElementById(id)?.focus({ preventScroll: true }));
    }
  };

  // W and F tick the shown version when focus is inside the card (hand and one ways only).
  // Arrows live in Deck.tsx on #vc-card so rt-86 shares the same focus-scoped key handling.
  const onCardKey = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (fixing || !card || way === "both" || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      const target = e.target as Element | null;
      if (target?.closest("textarea, input, select, [contenteditable], [data-deck-scroll], [role='radiogroup']")) return;
      const k = e.key.toLowerCase();
      if (k !== "w" && k !== "f") return;
      e.preventDefault();
      const audience: VoiceAudience = k === "w" ? "work" : "friends";
      const half = (at - 1) as 0 | 1;
      void toggleFit(card.card, half, audience, !hasFit(card, half, audience), where);
    },
    [at, card, fixing, toggleFit, way, where],
  );

  // Global keys: only Escape (leaves Fix it) and Ctrl/Cmd Z (undo). Card arrows and W/F stay on #vc-card.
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

  const long = isLongText(shown);
  const size = shown.length < 105 ? " vc-huge" : shown.length < 200 ? " vc-big" : "";
  const said =
    revisit !== null ? `You said: ${saysOf(revisit)}` : card && "later" in card && card.later ? "You kept this for later" : null;
  const question = way === "one" ? "Does this sound like you?" : "Which one is you?";

  const frontFace = card && (
    <>
      <div className="vc-strip">
        {way === "hand" && <p className="vc-which">Version {at}, in front</p>}
        {way === "one" && (
          <div className="vc-vh1">
            <p className="vc-ver">Version {at}</p>
            {canTurn && !fixing && (
              <button type="button" className="vc-corner" onClick={() => swap()}>
                See version {at === 1 ? 2 : 1}
              </button>
            )}
          </div>
        )}
        <h2 id="vc-q" className="vc-q-h">
          {question}
        </h2>
        <p className="vc-to">
          {way === "one" ? (
            `${card.to}. Version ${at}.`
          ) : way === "both" ? (
            card.to
          ) : (
            <>
              {card.to}. <span className="vc-hint">Swipe it up.</span>
            </>
          )}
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
      ) : way === "both" ? (
        <>
          <div className="vc-pair">
            {([1, 2] as const).map((v) => {
              const text = v === 1 ? card.first : card.second;
              const isLong = isLongText(text);
              const expanded = showAll[v];
              const msgId = v === 1 ? "vc-msg" : "vc-msg-2";
              return (
                <section key={v} aria-label={`Version ${v}`}>
                  <div className="vc-vh1">
                    <p className="vc-ver">Version {v}</p>
                    <span className="vc-two1">
                      {isLong && (
                        <button type="button" className="lk" aria-expanded={expanded} aria-controls={msgId} onClick={() => toggleAll(v)}>
                          {expanded ? "Show less" : "Show all"}
                          <span className="visually-hidden"> of version {v}</span>
                        </button>
                      )}
                      <button type="button" className="lk" onClick={() => startFix(v)}>
                        <Icon name="pen" />
                        Fix it<span className="visually-hidden">, version {v}</span>
                      </button>
                    </span>
                  </div>
                  <MessageBlock id={msgId} text={text} version={v} size="" long={isLong} expanded={expanded} />
                  <FitsGroup
                    cardId={card.card}
                    half={(v - 1) as 0 | 1}
                    fits={fitsOf(card)}
                    groupLabel={`Version ${v} is good: optional, not your answer`}
                    showPrefix
                    descIds="vc-unsaid"
                    onToggle={(audience, marked) => void toggleFit(card.card, (v - 1) as 0 | 1, audience, marked, where)}
                  />
                </section>
              );
            })}
          </div>
          <p id="vc-unsaid" className="vc-unsaid">
            No tick means you have not said.
          </p>
          {said && <p className="vc-said">{said}</p>}
        </>
      ) : (
        <>
          <MessageBlock id="vc-msg" text={shown} version={at} size={size} long={long} expanded={showAll[at]} />
          {long && (
            <button type="button" className="lk vc-all-btn" aria-expanded={showAll[at]} aria-controls="vc-msg" onClick={() => toggleAll(at)}>
              {showAll[at] ? "Show less" : "Show all"}
            </button>
          )}
          <div className="vc-card-foot">
            <FitsGroup
              cardId={card.card}
              half={(at - 1) as 0 | 1}
              fits={fitsOf(card)}
              groupLabel={`Version ${at} is good: optional, not your answer`}
              showPrefix
              descIds="vc-unsaid"
              onToggle={(audience, marked) => void toggleFit(card.card, (at - 1) as 0 | 1, audience, marked, where)}
            />
            <p id="vc-unsaid" className="vc-unsaid">
              No tick means you have not said.
            </p>
            <button type="button" className="lk" onClick={() => startFix(at)}>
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
    <div className={`vc vc-${way}`}>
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
                    ? { down: later, left: () => yesNo("no"), right: () => yesNo("yes") }
                    : way === "both"
                      ? { down: later, left: () => keep(1, "left"), right: () => keep(2, "right") }
                      : { up: choose, down: later, left: () => swap(), right: () => swap() }
              }
              badges={
                fixing
                  ? {}
                  : way === "one"
                    ? { down: revisit ? "Leave it" : "Later", left: "Not me", right: "Sounds like me" }
                    : way === "both"
                      ? { down: revisit ? "Leave it" : "Later", left: "Version 1 is me", right: "Version 2 is me" }
                      : { up: `Version ${at} is me`, down: revisit ? "Leave it" : "Later", left: `Version ${at === 1 ? 2 : 1}`, right: `Version ${at === 1 ? 2 : 1}` }
              }
              onBack={() => swap()}
              onKeyDown={onCardKey}
              still={!!fixing}
              frontLabel="vc-pos vc-q"
              frontDescribed={way === "both" ? "vc-msg vc-msg-2" : "vc-msg"}
            />
            {!fixing && way === "one" && (
              <div className="vc-answers vc-three">
                <button type="button" className="btn vc-quiet" onClick={(e) => (e.detail > 1 ? undefined : yesNo("no"))}>
                  <Icon name="no" />
                  Not me
                </button>
                <button type="button" className="btn vc-quiet" onClick={(e) => (e.detail > 1 ? undefined : later())}>
                  <Icon name="down" />
                  {revisit ? "Leave it" : "Later"}
                </button>
                <button type="button" className="btn vc-yes vc-big-btn" onClick={(e) => (e.detail > 1 ? undefined : yesNo("yes"))}>
                  <Icon name="yes" />
                  Sounds like me
                </button>
              </div>
            )}
            {!fixing && way === "both" && (
              <div className="vc-answers vc-both-ans">
                <button type="button" className="btn vc-yes vc-big-btn" onClick={(e) => (e.detail > 1 ? undefined : keep(1, "left"))}>
                  <Icon name="left" />
                  Version 1 is me
                </button>
                <button type="button" className="btn vc-yes vc-big-btn" onClick={(e) => (e.detail > 1 ? undefined : keep(2, "right"))}>
                  Version 2 is me
                  <Icon name="right" />
                </button>
                <div className="vc-both-sub">
                  <button type="button" className="btn vc-quiet" onClick={(e) => (e.detail > 1 ? undefined : later())}>
                    <Icon name="down" />
                    {revisit ? "Leave it" : "Later"}
                  </button>
                  <button type="button" className="btn vc-small" onClick={(e) => (e.detail > 1 ? undefined : neither())}>
                    <Icon name="no" />
                    Neither
                  </button>
                </div>
              </div>
            )}
            {!fixing && way === "hand" && (
              <div className="vc-answers">
                <button type="button" className="btn vc-yes vc-big-btn" onClick={(e) => (e.detail > 1 ? undefined : choose())}>
                  <Icon name="up" />
                  Version {at} is me
                </button>
                <div className="vc-side">
                  <button type="button" className="btn vc-quiet" onClick={(e) => (e.detail > 1 ? undefined : later())}>
                    <Icon name="down" />
                    {revisit ? "Leave it" : "Later"}
                  </button>
                  <button type="button" className="btn vc-small" onClick={(e) => (e.detail > 1 ? undefined : neither())}>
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
          <div className="vc-news">
            {saving && <span className="vc-fine">Saving…</span>}
            {savedLabel && !saving && !failed && !fitFailed && (
              <span className="vc-saved mo-appear">
                <Icon name="yes" />
                {savedLabel}
              </span>
            )}
            {fitFailed && (
              <div className="vc-fit-err" role="alert" ref={fitAlert}>
                <Icon name="no" />
                <span>{fitFailed.text}</span>
                <button type="button" className="lk" onClick={fitFailed.retry}>
                  Try again
                </button>
              </div>
            )}
          </div>
          <button type="button" className="lk vc-more" aria-expanded={listOpen} aria-controls="vc-earlier" onClick={() => setListOpen((o) => !o)}>
            Earlier answers
          </button>
        </div>
        {card && !ended && !fixing && (
          <p className="vc-keys">
            {way === "one" ? (
              <>
                While you are in the card: <b>←</b> not me, <b>→</b> sounds like me, <b>↓</b> later, <b>W</b> for work, <b>F</b> for friends, <b>Ctrl Z</b> undo
              </>
            ) : way === "both" ? (
              <>
                While you are in the card: <b>←</b> version 1 is me, <b>→</b> version 2 is me, <b>↓</b> later, <b>Ctrl Z</b> undo
              </>
            ) : (
              <>
                While you are in the card: <b>←</b> <b>→</b> the other version, <b>↑</b> the front one is me, <b>↓</b> later, <b>W</b> for work, <b>F</b> for friends, <b>Ctrl Z</b> undo
              </>
            )}
          </p>
        )}
        {card && !ended && <p className="vc-fine">New work cards: no smileys by rule, not learned style.</p>}
      </div>

      <aside id="vc-earlier" className={`vc-earlier${listOpen ? " vc-open" : ""}`} aria-labelledby="vc-earlier-h">
        <div className="vc-rail-list">
          <h2 id="vc-earlier-h">Earlier answers</h2>
          {earlier.length === 0 ? (
            <p className="vc-fine">They come here as you give them. You can change every one.</p>
          ) : (
            <ol className="vc-list">
              {earlier.map((item) => {
                const fitHalf = halfOfEarlier(item);
                return (
                  <li key={keyOf(item)} aria-current={(revisit && keyOf(revisit) === keyOf(item)) || undefined}>
                    <small>{item.to}</small>
                    <q className="vc-q">{quoteOf(item)}</q>
                    <span className="vc-a">
                      <span>{saysOf(item)}</span>
                      <button type="button" className="lk" aria-label={`Change: ${quoteOf(item).slice(0, 40)}`} onClick={() => change(item)}>
                        Change
                      </button>
                    </span>
                    {fitHalf !== null && (
                      <FitsGroup
                        cardId={item.card}
                        half={fitHalf}
                        fits={fitsOf(item)}
                        groupLabel={`${item.to}: version ${fitHalf + 1} is good, optional`}
                        onToggle={(audience, marked) => void toggleFit(item.card, fitHalf, audience, marked, earlierWhere(item))}
                      />
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        <div className="vc-ticks-note">
          <h2>What the ticks do</h2>
          <p>Tick a version for the people it suits. Both is fine, and so is none.</p>
          <p className="vc-fine">A tick never answers the card. Press it again to take it back. Undo takes back your last answer, never a tick.</p>
        </div>
      </aside>

      <p className="visually-hidden" role="status">
        {live}
      </p>
    </div>
  );
}

/** Optional For work / For friends ticks for one version. Neutral ground, never colour alone. */
function FitsGroup({
  cardId,
  half,
  fits,
  groupLabel,
  showPrefix,
  descIds,
  onToggle,
}: {
  cardId: number;
  half: 0 | 1;
  fits: VoiceFits;
  groupLabel: string;
  showPrefix?: boolean;
  descIds?: string;
  onToggle: (audience: VoiceAudience, marked: boolean) => void;
}) {
  const active = half === 0 ? fits.first : fits.second;
  const prefixId = showPrefix ? `vc-fits-opt-${cardId}-${half}` : undefined;
  const describedBy = [prefixId, descIds].filter(Boolean).join(" ") || undefined;
  return (
    <div className="vc-fits" role="group" aria-label={groupLabel}>
      {showPrefix && (
        <span id={prefixId} className="vc-fits-lbl" aria-hidden="true">
          Optional. This version is good:
        </span>
      )}
      {AUDIENCES.map((a) => {
        const on = active.includes(a.id);
        return (
          <button
            key={a.id}
            type="button"
            className="vc-fit mo-press"
            aria-pressed={on}
            aria-describedby={describedBy}
            onClick={() => onToggle(a.id, !on)}
          >
            <i aria-hidden="true">
              <Icon name="yes" />
            </i>
            <span className="vc-fit-w" data-w={a.label}>
              {a.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A card message: clamped when long, scrolling inside the card with its own bar and bottom fade when expanded. */
function MessageBlock({
  id,
  text,
  version,
  size,
  long,
  expanded,
}: {
  id: string;
  text: string;
  version: 1 | 2;
  size: string;
  long: boolean;
  expanded: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const msg = useRef<HTMLQuoteElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const thumb = useRef<HTMLElement>(null);

  const syncScroll = useCallback(() => {
    const el = msg.current;
    const wrap = box.current;
    const rail = bar.current;
    const knob = thumb.current;
    if (!el || !wrap || !rail || !knob) return;
    if (!expanded || el.scrollHeight <= 0) {
      wrap.classList.remove("vc-below");
      return;
    }
    const part = el.clientHeight / el.scrollHeight;
    rail.hidden = part >= 0.99;
    knob.style.height = `${part * 100}%`;
    knob.style.top = `${(el.scrollTop / el.scrollHeight) * 100}%`;
    wrap.classList.toggle("vc-below", el.scrollTop + el.clientHeight < el.scrollHeight - 2);
  }, [expanded]);

  useLayoutEffect(() => {
    syncScroll();
  }, [syncScroll, text]);

  if (!long) {
    return (
      <blockquote id={id} className={`vc-msg${size}`}>
        {text}
      </blockquote>
    );
  }
  return (
    <div ref={box} className="vc-scroll">
      <blockquote
        ref={msg}
        id={id}
        className={`vc-msg${size}${expanded ? " vc-all" : " vc-cut"}`}
        tabIndex={expanded ? 0 : undefined}
        role={expanded ? "group" : undefined}
        aria-label={expanded ? `Version ${version}, the whole message` : undefined}
        data-deck-scroll={expanded ? "1" : undefined}
        onScroll={syncScroll}
      >
        {text}
      </blockquote>
      {expanded && (
        <span ref={bar} className="vc-way" aria-hidden="true">
          <i ref={thumb} />
        </span>
      )}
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
