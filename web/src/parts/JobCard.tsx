// Job card on Waiting (rt-18, Briefs E & F): composes Page + ticks + inline Question.
// Single-source undisputed lines start ticked with "one source so far" (D64).
// Disputed lines carry NO tick and show Question inline.
// One Yes button per card; NEVER sends unticked lines as no; batches > 100 lines ends-first.
import { useEffect, useId, useMemo, useRef, useState, type Ref } from "react";

import { ApiError, send, type CareerCard, type CareerLine, type LineAnswer, type LineKind, type LineResult } from "../api.ts";
import {
  batchProgressWords,
  batchStoppedWords,
  CARD_WORDS,
  formatLineDates,
  goOnLabel,
  savedReceiptHeading,
  SECTION_LABEL,
  sourceCount,
  tickSummaryWords,
  untickedWaitingWords,
  yesButtonLabel,
} from "./card-words.ts";
import { Page, type PageGroup, type PageLine, type PageSource } from "./Page.tsx";
import { Question } from "./Question.tsx";

export interface JobCardProps {
  card: CareerCard;
  headingLevel?: 2 | 3;
  headingRef?: Ref<HTMLHeadingElement>;
  fromTimeline?: boolean;
  mirror?: boolean;
  onOpenSource?: (link: string, opener: HTMLElement) => void;
  onCardChanged?: (card: CareerCard) => void;
  onSessionEnded?: () => void;
  storagePrefix?: string;
}

const MAX_BATCH = 100;
const KIND_ORDER: readonly LineKind[] = ["employer", "role", "project", "outcome", "client", "certification", "tie"];
const DEFAULT_STORAGE_PREFIX = "sosia-card-ticks:";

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
  | { state: "saved"; savedCount: number; untickedCount: number; takeBack: number[] }
  | { state: "error"; message: string };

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

  // Remember which children were ticked before a parent was unticked, so re-ticking restores them.
  const [stashedChildren, setStashedChildren] = useState<Record<string, Record<string, boolean>>>({});
  const [savedKeys, setSavedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [changedLines, setChangedLines] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<SavePhase>({ state: "idle" });
  const [undoneNote, setUndoneNote] = useState(false);
  const [undoing, setUndoing] = useState(false);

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

  const lineByKey = useMemo(() => new Map(card.lines.map((l) => [l.key, l])), [card.lines]);

  const persistTicks = (next: Record<string, boolean>) => {
    if (mirror) return;
    writeSavedTicks(sKey, next);
  };

  const toggleLine = (line: CareerLine) => {
    if (mirror || !isTickable(line) || savedKeys.has(line.key)) return;
    setUndoneNote(false);
    setTickState((prev) => {
      const next = { ...prev.ticks };
      const willTick = !prev.ticks[line.key];
      next[line.key] = willTick;

      const children = childrenByParent.get(line.key) ?? [];
      if (!willTick && children.length > 0) {
        // Unticking a parent unticks its children and stashes their prior state.
        const stash: Record<string, boolean> = {};
        for (const child of children) {
          if (!isTickable(child)) continue;
          stash[child.key] = Boolean(prev.ticks[child.key]);
          next[child.key] = false;
        }
        setStashedChildren((s) => ({ ...s, [line.key]: stash }));
      } else if (willTick && children.length > 0) {
        // Re-ticking a parent restores stashed children (or ticks default-tickable children).
        const stash = stashedChildren[line.key];
        for (const child of children) {
          if (!isTickable(child)) continue;
          next[child.key] = stash ? Boolean(stash[child.key]) : defaultTick(child);
        }
      }

      // Ticking a child whose parent is unticked re-ticks its parent (and any needs).
      if (willTick && line.under && Object.prototype.hasOwnProperty.call(next, line.under)) {
        next[line.under] = true;
      }
      if (willTick && line.needs) {
        for (const need of line.needs) {
          if (Object.prototype.hasOwnProperty.call(next, need)) next[need] = true;
        }
      }

      persistTicks(next);
      return { ticks: next, restored: false };
    });
  };

  // Deduplicate all places on the card into numbered margin sources (1..N).
  const { pageSources, pageGroups } = useMemo(() => {
    const srcList: PageSource[] = [];
    const srcIndex = new Map<string, number>();
    const refFor = (p: { link: string; name: string | null; passage: string; against?: true }): number => {
      const k = `${p.link}|${p.passage}|${p.against ? 1 : 0}`;
      const existing = srcIndex.get(k);
      if (existing !== undefined) return existing;
      const n = srcList.length + 1;
      srcIndex.set(k, n);
      srcList.push({ n, link: p.link, name: p.name, passage: p.passage, against: p.against });
      return n;
    };

    const byKind = new Map<LineKind, CareerLine[]>();
    for (const line of card.lines) {
      if (line.kind === "tie" && line.under && lineByKey.has(line.under)) continue; // rendered right under its parent!
      const list = byKind.get(line.kind);
      if (list) list.push(line);
      else byKind.set(line.kind, [line]);
    }

    const toPageLine = (line: CareerLine): PageLine => {
      const refs = line.places.map(refFor);
      const hasDateQuestion = Boolean(line.questions?.some((q) => q.kind === "dates"));
      const dates = hasDateQuestion ? null : formatLineDates(line.from, line.to);
      const year = line.from[0]?.at.slice(0, 4) ?? line.to[0]?.at.slice(0, 4) ?? null;
      const disputed = Boolean(line.question || (line.questions && line.questions.length > 0));
      const parentUnticked = Boolean(line.under && isTickable(lineByKey.get(line.under)!) && !ticks[line.under]);
      const selfUnticked = isTickable(line) && !ticks[line.key];

      let note: string | null = null;
      if (savedKeys.has(line.key)) {
        note = "saved";
      } else if (selfUnticked && (childrenByParent.get(line.key)?.length ?? 0) > 0) {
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
        name: line.name,
        dates,
        note,
        refs,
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
      // Omit redundant standalone employer line when it has no separate details and matches card title on mirror? No, always show waiting employer lines so they can be ticked!
      const flat: PageLine[] = [];
      for (const line of items) {
        flat.push(toPageLine(line));
        const kids = childrenByParent.get(line.key);
        if (kids) {
          for (const kid of kids) flat.push(toPageLine(kid));
        }
      }
      groups.push({ id: kind, label: SECTION_LABEL[kind], lines: flat });
    }
    return { pageSources: srcList, pageGroups: groups };
  }, [card.lines, childrenByParent, lineByKey, ticks, savedKeys, changedLines, mirror]);

  const tickableLines = useMemo(() => card.lines.filter((l) => isTickable(l) && !savedKeys.has(l.key)), [card.lines, savedKeys]);
  const tickedLines = useMemo(() => tickableLines.filter((l) => ticks[l.key]), [tickableLines, ticks]);
  const untickedCount = tickableLines.length - tickedLines.length;

  const runSave = async (toSave: CareerLine[], prevSavedKeys: string[] = [], prevTakeBack: number[] = [], grandTotal?: number) => {
    if (mirror || toSave.length === 0) return;
    const total = grandTotal ?? toSave.length + prevSavedKeys.length;
    const tickedSet = new Set(toSave.map((l) => l.key));
    const batches = buildSaveBatches(toSave, tickedSet);
    const doneKeys = new Set<string>(prevSavedKeys);
    const allTakeBack = [...prevTakeBack];
    const nextChanged: Record<string, string> = {};

    setUndoneNote(false);
    setPhase({ state: "saving", saved: doneKeys.size, total });

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      const batch = batches[bIdx]!;
      // NEVER send unticked lines as yes: false; ONLY send ticked lines with yes: true!
      const payload: { lines: LineAnswer[] } = {
        lines: batch.map((l) => ({ key: l.key, yes: true })),
      };
      try {
        const reply = await send<{ lines: LineResult[] }>("POST", "/api/career-cards", payload);
        for (const r of reply.lines) {
          if (r.state === "saved") {
            doneKeys.add(r.key);
            if (r.takeBack?.length) allTakeBack.unshift(...r.takeBack);
          } else if (r.state === "changed") {
            nextChanged[r.key] = CARD_WORDS.lineIsNew;
          } else if (r.state === "conflict") {
            nextChanged[r.key] = r.message ?? CARD_WORDS.lineIsNew;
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
              nextChanged[r.key] = CARD_WORDS.lineIsNew;
            } else if (r.state === "conflict") {
              nextChanged[r.key] = r.message ?? CARD_WORDS.lineIsNew;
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
      setPhase({ state: "idle" });
      return;
    }

    clearSavedTicks(sKey);
    const remainingUnticked = card.lines.filter((l) => isTickable(l) && !doneKeys.has(l.key)).length;
    setPhase({
      state: "saved",
      savedCount: doneKeys.size,
      untickedCount: remainingUnticked,
      takeBack: [...new Set(allTakeBack)],
    });
    onCardChanged?.(card);
  };

  const handleUndoSaved = async () => {
    if (phase.state !== "saved" || undoing) return;
    setUndoing(true);
    try {
      for (const id of phase.takeBack) {
        await send("POST", "/api/suggestions/take-back", { id });
      }
      setSavedKeys(new Set());
      setChangedLines({});
      setPhase({ state: "idle" });
      setUndoneNote(true);
      onCardChanged?.(card);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") {
        onSessionEnded?.();
        return;
      }
      setPhase({ state: "error", message: CARD_WORDS.couldNotSave });
    } finally {
      setUndoing(false);
    }
  };

  const handleQuestionSomethingElse = (line: CareerLine) => async (value: string) => {
    // Save a custom date on the line via POST /api/career-cards (from date).
    await send<{ lines: LineResult[] }>("POST", "/api/career-cards", {
      lines: [{ key: line.key, yes: true, from: value }],
    });
    setSavedKeys((prev) => new Set([...prev, line.key]));
    onCardChanged?.(card);
  };

  // Saved receipt replaces the card body (with focus moved to receipt heading and Undo button).
  if (phase.state === "saved") {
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
            <p className="soft">{CARD_WORDS.undoUntilLeave}</p>
            {phase.takeBack.length > 0 && (
              <button type="button" className="btn mo-press" disabled={undoing} onClick={() => void handleUndoSaved()}>
                {CARD_WORDS.undo}
              </button>
            )}
          </div>
        </div>
      </article>
    );
  }

  const subtitle = (
    <div className="jc-sub">
      <p className="soft">
        {sourceCount(card.sources)}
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

  const footer = !mirror ? (
    <div className="jc-foot">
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
            onClick={() => void runSave(tickedLines)}
          >
            {phase.state === "saving" ? "Saving…" : yesButtonLabel(tickedLines.length)}
          </button>
          <p id={summaryId} className="soft jc-sum" aria-live="polite">
            {tickSummaryWords(tickedLines.length, tickableLines.length)}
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
      renderPrefix={
        mirror
          ? undefined
          : (pageLine) => {
              const line = lineByKey.get(pageLine.key);
              if (!line || !isTickable(line)) return null;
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
        const changeMsg = changedLines[line.key];
        const openQ = line.questions?.[0];
        if (!changeMsg && !openQ) return null;
        return (
          <div className="jc-after">
            {changeMsg && (
              <p className="jc-changed" role="alert">
                {changeMsg}
              </p>
            )}
            {openQ && (
              <Question
                question={openQ}
                lineName={line.name}
                readOnly={mirror}
                onOpenSource={onOpenSource}
                onSomethingElse={openQ.kind === "dates" ? handleQuestionSomethingElse(line) : undefined}
                onAnswered={() => onCardChanged?.(card)}
                onUndone={() => onCardChanged?.(card)}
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
