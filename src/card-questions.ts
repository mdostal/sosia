// Card questions and their answers (story rt-64b, PANT-4858).
// Finds what sources disagree on for a job-card line, saves the owner's answer with atomic undo,
// and keeps "later" and "unknown". Never stores paper words in question_answers; reads labels live
// through the hold check (D30, D71, D81, D84).
import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { CareerLine, Place } from "./career-cards.ts";
import { careerCards } from "./career-cards.ts";
import { type End, endsAnswered } from "./answers-taken.ts";
import { giveBackIn } from "./auto-accept.ts";
import { cameWith, yesSince } from "./came-with.ts";
import { datesSaid, stillSaid } from "./said-before.ts";
import { certificateKey, certificateNameKey } from "./certificates.ts";
import { datesDisagree, sharedDate, titleRelation, type TitleClaim } from "./conflicts.ts";
import { sourceKeyOf } from "./distinct-sources.ts";
import { heldOnRecord } from "./evidence-held.ts";
import { namesOne } from "./held-names.ts";
import { containsText } from "./said-in.ts";
import { careerNodeKey, type CareerNodeKind } from "./graph/index.ts";
import { datesOf } from "./graph/dates.ts";
import { type EvidenceHolds, evidenceHolds, evidenceSetAside } from "./held.ts";
import { sourceNames } from "./owner.ts";
import { type Holds, sourceHolds } from "./recording-hold.ts";
import {
  acceptLineIn,
  acceptTie,
  type Change,
  DecisionError,
  refuseOneIn,
  reindexFact,
  type Said,
  saidFreely,
  type SuggestionRow,
  keepCertificatesOne,
  LATER_RESTS,
  takeBackIn,
  write,
} from "./record.ts";
import { edgesShown, factHidden, statesFor, type Piece, type Stated } from "./state.ts";
import { type Asked, type ChoiceSaid, dateChoice, datesChosen, datesTogether, isDateChoice, isOwnDates, type OwnDates, ownDatesAnswer, ownDatesIn, type PaperDates, yearsAsked } from "./date-choice.ts";
import { valuePrint } from "./join-fill.ts";
import { type FactsShown, factsShown } from "./fact-shown.ts";
import { type Covered, giveSawBack, sawOf } from "./owner-saw.ts";
import { datesPrint, employerSpellingPrint, oneOrTwoPrint, sourceNoPrint, versionPrint, whichStayPrint } from "./question-prints.ts";
import { ANSWER, nameValue, type Sides, sidesOf } from "./question-sides.ts";
import { keepName, keepNamesOf } from "./kept-names.ts";
import { employerOf, type FactIdentities, factIdentities, firstDay, type FactRow, normalizedDates, splitGluedRole, startsMeet } from "./suggestion-identity.ts";
import { factStays, LATER_RESTS_ON_LINE, staysBecause, YES_FIRST } from "./stays-because.ts";
import { everForgotten } from "./own-marks.ts";
import { dropFact } from "./yes-went.ts";
import { activeJoinedSources, joinedInto } from "./joined.ts";
import type { Tie } from "./ties.ts";

export type QuestionKind = "dates" | "one_or_two" | "employer_spelling" | "source_no" | "version" | "which_stay";

export interface QuestionChoice {
  choice: string;
  label: string;
  sources: Place[];
  /** Of "dates": it stands on file, and none of these papers names the year. */
  unsaid?: true;
  /** Of "dates": what the owner answered before a paper gave another year. */
  yours?: true;
}

export interface Question {
  /** Key of the card line as it was shown (`line.key`). */
  print: string;
  kind: QuestionKind;
  /** One-way print of the question: stable when another paper says the same, changes when a new value arrives. */
  question: string;
  choices: QuestionChoice[];
  /** Of "dates" only: which end the sources differ on. */
  ends?: "start" | "end" | "both";
}

export interface AnswerQuestionInput {
  print: string;
  question: string;
  /** One of its choices, or "unknown" or "later". */
  choice?: string;
  /** Instead of a choice: the dates the owner typed, for exactly the ends that were asked about. */
  dates?: OwnDates;
}

export interface AnswerQuestionResult {
  print: string;
  state: "answered" | "later";
}

export type CardQuestionErrorCode = "changed" | "decided" | "not_found" | "bad_request";

/** Fixed-message errors for card questions; never carry words of any paper. */
export class CardQuestionError extends Error {
  readonly code: CardQuestionErrorCode;
  constructor(code: CardQuestionErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface QuestionAnswerRow {
  question: string;
  kind: QuestionKind;
  about: string | null;
  answer: string | null;
  suggestion_ids: string;
  undo: string | null;
  state: "answered" | "later";
  answered_at: string;
}

interface QuestionUndo {
  /** Who gave each side of the question. Forgetting leaves these as well. */
  sides?: Sides;
  kind: QuestionKind;
  shownPrint: string;
  afterPrint: string;
  later?: true;
  waitingIds?: number[];
  seqBefore?: number;
  factId?: number;
  prevFrom?: string | null;
  prevTo?: string | null;
  /** The ends of the dates the card asked about and the choice gave a date for. Forgetting leaves these two words of an undo it clears (forget-twin.ts). */
  ends?: Array<"from" | "to">;
  /** Of "dates": the ends it was about, also when they do not know. Forgetting leaves these. */
  asked?: End[];
  /** The facts a pass made of its line with this answer (answers-taken.ts), and the ends its sources differ on without it. */
  taken?: number[];
  open?: End[];
  covers?: End[];
  /** A print of each date they picked, never the date, and who gave it: what they said counts as long as one of those is left. Forgetting leaves these too. */
  picked?: { from?: string; to?: string };
  said?: ChoiceSaid;
  /** The owner typed the dates: `picked` prints them, and no source has to go on giving them. Forgetting leaves this too. */
  own?: true;
  /** Their date stands on the fact now, so the same papers raise the question under this other print. It is answered as well. */
  also?: string;
  /** What the question rested on, in ids, so a receipt goes when one of those papers is held since (`answersShown`). `at`: the firm named beside it. `held`: a print of each source that was held already. */
  rests?: Rests & { at?: number; held?: string[] };
  /** Of "dates": who gave the years that stood beside each other, in ids. Forgetting leaves those that stay: what they gave is nothing new. */
  seen?: ChoiceSaid;
  prevUpdatedAt?: string | null;
  /** What the owner's yeses covered of the details this answer changes: which ones and how much of them, never a word (owner-saw.ts). */
  saw?: Covered[];
  /** Of "version": who gives the name the fact had: a suggestion, or a passage of its own (evidence id, where it starts, how long it is). */
  oldNameFrom?: number | null;
  oldNameIn?: readonly [number, number, number];
  /** That name itself, only where no passage of the fact has it. It goes when a paper of the fact is forgotten (forget-twin.ts). */
  oldName?: string;
  renamed?: true;
  aliasCountBefore?: number;
  aliasCountAfter?: number;
  renamedFromAliasIndex?: number;
  refusedIds?: number[];
  setAsideIds?: number[];
  invalidatedFactId?: number;
  takeBack?: number[];
  stayId?: number;
}

export interface PreloadedLiveRow {
  row: SuggestionRow;
  said: Said;
}

export interface PreloadedQuestionInput {
  holds: Holds;
  sourceKey: ReturnType<typeof sourceKeyOf>;
  liveById: ReadonlyMap<number, PreloadedLiveRow>;
  gone?: ReadonlySet<number>;
}

/** Pre-loaded read context so careerCards() can evaluate questions for many lines without repeating setup queries. */
export interface QuestionContext {
  holds: Holds;
  evHolds: EvidenceHolds;
  aside: Set<number>;
  nameOf: ReturnType<typeof sourceNames>;
  sourceKey: ReturnType<typeof sourceKeyOf>;
  states: (piece: Piece) => Stated;
  shows: (edgeId: number) => boolean;
  facts: FactIdentities;
  /** What may be shown of a fact while one of its papers is held. */
  details: FactsShown;
  answers: Map<string, QuestionAnswerRow>;
  spellingClusters: EmployerSpellingCluster[];
  waitingDenials: WaitingDenialRow[];
  liveById: Map<number, PreloadedLiveRow>;
  liveSuggestionCache: Map<number, LiveSuggestion>;
  evidenceStmt: ReturnType<DatabaseSync["prepare"]>;
}

interface WaitingDenialRow {
  id: number;
  kind: CareerNodeKind;
  nameKey: string;
  employerGroup: string | null;
  places: Place[];
}

export interface EmployerSpellingOption {
  key: string;
  label: string;
  nodeId: number | null;
  suggestionIds: number[];
  places: Place[];
}

export interface EmployerSpellingCluster {
  core: string;
  question: string;
  options: EmployerSpellingOption[];
  suggestionIds: number[];
  answered: QuestionAnswerRow | null;
}

const CORP_SUFFIX = new Set([
  "co",
  "company",
  "corp",
  "corporation",
  "inc",
  "incorporated",
  "ltd",
  "limited",
  "llc",
  "llp",
  "lp",
  "plc",
  "gmbh",
  "ag",
  "sa",
  "bv",
  "nv",
  "pty",
  "group",
  "holdings",
  "holding",
  "international",
  "intl",
  "global",
  "partners",
  "associates",
  "enterprises",
  "industries",
]);

const NEAR_KINDS = new Set<string>(["skill", "concept", "methodology"]);
const SCOPED_FACT_KINDS = new Set<string>(["role", "project", "outcome"]);

function singularWord(word: string): string {
  if (!/^\p{L}{4,}$/u.test(word) || /(?:ss|us|is|ops)$/.test(word)) return word;
  if (/(?:ch|sh|ss|x)es$/.test(word)) return word.slice(0, -2);
  return word.endsWith("ies") ? `${word.slice(0, -3)}y` : word.replace(/s$/, "");
}

/** Core normalized tokens of an employer name for spotting likely spelling variants (e.g. Gullwing Ferries / Gullwing Ferry Co). */
export function employerCore(name: string): string {
  const words = careerNodeKey("employer", name).split(" ").filter(Boolean);
  if (!words.length) return "";
  const trimmed = words.filter((word) => !CORP_SUFFIX.has(word));
  const kept = trimmed.length ? trimmed : words;
  return kept.map(singularWord).join(" ");
}

const sortedUnique = <T extends string | number>(values: Iterable<T>): T[] =>
  [...new Set(values)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

export { datesPrint, employerSpellingPrint, oneOrTwoPrint, sourceNoPrint, versionPrint, whichStayPrint } from "./question-prints.ts";

/** Picks the single canonical option of an answered employer_spelling cluster that folded spellings together. */
export function answeredClusterPrimary(cluster: EmployerSpellingCluster): EmployerSpellingOption | null {
  const ans = cluster.answered;
  if (!ans || ans.state !== "answered" || !ans.answer) return null;
  if (ans.answer !== "same" && !ans.answer.startsWith("s") && !ans.answer.startsWith("node:")) return null;
  const existingNode = cluster.options.find((o) => o.nodeId !== null);
  const chosenOpt = ans.answer.startsWith("s")
    ? cluster.options.find((o) => o.suggestionIds.includes(Number(ans.answer!.slice(1))))
    : ans.answer.startsWith("node:")
      ? cluster.options.find((o) => o.nodeId === Number(ans.answer!.slice(5)))
      : undefined;
  return existingNode ?? chosenOpt ?? cluster.options[0] ?? null;
}

/**
 * Resolves the canonical employer scope key shared by career-cards.ts and card-questions.ts:
 * existing employer node (including aliases) first, then answered employer_spelling primary, else normalized key.
 */
export function canonicalEmployerScopeKey(empName: string | null | undefined, ctx: QuestionContext): string {
  if (!empName) return "";
  const raw = careerNodeKey("employer", empName);
  if (!raw) return "";
  const resolved = ctx.facts.employerKeys.get(raw);
  if (resolved?.startsWith("node:")) {
    const nodeId = Number(resolved.slice(5));
    const node = ctx.facts.byId.get(nodeId)?.[0]?.row;
    if (node && !node.invalidated_at && !factHidden(ctx.states, nodeId)) return careerNodeKey("employer", node.name);
  }
  for (const cluster of ctx.spellingClusters) {
    const primary = answeredClusterPrimary(cluster);
    if (!primary) continue;
    if (cluster.options.some((o) => o.key === raw)) {
      if (primary.nodeId !== null) {
        const node = ctx.facts.byId.get(primary.nodeId)?.[0]?.row;
        if (node && !node.invalidated_at && !factHidden(ctx.states, primary.nodeId)) return careerNodeKey("employer", node.name);
      }
      return primary.key;
    }
  }
  return raw;
}

/** Deduplicated role title claim bucket keyed by (title, fromYear, toYear) with its set of distinct sources. */
export interface TitleClaimTuple {
  title: string;
  from?: string;
  to?: string;
  sources: Set<string>;
}

/** Adds one role title claim into a (title, fromYear, toYear) tuple map so pairwise checks stay O(tuples^2). */
export function addTitleClaimTuple(
  map: Map<string, TitleClaimTuple>,
  title: string,
  source: string,
  from?: string | null,
  to?: string | null,
): void {
  const fy = from?.slice(0, 4) ?? "";
  const ty = to?.slice(0, 4) ?? "";
  const key = `${title.trim().toLowerCase()}|${fy}|${ty}`;
  let entry = map.get(key);
  if (!entry) {
    entry = {
      title,
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      sources: new Set(),
    };
    map.set(key, entry);
  }
  entry.sources.add(source);
}

function sharesAnySource(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const s of small) if (big.has(s)) return true;
  return false;
}

function hasDistinctSources(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size === 0 || b.size === 0) return false;
  if (a.size > 1 || b.size > 1) return true;
  const [onlyA] = a;
  const [onlyB] = b;
  return onlyA !== onlyB;
}

/** Evaluates whether any source pair across two (title, fromYear, toYear) tuples yields `want` under titleRelation. */
export function pairHasTitleRelation(
  a: TitleClaimTuple,
  b: TitleClaimTuple,
  want: "one_name" | "promotion" | "one_or_two",
): boolean {
  if (sharesAnySource(a.sources, b.sources)) {
    const rel = titleRelation(
      { title: a.title, source: "same", ...(a.from ? { from: a.from } : {}), ...(a.to ? { to: a.to } : {}) },
      { title: b.title, source: "same", ...(b.from ? { from: b.from } : {}), ...(b.to ? { to: b.to } : {}) },
    );
    if (rel === want) return true;
  }
  if (hasDistinctSources(a.sources, b.sources)) {
    const rel = titleRelation(
      { title: a.title, source: "a", ...(a.from ? { from: a.from } : {}), ...(a.to ? { to: a.to } : {}) },
      { title: b.title, source: "b", ...(b.from ? { from: b.from } : {}), ...(b.to ? { to: b.to } : {}) },
    );
    if (rel === want) return true;
  }
  return false;
}

function hasQuestionAnswersTable(db: DatabaseSync): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'question_answers'").get());
}

/** Reads all rows from question_answers (empty map on older pre-format-10 databases). */
export function readQuestionAnswers(db: DatabaseSync): Map<string, QuestionAnswerRow> {
  const map = new Map<string, QuestionAnswerRow>();
  if (!hasQuestionAnswersTable(db)) return map;
  for (const row of db.prepare("SELECT * FROM question_answers").all() as unknown as QuestionAnswerRow[]) {
    map.set(row.question, row);
  }
  for (const row of [...map.values()]) {
    const also = row.undo?.includes('"also"') ? (JSON.parse(row.undo) as QuestionUndo).also : undefined;
    if (also && map.get(also)?.state !== "answered") map.set(also, row);
  }
  return map;
}

function dedupePlaces(places: readonly Place[]): Place[] {
  const out = new Map<string, Place>();
  for (const p of places) {
    const k = JSON.stringify([p.link, p.passage, Boolean(p.against)]);
    if (!out.has(k)) out.set(k, p);
  }
  return [...out.values()];
}

function currentMaxSeq(db: DatabaseSync): number {
  const row = db
    .prepare("SELECT COALESCE(MAX(CAST(json_extract(undo, '$.seq') AS INTEGER)), 0) AS m FROM suggestions WHERE undo IS NOT NULL")
    .get() as { m: number };
  return Number(row.m ?? 0);
}

function parseAttr(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Finds all un-aliased employer spelling clusters (2+ distinct employer keys sharing an employerCore). */
export function findEmployerSpellingClusters(
  db: DatabaseSync,
  holds: Holds,
  evHolds: EvidenceHolds,
  aside: ReadonlySet<number>,
  nameOf: ReturnType<typeof sourceNames>,
  facts: FactIdentities,
  answers: ReadonlyMap<string, QuestionAnswerRow>,
  preloadedLive?: ReadonlyMap<number, PreloadedLiveRow>,
  evidenceStmt?: ReturnType<DatabaseSync["prepare"]>,
  states?: (piece: Piece) => Stated,
): EmployerSpellingCluster[] {
  const stateOf = states ?? statesFor(db, holds);
  // Map each resolved employer group (node:<id> if on file, else careerNodeKey("employer", name)) to its live spellings & sources.
  interface EmpEntry {
    groupKey: string;
    canonicalKey: string;
    label: string;
    labelCounts: Map<string, number>;
    nodeId: number | null;
    suggestionIds: Set<number>;
    places: Place[];
  }
  const byGroup = new Map<string, EmpEntry>();
  const ensure = (groupKey: string, label: string, nodeId: number | null): EmpEntry => {
    let entry = byGroup.get(groupKey);
    if (!entry) {
      entry = {
        groupKey,
        canonicalKey: careerNodeKey("employer", label),
        label,
        labelCounts: new Map(),
        nodeId,
        suggestionIds: new Set(),
        places: [],
      };
      byGroup.set(groupKey, entry);
    }
    entry.labelCounts.set(label, (entry.labelCounts.get(label) ?? 0) + 1);
    if (nodeId !== null && entry.nodeId === null) {
      entry.nodeId = nodeId;
      entry.label = label;
      entry.canonicalKey = careerNodeKey("employer", label);
    }
    return entry;
  };

  // Active employer nodes on file (must be visible and have at least one free evidence piece or waiting suggestion).
  const evStmt = evidenceStmt ?? db.prepare("SELECT id, source, source_kind, passage, stance FROM career_evidence WHERE target = ? ORDER BY id");
  for (const [first] of facts.byId.values()) {
    const { row } = first!;
    if (row.invalidated_at || row.kind !== "employer" || factHidden(stateOf, row.id)) continue;
    const pieces = evStmt.all(`node:${row.id}`) as Array<{ id: number; source: string; source_kind: string; passage: string; stance: string | null }>;
    const freePlaces: Place[] = [];
    for (const piece of pieces) {
      if (aside.has(piece.id) || piece.stance === "denies" || /^sosia:(?:suggestion|fact)\//.test(piece.source) || evHolds(piece) !== null) continue;
      freePlaces.push({
        link: piece.source.startsWith("sosia:") ? piece.source : `sosia:evidence/${piece.id}`,
        name: nameOf(piece.source),
        passage: piece.passage,
      });
    }
    if (!freePlaces.length && row.confirmation_state !== "owner_confirmed") continue;
    const entry = ensure(`node:${row.id}`, row.name, row.id);
    entry.places.push(...freePlaces);
  }

  // Waiting suggestions naming an employer (directly or via role/project/outcome/client/tie).
  const consumeLive = (row: SuggestionRow, free: Said): void => {
    const { change, sources } = free;
    let empName: string | null = null;
    if (change.do === "fact") {
      empName = change.kind === "employer" ? change.name : change.employer ?? null;
    } else if (change.do === "tie") {
      empName = change.to.kind === "employer" ? change.to.name : change.to.employer ?? change.employer ?? null;
    }
    if (!empName) return;
    const empKey = careerNodeKey("employer", empName);
    const resolved = facts.employerKeys.get(empKey) ?? empKey;
    const rawNodeId = resolved.startsWith("node:") ? Number(resolved.slice(5)) : null;
    const nodeId = rawNodeId !== null && !factHidden(stateOf, rawNodeId) ? rawNodeId : null;
    const nodeRow = nodeId !== null ? facts.byId.get(nodeId)?.[0]?.row : undefined;
    const entry = ensure(nodeId !== null ? `node:${nodeId}` : empKey, nodeRow?.name ?? empName, nodeId);
    entry.suggestionIds.add(row.id);
    for (const s of sources) {
      entry.places.push({
        link: /^(?:sosia:|https?:)/.test(s.source) ? s.source : `sosia:suggestion/${row.id}`,
        name: nameOf(s.source),
        passage: s.passage,
      });
    }
  };

  if (preloadedLive) {
    for (const { row, said } of preloadedLive.values()) {
      if (said.change.do !== "fact" && said.change.do !== "tie") continue;
      consumeLive(row, said);
    }
  } else {
    const waitingRows = db.prepare("SELECT * FROM suggestions WHERE state = 'waiting' ORDER BY id").all() as unknown as SuggestionRow[];
    for (const row of waitingRows) {
      let raw: { do?: unknown };
      try {
        raw = JSON.parse(row.what) as { do?: unknown };
      } catch {
        continue;
      }
      if (raw.do !== "fact" && raw.do !== "tie") continue;
      const free = saidFreely(row, holds);
      if (free) consumeLive(row, free);
    }
  }

  // Finalize most-common label for suggestion-only employer groups.
  for (const entry of byGroup.values()) {
    if (entry.nodeId === null && entry.labelCounts.size > 0) {
      entry.label = [...entry.labelCounts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
      entry.canonicalKey = careerNodeKey("employer", entry.label);
    }
  }

  // Group distinct employer groups by employerCore.
  const byCore = new Map<string, EmpEntry[]>();
  for (const entry of byGroup.values()) {
    if (!entry.suggestionIds.size && !entry.places.length) continue;
    const core = employerCore(entry.label);
    if (!core) continue;
    const list = byCore.get(core);
    if (list) list.push(entry);
    else byCore.set(core, [entry]);
  }

  const clusters: EmployerSpellingCluster[] = [];
  for (const [core, entries] of byCore) {
    if (entries.length < 2) continue;
    // Must have at least 2 distinct normalized keys (already guaranteed since each un-aliased key is its own group,
    // and aliased names already collapsed into one `node:<id>` group!).
    const distinctKeys = new Set(entries.map((e) => e.canonicalKey));
    if (distinctKeys.size < 2) continue;
    // Must involve at least one waiting suggestion (settled confirmed nodes on file with no waiting work are not on cards).
    const allSuggestionIds = sortedUnique(entries.flatMap((e) => [...e.suggestionIds]));
    if (!allSuggestionIds.length) continue;

    const options: EmployerSpellingOption[] = entries
      .map((e) => ({
        key: e.canonicalKey,
        label: e.label,
        nodeId: e.nodeId,
        suggestionIds: sortedUnique(e.suggestionIds),
        places: dedupePlaces(e.places),
      }))
      .sort((a, b) => {
        const aMin = a.suggestionIds[0] ?? Number.MAX_SAFE_INTEGER;
        const bMin = b.suggestionIds[0] ?? Number.MAX_SAFE_INTEGER;
        return aMin - bMin || (a.key < b.key ? -1 : 1);
      });

    const question = employerSpellingPrint(options.map((o) => o.key));
    const answered = answers.get(question) ?? null;
    clusters.push({ core, question, options, suggestionIds: allSuggestionIds, answered });
  }
  return clusters;
}

function readWaitingDenials(
  nameOf: ReturnType<typeof sourceNames>,
  facts: FactIdentities,
  liveById: ReadonlyMap<number, PreloadedLiveRow>,
): WaitingDenialRow[] {
  const out: WaitingDenialRow[] = [];
  for (const { row, said } of liveById.values()) {
    const { change, sources } = said;
    if (change.do !== "evidence" || change.stance !== "denies") continue;
    const nk = change.kind === "certification" ? certificateNameKey(change.name) : careerNodeKey(change.kind, change.name);
    const employerGroup = change.kind === "employer" ? facts.employerKeys.get(nk) ?? nk : null;
    const places: Place[] = sources.map((s) => ({
      link: /^(?:sosia:|https?:)/.test(s.source) ? s.source : `sosia:suggestion/${row.id}`,
      name: nameOf(s.source),
      passage: s.passage,
      against: true,
    }));
    out.push({ id: row.id, kind: change.kind, nameKey: nk, employerGroup, places });
  }
  return out;
}

/** Builds a shared read context for evaluating conflicts across a whole card or batch of lines. */
export function buildQuestionContext(db: DatabaseSync, preloaded?: PreloadedQuestionInput): QuestionContext {
  const holds = preloaded?.holds ?? sourceHolds(db);
  const evHolds = evidenceHolds(db, holds);
  const aside = evidenceSetAside(db);
  const nameOf = sourceNames(db);
  const sourceKey = preloaded?.sourceKey ?? sourceKeyOf(db);
  const states = statesFor(db, holds);
  const shows = edgesShown(db, "owner", undefined, states);
  const facts = factIdentities(db, shows, states);
  const answers = readQuestionAnswers(db);
  const evidenceStmt = db.prepare("SELECT id, source, source_kind, passage, stance FROM career_evidence WHERE target = ? ORDER BY id");

  const liveById = new Map<number, PreloadedLiveRow>();
  if (preloaded) {
    const gone = preloaded.gone;
    if (!gone?.size) {
      for (const [id, entry] of preloaded.liveById) liveById.set(id, entry);
    } else {
      for (const [id, entry] of preloaded.liveById) {
        if (!gone.has(id)) liveById.set(id, entry);
      }
    }
  } else {
    const waitingRows = db.prepare("SELECT * FROM suggestions WHERE state = 'waiting' ORDER BY id").all() as unknown as SuggestionRow[];
    for (const row of waitingRows) {
      let raw: { do?: unknown; stance?: unknown };
      try {
        raw = JSON.parse(row.what) as { do?: unknown; stance?: unknown };
      } catch {
        continue;
      }
      if (raw.do !== "fact" && raw.do !== "tie" && !(raw.do === "evidence" && raw.stance === "denies")) continue;
      const said = saidFreely(row, holds);
      if (said) liveById.set(row.id, { row, said });
    }
  }

  const spellingClusters = findEmployerSpellingClusters(db, holds, evHolds, aside, nameOf, facts, answers, liveById, evidenceStmt, states);
  const waitingDenials = readWaitingDenials(nameOf, facts, liveById);
  return {
    holds,
    evHolds,
    aside,
    nameOf,
    sourceKey,
    states,
    shows,
    facts,
    details: factsShown(db, { evHolds, aside }),
    answers,
    spellingClusters,
    waitingDenials,
    liveById,
    liveSuggestionCache: new Map(),
    evidenceStmt,
  };
}

interface LiveSuggestion {
  id: number;
  row: SuggestionRow;
  change: Change;
  sources: Array<{
    source: string;
    identity: string;
    passage: string;
    link: string;
    name: string;
    employer: string | null;
    issuer: string | null;
    from: string | null;
    to: string | null;
  }>;
  from: string | null;
  to: string | null;
  employer: string | null;
  issuer: string | null;
}

function toLiveSuggestion(row: SuggestionRow, free: Said, ctx: QuestionContext): LiveSuggestion {
  const { change, sources } = free;
  const norm = normalizedDates(change);
  const from = norm.do === "fact" ? norm.from ?? null : null;
  const to = norm.do === "fact" ? norm.to ?? null : null;
  const employer =
    change.do === "fact"
      ? change.kind === "employer"
        ? change.name
        : change.employer ?? null
      : change.do === "tie"
        ? change.to.kind === "employer"
          ? change.to.name
          : change.to.employer ?? change.employer ?? null
        : null;
  const issuer = change.do === "fact" && change.kind === "certification" ? change.issuer ?? null : null;
  const mapped = sources.map((s) => {
    const own = s.change ?? change;
    const ownDates = normalizedDates(own);
    return {
      source: s.source,
      identity: ctx.sourceKey(s.source),
      passage: s.passage,
      link: /^(?:sosia:|https?:)/.test(s.source) ? s.source : `sosia:suggestion/${row.id}`,
      name: own.name,
      employer: own.do === "fact" ? (own.kind === "employer" ? own.name : own.employer ?? null) : null,
      issuer: own.do === "fact" && own.kind === "certification" ? own.issuer ?? null : null,
      from: ownDates.do === "fact" ? ownDates.from ?? null : null,
      to: ownDates.do === "fact" ? ownDates.to ?? null : null,
    };
  });
  return { id: row.id, row, change, sources: mapped, from, to, employer, issuer };
}

/** Suggestions as they may be shown, whatever became of them: waiting, or taken in. */
export const liveSuggestionsOf = (db: DatabaseSync, ids: readonly number[], ctx: QuestionContext): LiveSuggestion[] => loadLiveSuggestions(db, ids, ctx);

function loadLiveSuggestions(db: DatabaseSync, ids: readonly number[], ctx: QuestionContext): LiveSuggestion[] {
  if (!ids.length) return [];
  const out: LiveSuggestion[] = [];
  const missing: number[] = [];
  for (const id of ids) {
    const cached = ctx.liveSuggestionCache.get(id);
    if (cached) {
      out.push(cached);
      continue;
    }
    const pre = ctx.liveById.get(id);
    if (pre) {
      const built = toLiveSuggestion(pre.row, pre.said, ctx);
      ctx.liveSuggestionCache.set(id, built);
      out.push(built);
    } else {
      missing.push(id);
    }
  }
  if (missing.length) {
    const fetched = db
      .prepare("SELECT * FROM suggestions WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id")
      .all(JSON.stringify(missing)) as unknown as SuggestionRow[];
    for (const row of fetched) {
      const free = saidFreely(row, ctx.holds);
      if (!free) continue;
      const built = toLiveSuggestion(row, free, ctx);
      ctx.liveSuggestionCache.set(row.id, built);
      out.push(built);
    }
    out.sort((a, b) => a.id - b.id);
  }
  return out;
}

interface LiveFact {
  row: FactRow;
  from: string | null;
  to: string | null;
  employer: string | null;
  issuer: string | null;
  affirmPlaces: Place[];
  denyPlaces: Place[];
  denyEvidenceIds: number[];
}

function loadLiveFact(db: DatabaseSync, factId: number, ctx: QuestionContext): LiveFact | null {
  const entry = ctx.facts.byId.get(factId)?.[0];
  if (!entry || entry.row.invalidated_at) return null;
  const st = ctx.states({ nodeId: factId }).state;
  if (st === "held") return null;
  const { row } = entry;
  const may = ctx.details.row(row), attr = parseAttr(may.attributes);
  const { from, to } = datesOf({ kind: row.kind, validFrom: may.valid_from, validTo: may.valid_to, attributes: attr });
  const employer = row.kind === "employer" ? row.name : ctx.details.employer(factId, employerOf(factId, ctx.facts));
  const issuer = row.kind === "certification" && typeof attr.issuer === "string" && attr.issuer.trim() ? attr.issuer.trim() : null;
  const pieces = ctx.evidenceStmt.all(`node:${factId}`) as Array<{ id: number; source: string; source_kind: string; passage: string; stance: string | null }>;
  const affirmPlaces: Place[] = [];
  const denyPlaces: Place[] = [];
  const denyEvidenceIds: number[] = [];
  for (const piece of pieces) {
    if (ctx.aside.has(piece.id) || /^sosia:(?:suggestion|fact)\//.test(piece.source) || ctx.evHolds(piece) !== null) continue;
    const place: Place = {
      link: piece.source.startsWith("sosia:") ? piece.source : `sosia:evidence/${piece.id}`,
      name: ctx.nameOf(piece.source),
      passage: piece.passage,
      ...(piece.stance === "denies" ? { against: true as const } : {}),
    };
    if (piece.stance === "denies") {
      denyPlaces.push(place);
      denyEvidenceIds.push(piece.id);
    } else {
      affirmPlaces.push(place);
    }
  }
  return { row, from, to, employer, issuer, affirmPlaces, denyPlaces, denyEvidenceIds };
}

const yesesOf = new WeakMap<DatabaseSync, ReturnType<DatabaseSync["prepare"]>>();
/**
 * Of the papers of a fact, those that give a year it has on file, by their words or by what was read from them. Of a start
 * and an end, one that gives either says so, unless it gives another year for the other. A letter that names the job and no year does not. Without one that does, all of them stand there and none is counted.
 */
function sayingYears(db: DatabaseSync, factId: number, places: readonly Place[], dates: PaperDates, asked: Asked): { places: readonly Place[]; unsaid?: true } {
  const years = [asked.from ? dates.from : null, asked.to ? dates.to : null].flatMap((one) => (one ? new RegExp(`(?<!\\d)${one.slice(0, 4)}(?!\\d)`) : []));
  const inWords = (place: Place): boolean => years.some((year) => year.test(place.passage));
  if (years.length === 1 && places.every(inWords)) return { places };
  const read = new Set<string>(), other = new Set<string>();
  let yeses = yesesOf.get(db);
  if (!yeses) yesesOf.set(db, (yeses = db.prepare("SELECT from_source, what, sources FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ?")));
  for (const row of yeses.all(factId) as Array<{ from_source: string; what: string; sources: string | null }>) {
    const own = JSON.parse(row.what) as Change;
    for (const one of [{ source: row.from_source, change: own }, ...(JSON.parse(row.sources ?? "[]") as Array<{ source: string; change?: Change }>)]) {
      const change = normalizedDates(one.change ?? own);
      if (change.do !== "fact") continue;
      const gives = (["from", "to"] as const).filter((end) => asked[end] && change[end]);
      if (gives.length) (gives.every((end) => change[end]!.slice(0, 4) === dates[end]?.slice(0, 4)) ? read : other).add(one.source);
    }
  }
  const saying = places.filter((place) => read.has(place.link) || (inWords(place) && !(years.length > 1 && other.has(place.link))));
  return saying.length || !places.length ? { places: saying } : { places, unsaid: true };
}

export interface JoinedDateAlternative {
  dropId: number;
  from: string | null;
  to: string | null;
  places: Place[];
}

function hasJoinsTable(db: DatabaseSync): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'joins'").get());
}

/**
 * Date alternatives carried on withdrawn facts actively joined into `factId` (rt-84).
 * Reads live labels and places through the hold check so held papers behind a joined fact never surface.
 */
export function joinedDateAlternatives(db: DatabaseSync, factId: number, ctx: QuestionContext): JoinedDateAlternative[] {
  const dropIds = activeJoinedSources(db, factId);
  if (!dropIds.length) return [];

  const movedStmt = db.prepare("SELECT moved FROM joins WHERE drop_id = ? AND undone_at IS NULL ORDER BY id DESC LIMIT 1");
  const nodeStmt = db.prepare(
    "SELECT id, kind, valid_from, valid_to, attributes, confirmation_state FROM career_nodes WHERE id = ?",
  );
  const evByIdsStmt = db.prepare(
    "SELECT id, source, source_kind, passage, stance FROM career_evidence WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id",
  );

  const out: JoinedDateAlternative[] = [];
  for (const dropId of dropIds) {
    const onFile = nodeStmt.get(dropId) as
      | {
          id: number;
          kind: CareerNodeKind;
          valid_from: string | null;
          valid_to: string | null;
          attributes: string;
          confirmation_state: string;
        }
      | undefined;
    if (!onFile) continue;
    const node = ctx.details.row(onFile);
    const { from, to } = datesOf({
      kind: node.kind,
      validFrom: node.valid_from,
      validTo: node.valid_to,
      attributes: parseAttr(node.attributes),
    });
    if (!from && !to) continue;

    // Gather both evidence still on `node:<dropId>` and evidence moved from `dropId` during the join.
    const ownPieces = ctx.evidenceStmt.all(`node:${dropId}`) as Array<{
      id: number;
      source: string;
      source_kind: string;
      passage: string;
      stance: string | null;
    }>;
    const movedEvIds: number[] = [];
    const joinRow = movedStmt.get(dropId) as { moved: string } | undefined;
    if (joinRow) {
      try {
        const entries = JSON.parse(joinRow.moved) as Array<{ t?: string; id?: number; was?: number }>;
        if (Array.isArray(entries)) {
          for (const e of entries) {
            if (e && e.t === "ev_node" && e.was === dropId && typeof e.id === "number") movedEvIds.push(e.id);
          }
        }
      } catch {
        // ignore malformed json
      }
    }
    const movedPieces = movedEvIds.length
      ? (evByIdsStmt.all(JSON.stringify(movedEvIds)) as Array<{
          id: number;
          source: string;
          source_kind: string;
          passage: string;
          stance: string | null;
        }>)
      : [];

    const seenEv = new Set<number>();
    const allPieces = [...ownPieces, ...movedPieces].filter((p) => {
      if (seenEv.has(p.id)) return false;
      seenEv.add(p.id);
      return true;
    });

    const sourcePieces = allPieces.filter(
      (p) => !ctx.aside.has(p.id) && p.stance !== "denies" && !/^sosia:(?:suggestion|fact)\//.test(p.source),
    );
    const freePlaces: Place[] = [];
    for (const piece of sourcePieces) {
      if (ctx.evHolds(piece) !== null) continue;
      freePlaces.push({
        link: piece.source.startsWith("sosia:") ? piece.source : `sosia:evidence/${piece.id}`,
        name: ctx.nameOf(piece.source),
        passage: piece.passage,
      });
    }
    // Never surface dates from a joined fact whose backing sources are all held.
    if (sourcePieces.length > 0 && !freePlaces.length) continue;
    if (sourcePieces.length === 0 && node.confirmation_state !== "owner_confirmed") continue;

    out.push({ dropId, from, to, places: dedupePlaces(freePlaces) });
  }
  return out;
}

const openFacts = new WeakMap<QuestionContext, Map<number, End[]>>();
/** The facts a pass took in with an end left open, because their papers differ on it. */
function openEnds(db: DatabaseSync, ctx: QuestionContext): Map<number, End[]> {
  let open = openFacts.get(ctx);
  if (open) return open;
  openFacts.set(ctx, (open = new Map()));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auto_accepts'").get()) return open;
  for (const row of db.prepare("SELECT target, open_dates FROM auto_accepts WHERE state = 'active' AND open_dates <> '[]' AND target LIKE 'node:%'").all() as Array<{ target: string; open_dates: string }>) {
    const id = Number(row.target.slice("node:".length));
    open.set(id, [...new Set([...(open.get(id) ?? []), ...(JSON.parse(row.open_dates) as End[])])]);
  }
  return open;
}

export const anyOpenEnd = (db: DatabaseSync, facts: readonly number[]): boolean =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auto_accepts'").get() !== undefined &&
  db.prepare("SELECT 1 FROM auto_accepts WHERE state = 'active' AND open_dates <> '[]' AND target IN (SELECT 'node:' || value FROM json_each(?)) LIMIT 1").get(JSON.stringify(facts)) !== undefined;

/** What the papers of such a fact say of the end that is still open: nobody has said which one is right. */
export function openDateAlternatives(db: DatabaseSync, factId: number, onFile: PaperDates, ctx: QuestionContext): Array<PaperDates & { s: number; places: Place[] }> {
  const open = (openEnds(db, ctx).get(factId) ?? []).filter((end) => !onFile[end]);
  if (!open.length) return [];
  const ids = (db.prepare("SELECT DISTINCT l.suggestion_id AS id FROM auto_accept_suggestions l JOIN auto_accepts a ON a.id = l.accept_id WHERE a.target = ? AND a.state = 'active' ORDER BY 1").all(`node:${factId}`) as Array<{ id: number }>).map((row) => Number(row.id));
  return loadLiveSuggestions(db, ids, ctx).flatMap((sug) => sug.sources.map((s) => ({ from: open.includes("from") ? s.from : null, to: open.includes("to") ? s.to : null, s: sug.id, places: [{ link: s.link, name: ctx.nameOf(s.source), passage: s.passage }] }))).filter((one) => one.from || one.to);
}

/** Whether the free papers of a fact that a pass took in differ on an end that is still open. */
export function openBetween(db: DatabaseSync, factId: number): boolean {
  const open = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auto_accepts'").get() ? (db.prepare("SELECT open_dates FROM auto_accepts WHERE target = ? AND state = 'active' AND open_dates <> '[]'").all(`node:${factId}`) as Array<{ open_dates: string }>).flatMap((row) => JSON.parse(row.open_dates) as End[]) : [];
  if (!open.length) return false;
  const holds = sourceHolds(db), onFile = datesOnFile(db, factId, factsShown(db, { evHolds: evidenceHolds(db, holds) }));
  const said = (db.prepare("SELECT s.* FROM suggestions s JOIN auto_accept_suggestions l ON l.suggestion_id = s.id JOIN auto_accepts a ON a.id = l.accept_id WHERE a.target = ? AND a.state = 'active'").all(`node:${factId}`) as unknown as SuggestionRow[]).flatMap((row) => {
    const free = saidFreely(row, holds);
    return free ? free.sources.map((one) => normalizedDates(one.change ?? free.change)) : [];
  });
  return open.some((end) => !onFile[end] && datesDisagree(said.flatMap((one) => (one.do === "fact" && one[end] ? [one[end]] : []))));
}

/**
 * Live facts that have an unanswered `dates` disagreement while nothing waits for them: with an actively joined withdrawn
 * fact (rt-84), or between the papers a pass took them in from.
 */
export function joinedDateConflictFactIds(db: DatabaseSync, ctx: QuestionContext): Set<number> {
  const out = new Set<number>();
  for (const id of openEnds(db, ctx).keys()) {
    const onFile = loadLiveFact(db, id, ctx), alts = onFile ? openDateAlternatives(db, id, onFile, ctx) : [];
    if (!alts.length) continue;
    const { asks } = datesSaid(db, ctx, { scope: `node:${id}`, fact: id, ids: [], from: [onFile!, ...alts].flatMap((one) => one.from ?? []), to: [onFile!, ...alts].flatMap((one) => one.to ?? []), givers: [onFile!, ...alts] });
    if (asks.from || asks.to) out.add(id);
  }
  if (!hasJoinsTable(db)) return out;
  const active = db.prepare("SELECT drop_id FROM joins WHERE undone_at IS NULL").all() as Array<{ drop_id: number }>;
  if (!active.length) return out;

  const roots = new Set<number>();
  for (const row of active) {
    const root = joinedInto(db, Number(row.drop_id));
    if (root !== null) roots.add(root);
  }
  for (const rootId of roots) {
    const liveFact = loadLiveFact(db, rootId, ctx);
    if (!liveFact) continue;
    const alts = joinedDateAlternatives(db, rootId, ctx);
    if (!alts.length) continue;
    const allFrom: string[] = [];
    const allTo: string[] = [];
    if (liveFact.from) allFrom.push(liveFact.from);
    if (liveFact.to) allTo.push(liveFact.to);
    for (const alt of alts) {
      if (alt.from) allFrom.push(alt.from);
      if (alt.to) allTo.push(alt.to);
    }
    const { asks } = datesSaid(db, ctx, { scope: `node:${rootId}`, fact: rootId, ids: [], from: allFrom, to: allTo, givers: [liveFact, ...alts] });
    if (asks.from || asks.to) out.add(rootId);
  }
  return out;
}

interface Rests { facts: number[]; suggestions: number[] }
const restsOf = (line: CareerLine, { suggestionIds, spellingCluster, whichStayMeta }: InternalQuestion): Rests => ({
  facts: sortedUnique([...(line.fact ? [line.fact.id] : []), ...(spellingCluster?.options.flatMap((one) => one.nodeId ?? []) ?? []), ...(whichStayMeta?.stayIds ?? [])]),
  suggestions: sortedUnique([...line.ids, ...suggestionIds]),
});

interface InternalQuestion extends Question {
  /** The years and names that are in its print (question-sides.ts). */
  values: string[];
  suggestionIds: number[];
  about: string | null;
  /** For dates: whether start / end disagreed. */
  datesMeta?: { fromDisagrees: boolean; toDisagrees: boolean; choices: Map<string, PaperDates & { said: ChoiceSaid }> };
  /** For employer_spelling: cluster details. */
  spellingCluster?: EmployerSpellingCluster;
  /** For source_no: denial suggestion and evidence IDs. */
  sourceNoMeta?: { denialSuggestionIds: number[]; denialEvidenceIds: number[]; affirmingSuggestionIds: number[] };
  /** For which_stay: candidate stay node IDs and tie suggestion IDs. */
  whichStayMeta?: { stayIds: number[]; tieSuggestionIds: number[]; beside: number[] };
}

function resolveEmployerKey(line: CareerLine, liveSugs: readonly LiveSuggestion[], liveFact: LiveFact | null, ctx: QuestionContext): string {
  const empName =
    (line.kind === "employer" ? liveFact?.row.name ?? liveSugs[0]?.change.name ?? line.name : null) ??
    liveSugs.find((s) => s.employer)?.employer ??
    liveFact?.employer ??
    null;
  if (!empName) return "";
  const k = careerNodeKey("employer", empName);
  return ctx.facts.employerKeys.get(k) ?? k;
}

function resolveEmployerNameKey(
  line: CareerLine,
  liveSugs: readonly LiveSuggestion[],
  liveFact: LiveFact | null,
  ctx: QuestionContext,
): { raw: string; canonical: string } {
  const empName =
    (line.kind === "employer" ? liveFact?.row.name ?? liveSugs[0]?.change.name ?? line.name : null) ??
    liveSugs.find((s) => s.employer)?.employer ??
    liveFact?.employer ??
    null;
  if (!empName) return { raw: "", canonical: "" };
  const raw = careerNodeKey("employer", empName);
  return { raw, canonical: canonicalEmployerScopeKey(empName, ctx) };
}

/** `unsure` gets the kinds the owner answered with "I don't know": nobody is asked again, and nobody may decide it for them. */
function evaluateQuestions(db: DatabaseSync, line: CareerLine, ctx: QuestionContext, unsure: Set<QuestionKind> = new Set()): InternalQuestion[] {
  const liveSugs = loadLiveSuggestions(db, line.ids, ctx);
  const liveFact = line.fact ? loadLiveFact(db, line.fact.id, ctx) : null;

  // If the line has no live unheld suggestions and no visible fact on file, nothing can be asked.
  if (!liveSugs.length && !liveFact) return [];
  // If every piece is held (e.g. fact exists with no unheld evidence and not confirmed, and no live suggestions), don't leak.
  if (!liveSugs.length && liveFact && !liveFact.affirmPlaces.length && !liveFact.denyPlaces.length && liveFact.row.confirmation_state !== "owner_confirmed") {
    return [];
  }

  const out: InternalQuestion[] = [];
  const empKey = resolveEmployerKey(line, liveSugs, liveFact, ctx);
  const { raw: rawEmpNameKey, canonical: empNameKey } = resolveEmployerNameKey(line, liveSugs, liveFact, ctx);

  // 1. employer_spelling — ALWAYS asked first, before every other question of the card (AC 7).
  if (rawEmpNameKey) {
    const cluster = ctx.spellingClusters.find((c) => c.options.some((o) => o.key === rawEmpNameKey || o.key === empNameKey));
    if (cluster && cluster.answered?.state !== "answered") {
      const choices: QuestionChoice[] = cluster.options.map((opt) => ({
        choice: opt.suggestionIds.length ? `s${opt.suggestionIds[0]}` : `node:${opt.nodeId}`,
        label: opt.label,
        sources: opt.places,
      }));
      choices.push({ choice: "other", label: "Different firms", sources: [] });
      out.push({
        print: line.key,
        kind: "employer_spelling",
        question: cluster.question,
        values: cluster.options.map((one) => nameValue("employer", one.key)),
        choices,
        suggestionIds: cluster.suggestionIds,
        about: cluster.options.find((o) => o.nodeId !== null)?.nodeId ? `node:${cluster.options.find((o) => o.nodeId !== null)!.nodeId}` : null,
        spellingCluster: cluster,
      });
    } else if (cluster?.answered?.answer === "unknown") unsure.add("employer_spelling");
  }

  // 2. which_stay (tie that fits two stays at one employer).
  if (line.kind === "tie") {
    const tieSugs = liveSugs.filter((s) => s.change.do === "tie");
    if (line.unplaced && tieSugs.length) {
      const firstTie = tieSugs[0]!.change as Tie;
      const farKind = firstTie.to.kind;
      const farKey = farKind === "certification" ? certificateNameKey(firstTie.to.name) : careerNodeKey(farKind, firstTie.to.name);
      const farEmpKey = firstTie.to.employer
        ? ctx.facts.employerKeys.get(careerNodeKey("employer", firstTie.to.employer)) ?? careerNodeKey("employer", firstTie.to.employer)
        : empKey;
      const farEmpScopeKey = farKind === "role" ? canonicalEmployerScopeKey(firstTie.to.employer ?? (empNameKey || null), ctx) : "";

      const candidates: FactRow[] = [], beside: number[] = [];
      for (const entries of ctx.facts.byId.values()) {
        const first = entries[0];
        if (!first) continue;
        const { row } = first;
        if (row.invalidated_at || row.kind !== farKind) continue;
        const st = ctx.states({ nodeId: row.id }).state;
        if (st === "held" || st === "denied") continue;
        const rowKey = row.kind === "certification" ? certificateNameKey(row.name) : careerNodeKey(row.kind, row.name);
        let directMatch = rowKey === farKey;
        if (directMatch && farEmpKey && SCOPED_FACT_KINDS.has(farKind)) {
          directMatch = entries.some((e) => e.identity.employer === farEmpKey);
        }
        let gluedMatch = false;
        if (!directMatch && farKind === "role" && (farEmpKey || farEmpScopeKey)) {
          const glued = splitGluedRole(row.name);
          if (glued && careerNodeKey("role", glued.title) === farKey) {
            const gluedRawEmp = careerNodeKey("employer", glued.employer);
            const gluedEmpKey = ctx.facts.employerKeys.get(gluedRawEmp) ?? gluedRawEmp;
            const empMatches =
              (farEmpKey !== "" && gluedEmpKey === farEmpKey) ||
              (farEmpScopeKey !== "" && canonicalEmployerScopeKey(glued.employer, ctx) === farEmpScopeKey);
            const scopeMatches = entries.every(
              (e) =>
                e.identity.employer === null ||
                e.identity.employer === gluedEmpKey ||
                (farEmpKey !== "" && e.identity.employer === farEmpKey),
            );
            gluedMatch = empMatches && scopeMatches;
          }
        }
        if (!directMatch && !gluedMatch) continue;
        if (firstTie.to.from) {
          const { from } = datesOf({ kind: row.kind, validFrom: row.valid_from, validTo: row.valid_to, attributes: parseAttr(row.attributes) });
          if (from && !startsMeet(from, firstTie.to.from)) {
            if (ctx.details.datesHeld(row).from) beside.push(row.id);
            continue;
          }
        }
        candidates.push(row);
      }

      if (candidates.length >= 2) {
        candidates.sort((a, b) => (a.valid_from ?? "").localeCompare(b.valid_from ?? "") || (a.valid_to ?? "").localeCompare(b.valid_to ?? "") || a.id - b.id);
        const stayIds = candidates.map((c) => c.id);
        const qPrint = whichStayPrint(
          firstTie.kind,
          careerNodeKey(firstTie.kind, firstTie.name),
          farKind,
          farKey,
          farEmpKey,
          stayIds,
        );
        if (ctx.answers.get(qPrint)?.state !== "answered") {
          const choices: QuestionChoice[] = candidates.map((cand) => {
            const lf = loadLiveFact(db, cand.id, ctx);
            const span = lf?.from && lf?.to ? `${lf.from}–${lf.to}` : lf?.from ?? lf?.to ?? "";
            const label = span ? `${cand.name} (${span})` : cand.name;
            return { choice: `node:${cand.id}`, label, sources: lf?.affirmPlaces ?? [] };
          });
          out.push({
            print: line.key,
            kind: "which_stay",
            question: qPrint,
            values: [nameValue(firstTie.kind, careerNodeKey(firstTie.kind, firstTie.name)), nameValue(farKind, farKey), ...(farEmpKey && !farEmpKey.startsWith("node:") ? [nameValue("employer", farEmpKey)] : [])],
            choices,
            suggestionIds: sortedUnique(tieSugs.map((s) => s.id)),
            about: null,
            whichStayMeta: { stayIds, tieSuggestionIds: sortedUnique(tieSugs.map((s) => s.id)), beside },
          });
        }
      }
    }
    return out;
  }

  // Collect all live claims & dates for fact lines.
  const factSugs = liveSugs.filter((s) => s.change.do === "fact");
  const allFromDates: string[] = [];
  const allToDates: string[] = [];
  const titleClaims: Array<TitleClaim & { nameKey: string; places: Place[]; sugId: number | null }> = [];
  const titleKeys = new Set<string>();
  const allAffirmPlaces: Place[] = [];

  const unwrapRoleTitle = (rawTitle: string): string => {
    if (line.kind !== "role" || !empNameKey) return rawTitle;
    const glued = splitGluedRole(rawTitle);
    return glued && canonicalEmployerScopeKey(glued.employer, ctx) === empNameKey ? glued.title : rawTitle;
  };

  if (liveFact) {
    if (liveFact.from) allFromDates.push(liveFact.from);
    if (liveFact.to) allToDates.push(liveFact.to);
    allAffirmPlaces.push(...liveFact.affirmPlaces);
    const factTitle = unwrapRoleTitle(liveFact.row.name);
    const fk = liveFact.row.kind === "certification" ? certificateNameKey(factTitle) : careerNodeKey(liveFact.row.kind, factTitle);
    titleKeys.add(fk);
    if (line.kind === "role") {
      const srcId = liveFact.affirmPlaces[0]?.link ?? `node:${liveFact.row.id}`;
      titleClaims.push({
        title: factTitle,
        source: ctx.sourceKey(srcId),
        ...(liveFact.from ? { from: liveFact.from } : {}),
        ...(liveFact.to ? { to: liveFact.to } : {}),
        nameKey: fk,
        places: liveFact.affirmPlaces,
        sugId: null,
      });
    }
  }

  for (const sug of factSugs) {
    for (const s of sug.sources) {
      if (s.from) allFromDates.push(s.from);
      if (s.to) allToDates.push(s.to);
      const place: Place = { link: s.link, name: ctx.nameOf(s.source), passage: s.passage };
      allAffirmPlaces.push(place);
      const claimedTitle = unwrapRoleTitle(s.name);
      const nk = line.kind === "certification" ? certificateNameKey(claimedTitle) : careerNodeKey(line.kind, claimedTitle);
      titleKeys.add(nk);
      if (line.kind === "role") {
        titleClaims.push({
          title: claimedTitle,
          source: s.identity,
          ...(s.from ? { from: s.from } : {}),
          ...(s.to ? { to: s.to } : {}),
          nameKey: nk,
          places: [place],
          sugId: sug.id,
        });
      }
    }
  }

  /** The names a question has in its print, when it does not go by the number of a fact. */
  const scopeValues = (named: boolean): string[] => (named ? [...[...titleKeys].map((one) => nameValue(line.kind, one)), ...(empNameKey ? [nameValue("employer", empNameKey)] : [])] : []);

  // 3. one_or_two (role stay with conflicting titles via titleRelation from src/conflicts.ts).
  let hasOpenStayQuestion = false;
  if (line.kind === "role" && titleKeys.size >= 2) {
    // Group claims by (title, fromYear, toYear) with source sets so pairwise checks stay O(tuples^2) instead of O(sources^2).
    const tupleMap = new Map<string, TitleClaimTuple>();
    const titleLabels = new Map<string, string>();
    for (const c of titleClaims) {
      if (!titleLabels.has(c.nameKey)) titleLabels.set(c.nameKey, c.title);
      addTitleClaimTuple(tupleMap, c.title, c.source, c.from, c.to);
    }
    const tuples = [...tupleMap.values()];

    let askOneOrTwo = false;
    for (let i = 0; i < tuples.length && !askOneOrTwo; i++) {
      for (let j = i + 1; j < tuples.length; j++) {
        if (pairHasTitleRelation(tuples[i]!, tuples[j]!, "one_or_two")) {
          askOneOrTwo = true;
          break;
        }
      }
    }

    if (askOneOrTwo) {
      const fromYears = sortedUnique(allFromDates.map((d) => d.slice(0, 4)));
      const toYears = sortedUnique(allToDates.map((d) => d.slice(0, 4)));
      const qPrint = oneOrTwoPrint(empNameKey, [...titleKeys], fromYears, toYears);
      const kept = stillSaid(db, ctx, "one_or_two", { print: qPrint, facts: liveFact ? [liveFact.row.id] : [], ids: line.ids, names: titleKeys, keyOf: (name) => careerNodeKey("role", unwrapRoleTitle(name)), from: allFromDates, to: allToDates });
      if (kept?.answer === "unknown") unsure.add("one_or_two");
      if (!kept) {
        const labels = [...titleLabels.values()];
        const places = dedupePlaces(allAffirmPlaces);
        const span =
          fromYears.length === 1 && toYears.length === 1
            ? ` (${fromYears[0]}–${toYears[0]})`
            : fromYears.length === 1
              ? ` (${fromYears[0]})`
              : "";
        out.push({
          print: line.key,
          kind: "one_or_two",
          question: qPrint,
          values: [...scopeValues(true), ...fromYears.map((year) => `from:${year}`), ...toYears.map((year) => `to:${year}`)],
          choices: [
            { choice: "one", label: `One job: ${labels.join(" / ")}${span}`, sources: places },
            { choice: "two", label: `Two jobs: ${labels.join(" and ")}${span}`, sources: places },
          ],
          suggestionIds: sortedUnique(factSugs.map((s) => s.id)),
          about: liveFact ? `node:${liveFact.row.id}` : null,
        });
        hasOpenStayQuestion = true;
      }
    }
  }

  // 4. dates (one question per stay, combining start and end when they disagree by year).
  const joinedDates = liveFact ? joinedDateAlternatives(db, liveFact.row.id, ctx) : [];
  for (const alt of joinedDates) {
    if (alt.from) allFromDates.push(alt.from);
    if (alt.to) allToDates.push(alt.to);
  }
  const openDates = liveFact ? openDateAlternatives(db, liveFact.row.id, liveFact, ctx) : [];
  for (const alt of openDates) {
    if (alt.from) allFromDates.push(alt.from);
    if (alt.to) allToDates.push(alt.to);
  }
  const dated = [...(liveFact ? [liveFact] : []), ...factSugs.flatMap((sug) => sug.sources), ...joinedDates, ...openDates];
  const scopeKey = liveFact ? `node:${liveFact.row.id}` : JSON.stringify([line.kind, empNameKey, sortedUnique(titleKeys)]);
  const { asks: asked, question: qPrint, years, words } = datesSaid(db, ctx, { scope: scopeKey, fact: liveFact?.row.id ?? null, ids: line.ids, from: allFromDates, to: allToDates, givers: dated });
  if (!hasOpenStayQuestion && (asked.from || asked.to)) {
    /** Everything on the line that gives dates and may be shown. */
    const said: Array<PaperDates & { s?: number; n?: number; places: readonly Place[]; unsaid?: true }> = [
      ...factSugs.flatMap((sug) => sug.sources.map((s) => ({ from: s.from, to: s.to, s: sug.id, places: [{ link: s.link, name: ctx.nameOf(s.source), passage: s.passage }] }))),
      ...openDates,
      ...(liveFact ? [{ from: liveFact.from, to: liveFact.to, n: liveFact.row.id, ...sayingYears(db, liveFact.row.id, liveFact.affirmPlaces, liveFact, asked) }] : []),
      ...joinedDates.map((alt) => ({ from: alt.from, to: alt.to, n: alt.dropId, ...sayingYears(db, alt.dropId, alt.places, alt, asked) })),
    ];
    const buckets = new Map<string, typeof said>();
    for (const one of said) {
      const years = yearsAsked(one, asked);
      if (years !== null) buckets.set(years, [...(buckets.get(years) ?? []), one]);
    }
    // What they said before a new year came is one of the choices, as their answer.
    const before = (["from", "to"] as const).filter((end) => asked[end] && words[end] && !words[end].holds && (words[end].at || words[end].present));
    const mine: PaperDates = { from: before.includes("from") ? words.from!.at : null, to: before.includes("to") ? words.to!.at : null };
    const goesOn = before.includes("to") && words.to!.present === true, typed = before.some((end) => words[end]!.typed);
    const mineYears = before.length ? (goesOn ? `${mine.from?.slice(0, 4) ?? ""}|present` : yearsAsked(mine, asked)) : null;
    if (mineYears !== null && !buckets.has(mineYears) && (typed || goesOn)) buckets.set(mineYears, []);
    if (buckets.size >= 2) {
      const order = (years: string): string => years.split("|").map((one) => one || "9999").join("|");
      const meant = new Map<string, PaperDates & { said: ChoiceSaid }>();
      const choices: QuestionChoice[] = [...buckets].sort(([a], [b]) => (order(a) < order(b) ? -1 : 1)).map(([years, sources]) => {
        const yours = years === mineYears, own = yours && typed;
        const dates = own ? mine : datesTogether(sources), end = own && goesOn ? "present" : dates.to ?? "?";
        // What they typed stays their own word when they say it again: it rests on no paper.
        const choice = own ? ownDatesAnswer({ ...(mine.from ? { from: mine.from } : {}), ...(asked.to && (mine.to || goesOn) ? { to: mine.to } : {}) }) : dateChoice(asked, years);
        meant.set(choice, { ...dates, said: { s: sortedUnique(sources.flatMap((one) => one.s ?? [])), n: sortedUnique(sources.flatMap((one) => one.n ?? [])) } });
        const label = asked.from && asked.to ? `${dates.from ?? "?"}–${end}` : asked.from ? dates.from ?? "?" : end;
        // A side that a paper does give is shown with those that give it.
        const giving = sources.some((one) => !one.unsaid && one.places.length) ? sources.filter((one) => !one.unsaid) : sources;
        // Only their own word gives it: no paper stands under it, as if it said so.
        if (own && giving.every((one) => one.unsaid || !one.places.length)) return { choice, label, sources: [], yours: true as const };
        return { choice, label, sources: dedupePlaces(giving.flatMap((one) => one.places)), ...(giving.some((one) => one.unsaid) ? { unsaid: true as const } : {}), ...(yours ? { yours: true as const } : {}) };
      });
      out.push({
        print: line.key,
        kind: "dates",
        question: qPrint,
        values: [...scopeValues(!liveFact), ...years.from.map((year) => `from:${year}`), ...years.to.map((year) => `to:${year}`)],
        choices,
        suggestionIds: sortedUnique(factSugs.map((s) => s.id)),
        about: liveFact ? `node:${liveFact.row.id}` : null,
        datesMeta: { fromDisagrees: asked.from, toDisagrees: asked.to, choices: meant },
      });
    }
  }

  // 5. version (two versions of a certificate on one line).
  if (line.kind === "certification") {
    interface VersionBucket {
      key: string;
      label: string;
      repChoice: string;
      order: number;
      places: Place[];
    }
    const versions = new Map<string, VersionBucket>();
    const addVersion = (name: string, choice: string, order: number, places: readonly Place[]): void => {
      const k = certificateNameKey(name);
      if (!k) return;
      const existing = versions.get(k);
      if (!existing) {
        versions.set(k, { key: k, label: name, repChoice: choice, order, places: [...places] });
      } else {
        if (existing.repChoice.startsWith("node:") && choice.startsWith("s")) {
          existing.repChoice = choice;
          existing.order = order;
        }
        existing.places.push(...places);
      }
    };

    for (const sug of factSugs) {
      for (const s of sug.sources) {
        addVersion(s.name, `s${sug.id}`, sug.id, [{ link: s.link, name: ctx.nameOf(s.source), passage: s.passage }]);
      }
    }
    if (liveFact) {
      addVersion(liveFact.row.name, `node:${liveFact.row.id}`, Number.MAX_SAFE_INTEGER, liveFact.affirmPlaces);
    }

    if (versions.size >= 2) {
      const issuerKey = certificateNameKey(liveFact?.issuer ?? factSugs.find((s) => s.issuer)?.issuer ?? "");
      const scopeKey = liveFact ? `node:${liveFact.row.id}` : JSON.stringify(["certification", issuerKey]);
      const qPrint = versionPrint(scopeKey, [...versions.keys()]);
      const kept = stillSaid(db, ctx, "version", { print: qPrint, facts: liveFact ? [liveFact.row.id] : [], ids: line.ids, names: versions.keys(), keyOf: certificateNameKey });
      if (kept?.answer === "unknown") unsure.add("version");
      if (!kept) {
        const choices: QuestionChoice[] = [...versions.values()]
          .sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : 1))
          .map((v) => ({ choice: v.repChoice, label: v.label, sources: dedupePlaces(v.places) }));
        out.push({
          print: line.key,
          kind: "version",
          question: qPrint,
          values: [...[...versions.keys()].map((one) => nameValue("certification", one)), ...(liveFact || !issuerKey ? [] : [`issuer:${issuerKey}`])],
          choices,
          suggestionIds: sortedUnique(factSugs.map((s) => s.id)),
          about: liveFact ? `node:${liveFact.row.id}` : null,
        });
      }
    }
  }

  // 6. source_no (a live unheld source denies this line).
  const lineNameKey = line.kind === "certification" ? certificateNameKey(line.name) : careerNodeKey(line.kind, line.name);
  const matchingDenials = ctx.waitingDenials.filter((d) => {
    if (d.kind !== line.kind) return false;
    if (line.kind === "employer") return d.employerGroup === empKey;
    return titleKeys.has(d.nameKey) || d.nameKey === lineNameKey;
  });
  const denialPlaces = dedupePlaces([...matchingDenials.flatMap((d) => d.places), ...(liveFact?.denyPlaces ?? [])]);
  const affirmingPlaces = dedupePlaces(allAffirmPlaces);
  if (denialPlaces.length && (affirmingPlaces.length || liveFact?.row.confirmation_state === "owner_confirmed")) {
    const scopeKey = liveFact ? `node:${liveFact.row.id}` : JSON.stringify([line.kind, empNameKey, sortedUnique(titleKeys.size ? titleKeys : [lineNameKey])]);
    const denialSuggestionIds = sortedUnique(matchingDenials.map((d) => d.id));
    const denialEvidenceIds = sortedUnique(liveFact?.denyEvidenceIds ?? []);
    const denialKeys = [
      ...denialSuggestionIds.map((id) => `s${id}`),
      ...denialEvidenceIds.map((id) => `ev:${id}`),
    ];
    const qPrint = sourceNoPrint(scopeKey, denialKeys);
    if (ctx.answers.get(qPrint)?.state !== "answered") {
      const liveLabel = liveFact?.row.name ?? factSugs[0]?.change.name ?? line.name;
      const affirmingSuggestionIds = sortedUnique(factSugs.map((s) => s.id));
      out.push({
        print: line.key,
        kind: "source_no",
        question: qPrint,
        values: titleKeys.size ? scopeValues(!liveFact) : liveFact ? [] : [nameValue(line.kind, lineNameKey), ...(empNameKey ? [nameValue("employer", empNameKey)] : [])],
        choices: [
          { choice: "stays", label: liveLabel, sources: affirmingPlaces },
          { choice: "goes", label: `Remove ${liveLabel}`, sources: denialPlaces },
        ],
        suggestionIds: sortedUnique([...affirmingSuggestionIds, ...denialSuggestionIds]),
        about: liveFact ? `node:${liveFact.row.id}` : null,
        sourceNoMeta: {
          denialSuggestionIds,
          denialEvidenceIds,
          affirmingSuggestionIds,
        },
      });
    }
  }

  return out;
}

/** Finds all open questions for one card line. Reads live labels and places through the hold check. */
export function conflictsOf(db: DatabaseSync, line: CareerLine, ctx?: QuestionContext, unsure?: Set<QuestionKind>): Question[] {
  const active = ctx ?? buildQuestionContext(db);
  return evaluateQuestions(db, line, active, unsure).map((found) => {
    const { print, kind, question, choices, datesMeta } = found;
    const asked: Question = {
      print,
      kind,
      question,
      choices,
      ...(datesMeta ? { ends: datesMeta.fromDisagrees && datesMeta.toDisagrees ? ("both" as const) : datesMeta.fromDisagrees ? ("start" as const) : ("end" as const) } : {}),
    };
    const ends: End[] = datesMeta ? [...(datesMeta.fromDisagrees ? ["from" as const] : []), ...(datesMeta.toDisagrees ? ["to" as const] : [])] : kind === "one_or_two" || kind === "which_stay" ? ["from", "to"] : [];
    needsOf.set(asked, { rests: restsOf(line, found), kind, ends, beside: found.whichStayMeta?.beside ?? [] });
    return asked;
  });
}

/** What a question rests on and asks of it, for `asksWithHeld`. `beside`: stays left out of it by a year that is not shown. */
interface Needs { rests: Rests; kind: QuestionKind; ends: readonly End[]; beside: readonly number[] }
/** Kept beside the question and not in it: it is sent to the window. */
const needsOf = new WeakMap<Question, Needs>();

/** What a question is about: the page or the card it stands on, and whose job it is when it is not the job itself. */
export interface QuestionAbout {
  /** `sosia:fact/<id>` where the thing has a page; else `sosia:suggestion/<id>`, whose card in Waiting asks the same. */
  link: string;
  name: string;
  at?: string;
}
export type AskedQuestion = Question & { about: QuestionAbout };
export interface OpenQuestions { total: number; questions: AskedQuestion[] }

/**
 * Whether a question has to stay away because of a held paper (rt-83), on Home and on the opened page. It is made of what
 * may be shown already, so it is asked while it is whole without the held papers: of each fact in it an open paper gives
 * the name, the dates it asks about are shown as they are on file, and each choice has an open paper or is the owner's own
 * word. Where a choice, a name or a year is missing, the question would tell that something is, so nothing is asked and
 * nothing is counted. `at` is the firm Home names beside it: that one counts when no free paper gives its name.
 * Only a hold that is on record counts. A question that does not say what it rests on is not asked.
 */
export function asksWithHeld(db: DatabaseSync, evHolds: EvidenceHolds, holds: Holds): (question: Question, at?: string) => boolean {
  const { papersOf, isHeld, firmHeld, freeNames } = heldPapers(db, evHolds, holds);
  const aside = evidenceSetAside(db), nodes = db.prepare("SELECT id, kind, name, valid_from, valid_to, attributes FROM career_nodes WHERE id = ?");
  const yeses = db.prepare("SELECT * FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ?");
  const details = factsShown(db, { evHolds, aside }), free = (piece: Paper): boolean => evHolds(piece) === null && !aside.has(Number(piece.id)) && piece.stance !== "denies" && !OWN_NOTE.test(piece.source);
  /** Whether an open paper of a fact gives each of these names, by its words or as it was read. */
  const named = (fact: number, kind: CareerNodeKind, names: readonly string[]): boolean => {
    const pieces = papersOf(fact).filter(free);
    const left = names.filter((name) => !pieces.some((piece) => namesOne(piece.passage, [name])));
    if (!left.length) return true;
    const keyOf = (name: string): string => (kind === "certification" ? certificateNameKey(name) : careerNodeKey(kind, name));
    const read = new Set((yeses.all(fact) as unknown as SuggestionRow[]).flatMap((row) => saidFreely(row, holds)?.sources.map((one) => keyOf((one.change ?? { name: "" }).name)) ?? []));
    return left.every((name) => read.has(keyOf(name)));
  };
  /** An end that a pass left open: a year of a held paper that no open one gives would be one choice more. */
  const missing = (fact: number, end: End): boolean => {
    const said = (yeses.all(fact) as unknown as SuggestionRow[]).flatMap((row) => { const own = JSON.parse(row.what) as Change, told = JSON.parse(row.sources ?? "[]") as Array<{ source: string; change?: Change }>; return (told.length ? told : [{ source: row.from_source, change: own }]).map((one) => ({ held: holds(one.source) !== null, change: normalizedDates(one.change ?? own) })); });
    const years = (held: boolean): string[] => said.flatMap((one) => (one.held === held && one.change.do === "fact" && one.change[end] ? [one.change[end].slice(0, 4)] : []));
    const open = new Set(years(false));
    return years(true).some((year) => !open.has(year));
  };
  const whole = (fact: number, { kind, ends }: Needs): boolean => {
    const row = nodes.get(fact) as { id: number; kind: CareerNodeKind; name: string; valid_from: string | null; valid_to: string | null; attributes: string } | undefined;
    if (!row) return false;
    const { aliases } = parseAttr(row.attributes), others = kind === "employer_spelling" && Array.isArray(aliases) ? aliases.filter((one): one is string => typeof one === "string") : [];
    if (!named(fact, row.kind, [row.name, ...others])) return false;
    return !ends.length || [fact, ...activeJoinedSources(db, fact)].every((id) => {
      const on = id === fact ? row : (nodes.get(id) as typeof row), onFile = datesOnFile(db, id), shown = datesOnFile(db, id, details), not = details.datesHeld(on);
      return ends.every((end) => !not[end] && onFile[end] === shown[end] && (onFile[end] !== null || !missing(id, end)));
    });
  };
  return (question, at) => {
    const needs = needsOf.get(question);
    if (!needs) return true;
    const { rests } = needs, touched = [...rests.facts, ...needs.beside].filter((id) => papersOf(id).some(isHeld));
    if (touched.some((id) => !whole(id, needs))) return true;
    // What stands there without a paper says that its paper is not shown.
    if (touched.length && question.choices.some((one) => one.unsaid || (!one.sources.length && !one.yours && one.choice !== "other"))) return true;
    const names = freeNames(rests.suggestions);
    return names === null || firmHeld(names, at);
  };
}
type Paper = { id: number; source: string; passage: string; stance: string | null; created_at: string };
/** What the papers of a question say of it, and which of them are held. */
function heldPapers(db: DatabaseSync, evHolds: EvidenceHolds, holds: Holds) {
  const papers = db.prepare("SELECT id, source, passage, stance, created_at FROM career_evidence WHERE target = ?");
  const waiting = db.prepare("SELECT * FROM suggestions WHERE id = ?");
  const firms = db.prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = ? AND invalidated_at IS NULL");
  const papersOf = (fact: number): Paper[] => [fact, ...activeJoinedSources(db, fact)].flatMap((id) => papers.all(`node:${id}`) as unknown as Paper[]);
  const isHeld = (piece: Paper): boolean => heldOnRecord(evHolds, piece);
  const firmNamed = new Map<string, boolean>();
  /** Whether what may be shown gives the name of this firm. */
  const named = (firm: string): boolean => {
    if (!firmNamed.has(firm)) {
      const pieces = (firms.all(firm) as Array<{ id: number }>).flatMap(({ id }) => papersOf(id));
      firmNamed.set(firm, !pieces.some(isHeld) || pieces.some((piece) => !isHeld(piece) && namesOne(piece.passage, [firm])));
    }
    return firmNamed.get(firm)!;
  };
  return {
    papersOf,
    isHeld,
    firmHeld: (names: ReadonlySet<string>, at?: string): boolean => at !== undefined && !names.has(careerNodeKey("employer", at)) && !named(at),
    /** The firms these waiting lines name, by their open sources; null when one of them has no open source at all. */
    freeNames(suggestions: readonly number[]): Set<string> | null {
      const names = new Set<string>();
      for (const id of suggestions) {
        const row = waiting.get(id) as SuggestionRow | undefined, said = row && saidFreely(row, holds);
        if (!said) return null;
        for (const change of [said.change, ...said.sources.flatMap((one) => one.change ?? [])]) {
          const { employer, to } = change as { employer?: string; to?: string | { employer?: string } };
          for (const name of [employer, typeof to === "object" ? to.employer : undefined]) if (name) names.add(careerNodeKey("employer", name));
        }
      }
      return names;
    },
    /** Every held source under these facts and lines. `since`: when a piece of evidence came. */
    heldUnder({ facts, suggestions }: Rests): Array<{ source: string; since: string }> {
      const lines = suggestions.flatMap((id) => { const row = waiting.get(id) as SuggestionRow | undefined; return row ? [row.from_source, ...(JSON.parse(row.sources ?? "[]") as Array<{ source: string }>).map((one) => one.source)] : []; });
      return [...facts.flatMap(papersOf).filter(isHeld).map((piece) => ({ source: piece.source, since: piece.created_at })), ...lines.filter((source) => holds(source) !== null).map((source) => ({ source, since: "" }))];
    },
  };
}

/**
 * Which of the newest answers may still be shown with what they said: a receipt on the screen goes when its answer was
 * taken back or forgotten, or when a paper of its question is held since. What was held when they answered was not in the
 * question, so the receipt says none of it. Without a word of why.
 */
export function answersShown(db: DatabaseSync): string[] {
  if (!hasQuestionAnswersTable(db)) return [];
  const holds = sourceHolds(db), { heldUnder, firmHeld, freeNames } = heldPapers(db, evidenceHolds(db, holds), holds), nameOf = db.prepare("SELECT name FROM career_nodes WHERE id = ?");
  const rows = db.prepare("SELECT question, undo, answered_at FROM question_answers WHERE undo IS NOT NULL ORDER BY answered_at DESC, rowid DESC LIMIT 100").all() as Array<{ question: string; undo: string; answered_at: string }>;
  return rows.flatMap(({ question, undo, answered_at: at }) => {
    const { rests } = JSON.parse(undo) as QuestionUndo;
    if (!rests) return [];
    const then = new Set(rests.held ?? []), firm = rests.at === undefined ? undefined : (nameOf.get(rests.at) as { name: string } | undefined)?.name;
    return heldUnder(rests).every(({ source, since }) => then.has(valuePrint(source)) && since <= at) && !firmHeld(freeNames(rests.suggestions) ?? new Set(), firm) ? [question] : [];
  });
}

/** Whether the owner answered where the sources of a fact say different things: then nobody may say that they agree. */
export const answeredBetween = (db: DatabaseSync, factId: number): boolean =>
  hasQuestionAnswersTable(db) && db.prepare("SELECT 1 FROM question_answers WHERE about = ? AND state = 'answered' AND (kind IN ('dates', 'version', 'source_no') OR (kind = 'one_or_two' AND answer = 'one' AND json_type(undo, '$.taken') = 'array')) LIMIT 1").get(`node:${factId}`) !== undefined;

const ASKED_FIRST: readonly QuestionKind[] = ["employer_spelling", "one_or_two", "source_no", "version", "which_stay"];
/** The dates of a job or a role first, then the kinds in their order; the dates of anything else come last. */
const rankOf = (kind: QuestionKind, line: CareerLine): number =>
  kind === "dates" ? (line.kind === "employer" || line.kind === "role" ? 0 : ASKED_FIRST.length + 1) : ASKED_FIRST.indexOf(kind) + 1;

/** When the work of a line ended, to sort by: work with a start and no end on file goes on. */
function endedAt(line: CareerLine): string {
  const last = (dates: CareerLine["from"]): string => dates.map((one) => one.at).sort().at(-1) ?? "";
  return last(line.to) || line.fact?.to || (last(line.from) || line.fact?.from ? "9999" : "");
}

/**
 * The questions the sources raise, in the order Home asks them, and how many there are. Each is the first question of its
 * line, as its card in Waiting and the page of its job ask it: the same `print`, so one answer closes it in all three.
 */
export function openQuestions(db: DatabaseSync, { limit = 3 }: { limit?: number } = {}): OpenQuestions {
  const holds = sourceHolds(db), held = asksWithHeld(db, evidenceHolds(db, holds), holds), answers = readQuestionAnswers(db), states = statesFor(db, holds);
  const found = new Map<string, { asked: AskedQuestion; later: string; rank: number; end: string; start: string }>();
  for (const card of careerCards(db, { limit: 10_000 }).cards) {
    const newest = card.lines.map(endedAt).sort().at(-1) ?? "";
    for (const line of card.lines) {
      const question = line.questions?.[0];
      if (!question || found.has(question.question)) continue;
      const fact = line.fact && !factHidden(states, line.fact.id) ? line.fact : null;
      if (line.fact && !fact) continue;
      // A firm's spelling is asked about the firm, whichever of its lines carries the question.
      const firm = question.kind === "employer_spelling" ? card.lines.find((one) => one.kind === "employer") : undefined;
      const about = question.kind === "employer_spelling" ? firm?.fact ?? null : fact;
      const waiting = firm?.ids[0] ?? line.ids[0];
      if (!about && waiting === undefined) continue;
      const name = question.kind === "employer_spelling" ? card.employer : line.name;
      const at = card.of === "employer" && question.kind !== "employer_spelling" && line.kind !== "employer" ? card.employer : undefined;
      if (held(question, at)) continue;
      found.set(question.question, {
        asked: { ...question, about: { link: about ? about.link : `sosia:suggestion/${waiting}`, name, ...(at ? { at } : {}) } },
        later: answers.get(question.question)?.state === "later" ? answers.get(question.question)!.answered_at : "",
        rank: rankOf(question.kind, line),
        end: endedAt(line) || newest,
        start: line.from.map((one) => one.at).sort().at(-1) ?? "",
      });
    }
  }
  const down = (a: string, b: string): number => (a < b ? 1 : a > b ? -1 : 0);
  const sorted = [...found.values()].sort(
    (a, b) => -down(a.later, b.later) || a.rank - b.rank || down(a.end, b.end) || down(a.start, b.start) || -down(a.asked.about.name, b.asked.about.name) || -down(a.asked.question, b.asked.question),
  );
  return { total: sorted.length, questions: sorted.slice(0, limit).map(({ asked }) => asked) };
}

function findLineByPrint(db: DatabaseSync, print: string): { line: CareerLine; at: string | null } | null {
  const { cards } = careerCards(db, { limit: 10_000 });
  for (const card of cards) {
    for (const line of card.lines) {
      if (line.key === print) return { line, at: card.of === "employer" && line.kind !== "employer" ? card.employer : null };
    }
  }
  return null;
}

function validateProvidedLine(db: DatabaseSync, line: CareerLine, ctx: QuestionContext): void {
  for (const id of line.ids) {
    const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
    if (!row || row.state !== "waiting" || !saidFreely(row, ctx.holds)) {
      throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
    }
  }
  if (line.fact) {
    const row = db
      .prepare("SELECT name, valid_from, valid_to, invalidated_at FROM career_nodes WHERE id = ?")
      .get(line.fact.id) as { name: string; valid_from: string | null; valid_to: string | null; invalidated_at: string | null } | undefined;
    if (!row || row.invalidated_at || row.name !== line.fact.name) {
      throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
    }
  }
}

/**
 * The facts the date of a pick rests on. A date asked about that a join filled in (join-held.ts) is the joined fact's and
 * not this one's own; one it had itself stays its own, also when a joined fact says the same.
 */
function factsSaying(db: DatabaseSync, factId: number, said: readonly number[], shown: PaperDates, ends: ReadonlyArray<"from" | "to">): number[] {
  if (!said.includes(factId)) return [...said];
  const own = datesOnFile(db, factId);
  const filled = (): boolean => (db.prepare("SELECT moved FROM joins WHERE keep_id = ? AND undone_at IS NULL").all(factId) as Array<{ moved: string }>).some(({ moved }) => (JSON.parse(moved) as Array<{ t: string; f?: number; to?: number }>).some((entry) => entry.t === "dates" && ends.some((end) => (end === "from" ? entry.f : entry.to) === 1)));
  const gave = activeJoinedSources(db, factId).filter((id) => {
    const dates = datesOnFile(db, id);
    return ends.some((end) => dates[end] !== null && dates[end] === own[end] && dates[end]!.slice(0, 4) === shown[end]?.slice(0, 4));
  });
  return sortedUnique([...said.filter((id) => id !== factId || !gave.length || !filled()), ...gave]);
}
/** `shown`: only as far as they may be shown. */
function datesOnFile(db: DatabaseSync, id: number, shown?: FactsShown): PaperDates {
  const onFile = db.prepare("SELECT id, kind, valid_from, valid_to, attributes FROM career_nodes WHERE id = ?").get(id) as { id: number; kind: CareerNodeKind; valid_from: string | null; valid_to: string | null; attributes: string } | undefined, row = onFile && shown ? shown.dates(onFile) : onFile;
  return row ? datesOf({ kind: row.kind, validFrom: row.valid_from, validTo: row.valid_to, attributes: parseAttr(row.attributes) }) : { from: null, to: null };
}

function readNameFromChoice(db: DatabaseSync, choice: string, holds: Holds): string {
  if (choice.startsWith("s")) {
    const id = Number(choice.slice(1));
    const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
    const free = row ? saidFreely(row, holds) : null;
    if (!free || free.change.do !== "fact") {
      throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
    }
    return free.change.name;
  }
  if (choice.startsWith("node:")) {
    const id = Number(choice.slice(5));
    const row = db.prepare("SELECT name, invalidated_at FROM career_nodes WHERE id = ?").get(id) as
      | { name: string; invalidated_at: string | null }
      | undefined;
    if (!row || row.invalidated_at) throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
    return row.name;
  }
  throw new CardQuestionError("bad_request", "That choice does not belong to this question.");
}

/** A fact the owner is not shown never stands in the way of a name, and is never spoken of: the key is numbered beside it. */
const knownOnlyFromHeld = (db: DatabaseSync, nodeId: number): boolean => factHidden(statesFor(db), nodeId);
function keyBeside(db: DatabaseSync, kind: "employer" | "certification", base: string, nodeId: number): string {
  const taken = db.prepare("SELECT 1 FROM career_nodes WHERE kind = ? AND key = ? AND id <> ?");
  let key = base;
  for (let n = 2; taken.get(kind, key, nodeId); n += 1) key = `${base}:${n}`;
  return key;
}

const seenIn = (choices: ReadonlyMap<string, { said: ChoiceSaid }>): ChoiceSaid => { const all = [...choices.values()].map(({ said }) => said); return { s: sortedUnique(all.flatMap(({ s }) => s)), n: sortedUnique(all.flatMap(({ n }) => n)) }; };

const TYPED_DATE = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;
const isDay = (date: string): boolean => {
  const day = new Date(`${firstDay(date)}T00:00:00Z`);
  return TYPED_DATE.test(date) && Number(date.slice(0, 4)) >= 1000 && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(date);
};

/** Typed dates answer exactly what was asked: each end the sources differ on, no other, and no end before its start. */
function checkOwnDates(q: InternalQuestion, typed: OwnDates, line: CareerLine): void {
  const refuse = (why: string): never => {
    throw new CardQuestionError("bad_request", why);
  };
  const asked = q.datesMeta;
  if (!asked) return refuse("That choice does not belong to this question.");
  if ((typed.from !== undefined) !== asked.fromDisagrees || (typed.to !== undefined) !== asked.toDisagrees) refuse("That does not answer what was asked.");
  for (const date of [typed.from, typed.to]) if (typeof date === "string" && !isDay(date)) refuse("That is not a date.");
  const from = typed.from ?? line.from.map((one) => one.at).sort()[0] ?? line.fact?.from, to = typed.to === undefined ? line.to.map((one) => one.at).sort().at(-1) ?? line.fact?.to : typed.to;
  // An end can be known to the year only: it is before its start when all of it is.
  if (from && to && to < from.slice(0, to.length)) refuse("The end would be before the start.");
}

function readEmployerFromSuggestion(db: DatabaseSync, sugId: number, holds: Holds): string | null {
  const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(sugId) as SuggestionRow | undefined;
  const free = row ? saidFreely(row, holds) : null;
  if (!free) return null;
  if (free.change.do === "fact") return free.change.kind === "employer" ? free.change.name : free.change.employer ?? null;
  if (free.change.do === "tie") return free.change.to.kind === "employer" ? free.change.to.name : free.change.to.employer ?? free.change.employer ?? null;
  return null;
}

/**
 * Answers an open card question in ONE atomic write() with undo, or saves "later".
 * Refuses stale prints, already-answered questions, and choices belonging to another question.
 */
export function answerQuestion(
  home: string,
  input: AnswerQuestionInput,
  opts: { now?: string; line?: CareerLine } = {},
): AnswerQuestionResult {
  const now = opts.now ?? new Date().toISOString();
  if (!input.print || !input.question || Boolean(input.choice) === Boolean(input.dates)) {
    throw new CardQuestionError("bad_request", "That is not a question answer.");
  }
  const answer = input.choice ?? ownDatesAnswer(input.dates!);

  return write(home, (db) => {
    try {
      const ctx = buildQuestionContext(db);
      const existing = ctx.answers.get(input.question);
      // Dates can be asked again under the same print, when nothing gives what they picked any more.
      const again = existing?.state === "answered" && existing.kind === "dates";
      if (existing?.state === "answered" && !again) {
        throw new CardQuestionError("decided", "That question was already answered.");
      }

      const found = findLineByPrint(db, input.print);
      let target = found?.line ?? null;
      if (!target && opts.line && opts.line.key === input.print) {
        validateProvidedLine(db, opts.line, ctx);
        target = opts.line;
      }
      if (!target) {
        throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
      }

      const questions = evaluateQuestions(db, target, ctx);
      const q = questions.find((one) => one.question === input.question);
      if (!q && again) throw new CardQuestionError("decided", "That question was already answered.");
      if (!q) {
        throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
      }

      // Validate choice belongs to this exact question (or is unknown / later / same for employer_spelling).
      const allowed = new Set(q.choices.map((c) => c.choice));
      allowed.add("unknown");
      allowed.add("later");
      if (q.kind === "employer_spelling") allowed.add("same");
      if (input.dates) checkOwnDates(q, input.dates, target);
      else if (!allowed.has(answer)) {
        throw new CardQuestionError("bad_request", "That choice does not belong to this question.");
      }

      const firm = found?.at && q.kind !== "employer_spelling" ? (db.prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = ? AND invalidated_at IS NULL").get(found.at) as { id: number } | undefined) : undefined;
      const on = restsOf(target, q), held = [...new Set(heldPapers(db, ctx.evHolds, ctx.holds).heldUnder(on).map(({ source }) => valuePrint(source)))];
      const rests = { ...on, ...(firm ? { at: Number(firm.id) } : {}), ...(held.length ? { held } : {}) };
      const seqBefore = currentMaxSeq(db);
      const upsertAnswer = db.prepare(
        `INSERT OR REPLACE INTO question_answers (question, kind, about, answer, suggestion_ids, undo, state, answered_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      const sides = sidesOf(db, q.values, q.about, q.suggestionIds), given = sides ? { sides } : {};
      // "later": keep without marking answered; question remains open.
      if (answer === "later") {
        const undo: QuestionUndo = { kind: q.kind, shownPrint: input.print, afterPrint: input.print, later: true, ...given, rests };
        upsertAnswer.run(q.question, q.kind, q.about, "later", JSON.stringify(q.suggestionIds), JSON.stringify(undo), "later", now);
        return { print: input.print, state: "later" };
      }

      // Typed now, or what they typed before and said again.
      const own = isOwnDates(answer) ? ownDatesIn(answer) : null;
      let about = q.about;
      const undo: QuestionUndo = {
        kind: q.kind,
        shownPrint: input.print,
        afterPrint: input.print,
        seqBefore,
        ...given,
        rests,
        ...(q.datesMeta ? { asked: [...(q.datesMeta.fromDisagrees ? ["from" as const] : []), ...(q.datesMeta.toDisagrees ? ["to" as const] : [])], seen: seenIn(q.datesMeta.choices) } : {}),
        ...(q.suggestionIds.length ? { waitingIds: q.suggestionIds } : {}),
      };

      if (answer !== "unknown") {
        if (q.kind === "dates") {
          const chosen = own ? undefined : q.datesMeta!.choices.get(answer)!;
          const picked: PaperDates = own ?? chosen!;
          undo.ends = [...(q.datesMeta?.fromDisagrees && picked.from ? ["from" as const] : []), ...(q.datesMeta?.toDisagrees && picked.to ? ["to" as const] : [])];
          undo.picked = Object.fromEntries(undo.ends.map((end) => [end, valuePrint(picked[end])]));
          if (chosen) undo.said = target.fact ? { ...chosen.said, n: factsSaying(db, target.fact.id, chosen.said.n, chosen, undo.ends) } : chosen.said;
          else undo.own = true;
          if (target.fact) {
            const row = db
              .prepare("SELECT valid_from, valid_to, updated_at FROM career_nodes WHERE id = ? AND invalidated_at IS NULL")
              .get(target.fact.id) as { valid_from: string | null; valid_to: string | null; updated_at: string | null } | undefined;
            if (!row) throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
            undo.factId = target.fact.id;
            undo.prevFrom = row.valid_from;
            undo.prevTo = row.valid_to;
            undo.prevUpdatedAt = row.updated_at;
            const saw = sawOf(db, target.fact.id, undo.ends);
            if (saw) undo.saw = saw;
            const nextFrom = q.datesMeta?.fromDisagrees ? picked.from : row.valid_from;
            const nextTo = q.datesMeta?.toDisagrees ? picked.to : row.valid_to;
            db.prepare("UPDATE career_nodes SET valid_from = ?, valid_to = ?, updated_at = ? WHERE id = ?").run(
              nextFrom,
              nextTo,
              now,
              target.fact.id,
            );
            about = `node:${target.fact.id}`;
            if (own) {
              // The fact says their year now, which no paper does: what the papers say has not changed, so it is not asked again.
              const next = evaluateQuestions(db, target, buildQuestionContext(db)).find((one) => one.kind === "dates")?.question;
              if (next && next !== q.question) undo.also = next;
            }
          }
        } else if (q.kind === "one_or_two") {
          if (target.fact) undo.factId = target.fact.id;
        } else if (q.kind === "employer_spelling") {
          const cluster = q.spellingCluster!;
          if (answer === "same" || answer.startsWith("s") || answer.startsWith("node:")) {
            const existingNodeOpt = cluster.options.find((o) => o.nodeId !== null);
            if (existingNodeOpt && existingNodeOpt.nodeId !== null) {
              const nodeId = existingNodeOpt.nodeId;
              const nodeRow = db
                .prepare("SELECT id, name, key, attributes, updated_at FROM career_nodes WHERE id = ? AND invalidated_at IS NULL")
                .get(nodeId) as { id: number; name: string; key: string; attributes: string; updated_at: string | null } | undefined;
              if (nodeRow) {
                const attr = parseAttr(nodeRow.attributes);
                const prevAliases = Array.isArray(attr.aliases) ? attr.aliases.filter((a): a is string => typeof a === "string") : [];
                let nextName = nodeRow.name;
                let nextKey = nodeRow.key;
                let didRename = false;
                if (answer.startsWith("s")) {
                  const chosenSpelling = readEmployerFromSuggestion(db, Number(answer.slice(1)), ctx.holds);
                  if (chosenSpelling && chosenSpelling !== nodeRow.name) {
                    const candidateKey = careerNodeKey("employer", chosenSpelling);
                    if (candidateKey !== nodeRow.key) {
                      const clash = db
                        .prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND key = ? AND id <> ?")
                        .get(candidateKey, nodeId) as { id: number } | undefined;
                      if (clash && !knownOnlyFromHeld(db, clash.id)) throw new CardQuestionError("decided", "Another employer on file already has that name.");
                    }
                    nextName = chosenSpelling;
                    nextKey = keyBeside(db, "employer", candidateKey, nodeId);
                    didRename = true;
                  }
                }
                const nextAliases = [...prevAliases];
                let renamedFromAliasIndex: number | undefined;
                if (didRename) {
                  const existingIdx = nextAliases.indexOf(nodeRow.name);
                  if (existingIdx >= 0) {
                    renamedFromAliasIndex = existingIdx;
                  } else {
                    renamedFromAliasIndex = nextAliases.length;
                    nextAliases.push(nodeRow.name);
                  }
                }
                for (const sp of cluster.options.map((o) => o.label)) {
                  if (sp !== nextName && !nextAliases.includes(sp)) nextAliases.push(sp);
                }
                undo.factId = nodeId;
                undo.aliasCountBefore = prevAliases.length;
                undo.aliasCountAfter = nextAliases.length;
                undo.prevUpdatedAt = nodeRow.updated_at;
                const saw = sawOf(db, nodeId, ["attr.aliases"]);
                if (saw) undo.saw = saw;
                if (renamedFromAliasIndex !== undefined) undo.renamedFromAliasIndex = renamedFromAliasIndex;
                const nextAttr = { ...attr, aliases: nextAliases };
                db.prepare("UPDATE career_nodes SET name = ?, key = ?, attributes = ?, updated_at = ? WHERE id = ?").run(
                  nextName,
                  nextKey,
                  JSON.stringify(nextAttr),
                  now,
                  nodeId,
                );
                // They are one now: what the owner made private of any of them is private under all their names.
                keepName(db, nodeId, now);
                keepNamesOf(db, cluster.options.flatMap((o) => o.nodeId ?? []), now);
                if (didRename) {
                  const evIds = (
                    db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${nodeId}`) as Array<{ id: number }>
                  ).map((r) => r.id);
                  reindexFact(db, nodeId, evIds);
                }
                about = `node:${nodeId}`;
              }
            }
          }
        } else if (q.kind === "source_no") {
          const meta = q.sourceNoMeta!;
          if (answer === "stays") {
            const refusedIds: number[] = [];
            for (const id of meta.denialSuggestionIds) {
              refuseOneIn(db, id, now, ctx.holds);
              refusedIds.push(id);
            }
            const setAsideIds: number[] = [];
            const refSugId = q.suggestionIds[0] ?? 0;
            const insertAside = db.prepare("INSERT OR IGNORE INTO evidence_set_aside (evidence_id, suggestion_id, at) VALUES (?, ?, ?)");
            for (const evId of meta.denialEvidenceIds) {
              insertAside.run(evId, refSugId, now);
              setAsideIds.push(evId);
            }
            if (refusedIds.length) undo.refusedIds = refusedIds;
            if (setAsideIds.length) undo.setAsideIds = setAsideIds;
            if (target.fact) {
              undo.factId = target.fact.id;
              about = `node:${target.fact.id}`;
            }
            // Waiting ids that must remain waiting for safe undo are the affirming suggestions only (denials were just refused).
            undo.waitingIds = meta.affirmingSuggestionIds;
          } else if (answer === "goes") {
            const refusedIds: number[] = [];
            for (const id of meta.affirmingSuggestionIds) {
              refuseOneIn(db, id, now, ctx.holds);
              refusedIds.push(id);
            }
            if (refusedIds.length) undo.refusedIds = refusedIds;
            if (target.fact) {
              const nodeRow = db
                .prepare("SELECT updated_at FROM career_nodes WHERE id = ? AND invalidated_at IS NULL")
                .get(target.fact.id) as { updated_at: string | null } | undefined;
              if (nodeRow) {
                undo.invalidatedFactId = target.fact.id;
                undo.factId = target.fact.id;
                undo.prevUpdatedAt = nodeRow.updated_at;
                db.prepare("UPDATE career_nodes SET invalidated_at = ?, updated_at = ? WHERE id = ?").run(now, now, target.fact.id);
                const evIds = (
                  db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${target.fact.id}`) as Array<{ id: number }>
                ).map((r) => r.id);
                reindexFact(db, target.fact.id, evIds);
                about = `node:${target.fact.id}`;
              }
            }
            // Waiting ids that must remain waiting are the denial suggestions (affirming ones were just refused).
            undo.waitingIds = meta.denialSuggestionIds;
          }
        } else if (q.kind === "version") {
          const newName = readNameFromChoice(db, answer, ctx.holds);
          if (target.fact) {
            const nodeRow = db
              .prepare("SELECT id, name, key, valid_from, valid_to, attributes, updated_at FROM career_nodes WHERE id = ? AND invalidated_at IS NULL")
              .get(target.fact.id) as
              | {
                  id: number;
                  name: string;
                  key: string;
                  valid_from: string | null;
                  valid_to: string | null;
                  attributes: string;
                  updated_at: string | null;
                }
              | undefined;
            if (!nodeRow) throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");

            undo.factId = nodeRow.id;
            about = `node:${nodeRow.id}`;

            if (newName !== nodeRow.name) {
              // Find which suggestion carries the old name so undo NEVER stores the certificate name string (rt-40b / D71).
              const oldKey = certificateNameKey(nodeRow.name);
              let oldNameFrom: number | null = null;
              for (const id of target.ids) {
                const sRow = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
                const free = sRow ? saidFreely(sRow, ctx.holds) : null;
                if (free?.change.do === "fact" && certificateNameKey(free.change.name) === oldKey) {
                  oldNameFrom = id;
                  break;
                }
              }
              if (oldNameFrom === null) {
                const priors = db
                  .prepare("SELECT * FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ? ORDER BY id DESC")
                  .all(target.fact.id) as unknown as SuggestionRow[];
                for (const prior of priors) {
                  const free = saidFreely(prior, ctx.holds);
                  if (free?.change.do === "fact" && certificateNameKey(free.change.name) === oldKey) {
                    oldNameFrom = prior.id;
                    break;
                  }
                }
              }

              const attr = parseAttr(nodeRow.attributes);
              const dates = datesOf({ kind: "certification", validFrom: nodeRow.valid_from, validTo: nodeRow.valid_to, attributes: attr });
              const newKey = certificateKey({
                name: newName,
                ...(typeof attr.issuer === "string" && attr.issuer.trim() ? { issuer: attr.issuer.trim() } : {}),
                ...(typeof attr.credentialId === "string" && attr.credentialId.trim() ? { credentialId: attr.credentialId.trim() } : {}),
                ...(dates.from ? { from: dates.from } : {}),
                ...(dates.to ? { to: dates.to } : {}),
              });
              keepName(db, nodeRow.id, now);
              const rename = (): unknown => db.prepare("UPDATE career_nodes SET name = ?, key = ?, updated_at = ? WHERE id = ?").run(newName, keyBeside(db, "certification", newKey, nodeRow.id), now, nodeRow.id);
              keepCertificatesOne(db, rename, () => new CardQuestionError("decided", "Another certificate on file already has that name."));
              const evIds = (
                db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${nodeRow.id}`) as Array<{ id: number }>
              ).map((r) => r.id);
              reindexFact(db, nodeRow.id, evIds);

              undo.renamed = true;
              undo.oldNameFrom = oldNameFrom;
              if (oldNameFrom === null) Object.assign(undo, nameKept(db, nodeRow.id, nodeRow.name, ctx.evHolds));
              undo.prevUpdatedAt = nodeRow.updated_at;
            }
          }
        } else if (q.kind === "which_stay") {
          const stayId = Number(answer.slice("node:".length));
          const tieIds = q.whichStayMeta!.tieSuggestionIds;
          const tieRows = tieIds.map((id) => {
            const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
            if (!row || row.state !== "waiting") throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
            const free = saidFreely(row, ctx.holds);
            if (!free || free.change.do !== "tie") throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
            return { row, tie: free.change };
          });

          // If the near end is on file or is a near skill/concept/methodology that can be ensured, accept the tie onto stayId right away.
          const firstTie = tieRows[0]!.tie;
          const currentFacts = factIdentities(db);
          let nearReady = false;
          let skillTakeBack: number[] = [];

          const nearExisting = [...currentFacts.byId.values()].some(
            ([entry]) =>
              entry &&
              !entry.row.invalidated_at &&
              entry.row.kind === firstTie.kind &&
              careerNodeKey(entry.row.kind, entry.row.name) === careerNodeKey(firstTie.kind, firstTie.name),
          );
          if (nearExisting) {
            nearReady = true;
          } else if (NEAR_KINDS.has(firstTie.kind)) {
            const res = acceptLineIn(
              db,
              {
                ids: [],
                fact: null,
                apart: true,
                change: { do: "fact", kind: firstTie.kind, name: firstTie.name },
                edit: true,
              },
              now,
            );
            skillTakeBack = res.takeBack;
            nearReady = true;
          }

          undo.stayId = stayId;
          if (nearReady) {
            const acceptedTieIds: number[] = [];
            let lastEdgeLink: string | null = null;
            for (const { row, tie } of tieRows) {
              const accepted = acceptTie(db, row, tie, now, "owner", { holds: ctx.holds, farId: stayId });
              acceptedTieIds.push(row.id);
              lastEdgeLink = accepted.link;
            }
            if (lastEdgeLink?.startsWith("sosia:edge/")) {
              about = `edge:${lastEdgeLink.slice("sosia:edge/".length)}`;
            }
            undo.takeBack = [...acceptedTieIds.reverse(), ...skillTakeBack];
            // Tie suggestions were just accepted into state='yes', so don't expect them to remain 'waiting' on undo.
            delete undo.waitingIds;
          }
        }
      }

      // A number of its own and no print: it stays when the question's values are forgotten (kept-prints.ts).
      const afterPrint = `${ANSWER}${randomBytes(16).toString("hex")}`;
      undo.afterPrint = afterPrint;
      upsertAnswer.run(q.question, q.kind, about, answer, JSON.stringify(q.suggestionIds), JSON.stringify(undo), "answered", now);
      return { print: afterPrint, state: "answered" };
    } catch (error) {
      if (error instanceof DecisionError) {
        const code: CardQuestionErrorCode = error.code === "not_found" ? "changed" : "decided";
        const msg =
          error.code === "not_found"
            ? "This line changed since it was shown. Look at it again."
            : "This line could not be changed as requested. Look at it again.";
        throw new CardQuestionError(code, msg);
      }
      throw error;
    }
  });
}

const OWN_NOTE = /^sosia:(?:suggestion|fact)\//;
type NamePiece = { id: number; source: string; passage: string; stance: string | null; created_at: string };
const namePieces = (db: DatabaseSync, factId: number): NamePiece[] =>
  (db.prepare("SELECT id, source, passage, stance, created_at FROM career_evidence WHERE target = ? ORDER BY id").all(`node:${factId}`) as unknown as NamePiece[]).filter((piece) => !OWN_NOTE.test(piece.source));
/** How an undo finds the name a fact had: where a passage has it, so that no paper's words are kept twice. An open passage first. */
function nameKept(db: DatabaseSync, factId: number, name: string, evHolds: EvidenceHolds): Pick<QuestionUndo, "oldNameIn" | "oldName"> {
  const said = namePieces(db, factId).filter((piece) => piece.passage.includes(name)), piece = said.find((one) => evHolds(one) === null) ?? said[0];
  return piece ? { oldNameIn: [Number(piece.id), piece.passage.indexOf(name), name.length] } : { oldName: name };
}
/** The name a fact had before a "which version" answer. Not while only a held paper gives it, or once its paper is forgotten. */
function nameBefore(db: DatabaseSync, factId: number, undo: QuestionUndo, answeredAt: string): string {
  const FORGOTTEN = "Part of this answer was forgotten; it cannot be taken back.", HELD = "A source behind this answer is held; release it before taking this back.";
  const holds = sourceHolds(db);
  if (typeof undo.oldNameFrom === "number") {
    const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(undo.oldNameFrom) as SuggestionRow | undefined;
    if (!row) throw new CardQuestionError("decided", FORGOTTEN);
    const free = saidFreely(row, holds);
    if (!free) throw new CardQuestionError("decided", HELD);
    if (free.change.do !== "fact") throw new CardQuestionError("decided", "This answer cannot be taken back.");
    return free.change.name;
  }
  if (!undo.oldNameIn && undo.oldName === undefined) throw new CardQuestionError("decided", "The name it had before was not kept, so this answer cannot be taken back.");
  const pieces = namePieces(db, factId), [id, from, length] = undo.oldNameIn ?? [0, 0, 0];
  // Another piece can get the number of one that went.
  const at = undo.oldNameIn && pieces.find((piece) => Number(piece.id) === id && piece.created_at <= answeredAt), name = undo.oldName ?? at?.passage.slice(from, from + length);
  if (!name) throw new CardQuestionError("decided", "The paper that gave the name it had before is not on it any more, so this answer cannot be taken back.");
  const evHolds = evidenceHolds(db, holds);
  if (pieces.some((piece) => heldOnRecord(evHolds, piece)) && !pieces.some((piece) => evHolds(piece) === null && piece.stance !== "denies" && containsText(piece.passage, name))) throw new CardQuestionError("decided", HELD);
  return name;
}

const answerPicks = (answer: string | null): boolean => answer !== null && !["unknown", "other", "later"].includes(answer);

/** Whether an older answer is about the same dates, one that a newer paper did not fit. */
function saidEarlier(db: DatabaseSync, { rowid, about, suggestion_ids, answer }: QuestionAnswerRow & { rowid: number }, undo: QuestionUndo): boolean {
  const ids = new Set(JSON.parse(suggestion_ids) as number[]), ends = endsAnswered(answer ?? "", undo) ?? [];
  const older = db.prepare("SELECT about, answer, suggestion_ids, undo FROM question_answers WHERE kind = 'dates' AND state = 'answered' AND rowid < ?").all(rowid) as unknown as QuestionAnswerRow[];
  return older.some((one) => ((about !== null && one.about === about) || (JSON.parse(one.suggestion_ids) as number[]).some((id) => ids.has(id))) && (endsAnswered(one.answer ?? "", one.undo ? (JSON.parse(one.undo) as QuestionUndo) : null) ?? []).some((end) => ends.includes(end)));
}

/** Whether a fact has no evidence, no tie, no yes, no word of the owner's and no other program behind it. */
const nothingGives = (db: DatabaseSync, id: number): boolean =>
  db.prepare(`SELECT 1 FROM career_nodes n WHERE n.id = ?1 AND n.confirmation_state <> 'owner_confirmed' AND n.summary IS NULL
    AND NOT EXISTS (SELECT 1 FROM career_evidence WHERE target = 'node:' || ?1)
    AND NOT EXISTS (SELECT 1 FROM career_edges WHERE from_id = ?1 OR to_id = ?1)
    AND NOT EXISTS (SELECT 1 FROM career_facets WHERE node_id = ?1)
    AND NOT EXISTS (SELECT 1 FROM owner_yes WHERE node_id = ?1)
    AND NOT EXISTS (SELECT 1 FROM piece_origin WHERE piece = 'sosia:fact/' || ?1 AND program = 'gigradar')
    AND NOT EXISTS (SELECT 1 FROM joins WHERE undone_at IS NULL AND (keep_id = ?1 OR drop_id = ?1))
    AND NOT EXISTS (SELECT 1 FROM suggestions WHERE state = 'yes' AND (json_extract(undo, '$.nodeId') = ?1 OR json_extract(undo, '$.madeEmployer.id') = ?1))`).get(id) !== undefined;

/**
 * Atomically takes back both the owner's answer to a card question and whatever it changed.
 * Refuses cleanly if the print does not match, if part of the answer was forgotten, or if a later yes rests on it.
 */
export function takeBackAnswer(home: string, print: string, question: string, opts: { now?: string } = {}): void {
  const now = opts.now ?? new Date().toISOString();
  write(home, (db) => keepCertificatesOne(db, () => {
    try {
      if (!hasQuestionAnswersTable(db)) throw new CardQuestionError("not_found", "No answer is stored for that question.");
      // What it puts back can go for good with it: then no name of a forgotten paper may be left in the room it took.
      if (everForgotten(db)) db.exec("PRAGMA secure_delete = ON");
      // After a forget an answer can go by another number: a window that was open then still knows what it is taken back by.
      const row = (db.prepare("SELECT rowid, * FROM question_answers WHERE question = ?").get(question) ??
        (print.startsWith(ANSWER) ? db.prepare("SELECT rowid, * FROM question_answers WHERE json_extract(undo, '$.afterPrint') = ? OR json_extract(undo, '$.was') = ?").get(print, print) : undefined)) as (QuestionAnswerRow & { rowid: number }) | undefined;
      if (!row) throw new CardQuestionError("not_found", "No answer is stored for that question.");
      if (!row.undo) throw new CardQuestionError("decided", "Part of this answer was forgotten; it cannot be taken back.");

      let undo: QuestionUndo;
      try {
        undo = JSON.parse(row.undo) as QuestionUndo;
      } catch {
        throw new CardQuestionError("decided", "This answer cannot be taken back.");
      }

      if (undo.afterPrint === undefined) throw new CardQuestionError("decided", "Part of this answer was forgotten; it cannot be taken back.");
      if (print !== undo.afterPrint && print !== undo.shownPrint) {
        throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
      }

      if (undo.later) {
        db.prepare("DELETE FROM question_answers WHERE question = ?").run(row.question);
        return;
      }

      // What came in since because of this answer goes out with it: no job stays at a firm its own papers do not name.
      // The job whose dates were asked stays on file, with that end open.
      const back = new Set(cameWith(db, row, undo.kind === "dates" ? [...(undo.taken ?? []), ...(undo.factId !== undefined ? [undo.factId] : [])] : []));
      // Refuse if the owner decided on any waiting suggestion of the line since. What a pass took in is no word of theirs.
      if (undo.waitingIds?.length) {
        const states = db
          .prepare("SELECT id, state, accepted_by FROM suggestions WHERE id IN (SELECT value FROM json_each(?))")
          .all(JSON.stringify(undo.waitingIds)) as Array<{ id: number; state: string; accepted_by: string | null }>;
        const taken = states.filter((s) => s.state === "yes" && s.accepted_by === "auto").map((s) => Number(s.id));
        if (states.length !== undo.waitingIds.length || states.some((s) => s.state !== "waiting" && !taken.includes(Number(s.id)))) {
          throw new CardQuestionError("decided", LATER_RESTS_ON_LINE);
        }
        // Dates: the job stays as the pass takes it in without an answer, with that end open. Of any other question no pass
        // takes a line in that is not answered, so the line waits again.
        // So it does where they had said another year before this one.
        if (taken.length && (undo.kind !== "dates" || saidEarlier(db, row, undo))) for (const id of taken) back.add(id);
      }
      if (back.size) {
        if (undo.kind === "employer_spelling" && undo.factId === undefined && answerPicks(row.answer) && yesSince(db, row, () => false)) throw new CardQuestionError("decided", YES_FIRST);
        const stays = giveBackIn(db, [...back], now);
        if (stays) throw new CardQuestionError("decided", staysBecause(db, stays));
        undo = JSON.parse((db.prepare("SELECT undo FROM question_answers WHERE question = ?").get(row.question) as { undo: string }).undo) as QuestionUndo;
      }
      if (undo.taken && undo.factId !== undefined) {
        const fact = db.prepare("SELECT confirmation_state FROM career_nodes WHERE id = ? AND invalidated_at IS NULL").get(undo.factId) as { confirmation_state: string } | undefined;
        if (!fact || fact.confirmation_state === "owner_confirmed") throw new CardQuestionError("decided", factStays(db, undo.factId));
      }

      // Refuse if a later yes touched the modified fact node, or if the node was later invalidated.
      if (undo.factId !== undefined && undo.seqBefore !== undefined) {
        const laterYes = db
          .prepare(
            "SELECT id FROM suggestions WHERE state = 'yes' AND accepted_by IS NOT 'auto' AND json_extract(undo, '$.nodeId') = ? AND CAST(json_extract(undo, '$.seq') AS INTEGER) > ? LIMIT 1",
          )
          .get(undo.factId, undo.seqBefore) as { id: number } | undefined;
        if (laterYes) {
          throw new CardQuestionError("decided", LATER_RESTS_ON_LINE);
        }
        const laterAnswer = db
          .prepare("SELECT 1 FROM question_answers WHERE state = 'answered' AND about = ? AND rowid > ? LIMIT 1")
          .get(`node:${undo.factId}`, row.rowid) as { 1: number } | undefined;
        if (laterAnswer) {
          throw new CardQuestionError("decided", LATER_RESTS_ON_LINE);
        }
        if (undo.invalidatedFactId === undefined) {
          const cur = db
            .prepare("SELECT invalidated_at FROM career_nodes WHERE id = ?")
            .get(undo.factId) as { invalidated_at: string | null } | undefined;
          if (!cur || cur.invalidated_at) {
            throw new CardQuestionError("decided", factStays(db, undo.factId));
          }
        }
      }

      // Undo which_stay accepted ties via takeBackIn (which also guards against later yeses on the edge/nodes).
      if (undo.takeBack?.length) {
        for (const id of undo.takeBack) takeBackIn(db, id);
      }

      // Undo source_no refusals & evidence_set_aside & invalidation.
      if (undo.refusedIds?.length) {
        const rows = db
          .prepare("SELECT id, state FROM suggestions WHERE id IN (SELECT value FROM json_each(?))")
          .all(JSON.stringify(undo.refusedIds)) as Array<{ id: number; state: string }>;
        if (rows.length !== undo.refusedIds.length || rows.some((r) => r.state !== "no")) {
          throw new CardQuestionError("decided", LATER_RESTS_ON_LINE);
        }
        const restore = db.prepare("UPDATE suggestions SET state = 'waiting', decided_at = NULL, undo = NULL WHERE id = ?");
        for (const id of undo.refusedIds) restore.run(id);
      }
      if (undo.setAsideIds?.length) {
        const dropAside = db.prepare("DELETE FROM evidence_set_aside WHERE evidence_id = ?");
        for (const evId of undo.setAsideIds) dropAside.run(evId);
      }
      if (undo.invalidatedFactId !== undefined) {
        db.prepare("UPDATE career_nodes SET invalidated_at = NULL, updated_at = ? WHERE id = ?").run(
          undo.prevUpdatedAt ?? now,
          undo.invalidatedFactId,
        );
        const evIds = (
          db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${undo.invalidatedFactId}`) as Array<{ id: number }>
        ).map((r) => r.id);
        reindexFact(db, undo.invalidatedFactId, evIds);
      }

      // Undo dates update on fact node.
      if (undo.kind === "dates" && undo.factId !== undefined) {
        db.prepare("UPDATE career_nodes SET valid_from = ?, valid_to = ?, updated_at = ? WHERE id = ?").run(
          undo.prevFrom ?? null,
          undo.prevTo ?? null,
          undo.prevUpdatedAt ?? now,
          undo.factId,
        );
        giveSawBack(db, undo.factId, undo.saw);
        // Taken in by a pass, and without their word its papers differ again: it is asked on the job itself.
        if (undo.open?.length) {
          const line = db.prepare("SELECT id, open_dates FROM auto_accepts WHERE target = ? AND state = 'active' ORDER BY made DESC, id LIMIT 1").get(`node:${undo.factId}`) as { id: number; open_dates: string } | undefined;
          if (line) db.prepare("UPDATE auto_accepts SET open_dates = ? WHERE id = ?").run(JSON.stringify([...new Set([...(JSON.parse(line.open_dates) as End[]), ...undo.open])].sort()), line.id);
        }
      }

      // Undo employer_spelling alias/name update on employer node (restoring old name from aliases, zero paper words in undo).
      if (undo.kind === "employer_spelling" && undo.factId !== undefined && undo.aliasCountBefore !== undefined) {
        const nodeRow = db
          .prepare("SELECT id, name, key, attributes, invalidated_at FROM career_nodes WHERE id = ?")
          .get(undo.factId) as { id: number; name: string; key: string; attributes: string; invalidated_at: string | null } | undefined;
        if (!nodeRow || nodeRow.invalidated_at) {
          throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
        }
        const attr = parseAttr(nodeRow.attributes);
        const curAliases = Array.isArray(attr.aliases) ? attr.aliases.filter((a): a is string => typeof a === "string") : [];
        if (undo.aliasCountAfter !== undefined && curAliases.length !== undo.aliasCountAfter) {
          throw new CardQuestionError("decided", LATER_RESTS_ON_LINE);
        }
        let restoredName = nodeRow.name;
        let restoredKey = nodeRow.key;
        let didRename = false;
        if (undo.renamedFromAliasIndex !== undefined) {
          const oldName = curAliases[undo.renamedFromAliasIndex];
          if (!oldName) throw new CardQuestionError("decided", "This answer cannot be taken back.");
          const oldKey = careerNodeKey("employer", oldName);
          if (oldKey !== nodeRow.key) {
            const clash = db
              .prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND key = ? AND id <> ?")
              .get(oldKey, nodeRow.id) as { id: number } | undefined;
            if (clash && !knownOnlyFromHeld(db, clash.id)) throw new CardQuestionError("decided", "Another employer on file already has that name.");
          }
          restoredName = oldName;
          restoredKey = keyBeside(db, "employer", oldKey, nodeRow.id);
          didRename = true;
        } else if (undo.oldNameFrom !== undefined && undo.oldNameFrom !== null) {
          const holds = sourceHolds(db);
          const oldEmp = readEmployerFromSuggestion(db, undo.oldNameFrom, holds);
          if (!oldEmp) throw new CardQuestionError("decided", "Part of this answer was forgotten; it cannot be taken back.");
          const oldKey = careerNodeKey("employer", oldEmp);
          if (oldKey !== nodeRow.key) {
            const clash = db
              .prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND key = ? AND id <> ?")
              .get(oldKey, nodeRow.id) as { id: number } | undefined;
            if (clash && !knownOnlyFromHeld(db, clash.id)) throw new CardQuestionError("decided", "Another employer on file already has that name.");
          }
          restoredName = oldEmp;
          restoredKey = keyBeside(db, "employer", oldKey, nodeRow.id);
          didRename = true;
        }
        const aliases = curAliases.slice(0, undo.aliasCountBefore);
        const names = new Set([restoredName, ...aliases].map((name) => careerNodeKey("employer", name)));
        if (yesSince(db, row, (key) => names.has(key))) throw new CardQuestionError("decided", YES_FIRST);
        const nextAttr = { ...attr };
        if (aliases.length) nextAttr.aliases = aliases;
        else delete nextAttr.aliases;
        keepName(db, nodeRow.id, now);
        db.prepare("UPDATE career_nodes SET name = ?, key = ?, attributes = ?, updated_at = ? WHERE id = ?").run(
          restoredName,
          restoredKey,
          JSON.stringify(nextAttr),
          undo.prevUpdatedAt ?? now,
          nodeRow.id,
        );
        giveSawBack(db, nodeRow.id, undo.saw);
        if (didRename) {
          const evIds = (
            db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${nodeRow.id}`) as Array<{ id: number }>
          ).map((r) => r.id);
          reindexFact(db, nodeRow.id, evIds);
        }
      }

      // Undo version rename on certificate node, reading old name live through sourceHolds (rt-40b).
      if (undo.kind === "version" && undo.factId !== undefined && undo.renamed) {
        const oldName = nameBefore(db, undo.factId, undo, row.answered_at);
        const nodeRow = db
          .prepare("SELECT id, valid_from, valid_to, attributes, invalidated_at FROM career_nodes WHERE id = ?")
          .get(undo.factId) as { id: number; valid_from: string | null; valid_to: string | null; attributes: string; invalidated_at: string | null } | undefined;
        if (!nodeRow || nodeRow.invalidated_at) {
          throw new CardQuestionError("changed", "This line changed since it was shown. Look at it again.");
        }
        const attr = parseAttr(nodeRow.attributes);
        const dates = datesOf({ kind: "certification", validFrom: nodeRow.valid_from, validTo: nodeRow.valid_to, attributes: attr });
        const oldKey = certificateKey({
          name: oldName,
          ...(typeof attr.issuer === "string" && attr.issuer.trim() ? { issuer: attr.issuer.trim() } : {}),
          ...(typeof attr.credentialId === "string" && attr.credentialId.trim() ? { credentialId: attr.credentialId.trim() } : {}),
          ...(dates.from ? { from: dates.from } : {}),
          ...(dates.to ? { to: dates.to } : {}),
        });
        keepName(db, nodeRow.id, now);
        // Whether another one says the same by now is for keepCertificatesOne, around all of this.
        db.prepare("UPDATE career_nodes SET name = ?, key = ?, updated_at = ? WHERE id = ?").run(
          oldName,
          keyBeside(db, "certification", oldKey, nodeRow.id),
          undo.prevUpdatedAt ?? now,
          nodeRow.id,
        );
        const evIds = (
          db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${nodeRow.id}`) as Array<{ id: number }>
        ).map((r) => r.id);
        reindexFact(db, nodeRow.id, evIds);
      }

      db.prepare("DELETE FROM question_answers WHERE question = ?").run(row.question);
      // A firm that only a forgotten paper had named stood there for what came in with the answer.
      if (undo.kind === "employer_spelling" && undo.factId !== undefined && nothingGives(db, undo.factId) && everForgotten(db)) {
        keepNamesOf(db, [undo.factId], now);
        dropFact(db, undo.factId);
      }
    } catch (error) {
      if (error instanceof DecisionError) {
        throw new CardQuestionError("decided", LATER_RESTS_ON_LINE);
      }
      throw error;
    }
  }, () => new CardQuestionError("decided", LATER_RESTS)));
}
