// Automatic acceptance (rt-27b, rt-66): a pass puts to use what enough sources agree on, marked as automatic.
// It is never the owner's yes: no owner_yes, no confirmed fact, no level. The log keeps ids only; names are
// read live when they are shown (D51, D81). Passes are shut in every release until rt-28b opens them (src/passes-open.ts).
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import type {
  AutoAgain,
  AutoLevel,
  AutoLog,
  AutoLogLine,
  AutoLogPass,
  AutoLook,
  AutoPass,
  AutoSettings,
  AutoUndo,
  AutoWhich,
  LeftLine,
} from "../web/src/api/passes.ts";
import type { QuestionKind } from "./card-questions.ts";
import {
  type AutoCandidate,
  type AutoFactCandidate,
  type AutoFactKind,
  type AutoTieCandidate,
  type LineWords,
  readOf,
  waitingForAuto,
} from "./career-cards.ts";
import { certificateNameKey, sameCertificate } from "./certificates.ts";
import { COMMIT, commitKey } from "./commit-link.ts";
import { datesDisagree, sharedDate } from "./conflicts.ts";
import { sourceKeyOf } from "./distinct-sources.ts";
import { careerNodeKey, type CareerEdgeRelation } from "./graph/index.ts";
import { evidenceHolds, evidenceSetAside } from "./held.ts";
import { getMeta, openTwin, setMeta } from "./home.ts";
import { alive, BusyError } from "./lock.ts";
import { PASSES_OPEN } from "./passes-open.ts";
import { type Holds, sourceHolds } from "./recording-hold.ts";
import {
  type Change,
  DecisionError,
  DOCUMENT,
  indexTakenIn,
  indexUndone,
  nextSeq,
  programOf,
  type SuggestionRow,
  takeInIn,
  takeInTieIn,
  type TookIn,
  undoTakenInIn,
  workedOnSince,
  write,
  writer,
} from "./record.ts";
import { statesFor } from "./state.ts";
import {
  employerOf,
  factIdentities,
  factMatches,
  firstDay,
  lastDay,
  namedKey,
  saysTheSame,
  SCOPED,
  startsMeet,
  type FactIdentities,
  type FactRow,
} from "./suggestion-identity.ts";
import { refusalIndex, refusedAcross, refusedTie } from "./suggestion-refusals.ts";
import { headingAbove } from "./tie-heading.ts";
import { certRowMatchesTieEnd, endOnFile, liveEdge, relationOf, type Tie, type TieEnd } from "./ties.ts";

export { PASSES_OPEN };
export type { AutoAgain, AutoLevel, AutoLog, AutoLogLine, AutoLogPass, AutoLook, AutoPass, AutoSettings, AutoUndo, AutoWhich, LeftLine };

export const AUTO_LEVELS = ["careful", "wide"] as const;
/** Goes up when the rules below change, so the log says by which ones a line came in. */
export const RULE_VERSION = "2";
/** Lines written per transaction before committing and yielding to the server (S1). */
export const BATCH_LINES = 20;

/** Passes have no screen yet, so nothing may start, set or undo one. */
export class NotYetError extends DecisionError {
  constructor() {
    super("decided", "Not yet: automatic acceptance opens when its switch, log and undo have a screen");
  }
}

const isOpen = (open?: boolean): boolean => PASSES_OPEN || open === true;
const mustBeOpen = (open?: boolean): void => {
  if (!isOpen(open)) throw new NotYetError();
};

/**
 * The switch and level for automatic passes. While passes are shut, the setting always reads off
 * (even if an older twin wrote `auto_enabled` before passes were shut).
 */
export const autoSettings = (db: DatabaseSync, opts: { open?: boolean } = {}): AutoSettings =>
  !isOpen(opts.open)
    ? { enabled: false, level: "careful" }
    : { enabled: getMeta(db, "auto_enabled") !== "0", level: getMeta(db, "auto_level") === "wide" ? "wide" : "careful" };

export function setAuto(home: string, input: Partial<AutoSettings>, opts: { open?: boolean } = {}): AutoSettings {
  mustBeOpen(opts.open);
  return write(home, (db) => {
    if (input.enabled !== undefined) setMeta(db, "auto_enabled", input.enabled ? "1" : "0");
    if (input.level !== undefined) setMeta(db, "auto_level", input.level);
    return autoSettings(db, opts);
  });
}

// ---- the rules ----

const WHY = {
  against: "a source says it is not so",
  unplaced: "it could be more than one stay",
  confirmed: "you said yes to that fact, and a pass never changes it",
  undone: "you undid it",
  refused: "you said no to it",
  on_file: "a fact on file already says this",
  one_source: "only one source says it",
  missing_end: "one of its ends is not on file yet",
  missing_employer: "no employer is named",
  missing_giver: "no giver is named",
  held: "its source is held",
  gone: "what it was read from is gone",
  answered: "it has an answer already",
  changed: "it changed in the meantime",
} as const;
export type Why = keyof typeof WHY;
type FactChange = Extract<Change, { do: "fact" }>;

export interface ExtraStaySource {
  suggestionId: number;
  identity: string;
  source: string;
  passage: string;
  program: string | null;
}

export interface StaySupport {
  extraSources: ExtraStaySource[];
}

export type ClassifiedTake =
  | {
      kind: "fact";
      change: FactChange;
      sources: number;
      openDates: Array<"from" | "to">;
    }
  | {
      kind: "tie";
      nearId: number | null;
      farId: number | null;
      relation: CareerEdgeRelation;
      fromNear: boolean;
      sources: number;
      extraSources: ExtraStaySource[];
    };

export interface PlannedEnd {
  kind: AutoFactKind;
  name: string;
  groupKey: string;
  employer: string | null;
  from: string | null;
  cert?: { issuer?: string; credentialId?: string; from?: string; to?: string };
  lineKey: string;
}

const NEAR_KINDS = new Set<string>(["skill", "concept", "methodology"]);
const USE_FAR_KINDS = new Set<string>(["project", "role", "employer"]);
const NEEDS_EMPLOYER_KINDS = new Set<string>(["role", "project", "outcome"]);

const hasTable = (db: DatabaseSync, table: string): boolean =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

const hasBlockingQuestion = (questions: readonly QuestionKind[]): boolean => questions.some((q) => q !== "dates");

interface CachedDoc {
  lines: string[];
  words: string;
  lineOf: number[];
}

function squeezeWithLines(text: string): { words: string; lineOf: number[] } {
  let words = "";
  const lineOf: number[] = [];
  let line = 1;
  let space = false;
  for (const ch of text) {
    if (/\s/.test(ch)) {
      if (ch === "\n") line++;
      space = words.length > 0;
      continue;
    }
    if (space) {
      words += " ";
      lineOf.push(line);
      space = false;
    }
    words += ch;
    for (let i = 1; i < ch.length; i++) lineOf.push(line);
    lineOf.push(line);
  }
  return { words, lineOf };
}

function passageSpans(doc: CachedDoc, passage: string): Array<{ from: number; to: number }> {
  const want = passage.replace(/\s+/g, " ").trim();
  if (!want) return [];
  const spans: Array<{ from: number; to: number }> = [];
  for (let at = doc.words.indexOf(want); at >= 0; at = doc.words.indexOf(want, at + 1)) {
    spans.push({ from: doc.lineOf[at]!, to: doc.lineOf[at + want.length - 1]! });
  }
  return spans;
}

/** What the rules ask of the twin, read once for one look or across untouched transactions. */
function rulesNow(db: DatabaseSync) {
  const facts = factIdentities(db), refusals = refusalIndex(db, facts);
  const keyOf = (kind: string, name: string): string =>
    `${kind}|${kind === "certification" ? certificateNameKey(name) : careerNodeKey(kind as Change["kind"], name)}`;
  const byName = new Map<string, typeof refusals.found>();
  for (const no of refusals.found) {
    const about = no.target ? facts.byId.get(Number(no.target.slice(5)))?.[0]?.row : undefined;
    for (const key of new Set([keyOf(no.change.kind, no.change.name), ...(about ? [keyOf(about.kind, about.name)] : [])])) {
      byName.set(key, [...(byName.get(key) ?? []), no]);
    }
  }
  const tiesByName = new Map<string, typeof refusals.ties>();
  for (const no of refusals.ties) {
    const key = namedKey(no.tie, facts);
    const list = tiesByName.get(key);
    if (list) list.push(no);
    else tiesByName.set(key, [no]);
  }
  // Undone by the owner: remembered by what its suggestions say, compared with saysTheSame (rt-40b, D82).
  const undoneByName = new Map<string, Change[]>();
  const addUndone = (change: Change): void => {
    const keys = new Set<string>([namedKey(change, facts)]);
    if (change.do !== "tie" && change.kind === "employer") {
      keys.add(`employer:${careerNodeKey("employer", change.name)}`);
    }
    for (const key of keys) {
      const list = undoneByName.get(key);
      if (list) list.push(change);
      else undoneByName.set(key, [change]);
    }
  };
  for (const row of db.prepare("SELECT s.what FROM auto_accepts a JOIN auto_accept_suggestions l ON l.accept_id = a.id JOIN suggestions s ON s.id = l.suggestion_id WHERE a.state = 'undone'").all() as Array<{ what: string }>) {
    addUndone(JSON.parse(row.what) as Change);
  }
  if (hasTable(db, "undone")) {
    for (const row of db.prepare("SELECT s.what FROM undone u JOIN suggestions s ON s.id = u.suggestion_id").all() as Array<{ what: string }>) {
      addUndone(JSON.parse(row.what) as Change);
    }
  }
  const isUndone = (change: Change): boolean => {
    const bucket = undoneByName.get(namedKey(change, facts));
    if (bucket?.some((prev) => saysTheSame(prev, change, facts))) return true;
    if (change.do !== "tie" && change.kind === "employer") {
      const raw = undoneByName.get(`employer:${careerNodeKey("employer", change.name)}`);
      if (raw?.some((prev) => saysTheSame(prev, change, facts))) return true;
    }
    return false;
  };
  const refused = (change: Change, source: string): boolean => {
    if (change.do === "tie") {
      const matchingTies = tiesByName.get(namedKey(change, facts)) ?? [];
      const foundKeys = new Set<string>([keyOf(change.kind, change.name), keyOf(change.to.kind, change.to.name)]);
      if (change.employer) foundKeys.add(keyOf("employer", change.employer));
      if (change.to.employer) foundKeys.add(keyOf("employer", change.to.employer));
      const relevantFound: typeof refusals.found = [];
      for (const k of foundKeys) {
        const list = byName.get(k);
        if (list) relevantFound.push(...list);
      }
      if (!matchingTies.length && !relevantFound.length && !refusals.withdrawnEdges.size) return false;
      return refusedTie(change, { facts, found: relevantFound, ties: matchingTies, withdrawnEdges: refusals.withdrawnEdges });
    }
    const found = byName.get(keyOf(change.kind, change.name));
    if (!found) return false;
    // A withdrawn fact counts whatever dates are given now.
    const { from: _from, to: _to, ...undated } = change as FactChange;
    return (
      refusedAcross(db, change, { facts, found, ties: refusals.ties, withdrawnEdges: refusals.withdrawnEdges }, source) ||
      factMatches(undated as Change, facts, { withdrawn: true }).maybe.some((row) => row.invalidated_at)
    );
  };
  const holds = sourceHolds(db);
  const evHolds = evidenceHolds(db, holds);
  const aside = evidenceSetAside(db);
  const sourceKey = sourceKeyOf(db);
  const states = statesFor(db, holds);

  const docCache = new Map<string, CachedDoc | null>();
  const readDoc = (source: string): { doc: CachedDoc; line: number | null } | null => {
    const base = source.split("#")[0]!;
    if (holds(base) !== null || holds(source) !== null) return null;
    const docMatch = DOCUMENT.exec(source);
    if (docMatch) {
      const cacheKey = `doc:${docMatch[1]}`;
      let entry = docCache.get(cacheKey);
      if (entry === undefined) {
        const row = db.prepare("SELECT text FROM documents WHERE id = ?").get(Number(docMatch[1])) as { text: string } | undefined;
        entry = row ? { lines: row.text.split("\n"), ...squeezeWithLines(row.text) } : null;
        docCache.set(cacheKey, entry);
      }
      if (!entry) return null;
      const line = docMatch[2] && /#line=/.test(docMatch[0]) ? Number(docMatch[2]) : null;
      return { doc: entry, line };
    }
    const commitMatch = COMMIT.exec(source);
    if (commitMatch) {
      const cacheKey = `commit:${commitMatch[1]}`;
      let entry = docCache.get(cacheKey);
      if (entry === undefined) {
        const row = db.prepare("SELECT text FROM documents WHERE hash = ?").get(commitKey(commitMatch[1]!)) as { text: string } | undefined;
        entry = row ? { lines: row.text.split("\n"), ...squeezeWithLines(row.text) } : null;
        docCache.set(cacheKey, entry);
      }
      if (!entry) return null;
      const line = commitMatch[2] ? Number(commitMatch[2]) : null;
      return { doc: entry, line };
    }
    return null;
  };

  let allFreeEmployers: string[] | undefined;
  const otherEmployers = (anchorNames: readonly string[]): string[] => {
    if (!allFreeEmployers) {
      const names = new Set<string>();
      for (const [first] of facts.byId.values()) {
        const row = first!.row;
        if (row.invalidated_at || row.kind !== "employer") continue;
        const st = states({ nodeId: row.id }).state;
        if (st === "held" || st === "denied") continue;
        names.add(row.name);
        try {
          const attrs = JSON.parse(row.attributes) as { aliases?: unknown };
          if (Array.isArray(attrs.aliases)) {
            for (const alias of attrs.aliases) if (typeof alias === "string" && alias.trim()) names.add(alias.trim());
          }
        } catch {
          // ignore malformed attributes
        }
      }
      allFreeEmployers = [...names];
    }
    const anchorKeys = new Set(anchorNames.map((n) => careerNodeKey("employer", n)));
    return allFreeEmployers.filter((name) => !anchorKeys.has(careerNodeKey("employer", name)));
  };

  const edgeEvStmt = db.prepare("SELECT id, source, source_kind, passage, stance FROM career_evidence WHERE target = ? ORDER BY id");
  const edgeEvidence = (edgeId: number): { said: LineWords[]; denied: LineWords[] } => {
    const said: LineWords[] = [];
    const denied: LineWords[] = [];
    for (const piece of edgeEvStmt.all(`edge:${edgeId}`) as Array<{ id: number; source: string; source_kind: string; passage: string; stance: string | null }>) {
      if (aside.has(piece.id) || /^sosia:(?:suggestion|fact)\//.test(piece.source) || evHolds(piece) !== null) continue;
      const word: LineWords = {
        source: piece.source,
        identity: sourceKey(piece.source, piece.source_kind),
        passage: piece.passage,
        link: piece.source.startsWith("sosia:") ? piece.source : `sosia:evidence/${piece.id}`,
        from: null,
        to: null,
      };
      if (piece.stance === "denies") denied.push(word);
      else said.push(word);
    }
    return { said, denied };
  };

  return {
    db,
    facts,
    isUndone,
    refused,
    holds,
    states,
    readDoc,
    otherEmployers,
    edgeEvidence,
    seq: nextSeq(db),
  };
}
export type Rules = ReturnType<typeof rulesNow>;

/** One end of a stay, by src/conflicts.ts (rt-64a, D30): what all sources share comes in, disputed years stay open. */
function agreedEnd(said: readonly LineWords[], end: "from" | "to", need: number): { at: string | null; open: boolean } {
  const dated = said.filter((one) => one[end] !== null);
  if (!dated.length) return { at: null, open: false };
  const values = dated.map((one) => one[end]!);
  if (datesDisagree(values)) return { at: null, open: true };
  const at = sharedDate(values);
  if (!at) return { at: null, open: true };
  return new Set(dated.map((one) => one.identity)).size >= need ? { at, open: false } : { at: null, open: false };
}

const includesWord = (text: string, needle: string): boolean => {
  const clean = needle.trim().toLowerCase();
  return clean.length > 0 && text.toLowerCase().includes(clean);
};

/**
 * Wide single-source check (D26, D46, D58): passage names the thing, and either the passage
 * or a reaching heading above it (`src/tie-heading.ts`) names the employer (or giver).
 */
function passageNamesEmployerAndThing(
  rules: Rules,
  one: Pick<LineWords, "source" | "passage">,
  anchorNames: readonly string[],
  thingName: string,
  isSelfEmployer = false,
): boolean {
  if (!anchorNames.length) return false;
  if (rules.holds(one.source) !== null) return false;
  if (isSelfEmployer) {
    if (anchorNames.some((anchor) => includesWord(one.passage, anchor)) || includesWord(one.passage, thingName)) return true;
  } else {
    if (!includesWord(one.passage, thingName)) return false;
    if (anchorNames.some((anchor) => includesWord(one.passage, anchor))) return true;
  }
  const loaded = rules.readDoc(one.source);
  if (!loaded) return false;
  const others = rules.otherEmployers(anchorNames);
  if (loaded.line !== null) {
    return headingAbove(loaded.doc.lines, loaded.line, anchorNames, others) !== null;
  }
  const spans = passageSpans(loaded.doc, one.passage);
  return spans.some((span) => headingAbove(loaded.doc.lines, span.from, anchorNames, others) !== null);
}

type ResolvedEnd =
  | { state: "filed"; row: FactRow }
  | { state: "planned"; end: PlannedEnd }
  | { state: "none" | "several" | "held" | "denied" };

function resolveEnd(
  end: TieEnd,
  explicitId: number | null,
  underLineKey: string | null,
  groupKey: string,
  rules: Rules,
  planned?: readonly PlannedEnd[],
): ResolvedEnd {
  if (explicitId !== null) {
    const row = rules.facts.byId.get(explicitId)?.[0]?.row;
    if (!row || row.invalidated_at) return { state: "none" };
    if (end.kind === "certification" && !certRowMatchesTieEnd(row, end, { versions: true })) return { state: "none" };
    const st = rules.states({ nodeId: row.id }).state;
    if (st === "held") return { state: "held" };
    if (st === "denied") return { state: "denied" };
    return { state: "filed", row };
  }
  const found = endOnFile(end, rules.facts);
  if (found === "several") return { state: "several" };
  if (found !== "none") {
    const st = rules.states({ nodeId: found.id }).state;
    if (st === "held") return { state: "held" };
    if (st === "denied") return { state: "denied" };
    return { state: "filed", row: found };
  }
  if (!planned?.length) return { state: "none" };
  if (underLineKey) {
    const byLine = planned.find((p) => p.lineKey === underLineKey);
    if (byLine) return { state: "planned", end: byLine };
  }
  const matches = planned.filter((p) => {
    if (p.kind !== end.kind) return false;
    if (end.kind === "employer") {
      return careerNodeKey("employer", p.name) === careerNodeKey("employer", end.name) || p.groupKey === groupKey;
    }
    if (end.kind === "certification") {
      const pCert = p.cert ? { name: p.name, ...p.cert } : { name: p.name, ...(p.from ? { from: p.from } : {}) };
      return sameCertificate(pCert, end);
    }
    if (careerNodeKey(end.kind, p.name) !== careerNodeKey(end.kind, end.name)) return false;
    if (SCOPED.has(end.kind)) {
      if (end.employer && p.employer && p.groupKey !== groupKey && careerNodeKey("employer", p.employer) !== careerNodeKey("employer", end.employer)) {
        return false;
      }
      if (end.from && p.from && !startsMeet(p.from, end.from)) return false;
    }
    return true;
  });
  if (matches.length === 1) return { state: "planned", end: matches[0]! };
  return matches.length > 1 ? { state: "several" } : { state: "none" };
}

export interface ClassifyOptions {
  again?: boolean;
  planned?: readonly PlannedEnd[];
  staySupport?: StaySupport;
  factOverride?: { id: number; confirmed: boolean; said: readonly LineWords[] } | null;
}

/**
 * Decides what a pass would take from one candidate at `level`, or why it leaves it (rt-66 table).
 * Pure with respect to writes: reads only through `rules`.
 */
export function classifyCandidate(
  candidate: AutoCandidate,
  level: AutoLevel,
  rules: Rules,
  opts: ClassifyOptions = {},
): ClassifiedTake | Why {
  const again = opts.again === true;

  if (candidate.candidate === "tie") {
    return classifyTieCandidate(candidate, level, rules, again, opts.planned, opts.staySupport);
  }
  return classifyFactCandidate(candidate, level, rules, again, opts.factOverride);
}

function classifyFactCandidate(
  line: AutoFactCandidate,
  level: AutoLevel,
  rules: Rules,
  again: boolean,
  factOverride?: { id: number; confirmed: boolean; said: readonly LineWords[] } | null,
): ClassifiedTake | Why {
  const filed =
    factOverride !== undefined
      ? factOverride
      : line.fact && {
          id: line.fact.row.id,
          confirmed: line.fact.row.confirmation_state === "owner_confirmed",
          said: line.fact.said,
        };
  if (filed) {
    const st = rules.states({ nodeId: filed.id }).state;
    if (st === "held") return "held";
    if (st === "denied") return "refused";
    if (filed.confirmed) return "confirmed";
  }
  if (line.against || hasBlockingQuestion(line.openQuestions)) return "against";
  if (line.unplaced) return "unplaced";
  if (!again && line.items.some((item) => rules.isUndone(item.change))) return "undone";
  if (line.items.some((item) => item.said.some((one) => rules.refused(item.change, one.source)))) return "refused";
  if (line.items.some((item) => item.said.some((one) => rules.holds(one.source) !== null))) return "held";

  // Per-kind prerequisites from the rt-66 table.
  if (NEEDS_EMPLOYER_KINDS.has(line.kind) && (line.cardOf !== "employer" || !line.employer)) {
    return "missing_employer";
  }
  if (line.kind === "certification" && !line.cert?.issuer) {
    return "missing_giver";
  }

  const said = [...line.items.flatMap((item) => item.said), ...(filed?.said ?? [])];
  const sources = new Set(said.map((one) => one.identity)).size;

  // Determine the anchor names (employer spellings, or giver spellings for certification) for `wide`.
  let anchorNames: readonly string[] = [];
  if (line.kind === "employer") {
    anchorNames = line.spellings.length ? line.spellings : [line.name];
  } else if (line.kind === "certification") {
    anchorNames = line.spellings.length ? line.spellings : line.cert?.issuer ? [line.cert.issuer] : [];
  } else if (line.employer) {
    anchorNames = line.spellings.length ? line.spellings : [line.employer];
  }

  const wideAllowed =
    sources === 1 &&
    level === "wide" &&
    anchorNames.length > 0 &&
    said.some((one) => passageNamesEmployerAndThing(rules, one, anchorNames, line.name, line.kind === "employer"));

  if (sources < 2 && !wideAllowed) return "one_source";

  const need = level === "wide" ? 1 : 2;
  const ends = { from: agreedEnd(said, "from", need), to: agreedEnd(said, "to", need) };
  if (ends.from.at && ends.to.at && firstDay(ends.from.at) > lastDay(ends.to.at)) ends.from = ends.to = { at: null, open: true };

  // Never a summary (D54): no two sources say the same one.
  const keepEmployer =
    (NEEDS_EMPLOYER_KINDS.has(line.kind) || line.kind === "education") && line.employer ? { employer: line.employer } : {};
  const certFields =
    line.kind === "certification" && line.cert
      ? {
          ...(line.cert.issuer ? { issuer: line.cert.issuer } : {}),
          ...(line.cert.credentialId ? { credentialId: line.cert.credentialId } : {}),
        }
      : {};

  const change: FactChange = {
    do: "fact",
    kind: line.kind,
    name: line.name,
    ...keepEmployer,
    ...certFields,
    ...(ends.from.at ? { from: ends.from.at } : {}),
    ...(ends.to.at ? { to: ends.to.at } : {}),
  };

  if (
    !filed &&
    factMatches(change, rules.facts).sure.some(
      (row) => !NEEDS_EMPLOYER_KINDS.has(line.kind) || rules.facts.byId.get(row.id)!.some((entry) => entry.identity.employer),
    )
  ) {
    return "on_file";
  }

  return { kind: "fact", change, sources, openDates: (["from", "to"] as const).filter((end) => ends[end].open) };
}

function classifyTieCandidate(
  line: AutoTieCandidate,
  level: AutoLevel,
  rules: Rules,
  again: boolean,
  planned?: readonly PlannedEnd[],
  staySupport?: StaySupport,
): ClassifiedTake | Why {
  if (line.against || line.farAgainst || hasBlockingQuestion(line.openQuestions) || hasBlockingQuestion(line.farOpenQuestions)) {
    return "against";
  }
  if (line.unplaced) return "unplaced";
  if (!line.tieItems.length) return "gone";

  const firstTie = line.tieItems[0]!.tie;
  const rel = relationOf(line.nearKind, line.farKind);
  if (!rel) return "against";

  if (!again && line.tieItems.some((item) => rules.isUndone(item.tie))) return "undone";
  if (line.tieItems.some((item) => item.said.some((one) => rules.refused(item.tie, one.source)))) return "refused";
  if (line.tieItems.some((item) => item.said.some((one) => rules.holds(one.source) !== null))) return "held";

  // Both ends must be on file or scheduled in the same pass (rt-66 table).
  const nearEnd: TieEnd = {
    kind: line.nearKind,
    name: line.name,
    ...(firstTie.employer ? { employer: firstTie.employer } : line.employer && SCOPED.has(line.nearKind) ? { employer: line.employer } : {}),
  };
  const farEnd: TieEnd = {
    kind: line.farKind,
    name: line.farName,
    ...(firstTie.to.employer ? { employer: firstTie.to.employer } : line.employer && SCOPED.has(line.farKind) ? { employer: line.employer } : {}),
    ...(firstTie.to.from ? { from: firstTie.to.from } : {}),
    ...(firstTie.to.issuer ? { issuer: firstTie.to.issuer } : {}),
    ...(firstTie.to.credentialId ? { credentialId: firstTie.to.credentialId } : {}),
  };

  const nearResolved = resolveEnd(nearEnd, null, null, line.groupKey, rules, planned);
  if (nearResolved.state === "held") return "held";
  if (nearResolved.state === "denied") return "refused";
  if (nearResolved.state === "several") return "unplaced";
  if (nearResolved.state === "none") return "missing_end";

  const explicitFarId = line.farCertId ?? line.chosenStayId ?? line.farFactId;
  const farResolved = resolveEnd(farEnd, explicitFarId, line.under, line.groupKey, rules, planned);
  if (farResolved.state === "held") return "held";
  if (farResolved.state === "denied") return "refused";
  if (farResolved.state === "several") return "unplaced";
  if (farResolved.state === "none") return "missing_end";

  const nearId = nearResolved.state === "filed" ? nearResolved.row.id : null;
  const farId = farResolved.state === "filed" ? farResolved.row.id : null;

  // Check existing edge on file (D68 GigRadar / confirmed / held / denied).
  let existingSaid: LineWords[] = [];
  if (nearId !== null && farId !== null) {
    const existing = liveEdge(rules.db, nearId, farId, rel.relation);
    if (existing) {
      if (existing.invalidatedAt) return "refused";
      const st = rules.states({ edgeId: existing.id }).state;
      if (st === "held") return "held";
      if (st === "denied") return "refused";
      if (existing.confirmationState === "owner_confirmed") return "confirmed";
      const ev = rules.edgeEvidence(existing.id);
      if (ev.denied.length) return "against";
      existingSaid = ev.said;
    }
  }

  const ownSaid = line.tieItems.flatMap((item) => item.said);
  const validExtra = (staySupport?.extraSources ?? []).filter((e) => rules.holds(e.source) === null);
  const distinctIds = new Set<string>([
    ...ownSaid.map((one) => one.identity),
    ...existingSaid.map((one) => one.identity),
    ...validExtra.map((e) => e.identity),
  ]);
  const sources = distinctIds.size;

  const anchorNames: readonly string[] =
    line.cardOf === "employer" || line.cardOf === "giver"
      ? line.spellings.length
        ? line.spellings
        : line.employer
          ? [line.employer]
          : []
      : [];

  const allWideWords: Array<Pick<LineWords, "source" | "passage">> = [
    ...ownSaid,
    ...existingSaid,
    ...validExtra.map((e) => ({ source: e.source, passage: e.passage })),
  ];
  const wideAllowed =
    sources === 1 &&
    level === "wide" &&
    anchorNames.length > 0 &&
    allWideWords.some((one) => passageNamesEmployerAndThing(rules, one, anchorNames, line.name, false));

  if (sources < 2 && !wideAllowed) return "one_source";

  return {
    kind: "tie",
    nearId,
    farId,
    relation: rel.relation,
    fromNear: rel.fromNear,
    sources,
    extraSources: validExtra,
  };
}

/** Ends before ties within a pass: employers (0) -> other facts (1) -> ties (2, finest end first). */
function candidateOrder(c: AutoCandidate): [number, number] {
  if (c.candidate === "fact") return c.kind === "employer" ? [0, 0] : [1, 0];
  const tieRank = c.farKind === "project" ? 0 : c.farKind === "role" ? 1 : c.farKind === "employer" ? 2 : 3;
  return [2, tieRank];
}

const isUseTie = (c: AutoCandidate): c is AutoTieCandidate =>
  c.candidate === "tie" && c.cardOf === "employer" && NEAR_KINDS.has(c.nearKind) && USE_FAR_KINDS.has(c.farKind);

/**
 * Computes D36 finest-end stay support across waiting use-ties (project before role before employer):
 * a finer tie with only 1 source keeps waiting in its own line, while its free passage supports
 * the coarser end (role or employer) of the same stay.
 */
function computeStaySupport(
  ties: readonly AutoTieCandidate[],
  level: AutoLevel,
  rules: Rules,
  planned: readonly PlannedEnd[],
): Map<AutoTieCandidate, StaySupport> {
  const support = new Map<AutoTieCandidate, StaySupport>();
  const byTechAtEmployer = new Map<string, AutoTieCandidate[]>();
  for (const t of ties) {
    if (!isUseTie(t)) continue;
    const key = `${t.groupKey}|${t.nearKind}|${careerNodeKey(t.nearKind, t.name)}`;
    const list = byTechAtEmployer.get(key);
    if (list) list.push(t);
    else byTechAtEmployer.set(key, [t]);
  }

  const extraFromTie = (t: AutoTieCandidate): ExtraStaySource[] =>
    t.tieItems.flatMap((ti) =>
      ti.said
        .filter((one) => rules.holds(one.source) === null)
        .map((one) => ({
          suggestionId: ti.id,
          identity: one.identity,
          source: one.source,
          passage: one.passage,
          program: programOf(one.source),
        })),
    );

  // Clean unblocked use-tie that could lend its source (not denied, not conflicted, not undone/refused/held).
  const isCleanForSupport = (t: AutoTieCandidate): boolean => {
    const verdict = classifyCandidate(t, level, rules, { planned });
    return typeof verdict !== "string" || verdict === "one_source";
  };

  for (const group of byTechAtEmployer.values()) {
    if (group.length < 2) continue;
    const projects = group.filter((t) => t.farKind === "project");
    const roles = group.filter((t) => t.farKind === "role");
    const employers = group.filter((t) => t.farKind === "employer");

    const qualifiedProjects = new Set<AutoTieCandidate>();
    for (const p of projects) {
      const verdict = classifyCandidate(p, level, rules, { planned });
      if (typeof verdict !== "string") qualifiedProjects.add(p);
    }

    const nonQualifyingProjects = projects.filter((p) => !qualifiedProjects.has(p) && isCleanForSupport(p));
    const qualifiedRoles = new Set<AutoTieCandidate>();

    // Role ties: if there is a single role stay in this group (no competing role stays), non-qualifying project ties support it.
    if (roles.length === 1 && nonQualifyingProjects.length > 0) {
      const roleTie = roles[0]!;
      const extras = nonQualifyingProjects.flatMap(extraFromTie);
      if (extras.length) {
        const verdict = classifyCandidate(roleTie, level, rules, { planned, staySupport: { extraSources: extras } });
        if (typeof verdict !== "string") {
          support.set(roleTie, { extraSources: extras });
          qualifiedRoles.add(roleTie);
        }
      }
    } else {
      for (const r of roles) {
        const verdict = classifyCandidate(r, level, rules, { planned });
        if (typeof verdict !== "string") qualifiedRoles.add(r);
      }
    }

    // Employer ties: non-qualifying project and role ties at this employer support the employer tie.
    const nonQualifyingRoles = roles.filter((r) => !qualifiedRoles.has(r) && isCleanForSupport(r));
    const finerForEmployer = [...nonQualifyingProjects, ...nonQualifyingRoles];
    if (employers.length > 0 && finerForEmployer.length > 0) {
      const extras = finerForEmployer.flatMap(extraFromTie);
      if (extras.length) {
        for (const empTie of employers) {
          support.set(empTie, { extraSources: extras });
        }
      }
    }
  }
  return support;
}

// ---- in small steps, so the app goes on in between ----

const breathe = (ms = 0): Promise<void> => new Promise((resolve) => (ms ? setTimeout(resolve, ms) : setImmediate(resolve)));
/** How long one step may keep the app waiting. What a step has to read first comes on top. */
const STEP_MS = 50;

function runAll<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

async function inSteps<T>(steps: Generator<void, T>): Promise<T> {
  for (let since = performance.now(); ;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() - since > STEP_MS) { await breathe(); since = performance.now(); }
  }
}

interface JudgedLine {
  line: AutoCandidate;
  said: ClassifiedTake | Why;
  staySupport?: StaySupport;
}

function* classifyAllSteps(
  waiting: readonly AutoCandidate[],
  level: AutoLevel,
  rules: Rules,
): Generator<void, JudgedLine[]> {
  const ordered = [...waiting].sort((a, b) => {
    const [ta, ra] = candidateOrder(a);
    const [tb, rb] = candidateOrder(b);
    return ta - tb || ra - rb;
  });

  const facts: AutoFactCandidate[] = [];
  const ties: AutoTieCandidate[] = [];
  for (const c of ordered) {
    if (c.candidate === "fact") facts.push(c);
    else ties.push(c);
  }

  const out: JudgedLine[] = [];
  const planned: PlannedEnd[] = [];
  let count = 0;

  for (const line of facts) {
    if ((++count & 31) === 0) yield;
    const said = classifyCandidate(line, level, rules);
    out.push({ line, said });
    if (typeof said !== "string" && said.kind === "fact") {
      planned.push({
        kind: line.kind,
        name: said.change.name,
        groupKey: line.groupKey,
        employer: said.change.employer ?? line.employer,
        from: said.change.from ?? null,
        ...(line.cert ? { cert: line.cert } : {}),
        lineKey: line.lineKey,
      });
    }
  }

  yield;
  const staySupport = ties.length ? computeStaySupport(ties, level, rules, planned) : new Map<AutoTieCandidate, StaySupport>();
  for (const line of ties) {
    if ((++count & 31) === 0) yield;
    const support = staySupport.get(line);
    const said = classifyCandidate(line, level, rules, { planned, ...(support ? { staySupport: support } : {}) });
    out.push({ line, said, ...(support ? { staySupport: support } : {}) });
  }
  return out;
}

/** Everything that waits, each line with what a pass would do with it. Stores nothing. */
async function judged(
  home: string,
  level?: AutoLevel,
  opts: { open?: boolean } = {},
): Promise<{ settings: AutoSettings; level: AutoLevel; lines: JudgedLine[] }> {
  const db = openTwin(home);
  try {
    const settings = autoSettings(db, opts), at = level ?? settings.level;
    const waiting = await inSteps(waitingForAuto(db));
    await breathe();
    const rules = rulesNow(db);
    await breathe();
    const lines = await inSteps(classifyAllSteps(waiting, at, rules));
    return { settings, level: at, lines };
  } finally {
    db.close();
  }
}

/** write(), but it waits up to a quarter of a minute for a backup or another write to end. */
async function writeWhenFree<T>(home: string, work: (db: DatabaseSync) => T): Promise<T> {
  for (let tries = 0; ; tries++) {
    try { return write(home, work); } catch (error) {
      if (!(error instanceof BusyError) || tries >= 60) throw error;
      await breathe(250);
    }
  }
}

/** writer().write(), retrying briefly when another writer holds the lock. */
async function writeOnWhenFree<T>(
  twin: ReturnType<typeof writer>,
  work: (db: DatabaseSync, untouched: boolean) => T,
): Promise<T> {
  for (let tries = 0; ; tries++) {
    try { return twin.write(work); } catch (error) {
      if (!(error instanceof BusyError) || tries >= 60) throw error;
      await breathe(250);
    }
  }
}

/** Works through items in short transactions (at most BATCH_LINES lines and STEP_MS ms), each whole items only. True when it was stopped. */
async function inSlices<T, C>(
  home: string,
  items: readonly T[],
  slice: {
    stop?: (() => boolean) | undefined;
    open: (db: DatabaseSync, untouched: boolean) => C;
    each: (db: DatabaseSync, c: C, item: T) => void;
    close: (db: DatabaseSync, c: C) => void;
    saved: (c: C) => void;
  },
): Promise<boolean> {
  if (!items.length) return false;
  const twin = writer(home);
  try {
    for (let at = 0; at < items.length;) {
      if (slice.stop?.()) return true;
      const done = await writeOnWhenFree(twin, (db, untouched) => {
        const c = slice.open(db, untouched), begun = performance.now();
        let next = at, count = 0;
        do {
          slice.each(db, c, items[next++]!);
          count++;
        } while (next < items.length && count < BATCH_LINES && performance.now() - begun < STEP_MS);
        slice.close(db, c);
        return { c, next };
      });
      at = done.next;
      slice.saved(done.c);
      await breathe();
    }
    return false;
  } finally {
    twin.close();
  }
}

// ---- look ----

function summarizeLook(
  settings: AutoSettings,
  level: AutoLevel,
  open: boolean,
  lines: readonly JudgedLine[],
): AutoLook {
  const look: AutoLook = {
    ...settings,
    level,
    open,
    counts: { take: 0, conflicts: 0, oneSource: 0, undone: 0, other: 0, openDates: 0 },
    examples: [],
  };
  for (const { line, said } of lines) {
    if (typeof said === "string") {
      look.counts[said === "against" || said === "unplaced" ? "conflicts" : said === "one_source" ? "oneSource" : said === "undone" ? "undone" : "other"]++;
      continue;
    }
    look.counts.take++;
    if (said.kind === "fact" && said.openDates.length) look.counts.openDates++;
    if (look.examples.length < 3) {
      if (line.candidate === "tie") {
        look.examples.push({
          kind: "tie",
          name: `${line.name} — ${line.farName}`,
          employer: line.employer ?? "",
          sources: said.sources,
          from: null,
          to: null,
        });
      } else {
        look.examples.push({
          kind: line.kind,
          name: line.name,
          employer: line.employer ?? "",
          sources: said.sources,
          from: said.kind === "fact" ? said.change.from ?? null : null,
          to: said.kind === "fact" ? said.change.to ?? null : null,
        });
      }
    }
  }
  return look;
}

/** What a pass would do. Stores nothing. Accepts an open DatabaseSync (synchronous) or a twin folder path (async, yielding in steps). */
export function lookAuto(db: DatabaseSync, level?: AutoLevel, opts?: { open?: boolean }): AutoLook;
export function lookAuto(home: string, level?: AutoLevel, opts?: { open?: boolean }): Promise<AutoLook>;
export function lookAuto(target: string | DatabaseSync, level?: AutoLevel, opts: { open?: boolean } = {}): AutoLook | Promise<AutoLook> {
  if (typeof target !== "string") {
    const settings = autoSettings(target, opts), at = level ?? settings.level;
    const waiting = runAll(waitingForAuto(target)), rules = rulesNow(target);
    return summarizeLook(settings, at, isOpen(opts.open), runAll(classifyAllSteps(waiting, at, rules)));
  }
  return judged(target, level, opts).then((read) => summarizeLook(read.settings, read.level, isOpen(opts.open), read.lines));
}

// ---- a pass ----

/** A line to take in. `again`: the line of the log the owner asks for again, and the waiting line it is part of. */
interface Todo {
  line: AutoCandidate;
  level: AutoLevel;
  staySupport?: StaySupport;
  again?: { accept: number; whole: AutoCandidate };
}
interface Left { todo: Todo; why: Why }

/** Takes lines in, each checked again right before it is written: the owner may have answered or held something since they were read. */
async function takeAll(
  home: string,
  todo: readonly Todo[],
  opts: { pass?: number; stop?: (() => boolean) | undefined; now: string; open?: boolean | undefined },
): Promise<{ taken: number; left: Left[]; stopped: boolean }> {
  let taken = 0, off = false;
  const left: Left[] = [];
  /** Two lines of the log can be one line that waits now: the second goes onto the fact the first made. */
  let facts = new Map<AutoCandidate, { id: number; said: LineWords[] }>();
  let cachedRules: Rules | null = null;
  const stopped = await inSlices(home, todo, {
    stop: () => off || !!opts.stop?.(),
    open: (db, untouched) => {
      if (!cachedRules || !untouched) cachedRules = rulesNow(db);
      return {
        rules: cachedRules,
        on: opts.pass === undefined || autoSettings(db, { open: opts.open }).enabled,
        took: [] as TookIn[],
        left: [] as Left[],
        facts: new Map(facts),
      };
    },
    each: (db, c, one) => {
      if (!c.on) return;
      const took = takeOne(db, c.rules, one, c.facts.get(one.again?.whole ?? one.line), opts);
      if (typeof took === "string") { c.left.push({ todo: one, why: took }); return; }
      c.took.push(took);
      if (one.again && "fact" in took && one.line.candidate === "fact") {
        c.facts.set(one.again.whole, {
          id: took.fact,
          said: [...(c.facts.get(one.again.whole)?.said ?? one.line.fact?.said ?? []), ...one.line.items.flatMap((item) => item.said)],
        });
      }
    },
    close: (db, c) => {
      indexTakenIn(db, c.took);
      if (opts.pass !== undefined) db.prepare("UPDATE auto_passes SET accepted_count = accepted_count + ? WHERE id = ?").run(c.took.length, opts.pass);
    },
    saved: (c) => { off = !c.on; taken += c.took.length; left.push(...c.left); facts = c.facts; },
  });
  return { taken, left, stopped: stopped || off };
}

function takeOne(
  db: DatabaseSync,
  rules: Rules,
  { line, level, staySupport, again }: Todo,
  before: { id: number; said: LineWords[] } | undefined,
  opts: { pass?: number; now: string },
): TookIn | Why {
  if (line.candidate === "tie") {
    const rows: SuggestionRow[] = [];
    for (const item of line.tieItems) {
      const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(item.id) as SuggestionRow | undefined;
      if (!row) return "gone";
      if (row.state !== "waiting") return "answered";
      if (readOf(row) !== item.read) return "changed";
      if (item.said.some((one) => rules.holds(one.source) !== null)) return "held";
      rows.push(row);
    }
    let liveSupport: StaySupport | undefined;
    if (staySupport?.extraSources.length) {
      const kept = staySupport.extraSources.filter((extra) => {
        if (rules.holds(extra.source) !== null) return false;
        const extraRow = db.prepare("SELECT state FROM suggestions WHERE id = ?").get(extra.suggestionId) as { state: string } | undefined;
        return extraRow?.state === "waiting";
      });
      if (kept.length) liveSupport = { extraSources: kept };
    }
    const said = classifyCandidate(line, level, rules, { again: !!again, ...(liveSupport ? { staySupport: liveSupport } : {}) });
    if (typeof said === "string") return said;
    if (said.kind !== "tie" || said.nearId === null || said.farId === null) return "missing_end";
    const took = takeInTieIn(
      db,
      {
        rows,
        nearId: said.nearId,
        farId: said.farId,
        relation: said.relation,
        fromNear: said.fromNear,
        extraSources: said.extraSources.map(({ source, passage, program }) => ({ source, passage, program })),
      },
      { now: opts.now, holds: rules.holds, seq: rules.seq++ },
    );
    const values = [`edge:${took.edge}`, took.made ? 1 : 0, JSON.stringify(took.added), "[]", said.sources, opts.now];
    if (again) {
      db.prepare("UPDATE auto_accepts SET target = ?, made = ?, added = ?, open_dates = ?, sources_count = ?, accepted_at = ?, state = 'active' WHERE id = ?").run(...values, again.accept);
    } else {
      const { lastInsertRowid } = db
        .prepare("INSERT INTO auto_accepts (target, made, added, open_dates, sources_count, accepted_at, pass_id, line_kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(...values, opts.pass!, "tie");
      for (const row of rows) db.prepare("INSERT INTO auto_accept_suggestions (accept_id, suggestion_id) VALUES (?, ?)").run(lastInsertRowid, row.id);
    }
    return took;
  }

  const rows: SuggestionRow[] = [];
  for (const item of line.items) {
    const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(item.id) as SuggestionRow | undefined;
    if (!row) return "gone";
    if (row.state !== "waiting") return "answered";
    if (readOf(row) !== item.read) return "changed";
    if (item.said.some((one) => rules.holds(one.source) !== null)) return "held";
    rows.push(row);
  }
  const filed = line.fact?.row;
  if (filed && JSON.stringify(rules.facts.byId.get(filed.id)?.[0]?.row) !== JSON.stringify(filed)) return "changed";
  if (filed && rules.states({ nodeId: filed.id }).state === "held") return "held";
  const said = classifyCandidate(line, level, rules, {
    again: !!again,
    ...(before ? { factOverride: { id: before.id, confirmed: false, said: before.said } } : {}),
  });
  if (typeof said === "string") return said;
  if (said.kind !== "fact") return "changed";
  const took = takeInIn(db, { rows, fact: before?.id ?? filed?.id ?? null, change: said.change }, { now: opts.now, holds: rules.holds, facts: rules.facts, seq: rules.seq++ });
  const values = [`node:${took.fact}`, took.made ? 1 : 0, JSON.stringify(took.added), JSON.stringify(said.openDates), said.sources, opts.now];
  if (again) db.prepare("UPDATE auto_accepts SET target = ?, made = ?, added = ?, open_dates = ?, sources_count = ?, accepted_at = ?, state = 'active' WHERE id = ?").run(...values, again.accept);
  else {
    const { lastInsertRowid } = db.prepare("INSERT INTO auto_accepts (target, made, added, open_dates, sources_count, accepted_at, pass_id, line_kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(...values, opts.pass!, line.kind);
    for (const row of rows) db.prepare("INSERT INTO auto_accept_suggestions (accept_id, suggestion_id) VALUES (?, ?)").run(lastInsertRowid, row.id);
  }
  return took;
}

/** The twins with a pass that runs in this process. */
const running = new Set<string>();

/**
 * One pass over everything that waits. Each line is whole or not at all, so it can be stopped at any time
 * and another pass goes on from there. One at a time; one whose process is gone is closed first.
 */
export async function runAuto(
  home: string,
  opts: { level?: AutoLevel; now?: string; stop?: () => boolean; open?: boolean } = {},
): Promise<AutoPass> {
  mustBeOpen(opts.open);
  const twin = path.resolve(home), now = opts.now ?? new Date().toISOString();
  if (running.has(twin)) throw new DecisionError("decided", "An automatic pass runs already");
  running.add(twin);
  try {
    const { pass, level } = await writeWhenFree(home, (db) => {
      for (const { id, pid } of db.prepare("SELECT id, pid FROM auto_passes WHERE status = 'running'").all() as Array<{ id: number; pid: number }>) {
        if (pid !== process.pid && alive(pid)) throw new DecisionError("decided", "An automatic pass runs already");
        db.prepare("UPDATE auto_passes SET status = 'stopped', finished_at = ? WHERE id = ?").run(now, id);
      }
      const settings = autoSettings(db, { open: opts.open });
      if (!settings.enabled) throw new DecisionError("decided", "Automatic acceptance is off");
      const at = opts.level ?? settings.level;
      return {
        level: at,
        pass: Number(db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, pid) VALUES (?, ?, ?, ?)").run(now, at, RULE_VERSION, process.pid).lastInsertRowid),
      };
    });
    const todo: Todo[] = (await judged(home, level, { open: opts.open })).lines.flatMap(({ line, said, staySupport }) =>
      typeof said === "string" ? [] : [{ line, level, ...(staySupport ? { staySupport } : {}) }],
    );
    const { taken, stopped } = await takeAll(home, todo, { pass, stop: opts.stop, now, open: opts.open });
    await writeWhenFree(home, (db) => db.prepare("UPDATE auto_passes SET status = ?, finished_at = ? WHERE id = ?").run(stopped ? "stopped" : "done", opts.now ?? new Date().toISOString(), pass));
    return { pass, level, taken, stopped };
  } finally {
    running.delete(twin);
  }
}

// ---- undo, and take in again ----

interface Logged { id: number; target: string; made: number; added: string }
const LOGGED = "SELECT id, target, made, added FROM auto_accepts";
const factOf = (row: Pick<Logged, "target">): number => Number(row.target.slice("node:".length));
const edgeOf = (row: Pick<Logged, "target">): number => Number(row.target.slice("edge:".length));
const suggestionsOf = (db: DatabaseSync, accept: number): number[] =>
  (db.prepare("SELECT suggestion_id AS id FROM auto_accept_suggestions WHERE accept_id = ? ORDER BY suggestion_id").all(accept) as Array<{ id: number }>).map((row) => row.id);
function chosen(db: DatabaseSync, which: AutoWhich, state: "active" | "undone"): Logged[] {
  const [where, args] = "line" in which ? (["id = ?", [which.line]] as const) : "pass" in which ? (["pass_id = ?", [which.pass]] as const) : (["1", []] as const);
  return db.prepare(`${LOGGED} WHERE ${where} AND state = ? ORDER BY id DESC`).all(...args, state) as unknown as Logged[];
}
/** Several reads of a twin that need no write. */
function reading<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
}

/**
 * Takes back what passes took in; later passes leave it alone until takeAgain(). A fact or tie a pass made goes in
 * one press, with every later line that rests on it. What the owner has worked on since stays, and is named.
 */
export async function undoAuto(home: string, which: AutoWhich, opts: { stop?: () => boolean; open?: boolean } = {}): Promise<AutoUndo> {
  mustBeOpen(opts.open);
  const undone: number[] = [], kept: LeftLine[] = [];
  const stopped = await inSlices(home, reading(home, (db) => chosen(db, which, "active").map((row) => row.id)), {
    stop: opts.stop,
    open: (db) => {
      const holds = sourceHolds(db);
      return { holds, states: statesFor(db, holds), took: [] as TookIn[], undone: [] as number[], kept: [] as LeftLine[] };
    },
    each: (db, c, id) => {
      const row = db.prepare(`${LOGGED} WHERE id = ? AND state = 'active'`).get(id) as Logged | undefined;
      if (!row) return; // It went with a line it rested on.
      const lines = row.made ? (db.prepare(`${LOGGED} WHERE target = ? AND state = 'active' ORDER BY id`).all(row.target) as unknown as Logged[]) : [row];
      const added = lines.flatMap((line) => JSON.parse(line.added) as number[]);
      const took: TookIn = row.target.startsWith("edge:")
        ? { edge: edgeOf(row), made: !!row.made, added }
        : { fact: factOf(row), made: !!row.made, added };
      const reason = workedOnSince(db, took);
      if (reason) {
        c.kept.push({ id, name: nameOfAccept(db, { id: row.id, target: row.target, state: "active" }, c), reason });
        return;
      }
      undoTakenInIn(db, took, lines.flatMap((line) => suggestionsOf(db, line.id)));
      for (const line of lines) db.prepare("UPDATE auto_accepts SET state = 'undone', added = '[]' WHERE id = ?").run(line.id);
      c.took.push(took);
      c.undone.push(...lines.map((line) => line.id));
    },
    close: (db, c) => indexUndone(db, c.took),
    saved: (c) => { undone.push(...c.undone); kept.push(...c.kept); },
  });
  return { undone, kept, stopped };
}

/**
 * The owner asks for undone lines again: the same set, and everything is checked anew. What is held, forgotten,
 * refused or no longer has enough sources stays out, and is named.
 */
export async function takeAgain(home: string, which: AutoWhich, opts: { now?: string; stop?: () => boolean; open?: boolean } = {}): Promise<AutoAgain> {
  mustBeOpen(opts.open);
  const asked = reading(home, (db) => {
    const targets = [...new Set(chosen(db, which, "undone").map((row) => row.target))];
    // What went in one press comes back in one.
    const rows = db.prepare("SELECT a.id, p.level FROM auto_accepts a JOIN auto_passes p ON p.id = a.pass_id WHERE a.state = 'undone' AND a.target IN (SELECT value FROM json_each(?)) ORDER BY a.id").all(JSON.stringify(targets)) as Array<{ id: number; level: AutoLevel }>;
    return rows.map((row) => ({ ...row, ids: new Set(suggestionsOf(db, row.id)) }));
  });
  if (!asked.length) return { taken: 0, left: [], stopped: false };
  const waiting = new Map<number, { line: AutoCandidate; staySupport?: StaySupport }>();
  for (const entry of (await judged(home, undefined, { open: opts.open })).lines) {
    const ids = entry.line.candidate === "tie" ? entry.line.tieItems.map((ti) => ti.id) : entry.line.items.map((it) => it.id);
    for (const id of ids) waiting.set(id, { line: entry.line, ...(entry.staySupport ? { staySupport: entry.staySupport } : {}) });
  }
  const todo: Todo[] = [], out: Array<{ id: number; why: Why }> = [];
  reading(home, (db) => {
    for (const { id, level, ids } of asked) {
      const found = [...ids].map((one) => waiting.get(one)).find((entry) => entry !== undefined);
      if (found) {
        const whole = found.line;
        const subset: AutoCandidate =
          whole.candidate === "tie"
            ? { ...whole, tieItems: whole.tieItems.filter((item) => ids.has(item.id)) }
            : { ...whole, items: whole.items.filter((item) => ids.has(item.id)) };
        todo.push({ line: subset, level, ...(found.staySupport ? { staySupport: found.staySupport } : {}), again: { accept: id, whole } });
        continue;
      }
      const states = (db.prepare("SELECT state FROM suggestions WHERE id IN (SELECT value FROM json_each(?))").all(JSON.stringify([...ids])) as Array<{ state: string }>).map((row) => row.state);
      out.push({ id, why: !states.length ? "gone" : states.includes("no") ? "refused" : states.includes("yes") ? "answered" : "held" });
    }
  });
  todo.sort((a, b) => {
    const [ta, ra] = candidateOrder(a.line);
    const [tb, rb] = candidateOrder(b.line);
    return ta - tb || ra - rb;
  });
  const { taken, left, stopped } = await takeAll(home, todo, { stop: opts.stop, now: opts.now ?? new Date().toISOString(), open: opts.open });
  out.push(...left.map(({ todo: one, why }) => ({ id: one.again!.accept, why })));
  return {
    taken,
    stopped,
    left: reading(home, (db) => {
      const holds = sourceHolds(db), states = statesFor(db, holds);
      const getRow = db.prepare("SELECT id, target, state FROM auto_accepts WHERE id = ?");
      return out.map(({ id, why }) => {
        const row = getRow.get(id) as { id: number; target: string; state: "active" | "undone" } | undefined;
        return { id, name: row ? nameOfAccept(db, row, { holds, states }) : null, reason: WHY[why] };
      });
    }),
  };
}

// ---- the log ----

/** All suggestions linked to an undone log line, only when NONE of their sources is held. */
function unheldUndoneChange(db: DatabaseSync, holds: Holds, acceptId: number): Change | null {
  const rows = db.prepare("SELECT s.* FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id = ? ORDER BY s.id").all(acceptId) as unknown as SuggestionRow[];
  if (!rows.length) return null;
  for (const row of rows) {
    const listed = JSON.parse(row.sources ?? "[]") as Array<{ source: string }>;
    const sources = listed.length ? listed.map((one) => one.source) : [row.from_source];
    if (sources.some((source) => holds(source) !== null)) return null;
  }
  return JSON.parse(rows[0]!.what) as Change;
}

/**
 * Reads a log line's name live (D51, D81):
 * - active: from the target (`node:<id>` or `edge:<id>`) while it is there and unheld;
 * - undone: from its linked suggestions, and only while none of their sources is held;
 * - else null.
 */
export function nameOfAccept(
  db: DatabaseSync,
  row: { id: number; target: string; state?: "active" | "undone" },
  ctx?: { holds?: Holds; states?: ReturnType<typeof statesFor> },
): string | null {
  const state =
    row.state ??
    (db.prepare("SELECT state FROM auto_accepts WHERE id = ?").get(row.id) as { state: "active" | "undone" } | undefined)?.state;
  if (!state) return null;
  const holds = ctx?.holds ?? sourceHolds(db);
  if (state !== "undone") {
    const states = ctx?.states ?? statesFor(db, holds);
    if (row.target.startsWith("node:")) {
      const nodeId = Number(row.target.slice(5));
      if (!Number.isSafeInteger(nodeId)) return null;
      const node = db.prepare("SELECT name FROM career_nodes WHERE id = ?").get(nodeId) as { name: string } | undefined;
      if (!node || states({ nodeId }).state === "held") return null;
      return node.name;
    }
    if (row.target.startsWith("edge:")) {
      const edgeId = Number(row.target.slice(5));
      if (!Number.isSafeInteger(edgeId)) return null;
      const edge = db.prepare(
        "SELECT e.from_id, e.to_id, f.name AS from_name, t.name AS to_name FROM career_edges e JOIN career_nodes f ON f.id = e.from_id JOIN career_nodes t ON t.id = e.to_id WHERE e.id = ?",
      ).get(edgeId) as { from_id: number; to_id: number; from_name: string; to_name: string } | undefined;
      if (!edge) return null;
      if (
        states({ edgeId }).state === "held" ||
        states({ nodeId: Number(edge.from_id) }).state === "held" ||
        states({ nodeId: Number(edge.to_id) }).state === "held"
      ) return null;
      return `${edge.from_name} — ${edge.to_name}`;
    }
    return null;
  }
  const first = unheldUndoneChange(db, holds, row.id);
  if (!first) return null;
  return first.do === "tie" ? `${first.name} — ${first.to.name}` : first.name;
}

function employerOfNode(nodeId: number, states: ReturnType<typeof statesFor>, facts: FactIdentities): string | null {
  const entry = facts.byId.get(nodeId)?.[0];
  if (!entry) return null;
  if (entry.row.kind === "employer") {
    const st = states({ nodeId }).state;
    return st !== "held" && st !== "denied" ? entry.row.name : null;
  }
  const key = entry.identity.employer;
  if (key?.startsWith("node:")) {
    const empId = Number(key.slice(5));
    const empState = Number.isSafeInteger(empId) ? states({ nodeId: empId }).state : "denied";
    if (empState !== "held" && empState !== "denied") {
      const empName = facts.byId.get(empId)?.[0]?.row.name;
      if (empName) return empName;
    }
  } else {
    const fromFacts = employerOf(nodeId, facts);
    if (fromFacts) return fromFacts;
  }
  try {
    const attrs = JSON.parse(entry.row.attributes) as Record<string, unknown>;
    return typeof attrs.suggestionEmployer === "string" ? attrs.suggestionEmployer : null;
  } catch {
    return null;
  }
}

function employerOfAccept(
  db: DatabaseSync,
  row: { id: number; target: string; line_kind: string; state: "active" | "undone" },
  holds: Holds,
  states: ReturnType<typeof statesFor>,
  facts: FactIdentities,
): string | null {
  if (row.line_kind === "employer") return null;
  if (row.state !== "undone") {
    if (row.target.startsWith("node:")) {
      return employerOfNode(Number(row.target.slice(5)), states, facts);
    }
    if (row.target.startsWith("edge:")) {
      const edgeId = Number(row.target.slice(5));
      const edge = db.prepare("SELECT from_id, to_id FROM career_edges WHERE id = ?").get(edgeId) as { from_id: number; to_id: number } | undefined;
      if (!edge) return null;
      return employerOfNode(Number(edge.from_id), states, facts) ?? employerOfNode(Number(edge.to_id), states, facts);
    }
    return null;
  }
  const first = unheldUndoneChange(db, holds, row.id);
  if (!first) return null;
  if (first.do === "tie") {
    return first.to.kind === "employer" ? first.to.name : first.to.employer ?? first.employer ?? null;
  }
  return first.do === "fact" ? first.employer ?? null : null;
}

/** The switch and the log, newest first, a page of lines at a time. */
export function autoLog(db: DatabaseSync, opts: { before?: number; limit?: number; open?: boolean } = {}): AutoLog {
  const limit = opts.limit ?? 50, holds = sourceHolds(db), states = statesFor(db, holds), facts = factIdentities(db);
  const rows = db
    .prepare("SELECT id, pass_id, line_kind, state, target, sources_count, open_dates, accepted_at FROM auto_accepts WHERE id < ? ORDER BY id DESC LIMIT ?")
    .all(opts.before ?? Number.MAX_SAFE_INTEGER, limit + 1) as Array<{
    id: number;
    pass_id: number;
    line_kind: string;
    state: "active" | "undone";
    target: string;
    sources_count: number;
    open_dates: string;
    accepted_at: string;
  }>;
  const lines = rows.slice(0, limit).map((row): AutoLogLine => {
    const name = nameOfAccept(db, row, { holds, states });
    const link =
      row.state !== "active"
        ? null
        : row.target.startsWith("node:")
          ? `sosia:fact/${factOf(row)}`
          : row.target.startsWith("edge:")
            ? `sosia:edge/${edgeOf(row)}`
            : null;
    return {
      id: row.id,
      pass: row.pass_id,
      kind: row.line_kind,
      state: row.state,
      link,
      name,
      employer: name === null ? null : employerOfAccept(db, row, holds, states, facts),
      sources: row.sources_count,
      openDates: JSON.parse(row.open_dates) as string[],
      at: row.accepted_at,
    };
  });
  const passes = db
    .prepare(
      `SELECT id, started_at AS startedAt, finished_at AS finishedAt, level, rule_version AS ruleVersion, accepted_count AS accepted, status,
      (SELECT count(*) FROM auto_accepts a WHERE a.pass_id = p.id AND a.state = 'active') AS inUse FROM auto_passes p ORDER BY id DESC LIMIT 50`,
    )
    .all() as unknown as AutoLogPass[];
  return {
    ...autoSettings(db, opts),
    open: isOpen(opts.open),
    passes: passes.map((pass) => ({ ...pass })),
    lines,
    next: rows.length > limit ? lines.at(-1)!.id : null,
  };
}
