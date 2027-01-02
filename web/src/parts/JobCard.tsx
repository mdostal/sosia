// Job card on Waiting (rt-18, Briefs E & F): composes Page + ticks + inline Question.
// Single-source undisputed lines start ticked with "one source so far" (D64).
// Disputed lines carry NO tick and show Question inline.
// One Yes button per card; NEVER sends unticked lines as no; batches > 100 lines ends-first.
import { Fragment, useEffect, useId, useMemo, useRef, useState, type Ref } from "react";

import {
  ApiError,
  send,
  type CareerCard,
  type CareerLine,
  type LineAnswer,
  type LineKind,
  type LineResult,
  type Place,
  type Question as QuestionData,
} from "../api.ts";
import {
  batchProgressWords,
  batchStoppedWords,
  CARD_WORDS,
  cardHead,
  certificateChoiceWords,
  formatLineDates,
  goOnLabel,
  isContext,
  moreLinesWait,
  notShownWords,
  partialSavedWords,
  savedReceiptHeading,
  SECTION_LABEL,
  showAllLines,
  showFirstLines,
  showNextLines,
  sourceCount,
  tickSummaryWords,
  undoFailedWords,
  untickedWaitingWords,
  yesButtonLabel,
} from "./card-words.ts";
import { Shape } from "./Marks.tsx";
import { Page, type PageGroup, type PageLine, type PageSource } from "./Page.tsx";
import { openHref } from "../route.ts";
import { Question, QuestionReceipt, type QuestionSavedPhase } from "./Question.tsx";

export type CardChangeReason = "card-next" | "card-saved" | "card-undone" | "question" | "partial-save";

export interface JobCardProps {
  card: CareerCard;
  headingLevel?: 2 | 3;
  headingRef?: Ref<HTMLHeadingElement>;
  fromTimeline?: boolean;
  mirror?: boolean;
  onOpenSource?: (link: string, opener: HTMLElement) => void;
  onCardChanged?: (card: CareerCard, reason?: CardChangeReason) => void | Promise<void>;
  onSessionEnded?: () => void;
  storagePrefix?: string;
}

const MAX_BATCH = 100;
const KIND_ORDER: readonly LineKind[] = ["employer", "role", "project", "outcome", "client", "certification", "tie"];
const DEFAULT_STORAGE_PREFIX = "sosia-card-ticks:";

/** A long card is folded after this many lines; one that hides only a line or two is shown whole. */
const FIRST_LINES = 10;
const FOLD_FROM = 13;

/** What tells one paper from another where the server did not number them: its address without the place in it. */
const paperKey = (place: Place): string => (place.paper !== undefined ? `#${place.paper}` : place.link.replace(/[#?].*$/, ""));
/** "harbour-cv.txt, line 12" is the paper harbour-cv.txt. */
const paperName = (name: string | null): string | null => name?.replace(/, (?:line|slide) \d+$/, "") ?? null;

/** The lines in the order the card shows them: by kind, and a tie right under the line it belongs to. */
function inOrder(lines: readonly CareerLine[]): CareerLine[] {
  const there = new Set(lines.map((line) => line.key));
  const isUnder = (line: CareerLine): boolean => line.kind === "tie" && line.under !== undefined && there.has(line.under);
  return KIND_ORDER.flatMap((kind) => lines.filter((line) => line.kind === kind && !isUnder(line))).flatMap((line) => [line, ...lines.filter((kid) => isUnder(kid) && kid.under === line.key)]);
}

/**
 * The lines a folded card shows: the first ten that wait, and every line one of them stands under or needs. So a yes to
 * what is shown never rests on a line the owner has not seen.
 */
export function firstLines(lines: readonly CareerLine[], more: ReadonlySet<string> = new Set()): ReadonlySet<string> {
  const byKey = new Map(lines.map((line) => [line.key, line]));
  const shown = new Set<string>();
  let waiting = 0;
  const show = (line: CareerLine | undefined): void => {
    if (!line || shown.has(line.key)) return;
    shown.add(line.key);
    if (!isContext(line)) waiting += 1;
    for (const key of [...(line.under ? [line.under] : []), ...(line.needs ?? [])]) show(byKey.get(key));
  };
  for (const line of inOrder(lines)) if (waiting < FIRST_LINES && !isContext(line)) show(line);
  for (const key of more) show(byKey.get(key));
  return shown;
}

function isTickable(line: CareerLine): boolean {
  // Confirmed context lines with no waiting ids and lines with an open question have no tick.
  if (line.ids.length === 0 && line.fact?.confirmed) return false;
  if (line.question || (line.questions && line.questions.length > 0)) return false;
  return true;
}

function defaultTick(line: CareerLine): boolean {
  // D64: undisputed lines (including single-source!) start ticked; disputed/against/unplaced do not.
  return isTickable(line) && line.ticked;
}

function cardStorageKey(card: CareerCard, prefix: string): string {
  return `${prefix}${card.of}:${card.seen[0] ?? card.employer}`;
}

function readSavedTicks(storageKey: string): Record<string, boolean> | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, boolean>;
  } catch {
    return null;
  }
}

function writeSavedTicks(storageKey: string, map: Record<string, boolean>): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
}

function clearSavedTicks(storageKey: string): void {
  try {
    localStorage.removeItem(storageKey);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Splits ticked lines into batches of at most MAX_BATCH (100), ends first (`employer`..`certification` before `tie`),
 * ensuring every line in a tie's `needs` appears in an earlier or the same batch.
 */
export function buildSaveBatches(lines: readonly CareerLine[], tickedKeys: ReadonlySet<string>): CareerLine[][] {
  const chosen = lines
    .filter((l) => tickedKeys.has(l.key))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  if (chosen.length <= MAX_BATCH) return chosen.length ? [chosen] : [];

  const batches: CareerLine[][] = [];
  const placed = new Set<string>();
  const pending = [...chosen];

  while (pending.length > 0) {
    const batch: CareerLine[] = [];
    const batchKeys = new Set<string>();
    let i = 0;
    while (i < pending.length && batch.length < MAX_BATCH) {
      const line = pending[i]!;
      const unmetNeeds = (line.needs ?? []).filter((need) => tickedKeys.has(need) && !placed.has(need) && !batchKeys.has(need));
      if (unmetNeeds.length === 0) {
        batch.push(line);
        batchKeys.add(line.key);
        pending.splice(i, 1);
      } else {
        i++;
      }
    }
    // Safety fallback if cyclic/unresolved needs: take up to MAX_BATCH from front.
    if (batch.length === 0) {
      batch.push(...pending.splice(0, MAX_BATCH));
    }
    for (const l of batch) placed.add(l.key);
    batches.push(batch);
  }
  return batches;
}

interface StoredQuestionReceipt {
  questionId: string;
  question: QuestionData;
  lineKey: string;
  lineName: string;
  lineKind: LineKind;
  lineIds: number[];
  lineFactId: number | null;
  saved: QuestionSavedPhase;
}

interface ChangedLineInfo {
  name: string;
  message: string;
}

type SavePhase =
  | { state: "idle" }
  | { state: "saving"; saved: number; total: number }
  | {
      state: "stopped";
      saved: number;
      total: number;
      remaining: CareerLine[];
      takeBack: number[];
      savedKeys: string[];
      message: string;
    }
  | { state: "partial"; savedCount: number; takeBack: number[] }
  | { state: "saved"; savedCount: number; untickedCount: number; unseenCount: number; takeBack: number[] }
  | {
      state: "undo-error";
      remainingTakeBack: number[];
      undoneCount: number;
      totalCount: number;
      returnTo: "saved" | "partial";
      savedCount: number;
      untickedCount: number;
      unseenCount: number;
      message: string;
    }
  | { state: "error"; message: string };

/** `picked`: undefined while the line is ticked and nothing is chosen, null when it is left waiting. */
function WhichCertificate({ line, picked, readOnly, busy, onPick }: { line: CareerLine; picked: number | "new" | null | undefined; readOnly: boolean; busy: boolean; onPick: (which: number | "new" | null) => void }) {
  const name = useId(), choices = line.which ?? [], words = certificateChoiceWords(choices, line.name);
  const radio = (which: number | "new" | null, label: string, link?: string) => (
    <div key={String(which)} className="jc-which-one">
      <label>
        {!readOnly && <input type="radio" name={name} checked={picked === which} disabled={busy} onChange={() => onPick(which)} />}
        <span>{label}</span>
      </label>
      {link && (
        <a className="lk" href={openHref(link)} aria-label={`${CARD_WORDS.lookAtIt}: ${label}`}>
          {CARD_WORDS.lookAtIt}
        </a>
      )}
    </div>
  );
  return (
    <fieldset className="jc-which">
      <legend>{CARD_WORDS.whichCertificate}</legend>
      <p className="soft">{choices.length > 1 ? CARD_WORDS.whichCertificateWhy : CARD_WORDS.oneCertificateWhy}</p>
      {choices.map((one, at) => radio(one.id, words[at]!, one.link))}
      {!readOnly && radio("new", CARD_WORDS.anotherCertificate)}
      {!readOnly && radio(null, CARD_WORDS.leaveWaiting)}
    </fieldset>
  );
}

export function JobCard({
  card,
  headingLevel = 2,
  headingRef,
  fromTimeline = false,
  mirror = false,
  onOpenSource,
  onCardChanged,
  onSessionEnded,
  storagePrefix = DEFAULT_STORAGE_PREFIX,
}: JobCardProps) {
  const uid = useId();
  const sKey = cardStorageKey(card, storagePrefix);
  const localHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const receiptHeadingRef = useRef<HTMLHeadingElement>(null);

  const assignHeadingRef = (el: HTMLHeadingElement | null) => {
    localHeadingRef.current = el;
    if (typeof headingRef === "function") headingRef(el);
    else if (headingRef && "current" in headingRef) {
      (headingRef as { current: HTMLHeadingElement | null }).current = el;
    }
  };

  // Initialize ticks from defaults + any persisted half-done overrides in localStorage.
  const [{ ticks, restored }, setTickState] = useState<{ ticks: Record<string, boolean>; restored: boolean }>(() => {
    const saved = mirror ? null : readSavedTicks(sKey);
    const map: Record<string, boolean> = {};
    let hadDiff = false;
    for (const line of card.lines) {
      if (!isTickable(line)) continue;
      const def = defaultTick(line);
      if (saved && Object.prototype.hasOwnProperty.call(saved, line.key)) {
        const val = Boolean(saved[line.key]);
        map[line.key] = val;
        if (val !== def) hadDiff = true;
      } else {
        map[line.key] = def;
      }
    }
    return { ticks: map, restored: hadDiff };
  });

  // Remember which dependents were ticked before a parent/needed end was unticked, so re-ticking restores them.
  const [stashedChildren, setStashedChildren] = useState<Record<string, Record<string, boolean>>>({});
  /** For a line that could be one of several certificates on file: which one it is. */
  const [picks, setPicks] = useState<Record<string, number | "new">>({});
  const [savedKeys, setSavedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [changedLines, setChangedLines] = useState<Record<string, ChangedLineInfo>>({});
  const [phase, setPhase] = useState<SavePhase>({ state: "idle" });
  const [undoneNote, setUndoneNote] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [goingOn, setGoingOn] = useState(false);
  const [questionReceipts, setQuestionReceipts] = useState<StoredQuestionReceipt[]>([]);
  const [undoneQuestionIds, setUndoneQuestionIds] = useState<ReadonlySet<string>>(() => new Set());

  // Sync if card.lines changes (e.g., after a question is answered and parent reloads card).
  useEffect(() => {
    setTickState((prev) => {
      const next: Record<string, boolean> = {};
      for (const line of card.lines) {
        if (!isTickable(line)) continue;
        next[line.key] = Object.prototype.hasOwnProperty.call(prev.ticks, line.key) ? prev.ticks[line.key]! : defaultTick(line);
      }
      return { ticks: next, restored: prev.restored };
    });
  }, [card.lines]);

  // Move focus cleanly to the receipt heading after Yes saves the card,
  // or back to the card heading right after Undo restores it.
  useEffect(() => {
    if (phase.state === "saved") {
      receiptHeadingRef.current?.focus();
    } else if (phase.state === "idle" && undoneNote) {
      localHeadingRef.current?.focus();
    }
  }, [phase.state, undoneNote]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, CareerLine[]>();
    for (const line of card.lines) {
      if (!line.under) continue;
      const list = map.get(line.under);
      if (list) list.push(line);
      else map.set(line.under, [line]);
    }
    return map;
  }, [card.lines]);

  /** Dependents keyed by both `under` AND every `needs` entry (for transitive untick/re-tick cascades). */
  const dependentsByKey = useMemo(() => {
    const map = new Map<string, CareerLine[]>();
    const add = (parentKey: string, dep: CareerLine) => {
      const list = map.get(parentKey);
      if (!list) map.set(parentKey, [dep]);
      else if (!list.some((existing) => existing.key === dep.key)) list.push(dep);
    };
    for (const line of card.lines) {
      if (line.under) add(line.under, line);
      if (line.needs) {
        for (const need of line.needs) add(need, line);
      }
    }
    return map;
  }, [card.lines]);

  const lineByKey = useMemo(() => new Map(card.lines.map((l) => [l.key, l])), [card.lines]);

  const persistTicks = (next: Record<string, boolean>) => {
    if (mirror) return;
    writeSavedTicks(sKey, next);
  };

  /** Collects all tickable, unsaved lines that transitively depend on `rootKey` via `under` or `needs` (BFS order). */
  const collectTransitiveDependents = (rootKey: string): CareerLine[] => {
    const visited = new Set<string>([rootKey]);
    const queue = [rootKey];
    const result: CareerLine[] = [];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const dep of dependentsByKey.get(cur) ?? []) {
        if (visited.has(dep.key)) continue;
        visited.add(dep.key);
        if (isTickable(dep) && !savedKeys.has(dep.key)) {
          result.push(dep);
        }
        queue.push(dep.key);
      }
    }
    return result;
  };

  /** Collects all dependency keys (`under` and `needs`) transitively required by `line`. */
  const collectTransitiveDependencies = (line: CareerLine): string[] => {
    const visited = new Set<string>([line.key]);
    const queue: CareerLine[] = [line];
    const deps: string[] = [];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const parents = [...(cur.under ? [cur.under] : []), ...(cur.needs ?? [])];
      for (const pKey of parents) {
        if (visited.has(pKey)) continue;
        visited.add(pKey);
        deps.push(pKey);
        const parentLine = lineByKey.get(pKey);
        if (parentLine) queue.push(parentLine);
      }
    }
    return deps;
  };

  const allDependenciesTicked = (dep: CareerLine, map: Record<string, boolean>): boolean => {
    if (dep.under && Object.prototype.hasOwnProperty.call(map, dep.under) && !map[dep.under]) return false;
    if (dep.needs) {
      for (const need of dep.needs) {
        if (Object.prototype.hasOwnProperty.call(map, need) && !map[need]) return false;
      }
    }
    return true;
  };

  // StrictMode-safe: compute next tick & stash state outside state updaters, then apply cleanly.
  const toggleLine = (line: CareerLine) => {
    if (mirror || !isTickable(line) || savedKeys.has(line.key)) return;
    setUndoneNote(false);

    const next: Record<string, boolean> = { ...ticks };
    const willTick = !ticks[line.key];
    next[line.key] = willTick;

    let nextStashed: Record<string, Record<string, boolean>> | null = null;
    const dependents = collectTransitiveDependents(line.key);

    if (!willTick && dependents.length > 0) {
      // Unticking a parent or needed end transitively unticks every dependent line and stashes their prior state.
      const stash: Record<string, boolean> = {};
      for (const dep of dependents) {
        stash[dep.key] = Boolean(ticks[dep.key]);
        next[dep.key] = false;
      }
      nextStashed = { ...stashedChildren, [line.key]: stash };
    } else if (willTick) {
      // Ticking a child/dependent transitively re-ticks every parent (`under`) and required end (`needs`).
      for (const depKey of collectTransitiveDependencies(line)) {
        if (Object.prototype.hasOwnProperty.call(next, depKey)) {
          next[depKey] = true;
        }
      }
      // Re-ticking a parent/needed end restores stashed dependents whose other dependencies are also ticked.
      if (dependents.length > 0) {
        const stash = stashedChildren[line.key];
        for (const dep of dependents) {
          const want = stash ? Boolean(stash[dep.key]) : defaultTick(dep);
          if (want && allDependenciesTicked(dep, next)) {
            next[dep.key] = true;
          }
        }
      }
    }

    setTickState({ ticks: next, restored: false });
    if (nextStashed) setStashedChildren(nextStashed);
    persistTicks(next);
  };

  const pick = (line: CareerLine, which: number | "new" | null) => {
    const { [line.key]: _, ...rest } = picks;
    setPicks(which === null ? rest : { ...rest, [line.key]: which });
    setChangedLines(({ [line.key]: _gone, ...others }) => others);
    if (Boolean(ticks[line.key]) !== (which !== null)) toggleLine(line);
  };

  // Match persisted question receipts (whose original question disappeared after live card refresh)
  // either to their refreshed line or to the card-level unmatched receipts list.
  const { receiptByLineKey, unmatchedReceipts } = useMemo(() => {
    const byLine = new Map<string, StoredQuestionReceipt[]>();
    const unmatched: StoredQuestionReceipt[] = [];
    const openQuestionIds = new Set<string>();
    for (const line of card.lines) {
      for (const q of line.questions ?? []) openQuestionIds.add(q.question);
    }

    for (const receipt of questionReceipts) {
      // If the Question component itself is still mounted for this question (e.g. standalone card without parent refresh),
      // let Question render its own receipt so we never duplicate it.
      if (openQuestionIds.has(receipt.questionId)) continue;

      const matched =
        card.lines.find(
          (l) => l.kind === receipt.lineKind && receipt.lineIds.length > 0 && l.ids.some((id) => receipt.lineIds.includes(id)),
        ) ??
        card.lines.find((l) => l.kind === receipt.lineKind && receipt.lineFactId !== null && l.fact?.id === receipt.lineFactId) ??
        card.lines.find((l) => l.key === receipt.lineKey);

      if (matched) {
        const list = byLine.get(matched.key);
        if (list) list.push(receipt);
        else byLine.set(matched.key, [receipt]);
      } else {
        unmatched.push(receipt);
      }
    }
    return { receiptByLineKey: byLine, unmatchedReceipts: unmatched };
  }, [card.lines, questionReceipts]);

  // A long card stands folded, and its yes is for the lines on the screen (`shownKeys`) and no others.
  const [showAll, setShowAll] = useState(false);
  const folds = card.lines.length >= FOLD_FROM;
  const shownKeys = useMemo<ReadonlySet<string>>(
    () => (folds && !showAll ? firstLines(card.lines, new Set([...Object.keys(changedLines), ...receiptByLineKey.keys()])) : new Set(card.lines.map((l) => l.key))),
    [card.lines, folds, showAll, changedLines, receiptByLineKey],
  );
  const toggleAll = () => {
    const before = shownKeys;
    setShowAll(!showAll);
    // The focus goes to the first line that came, or stays on the button.
    const first = showAll ? undefined : inOrder(card.lines).find((l) => !before.has(l.key));
    if (first) setTimeout(() => localHeadingRef.current?.closest(".jc-card")?.querySelector<HTMLElement>(`[data-line-focus="${first.key}"]`)?.focus(), 0);
  };

  // Every paper once, numbered 1..N in the order the lines name them, with all its words on this card.
  const { pageSources, pageGroups } = useMemo(() => {
    const papers = new Map<string, { n: number; said: Map<string, Place> }>();
    const refFor = (p: Place): number => {
      const key = paperKey(p);
      let paper = papers.get(key);
      if (!paper) papers.set(key, (paper = { n: papers.size + 1, said: new Map() }));
      const words = `${p.link}|${p.passage}|${p.against ? 1 : 0}`;
      if (!paper.said.has(words)) paper.said.set(words, p);
      return paper.n;
    };
    for (const line of inOrder(card.lines)) line.places.forEach(refFor);
    const srcList = [...papers.values()].map(({ n, said }): PageSource => {
      const all = [...said.values()], first = all[0]!;
      // Close versions of one paper count as one source; the others are said beside it.
      const files = new Map(all.map((p) => [p.link.replace(/[#?].*$/, ""), p]));
      files.delete(first.link.replace(/[#?].*$/, ""));
      return { n, link: first.link, name: paperName(first.name), passage: first.passage, against: all.every((p) => p.against), said: all, ...(files.size ? { also: [...files.values()] } : {}) };
    });

    const byKind = new Map<LineKind, CareerLine[]>();
    for (const line of card.lines) {
      if (line.kind === "tie" && line.under && lineByKey.has(line.under)) continue; // rendered right under its parent!
      const list = byKind.get(line.kind);
      if (list) list.push(line);
      else byKind.set(line.kind, [line]);
    }

    const toPageLine = (line: CareerLine): PageLine => {
      const said: Record<number, Place[]> = {};
      for (const p of line.places) (said[refFor(p)] ??= []).push(p);
      const refs = Object.keys(said).map(Number);
      const hasDateQuestion = Boolean(line.questions?.some((q) => q.kind === "dates"));
      const dates = hasDateQuestion ? null : formatLineDates(line.from, line.to);
      const year = line.from[0]?.at.slice(0, 4) ?? line.to[0]?.at.slice(0, 4) ?? null;
      const disputed = Boolean(line.question || (line.questions && line.questions.length > 0));
      const parentUnticked = Boolean(
        (line.under && lineByKey.has(line.under) && isTickable(lineByKey.get(line.under)!) && !ticks[line.under]) ||
          line.needs?.some((need) => lineByKey.has(need) && isTickable(lineByKey.get(need)!) && !ticks[need]),
      );
      const selfUnticked = isTickable(line) && !ticks[line.key];

      let note: string | null = null;
      if (savedKeys.has(line.key)) {
        note = "saved";
      } else if (selfUnticked && (dependentsByKey.get(line.key)?.length ?? 0) > 0) {
        note = CARD_WORDS.leftOutWithUnder;
      } else if (!disputed && line.sources === 1 && !line.against && !line.unplaced) {
        note = CARD_WORDS.oneSourceSoFar;
      } else if (!disputed && line.against) {
        note = CARD_WORDS.disputedNote;
      } else if (!disputed && line.unplaced) {
        note = CARD_WORDS.unplacedNote;
      }

      return {
        key: line.key,
        kind: line.kind,
        // The card is called by this name already.
        name: line.kind === "employer" && line.name === card.employer ? CARD_WORDS.thisEmployer : line.name,
        dates,
        note,
        refs,
        said,
        under: line.under,
        year,
        disputed,
        dimmed: !mirror && (selfUnticked || parentUnticked) && !savedKeys.has(line.key),
        changed: Boolean(changedLines[line.key]),
      };
    };

    const groups: PageGroup[] = [];
    for (const kind of KIND_ORDER) {
      const items = byKind.get(kind);
      if (!items || items.length === 0) continue;
      const flat: PageLine[] = [];
      for (const line of items) {
        flat.push(toPageLine(line));
        const kids = childrenByParent.get(line.key);
        if (kids) {
          for (const kid of kids) flat.push(toPageLine(kid));
        }
      }
      const shown = flat.filter((line) => shownKeys.has(line.key));
      if (shown.length) groups.push({ id: kind, label: SECTION_LABEL[kind], lines: shown });
    }
    return { pageSources: srcList, pageGroups: groups };
  }, [card.lines, card.employer, childrenByParent, dependentsByKey, lineByKey, ticks, savedKeys, changedLines, mirror, shownKeys]);

  // The yes takes its lines from here: only what is on the screen.
  const tickableLines = useMemo(() => card.lines.filter((l) => shownKeys.has(l.key) && isTickable(l) && !savedKeys.has(l.key)), [card.lines, shownKeys, savedKeys]);
  const unseenCount = card.lines.filter((l) => !shownKeys.has(l.key) && !isContext(l)).length;
  const tickedLines = useMemo(() => tickableLines.filter((l) => ticks[l.key]), [tickableLines, ticks]);
  const untickedCount = tickableLines.length - tickedLines.length;

  const runSave = async (toSave: CareerLine[], prevSavedKeys: string[] = [], prevTakeBack: number[] = [], grandTotal?: number) => {
    if (mirror || toSave.length === 0) return;
    const total = grandTotal ?? toSave.length + prevSavedKeys.length;
    const tickedSet = new Set(toSave.map((l) => l.key));
    const batches = buildSaveBatches(toSave, tickedSet);
    const doneKeys = new Set<string>(prevSavedKeys);
    const allTakeBack = [...prevTakeBack];
    const nextChanged: Record<string, ChangedLineInfo> = {};

    setUndoneNote(false);
    setPhase({ state: "saving", saved: doneKeys.size, total });

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      const batch = batches[bIdx]!;
      // NEVER send unticked lines as yes: false; ONLY send ticked lines with yes: true!
      const payload: { lines: LineAnswer[] } = {
        lines: batch.map((l) => ({ key: l.key, yes: true, ...(l.which && picks[l.key] !== undefined ? { target: picks[l.key]! } : {}) })),
      };
      try {
        const reply = await send<{ lines: LineResult[] }>("POST", "/api/career-cards", payload);
        for (const r of reply.lines) {
          if (r.state === "saved") {
            doneKeys.add(r.key);
            if (r.takeBack?.length) allTakeBack.unshift(...r.takeBack);
          } else if (r.state === "changed") {
            nextChanged[r.key] = { name: lineByKey.get(r.key)?.name ?? "Line", message: CARD_WORDS.lineIsNew };
          } else if (r.state === "conflict") {
            nextChanged[r.key] = { name: lineByKey.get(r.key)?.name ?? "Line", message: r.message ?? CARD_WORDS.lineIsNew };
          }
        }
        setSavedKeys(new Set(doneKeys));
        setPhase({ state: "saving", saved: doneKeys.size, total });
      } catch (error) {
        if (error instanceof ApiError && error.code === "session_ended") {
          onSessionEnded?.();
          return;
        }
        // Handle 409 partial save (some lines saved, some changed/conflict).
        const body = error instanceof ApiError ? (error.body as { lines?: LineResult[] } | undefined) : undefined;
        if (error instanceof ApiError && error.status === 409 && Array.isArray(body?.lines)) {
          for (const r of body.lines) {
            if (r.state === "saved") {
              doneKeys.add(r.key);
              if (r.takeBack?.length) allTakeBack.unshift(...r.takeBack);
            } else if (r.state === "changed") {
              nextChanged[r.key] = { name: lineByKey.get(r.key)?.name ?? "Line", message: CARD_WORDS.lineIsNew };
            } else if (r.state === "conflict") {
              nextChanged[r.key] = { name: lineByKey.get(r.key)?.name ?? "Line", message: r.message ?? CARD_WORDS.lineIsNew };
            }
          }
          setSavedKeys(new Set(doneKeys));
          setChangedLines((prev) => ({ ...prev, ...nextChanged }));
          // Keep going for remaining batches if any, or finish showing changed lines inline.
          continue;
        }

        // Network or 500 error:
        const remaining = batches.slice(bIdx).flat();
        if (doneKeys.size > 0) {
          setPhase({
            state: "stopped",
            saved: doneKeys.size,
            total,
            remaining,
            takeBack: [...new Set(allTakeBack)],
            savedKeys: [...doneKeys],
            message: batchStoppedWords(doneKeys.size, remaining.length, total),
          });
        } else {
          setPhase({ state: "error", message: CARD_WORDS.couldNotSave });
        }
        return;
      }
    }

    if (Object.keys(nextChanged).length > 0) {
      setChangedLines((prev) => ({ ...prev, ...nextChanged }));
      const uniqueTakeBack = [...new Set(allTakeBack)];
      if (doneKeys.size > 0) {
        setPhase({ state: "partial", savedCount: doneKeys.size, takeBack: uniqueTakeBack });
        onCardChanged?.(card, "partial-save");
      } else {
        setPhase({ state: "idle" });
      }
      return;
    }

    clearSavedTicks(sKey);
    const remainingUnticked = card.lines.filter((l) => shownKeys.has(l.key) && isTickable(l) && !doneKeys.has(l.key)).length;
    setQuestionReceipts([]);
    setPhase({
      state: "saved",
      savedCount: doneKeys.size,
      untickedCount: remainingUnticked,
      unseenCount,
      takeBack: [...new Set(allTakeBack)],
    });
    onCardChanged?.(card, "card-saved");
  };

  /** Runs Undo for the given remaining take-back IDs; on failure moves into a dedicated undo-error phase. */
  const runUndo = async (
    takeBackIds: number[],
    ctx: {
      returnTo: "saved" | "partial";
      savedCount: number;
      untickedCount: number;
      unseenCount?: number;
      totalCount?: number;
      prevUndoneCount?: number;
    },
  ) => {
    if (undoing || takeBackIds.length === 0) return;
    setUndoing(true);
    const total = ctx.totalCount ?? takeBackIds.length;
    let undone = ctx.prevUndoneCount ?? 0;

    try {
      for (let i = 0; i < takeBackIds.length; i++) {
        try {
          await send("POST", "/api/suggestions/take-back", { id: takeBackIds[i]! });
          undone += 1;
        } catch (error) {
          if (error instanceof ApiError && error.code === "session_ended") {
            onSessionEnded?.();
            return;
          }
          const remaining = takeBackIds.slice(i);
          setPhase({
            state: "undo-error",
            remainingTakeBack: remaining,
            undoneCount: undone,
            totalCount: total,
            returnTo: ctx.returnTo,
            savedCount: ctx.savedCount,
            untickedCount: ctx.untickedCount,
            unseenCount: ctx.unseenCount ?? 0,
            message: undoFailedWords(undone, total, remaining.length),
          });
          return;
        }
      }
      setSavedKeys(new Set());
      setChangedLines({});
      setPhase({ state: "idle" });
      setUndoneNote(true);
      onCardChanged?.(card, "card-undone");
    } finally {
      setUndoing(false);
    }
  };

  const recordQuestionReceipt = (line: CareerLine, openQ: QuestionData, saved: QuestionSavedPhase) => {
    setUndoneQuestionIds((prev) => {
      if (!prev.has(openQ.question)) return prev;
      const next = new Set(prev);
      next.delete(openQ.question);
      return next;
    });
    setQuestionReceipts((prev) => [
      ...prev.filter((r) => r.questionId !== openQ.question),
      {
        questionId: openQ.question,
        question: openQ,
        lineKey: line.key,
        lineName: line.name,
        lineKind: line.kind,
        lineIds: [...line.ids],
        lineFactId: line.fact?.id ?? null,
        saved,
      },
    ]);
  };

  const handleQuestionUndone = (q: QuestionData) => {
    setQuestionReceipts((prev) => prev.filter((r) => r.questionId !== q.question));
    setUndoneQuestionIds((prev) => new Set([...prev, q.question]));
    onCardChanged?.(card, "question");
  };

  /** After a yes to the first lines of a folded card: the card is read again, with the next of them. */
  const goOn = async () => {
    setGoingOn(true);
    try {
      await onCardChanged?.(card, "card-next");
      setSavedKeys(new Set());
      setChangedLines({});
      setPhase({ state: "idle" });
      setTimeout(() => localHeadingRef.current?.focus(), 0);
    } finally {
      setGoingOn(false);
    }
  };

  // Saved receipt (and saved-receipt undo-error) replaces the card body.
  if (phase.state === "saved" || (phase.state === "undo-error" && phase.returnTo === "saved")) {
    const ReceiptHeading = `h${headingLevel}` as const;
    return (
      <article className="opened pg jc-card jc-saved" aria-labelledby={`${uid}-rcpt`}>
        <div className="jc-join mo-still" role="status" aria-live="polite">
          <span className="jc-join-mark mo-meet" aria-hidden="true">
            <svg className="jc-tick mo-tick" viewBox="0 0 20 20" width="20" height="20" focusable="false">
              <path pathLength={1} d="M4 10.5l4 4 8-8.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <div className="jc-join-body">
            <ReceiptHeading id={`${uid}-rcpt`} ref={receiptHeadingRef} tabIndex={-1} className="jc-join-h">
              {savedReceiptHeading(phase.savedCount, card.employer)}
            </ReceiptHeading>
            {phase.untickedCount > 0 && <p>{untickedWaitingWords(phase.untickedCount)}</p>}
            {phase.unseenCount > 0 && <p>{moreLinesWait(phase.unseenCount)}</p>}
            <p className="soft">{phase.unseenCount > 0 ? CARD_WORDS.undoUntilNext : CARD_WORDS.undoUntilLeave}</p>
            {phase.state === "saved" && phase.takeBack.length > 0 && (
              <button
                type="button"
                className="btn mo-press"
                disabled={undoing}
                onClick={() =>
                  void runUndo(phase.takeBack, {
                    returnTo: "saved",
                    savedCount: phase.savedCount,
                    untickedCount: phase.untickedCount,
                    unseenCount: phase.unseenCount,
                  })
                }
              >
                {CARD_WORDS.undo}
              </button>
            )}
            {phase.state === "saved" && phase.unseenCount > 0 && onCardChanged && (
              <button type="button" className="btn mo-press" disabled={undoing || goingOn} onClick={() => void goOn()}>
                {goingOn ? "Loading…" : showNextLines(phase.unseenCount)}
              </button>
            )}
          </div>
        </div>
        {phase.state === "undo-error" && (
          <div className="jc-err jc-undo-err" role="alert">
            <p>{phase.message}</p>
            <button
              type="button"
              className="btn mo-press"
              disabled={undoing}
              onClick={() =>
                void runUndo(phase.remainingTakeBack, {
                  returnTo: "saved",
                  savedCount: phase.savedCount,
                  untickedCount: phase.untickedCount,
                  unseenCount: phase.unseenCount,
                  totalCount: phase.totalCount,
                  prevUndoneCount: phase.undoneCount,
                })
              }
            >
              {CARD_WORDS.tryAgain}
            </button>
          </div>
        )}
      </article>
    );
  }

  const head = cardHead(card.lines);
  const sure = [
    head.yes > 0 ? <>You said yes to {head.yes.toLocaleString("en")}</> : null,
    head.waits > 0 ? <><Shape tone="ask" /> {head.waits.toLocaleString("en")} {head.waits === 1 ? "waits" : "wait"} for you</> : null,
    head.oneSource > 0 ? <>{head.oneSource.toLocaleString("en")} with one source so far</> : null,
  ].filter((one) => one !== null);
  const subtitle = (
    <div className="jc-sub">
      {head.about && <p>{head.about}</p>}
      {sure.length > 0 && (
        <p className="soft">
          {sure.map((one, i) => (
            <Fragment key={i}>
              {i > 0 && " · "}
              {one}
            </Fragment>
          ))}
        </p>
      )}
      <p className="soft">
        {sourceCount(pageSources.length)}
        {card.spellings.length > 1 && ` · also written ${card.spellings.slice(1).join(", ")}`}
      </p>
      {card.of === "none" && <p className="soft">{CARD_WORDS.noEmployerNote}</p>}
      {card.of === "giver" && <p className="soft">{CARD_WORDS.giverNote}</p>}
      {restored && !mirror && (
        <p className="jc-quiet mo-appear" role="status">
          {CARD_WORDS.ticksRestored}
        </p>
      )}
      {undoneNote && (
        <p className="jc-quiet mo-appear" role="status" aria-live="polite">
          {CARD_WORDS.undone}
        </p>
      )}
    </div>
  );

  const badge = fromTimeline ? (
    <div className="tl-lead">
      <span>{CARD_WORDS.openedFromTimeline}</span>
      <a className="lk" href="#/timeline">
        {CARD_WORDS.backToTimeline}
      </a>
    </div>
  ) : undefined;

  const isMultiBatch = tickedLines.length > MAX_BATCH || (phase.state === "saving" && phase.total > MAX_BATCH) || phase.state === "stopped";
  const summaryId = `${uid}-sum`;
  const orphanedChanged = Object.entries(changedLines).filter(([k]) => !lineByKey.has(k));

  const footer = !mirror ? (
    <div className="jc-foot">
      {unmatchedReceipts.map((r) => (
        <div key={r.questionId} className="jc-unmatched-receipt">
          <p className="soft">{r.lineName}</p>
          <QuestionReceipt
            question={r.question}
            saved={r.saved}
            readOnly={mirror}
            autoFocusIfLost
            onUndone={handleQuestionUndone}
            onSessionEnded={onSessionEnded}
          />
        </div>
      ))}

      {orphanedChanged.map(([k, info]) => (
        <p key={k} className="jc-changed" role="alert">
          {info.name}: {info.message}
        </p>
      ))}

      {phase.state === "partial" && (
        <div className="jc-join mo-still" role="status" aria-live="polite">
          <span className="jc-join-mark mo-meet" aria-hidden="true">
            <svg className="jc-tick mo-tick" viewBox="0 0 20 20" width="20" height="20" focusable="false">
              <path pathLength={1} d="M4 10.5l4 4 8-8.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <div className="jc-join-body">
            <p className="jc-join-h">{partialSavedWords(phase.savedCount)}</p>
            <p className="soft">{CARD_WORDS.undoUntilLeave}</p>
            {phase.takeBack.length > 0 && (
              <button
                type="button"
                className="btn mo-press"
                disabled={undoing}
                onClick={() =>
                  void runUndo(phase.takeBack, {
                    returnTo: "partial",
                    savedCount: phase.savedCount,
                    untickedCount,
                  })
                }
              >
                {CARD_WORDS.undo}
              </button>
            )}
          </div>
        </div>
      )}

      {phase.state === "undo-error" && phase.returnTo === "partial" && (
        <div className="jc-err jc-undo-err" role="alert">
          <p>{phase.message}</p>
          <button
            type="button"
            className="btn mo-press"
            disabled={undoing}
            onClick={() =>
              void runUndo(phase.remainingTakeBack, {
                returnTo: "partial",
                savedCount: phase.savedCount,
                untickedCount: phase.untickedCount,
                totalCount: phase.totalCount,
                prevUndoneCount: phase.undoneCount,
              })
            }
          >
            {CARD_WORDS.tryAgain}
          </button>
        </div>
      )}

      {phase.state === "saving" && isMultiBatch && (
        <div className="jc-prog" role="status" aria-live="polite">
          <p id={`${uid}-prog`}>{batchProgressWords(phase.saved, phase.total)}</p>
          <progress aria-labelledby={`${uid}-prog`} value={phase.saved} max={phase.total} />
        </div>
      )}

      {phase.state === "stopped" && (
        <div className="jc-err" role="alert">
          <p id={`${uid}-stop`}>{phase.message}</p>
          <progress aria-labelledby={`${uid}-stop`} value={phase.saved} max={phase.total} />
          <button
            type="button"
            className="btn btn-yes mo-press"
            onClick={() => void runSave(phase.remaining, phase.savedKeys, phase.takeBack, phase.total)}
          >
            {goOnLabel(phase.remaining.length)}
          </button>
        </div>
      )}

      {phase.state === "error" && (
        <div className="jc-err" role="alert">
          <p>{phase.message}</p>
          <button type="button" className="btn mo-press" onClick={() => void runSave(tickedLines)}>
            {CARD_WORDS.tryAgain}
          </button>
        </div>
      )}

      {tickableLines.length > 0 && phase.state !== "stopped" && (
        <div className="jc-yes-row">
          <button
            type="button"
            className="btn btn-yes mo-press jc-yes"
            disabled={tickedLines.length === 0 || phase.state === "saving"}
            aria-disabled={tickedLines.length === 0 || phase.state === "saving" ? "true" : undefined}
            aria-describedby={summaryId}
            onClick={() =>
              void runSave(
                tickedLines,
                phase.state === "partial" ? [...savedKeys] : [],
                phase.state === "partial" ? phase.takeBack : [],
              )
            }
          >
            {phase.state === "saving" ? "Saving…" : yesButtonLabel(tickedLines.length)}
          </button>
          <p id={summaryId} className="soft jc-sum" aria-live="polite">
            {tickSummaryWords(tickedLines.length, tickableLines.length)}
            {unseenCount > 0 && ` ${notShownWords(unseenCount)}`}
          </p>
        </div>
      )}
    </div>
  ) : undefined;

  return (
    <Page
      id={`card-${uid}`}
      title={card.employer}
      headingLevel={headingLevel}
      headingRef={assignHeadingRef}
      badge={badge}
      subtitle={subtitle}
      groups={pageGroups}
      sources={pageSources}
      onOpenSource={onOpenSource}
      className="jc-card"
      afterLines={
        folds ? (
          <button type="button" className="lk mo-press jc-all" aria-expanded={showAll} onClick={toggleAll}>
            {showAll ? showFirstLines(FIRST_LINES) : showAllLines(card.lines.length)}
          </button>
        ) : undefined
      }
      renderPrefix={
        mirror
          ? undefined
          : (pageLine) => {
              const line = lineByKey.get(pageLine.key);
              if (!line || !isTickable(line) || line.which) return null;
              const checked = Boolean(ticks[line.key]);
              const isDone = savedKeys.has(line.key);
              return (
                <label className="jc-tick-wrap">
                  <input
                    type="checkbox"
                    className="jc-cb"
                    checked={checked}
                    disabled={isDone || phase.state === "saving"}
                    aria-label={line.name}
                    onChange={() => toggleLine(line)}
                  />
                </label>
              );
            }
      }
      renderAfterLine={(pageLine) => {
        const line = lineByKey.get(pageLine.key);
        if (!line) return null;
        const changeInfo = changedLines[line.key];
        const openQ = line.questions?.[0];
        const lineReceipts = receiptByLineKey.get(line.key) ?? [];
        if (!changeInfo && !openQ && !line.which && lineReceipts.length === 0) return null;
        return (
          <div className="jc-after">
            {changeInfo && (
              <p className="jc-changed" role="alert">
                {changeInfo.message}
              </p>
            )}
            {lineReceipts.map((r) => (
              <QuestionReceipt
                key={r.questionId}
                question={r.question}
                saved={r.saved}
                readOnly={mirror}
                autoFocusIfLost
                onUndone={handleQuestionUndone}
                onSessionEnded={onSessionEnded}
              />
            ))}
            {line.which && !openQ && !savedKeys.has(line.key) && (
              <WhichCertificate
                line={line}
                picked={picks[line.key] ?? (ticks[line.key] ? undefined : null)}
                readOnly={mirror}
                busy={phase.state === "saving"}
                onPick={(which) => pick(line, which)}
              />
            )}
            {openQ && (
              <Question
                key={openQ.question}
                question={openQ}
                lineName={line.name}
                readOnly={mirror}
                initialUndoneNote={undoneQuestionIds.has(openQ.question)}
                onOpenSource={onOpenSource}
                onAnswered={(_reply, choice, label) => {
                  recordQuestionReceipt(
                    line,
                    openQ,
                    choice === "unknown" || choice === "later"
                      ? { kind: "saved_quiet", choice }
                      : { kind: "saved_factual", choice, label },
                  );
                  onCardChanged?.(card, "question");
                }}
                onUndone={handleQuestionUndone}
                onSessionEnded={onSessionEnded}
              />
            )}
          </div>
        );
      }}
      footer={footer}
    />
  );
}
