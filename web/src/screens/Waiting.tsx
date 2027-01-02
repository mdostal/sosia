// What waits for the owner's yes: suggestions and facts not yet confirmed, each to say yes or no to, and proposals
// that came with an import. Each suggestion stands beside the words it was read from, and its source opens.
// One button decides one suggestion: there is no yes to everything (ap-23). On a mirror nothing has a button.
// Shown as cards or as rows, and each button has a key that works while the focus is in the list (PANT-4398).
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import {
  ApiError,
  get,
  send,
  type Accepted,
  type AgainstRow,
  type CareerCard,
  type CareerCardOne,
  type CareerCards,
  type Change,
  type FactRow,
  type Level,
  type Page,
  type SameName,
  type Status,
  type WaitingRow,
} from "../api.ts";
import { getStatus, whyNotOpen } from "../parts/cannot-open.ts";
import { CARD_WORDS, oneSourceLinkWords } from "../parts/card-words.ts";
import { openHref, readRoute, recordHref, waitingAutoHref } from "../route.ts";
import type { AutoLog as AutoLogData } from "../api/passes.ts";
import { AutoLog } from "../parts/AutoLog.tsx";
import { Judge } from "../parts/Judge.tsx";
import { JobCard, type CardChangeReason } from "../parts/JobCard.tsx";
import { Mark } from "../parts/Marks.tsx";
import { FromWebsite } from "../parts/FromWebsite.tsx";
import { SameNames } from "../parts/SameName.tsx";
import { useFocusKept } from "../parts/focus-kept.ts";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { useCopy, useFollow } from "../follow.ts";
import { State } from "../parts/State.tsx";
import { SwitchedOff } from "../parts/SwitchedOff.tsx";
import { Tabs } from "../parts/Tabs.tsx";
import { day, heldSays } from "../parts/Turns.tsx";

type Loaded = { state: "loading" } | { state: "none" } | { state: "newer" } | { state: "failed"; why: string } | { state: "ready"; twin: Status; demo: boolean; facts: Page<FactRow>; suggestions: WaitingPage };
/** `same` comes with the first page, when two facts of one name are to be asked about. */
type WaitingPage = Page<WaitingRow> & { same?: SameName[] };
interface CardSlot {
  id: string;
  card: CareerCard;
  knownIds: number[];
}
/** What the owner decided here, by suggestion id. A yes keeps the fact it wrote, for the record's link. */
type Decided = { state: "yes"; fact: string } | { state: "no"; kept?: boolean };
type Opener = (link: string, button: HTMLElement) => void;

const LIMIT = 100;
const LEVELS: Level[] = ["entry", "intermediate", "advanced", "expert"];
/** The links the source panel opens: a document opens at its line. An address is shown as it is. */
export const OPENS = /^sosia:(fact|evidence|recording|document)\/\d+/;
/** Cards or rows: the owner's pick is kept on this computer. */
type View = "cards" | "rows";
const VIEW_KEY = "sosia.waiting.view";
const VIEWS: { id: View; label: string }[] = [
  { id: "cards", label: "Cards" },
  { id: "rows", label: "Rows" },
];
const storedView = (): View => (localStorage.getItem(VIEW_KEY) === "rows" ? "rows" : "cards");

/** A button's key, seen beside its word. A screen reader hears it from aria-keyshortcuts instead. */
const Key = ({ k }: { k: string }) => (
  <kbd className="key" aria-hidden="true">
    {k.toUpperCase()}
  </kbd>
);

/** A keyed button's word, seen, and which item it decides, heard: "Yes" reads as "Yes, Spoke lacing". Not an
 *  aria-label, which would not match the key badge shown beside the word; the name still starts with the word. */
const Said = ({ word, of }: { word: string; of: string }) => (
  <>
    <span aria-hidden="true">{word}</span>
    <span className="visually-hidden">
      {word}, {of}
    </span>
  </>
);

/** The focus goes to an item's first button, or to the item when it has none. */
function land(item: HTMLElement) {
  (item.querySelector<HTMLElement>("[data-first]") ?? item.querySelector<HTMLElement>("button, a[href]") ?? item).focus();
}

/** J and K (or the arrows) move between items; a letter presses the button in this item that has it. */
function onKeys(event: KeyboardEvent<HTMLUListElement>) {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const target = event.target as HTMLElement;
  if (target.closest("form, input, select, textarea")) return;
  const item = target.closest<HTMLElement>("li.ask");
  if (!item) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const step = key === "j" || key === "ArrowDown" ? 1 : key === "k" || key === "ArrowUp" ? -1 : 0;
  // A held key moves, but never decides one item after another (ap-23): a held letter does nothing,
  // a held Enter does not click again. Every other held key (Tab, Page Down) is the browser's.
  if (event.repeat && !step) {
    if (key === "Enter") event.preventDefault();
    return;
  }
  if (step) {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(":scope > li.ask")];
    const next = items[items.indexOf(item) + step];
    if (next) {
      event.preventDefault();
      land(next);
    }
    return;
  }
  const button = [...item.querySelectorAll<HTMLButtonElement>("button[aria-keyshortcuts]")].find((b) => b.getAttribute("aria-keyshortcuts") === key);
  if (button && !button.disabled) {
    event.preventDefault();
    button.click();
  }
}

function title(loaded: Loaded, left: number, careerCount = 0): string {
  if (loaded.state !== "ready") return "Waiting for your yes";
  const more = loaded.facts.next !== null || loaded.suggestions.next !== null;
  if (left === 0 && careerCount > 0) return "Waiting for your yes";
  if (left === 0 && more) return "More things wait for your yes";
  if (left === 0) return "Nothing waits for your yes";
  if (more) return `More than ${left.toLocaleString("en")} things wait for your yes`;
  return left === 1 ? "One thing waits for your yes" : `${left.toLocaleString("en")} things wait for your yes`;
}

/** What a card is called: its buttons carry it, so a list of buttons says which item each one decides. */
export const nameOf = (row: WaitingRow): string => row.label ?? "A suggestion from a held recording";

/** What the polite line says after a decision: what became of the item, then how many still wait. */
function said(row: WaitingRow, done: Decided | undefined, rest: string): string {
  const name = nameOf(row);
  if (!done) return `${name} waits for your yes again. ${rest}.`;
  if (done.state === "yes") return `Yes, ${name}. It is on your record now. ${rest}.`;
  return `No, ${name}. ${done.kept ? "What was on file stands." : "It will not be suggested again."} ${rest}.`;
}

/** The same line after a decision on a fact that waits. */
function saidFact(fact: FactRow, what: "yes" | "no", rest: string): string {
  return what === "yes" ? `Yes, ${fact.name}. It is on your record now. ${rest}.` : `No, ${fact.name}. It is off your record and will not come back. ${rest}.`;
}

const pairKey = (pair: SameName): string => `${pair.own.id}-${pair.other.id}`;

/** Only a suggestion whose words can be read gets buttons: a proposal from an import and a held one only wait. */
export const decides = (row: WaitingRow): boolean => row.type === "suggestion" && row.held === null && row.change !== null;

/** What a card says for a detail it does not have. While a paper of the fact is held, that is "not shown" and never "not on file". */
const missing = (of: { notShown?: true }, without: string, held = "not shown"): string => (of.notShown ? held : without);

/** The words of a test say what a yes does to the level on file, so a yes sends them along: the server refuses when they no longer hold. */
export async function sayYes(row: WaitingRow, more: Record<string, unknown>, changed: (now: WaitingRow) => void): Promise<Accepted> {
  try {
    return await send<Accepted>("POST", "/api/suggestions/accept", { id: row.id, ...(row.change?.do === "test" ? { label: row.label } : {}), ...more });
  } catch (error) {
    if (error instanceof ApiError && error.code === "changed") {
      // The row shows the new words, so the next yes is a yes to those.
      const page = await get<Page<WaitingRow>>("/api/waiting", { after: `s${row.id - 1}`, limit: 1 }).catch((later: unknown) => {
        if (later instanceof ApiError && later.code === "session_ended") throw later;
        // Why the yes was not stored is what the owner has to read, not that the new words could not be fetched.
        return null;
      });
      const now = page?.items.find((one) => one.id === row.id);
      if (now) changed(now);
    }
    throw error;
  }
}

export function failure(error: unknown): string {
  const code = error instanceof ApiError ? error.code : "";
  if (code === "busy") return "Another part of Sosia is using the twin. Nothing was changed. Try again in a moment.";
  if ((code === "decided" || code === "changed") && error instanceof ApiError) return error.message;
  if (code === "not_found") return "This suggestion is no longer in the twin. Nothing was changed.";
  if (code === "mirror") return "GigRadar owns this twin. Nothing was changed.";
  if (code === "bad_request" && error instanceof ApiError) return error.message;
  return "Sosia could not save that. Nothing was changed.";
}

export function Waiting({
  card = null,
  tab = null,
  judge = false,
  onSessionEnded,
}: {
  card?: number | null;
  tab?: "auto" | null;
  judge?: boolean;
  onSessionEnded: () => void;
}) {
  const [activeTab, setActiveTab] = useState<"for-you" | "auto">(tab === "auto" ? "auto" : "for-you");
  const [hasAutoTab, setHasAutoTab] = useState<boolean>(tab === "auto");
  const [autoInitial, setAutoInitial] = useState<AutoLogData | null>(null);
  // Judging (rt-86) opens in this tab. What it changes makes the log read before it old.
  const [judging, setJudging] = useState(judge);
  const [judged, setJudged] = useState(judge);
  useEffect(() => {
    const moved = () => {
      const now = readRoute();
      if (now.screen !== "waiting") return;
      setJudging(now.judge === true);
      if (now.judge) setJudged(true);
      if (now.tab === "auto") setActiveTab("auto");
    };
    window.addEventListener("hashchange", moved);
    return () => window.removeEventListener("hashchange", moved);
  }, []);
  const prevTabProp = useRef<"auto" | null>(tab);
  const tabForYouRef = useRef<HTMLButtonElement>(null);
  const tabAutoRef = useRef<HTMLButtonElement>(null);
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [open, setOpen] = useState<string | null>(null);
  const [decided, setDecided] = useState<Record<number, Decided>>({});
  const [editing, setEditing] = useState<number | null>(null);
  /** The suggestion that is being changed, as it was listed. */
  const editingNow = useRef<WaitingRow | null>(null);
  // While "Are these one?" is open, its name does not stand below it as a card as well. An answer of two gives the cards
  // back; after one there is only the one fact, and what else waits about that name waits again.
  const [paired, setPaired] = useState<Record<string, "one" | "two">>({});
  const [working, setWorking] = useState<number | null>(null);
  const [failed, setFailed] = useState<{ id: number; message: string } | null>(null);
  const [focusOn, setFocusOn] = useState<number | "top" | null>(null);
  const [view, setView] = useState<View>(storedView);
  /** What the owner decided here on a fact that waits, by its link (PANT-4410). */
  const [factDecided, setFactDecided] = useState<Record<string, "yes" | "no">>({});
  const [factWorking, setFactWorking] = useState<string | null>(null);
  const [factFailed, setFactFailed] = useState<{ link: string; message: string } | null>(null);
  const [factFocus, setFactFocus] = useState<string | "top" | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const [news, setNews] = useState("");
  // Career job cards (rt-18): at most three shown at a time above the legacy waiting list.
  const [careerCards, setCareerCards] = useState<CardSlot[]>([]);
  const [careerMore, setCareerMore] = useState(false);
  const [oneSourceCount, setOneSourceCount] = useState(0);
  const [seenKeys, setSeenKeys] = useState<string[]>([]);
  const [careerError, setCareerError] = useState("");
  const [loadingNextCards, setLoadingNextCards] = useState(false);
  const [stoppedForNow, setStoppedForNow] = useState(false);
  const [fromTimelineCard, setFromTimelineCard] = useState(false);
  const [answeredMeanwhile, setAnsweredMeanwhile] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const top = useRef<HTMLHeadingElement>(null);
  const firstCardHeading = useRef<HTMLHeadingElement | null>(null);
  const answeredBanner = useRef<HTMLParagraphElement>(null);
  const pendingCardFocus = useRef<"first" | "answered" | null>(null);
  const slotSeq = useRef(0);
  const careerCardsRef = useRef<CardSlot[]>(careerCards);
  careerCardsRef.current = careerCards;

  const toSlots = (cards: CareerCard[]): CardSlot[] =>
    cards.map((c) => ({
      id: `slot-${++slotSeq.current}`,
      card: c,
      knownIds: [...new Set(c.lines.flatMap((l) => l.ids))],
    }));

  /** Counts what was held, let go or forgotten in the open source: everything that waits is read again. */
  const [again, setAgain] = useState(0);
  /** Read again for that: the focus stays where the owner is. */
  const reread = useRef(false);
  const papersChanged = useCallback(() => {
    reread.current = true;
    setNews("");
    setAgain((n) => n + 1);
  }, []);
  const reads = useRef(0);
  /** `quiet`: the records changed hands. What lies here stays: the cards with their ticks, and a suggestion that is being changed. */
  const read = useCallback((quiet: boolean) => {
    const mine = ++reads.current;
    const live = () => reads.current === mine;
    const stay = reread.current;
    reread.current = false;
    (async () => {
      const { twin, demo } = await getStatus<{ demo?: boolean }>();
      if (!twin) return live() && setLoaded({ state: "none" });
      const fetchInitialCards = async (): Promise<CareerCards> => {
        if (twin.mode !== "own") return { cards: [], more: false };
        try {
          return await get<CareerCards>("/api/career-cards");
        } catch (error) {
          if (error instanceof ApiError && error.code === "session_ended") throw error;
          if (error instanceof ApiError && (error.status === 404 || error.code === "mirror")) {
            return { cards: [], more: false };
          }
          if (error instanceof ApiError && error.status === 403 && error.message) {
            if (live()) setCareerError(error.message);
            return { cards: [], more: false };
          }
          if (live()) setCareerError("Sosia could not read your job cards just now.");
          return { cards: [], more: false };
        }
      };
      const fetchSingleCard = async (): Promise<{ card: CareerCard | null; missing: boolean }> => {
        if (twin.mode !== "own" || card == null || card <= 0) return { card: null, missing: false };
        try {
          const one = await get<CareerCardOne>("/api/career-cards", { suggestion: card });
          return { card: one.card, missing: false };
        } catch (error) {
          if (error instanceof ApiError && error.code === "session_ended") throw error;
          if (error instanceof ApiError && error.status === 404) return { card: null, missing: true };
          return { card: null, missing: false };
        }
      };

      const fetchAutoLog = async (): Promise<{ available: boolean; data: AutoLogData | null }> => {
        try {
          const data = await get<AutoLogData>("/api/auto", { limit: 50 });
          return { available: true, data };
        } catch (error) {
          if (error instanceof ApiError && error.code === "session_ended") throw error;
          if (error instanceof ApiError && error.status === 404) {
            return { available: tab === "auto", data: null };
          }
          return { available: true, data: null };
        }
      };

      const [facts, suggestions, initialCards, linked, autoRes] = await Promise.all([
        get<Page<FactRow>>("/api/facts", { waiting: 1, limit: LIMIT }),
        get<WaitingPage>("/api/waiting", { limit: LIMIT }),
        fetchInitialCards(),
        fetchSingleCard(),
        fetchAutoLog(),
      ]);
      if (!live()) return;

      setHasAutoTab(autoRes.available || tab === "auto");
      setAutoInitial(autoRes.data);

      if (quiet) {
        const same = (slot: CardSlot, c: CareerCard) => c.of === slot.card.of && c.seen.some((key) => slot.card.seen.includes(key));
        setCareerCards((was) => {
          const kept = was.map((slot) => {
            const now = initialCards.cards.find((c) => same(slot, c));
            return now ? { ...slot, card: now, knownIds: [...new Set([...slot.knownIds, ...now.lines.flatMap((l) => l.ids)])] } : slot;
          });
          const others = initialCards.cards.filter((c) => !was.some((slot) => same(slot, c)));
          return [...kept, ...toSlots(others.slice(0, Math.max(0, 3 - kept.length)))];
        });
        setSeenKeys((was) => [...new Set([...was, ...initialCards.cards.slice(0, 3).flatMap((c) => c.seen)])]);
        setCareerMore(initialCards.more || initialCards.cards.length > 3);
        setOneSourceCount(initialCards.oneSource ?? 0);
        // What was answered was answered in the other twin: what waits in this one has no answer yet.
        setDecided({});
        setFactDecided({});
        setPaired({});
        setFailed(null);
        setFactFailed(null);
        setCareerError("");
        const edited = editingNow.current;
        const here = suggestions.items.find((row) => row.id === edited?.id);
        // The same number for something else: a yes to what is typed would go to that.
        if (edited && here && (here.label !== edited.label || here.kind !== edited.kind)) setEditing(null);
        const items = edited && !here ? [edited, ...suggestions.items] : suggestions.items;
        return setLoaded({ state: "ready", twin, demo: Boolean(demo), facts, suggestions: { ...suggestions, items } });
      }

      let shownCards = initialCards.cards.slice(0, 3);
      let hasMore = initialCards.more || initialCards.cards.length > 3;
      let isFromTimeline = false;
      let isMissing = false;

      if (linked.card) {
        const linkedSeen = new Set(linked.card.seen);
        const rest = initialCards.cards.filter((c) => !c.seen.some((k) => linkedSeen.has(k)));
        shownCards = [linked.card, ...rest].slice(0, 3);
        hasMore = initialCards.more || rest.length > 2;
        isFromTimeline = true;
        if (!stay) pendingCardFocus.current = "first";
      } else if (linked.missing) {
        isMissing = true;
        if (!stay) pendingCardFocus.current = "answered";
      }

      setCareerCards(toSlots(shownCards));
      setCareerMore(hasMore);
      setOneSourceCount(initialCards.oneSource ?? 0);
      setSeenKeys(shownCards.flatMap((c) => c.seen));
      setFromTimelineCard(isFromTimeline);
      setAnsweredMeanwhile(isMissing);
      setStoppedForNow(false);
      setLoaded({ state: "ready", twin, demo: Boolean(demo), facts, suggestions });
    })().catch((error: unknown) => {
      if (!live()) return;
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      const show = (next: Loaded) => setLoaded((was) => (quiet && was.state === "ready" ? was : next));
      if (error instanceof ApiError && error.code === "newer_format") return show({ state: "newer" });
      if (error instanceof ApiError && error.code === "no_twin") return show({ state: "none" });
      show({ state: "failed", why: whyNotOpen(error) });
    });
  }, [card, onSessionEnded]);
  useEffect(() => {
    read(false);
    return () => void (reads.current += 1);
  }, [read, again]);
  useFollow(() => read(loaded.state === "ready"), loaded.state === "failed");

  useEffect(() => {
    if (prevTabProp.current === tab) return;
    prevTabProp.current = tab;
    if (tab === "auto") {
      setHasAutoTab(true);
      setActiveTab("auto");
    } else {
      setActiveTab("for-you");
    }
  }, [tab]);

  const pickTab = useCallback((next: "for-you" | "auto", focusTab = false) => {
    setActiveTab(next);
    setJudging(false);
    if (typeof window !== "undefined") {
      const targetHash = next === "auto" ? waitingAutoHref() : "#/waiting";
      if (window.location.hash !== targetHash) {
        try {
          window.history.replaceState(null, "", targetHash);
        } catch {
          // ignore history restrictions in non-standard test environments
        }
      }
    }
    if (focusTab) {
      queueMicrotask(() => {
        (next === "auto" ? tabAutoRef.current : tabForYouRef.current)?.focus();
      });
    }
  }, []);

  const onTabKeys = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        pickTab(activeTab === "for-you" ? "auto" : "for-you", true);
      } else if (event.key === "Home") {
        event.preventDefault();
        pickTab("for-you", true);
      } else if (event.key === "End") {
        event.preventDefault();
        pickTab("auto", true);
      }
    },
    [activeTab, pickTab],
  );

  useEffect(() => {
    if (loaded.state !== "ready" || !pendingCardFocus.current) return;
    const target = pendingCardFocus.current;
    pendingCardFocus.current = null;
    if (target === "answered") answeredBanner.current?.focus();
    else if (target === "first") firstCardHeading.current?.focus();
  }, [loaded.state, careerCards, answeredMeanwhile]);

  const refreshCard = async (slotId: string, changedCard: CareerCard, reason?: CardChangeReason) => {
    if (loaded.state !== "ready" || loaded.twin.mode !== "own") return;
    // While a card shows its full-card Saved receipt, keep its card lines intact so Undo restores immediately.
    if (reason === "card-saved") return;

    const currentSlot = careerCardsRef.current.find((s) => s.id === slotId);
    const candidateIds: number[] = [];
    const addId = (id: number) => {
      if (!candidateIds.includes(id)) candidateIds.push(id);
    };
    const lineIds = changedCard.lines.filter((l) => l.ids.length > 0).map((l) => l.ids[0]!);
    for (const id of lineIds.slice(0, 3)) addId(id);
    for (const id of lineIds.slice(-3).reverse()) addId(id);
    for (const id of lineIds) addId(id);
    if (currentSlot) {
      for (const id of currentSlot.knownIds) addId(id);
    }

    const oldSeen = new Set(changedCard.seen);
    const matchCard = (cards: CareerCard[]): CareerCard | undefined =>
      cards.find((c) => c.of === changedCard.of && c.seen.some((k) => oldSeen.has(k)));

    let fresh: CareerCard | null = null;
    for (const id of candidateIds.slice(0, 6)) {
      try {
        const one = await get<CareerCardOne | CareerCards>("/api/career-cards", { suggestion: id });
        if (one && "card" in one && one.card) {
          fresh = one.card;
          break;
        }
        if (one && "cards" in one && Array.isArray(one.cards)) {
          const matched = matchCard(one.cards);
          if (matched) {
            fresh = matched;
            break;
          }
        }
      } catch (error) {
        if (error instanceof ApiError && error.code === "session_ended") {
          onSessionEnded();
          return;
        }
        if (error instanceof ApiError && error.status === 404) continue;
        return;
      }
    }

    if (!fresh) {
      try {
        const list = await get<CareerCards>("/api/career-cards");
        if (typeof list.oneSource === "number") setOneSourceCount(list.oneSource);
        fresh = matchCard(list.cards) ?? null;
      } catch (error) {
        if (error instanceof ApiError && error.code === "session_ended") {
          onSessionEnded();
          return;
        }
        return;
      }
    }

    if (fresh) {
      const freshIds = fresh.lines.flatMap((l) => l.ids);
      setCareerCards((prev) =>
        prev.map((entry) =>
          entry.id === slotId
            ? { ...entry, card: fresh!, knownIds: [...new Set([...entry.knownIds, ...freshIds])] }
            : entry,
        ),
      );
      setSeenKeys((prev) => [...new Set([...prev, ...fresh!.seen])]);
    } else {
      // All waiting lines on this card are settled on the server; clear lines while keeping the card mounted
      // (and knownIds preserved) so active Question Undo or partial-save Undo receipts stay visible and usable.
      setCareerCards((prev) =>
        prev.map((entry) => (entry.id === slotId ? { ...entry, card: { ...entry.card, lines: [] } } : entry)),
      );
    }
  };

  const loadNextThree = async () => {
    if (loadingNextCards || loaded.state !== "ready" || loaded.twin.mode !== "own") return;
    setLoadingNextCards(true);
    setCareerError("");
    try {
      const next = await send<CareerCards>("POST", "/api/career-cards/next", { seen: seenKeys });
      const batch = next.cards.slice(0, 3);
      setCareerCards(toSlots(batch));
      setCareerMore(next.more || next.cards.length > 3);
      setSeenKeys((prev) => [...new Set([...prev, ...batch.flatMap((c) => c.seen)])]);
      setFromTimelineCard(false);
      setAnsweredMeanwhile(false);
      setStoppedForNow(false);
      pendingCardFocus.current = "first";
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      else if (error instanceof ApiError && error.status === 403 && error.message) setCareerError(error.message);
      else setCareerError("Sosia could not load the next three cards just now.");
    } finally {
      setLoadingNextCards(false);
    }
  };

  const showMore = async () => {
    if (loaded.state !== "ready" || loadingMore) return;
    setLoadingMore(true); setMoreError("");
    try {
      const [facts, suggestions] = await Promise.all([
        loaded.facts.next ? get<Page<FactRow>>("/api/facts", { waiting: 1, limit: LIMIT, after: loaded.facts.next }) : Promise.resolve(null),
        loaded.suggestions.next ? get<Page<WaitingRow>>("/api/waiting", { limit: LIMIT, after: loaded.suggestions.next }) : Promise.resolve(null),
      ]);
      setLoaded(old => old.state !== "ready" ? old : { ...old,
        facts: facts ? { items: [...old.facts.items, ...facts.items], next: facts.next } : old.facts,
        suggestions: suggestions ? { ...old.suggestions, items: [...old.suggestions.items, ...suggestions.items], next: suggestions.next } : old.suggestions,
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      else setMoreError("Could not load more. Try again.");
    } finally { setLoadingMore(false); }
  };

  // After a decision the keyboard goes on to the next suggestion that waits, so the owner never needs the mouse.
  useEffect(() => {
    if (focusOn === null) return;
    if (focusOn === "top") top.current?.focus();
    else document.querySelector<HTMLElement>(`[data-ask="${focusOn}"] [data-first]`)?.focus();
    setFocusOn(null);
  }, [focusOn]);
  useEffect(() => {
    if (factFocus === null) return;
    if (factFocus === "top") top.current?.focus();
    else document.querySelector<HTMLElement>(`[data-fact="${factFocus}"] [data-first]`)?.focus();
    setFactFocus(null);
  }, [factFocus]);

  const onOpen: Opener = (link, button) => {
    opener.current = button;
    setOpen(link);
  };
  useFocusKept(again, loaded, () => top.current);
  const close = useCallback(() => {
    setOpen(null);
    // A paper that was held may have taken the card with it.
    (opener.current?.isConnected ? opener.current : top.current)?.focus();
  }, []);

  const same = loaded.state === "ready" ? (loaded.suggestions.same ?? []) : [];
  const openPairs = same.filter((pair) => !paired[pairKey(pair)]), notTwo = same.filter((pair) => paired[pairKey(pair)] !== "two");
  const inPair = (kind: string | undefined, name: string | undefined) => openPairs.some((pair) => pair.kind === kind && name !== undefined && [pair.own.name, pair.other.name].some((one) => one.toLowerCase() === name.toLowerCase()));
  const rows = loaded.state === "ready" ? loaded.suggestions.items.filter((row) => !(row.change && "name" in row.change && inPair(row.change.kind, row.change.name))) : [];
  const mirror = useCopy(loaded.state === "ready" && loaded.twin.mode === "mirror");
  editingNow.current = editing === null ? null : (rows.find((row) => row.id === editing) ?? null);
  /** The other waiting suggestions on the far side of a dispute: they get a no with this one's yes. */
  const othersOf = (row: WaitingRow, now = decided): number[] => row.against.flatMap((side) => (side.suggestion !== null && !now[side.suggestion] ? [side.suggestion] : []));

  /** The next suggestion after `id` that still waits, given what was just decided. */
  const nextAfter = (id: number, now: Record<number, Decided>): number | "top" => {
    const waiting = rows.filter((row) => !mirror && decides(row) && !now[row.id]);
    const at = rows.findIndex((row) => row.id === id);
    return (waiting.find((row) => rows.indexOf(row) > at) ?? waiting[0])?.id ?? "top";
  };

  /** One decision: `work` sends it and says how the decisions change. */
  async function decide(id: number, work: () => Promise<(now: Record<number, Decided>) => Record<number, Decided>>, then: "next" | "here" = "next") {
    setWorking(id);
    setFailed(null);
    try {
      const change = await work();
      const now = change(decided);
      setDecided(now);
      setEditing(null);
      const row = rows.find((one) => one.id === id);
      if (row && loaded.state === "ready") setNews(said(row, now[id], title(loaded, waitingCount(now, factDecided))));
      setFocusOn(then === "next" ? nextAfter(id, now) : id);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setFailed({ id, message: failure(error) });
    } finally {
      setWorking(null);
    }
  }

  const yes = (row: WaitingRow, opts: { change?: Change; refuse?: number[]; target?: number | "new" } = {}, from = row.id) =>
    decide(from, async () => {
      const refuse = opts.refuse?.length ? { refuse: opts.refuse } : {};
      const done = await sayYes(row, { ...(opts.target===undefined?{}:{target:opts.target}), ...(opts.change ? { change: opts.change } : {}), ...refuse }, (now) =>
        setLoaded((old) => (old.state !== "ready" ? old : { ...old, suggestions: { ...old.suggestions, items: old.suggestions.items.map((one) => (one.id === now.id ? now : one)) } })),
      );
      return (now) => ({ ...now, [row.id]: { state: "yes", fact: done.fact }, ...Object.fromEntries(done.refused.map((other) => [other, { state: "no" } as Decided])) });
    });
  const no = (row: WaitingRow, kept = false) =>
    decide(row.id, async () => {
      await send("POST", "/api/suggestions/refuse", { id: row.id });
      return (now) => ({ ...now, [row.id]: { state: "no", kept } });
    });
  const takeBack = (row: WaitingRow) =>
    decide(
      row.id,
      async () => {
        await send("POST", "/api/suggestions/take-back", { id: row.id });
        return (now) => Object.fromEntries(Object.entries(now).filter(([key]) => Number(key) !== row.id));
      },
      "here",
    );
  /** In a dispute, the owner picks the side that is right: null is this suggestion. */
  const pick = (row: WaitingRow, side: AgainstRow | null) => {
    if (side === null) return yes(row, { refuse: othersOf(row) });
    const other = side.suggestion === null ? undefined : rows.find((candidate) => candidate.id === side.suggestion);
    // The no goes to what says the opposite of the side picked; the same name at another employer is another ask and keeps waiting.
    if (other) return yes(other, { refuse: [...new Set([row.id, ...othersOf(other).filter((id) => sameAsk(rows.find((one) => one.id === id)?.change, row.change))])] }, row.id);
    return no(row, true);
  };

  const show = (next: View) => {
    localStorage.setItem(VIEW_KEY, next);
    setView(next);
  };
  const rowsView = view === "rows";


  const facts = loaded.state === "ready" ? loaded.facts.items.filter((fact) => !notTwo.some((pair) => fact.link === pair.other.link || fact.link === pair.own.link)) : [];
  /** The owner's yes or no to one fact that waits; the keyboard goes on to the next one. */
  async function decideFact(fact: FactRow, what: "yes" | "no") {
    setFactWorking(fact.link);
    setFactFailed(null);
    try {
      await send("POST", `/api/facts/${what}`, { id: Number(fact.link.slice("sosia:fact/".length)) });
      const now = { ...factDecided, [fact.link]: what };
      setFactDecided(now);
      if (loaded.state === "ready") setNews(saidFact(fact, what, title(loaded, waitingCount(decided, now))));
      const at = facts.indexOf(fact);
      const waiting = facts.filter((other) => !now[other.link]);
      setFactFocus((waiting.find((other) => facts.indexOf(other) > at) ?? waiting[0])?.link ?? "top");
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      const code = error instanceof ApiError ? error.code : "";
      setFactFailed({ link: fact.link, message: code === "not_found" ? "This fact is no longer in the twin. Nothing was changed." : failure(error) });
    } finally {
      setFactWorking(null);
    }
  }

  /** How many still wait, given the decisions so far: the title and the polite line both say it. */
  function waitingCount(now: Record<number, Decided>, factsNow: Record<string, "yes" | "no">): number {
    return loaded.state === "ready" ? facts.filter((fact) => !factsNow[fact.link]).length + rows.filter((row) => !now[row.id]).length : 0;
  }
  const left = waitingCount(decided, factDecided);
  const busy = working !== null || factWorking !== null;
  const hasJobCardsSection = careerCards.length > 0 || answeredMeanwhile || Boolean(careerError);
  const hasLegacyWaiting =
    loaded.state === "ready" && (rows.length > 0 || facts.length > 0 || Boolean(loaded.facts.next) || Boolean(loaded.suggestions.next));
  const nothingToAsk = loaded.state === "ready" && !same.length && careerCards.length === 0 && left === 0 && !loaded.facts.next && !loaded.suggestions.next;
  const twinScope = loaded.state === "ready" ? (loaded.twin.twinId ?? (loaded.demo ? "demo" : loaded.twin.mode)) : "own";
  const cardStoragePrefix = `sosia-card-ticks:${twinScope}:`;
  const forYouCount = left > 0 ? left : careerCards.reduce((sum, slot) => sum + slot.card.lines.length, 0);

  return (
    <>
      <h1 ref={top} tabIndex={-1}>
        {loaded.state === "ready" && activeTab === "auto" ? "Waiting" : title(loaded, left, careerCards.length + same.length)}
      </h1>
      {loaded.state === "loading" && <p role="status">Opening your twin…</p>}
      {loaded.state === "none" && <State kind="no_twin" />}
      {loaded.state === "newer" && <State kind="newer_format" />}
      {loaded.state === "failed" && (
        <p role="alert" className="mo-appear">
          {loaded.why}
        </p>
      )}
      {loaded.state === "ready" && (
        <div className="waiting-page mo-appear">
          {mirror && activeTab === "for-you" && <State kind="mirror" />}
          {mirror && activeTab === "auto" && (
            <div className="auto-copy" role="note">
              This twin is a copy of what GigRadar holds, so nothing can be {judging ? "judged" : "undone"} here. Make it your own first, in{" "}
              <a className="lk" href="#/settings#own-records">
                Settings
              </a>
              .
            </div>
          )}
          <p role="status" className="visually-hidden">
            {news}
          </p>
          {hasAutoTab && (
            <div className="wait-tabs" role="tablist" aria-label="Waiting">
              <button
                ref={tabForYouRef}
                type="button"
                role="tab"
                id="tab-for-you"
                className="wait-tab"
                aria-selected={activeTab === "for-you"}
                aria-controls="panel-for-you"
                tabIndex={activeTab === "for-you" ? 0 : -1}
                onClick={() => pickTab("for-you")}
                onKeyDown={onTabKeys}
              >
                {forYouCount > 0 ? (
                  <>
                    <span aria-hidden="true">For you</span>
                    <span className="count" aria-hidden="true">
                      {forYouCount.toLocaleString("en")}
                    </span>
                    <span className="visually-hidden">
                      For you, {forYouCount.toLocaleString("en")} waiting for your yes
                    </span>
                  </>
                ) : (
                  "For you"
                )}
              </button>
              <button
                ref={tabAutoRef}
                type="button"
                role="tab"
                id="tab-auto"
                className="wait-tab"
                aria-selected={activeTab === "auto"}
                aria-controls="panel-auto"
                tabIndex={activeTab === "auto" ? 0 : -1}
                onClick={() => pickTab("auto")}
                onKeyDown={onTabKeys}
              >
                Taken in automatically
              </button>
            </div>
          )}
          {activeTab === "auto" ? (
            <div id="panel-auto" role="tabpanel" aria-labelledby="tab-auto">
              {judging ? (
                <Judge mirror={mirror} level={autoInitial?.level ?? null} everTaken={(autoInitial?.totalLines ?? 1) > 0} onOpenSource={onOpen} onSessionEnded={onSessionEnded} />
              ) : (
                <AutoLog
                  initial={judged ? null : autoInitial}
                  judged={judged}
                  mirror={mirror}
                  onOpenSource={onOpen}
                  onJumpForYou={() => pickTab("for-you", true)}
                  onSessionEnded={onSessionEnded}
                />
              )}
            </div>
          ) : (
            <div
              id={hasAutoTab ? "panel-for-you" : undefined}
              role={hasAutoTab ? "tabpanel" : undefined}
              aria-labelledby={hasAutoTab ? "tab-for-you" : undefined}
            >
          {hasJobCardsSection && (
            <section className="wait-cards" aria-label="Job cards">
              {answeredMeanwhile && (
                <p ref={answeredBanner} tabIndex={-1} role="status" className="jc-quiet mo-appear wait-notice">
                  {CARD_WORDS.alreadyAnswered}
                </p>
              )}
              {careerError && (
                <p role="alert" className="mo-appear">
                  {careerError}
                </p>
              )}
              {stoppedForNow ? (
                <div className="jc-quiet mo-appear wait-paused" role="status">
                  <p>Paused here. Everything left stays waiting until you come back.</p>
                  <button type="button" className="lk mo-press" onClick={() => setStoppedForNow(false)}>
                    Show cards again
                  </button>
                </div>
              ) : (
                <>
                  {careerCards.map((slot, idx) => (
                    <JobCard
                      key={slot.id}
                      card={slot.card}
                      headingLevel={2}
                      headingRef={idx === 0 ? firstCardHeading : undefined}
                      fromTimeline={idx === 0 && fromTimelineCard}
                      mirror={mirror}
                      storagePrefix={cardStoragePrefix}
                      onOpenSource={onOpen}
                      onCardChanged={(changed, reason) => void refreshCard(slot.id, changed, reason)}
                      onSessionEnded={onSessionEnded}
                    />
                  ))}
                  {careerCards.length > 0 && !mirror && (
                    <div className="wait-ctrl">
                      <button type="button" className="btn mo-press" onClick={() => setStoppedForNow(true)}>
                        {CARD_WORDS.enoughForNow}
                      </button>
                      {careerMore && (
                        <button type="button" className="btn mo-press" disabled={loadingNextCards} onClick={() => void loadNextThree()}>
                          {loadingNextCards ? "Loading…" : CARD_WORDS.nextThree}
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>
          )}
          {same.length > 0 && <SameNames pairs={same} mirror={mirror} onAnswer={(pair, answer) => setPaired(({ [pairKey(pair)]: _was, ...rest }) => (answer ? { ...rest, [pairKey(pair)]: answer } : rest))} onSessionEnded={onSessionEnded} />}
          {nothingToAsk && (
            <p className="soft wait-none">
              {CARD_WORDS.nothingAsks}
              {oneSourceCount > 0 && (
                <>
                  {" "}
                  <a className="plain-link" href={recordHref({ view: "facts", sort: "proof" })}>
                    {oneSourceLinkWords(oneSourceCount)}
                  </a>
                </>
              )}
            </p>
          )}
          {hasLegacyWaiting && (
            <>
              <Tabs label="Show as" tabs={VIEWS} on={view} onPick={show} />
              {!mirror && (
                <p className="soft keys">
                  Keys: <Key k="j" /> and <Key k="k" /> move · <Key k="y" /> yes · <Key k="n" /> no · <Key k="c" /> change it first · <Key k="u" /> take it back
                </p>
              )}
              {/* The rule is said once, above every card (ap-34). */}
              <p className="soft">
                <Mark tone="ask" /> Nothing here is true until you say so.
              </p>
              <ul className={rowsView ? "asks rows" : "asks"} aria-label="Waiting for your yes" onKeyDown={mirror ? undefined : onKeys}>
            {rows.map((row, index) => {
              const done = decided[row.id];
              const heading = `ask-${row.id}`;
              const canDecide = !mirror && decides(row);
              const disputed = canDecide && row.against.length > 0;
              const name = nameOf(row);
              return (
                <li key={row.link} className="ask" data-ask={row.id} aria-labelledby={heading} tabIndex={-1}>
                  {row.change?.do === "fact" && row.change.employer && (index === 0 || (rows[index - 1]?.change as { employer?: string })?.employer !== row.change.employer) && <h2 className="job-heading">{row.change.employer}</h2>}
                  <div className="ask-head">
                    <h2 id={heading}>{name}</h2>
                    <p className="soft">
                      {row.type === "proposal" ? "Came with the import" : "Suggested"} · {row.kind} · {day(row.date)}
                    </p>
                  </div>
                  {!row.held && row.change?.do === "fact" && row.change.kind === "certification" && (
                    <p>Giver: {row.change.issuer ?? "not on file"} · Number: {row.change.credentialId ?? "not on file"} · Earned: {row.change.from ?? "not on file"} · Expiry: {row.change.to ?? "not on file"}{row.change.skills?.length ? ` · Backs: ${row.change.skills.join(", ")}` : ""}</p>
                  )}
                  {!row.held && row.existing && row.change?.do === "fact" && <div className="existing-fact">
                    <p>{row.existing.notShown && !row.existing.from && !row.existing.to ? "On file, with years that are not shown" : <>{row.existing.confirmed === false ? "On file, unconfirmed:" : "You said"} {row.existing.from ?? missing(row.existing, "unknown")} to {row.existing.to ?? missing(row.existing, "unknown")}</>}; this file says {row.change.from ?? "unknown"} to {row.change.to ?? "unknown"}.</p>
                    <p>On file: {row.existing.summary ?? missing(row.existing, "not on file")}. This file: {row.change.summary ?? "not on file"}.</p>
                    <p>{row.existing.confirmed === false ? "Yes confirms this file’s details shown here. Change it first to edit them." : "A yes adds the source. Change it first to edit your record."}</p>
                  </div>}
                  {!row.held && !!row.matches?.length && <section><p>{row.matches.length > 1 ? "Which fact is this? More than one could match. Review both records before saying yes." : "Is this the same one? A start date is missing on one side, so only you can say."}</p><ul>{row.matches.map(match=><li key={match.link}><a href={openHref(match.link)}>{match.name}</a> · {match.employer ?? missing(match, 'Employer unknown', 'Employer not shown')} · {match.from ?? missing(match, 'Start unknown', 'Start not shown')} to {match.to ?? missing(match, 'end unknown', 'end not shown')}<p>{match.summary ?? missing(match, 'No summary on file', 'Summary not shown')}</p><p>{match.confirmed ? 'Yes adds this source to this record.' : 'Yes confirms the proposed details shown above for this record.'}</p>{canDecide && !done && <button type="button" className="btn mo-press" disabled={busy} onClick={()=>yes(row,{target:Number(match.link.split('/')[1])})}>Yes, for {match.name} at {match.employer ?? missing(match, 'unknown employer', 'an employer that is not shown')}</button>}</li>)}</ul>{canDecide && !done && <button type="button" className="btn mo-press" disabled={busy} onClick={() => yes(row, { target: "new" })}>{row.matches.length > 1 ? "None of these, it is a new one" : "No, it is a new one"}</button>}</section>}
                  {row.held && (
                    <p>
                      <Mark tone="held" /> {heldSays(row.held)} What it suggests stays hidden.
                    </p>
                  )}
                  {disputed ? <Dispute row={row} name={name} onOpen={onOpen} onPick={done ? null : (side) => pick(row, side)} busy={busy} /> : <Words row={row} of={name} onOpen={onOpen} />}
                  {!done && row.type === "proposal" && !mirror && <p className="soft">Sosia cannot say yes to what came with an import yet.</p>}
                  {done?.state === "yes" && (
                    <p className="mo-appear">
                      <Mark tone="ok" /> Yes. It is on your record now.{" "}
                      <a className="mo-link" href={openHref(done.fact)}>
                        See it on the record
                      </a>
                    </p>
                  )}
                  {done?.state === "no" && (
                    <p className="mo-appear">
                      <Mark tone="no" /> No. {done.kept ? "What was on file stands." : "It will not be suggested again."}
                    </p>
                  )}
                  {failed?.id === row.id && (
                    <p role="alert" className="mo-appear">
                      {failed.message}
                    </p>
                  )}
                  {canDecide && !done && editing !== row.id && (
                    <div className="ask-buttons">
                      {!disputed && (
                        <>
                          <button type="button" className="btn btn-yes mo-press" data-first disabled={busy || !!row.matches?.length} aria-keyshortcuts="y" onClick={() => yes(row)}>
                            <Said word="Yes" of={name} /> <Key k="y" />
                          </button>
                          <button type="button" className="btn mo-press" disabled={busy} aria-keyshortcuts="n" onClick={() => no(row)}>
                            <Said word="No" of={name} /> <Key k="n" />
                          </button>
                        </>
                      )}
                      {/* An answer from an interview is the owner's own words already: there is nothing to reword. */}
                      {row.change?.do !== "facet" && (
                        <button type="button" className="btn mo-press" disabled={busy} aria-keyshortcuts="c" onClick={() => setEditing(row.id)}>
                          <Said word="Change it first" of={name} /> <Key k="c" />
                        </button>
                      )}
                    </div>
                  )}
                  {!done && editing === row.id && row.change && (
                    <ChangeForm
                      off={mirror}
                      change={row.change}
                      existing={row.existing}
                      busy={busy}
                      onCancel={() => {
                        setEditing(null);
                        setFocusOn(row.id);
                      }}
                      onSave={(change) => yes(row, { change, refuse: othersOf(row) })}
                    />
                  )}
                  {canDecide && done?.state === "yes" && (
                    <div className="ask-buttons">
                      <button type="button" className="btn mo-press" data-first disabled={busy} aria-keyshortcuts="u" onClick={() => takeBack(row)}>
                        <Said word="Take it back" of={name} /> <Key k="u" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
            {facts.map((fact) => {
              const done = factDecided[fact.link];
              const heading = `fact-${fact.link.slice("sosia:fact/".length)}`;
              return (
                <li key={fact.link} className="ask" data-fact={fact.link} aria-labelledby={heading} tabIndex={-1}>
                  <div className="ask-head">
                    <h2 id={heading}>{fact.name}</h2>
                    <p className="soft">
                      {fact.kind}
                      {fact.level ? `, ${fact.level}` : fact.levelNotShown ? ", level not shown" : ", level not set"} · {fact.proofMeans}
                    </p>
                    {fact.saidByGigradar && <p className="soft">GigRadar says you confirmed this</p>}
                  </div>
                  {done === "yes" && (
                    <p className="mo-appear">
                      <Mark tone="ok" /> Yes. It is on your record now.{" "}
                      <a className="mo-link" href={openHref(fact.link)}>
                        See it on the record
                      </a>
                    </p>
                  )}
                  {done === "no" && (
                    <p className="mo-appear">
                      <Mark tone="no" /> No. It is off your record and will not come back.
                    </p>
                  )}
                  {factFailed?.link === fact.link && (
                    <p role="alert" className="mo-appear">
                      {factFailed.message}
                    </p>
                  )}
                  <div className="ask-buttons">
                    {!mirror && !done && (
                      <>
                        <button type="button" className="btn btn-yes mo-press" data-first disabled={busy} aria-keyshortcuts="y" onClick={() => decideFact(fact, "yes")}>
                          <Said word="Yes" of={fact.name} /> <Key k="y" />
                        </button>
                        <button type="button" className="btn mo-press" disabled={busy} aria-keyshortcuts="n" onClick={() => decideFact(fact, "no")}>
                          <Said word="No" of={fact.name} /> <Key k="n" />
                        </button>
                      </>
                    )}
                    {done !== "no" && (
                      <button type="button" className="btn mo-press" aria-label={`Where it comes from, ${fact.name}`} onClick={(e) => onOpen(fact.link, e.currentTarget)}>
                        Where it comes from
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
              </ul>
            </>
          )}
          {moreError && <p role="alert">{moreError}</p>}
          {(loaded.facts.next || loaded.suggestions.next) && <button type="button" className="btn" disabled={loadingMore} onClick={showMore}>{loadingMore ? "Loading…" : "Show more"}</button>}
          <FromWebsite onSessionEnded={onSessionEnded} />
            </div>
          )}
        </div>
      )}
      {open && <SourcePanel link={open} mirror={mirror} onPapers={papersChanged} onClose={close} onSessionEnded={onSessionEnded} />}
    </>
  );
}

/**
 * Where a suggestion or a side comes from: a twin link, a document included, opens in the source panel; an address is shown as it is.
 * A document says its name and line, and that name is what opens it.
 * `of` names what it is the source of, for the button's accessible name.
 */
function Source({ from, name, of, onOpen }: { from: string | null; name: string | null; of: string; onOpen: Opener }) {
  if (!from) return null;
  if (OPENS.test(from) && name)
    return (
      <p className="soft source-body">
        From{" "}
        <button type="button" className="text-button mo-press" aria-label={`${name}, where ${of} comes from`} onClick={(e) => onOpen(from, e.currentTarget)}>
          {name}
        </button>
      </p>
    );
  if (OPENS.test(from))
    return (
      <button type="button" className="btn mo-press" aria-label={`Where it comes from, ${of}`} onClick={(e) => onOpen(from, e.currentTarget)}>
        Where it comes from
      </button>
    );
  return (
    <p className="soft source-body">
      From {from}
    </p>
  );
}

/** The words a suggestion was read from, beside it. */
function Words({ row, of, onOpen }: { row: WaitingRow; of: string; onOpen: Opener }) {
  return (
    <div className="ask-words">
      {row.sources?.length ? row.sources.map((source, index) => (
        <div key={`${source.source}:${index}`}>
          {source.held ? <p className="soft">{heldSays(source.held)}</p> : <>
            {source.change?.do === "fact" && <p>{source.change.name}: {source.change.from ?? "unknown"} to {source.change.to ?? "unknown"}{source.change.summary ? ` · ${source.change.summary}` : ""}</p>}
            {source.passage && <blockquote>“{source.passage}”{source.place && <small className="soft"> {source.place}</small>}</blockquote>}
            <Source from={source.source} name={source.sourceName} of={of} onOpen={onOpen} />
          </>}
        </div>
      )) : <>
      {row.passage && (
        <blockquote>
          “{row.passage}”{row.place && <small className="soft"> {row.place}</small>}
        </blockquote>
      )}
      <Source from={row.from} name={row.fromName} of={of} onOpen={onOpen} />
      </>}
    </div>
  );
}

/** Two sources that disagree, side by side. The owner picks the one that is right; the other still opens. */
function Dispute({ row, name, onOpen, onPick, busy }: { row: WaitingRow; name: string; onOpen: Opener; onPick: ((side: AgainstRow | null) => void) | null; busy: boolean }) {
  const says = (stance: "affirms" | "denies") => (stance === "denies" ? "Says no" : "Says yes");
  const mine = row.change?.do === "evidence" && row.change.stance === "denies" ? "denies" : "affirms";
  return (
    <div className="dispute" role="group" aria-label={`Two sources disagree: ${name}`}>
      <p className="soft">Two sources disagree. {onPick ? "Pick the one that is right; the other still opens." : "The other still opens."}</p>
      <div className="dispute-sides">
        <section className="dispute-side">
          <h3>{says(mine)}: this suggestion</h3>
          <Words row={row} of={`${name}, this suggestion`} onOpen={onOpen} />
          {onPick && (
            <button type="button" className="btn btn-yes mo-press" data-first disabled={busy} aria-label={`This one is right: ${says(mine).toLowerCase()}, this suggestion, ${name}`} onClick={() => onPick(null)}>
              This one is right
            </button>
          )}
        </section>
        {row.against.map((side) => {
          const which = `${says(side.stance).toLowerCase()}, ${side.suggestion !== null ? "another suggestion" : "on file"}`;
          return (
          <section key={side.link} className="dispute-side">
            <h3>
              {says(side.stance)}: {side.suggestion !== null ? "another suggestion" : "on file"}
            </h3>
            {side.held ? (
              <p>
                <Mark tone="held" /> {heldSays(side.held)}
              </p>
            ) : (
              side.says && <blockquote>“{side.says}”</blockquote>
            )}
            <Source from={side.suggestion !== null ? side.source : side.link} name={side.suggestion !== null ? side.sourceName : null} of={`${name}, ${which}`} onOpen={onOpen} />
            {onPick && (
              <button type="button" className="btn mo-press" disabled={busy} aria-label={`This one is right: ${which}, ${name}`} onClick={() => onPick(side)}>
                This one is right
              </button>
            )}
          </section>
          );
        })}
      </div>
    </div>
  );
}

/** The owner's own wording, then the yes. */
const EMPLOYED = new Set(["role", "project", "outcome"]);
/** Whether two asks are about the same thing as far as they say: a denial names no employer and no start. */
function sameAsk(a: Change | null | undefined, b: Change | null | undefined): boolean {
  if (a?.do !== "fact" || b?.do !== "fact") return true;
  return (a.employer ?? null) === (b.employer ?? null) && (a.kind !== "role" || (a.from ?? null) === (b.from ?? null));
}

function ChangeForm({ change, off, existing, busy, onSave, onCancel }: { change: Change; /** The twin is a copy now: what was typed stays. */ off: boolean; existing?: WaitingRow["existing"]; busy: boolean; onSave: (change: Change) => void; onCancel: () => void }) {
  const [name, setName] = useState(existing?.name ?? change.name);
  const [level, setLevel] = useState<Level>(change.do === "level" || change.do === "test" ? change.level : "intermediate");
  const [summary, setSummary] = useState(existing ? existing.summary ?? "" : change.do === "fact" ? (change.summary ?? "") : "");
  const [from, setFrom] = useState(existing ? existing.from ?? "" : change.do === "fact" ? change.from ?? "" : "");
  const [to, setTo] = useState(existing ? existing.to ?? "" : change.do === "fact" ? change.to ?? "" : "");
  const [employer, setEmployer] = useState(existing?.employer ?? (change.do === "fact" ? change.employer ?? "" : ""));
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const named = name.trim();
    if (!named) return;
    if (change.do === "level" || change.do === "test") return onSave({ ...change, name: named, level });
    if (change.do === "fact") {
      const { summary: _old, from: _from, to: _to, employer: _employer, ...rest } = change;
      return onSave({ ...rest, name: named, ...(employer.trim() ? { employer: employer.trim() } : existing?.employer || change.employer ? { employer: null } : {}), ...(from.trim() ? { from: from.trim() } : {}), ...(to.trim() ? { to: to.trim() } : {}), ...(summary.trim() ? { summary: summary.trim() } : {}) });
    }
    onSave({ ...change, name: named });
  };
  return (
    <form className="ask-change mo-appear" aria-label="Change it first" onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      <label>
        Name
        <input ref={first} value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
      </label>
      {(change.do === "level" || change.do === "test") && (
        <label>
          Level
          <select value={level} onChange={(e) => setLevel(e.target.value as Level)}>
            {LEVELS.map((one) => (
              <option key={one} value={one}>
                {one}
              </option>
            ))}
          </select>
        </label>
      )}
      {change.do === "fact" && (
        <label>
          In a line
          <input value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={4000} />
        </label>
      )}
      {change.do === "fact" && EMPLOYED.has(change.kind) && (
        <label>
          Employer
          <input value={employer} onChange={(e) => setEmployer(e.target.value)} maxLength={200} />
        </label>
      )}
      {change.do === "fact" && <>
        <label>From<input value={from} onChange={e => setFrom(e.target.value)} placeholder="YYYY, YYYY-MM or YYYY-MM-DD" /></label>
        <label>To<input value={to} onChange={e => setTo(e.target.value)} placeholder="YYYY, YYYY-MM or YYYY-MM-DD" /></label>
      </>}
      <div className="ask-buttons">
        <button type="submit" className="btn btn-yes mo-press" disabled={off || busy || !name.trim()} aria-describedby={off ? "change-off" : undefined}>
          Yes, as changed
        </button>
        <button type="button" className="btn mo-press" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <SwitchedOff id="change-off" off={off} />
    </form>
  );
}
