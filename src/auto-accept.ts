// Automatic acceptance (rt-27b, rt-66): a pass puts to use what enough sources agree on, marked as automatic.
// It is never the owner's yes: no owner_yes, no confirmed fact, no level. The log keeps ids only; names are
// read live when they are shown (D51, D81). Passes are shut in every release until rt-28b opens them (src/passes-open.ts).
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import type {
  AutoAgain,
  AutoLevel,
  AutoLog,
  AutoLogJob,
  AutoLogLine,
  AutoLogPass,
  AutoLogSource,
  AutoLook,
  AutoNoticeInfo,
  AutoPass,
  AutoRated,
  AutoRatedBack,
  AutoRating,
  AutoReason,
  AutoSetResult,
  AutoSettings,
  AutoUndo,
  AutoWhich,
  JudgeHand,
  JudgeLine,
  JudgeRest,
  LeftLine,
  LeftOut,
  LeftOutWhy,
  UndoProgress,
} from "../web/src/api/passes.ts";
import {
  employerCore,
  pairHasTitleRelation,
  type QuestionKind,
  type TitleClaimTuple,
  readQuestionAnswers,
} from "./card-questions.ts";
import {
  type AutoCandidate,
  type AutoFactCandidate,
  type AutoFactKind,
  type AutoTieCandidate,
  type LineWords,
  readOf,
  waitingForAuto,
  type LineAnswers,
} from "./career-cards.ts";
import { carryAnswersIn, type TakenAnswers } from "./answers-taken.ts";
import { withAnswer } from "./came-with.ts";
import { answersOn } from "./said-before.ts";
import { certificateNameKey, sameCertificate } from "./certificates.ts";
import { COMMIT, commitKey } from "./commit-link.ts";
import { keepNamesOf } from "./kept-names.ts";
import { pruneEmptyAutoMadeEmployer } from "./employer-edges.ts";
import { datesDisagree, sharedDate } from "./conflicts.ts";
import { onOneSource, sourceKeyOf } from "./distinct-sources.ts";
import { type FactsShown, factsShown } from "./fact-shown.ts";
import { datesOf } from "./graph/dates.ts";
import { careerNodeKey, type CareerEdgeRelation } from "./graph/index.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { bylinedBySomeoneElse, type HardlyShownChoices, readHardlyShown } from "./hardly-shown.ts";
import { evidenceHolds, evidenceSetAside, indexEvidence } from "./held.ts";
import { getMeta, LESSONS_FILE, openTwin, setMeta, TWIN_APPLICATION_ID, TWIN_FORMAT, twinDbPath } from "./home.ts";
import { joinedInto } from "./joined.ts";
import { idsIn, piecesIn } from "./gone-pieces.ts";
import { piecesThatGo } from "./own-marks.ts";
import { alive, BusyError } from "./lock.ts";
import { stripHiddenHtml } from "./material/suggest.ts";
import { documentPageUrl, ownDocumentText } from "./material/text-identity.ts";
import { PASSES_OPEN } from "./passes-open.ts";
import { type Holds, pastHolds, sourceHolds } from "./recording-hold.ts";
import {
  type Change,
  DecisionError,
  DOCUMENT,
  indexTakenIn,
  indexUndone,
  nextSeq,
  prepareUndoTakenIn,
  programOf,
  type EdgeOnFile,
  isAutoEmployerEdge,
  type RatedYes,
  refuseOneIn,
  saidFreely,
  sayYesByRatingIn,
  sourcesOf,
  type SuggestionRow,
  takeBackRatedYesIn,
  takeInIn,
  takeInTieIn,
  type TookIn,
  undoTakenInIn,
  workedOnSince,
  write,
  writer,
} from "./record.ts";
import { type Piece, type Stated, statesFor } from "./state.ts";
import {
  certificateIdentity,
  employerOf,
  factIdentities,
  factMatches,
  firstDay,
  gluedRoleIdentity,
  lastDay,
  namedKey,
  normalizedDates,
  saysTheSame,
  SCOPED,
  splitGluedRole,
  startsMeet,
  undonePrint,
  type FactIdentities,
  type FactRow,
} from "./suggestion-identity.ts";
import { refusalIndex, refusedAcross, refusedTie } from "./suggestion-refusals.ts";
import { headingAbove } from "./tie-heading.ts";
import { certRowMatchesTieEnd, endOnFile, liveEdge, relationOf, type Tie, type TieEnd } from "./ties.ts";

export { LESSONS_FILE, PASSES_OPEN };
export type { AutoAgain, AutoLevel, AutoLog, AutoLogJob, AutoLogLine, AutoLogPass, AutoLogSource, AutoLook, AutoNoticeInfo, AutoPass, AutoRated, AutoRatedBack, AutoRating, AutoReason, AutoSetResult, AutoSettings, AutoUndo, AutoWhich, JudgeHand, JudgeLine, JudgeRest, LeftLine, LeftOut, LeftOutWhy, UndoProgress };

export const AUTO_LEVELS = ["careful", "wide"] as const;
/** What the owner can say of a line (rt-86), and why it is wrong. */
export const AUTO_RATINGS = ["right", "wrong", "not_sure"] as const;
export const AUTO_REASONS = ["wrong_date", "wrong_employer", "not_me", "doubled", "says_too_much", "other"] as const;
/** Goes up when the rules below change, so the log says by which ones a line came in. */
export const RULE_VERSION = "3";
/** Lines written per transaction before committing and yielding to the server (S1). */
export const BATCH_LINES = 20;
/** Lines undone per transaction before committing and yielding to the server (S4, rt-67). */
export const UNDO_BATCH_LINES = 50;
/** Max ms per undo transaction (500ms lets 50-line batches finish intact while keeping 1-item mock-clock tests working). */
const UNDO_STEP_MS = 500;

const isOpen = (open?: boolean): boolean => PASSES_OPEN || open === true;

/**
 * The switch and level for automatic passes.
 * An old literal `"on"` or `"off"` stored while passes were shut is read as not chosen
 * (defaulting to on at `careful`); an explicit `"0"` stays off forever, including across upgrades.
 */
export const autoSettings = (db: DatabaseSync, opts: { open?: boolean } = {}): AutoSettings => {
  if (!isOpen(opts.open)) return { enabled: false, level: "careful" };
  const raw = getMeta(db, "auto_enabled");
  if (raw === "on" || raw === "off") return { enabled: true, level: "careful" };
  return {
    enabled: raw !== "0",
    level: getMeta(db, "auto_level") === "wide" ? "wide" : "careful",
  };
};

export function setAuto(home: string, input: Partial<AutoSettings>, opts: { open?: boolean; now?: string } = {}): AutoSettings {
  return write(home, (db) => {
    const raw = getMeta(db, "auto_enabled");
    const wasLegacy = raw === "on" || raw === "off";
    if (input.enabled !== undefined) {
      setMeta(db, "auto_enabled", input.enabled ? "1" : "0");
      setMeta(db, "auto_off_since", input.enabled ? "" : (opts.now ?? new Date().toISOString()));
    } else if (wasLegacy) {
      setMeta(db, "auto_enabled", "1");
    }
    if (input.level !== undefined) {
      setMeta(db, "auto_level", input.level);
    } else if (wasLegacy) {
      setMeta(db, "auto_level", "careful");
    }
    return autoSettings(db, opts);
  });
}

/** First-time Home notice for the first finished pass that took in lines, until answered. */
export function autoNotice(db: DatabaseSync, opts: { open?: boolean } = {}): AutoNoticeInfo | null {
  if (!isOpen(opts.open)) return null;
  if (getMeta(db, "mode") === "mirror") return null;
  if (!hasTable(db, "auto_passes")) return null;
  const first = db
    .prepare(
      `SELECT id, accepted_count AS taken
       FROM auto_passes
       WHERE status != 'running' AND accepted_count > 0
       ORDER BY id ASC
       LIMIT 1`,
    )
    .get() as { id: number; taken: number } | undefined;
  if (!first) return null;
  const passId = Number(first.id);
  const answered = Number(getMeta(db, "auto_notice_answered") ?? "0");
  if (Number.isFinite(answered) && answered >= passId) return null;
  const facts = (db.prepare("SELECT target FROM auto_accepts WHERE pass_id = ? AND state = 'active' AND target LIKE 'node:%'").all(passId) as Array<{ target: string }>).map((row) => Number(row.target.slice("node:".length)));
  return { pass: passId, taken: Number(first.taken), answered: withAnswer(db, facts).size };
}

/** Records that the owner answered the Home notice for `pass`, so it does not come back for that pass. */
export function answerAutoNotice(home: string, pass: number, _opts: { open?: boolean } = {}): { ok: true; pass: number } {
  return write(home, (db) => {
    const prev = Number(getMeta(db, "auto_notice_answered") ?? "0");
    const next = Number.isFinite(prev) && prev > pass ? prev : pass;
    setMeta(db, "auto_notice_answered", String(next));
    return { ok: true, pass };
  });
}

// ---- the rules ----

const WHY = {
  against: "a source says it is not so",
  unplaced: "it could be more than one stay",
  confirmed: "you said yes to that fact, and a pass never changes it",
  undone: "you undid it",
  refused: "you said no to it",
  employer_refused: "you said no to its employer",
  on_file: "a fact on file already says this",
  one_source: "only one source says it",
  missing_end: "one of its ends is not on file yet",
  missing_employer: "no employer is named",
  missing_giver: "no giver is named",
  held: "its source is held",
  gone: "what it was read from is gone",
  answered: "it has an answer already",
  changed: "it changed in the meantime",
  asked_again: "your answer does not cover all of it",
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
      /** The owner's answers that go with it. */
      took?: TakenAnswers;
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
  to: string | null;
  cert?: { issuer?: string; credentialId?: string; from?: string; to?: string };
  lineKey: string;
}

const NEAR_KINDS = new Set<string>(["skill", "concept", "methodology"]);
const USE_FAR_KINDS = new Set<string>(["project", "role", "employer"]);
const NEEDS_EMPLOYER_KINDS = new Set<string>(["role", "project", "outcome"]);
const EXTRA_OTHER_PEOPLE_START = /^(?:---\s*Written by other people\s*---|Other people's words \(not the owner's own writing\)\.)\s*$/im;
const RECORDING_TURN = /^sosia:recording\/(\d+)#turn=(\d+)$/;

function ownPart(text: string): string {
  let own = ownDocumentText(text);
  const match = EXTRA_OTHER_PEOPLE_START.exec(own);
  if (match) own = own.slice(0, match.index).trimEnd();
  return own;
}

const normCred = (value: string): string => value.normalize("NFKC").trim().toLowerCase();
const dateCompatible = (a?: string, b?: string): boolean => !a || !b || a.startsWith(b) || b.startsWith(a);

function parseNodeAttrs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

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
  const answers = readQuestionAnswers(db);
  const facts = factIdentities(db), refusals = refusalIndex(db, facts);
  const keyOf = (kind: string, name: string): string =>
    `${kind}|${kind === "certification" ? certificateNameKey(name) : careerNodeKey(kind as Change["kind"], name)}`;
  const employerAliasesOf = (row: FactRow): string[] => {
    if (row.kind !== "employer") return [];
    const attrs = parseNodeAttrs(row.attributes);
    return Array.isArray(attrs.aliases)
      ? attrs.aliases.filter((alias): alias is string => typeof alias === "string" && alias.trim().length > 0).map((alias) => alias.trim())
      : [];
  };
  const byName = new Map<string, typeof refusals.found>();
  const addByName = (key: string, no: (typeof refusals.found)[number]): void => {
    const list = byName.get(key);
    if (list) {
      if (!list.includes(no)) list.push(no);
    } else {
      byName.set(key, [no]);
    }
  };
  interface CertRefusalEntry {
    no: (typeof refusals.found)[number];
    issuer?: string;
    credentialId: string;
    from?: string;
    to?: string;
    node?: FactRow;
  }
  const byCertCred = new Map<string, CertRefusalEntry[]>();
  for (const no of refusals.found) {
    const about = no.target ? facts.byId.get(Number(no.target.slice(5)))?.[0]?.row : undefined;
    const keys = new Set<string>([keyOf(no.change.kind, no.change.name)]);
    if (no.change.kind === "role") {
      const glued = gluedRoleIdentity(no.change, facts);
      if (glued) keys.add(`role|${glued.key}`);
    }
    if (about) {
      keys.add(keyOf(about.kind, about.name));
      if (about.kind === "role") {
        const glued = gluedRoleIdentity({ do: "fact", kind: "role", name: about.name }, facts);
        if (glued) keys.add(`role|${glued.key}`);
      }
      for (const alias of employerAliasesOf(about)) keys.add(keyOf("employer", alias));
    }
    if (no.change.kind === "employer") {
      const mapped = facts.employerKeys.get(careerNodeKey("employer", no.change.name));
      const mappedRow = mapped?.startsWith("node:") ? facts.byId.get(Number(mapped.slice(5)))?.[0]?.row : undefined;
      if (mappedRow) {
        keys.add(keyOf("employer", mappedRow.name));
        for (const alias of employerAliasesOf(mappedRow)) keys.add(keyOf("employer", alias));
      }
    }
    for (const key of keys) addByName(key, no);
    if (no.change.kind === "certification") {
      const fromNode = about?.kind === "certification" ? certificateIdentity(about) : undefined;
      const fromChange = no.change.do === "fact" ? no.change : undefined;
      const credentialId = fromChange?.credentialId ?? fromNode?.credentialId;
      if (credentialId) {
        const entry: CertRefusalEntry = {
          no,
          credentialId,
          ...(fromChange?.issuer ?? fromNode?.issuer ? { issuer: (fromChange?.issuer ?? fromNode?.issuer)! } : {}),
          ...(fromChange?.from ?? fromNode?.from ? { from: (fromChange?.from ?? fromNode?.from)! } : {}),
          ...(fromChange?.to ?? fromNode?.to ? { to: (fromChange?.to ?? fromNode?.to)! } : {}),
          ...(about ? { node: about } : {}),
        };
        const credKey = normCred(credentialId);
        const list = byCertCred.get(credKey);
        if (list) list.push(entry);
        else byCertCred.set(credKey, [entry]);
      }
    }
  }
  const certRefusalCovers = (incoming: { issuer?: string; credentialId?: string; from?: string; to?: string }): boolean => {
    if (!incoming.credentialId) return false;
    const entries = byCertCred.get(normCred(incoming.credentialId));
    if (!entries?.length) return false;
    return entries.some((entry) => {
      if (!entry.no.whole) return false;
      if (entry.node && !entry.node.invalidated_at && entry.node.said_at && Date.parse(entry.node.said_at) > Date.parse(entry.no.at)) {
        return false;
      }
      if (entry.issuer && incoming.issuer && certificateNameKey(entry.issuer) !== certificateNameKey(incoming.issuer)) {
        return false;
      }
      return dateCompatible(entry.from, incoming.from) && dateCompatible(entry.to, incoming.to);
    });
  };
  const tiesByName = new Map<string, typeof refusals.ties>();
  for (const no of refusals.ties) {
    const key = namedKey(no.tie, facts);
    const list = tiesByName.get(key);
    if (list) list.push(no);
    else tiesByName.set(key, [no]);
  }
  // Undone by the owner: remembered by what its suggestions say, compared with saysTheSame (rt-40b, D82).
  const undoneByName = new Map<string, Change[]>();
  const undoneCertByCred = new Map<string, FactChange[]>();
  const addUndone = (change: Change): void => {
    const keys = new Set<string>([namedKey(change, facts)]);
    if (change.do !== "tie" && change.kind === "employer") {
      keys.add(`employer:${careerNodeKey("employer", change.name)}`);
      const mapped = facts.employerKeys.get(careerNodeKey("employer", change.name));
      const mappedRow = mapped?.startsWith("node:") ? facts.byId.get(Number(mapped.slice(5)))?.[0]?.row : undefined;
      if (mappedRow) {
        keys.add(`employer:${careerNodeKey("employer", mappedRow.name)}`);
        for (const alias of employerAliasesOf(mappedRow)) keys.add(`employer:${careerNodeKey("employer", alias)}`);
      }
    }
    if (change.do !== "tie" && change.kind === "role") {
      const glued = gluedRoleIdentity(change, facts);
      if (glued) keys.add(`role:${glued.key}`);
    }
    if (change.do === "fact" && change.kind === "certification" && change.credentialId) {
      const credKey = normCred(change.credentialId);
      const list = undoneCertByCred.get(credKey);
      if (list) list.push(change);
      else undoneCertByCred.set(credKey, [change]);
    }
    for (const key of keys) {
      const list = undoneByName.get(key);
      if (list) list.push(change);
      else undoneByName.set(key, [change]);
    }
  };
  const undonePrints = new Set<string>();
  if (hasTable(db, "undone")) {
    for (const row of db.prepare("SELECT u.print, s.what FROM undone u JOIN suggestions s ON s.id = u.suggestion_id").all() as Array<{ print: string; what: string }>) {
      undonePrints.add(row.print);
      addUndone(JSON.parse(row.what) as Change);
    }
  } else {
    for (const row of db.prepare("SELECT s.what FROM auto_accepts a JOIN auto_accept_suggestions l ON l.accept_id = a.id JOIN suggestions s ON s.id = l.suggestion_id WHERE a.state = 'undone'").all() as Array<{ what: string }>) {
      addUndone(JSON.parse(row.what) as Change);
    }
  }
  const isUndone = (change: Change): boolean => {
    if (undonePrints.has(undonePrint(change))) return true;
    const bucket = undoneByName.get(namedKey(change, facts));
    if (bucket?.some((prev) => saysTheSame(prev, change, facts))) return true;
    if (change.do !== "tie" && change.kind === "employer") {
      const raw = undoneByName.get(`employer:${careerNodeKey("employer", change.name)}`);
      if (raw?.some((prev) => saysTheSame(prev, change, facts))) return true;
    }
    if (change.do !== "tie" && change.kind === "role") {
      const glued = gluedRoleIdentity(change, facts);
      if (glued) {
        const gluedBucket = undoneByName.get(`role:${glued.key}`);
        if (gluedBucket?.some((prev) => saysTheSame(prev, change, facts))) return true;
      }
    }
    if (change.do === "fact" && change.kind === "certification" && change.credentialId) {
      const byCred = undoneCertByCred.get(normCred(change.credentialId));
      if (
        byCred?.some(
          (prev) =>
            (!prev.issuer || !change.issuer || certificateNameKey(prev.issuer) === certificateNameKey(change.issuer)) &&
            dateCompatible(prev.from, change.from) &&
            dateCompatible(prev.to, change.to),
        )
      ) {
        return true;
      }
    }
    return false;
  };
  const addEmployerLookupKeys = (target: Set<string>, empName: string): void => {
    target.add(keyOf("employer", empName));
    const mapped = facts.employerKeys.get(careerNodeKey("employer", empName));
    const mappedRow = mapped?.startsWith("node:") ? facts.byId.get(Number(mapped.slice(5)))?.[0]?.row : undefined;
    if (mappedRow) target.add(keyOf("employer", mappedRow.name));
  };
  const refused = (change: Change, source: string): boolean => {
    if (change.do === "tie") {
      if (change.to.kind === "certification" && change.to.credentialId && certRefusalCovers(change.to)) return true;
      const matchingTies = tiesByName.get(namedKey(change, facts)) ?? [];
      const foundKeys = new Set<string>([keyOf(change.kind, change.name), keyOf(change.to.kind, change.to.name)]);
      if (change.kind === "employer") addEmployerLookupKeys(foundKeys, change.name);
      if (change.to.kind === "employer") addEmployerLookupKeys(foundKeys, change.to.name);
      if (change.employer) addEmployerLookupKeys(foundKeys, change.employer);
      if (change.to.employer) addEmployerLookupKeys(foundKeys, change.to.employer);
      if (change.kind === "role" && !change.employer) {
        const parts = splitGluedRole(change.name);
        if (parts) {
          const glued = gluedRoleIdentity({ do: "fact", kind: "role", name: change.name }, facts);
          if (glued) foundKeys.add(`role|${glued.key}`);
          addEmployerLookupKeys(foundKeys, parts.employer);
        }
      }
      if (change.to.kind === "role" && !change.to.employer) {
        const parts = splitGluedRole(change.to.name);
        if (parts) {
          const glued = gluedRoleIdentity({ do: "fact", kind: "role", name: change.to.name }, facts);
          if (glued) foundKeys.add(`role|${glued.key}`);
          addEmployerLookupKeys(foundKeys, parts.employer);
        }
      }
      const relevantSet = new Set<(typeof refusals.found)[number]>();
      for (const k of foundKeys) {
        const list = byName.get(k);
        if (list) for (const no of list) relevantSet.add(no);
      }
      if (change.to.kind === "certification" && change.to.credentialId) {
        const credEntries = byCertCred.get(normCred(change.to.credentialId));
        if (credEntries) for (const entry of credEntries) relevantSet.add(entry.no);
      }
      const relevantFound = [...relevantSet];
      if (!matchingTies.length && !relevantFound.length && !refusals.withdrawnEdges.size) return false;
      return refusedTie(change, { facts, found: relevantFound, ties: matchingTies, withdrawnEdges: refusals.withdrawnEdges });
    }
    if (change.kind === "certification" && change.do === "fact" && change.credentialId && certRefusalCovers(change)) {
      return true;
    }
    const foundSet = new Set<(typeof refusals.found)[number]>(byName.get(keyOf(change.kind, change.name)) ?? []);
    if (change.kind === "role") {
      const glued = gluedRoleIdentity(change, facts);
      if (glued) {
        for (const no of byName.get(`role|${glued.key}`) ?? []) foundSet.add(no);
      }
    }
    if (change.kind === "certification" && change.do === "fact" && change.credentialId) {
      for (const entry of byCertCred.get(normCred(change.credentialId)) ?? []) foundSet.add(entry.no);
    }
    if (change.kind === "employer") {
      const mapped = facts.employerKeys.get(careerNodeKey("employer", change.name));
      const mappedRow = mapped?.startsWith("node:") ? facts.byId.get(Number(mapped.slice(5)))?.[0]?.row : undefined;
      if (mappedRow) {
        if (mappedRow.invalidated_at) return true;
        for (const no of byName.get(keyOf("employer", mappedRow.name)) ?? []) foundSet.add(no);
        const nodeTarget = `node:${mappedRow.id}`;
        if (
          [...foundSet].some(
            (no) =>
              no.target === nodeTarget &&
              no.whole &&
              !(mappedRow.said_at && Date.parse(mappedRow.said_at) > Date.parse(no.at)),
          )
        ) {
          return true;
        }
      }
    }
    const found = [...foundSet];
    if (!found.length) return false;
    // A withdrawn fact counts whatever dates are given now, and so does a certificate the owner said no to.
    const { from: _from, to: _to, ...undated } = change as FactChange;
    return (
      refusedAcross(db, change, { facts, found, ties: refusals.ties, withdrawnEdges: refusals.withdrawnEdges }, source) ||
      factMatches(undated as Change, facts, { withdrawn: true, held: true }).maybe.some((row) => row.invalidated_at || (row.kind === "certification" && facts.denied(row.id)))
    );
  };
  const holds = sourceHolds(db);
  const evHolds = evidenceHolds(db, holds);
  const aside = evidenceSetAside(db);
  const sourceKey = sourceKeyOf(db);
  const baseStates = statesFor(db, holds);
  const madeNodes = new Set<number>();
  const madeEdges = new Set<number>();
  const STATED_MADE: Stated = Object.freeze({ state: "taken_in", takenIn: true });
  const states = (piece: Piece): Stated => {
    if ("nodeId" in piece && madeNodes.has(piece.nodeId)) return STATED_MADE;
    if ("edgeId" in piece && madeEdges.has(piece.edgeId)) return STATED_MADE;
    return baseStates(piece);
  };

  // Ownership / authorship gate matching src/hardly-shown.ts:
  // excludes bylined third-party papers, LinkedIn other-people sections, unmarked fetched web pages, and non-owner recording turns.
  const ownerWords = new Set<string>();
  try {
    for (const name of JSON.parse(getMeta(db, "owner_names") ?? "[]") as string[]) {
      for (const token of keyTokens(foldText(name))) ownerWords.add(token);
    }
  } catch {
    // no owner names
  }
  let pageAuthCache: { pages: Map<number, number[]>; choices: HardlyShownChoices } | null | undefined;
  const isUnmarkedFetchedPage = (docId: number): boolean => {
    if (pageAuthCache === undefined) {
      const hasPages =
        hasTable(db, "twin_meta") &&
        Boolean(db.prepare("SELECT 1 FROM twin_meta WHERE key >= 'page-url:' AND key < 'page-url;' LIMIT 1").get());
      if (!hasPages) {
        pageAuthCache = null;
      } else {
        const byUrl = new Map<string, number[]>();
        const pages = new Map<number, number[]>();
        for (const row of db.prepare("SELECT id, hash FROM documents ORDER BY added_at, id").all() as Array<{ id: number; hash: string }>) {
          const url = documentPageUrl(db, row.hash);
          if (!url) continue;
          let versions = byUrl.get(url);
          if (!versions) {
            versions = [];
            byUrl.set(url, versions);
          }
          versions.push(Number(row.id));
          pages.set(Number(row.id), versions);
        }
        let choices: HardlyShownChoices = { public: {}, shown: [], refused: [] };
        try {
          const dbList = db.prepare("PRAGMA database_list").all() as Array<{ name: string; file: string }>;
          const mainFile = dbList.find((r) => r.name === "main")?.file;
          if (mainFile) choices = readHardlyShown(path.dirname(mainFile));
        } catch {
          // ignore
        }
        pageAuthCache = { pages, choices };
      }
    }
    if (!pageAuthCache) return false;
    const versions = pageAuthCache.pages.get(docId);
    if (!versions) return false;
    return !versions.some((v) => pageAuthCache!.choices.public[`sosia:document/${v}`] !== undefined);
  };

  interface DocAuth {
    wholeOther: boolean;
    cut: boolean;
    ownLines: number;
    ownSqueezed: string;
  }
  const docAuthCache = new Map<number, DocAuth | null>();
  const docRowStmt = hasTable(db, "documents") ? db.prepare("SELECT hash, text FROM documents WHERE id = ?") : null;
  const authOfDoc = (docId: number): DocAuth | null => {
    let entry = docAuthCache.get(docId);
    if (entry !== undefined) return entry;
    const row = docRowStmt?.get(docId) as { hash: string; text: string } | undefined;
    if (!row) {
      docAuthCache.set(docId, null);
      return null;
    }
    if (row.hash.startsWith("commit:")) {
      entry = { wholeOther: false, cut: false, ownLines: Number.MAX_SAFE_INTEGER, ownSqueezed: "" };
      docAuthCache.set(docId, entry);
      return entry;
    }
    const own = ownPart(row.text);
    const cut = own.length < row.text.length;
    entry = {
      wholeOther: isUnmarkedFetchedPage(docId) || !own.trim() || bylinedBySomeoneElse(own, ownerWords),
      cut,
      ownLines: own.split("\n").length,
      ownSqueezed: cut ? own.replace(/\s+/g, " ").trim() : "",
    };
    docAuthCache.set(docId, entry);
    return entry;
  };

  const turnOwnStmt = hasTable(db, "passages") ? db.prepare("SELECT own FROM passages WHERE recording_id = ? AND seq = ?") : null;
  const turnOtherCache = new Map<string, boolean>();
  const bySomebodyElse = (source: string, passage?: string): boolean => {
    const docMatch = DOCUMENT.exec(source);
    if (docMatch) {
      const auth = authOfDoc(Number(docMatch[1]));
      if (!auth) return false;
      if (auth.wholeOther) return true;
      if (auth.cut) {
        if (docMatch[2] && /#line=/.test(docMatch[0])) {
          if (Number(docMatch[2]) > auth.ownLines) return true;
        } else if (passage) {
          const want = passage.replace(/\s+/g, " ").trim();
          if (want && !auth.ownSqueezed.includes(want)) return true;
        }
      }
      return false;
    }
    const turnMatch = RECORDING_TURN.exec(source);
    if (turnMatch && turnOwnStmt) {
      const cacheKey = `${turnMatch[1]}:${turnMatch[2]}`;
      let other = turnOtherCache.get(cacheKey);
      if (other === undefined) {
        const row = turnOwnStmt.get(Number(turnMatch[1]), Number(turnMatch[2])) as { own: number } | undefined;
        other = row !== undefined && Number(row.own) !== 1;
        turnOtherCache.set(cacheKey, other);
      }
      return other;
    }
    return false;
  };

  const docCache = new Map<string, CachedDoc | null>();
  const readDoc = (source: string): { doc: CachedDoc; line: number | null } | null => {
    const base = source.split("#")[0]!;
    if (holds(base) !== null || holds(source) !== null) return null;
    const docMatch = DOCUMENT.exec(source);
    if (docMatch) {
      const docId = Number(docMatch[1]);
      if (authOfDoc(docId)?.wholeOther) return null;
      const cacheKey = `doc:${docId}`;
      let entry = docCache.get(cacheKey);
      if (entry === undefined) {
        const row = db.prepare("SELECT text FROM documents WHERE id = ?").get(docId) as { text: string } | undefined;
        if (row) {
          const cleaned = stripHiddenHtml(ownPart(row.text));
          entry = { lines: cleaned.split("\n"), ...squeezeWithLines(cleaned) };
        } else {
          entry = null;
        }
        docCache.set(cacheKey, entry);
      }
      if (!entry) return null;
      const line = docMatch[2] && /#line=/.test(docMatch[0]) ? Number(docMatch[2]) : null;
      if (line !== null && line > entry.lines.length) return null;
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
  let allFreeEmployerSet: Set<string> | undefined;
  const otherEmployers = (anchorNames: readonly string[]): string[] => {
    if (!allFreeEmployers) {
      const names = new Set<string>();
      for (const [first] of facts.byId.values()) {
        const row = first!.row;
        if (row.invalidated_at || row.kind !== "employer") continue;
        const st = states({ nodeId: row.id }).state;
        if (st === "held" || st === "denied") continue;
        names.add(row.name);
        for (const alias of employerAliasesOf(row)) names.add(alias);
      }
      // Include visible unfiled waiting employers so headings for unfiled employers still break reach at wide.
      if (hasTable(db, "suggestions")) {
        for (const row of db.prepare("SELECT from_source, sources, what FROM suggestions WHERE state = 'waiting'").all() as Array<{
          from_source: string;
          sources: string | null;
          what: string;
        }>) {
          let srcList: string[];
          try {
            const parsed = JSON.parse(row.sources ?? "[]") as Array<{ source?: string }>;
            srcList = parsed.length ? parsed.map((s) => s.source ?? "").filter(Boolean) : [row.from_source];
          } catch {
            srcList = [row.from_source];
          }
          if (!srcList.some((src) => holds(src) === null)) continue;
          try {
            const what = JSON.parse(row.what) as Change;
            if (what.do === "fact") {
              if (what.kind === "employer" && what.name.trim()) names.add(what.name.trim());
              if (what.employer?.trim()) names.add(what.employer.trim());
            } else if (what.do === "tie") {
              if (what.employer?.trim()) names.add(what.employer.trim());
              if (what.to.kind === "employer" && what.to.name.trim()) names.add(what.to.name.trim());
              if (what.to.employer?.trim()) names.add(what.to.employer.trim());
            }
          } catch {
            // ignore malformed suggestion payload
          }
        }
      }
      allFreeEmployerSet = names;
      allFreeEmployers = [...names];
    }
    const anchorKeys = new Set(anchorNames.map((n) => careerNodeKey("employer", n)));
    const anchorNodes = new Set<string>();
    for (const k of anchorKeys) {
      const mapped = facts.employerKeys.get(k);
      if (mapped?.startsWith("node:")) anchorNodes.add(mapped);
    }
    return allFreeEmployers.filter((name) => {
      const k = careerNodeKey("employer", name);
      if (anchorKeys.has(k)) return false;
      const mapped = facts.employerKeys.get(k);
      return !(mapped && anchorNodes.has(mapped));
    });
  };

  const madeEmployerIds = new Set<number>([
    ...(hasTable(db, "suggestions")
      ? (
          db
            .prepare(
              "SELECT DISTINCT json_extract(undo, '$.madeEmployer.id') AS id FROM suggestions WHERE state = 'yes' AND undo IS NOT NULL AND json_extract(undo, '$.madeEmployer.id') IS NOT NULL",
            )
            .all() as Array<{ id: number }>
        ).map((r) => Number(r.id))
      : []),
    ...(
      db
        .prepare(
          "SELECT id FROM career_nodes WHERE kind = 'employer' AND confirmation_state = 'proposed' AND invalidated_at IS NULL AND json_extract(attributes, '$.autoMadeEmployer') = 1",
        )
        .all() as Array<{ id: number }>
    ).map((r) => Number(r.id)),
  ]);

  const noteMade = (took: TookIn, change?: FactChange): void => {
    if ("fact" in took) {
      if (took.made) {
        madeNodes.add(took.fact);
        if (change?.kind === "employer" && allFreeEmployers && allFreeEmployerSet && !allFreeEmployerSet.has(change.name)) {
          allFreeEmployerSet.add(change.name);
          allFreeEmployers.push(change.name);
        }
      }
      if (took.madeEmployer?.created) {
        madeNodes.add(took.madeEmployer.id);
        if (allFreeEmployers && allFreeEmployerSet && !allFreeEmployerSet.has(took.madeEmployer.name)) {
          allFreeEmployerSet.add(took.madeEmployer.name);
          allFreeEmployers.push(took.madeEmployer.name);
        }
      }
      if (took.employerEdge?.created) {
        madeEdges.add(took.employerEdge.id);
      }
    } else if (took.made) {
      madeEdges.add(took.edge);
    }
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
    evHolds,
    aside,
    bySomebodyElse,
    states,
    noteMade,
    readDoc,
    otherEmployers,
    edgeEvidence,
    /** Whether the owner's answers on a line are still those it was read with. */
    sameAnswers: (words: LineAnswers | undefined): boolean => !words || answersOn(answers, words.ids).print === words.print,
    madeEmployerIds,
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
  const want = keyTokens(foldText(needle));
  if (!want.length) return false;
  const hay = keyTokens(foldText(text));
  if (want.length > hay.length) return false;
  for (let i = 0; i <= hay.length - want.length; i++) {
    let ok = true;
    for (let j = 0; j < want.length; j++) {
      if (hay[i + j] !== want[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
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
  if (rules.holds(one.source) !== null || rules.bySomebodyElse(one.source, one.passage)) return false;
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
  const visible = (nodeId: number): boolean => {
    const st = rules.states({ nodeId }).state;
    return st !== "held" && st !== "denied";
  };
  const found = endOnFile(end, rules.facts, { visible });
  if (found === "several") return { state: "several" };
  if (found !== "none") {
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
  /** A judgement taken back (rt-86): the line was in use a moment ago, so one source that is left of it is enough. A pass never sets it. */
  asWas?: boolean;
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
    return classifyTieCandidate(candidate, level, rules, again, opts.planned, opts.staySupport, again && opts.asWas === true);
  }
  return classifyFactCandidate(candidate, level, rules, again, opts.factOverride, again && opts.asWas === true);
}

function classifyFactCandidate(
  line: AutoFactCandidate,
  level: AutoLevel,
  rules: Rules,
  again: boolean,
  factOverride?: { id: number; confirmed: boolean; said: readonly LineWords[] } | null,
  asWas = false,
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
    // As it was, a fact that is held only since this open paper left it takes it back.
    if (st === "held" && !asWas) return "held";
    if (st === "denied") return "refused";
    if (filed.confirmed) return "confirmed";
  }
  // As it was, what speaks against the line since speaks against it there as well.
  if (!asWas && (line.against || hasBlockingQuestion(line.openQuestions))) return "against";
  if (!asWas && line.unplaced) return "unplaced";
  // Something new was said since they answered, or what they picked is not here: the line waits for them.
  if (!asWas && line.word?.cannot) return "asked_again";
  if (!again && line.items.some((item) => rules.isUndone(item.change))) return "undone";
  if (line.items.some((item) => item.said.some((one) => rules.refused(item.change, one.source)))) return "refused";
  // A job at an employer the owner said no to would put that employer on file again. A tie there is held by the same no.
  if (line.employer && NEEDS_EMPLOYER_KINDS.has(line.kind) && line.items.some((item) => item.said.some((one) => rules.refused({ do: "fact", kind: "employer", name: line.employer! }, one.source)))) return "employer_refused";
  if (line.items.some((item) => item.said.some((one) => rules.holds(one.source) !== null))) return "held";

  // Per-kind prerequisites from the rt-66 table.
  if (NEEDS_EMPLOYER_KINDS.has(line.kind) && (line.cardOf !== "employer" || !line.employer)) {
    return "missing_employer";
  }
  if (line.kind === "certification" && !line.cert?.issuer) {
    return "missing_giver";
  }

  const eligibleOwn = line.items
    .flatMap((item) => item.said)
    .filter((one) => !rules.bySomebodyElse(one.source, one.passage));
  if (!eligibleOwn.length) return "held";
  const eligibleFiled = (filed?.said ?? []).filter((one) => !rules.bySomebodyElse(one.source, one.passage));
  const said = [...eligibleOwn, ...eligibleFiled];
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

  if (sources < 2 && !wideAllowed && !asWas) return "one_source";

  const need = level === "wide" || (asWas && sources < 2) ? 1 : 2;
  const bare = { from: agreedEnd(said, "from", need), to: agreedEnd(said, "to", need) };
  if (bare.from.at && bare.to.at && firstDay(bare.from.at) > lastDay(bare.to.at)) bare.from = bare.to = { at: null, open: true };
  // What the owner said of an end is what it is. Where the other end cannot be with it, that one stays open.
  const ends = { ...bare, ...line.word?.ends };
  if (ends.from.at && ends.to.at && firstDay(ends.from.at) > lastDay(ends.to.at)) for (const end of ["from", "to"] as const) if (!line.word?.ends[end]) ends[end] = { at: null, open: true };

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

  // As it was, two facts that stood side by side stand so again.
  if (!filed && !asWas) {
    const hasEmployerOnFile = (row: FactRow): boolean =>
      (rules.facts.byId.get(row.id)?.some((entry) => entry.identity.employer) ?? false) ||
      (row.kind === "role" && Boolean(gluedRoleIdentity({ do: "fact", kind: "role", name: row.name }, rules.facts)));
    // A held certificate of the same name does not stop this one: the pass makes one of its own beside it, as a yes does,
    // or the owner could tell from what was left out that there is a held one.
    const matchingOnFile = factMatches(change, rules.facts, { held: line.kind !== "certification" }).sure.filter(
      (row) =>
        rules.states({ nodeId: row.id }).state !== "denied" &&
        (!NEEDS_EMPLOYER_KINDS.has(line.kind) || hasEmployerOnFile(row)),
    );
    if (matchingOnFile.some((row) => rules.states({ nodeId: row.id }).state !== "held")) return "on_file";
    if (matchingOnFile.length > 0) return "held";
  }

  const openIn = (some: typeof bare) => (["from", "to"] as const).filter((end) => some[end].open);
  const answers = line.words?.questions ?? [], own = line.word?.ends ?? {};
  return {
    kind: "fact",
    change,
    sources,
    openDates: openIn(ends),
    ...(answers.length ? { took: { questions: answers, ends: { ...(own.from ? { from: own.from.at } : {}), ...(own.to ? { to: own.to.at } : {}) }, bare: { from: bare.from.at, to: bare.to.at }, open: openIn(bare) } } : {}),
  };
}

function classifyTieCandidate(
  line: AutoTieCandidate,
  level: AutoLevel,
  rules: Rules,
  again: boolean,
  planned?: readonly PlannedEnd[],
  staySupport?: StaySupport,
  asWas = false,
): ClassifiedTake | Why {
  if (!asWas && (line.against || line.farAgainst || hasBlockingQuestion(line.openQuestions) || hasBlockingQuestion(line.farOpenQuestions))) {
    return "against";
  }
  if (!asWas && line.unplaced) return "unplaced";
  if (!line.tieItems.length) return "gone";

  const firstTie = line.tieItems[0]!.tie;
  const rel = relationOf(line.nearKind, line.farKind);
  if (!rel) return "against";

  if (!again && line.tieItems.some((item) => rules.isUndone(item.tie))) return "undone";
  if (line.tieItems.some((item) => item.said.some((one) => rules.refused(item.tie, one.source)))) {
    const at = [line.nearKind, line.farKind].includes("employer") ? null : line.employer ?? firstTie.to.employer ?? firstTie.employer;
    return at && line.tieItems.some((item) => item.said.some((one) => rules.refused({ do: "fact", kind: "employer", name: at }, one.source))) ? "employer_refused" : "refused";
  }
  if (line.tieItems.some((item) => item.said.some((one) => rules.holds(one.source) !== null))) return "held";

  const ownSaid = line.tieItems
    .flatMap((item) => item.said)
    .filter((one) => !rules.bySomebodyElse(one.source, one.passage));
  if (!ownSaid.length) return "held";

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

  const validExisting = existingSaid.filter((one) => !rules.bySomebodyElse(one.source, one.passage));
  const validExtra = (staySupport?.extraSources ?? []).filter(
    (e) => rules.holds(e.source) === null && !rules.bySomebodyElse(e.source, e.passage),
  );
  const distinctIds = new Set<string>([
    ...ownSaid.map((one) => one.identity),
    ...validExisting.map((one) => one.identity),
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
    ...validExisting,
    ...validExtra.map((e) => ({ source: e.source, passage: e.passage })),
  ];
  const wideAllowed =
    sources === 1 &&
    level === "wide" &&
    anchorNames.length > 0 &&
    allWideWords.some((one) => passageNamesEmployerAndThing(rules, one, anchorNames, line.name, false));

  if (sources < 2 && !wideAllowed && !asWas) return "one_source";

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

interface DateBounds {
  from: string | null;
  to: string | null;
}

function datesDisjoint(a: DateBounds, b: DateBounds): boolean {
  if (a.to && b.from && lastDay(a.to) < firstDay(b.from)) return true;
  if (a.from && b.to && firstDay(a.from) > lastDay(b.to)) return true;
  return false;
}

function projectCompatibleWithRole(proj: DateBounds, role: DateBounds): boolean {
  if (datesDisjoint(proj, role)) return false;
  // A project with only a start date before the role even began cannot be assumed to belong to that role.
  if (proj.from && !proj.to && role.from && lastDay(proj.from) < firstDay(role.from)) return false;
  return true;
}

function datesOfFactCandidate(line: AutoFactCandidate, rules: Rules): DateBounds {
  if (line.fact) {
    const d = datesOf({
      kind: line.fact.row.kind,
      validFrom: line.fact.row.valid_from,
      validTo: line.fact.row.valid_to,
      attributes: parseNodeAttrs(line.fact.row.attributes),
    });
    return { from: d.from, to: d.to };
  }
  const said = line.items
    .flatMap((it) => it.said)
    .filter((one) => rules.holds(one.source) === null && !rules.bySomebodyElse(one.source, one.passage));
  const froms = said.map((one) => one.from).filter((d): d is string => d !== null);
  const tos = said.map((one) => one.to).filter((d): d is string => d !== null);
  const from = froms.length && !datesDisagree(froms) ? sharedDate(froms) : null;
  const to = tos.length && !datesDisagree(tos) ? sharedDate(tos) : null;
  return { from, to };
}

/**
 * Computes D36 finest-end stay support across waiting use-ties (project before role before employer):
 * a finer tie with only 1 source (or whose fine end is not on file yet) keeps waiting in its own line,
 * while its free passage supports the single finest compatible coarser end (role or employer) of the same stay.
 */
function computeStaySupport(
  ties: readonly AutoTieCandidate[],
  facts: readonly AutoFactCandidate[],
  level: AutoLevel,
  rules: Rules,
  planned: readonly PlannedEnd[],
  againIds?: ReadonlySet<number>,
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
  if (!byTechAtEmployer.size) return support;

  const isAgainTie = (t: AutoTieCandidate): boolean => Boolean(againIds && t.tieItems.some((ti) => againIds.has(ti.id)));

  const waitingFactByLine = new Map<string, AutoFactCandidate>();
  const waitingFactByKey = new Map<string, AutoFactCandidate[]>();
  for (const f of facts) {
    if (f.kind !== "project" && f.kind !== "role") continue;
    waitingFactByLine.set(f.lineKey, f);
    const fk = `${f.groupKey}|${f.kind}|${careerNodeKey(f.kind, f.name)}`;
    const list = waitingFactByKey.get(fk);
    if (list) list.push(f);
    else waitingFactByKey.set(fk, [f]);
  }

  const resolveTieTarget = (t: AutoTieCandidate): { id: string; dates: DateBounds } => {
    const firstTie = t.tieItems[0]?.tie;
    const farEnd: TieEnd = {
      kind: t.farKind,
      name: t.farName,
      ...(firstTie?.to.employer ? { employer: firstTie.to.employer } : t.employer && SCOPED.has(t.farKind) ? { employer: t.employer } : {}),
      ...(firstTie?.to.from ? { from: firstTie.to.from } : {}),
    };
    const explicitFarId = t.farCertId ?? t.chosenStayId ?? t.farFactId;
    const resolved = resolveEnd(farEnd, explicitFarId, t.under, t.groupKey, rules, planned);
    if (resolved.state === "filed") {
      const d = datesOf({
        kind: resolved.row.kind,
        validFrom: resolved.row.valid_from,
        validTo: resolved.row.valid_to,
        attributes: parseNodeAttrs(resolved.row.attributes),
      });
      return { id: `node:${resolved.row.id}`, dates: { from: d.from, to: d.to } };
    }
    if (resolved.state === "planned") {
      return { id: `line:${resolved.end.lineKey}`, dates: { from: resolved.end.from, to: resolved.end.to } };
    }
    const wf =
      (t.under ? waitingFactByLine.get(t.under) : undefined) ??
      (() => {
        const list = waitingFactByKey.get(`${t.groupKey}|${t.farKind}|${careerNodeKey(t.farKind, t.farName)}`);
        return list?.length === 1 ? list[0] : undefined;
      })();
    if (wf) {
      const d = datesOfFactCandidate(wf, rules);
      return {
        id: wf.fact ? `node:${wf.fact.row.id}` : `line:${wf.lineKey}`,
        dates: { from: d.from ?? firstTie?.to.from ?? null, to: d.to },
      };
    }
    const from = firstTie?.to.from ?? null;
    return {
      id: t.under ? `line:${t.under}` : `${t.farKind}:${careerNodeKey(t.farKind, t.farName)}|${from ?? ""}`,
      dates: { from, to: null },
    };
  };

  const rolesAtEmployerCache = new Map<string, Map<string, DateBounds>>();
  const baseRolesAtEmployer = (groupKey: string, employer: string | null): Map<string, DateBounds> => {
    const cached = rolesAtEmployerCache.get(groupKey);
    if (cached) return cached;
    const out = new Map<string, DateBounds>();
    const empKeys = new Set<string>([groupKey]);
    if (employer) {
      const rawKey = careerNodeKey("employer", employer);
      empKeys.add(rawKey);
      const mapped = rules.facts.employerKeys.get(rawKey);
      if (mapped) empKeys.add(mapped);
    }
    for (const entry of rules.facts.entries) {
      const row = entry.row;
      if (row.invalidated_at || row.kind !== "role") continue;
      if (!entry.identity.employer || !empKeys.has(entry.identity.employer)) continue;
      const st = rules.states({ nodeId: row.id }).state;
      if (st === "held" || st === "denied") continue;
      const d = datesOf({
        kind: "role",
        validFrom: row.valid_from,
        validTo: row.valid_to,
        attributes: parseNodeAttrs(row.attributes),
      });
      out.set(`node:${row.id}`, { from: d.from, to: d.to });
    }
    if (rules.facts.gluedByKey) {
      for (const entries of rules.facts.gluedByKey.values()) {
        for (const entry of entries) {
          const row = entry.row;
          if (row.invalidated_at || row.kind !== "role") continue;
          if (!entry.identity.employer || !empKeys.has(entry.identity.employer)) continue;
          const nodeKey = `node:${row.id}`;
          if (out.has(nodeKey)) continue;
          const st = rules.states({ nodeId: row.id }).state;
          if (st === "held" || st === "denied") continue;
          const d = datesOf({
            kind: "role",
            validFrom: row.valid_from,
            validTo: row.valid_to,
            attributes: parseNodeAttrs(row.attributes),
          });
          out.set(nodeKey, { from: d.from, to: d.to });
        }
      }
    }
    for (const p of planned) {
      if (p.kind === "role" && p.groupKey === groupKey) {
        out.set(`line:${p.lineKey}`, { from: p.from, to: p.to });
      }
    }
    for (const f of facts) {
      if (f.kind !== "role" || f.groupKey !== groupKey || f.against || f.unplaced) continue;
      const id = f.fact ? `node:${f.fact.row.id}` : `line:${f.lineKey}`;
      if (!out.has(id)) out.set(id, datesOfFactCandidate(f, rules));
    }
    rolesAtEmployerCache.set(groupKey, out);
    return out;
  };

  const alreadyOnFinerEdgeStmt = rules.db.prepare(
    `SELECT ev.id AS ev_id, ev.source AS ev_source, e.id AS edge_id, f.id AS far_id, t.id AS near_id, t.kind AS near_kind, t.name AS near_name
     FROM career_evidence ev
     JOIN career_edges e ON ev.target = 'edge:' || e.id
     JOIN career_nodes f ON f.id = e.from_id
     JOIN career_nodes t ON t.id = e.to_id
     WHERE ev.source = ? AND ev.passage = ?
       AND e.invalidated_at IS NULL
       AND e.relation = 'uses_skill'
       AND f.kind IN ('project', 'role')
       AND f.invalidated_at IS NULL
       AND t.invalidated_at IS NULL`,
  );
  const alreadyOnFinerEdge = (source: string, passage: string, nearKind: AutoTieCandidate["nearKind"], nearKey: string): boolean => {
    const rows = alreadyOnFinerEdgeStmt.all(source, passage.trim()) as Array<{
      ev_id: number;
      ev_source: string;
      edge_id: number;
      far_id: number;
      near_id: number;
      near_kind: AutoTieCandidate["nearKind"];
      near_name: string;
    }>;
    return rows.some(
      (r) =>
        !rules.aside.has(Number(r.ev_id)) &&
        rules.evHolds({ id: Number(r.ev_id), source: r.ev_source }) === null &&
        r.near_kind === nearKind &&
        careerNodeKey(r.near_kind, r.near_name) === nearKey &&
        rules.states({ edgeId: Number(r.edge_id) }).state !== "held" &&
        rules.states({ edgeId: Number(r.edge_id) }).state !== "denied" &&
        rules.states({ nodeId: Number(r.far_id) }).state !== "held" &&
        rules.states({ nodeId: Number(r.far_id) }).state !== "denied" &&
        rules.states({ nodeId: Number(r.near_id) }).state !== "held" &&
        rules.states({ nodeId: Number(r.near_id) }).state !== "denied",
    );
  };

  const extraFromTie = (t: AutoTieCandidate): ExtraStaySource[] => {
    const nearKey = careerNodeKey(t.nearKind, t.name);
    return t.tieItems.flatMap((ti) =>
      ti.said
        .filter(
          (one) =>
            rules.holds(one.source) === null &&
            !rules.bySomebodyElse(one.source, one.passage) &&
            !alreadyOnFinerEdge(one.source, one.passage, t.nearKind, nearKey),
        )
        .map((one) => ({
          suggestionId: ti.id,
          identity: one.identity,
          source: one.source,
          passage: one.passage,
          program: programOf(one.source),
        })),
    );
  };

  // Clean unblocked use-tie that could lend its source (not denied, not conflicted, not undone/refused/held/by somebody else).
  // An unfiled 1-source fine end returns "missing_end" only after all blocking/refusal/ownership checks pass, so it still lends support.
  const isCleanForSupport = (t: AutoTieCandidate): boolean => {
    const verdict = classifyCandidate(t, level, rules, { planned, again: isAgainTie(t) });
    return typeof verdict !== "string" || verdict === "one_source" || verdict === "missing_end";
  };

  for (const group of byTechAtEmployer.values()) {
    if (group.length < 2) continue;
    const projects = group.filter((t) => t.farKind === "project");
    const roles = group.filter((t) => t.farKind === "role");
    const employers = group.filter((t) => t.farKind === "employer");

    const qualifiedProjects = new Set<AutoTieCandidate>();
    for (const p of projects) {
      const verdict = classifyCandidate(p, level, rules, { planned, again: isAgainTie(p) });
      if (typeof verdict !== "string") qualifiedProjects.add(p);
    }

    const availableProjects = projects.filter((p) => !qualifiedProjects.has(p) && isCleanForSupport(p));
    const consumedProjects = new Set<AutoTieCandidate>();
    const qualifiedRoles = new Set<AutoTieCandidate>();

    // First, identify roles that already qualify on their own (without consuming any project source).
    for (const r of roles) {
      const verdict = classifyCandidate(r, level, rules, { planned, again: isAgainTie(r) });
      if (typeof verdict !== "string") qualifiedRoles.add(r);
    }

    // Next, lend compatible unconsumed project sources to waiting role ties of the same stay (never across stays).
    if (availableProjects.length > 0 && roles.length > qualifiedRoles.size) {
      const empRoles = new Map(baseRolesAtEmployer(group[0]!.groupKey, group[0]!.employer));
      const roleTargets = new Map<AutoTieCandidate, { id: string; dates: DateBounds }>();
      for (const r of roles) {
        const target = resolveTieTarget(r);
        roleTargets.set(r, target);
        if (!empRoles.has(target.id)) empRoles.set(target.id, target.dates);
      }
      const projTargets = new Map<AutoTieCandidate, { id: string; dates: DateBounds }>();
      for (const p of availableProjects) projTargets.set(p, resolveTieTarget(p));

      for (const roleTie of roles) {
        if (qualifiedRoles.has(roleTie)) continue;
        const rTarget = roleTargets.get(roleTie)!;
        const matchingProjects = availableProjects.filter((p) => {
          if (consumedProjects.has(p)) return false;
          const pDates = projTargets.get(p)!.dates;
          if (!projectCompatibleWithRole(pDates, rTarget.dates)) return false;
          for (const [otherId, otherDates] of empRoles) {
            if (otherId === rTarget.id) continue;
            if (projectCompatibleWithRole(pDates, otherDates)) return false;
          }
          return true;
        });
        if (!matchingProjects.length) continue;
        const extras = matchingProjects.flatMap(extraFromTie);
        if (!extras.length) continue;
        const verdict = classifyCandidate(roleTie, level, rules, {
          planned,
          again: isAgainTie(roleTie),
          staySupport: { extraSources: extras },
        });
        if (typeof verdict !== "string") {
          support.set(roleTie, { extraSources: extras });
          qualifiedRoles.add(roleTie);
          for (const p of matchingProjects) consumedProjects.add(p);
        }
      }
    }

    // Employer ties: only unconsumed non-qualifying project ties and non-qualifying role ties lend support (no double-counting).
    const unusedProjects = availableProjects.filter((p) => !consumedProjects.has(p));
    const nonQualifyingRoles = roles.filter((r) => !qualifiedRoles.has(r) && isCleanForSupport(r));
    const finerForEmployer = [...unusedProjects, ...nonQualifyingRoles];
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
  againIds?: ReadonlySet<number>,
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
    const again = Boolean(againIds && line.items.some((it) => againIds.has(it.id)));
    const said = classifyCandidate(line, level, rules, { again });
    out.push({ line, said });
    if (typeof said !== "string" && said.kind === "fact") {
      planned.push({
        kind: line.kind,
        name: said.change.name,
        groupKey: line.groupKey,
        employer: said.change.employer ?? line.employer,
        from: said.change.from ?? null,
        to: said.change.to ?? null,
        ...(line.cert ? { cert: line.cert } : {}),
        lineKey: line.lineKey,
      });
    }
  }

  yield;
  const staySupport = ties.length ? computeStaySupport(ties, facts, level, rules, planned, againIds) : new Map<AutoTieCandidate, StaySupport>();
  for (const line of ties) {
    if ((++count & 31) === 0) yield;
    const again = Boolean(againIds && line.tieItems.some((ti) => againIds.has(ti.id)));
    const support = staySupport.get(line);
    const said = classifyCandidate(line, level, rules, { again, planned, ...(support ? { staySupport: support } : {}) });
    out.push({ line, said, ...(support ? { staySupport: support } : {}) });
  }
  return out;
}

/**
 * What the owner judged wrong. It waits no longer, but a pass puts it beside what waits, so that a paper which says
 * the same line in other words or years is held by the very rule that holds what was undone in the log.
 */
const judgedWrong = (db: DatabaseSync): number[] =>
  hasTable(db, "undone")
    ? (db.prepare("SELECT DISTINCT s.id FROM suggestions s JOIN undone u ON u.suggestion_id = s.id WHERE s.state = 'no' AND json_extract(s.undo, '$.rated') IS NOT NULL ORDER BY s.id").all() as Array<{ id: number }>).map((row) => Number(row.id))
    : [];

/** Everything that waits, each line with what a pass would do with it. Stores nothing. */
async function judged(
  home: string,
  level?: AutoLevel,
  opts: { open?: boolean; againIds?: ReadonlySet<number> } = {},
): Promise<{ settings: AutoSettings; level: AutoLevel; lines: JudgedLine[] }> {
  const db = openTwin(home);
  try {
    const settings = autoSettings(db, opts), at = level ?? settings.level;
    const waiting = await inSteps(waitingForAuto(db, opts.againIds ? [] : judgedWrong(db)));
    await breathe();
    const rules = rulesNow(db);
    await breathe();
    const lines = await inSteps(classifyAllSteps(waiting, at, rules, opts.againIds));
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

/** Works through items in short transactions (at most batchLines lines and stepMs ms), each whole items only. True when it was stopped. */
async function inSlices<T, C>(
  home: string,
  items: readonly T[],
  slice: {
    stop?: (() => boolean) | undefined;
    batchLines?: number;
    stepMs?: number;
    maxItems?: number;
    open: (db: DatabaseSync, untouched: boolean) => C;
    each: (db: DatabaseSync, c: C, item: T) => void;
    close: (db: DatabaseSync, c: C) => void;
    saved: (c: C, next: number) => void;
  },
): Promise<boolean> {
  if (!items.length) return false;
  const maxLines = slice.batchLines ?? BATCH_LINES;
  const maxMs = slice.stepMs ?? STEP_MS;
  const limitAt = slice.maxItems !== undefined ? Math.min(items.length, Math.max(0, slice.maxItems)) : items.length;
  const twin = writer(home);
  try {
    for (let at = 0; at < limitAt;) {
      if (slice.stop?.()) return true;
      const done = await writeOnWhenFree(twin, (db, untouched) => {
        const c = slice.open(db, untouched), begun = performance.now();
        let next = at, count = 0;
        do {
          slice.each(db, c, items[next++]!);
          count++;
        } while (next < limitAt && count < maxLines && performance.now() - begun < maxMs);
        slice.close(db, c);
        return { c, next };
      });
      at = done.next;
      slice.saved(done.c, at);
      await breathe();
    }
    return limitAt < items.length;
  } finally {
    twin.close();
  }
}

// ---- look ----

/** A date the change took over from the fact on file, unless only a held paper says it. */
const mayShow = (line: AutoFactCandidate, end: "from" | "to", date: string | null): string | null => {
  const dates = line.fact?.dates;
  return dates && date !== null && dates.on[end] === date ? dates.shown[end] : date;
};

function summarizeLook(
  settings: AutoSettings,
  level: AutoLevel,
  open: boolean,
  lines: readonly JudgedLine[],
  wideWouldAdd: number,
): AutoLook {
  const countsByKind: Record<string, number> = {};
  const look: AutoLook = {
    ...settings,
    level,
    open,
    counts: { take: 0, conflicts: 0, oneSource: 0, undone: 0, other: 0, openDates: 0 },
    countsByKind,
    wideWouldAdd,
    examples: [],
  };
  for (const { line, said } of lines) {
    if (typeof said === "string") {
      look.counts[said === "against" || said === "unplaced" ? "conflicts" : said === "one_source" ? "oneSource" : said === "undone" ? "undone" : "other"]++;
      continue;
    }
    look.counts.take++;
    const kindKey = line.candidate === "tie" ? "tie" : line.kind;
    countsByKind[kindKey] = (countsByKind[kindKey] ?? 0) + 1;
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
          from: said.kind === "fact" ? mayShow(line, "from", said.change.from ?? null) : null,
          to: said.kind === "fact" ? mayShow(line, "to", said.change.to ?? null) : null,
        });
      }
    }
  }
  return look;
}

const countTakes = (lines: readonly JudgedLine[]): number => lines.filter(({ said }) => typeof said !== "string").length;

/** What a pass would do. Stores nothing. Accepts an open DatabaseSync (synchronous) or a twin folder path (async, yielding in steps). */
export function lookAuto(db: DatabaseSync, level?: AutoLevel, opts?: { open?: boolean }): AutoLook;
export function lookAuto(home: string, level?: AutoLevel, opts?: { open?: boolean }): Promise<AutoLook>;
export function lookAuto(target: string | DatabaseSync, level?: AutoLevel, opts: { open?: boolean } = {}): AutoLook | Promise<AutoLook> {
  if (typeof target !== "string") {
    const settings = autoSettings(target, opts), at = level ?? settings.level;
    const waiting = runAll(waitingForAuto(target, judgedWrong(target))), rules = rulesNow(target);
    const chosenLines = runAll(classifyAllSteps(waiting, at, rules));
    const otherLevel: AutoLevel = at === "careful" ? "wide" : "careful";
    const otherLines = runAll(classifyAllSteps(waiting, otherLevel, rules));
    const carefulTake = at === "careful" ? countTakes(chosenLines) : countTakes(otherLines);
    const wideTake = at === "wide" ? countTakes(chosenLines) : countTakes(otherLines);
    return summarizeLook(settings, at, isOpen(opts.open), chosenLines, Math.max(0, wideTake - carefulTake));
  }
  return (async () => {
    const db = openTwin(target);
    try {
      const settings = autoSettings(db, opts), at = level ?? settings.level;
      const waiting = await inSteps(waitingForAuto(db, judgedWrong(db)));
      await breathe();
      const rules = rulesNow(db);
      await breathe();
      const chosenLines = await inSteps(classifyAllSteps(waiting, at, rules));
      await breathe();
      const otherLevel: AutoLevel = at === "careful" ? "wide" : "careful";
      const otherLines = await inSteps(classifyAllSteps(waiting, otherLevel, rules));
      const carefulTake = at === "careful" ? countTakes(chosenLines) : countTakes(otherLines);
      const wideTake = at === "wide" ? countTakes(chosenLines) : countTakes(otherLines);
      return summarizeLook(settings, at, isOpen(opts.open), chosenLines, Math.max(0, wideTake - carefulTake));
    } finally {
      db.close();
    }
  })();
}

// ---- a pass ----

/** A line to take in. `again`: the line of the log the owner asks for again, and the waiting line it is part of. */
interface Todo {
  line: AutoCandidate;
  level: AutoLevel;
  staySupport?: StaySupport;
  again?: { accept: number; whole: AutoCandidate; was: string; made: boolean; asWas?: AsWas };
}
interface Left { todo: Todo; why: Why }
/**
 * How what a judgement took out stood (rt-86), for the lines of the log it took along. Ids and fixed words only; the
 * names and words come from the suggestions, so what is forgotten in between is not in here.
 */
interface AsWas {
  /** The last fact there was then. One with a higher number came since. */
  top: number;
  /** By line: the dates of its fact that were not known. */
  undated: Readonly<Record<string, ReadonlyArray<"from" | "to">>>;
  /** Employers that have the papers of their jobs. */
  employers: readonly number[];
  /** Lines whose job or project had no employer on file. */
  alone: readonly number[];
  /** By tie: its two ends, and the suggestions of other lines that lent it their papers. */
  ends: Readonly<Record<string, readonly [from: number, to: number]>>;
  lent: Readonly<Record<string, readonly number[]>>;
}

/** A line in use again. As it was, it keeps the time it was taken in, and what it counted then. What it remembers of its pieces stays: one that is held now can come later. */
function backIn(db: DatabaseSync, { accept, asWas }: NonNullable<Todo["again"]>, [target, made, added, ...counted]: readonly [target: string, made: number, added: readonly number[], openDates: string, sources: number, at: string]): void {
  const { added: was } = db.prepare("SELECT added FROM auto_accepts WHERE id = ?").get(accept) as { added: string };
  db.prepare(`UPDATE auto_accepts SET target = ?, made = ?, added = ?, ${asWas ? "" : "open_dates = ?, sources_count = ?, accepted_at = ?, "}state = 'active' WHERE id = ?`)
    .run(target, made, JSON.stringify([...added, ...piecesIn(was)]), ...(asWas ? [] : counted), accept);
}

/** Lines of the log that go onto one fact: the same that waits now, whatever the level of their passes, or, as it was, the same fact as then. */
const oneFactKey = ({ line, again }: Todo): unknown => (!again ? line : again.asWas ? again.was : again.whole.candidate === "fact" ? again.whole.items.map((item) => item.id).join() : again.whole);

/** Takes lines in, each checked again right before it is written: the owner may have answered or held something since they were read. */
async function takeAll(
  home: string,
  todo: readonly Todo[],
  opts: { pass?: number; stop?: (() => boolean) | undefined; now: string; open?: boolean | undefined },
): Promise<{ taken: number; left: Left[]; stopped: boolean }> {
  let taken = 0, off = false;
  const left: Left[] = [];
  /** Two lines of the log can be one line that waits now: the second goes onto the fact the first made. */
  let facts: Facts = new Map();
  let cachedRules: Rules | null = null;
  let lastSaved = true;
  const stopped = await inSlices(home, todo, {
    stop: () => off || !!opts.stop?.(),
    open: (db, untouched) => {
      if (!cachedRules || !untouched || !lastSaved) {
        cachedRules = rulesNow(db);
      }
      lastSaved = false;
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
      const took = takeNext(db, c.rules, one, c.facts, opts);
      if (typeof took === "string") c.left.push({ todo: one, why: took });
      else c.took.push(took);
    },
    close: (db, c) => {
      indexTakenIn(db, c.took);
      if (opts.pass !== undefined) db.prepare("UPDATE auto_passes SET accepted_count = accepted_count + ? WHERE id = ?").run(c.took.length, opts.pass);
    },
    saved: (c) => { lastSaved = true; off = !c.on; taken += c.took.length; left.push(...c.left); facts = c.facts; },
  });
  return { taken, left, stopped: stopped || off };
}

type Facts = Map<unknown, { id: number; said: LineWords[] }>;
/** One line. `facts`: what the lines before it made, which a line of the log that says the same goes onto. */
function takeNext(db: DatabaseSync, rules: Rules, one: Todo, facts: Facts, opts: { pass?: number; now: string; heldNow?: FactIdentities }): TookIn | Why {
  const key = oneFactKey(one), before = facts.get(key), took = takeOne(db, rules, one, before, opts);
  if (typeof took !== "string" && one.again && "fact" in took && one.line.candidate === "fact") {
    facts.set(key, { id: took.fact, said: [...(before?.said ?? one.line.fact?.said ?? []), ...one.line.items.flatMap((item) => item.said)] });
  }
  return took;
}

/** The fact that now stands for this one: another, once the owner joined it into that. */
const keptOf = (db: DatabaseSync, id: number): number => joinedInto(db, id) ?? id;
/** Whether a fact or a link can take a line back: it is not there, the owner said no or yes to it since, or it can. */
const canTake = (row: { state: string; gone: string | null } | undefined): Why | boolean =>
  row !== undefined && (row.gone ? "refused" : row.state === "owner_confirmed" ? "confirmed" : true);

/**
 * The fact that a line as it stood goes onto: the one it was on, or one that says the same and came since, by a yes to
 * another paper. Null when neither is there and it is made again.
 */
function factAsItWas(db: DatabaseSync, rules: Rules, line: AutoFactCandidate, { was, asWas }: NonNullable<Todo["again"]>): number | null | Why {
  const id = keptOf(db, factOf({ target: was })), rowOf = db.prepare("SELECT confirmation_state AS state, invalidated_at AS gone FROM career_nodes WHERE id = ?");
  const since = line.items
    .flatMap(({ change }) => (change.do === "fact" ? factMatches(change, rules.facts, { held: true, withdrawn: true }).sure : []))
    .map((row) => Number(row.id))
    .find((one) => one > asWas!.top);
  for (const one of [id, since]) {
    const can = one === undefined ? false : canTake(rowOf.get(one) as { state: string; gone: string | null } | undefined);
    if (can) return can === true ? one! : can;
  }
  return null;
}

/** The two ends that a tie as it stood was between, while both are there, or what each was joined into since. */
function endsAsTheyWere(db: DatabaseSync, line: AutoTieCandidate, again: NonNullable<Todo["again"]>): { nearId: number; farId: number; relation: NonNullable<ReturnType<typeof relationOf>>["relation"]; fromNear: boolean } | Why | null {
  const ends = again.asWas?.ends[again.accept]?.map((id) => keptOf(db, id)) as [number, number] | undefined, rel = relationOf(line.nearKind, line.farKind);
  if (!ends || !rel) return null;
  const at = db.prepare("SELECT confirmation_state AS state, invalidated_at AS gone FROM career_nodes WHERE id = ?");
  const rows = ends.map((id) => at.get(id) as { gone: string | null } | undefined);
  if (!rows.every(Boolean)) return null;
  if (rows.some((row) => row!.gone)) return "refused";
  const [nearId, farId] = rel.fromNear ? ends : [ends[1], ends[0]];
  const edge = liveEdge(db, nearId, farId, rel.relation);
  const can = canTake(edge ? { state: edge.confirmationState, gone: edge.invalidatedAt } : undefined);
  return typeof can === "string" ? can : { nearId, farId, relation: rel.relation, fromNear: rel.fromNear };
}

function takeOne(
  db: DatabaseSync,
  rules: Rules,
  { line, level, staySupport, again }: Todo,
  before: { id: number; said: LineWords[] } | undefined,
  opts: { pass?: number; now: string; heldNow?: FactIdentities },
): TookIn | Why {
  const skipSource = (source: string, passage: string): boolean => rules.bySomebodyElse(source, passage);
  if (line.candidate === "tie") {
    const rows: SuggestionRow[] = [];
    for (const item of line.tieItems) {
      const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(item.id) as SuggestionRow | undefined;
      if (!row) return "gone";
      if (row.state !== "waiting") return "answered";
      if (readOf(row) !== item.read) return "changed";
      if (item.said.some((one) => rules.holds(one.source) !== null)) return "held";
      if (!item.said.some((one) => !rules.bySomebodyElse(one.source, one.passage))) continue;
      rows.push(row);
    }
    if (!rows.length) return "held";
    if (!rules.sameAnswers(line.words)) return "changed";
    let liveSupport: StaySupport | undefined;
    if (staySupport?.extraSources.length) {
      const kept = staySupport.extraSources.filter((extra) => {
        if (rules.holds(extra.source) !== null || rules.bySomebodyElse(extra.source, extra.passage)) return false;
        const extraRow = db.prepare("SELECT state FROM suggestions WHERE id = ?").get(extra.suggestionId) as { state: string } | undefined;
        return extraRow?.state === "waiting";
      });
      if (kept.length) liveSupport = { extraSources: kept };
    }
    const ends = again?.asWas ? endsAsTheyWere(db, line, again) : null;
    if (typeof ends === "string") return ends;
    const judged = classifyCandidate(line, level, rules, { again: !!again, asWas: again?.asWas !== undefined, ...(liveSupport ? { staySupport: liveSupport } : {}) });
    let said: Extract<ClassifiedTake, { kind: "tie" }>;
    if (typeof judged !== "string") {
      if (judged.kind !== "tie") return "missing_end";
      said = { ...judged, ...ends };
    } else if (ends && (judged === "unplaced" || judged === "missing_end")) {
      // By name alone an end can be more than one stay. Which one it was is known.
      said = { kind: "tie", sources: 0, extraSources: liveSupport?.extraSources ?? [], ...ends };
    } else return judged;
    if (said.nearId === null || said.farId === null) return "missing_end";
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
      { now: opts.now, holds: rules.holds, seq: rules.seq++, skipSource },
    );
    rules.noteMade(took);
    const values = [`edge:${took.edge}`, took.made ? 1 : 0, took.added, "[]", said.sources, opts.now] as const;
    if (again) {
      backIn(db, again, values);
      clearUndoneForRestored(db, rows, rules.facts);
    } else {
      const { lastInsertRowid } = db
        .prepare("INSERT INTO auto_accepts (target, made, added, open_dates, sources_count, accepted_at, pass_id, line_kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(values[0], values[1], JSON.stringify(values[2]), values[3], values[4], values[5], opts.pass!, "tie");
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
    if (!item.said.some((one) => !rules.bySomebodyElse(one.source, one.passage))) continue;
    rows.push(row);
  }
  if (!rows.length) return "held";
  if (!rules.sameAnswers(line.words)) return "changed";
  const own = line.items.map((item) => item.change.name);
  if (again?.asWas) {
    // Papers that came since can have put the line beside another title of the same stay, and that one is not it.
    line = { ...line, name: own.includes(line.name) ? line.name : own[0]!, fact: null };
    const on = before ? before.id : factAsItWas(db, rules, line, again);
    if (typeof on === "string") return on;
    before ??= on === null ? undefined : { id: on, said: [] };
  }
  const filed = line.fact?.row;
  if (filed && JSON.stringify(rules.facts.byId.get(filed.id)?.[0]?.row) !== JSON.stringify(filed)) return "changed";
  if (filed && rules.states({ nodeId: filed.id }).state === "held") return "held";
  const said = classifyCandidate(line, level, rules, {
    again: !!again,
    asWas: again?.asWas !== undefined,
    ...(before ? { factOverride: { id: before.id, confirmed: false, said: before.said } } : {}),
  });
  if (typeof said === "string") return said;
  if (said.kind !== "fact") return "changed";
  // A date the fact did not have stays away, also when only one paper is left and it says one.
  for (const end of again?.asWas?.undated[again.accept] ?? []) delete said.change[end];
  const asIt = again?.asWas && { number: factOf({ target: again.was }), alone: again.asWas.alone.includes(again.accept) };
  const took = takeInIn(db, { rows, fact: before?.id ?? filed?.id ?? null, change: said.change, ...asIt }, { now: opts.now, holds: rules.holds, facts: rules.facts, seq: rules.seq++, skipSource, madeEmployerIds: rules.madeEmployerIds, ...(opts.heldNow ? { heldNow: opts.heldNow } : {}) });
  rules.noteMade(took, said.change);
  if (took.made && said.took) carryAnswersIn(db, took.fact, line.kind, said.took, opts.now);
  const values = [`node:${took.fact}`, took.made ? 1 : 0, took.added, JSON.stringify(said.openDates), said.sources, opts.now] as const;
  if (again) {
    backIn(db, again, values);
    clearUndoneForRestored(db, rows, rules.facts);
  } else {
    const { lastInsertRowid } = db.prepare("INSERT INTO auto_accepts (target, made, added, open_dates, sources_count, accepted_at, pass_id, line_kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(values[0], values[1], JSON.stringify(values[2]), values[3], values[4], values[5], opts.pass!, line.kind);
    for (const row of rows) db.prepare("INSERT INTO auto_accept_suggestions (accept_id, suggestion_id) VALUES (?, ?)").run(lastInsertRowid, row.id);
  }
  return took;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** Deletes undone rows for suggestions restored by takeAgain (by suggestion id, print, and saysTheSame/sameTie). */
function clearUndoneForRestored(db: DatabaseSync, rows: readonly SuggestionRow[], facts: FactIdentities): void {
  if (!hasTable(db, "undone") || !rows.length) return;
  const changes: Change[] = [];
  const prints = new Set<string>();
  const sugIds = rows.map((row) => row.id);
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.what) as Change;
      changes.push(parsed);
      prints.add(undonePrint(parsed));
    } catch {
      // ignore malformed JSON
    }
  }
  for (const found of db.prepare("SELECT print FROM undone WHERE suggestion_id IN (SELECT value FROM json_each(?))").all(JSON.stringify(sugIds)) as Array<{ print: string }>) {
    prints.add(found.print);
  }
  if (prints.size) {
    db.prepare("DELETE FROM undone WHERE print IN (SELECT value FROM json_each(?))").run(JSON.stringify([...prints]));
  }
  db.prepare("DELETE FROM undone WHERE suggestion_id IN (SELECT value FROM json_each(?))").run(JSON.stringify(sugIds));
  if (!changes.length) return;
  const remaining = db
    .prepare("SELECT u.print, s.what FROM undone u JOIN suggestions s ON s.id = u.suggestion_id")
    .all() as Array<{ print: string; what: string }>;
  if (!remaining.length) return;
  const extraPrints = new Set<string>();
  const matchesCleared = (other: Change, print: string, target: Change): boolean => {
    if (!saysTheSame(other, target, facts)) return false;
    if (print !== undonePrint(other)) {
      if (!SHA256_HEX.test(print)) return false;
      if (other.do === "tie" && !other.to.from && target.do === "tie" && Boolean(target.to.from)) return false;
    }
    return true;
  };
  for (const item of remaining) {
    let other: Change;
    try {
      other = JSON.parse(item.what) as Change;
    } catch {
      continue;
    }
    if (changes.some((c) => matchesCleared(other, item.print, c))) extraPrints.add(item.print);
  }
  if (extraPrints.size) {
    db.prepare("DELETE FROM undone WHERE print IN (SELECT value FROM json_each(?))").run(JSON.stringify([...extraPrints]));
  }
}

/** The twins with a pass or undo running in this process. */
const running = new Set<string>();
const undoing = new Set<string>();

/** Canonical twin folder key matching `reading.ts`'s `realpathSync` so symlinks (e.g. macOS `/var` -> `/private/var`) share one lock key. */
function resolveTwin(home: string): string {
  try {
    return fs.realpathSync(home);
  } catch {
    return path.resolve(home);
  }
}

/**
 * Closes any `auto_passes` row left `"running"` whose process is gone, marking it `"stopped"` (rt-67).
 * Uses a read-only pre-check so clean twins, mirrors, older-format twins, and shut passes take no write lock and change zero bytes.
 */
export function closeStoppedPasses(home: string, opts: { now?: string } = {}): number {
  const file = twinDbPath(home);
  if (!fs.existsSync(file)) return 0;
  const twin = resolveTwin(home);
  const isStale = (pid: number | null): boolean =>
    pid === null || (pid === process.pid ? !running.has(twin) : !alive(pid));
  let hasStale = false;
  const ro = new DatabaseSync(file, { readOnly: true });
  try {
    const appId = Number((ro.prepare("PRAGMA application_id").get() as { application_id: number } | undefined)?.application_id);
    const userVersion = Number((ro.prepare("PRAGMA user_version").get() as { user_version: number } | undefined)?.user_version);
    if (
      appId === TWIN_APPLICATION_ID &&
      userVersion === TWIN_FORMAT &&
      hasTable(ro, "twin_meta") &&
      getMeta(ro, "mode") === "own" &&
      hasTable(ro, "auto_passes")
    ) {
      const rows = ro.prepare("SELECT id, pid FROM auto_passes WHERE status = 'running'").all() as Array<{ id: number; pid: number | null }>;
      hasStale = rows.some((row) => isStale(row.pid === null ? null : Number(row.pid)));
    }
  } finally {
    ro.close();
  }
  if (!hasStale) return 0;
  const now = opts.now ?? new Date().toISOString();
  return write(home, (db) => {
    if (getMeta(db, "mode") !== "own" || !hasTable(db, "auto_passes")) return 0;
    const rows = db.prepare("SELECT id, pid FROM auto_passes WHERE status = 'running'").all() as Array<{ id: number; pid: number | null }>;
    const close = db.prepare("UPDATE auto_passes SET status = 'stopped', finished_at = ? WHERE id = ?");
    let closed = 0;
    for (const row of rows) {
      if (!isStale(row.pid === null ? null : Number(row.pid))) continue;
      close.run(now, row.id);
      closed += 1;
    }
    return closed;
  });
}

/**
 * One pass over everything that waits. Each line is whole or not at all, so it can be stopped at any time
 * and another pass goes on from there. One at a time; one whose process is gone is closed first.
 */
export async function runAuto(
  home: string,
  opts: { level?: AutoLevel; limit?: number; now?: string; stop?: () => boolean; open?: boolean } = {},
): Promise<AutoPass> {
  const twin = resolveTwin(home), now = opts.now ?? new Date().toISOString();
  if (running.has(twin) || undoing.has(twin)) throw new DecisionError("decided", "An automatic pass runs already");
  running.add(twin);
  try {
    const { pass, level } = await writeWhenFree(home, (db) => {
      for (const { id, pid } of db.prepare("SELECT id, pid FROM auto_passes WHERE status = 'running'").all() as Array<{ id: number; pid: number | null }>) {
        if (pid !== null && pid !== process.pid && alive(pid)) throw new DecisionError("decided", "An automatic pass runs already");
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
    const allTodo: Todo[] = (await judged(home, level, { open: opts.open })).lines.flatMap(({ line, said, staySupport }) =>
      typeof said === "string" ? [] : [{ line, level, ...(staySupport ? { staySupport } : {}) }],
    );
    const capped = opts.limit !== undefined && allTodo.length > opts.limit;
    const todo = capped ? allTodo.slice(0, opts.limit) : allTodo;
    const { taken, stopped } = await takeAll(home, todo, { pass, stop: opts.stop, now, open: opts.open });
    const finalStopped = stopped || capped;
    await writeWhenFree(home, (db) => db.prepare("UPDATE auto_passes SET status = ?, finished_at = ? WHERE id = ?").run(finalStopped ? "stopped" : "done", opts.now ?? new Date().toISOString(), pass));
    return { pass, level, taken, stopped: finalStopped };
  } finally {
    running.delete(twin);
  }
}

// ---- undo, and take in again ----

/** Why what a pass did to a fact or tie has to stay: the owner confirmed, edited, or added to it since (not upgrades or passes). */
export const ownerTouchedReason = workedOnSince;

interface Logged { id: number; line_kind: string; target: string; made: number; added: string }
const LOGGED = "SELECT id, line_kind, target, made, added FROM auto_accepts";
const factOf = (row: Pick<Logged, "target">): number => Number(row.target.slice("node:".length));
const edgeOf = (row: Pick<Logged, "target">): number => Number(row.target.slice("edge:".length));
const suggestionsOf = (db: DatabaseSync, accept: number): number[] =>
  (db.prepare("SELECT suggestion_id AS id FROM auto_accept_suggestions WHERE accept_id = ? ORDER BY suggestion_id").all(accept) as Array<{ id: number }>).map((row) => row.id);

const PRESS_RE = /^(p_[0-9a-f]{16}):(\d+):([0-9,-]*)(?::k:([0-9,-]+))?$/;
function newPressToken(): string {
  return `p_${randomBytes(8).toString("hex")}`;
}
function encodeRanges(ids: readonly number[]): { count: number; encoded: string } {
  const sorted = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].sort((a, b) => a - b);
  if (!sorted.length) return { count: 0, encoded: "" };
  const ranges: string[] = [];
  let start = sorted[0]!;
  let end = start;
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    if (cur === end + 1) {
      end = cur;
    } else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = cur;
      end = cur;
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);
  return { count: sorted.length, encoded: ranges.join(",") };
}
function parseRanges(raw: string): number[] | null {
  const ids: number[] = [];
  if (!raw) return ids;
  for (const part of raw.split(",")) {
    const dash = part.indexOf("-");
    if (dash === -1) {
      const id = Number(part);
      if (!Number.isSafeInteger(id) || id <= 0) return null;
      ids.push(id);
    } else {
      const a = Number(part.slice(0, dash));
      const b = Number(part.slice(dash + 1));
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a <= 0 || b < a || b - a > 100_000) return null;
      for (let id = a; id <= b; id++) ids.push(id);
    }
  }
  return ids;
}
function encodePress(token: string, acceptIds: readonly number[], keptIds: readonly number[] = []): string {
  const undone = encodeRanges(acceptIds);
  const kept = encodeRanges(keptIds);
  const base = `${token}:${undone.count}:${undone.encoded}`;
  return kept.count > 0 ? `${base}:k:${kept.encoded}` : base;
}
function parsePress(press: string): { token: string; count: number; acceptIds: number[]; keptIds: number[] } | null {
  const match = PRESS_RE.exec(press);
  if (!match) return null;
  const token = match[1]!;
  const count = Number(match[2]!);
  const acceptIds = parseRanges(match[3]!);
  if (!acceptIds || acceptIds.length !== count) return null;
  const keptIds = match[4] ? parseRanges(match[4]) : [];
  if (!keptIds) return null;
  return { token, count, acceptIds, keptIds };
}

interface OverviewLookupCache {
  facts: FactIdentities;
  edges: ReadonlyMap<number, { from_id: number; to_id: number; from_name: string; to_name: string }>;
  empEdgesByFrom: ReadonlyMap<number, readonly number[]>;
}

/** Employer node ids that a node stands at (itself if employer, via employer edges, or via suggestionEmployer). */
function employerIdsOfNode(
  db: DatabaseSync,
  nodeId: number,
  facts: FactIdentities,
  empEdgesByFrom?: ReadonlyMap<number, readonly number[]>,
): Set<number> {
  const out = new Set<number>();
  const entries = facts.byId.get(nodeId);
  if (entries?.length) {
    const first = entries[0]!;
    if (first.row.kind === "employer") out.add(nodeId);
    for (const entry of entries) {
      if (entry.identity.employer?.startsWith("node:")) out.add(Number(entry.identity.employer.slice(5)));
    }
    const attrs = parseNodeAttrs(first.row.attributes);
    if (typeof attrs.suggestionEmployerId === "number" && Number.isInteger(attrs.suggestionEmployerId)) {
      out.add(attrs.suggestionEmployerId);
    }
    if (typeof attrs.suggestionEmployer === "string" && attrs.suggestionEmployer.trim()) {
      const mapped = facts.employerKeys.get(careerNodeKey("employer", attrs.suggestionEmployer));
      if (mapped?.startsWith("node:")) out.add(Number(mapped.slice(5)));
    }
  }
  if (empEdgesByFrom) {
    for (const toId of empEdgesByFrom.get(nodeId) ?? []) out.add(toId);
  } else {
    for (const edge of db.prepare(
      "SELECT e.to_id FROM career_edges e JOIN career_nodes n ON n.id = e.to_id WHERE e.from_id = ? AND e.relation IN ('role_at', 'part_of', 'client_of') AND n.kind = 'employer' AND e.invalidated_at IS NULL",
    ).all(nodeId) as Array<{ to_id: number }>) {
      out.add(Number(edge.to_id));
    }
  }
  return out;
}

/** Employer node ids that an auto_accepts target (`node:<id>` or `edge:<id>`) stands at. */
function employerIdsOfTarget(
  db: DatabaseSync,
  target: string,
  facts: FactIdentities,
  cache?: OverviewLookupCache,
): Set<number> {
  if (target.startsWith("node:")) {
    const id = Number(target.slice(5));
    return Number.isSafeInteger(id) ? employerIdsOfNode(db, id, facts, cache?.empEdgesByFrom) : new Set();
  }
  if (target.startsWith("edge:")) {
    const edgeId = Number(target.slice(5));
    if (!Number.isSafeInteger(edgeId)) return new Set();
    const edge =
      cache?.edges.get(edgeId) ??
      (db.prepare("SELECT from_id, to_id FROM career_edges WHERE id = ?").get(edgeId) as { from_id: number; to_id: number } | undefined);
    if (!edge) return new Set();
    const out = employerIdsOfNode(db, Number(edge.from_id), facts, cache?.empEdgesByFrom);
    for (const id of employerIdsOfNode(db, Number(edge.to_id), facts, cache?.empEdgesByFrom)) out.add(id);
    return out;
  }
  return new Set();
}

function chosen(db: DatabaseSync, which: AutoWhich, state: "active" | "undone"): Logged[] {
  if ("job" in which) {
    const job = which.job;
    const all =
      which.pass !== undefined
        ? (db.prepare(`${LOGGED} WHERE state = ? AND pass_id = ? ORDER BY id DESC`).all(state, which.pass) as unknown as Logged[])
        : (db.prepare(`${LOGGED} WHERE state = ? ORDER BY id DESC`).all(state) as unknown as Logged[]);
    if (!all.length) return [];
    const facts = factIdentities(db);
    return all.filter((row) => {
      if (state === "active") return employerIdsOfTarget(db, row.target, facts).has(job);
      const empRow = facts.byId.get(job)?.[0]?.row;
      if (!empRow || empRow.kind !== "employer") return false;
      const sugs = db
        .prepare("SELECT s.what FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id = ? LIMIT 1")
        .all(row.id) as Array<{ what: string }>;
      if (!sugs.length) return false;
      const change = JSON.parse(sugs[0]!.what) as Change;
      const rawEmp =
        change.do === "tie"
          ? change.to.kind === "employer"
            ? change.to.name
            : change.to.employer ?? change.employer ?? null
          : change.do === "fact"
            ? change.kind === "employer"
              ? change.name
              : change.employer ?? null
            : null;
      if (!rawEmp) return false;
      return facts.employerKeys.get(careerNodeKey("employer", rawEmp)) === `node:${job}`;
    });
  }
  const [where, args] = "line" in which ? (["id = ?", [which.line]] as const) : "pass" in which ? (["pass_id = ?", [which.pass]] as const) : (["1", []] as const);
  return db.prepare(`${LOGGED} WHERE ${where} AND state = ? ORDER BY id DESC`).all(...args, state) as unknown as Logged[];
}
/** Several reads of a twin that need no write. */
function reading<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
}

/**
 * Takes back what passes took in; records one-way prints in `undone` under a shared `press` so later passes
 * skip them until `takeAgain()` or an owner's yes. Undoes in steps of 50 lines per transaction with progress
 * and mid-undo cancellation (S4), reading suggestions once for the whole undo.
 */
export async function undoAuto(
  home: string,
  which: AutoWhich,
  opts: {
    stop?: () => boolean;
    signal?: AbortSignal;
    press?: string;
    limit?: number;
    now?: string;
    onProgress?: (progress: Readonly<UndoProgress>) => void;
    open?: boolean;
  } = {},
): Promise<AutoUndo> {
  return alone(home, () => undoLines(home, which, opts));
}

/** Nothing else takes in or undoes in this twin while `work` runs. */
async function alone<T>(home: string, work: () => Promise<T>): Promise<T> {
  const twin = resolveTwin(home);
  if (running.has(twin) || undoing.has(twin)) throw new DecisionError("decided", "An automatic pass runs already");
  undoing.add(twin);
  try {
    return await work();
  } finally {
    undoing.delete(twin);
  }
}

/** A pass of another process is at work in this twin. */
function refuseWhilePassRuns(db: DatabaseSync): void {
  for (const { pid } of db.prepare("SELECT pid FROM auto_passes WHERE status = 'running'").all() as Array<{ pid: number | null }>) {
    if (pid !== null && pid !== process.pid && alive(pid)) throw new DecisionError("decided", "An automatic pass runs already");
  }
}

/** What an undo knows beforehand. Empty maps: each line is read when its turn comes. */
interface UndoPlan { hasUndone: boolean; sugsByAccept: ReadonlyMap<number, readonly number[]>; suggestionRows: ReadonlyMap<number, SuggestionRow> }

const named = new WeakSet<UndoPlan>();
/** What the lines undone in one write share. */
function undoStep(db: DatabaseSync, plan: UndoPlan, press: string, now: string) {
  let nameCtx: { holds: Holds; states: ReturnType<typeof statesFor> } | undefined;
  // Once for a whole undo: what the owner made private is private under each of its names, when it is taken in again.
  if (!named.has(plan)) keepNamesOf(db, (db.prepare("SELECT DISTINCT target FROM auto_accepts WHERE state = 'active' AND made = 1 AND target LIKE 'node:%'").all() as Array<{ target: string }>).map((row) => Number(row.target.slice(5))), now);
  named.add(plan);
  return {
    plan,
    press,
    now,
    stmts: prepareUndoTakenIn(db),
    getAccept: db.prepare(`${LOGGED} WHERE id = ? AND state = 'active'`),
    getByTarget: db.prepare(`${LOGGED} WHERE target = ? AND state = 'active' ORDER BY id`),
    getTiesOnNode: db.prepare(
      `SELECT a.id, a.target, a.made, a.added FROM auto_accepts a
       JOIN career_edges e ON a.target = 'edge:' || e.id
       WHERE a.state = 'active' AND (e.from_id = ? OR e.to_id = ?)
       ORDER BY a.id DESC`,
    ),
    getEdgeEnds: db.prepare("SELECT from_id, to_id FROM career_edges WHERE id = ?"),
    markUndone: db.prepare("UPDATE auto_accepts SET state = 'undone', added = ? WHERE id = ?"),
    insUndone: plan.hasUndone
      ? db.prepare('INSERT OR REPLACE INTO undone (suggestion_id, print, press, "by", undone_at) VALUES (?, ?, ?, \'owner\', ?)')
      : null,
    lazyCtx: () => {
      if (!nameCtx) {
        const holds = sourceHolds(db);
        nameCtx = { holds, states: statesFor(db, holds) };
      }
      return nameCtx;
    },
    took: [] as TookIn[],
    undone: [] as number[],
    /** The suggestions of the lines themselves that wait again, without those of what only rested on them. */
    waits: [] as number[],
    kept: [] as LeftLine[],
  };
}

/** Undoes one line, with the ties that rest on a fact it made, or says why it stays. */
function undoLineIn(db: DatabaseSync, c: ReturnType<typeof undoStep>, id: number): void {
  const row = c.getAccept.get(id) as Logged | undefined;
  if (!row) return; // Already undone with a line it rested on.
  const lines = row.made ? (c.getByTarget.all(row.target) as unknown as Logged[]) : [row];
  const sugIds = lines.flatMap((line) => c.plan.sugsByAccept.get(line.id) ?? suggestionsOf(db, line.id));
  const sugRowsForCheck = sugIds
    .map((sid) => c.plan.suggestionRows.get(sid) ?? (c.stmts.getAutoSug.get(sid) as SuggestionRow | undefined))
    .filter((r): r is SuggestionRow => r !== undefined);
  const added = lines.flatMap((line) => idsIn(line.added));
  const took: TookIn = row.target.startsWith("edge:")
    ? { edge: edgeOf(row), made: !!row.made, added }
    : { fact: factOf(row), made: !!row.made, added };
  const reason = workedOnSince(db, took, { suggestionRows: sugRowsForCheck, allowAutoEdges: true, acceptIds: lines.map((line) => line.id) });
  if (reason) {
    c.kept.push({ id, name: nameOfAccept(db, { id: row.id, target: row.target, state: "active" }, c.lazyCtx()), reason });
    return;
  }
  const undoOf = (sid: number): string | null => (c.plan.suggestionRows.get(sid) ?? (c.stmts.getAutoSug.get(sid) as SuggestionRow | undefined))?.undo ?? null;
  const piecesOfLines = (some: readonly Logged[]) => some.map((line) => [line.id, piecesThatGo(db, line.added, (c.plan.sugsByAccept.get(line.id) ?? suggestionsOf(db, line.id)).map(undoOf))] as const);
  // If undoing a made fact that still has active auto-accepted ties resting on it, undo those ties first in the same transaction.
  if (!("edge" in took) && took.made) {
    const tieRows = c.getTiesOnNode.all(took.fact, took.fact) as unknown as Logged[];
    const seenEdges = new Set<string>();
    for (const tieRow of tieRows) {
      if (seenEdges.has(tieRow.target)) continue;
      seenEdges.add(tieRow.target);
      const tieLines = tieRow.made ? (c.getByTarget.all(tieRow.target) as unknown as Logged[]) : [tieRow];
      const tieSugIds = tieLines.flatMap((line) => c.plan.sugsByAccept.get(line.id) ?? suggestionsOf(db, line.id));
      const tieTook: TookIn = { edge: edgeOf(tieRow), made: !!tieRow.made, added: tieLines.flatMap((line) => idsIn(line.added)) };
      const tieEnds = tieTook.made
        ? (c.getEdgeEnds.get(tieTook.edge) as { from_id: number; to_id: number } | undefined)
        : undefined;
      const tieGoes = piecesOfLines(tieLines);
      const restoredTies = undoTakenInIn(db, tieTook, tieSugIds, { suggestionRows: c.plan.suggestionRows, stmts: c.stmts });
      if (c.insUndone) {
        for (const sRow of restoredTies) {
          c.insUndone.run(sRow.id, undonePrint(JSON.parse(sRow.what) as Change), c.press, c.now);
        }
      }
      for (const [line, left] of tieGoes) c.markUndone.run(left(), line);
      if (tieEnds) {
        pruneEmptyAutoMadeEmployer(db, Number(tieEnds.from_id));
        pruneEmptyAutoMadeEmployer(db, Number(tieEnds.to_id));
      }
      c.took.push(tieTook);
      c.undone.push(...tieLines.map((line) => line.id));
    }
  }
  const edgeEnds =
    "edge" in took && took.made
      ? (c.getEdgeEnds.get(took.edge) as { from_id: number; to_id: number } | undefined)
      : undefined;
  const goes = piecesOfLines(lines);
  const restored = undoTakenInIn(db, took, sugIds, { suggestionRows: c.plan.suggestionRows, stmts: c.stmts });
  if (c.insUndone) {
    for (const sRow of restored) {
      c.insUndone.run(sRow.id, undonePrint(JSON.parse(sRow.what) as Change), c.press, c.now);
    }
  }
  for (const [line, left] of goes) c.markUndone.run(left(), line);
  if ("fact" in took && !took.made) {
    pruneEmptyAutoMadeEmployer(db, took.fact);
  } else if (edgeEnds) {
    pruneEmptyAutoMadeEmployer(db, Number(edgeEnds.from_id));
    pruneEmptyAutoMadeEmployer(db, Number(edgeEnds.to_id));
  }
  c.took.push(took);
  c.undone.push(...lines.map((line) => line.id));
  c.waits.push(...restored.map((one) => Number(one.id)));
}

/**
 * These suggestions wait again, with all that a pass made of them, inside a write that is running: the owner took back
 * the answer they went in with. It is no undo of the pass, so the next one may take them. Gives what of it has to stay and
 * why, when the owner has worked on it since; then the caller changes nothing.
 */
export function giveBackIn(db: DatabaseSync, suggestions: readonly number[], now: string): { target: string; reason: string } | null {
  const lines = db
    .prepare(
      `SELECT a.id FROM auto_accepts a WHERE a.state = 'active' AND a.id IN (SELECT accept_id FROM auto_accept_suggestions WHERE suggestion_id IN (SELECT value FROM json_each(?)))
       ORDER BY CASE WHEN a.target LIKE 'edge:%' THEN 0 WHEN a.line_kind = 'employer' THEN 2 ELSE 1 END, a.id DESC`,
    )
    .all(JSON.stringify(suggestions)) as Array<{ id: number }>;
  const step = undoStep(db, { hasUndone: false, sugsByAccept: new Map(), suggestionRows: new Map() }, "", now);
  for (const { id } of lines) undoLineIn(db, step, id);
  indexUndone(db, step.took);
  const [stays] = step.kept;
  return stays ? { target: (db.prepare("SELECT target FROM auto_accepts WHERE id = ?").get(stays.id) as { target: string }).target, reason: stays.reason } : null;
}

/** undoAuto(), for a caller that holds `undoing`. */
async function undoLines(home: string, which: AutoWhich, opts: NonNullable<Parameters<typeof undoAuto>[2]>): Promise<AutoUndo> {
    const now = opts.now ?? new Date().toISOString();
    closeStoppedPasses(home, { now });

    const resumed = opts.press ? parsePress(opts.press) : null;
    const pressToken = resumed?.token ?? newPressToken();
    const priorAcceptIds = resumed?.acceptIds ?? [];
    const priorKeptIds = resumed?.keptIds ?? [];
    const priorKeptSet = new Set<number>(priorKeptIds);
    const workingPress = `${pressToken}:0:`;

    // Pre-read candidate lines, their suggestion links, and every referenced suggestion ONCE for the whole undo (S4).
    const plan = reading(home, (db) => {
      refuseWhilePassRuns(db);
      const primary = chosen(db, which, "active").filter((row) => !priorKeptSet.has(row.id));
      if (!primary.length) {
        return {
          ids: [] as number[],
          hasUndone: hasTable(db, "undone"),
          sugsByAccept: new Map<number, number[]>(),
          suggestionRows: new Map<number, SuggestionRow>(),
        };
      }
      const acceptIds = new Set<number>(primary.map((row) => row.id));
      const madeTargets = primary.filter((row) => row.made === 1).map((row) => row.target);
      if (madeTargets.length) {
        for (const dep of db
          .prepare("SELECT id FROM auto_accepts WHERE state = 'active' AND target IN (SELECT value FROM json_each(?))")
          .all(JSON.stringify(madeTargets)) as Array<{ id: number }>) {
          acceptIds.add(Number(dep.id));
        }
        const madeNodeIds = madeTargets.filter((t) => t.startsWith("node:")).map((t) => Number(t.slice(5)));
        if (madeNodeIds.length) {
          for (const depEdge of db
            .prepare(
              `SELECT a.id FROM auto_accepts a
               JOIN career_edges e ON a.target = 'edge:' || e.id
               WHERE a.state = 'active'
                 AND (e.from_id IN (SELECT value FROM json_each(?)) OR e.to_id IN (SELECT value FROM json_each(?)))`,
            )
            .all(JSON.stringify(madeNodeIds), JSON.stringify(madeNodeIds)) as Array<{ id: number }>) {
            acceptIds.add(Number(depEdge.id));
          }
        }
      }
      const sugsByAccept = new Map<number, number[]>();
      const allSugIds = new Set<number>();
      for (const link of db
        .prepare("SELECT accept_id, suggestion_id FROM auto_accept_suggestions WHERE accept_id IN (SELECT value FROM json_each(?)) ORDER BY accept_id, suggestion_id")
        .all(JSON.stringify([...acceptIds])) as Array<{ accept_id: number; suggestion_id: number }>) {
        const aId = Number(link.accept_id);
        const sId = Number(link.suggestion_id);
        const list = sugsByAccept.get(aId);
        if (list) list.push(sId);
        else sugsByAccept.set(aId, [sId]);
        allSugIds.add(sId);
      }
      const suggestionRows = new Map<number, SuggestionRow>();
      if (allSugIds.size) {
        for (const sRow of db
          .prepare("SELECT * FROM suggestions WHERE id IN (SELECT value FROM json_each(?))")
          .all(JSON.stringify([...allSugIds])) as unknown as SuggestionRow[]) {
          suggestionRows.set(Number(sRow.id), sRow);
        }
      }
      const primaryNodeIds = primary.filter((row) => row.target.startsWith("node:")).map((row) => factOf(row));
      const employerNodes = new Set<number>(
        primaryNodeIds.length
          ? (
              db
                .prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND id IN (SELECT value FROM json_each(?))")
                .all(JSON.stringify(primaryNodeIds)) as Array<{ id: number }>
            ).map((r) => Number(r.id))
          : [],
      );
      // Undo in reverse dependency order: ties first, then non-employer facts (so takeBackEmployer removes
      // upgrade-created role_at/part_of edges), then employer facts last (id DESC within each tier).
      const undoTier = (row: Logged): number => {
        if (row.target.startsWith("edge:")) return 0;
        if (row.line_kind === "employer" || employerNodes.has(factOf(row))) return 2;
        return 1;
      };
      const orderedPrimary = [...primary].sort((a, b) => undoTier(a) - undoTier(b) || b.id - a.id);
      return {
        ids: orderedPrimary.map((row) => row.id),
        hasUndone: hasTable(db, "undone"),
        sugsByAccept,
        suggestionRows,
      };
    });

    if (!plan.ids.length) {
      return { undone: [], press: encodePress(pressToken, priorAcceptIds, priorKeptIds), kept: [], left: 0, stopped: false };
    }

    const undone: number[] = [];
    const kept: LeftLine[] = [];
    const handled = new Set<number>();
    const total = plan.ids.length;
    let processedIndex = 0;

    const stopped = await inSlices(home, plan.ids, {
      batchLines: UNDO_BATCH_LINES,
      stepMs: UNDO_STEP_MS,
      ...(opts.limit !== undefined ? { maxItems: opts.limit } : {}),
      stop: () => Boolean(opts.stop?.() || opts.signal?.aborted),
      open: (db) => undoStep(db, plan, workingPress, now),
      each: undoLineIn,
      close: (db, c) => indexUndone(db, c.took),
      saved: (c, next) => {
        processedIndex = next;
        for (const id of c.undone) {
          undone.push(id);
          handled.add(id);
        }
        for (const item of c.kept) {
          kept.push(item);
          handled.add(item.id);
        }
        let remaining = 0;
        for (let i = processedIndex; i < plan.ids.length; i++) {
          if (!handled.has(plan.ids[i]!)) remaining++;
        }
        try {
          opts.onProgress?.({
            done: total - remaining,
            total,
            undone: undone.length,
            kept: kept.length,
            left: remaining,
          });
        } catch {
          // A failing progress listener never breaks an undo.
        }
      },
    });

    let left = 0;
    for (let i = processedIndex; i < plan.ids.length; i++) {
      if (!handled.has(plan.ids[i]!)) left++;
    }
    const finalPress = encodePress(
      pressToken,
      [...priorAcceptIds, ...undone],
      [...priorKeptIds, ...kept.map((item) => item.id)],
    );
    if (plan.hasUndone && (undone.length > 0 || (priorAcceptIds.length > 0 && kept.length > 0))) {
      await writeWhenFree(home, (db) => {
        db.prepare("UPDATE undone SET press = ? WHERE press LIKE ?").run(finalPress, `${pressToken}:%`);
      });
    }
    return { undone, press: finalPress, kept, left, stopped: stopped && left > 0 };
}

function hasAnyHeldSuggestion(db: DatabaseSync, holds: Holds, suggestionIds: ReadonlySet<number>): boolean {
  if (!suggestionIds.size) return false;
  const rows = db
    .prepare("SELECT from_source, sources FROM suggestions WHERE id IN (SELECT value FROM json_each(?))")
    .all(JSON.stringify([...suggestionIds])) as Array<{ from_source: string; sources: string | null }>;
  for (const row of rows) {
    const listed = JSON.parse(row.sources ?? "[]") as Array<{ source: string }>;
    const sources = listed.length ? listed.map((one) => one.source) : [row.from_source];
    if (sources.some((source) => holds(source) !== null)) return true;
  }
  return false;
}

function toLeftOut(why: Why, name: string | null, anyHeld: boolean): LeftOut | null {
  if (why === "held") return { name: null, why: "held" };
  if (why === "gone") return { name: null, why: "forgotten" };
  if (why === "refused") return { name, why: "refused" };
  if (why === "employer_refused") return { name, why: "employer refused" };
  if (why === "one_source") return anyHeld ? { name: null, why: "held" } : { name, why: "one source" };
  return null;
}

interface Asked { id: number; level: AutoLevel; target: string; made: number; ids: Set<number> }

/**
 * The owner asks for undone lines again — by `press` string (rt-67) or by `AutoWhich` — and everything is
 * checked anew. Restores qualifying lines, clears their `undone` rows, and names what was left out
 * (`leftOut` with `"held" | "forgotten" | "refused" | "one source"`, and `name: null` when held or forgotten).
 */
export async function takeAgain(
  home: string,
  pressOrWhich: string | AutoWhich,
  opts: { now?: string; stop?: () => boolean; open?: boolean } = {},
): Promise<AutoAgain> {
  const { asked, missing } = reading(home, (db) => {
    if (typeof pressOrWhich === "string") {
      const parsed = parsePress(pressOrWhich);
      const candidateIds = new Set<number>(parsed?.acceptIds ?? []);
      if (hasTable(db, "undone")) {
        const matchRows = parsed
          ? (db
              .prepare(
                `SELECT DISTINCT l.accept_id AS id FROM undone u
                 JOIN auto_accept_suggestions l ON l.suggestion_id = u.suggestion_id
                 WHERE u.press = ? OR u.press LIKE ?`,
              )
              .all(pressOrWhich, `${parsed.token}:%`) as Array<{ id: number }>)
          : (db
              .prepare(
                `SELECT DISTINCT l.accept_id AS id FROM undone u
                 JOIN auto_accept_suggestions l ON l.suggestion_id = u.suggestion_id
                 WHERE u.press = ?`,
              )
              .all(pressOrWhich) as Array<{ id: number }>);
        for (const r of matchRows) candidateIds.add(Number(r.id));
      }
      if (!candidateIds.size) return { asked: [] as Asked[], missing: [] as number[] };
      const sortedIds = [...candidateIds].sort((a, b) => a - b);
      const existing = new Map(
        (
          db
            .prepare("SELECT a.id, a.state, a.target, a.made, p.level FROM auto_accepts a JOIN auto_passes p ON p.id = a.pass_id WHERE a.id IN (SELECT value FROM json_each(?)) ORDER BY a.id")
            .all(JSON.stringify(sortedIds)) as Array<{ id: number; state: "active" | "undone"; target: string; made: number; level: AutoLevel }>
        ).map((row) => [Number(row.id), row]),
      );
      const askedRows: Asked[] = [];
      const missingIds: number[] = [];
      for (const id of sortedIds) {
        const row = existing.get(id);
        if (!row) {
          missingIds.push(id);
        } else if (row.state === "undone") {
          askedRows.push({ id: row.id, level: row.level, target: row.target, made: row.made, ids: new Set(suggestionsOf(db, row.id)) });
        }
      }
      return { asked: askedRows, missing: missingIds };
    }
    const targets = [...new Set(chosen(db, pressOrWhich, "undone").map((row) => row.target))];
    if (!targets.length) return { asked: [] as Asked[], missing: [] as number[] };
    // What went in one press comes back in one.
    const rows = db
      .prepare("SELECT a.id, a.target, a.made, p.level FROM auto_accepts a JOIN auto_passes p ON p.id = a.pass_id WHERE a.state = 'undone' AND a.target IN (SELECT value FROM json_each(?)) ORDER BY a.id")
      .all(JSON.stringify(targets)) as Array<Omit<Asked, "ids">>;
    return { asked: rows.map((row) => ({ ...row, ids: new Set(suggestionsOf(db, row.id)) })), missing: [] as number[] };
  });

  if (!asked.length && !missing.length) return { taken: 0, leftOut: [], left: [], stopped: false };

  const againIds = new Set<number>();
  const levels = new Set<AutoLevel>();
  for (const row of asked) {
    levels.add(row.level);
    for (const id of row.ids) againIds.add(id);
  }
  const waitingByLevel = new Map<AutoLevel, Map<number, { line: AutoCandidate; staySupport?: StaySupport }>>();
  for (const lvl of levels) {
    const map = new Map<number, { line: AutoCandidate; staySupport?: StaySupport }>();
    for (const entry of (await judged(home, lvl, { open: opts.open, againIds })).lines) {
      const ids = entry.line.candidate === "tie" ? entry.line.tieItems.map((ti) => ti.id) : entry.line.items.map((it) => it.id);
      for (const id of ids) map.set(id, { line: entry.line, ...(entry.staySupport ? { staySupport: entry.staySupport } : {}) });
    }
    waitingByLevel.set(lvl, map);
  }

  const todo: Todo[] = [];
  const out: Array<{ id: number; why: Why; ids: ReadonlySet<number> }> = missing.map((id) => ({ id, why: "gone", ids: new Set() }));
  reading(home, (db) => {
    for (const { id, level, target, made, ids } of asked) {
      const waiting = waitingByLevel.get(level)!;
      const found = [...ids].map((one) => waiting.get(one)).find((entry) => entry !== undefined);
      if (found) {
        const whole = found.line;
        const subset: AutoCandidate =
          whole.candidate === "tie"
            ? { ...whole, tieItems: whole.tieItems.filter((item) => ids.has(item.id)) }
            : { ...whole, items: whole.items.filter((item) => ids.has(item.id)) };
        todo.push({ line: subset, level, ...(found.staySupport ? { staySupport: found.staySupport } : {}), again: { accept: id, whole, was: target, made: made === 1 } });
        continue;
      }
      const states = (db.prepare("SELECT state FROM suggestions WHERE id IN (SELECT value FROM json_each(?))").all(JSON.stringify([...ids])) as Array<{ state: string }>).map((row) => row.state);
      out.push({ id, why: !states.length ? "gone" : states.includes("no") ? "refused" : states.includes("yes") ? "answered" : "held", ids });
    }
  });
  todo.sort((a, b) => {
    const [ta, ra] = candidateOrder(a.line);
    const [tb, rb] = candidateOrder(b.line);
    return ta - tb || ra - rb;
  });
  const { taken, left, stopped } = await takeAll(home, todo, { stop: opts.stop, now: opts.now ?? new Date().toISOString(), open: opts.open });
  const askedById = new Map(asked.map((row) => [row.id, row.ids]));
  out.push(...left.map(({ todo: one, why }) => ({ id: one.again!.accept, why, ids: askedById.get(one.again!.accept) ?? new Set<number>() })));

  const { leftLines, leftOut } = reading(home, (db) => {
    const holds = sourceHolds(db), states = statesFor(db, holds);
    const getRow = db.prepare("SELECT id, target, state FROM auto_accepts WHERE id = ?");
    const leftLines: LeftLine[] = [];
    const leftOut: LeftOut[] = [];
    for (const { id, why, ids } of out) {
      const row = getRow.get(id) as { id: number; target: string; state: "active" | "undone" } | undefined;
      const anyHeld = hasAnyHeldSuggestion(db, holds, ids);
      const name = why === "held" || why === "gone" || anyHeld ? null : row ? nameOfAccept(db, row, { holds, states }) : null;
      leftLines.push({ id, name, reason: WHY[why] });
      const entry = toLeftOut(why, name, anyHeld);
      if (entry) leftOut.push(entry);
    }
    return { leftLines, leftOut };
  });
  return { taken, leftOut, left: leftLines, stopped };
}

/**
 * Count of lines currently taken in automatically (`auto_accepts.state = 'active'`), matching `autoOverview(db).totalInUse`.
 */
export function countTakenIn(db: DatabaseSync): number {
  if (!hasTable(db, "auto_accepts")) return 0;
  const row = db.prepare("SELECT count(*) AS n FROM auto_accepts WHERE state = 'active'").get() as { n: number };
  return Number(row.n);
}

/**
 * Read-only view of the `kept` entries `undoAuto` would produce for active lines that the owner has worked on since.
 * Shares `workedOnSince` and `nameOfAccept` directly with `undoAuto` (used by marker-everywhere privacy checks).
 */
export function keptLines(db: DatabaseSync): LeftLine[] {
  if (!hasTable(db, "auto_accepts")) return [];
  const rows = db.prepare(`${LOGGED} WHERE state = 'active' ORDER BY id DESC`).all() as unknown as Logged[];
  if (!rows.length) return [];
  const holds = sourceHolds(db), states = statesFor(db, holds);
  const kept: LeftLine[] = [];
  for (const row of rows) {
    const lines = row.made ? (db.prepare(`${LOGGED} WHERE target = ? AND state = 'active' ORDER BY id`).all(row.target) as unknown as Logged[]) : [row];
    const sugIds = lines.flatMap((line) => suggestionsOf(db, line.id));
    const sugRows = sugIds.length
      ? (db.prepare("SELECT id, undo FROM suggestions WHERE id IN (SELECT value FROM json_each(?))").all(JSON.stringify(sugIds)) as Array<Pick<SuggestionRow, "id" | "undo">>)
      : [];
    const added = lines.flatMap((line) => idsIn(line.added));
    const took: TookIn = row.target.startsWith("edge:")
      ? { edge: edgeOf(row), made: !!row.made, added }
      : { fact: factOf(row), made: !!row.made, added };
    const reason = workedOnSince(db, took, { suggestionRows: sugRows, allowAutoEdges: true, allowAutoEmployerEdges: true, acceptIds: lines.map((line) => line.id) });
    if (reason) kept.push({ id: row.id, name: nameOfAccept(db, { id: row.id, target: row.target, state: "active" }, { holds, states }), reason });
  }
  return kept;
}

/**
 * Read-only view of the `leftOut` entries `takeAgain` would produce for undone lines that currently do not qualify.
 * Shares `classifyCandidate`, `nameOfAccept`, and `toLeftOut` with `takeAgain` (used by marker-everywhere privacy checks).
 */
export function leftOutLines(db: DatabaseSync): LeftOut[] {
  if (!hasTable(db, "auto_accepts")) return [];
  const rows = db
    .prepare("SELECT a.id, a.target, a.state, p.level FROM auto_accepts a JOIN auto_passes p ON p.id = a.pass_id WHERE a.state = 'undone' ORDER BY a.id")
    .all() as Array<{ id: number; target: string; state: "undone"; level: AutoLevel }>;
  if (!rows.length) return [];
  const asked = rows.map((row) => ({ ...row, ids: new Set(suggestionsOf(db, row.id)) }));
  const againIds = new Set<number>();
  const levels = new Set<AutoLevel>();
  for (const row of asked) {
    levels.add(row.level);
    for (const id of row.ids) againIds.add(id);
  }
  const waiting = runAll(waitingForAuto(db));
  const rules = rulesNow(db);
  const byLevel = new Map<AutoLevel, Map<number, ClassifiedTake | Why>>();
  for (const lvl of levels) {
    const map = new Map<number, ClassifiedTake | Why>();
    for (const entry of runAll(classifyAllSteps(waiting, lvl, rules, againIds))) {
      const ids = entry.line.candidate === "tie" ? entry.line.tieItems.map((ti) => ti.id) : entry.line.items.map((it) => it.id);
      for (const id of ids) map.set(id, entry.said);
    }
    byLevel.set(lvl, map);
  }
  const holds = rules.holds, states = rules.states;
  const out: LeftOut[] = [];
  for (const row of asked) {
    const verdict = [...row.ids].map((id) => byLevel.get(row.level)?.get(id)).find((v) => v !== undefined);
    let why: Why | null = null;
    if (verdict === undefined) {
      const statesOfSug = (db.prepare("SELECT state FROM suggestions WHERE id IN (SELECT value FROM json_each(?))").all(JSON.stringify([...row.ids])) as Array<{ state: string }>).map((r) => r.state);
      why = !statesOfSug.length ? "gone" : statesOfSug.includes("no") ? "refused" : statesOfSug.includes("yes") ? "answered" : "held";
    } else if (typeof verdict === "string") {
      why = verdict;
    }
    if (!why) continue;
    const anyHeld = hasAnyHeldSuggestion(db, holds, row.ids);
    const name = why === "held" || why === "gone" || anyHeld ? null : nameOfAccept(db, row, { holds, states });
    const entry = toLeftOut(why, name, anyHeld);
    if (entry) out.push(entry);
  }
  return out;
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
  ctx?: { holds?: Holds; states?: ReturnType<typeof statesFor>; cache?: OverviewLookupCache },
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
      const cachedName = ctx?.cache?.facts.byId.get(nodeId)?.[0]?.row.name;
      const nodeName =
        cachedName ??
        (db.prepare("SELECT name FROM career_nodes WHERE id = ?").get(nodeId) as { name: string } | undefined)?.name;
      if (!nodeName || states({ nodeId }).state === "held") return null;
      return nodeName;
    }
    if (row.target.startsWith("edge:")) {
      const edgeId = Number(row.target.slice(5));
      if (!Number.isSafeInteger(edgeId)) return null;
      const edge =
        ctx?.cache?.edges.get(edgeId) ??
        (db.prepare(
          "SELECT e.from_id, e.to_id, f.name AS from_name, t.name AS to_name FROM career_edges e JOIN career_nodes f ON f.id = e.from_id JOIN career_nodes t ON t.id = e.to_id WHERE e.id = ?",
        ).get(edgeId) as { from_id: number; to_id: number; from_name: string; to_name: string } | undefined);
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

interface EmployerLookup {
  employer: string | null;
  employerHeld: boolean;
}

function resolveVisibleEmployer(rawName: string, states: ReturnType<typeof statesFor>, facts: FactIdentities): EmployerLookup {
  const mapped = facts.employerKeys.get(careerNodeKey("employer", rawName));
  if (mapped?.startsWith("node:")) {
    const empId = Number(mapped.slice(5));
    const empState = Number.isSafeInteger(empId) ? states({ nodeId: empId }).state : "denied";
    const empName = Number.isSafeInteger(empId) ? facts.byId.get(empId)?.[0]?.row.name ?? null : null;
    if (empState === "held" || empState === "denied") {
      if (!empName || careerNodeKey("employer", rawName) === careerNodeKey("employer", empName)) {
        return { employer: null, employerHeld: empState === "held" };
      }
      return { employer: rawName, employerHeld: false };
    }
    return { employer: empName ?? rawName, employerHeld: false };
  }
  return { employer: rawName, employerHeld: false };
}

function employerOfNode(nodeId: number, states: ReturnType<typeof statesFor>, facts: FactIdentities, details: FactsShown): EmployerLookup {
  const found = employerOnFile(nodeId, states, facts);
  // Only a held paper ties them: that one is held is said, and not its name.
  return details.touched(nodeId) && found.employer !== null && facts.byId.get(nodeId)?.[0]?.row.kind !== "employer" && details.employer(nodeId, found.employer) === null ? { employer: null, employerHeld: true } : found;
}
function employerOnFile(nodeId: number, states: ReturnType<typeof statesFor>, facts: FactIdentities): EmployerLookup {
  const entry = facts.byId.get(nodeId)?.[0];
  if (!entry) return { employer: null, employerHeld: false };
  if (entry.row.kind === "employer") {
    const st = states({ nodeId }).state;
    return st !== "held" && st !== "denied"
      ? { employer: entry.row.name, employerHeld: false }
      : { employer: null, employerHeld: st === "held" };
  }
  const attrs = parseNodeAttrs(entry.row.attributes);
  const suggestionEmployer = typeof attrs.suggestionEmployer === "string" ? attrs.suggestionEmployer : null;
  const resolveEmpId = (empId: number): EmployerLookup => {
    // Its papers were forgotten, and the fact still names it.
    if (!facts.byId.has(empId)) return suggestionEmployer ? resolveVisibleEmployer(suggestionEmployer, states, facts) : { employer: null, employerHeld: false };
    const empState = Number.isSafeInteger(empId) ? states({ nodeId: empId }).state : "denied";
    const empName = Number.isSafeInteger(empId) ? facts.byId.get(empId)?.[0]?.row.name ?? null : null;
    if (empState === "held" || empState === "denied") {
      if (!suggestionEmployer || !empName) return { employer: null, employerHeld: empState === "held" };
      return careerNodeKey("employer", suggestionEmployer) === careerNodeKey("employer", empName)
        ? { employer: null, employerHeld: empState === "held" }
        : { employer: suggestionEmployer, employerHeld: false };
    }
    return { employer: empName, employerHeld: false };
  };
  const key = entry.identity.employer;
  if (key?.startsWith("node:")) {
    return resolveEmpId(Number(key.slice(5)));
  }
  if (typeof attrs.suggestionEmployerId === "number") {
    return resolveEmpId(attrs.suggestionEmployerId);
  }
  const raw = suggestionEmployer ?? employerOf(nodeId, facts);
  return raw ? resolveVisibleEmployer(raw, states, facts) : { employer: null, employerHeld: false };
}

function employerOfAccept(
  db: DatabaseSync,
  row: { id: number; target: string; line_kind: string; state: "active" | "undone" },
  holds: Holds,
  states: ReturnType<typeof statesFor>,
  facts: FactIdentities,
  details: FactsShown,
  cache?: OverviewLookupCache,
): EmployerLookup {
  if (row.line_kind === "employer") return { employer: null, employerHeld: false };
  if (row.state !== "undone") {
    if (row.target.startsWith("node:")) {
      return employerOfNode(Number(row.target.slice(5)), states, facts, details);
    }
    if (row.target.startsWith("edge:")) {
      const edgeId = Number(row.target.slice(5));
      const edge =
        cache?.edges.get(edgeId) ??
        (db.prepare("SELECT from_id, to_id FROM career_edges WHERE id = ?").get(edgeId) as { from_id: number; to_id: number } | undefined);
      if (!edge) return { employer: null, employerHeld: false };
      const fromRes = employerOfNode(Number(edge.from_id), states, facts, details);
      const toRes = employerOfNode(Number(edge.to_id), states, facts, details);
      return {
        employer: fromRes.employer ?? toRes.employer,
        employerHeld: fromRes.employerHeld || toRes.employerHeld,
      };
    }
    return { employer: null, employerHeld: false };
  }
  const first = unheldUndoneChange(db, holds, row.id);
  if (!first) return { employer: null, employerHeld: false };
  const raw =
    first.do === "tie"
      ? first.to.kind === "employer"
        ? first.to.name
        : first.to.employer ?? first.employer ?? null
      : first.do === "fact"
        ? first.employer ?? null
        : null;
  return raw ? resolveVisibleEmployer(raw, states, facts) : { employer: null, employerHeld: false };
}

const NO_EMPLOYER = "No employer named";
const DOC_LINK = /^sosia:document\/(\d+)(?:#line=(\d+))?$/;
const REC_LINK = /^sosia:recording\/(\d+)(?:#turn=(\d+))?$/;
const EP_LINK = /^episode:([^:]+):(.+)$/;

function formatDateSpan(from: string | null | undefined, to: string | null | undefined): string | null {
  if (from && to) return `${from} to ${to}`;
  if (from) return `from ${from}`;
  if (to) return `until ${to}`;
  return null;
}

function whenOfAccept(
  db: DatabaseSync,
  row: { id: number; target: string; state: "active" | "undone" },
  holds: Holds,
  details: FactsShown,
): string | null {
  if (row.state !== "undone") {
    if (!row.target.startsWith("node:")) return null;
    const nodeId = Number(row.target.slice(5));
    if (!Number.isSafeInteger(nodeId)) return null;
    const onFile = db
      .prepare("SELECT id, kind, valid_from, valid_to, attributes FROM career_nodes WHERE id = ?")
      .get(nodeId) as { id: number; kind: FactRow["kind"]; valid_from: string | null; valid_to: string | null; attributes: string } | undefined;
    if (!onFile) return null;
    const node = details.row(onFile);
    const d = datesOf({
      kind: node.kind,
      validFrom: node.valid_from,
      validTo: node.valid_to,
      attributes: parseNodeAttrs(node.attributes ?? "{}"),
    });
    return formatDateSpan(d.from, d.to);
  }
  const first = unheldUndoneChange(db, holds, row.id);
  if (!first || first.do !== "fact") return null;
  return formatDateSpan(first.from ?? null, first.to ?? null);
}

interface ResolvedJob {
  jobId: number | null;
  jobName: string;
  jobKey: string;
}

function jobOfAccept(
  db: DatabaseSync,
  row: { id: number; pass_id: number; line_kind: string; target: string; state: "active" | "undone" },
  name: string | null,
  employer: string | null,
  states: ReturnType<typeof statesFor>,
  facts: FactIdentities,
  cache?: OverviewLookupCache,
): ResolvedJob {
  if (name === null) {
    return { jobId: null, jobName: NO_EMPLOYER, jobKey: `p${row.pass_id}:none` };
  }
  const visibleEmpId = (id: number): boolean => {
    if (!facts.byId.has(id)) return false;
    const st = states({ nodeId: id }).state;
    return st !== "held" && st !== "denied";
  };
  if (row.line_kind === "employer") {
    let jobId: number | null = null;
    let jobName = name;
    if (row.state !== "undone" && row.target.startsWith("node:")) {
      const id = Number(row.target.slice(5));
      if (Number.isSafeInteger(id) && visibleEmpId(id)) jobId = id;
    } else {
      const mapped = facts.employerKeys.get(careerNodeKey("employer", name));
      if (mapped?.startsWith("node:")) {
        const id = Number(mapped.slice(5));
        if (Number.isSafeInteger(id) && visibleEmpId(id)) {
          jobId = id;
          jobName = facts.byId.get(id)?.[0]?.row.name ?? name;
        }
      }
    }
    return {
      jobId,
      jobName,
      jobKey: jobId !== null ? `p${row.pass_id}:job:${jobId}` : `p${row.pass_id}:name:${careerNodeKey("employer", jobName)}`,
    };
  }
  if (!employer) {
    return { jobId: null, jobName: NO_EMPLOYER, jobKey: `p${row.pass_id}:none` };
  }
  let jobId: number | null = null;
  const wantKey = careerNodeKey("employer", employer);
  if (row.state !== "undone") {
    const empIds = employerIdsOfTarget(db, row.target, facts, cache);
    for (const id of empIds) {
      if (!visibleEmpId(id)) continue;
      const empName = facts.byId.get(id)?.[0]?.row.name;
      if (empName && careerNodeKey("employer", empName) === wantKey) {
        jobId = id;
        break;
      }
      if (jobId === null) jobId = id;
    }
  }
  if (jobId === null) {
    const mapped = facts.employerKeys.get(wantKey);
    if (mapped?.startsWith("node:")) {
      const id = Number(mapped.slice(5));
      if (Number.isSafeInteger(id) && visibleEmpId(id)) jobId = id;
    }
  }
  return {
    jobId,
    jobName: employer,
    jobKey: jobId !== null ? `p${row.pass_id}:job:${jobId}` : `p${row.pass_id}:name:${wantKey}`,
  };
}

function sourcesOfAccept(
  db: DatabaseSync,
  row: { id: number; target: string; state: "active" | "undone" },
  holds: Holds,
  evHolds: ReturnType<typeof evidenceHolds>,
  aside: ReadonlySet<number>,
  keyOf: ReturnType<typeof sourceKeyOf>,
  docNames: Map<number, string>,
  epCache: { byId: Map<number, string>; byExt: Map<string, { id: number; title: string }> },
  hidePassages = false,
): AutoLogSource[] {
  const raw: Array<{ source: string; passage: string; place: string | null; evId?: number; kind?: string }> = [];
  let hasEvidenceRows = false;
  if (row.state !== "undone" && hasTable(db, "career_evidence")) {
    const evRows = db
      .prepare("SELECT id, source, source_kind, passage, stance FROM career_evidence WHERE target = ? ORDER BY id")
      .all(row.target) as Array<{ id: number; source: string; source_kind: string; passage: string; stance: string | null }>;
    hasEvidenceRows = evRows.length > 0;
    for (const ev of evRows) {
      if (ev.stance === "denies") continue;
      const evId = Number(ev.id);
      if (aside.has(evId) || /^sosia:(?:suggestion|fact)\//.test(ev.source) || evHolds({ id: evId, source: ev.source }) !== null) continue;
      raw.push({ source: ev.source, passage: hidePassages ? "" : ev.passage, place: null, evId, kind: ev.source_kind });
    }
  }
  if (!raw.length && (row.state === "undone" || !hasEvidenceRows)) {
    const sugRows = db
      .prepare("SELECT s.from_source, s.passage, s.place, s.sources FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id = ? ORDER BY s.id")
      .all(row.id) as Array<{ from_source: string; passage: string; place: string | null; sources: string | null }>;
    for (const sug of sugRows) {
      const listed = JSON.parse(sug.sources ?? "[]") as Array<{ source: string; passage?: string; place?: string | null }>;
      if (listed.length) {
        for (const item of listed) {
          if (/^sosia:(?:suggestion|fact)\//.test(item.source) || holds(item.source) !== null) continue;
          raw.push({ source: item.source, passage: hidePassages ? "" : (item.passage ?? sug.passage), place: item.place ?? sug.place });
        }
      } else if (!/^sosia:(?:suggestion|fact)\//.test(sug.from_source) && holds(sug.from_source) === null) {
        raw.push({ source: sug.from_source, passage: hidePassages ? "" : sug.passage, place: sug.place });
      }
    }
  }
  const seen = new Set<string>();
  const out = new Map<string, AutoLogSource>();
  for (const item of raw) {
    const key = `${item.source}|${item.passage}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let link = item.source;
    let title = item.source;
    let place = item.place;
    const docMatch = DOC_LINK.exec(item.source);
    const recMatch = REC_LINK.exec(item.source);
    const epMatch = EP_LINK.exec(item.source);
    if (docMatch) {
      const docId = Number(docMatch[1]!);
      let name = docNames.get(docId);
      if (name === undefined) {
        const found = db.prepare("SELECT name FROM documents WHERE id = ?").get(docId) as { name: string } | undefined;
        name = found?.name ?? "Document";
        docNames.set(docId, name);
      }
      title = name;
      if (docMatch[2]) place = `line ${docMatch[2]}`;
    } else if (recMatch) {
      const epId = Number(recMatch[1]!);
      let epTitle = epCache.byId.get(epId);
      if (epTitle === undefined) {
        const found = db.prepare("SELECT title FROM episodes WHERE id = ?").get(epId) as { title: string | null } | undefined;
        epTitle = found?.title?.trim() || "Recording";
        epCache.byId.set(epId, epTitle);
      }
      title = epTitle;
      if (recMatch[2]) place = `turn ${recMatch[2]}`;
    } else if (epMatch) {
      const cacheKey = `${epMatch[1]}:${epMatch[2]}`;
      let ep = epCache.byExt.get(cacheKey);
      if (!ep) {
        const found = db
          .prepare("SELECT id, title FROM episodes WHERE source = ? AND external_id = ?")
          .get(epMatch[1]!, epMatch[2]!) as { id: number; title: string | null } | undefined;
        ep = found ? { id: Number(found.id), title: found.title?.trim() || "Recording" } : { id: 0, title: "Recording" };
        epCache.byExt.set(cacheKey, ep);
      }
      if (ep.id > 0) link = `sosia:recording/${ep.id}`;
      else if (item.evId) link = `sosia:evidence/${item.evId}`;
      title = ep.title;
    } else if (item.evId && !/^sosia:(fact|evidence|recording|document)\/\d+/.test(item.source)) {
      link = `sosia:evidence/${item.evId}`;
    }
    // One source, however many places of it say so.
    const source = keyOf(item.source, item.kind), first = out.get(source), here = { link, title, place, passage: item.passage };
    if (first) (first.more ??= []).push(here);
    else out.set(source, here);
  }
  return [...out.values()];
}

/**
 * Fast conservative proof that zero waiting lines can be disputed (against or blocking open question)
 * on large queues (> 500 waiting rows), avoiding a full 30k-row `waitingForAuto()` rebuild on every GET /api/auto.
 * Returns `false` only when it is mathematically guaranteed that `countDisputedWaiting` is 0; otherwise returns `true`
 * so `countDisputedWaiting` falls back to exact `waitingForAuto(db)`.
 */
function canHaveDisputedWaiting(db: DatabaseSync, holds: Holds, facts: FactIdentities): boolean {
  const ASCII_ONLY = /^[\x00-\x7f]*$/;

  // 0. Merged suggestions carrying per-source `change` payloads can switch their effective change if `from_source` is held.
  if (db.prepare("SELECT 1 FROM suggestions WHERE state = 'waiting' AND sources IS NOT NULL AND sources LIKE '%\"change\"%' LIMIT 1").get()) {
    return true;
  }

  // 1a. Any waiting denial can make `line.against` or `source_no` true.
  if (db.prepare("SELECT 1 FROM suggestions WHERE state = 'waiting' AND (what LIKE '%denies%' OR (sources IS NOT NULL AND sources LIKE '%denies%')) LIMIT 1").get()) {
    return true;
  }

  // 1b. Any refused suggestion (`state = 'no'`), including `undo.refusal.said`, can block a waiting line.
  if (db.prepare("SELECT 1 FROM suggestions WHERE state = 'no' LIMIT 1").get()) return true;

  // 1c. Any invalidated node can make `refusedAcross` (including synthesized missing ends on ties) set `against` / `farAgainst`.
  if (hasTable(db, "career_nodes") && db.prepare("SELECT 1 FROM career_nodes WHERE invalidated_at IS NOT NULL LIMIT 1").get()) {
    return true;
  }

  // 1d. Any live unheld (or owner-confirmed) filed denial that could match a waiting suggestion.
  if (hasTable(db, "career_evidence")) {
    const evDenials = db
      .prepare("SELECT id, target, source, source_kind, owner_confirmed FROM career_evidence WHERE stance = 'denies'")
      .all() as Array<{ id: number; target: string; source: string; source_kind: string; owner_confirmed: number }>;
    if (evDenials.length > 0) {
      const evHolds = evidenceHolds(db, holds);
      const aside = evidenceSetAside(db);
      let checkedTie: boolean | null = null;
      let checkedWaitingAscii: boolean | null = null;
      const waitingHasNonAsciiOrUnicodeEscape = (): boolean => {
        if (checkedWaitingAscii === null) {
          checkedWaitingAscii = Boolean(
            db
              .prepare("SELECT 1 FROM suggestions WHERE state = 'waiting' AND (what GLOB '*[^ -~]*' OR what LIKE '%\\u%') LIMIT 1")
              .get(),
          );
        }
        return checkedWaitingAscii;
      };
      for (const ev of evDenials) {
        if (Number(ev.owner_confirmed) !== 1 && (aside.has(Number(ev.id)) || evHolds({ id: Number(ev.id), source: ev.source }) !== null)) {
          continue;
        }
        if (ev.target.startsWith("edge:")) {
          if (checkedTie === null) {
            checkedTie = Boolean(db.prepare("SELECT 1 FROM suggestions WHERE state = 'waiting' AND what LIKE '%tie%' LIMIT 1").get());
          }
          if (checkedTie) return true;
          continue;
        }
        if (ev.target.startsWith("node:")) {
          const nodeId = Number(ev.target.slice(5));
          const entries = facts.byId.get(nodeId);
          const row = entries?.[0]?.row;
          if (!row || row.invalidated_at) continue;
          // Only fast-skip alias-free pure-ASCII skill nodes (no legal-suffix stripping, no role one_name merging, no employer aliases).
          if (row.kind !== "skill" || entries.length > 1 || !ASCII_ONLY.test(row.name) || waitingHasNonAsciiOrUnicodeEscape()) {
            return true;
          }
          const tokens = keyTokens(foldText(row.name)).filter((t) => t.length >= 3);
          if (!tokens.length) return true;
          tokens.sort((a, b) => b.length - a.length);
          const probe = tokens[0]!.replace(/[%_\\]/g, "\\$&");
          if (
            db
              .prepare("SELECT 1 FROM suggestions WHERE state = 'waiting' AND lower(what) LIKE ? ESCAPE '\\' LIMIT 1")
              .get(`%${probe}%`)
          ) {
            return true;
          }
          continue;
        }
        return true;
      }
    }
  }

  // 2. Any waiting certification could trigger a `version` conflict.
  if (db.prepare("SELECT 1 FROM suggestions WHERE state = 'waiting' AND what LIKE '%certification%' LIMIT 1").get()) return true;

  // 3. `which_stay` requires >= 2 active stays of the same (kind, key) on file AND a waiting tie.
  const stayCounts = new Map<string, number>();
  let hasDuplicateStay = false;
  for (const entries of facts.byId.values()) {
    const row = entries[0]?.row;
    if (!row || row.invalidated_at) continue;
    const baseKey = row.kind === "certification" ? certificateNameKey(row.name) : careerNodeKey(row.kind, row.name);
    const k = `${row.kind}|${baseKey}`;
    const nextCount = (stayCounts.get(k) ?? 0) + 1;
    stayCounts.set(k, nextCount);
    if (nextCount >= 2) {
      hasDuplicateStay = true;
      break;
    }
    if (row.kind === "role") {
      const glued = splitGluedRole(row.name);
      if (glued) {
        const gk = `role|${careerNodeKey("role", glued.title)}`;
        const gNext = (stayCounts.get(gk) ?? 0) + 1;
        stayCounts.set(gk, gNext);
        if (gNext >= 2) {
          hasDuplicateStay = true;
          break;
        }
      }
    }
  }
  if (hasDuplicateStay && db.prepare("SELECT 1 FROM suggestions WHERE state = 'waiting' AND what LIKE '%tie%' LIMIT 1").get()) {
    return true;
  }

  // 4. Collect waiting role rows once (used for both glued employer names and `one_or_two`).
  const roleRows = db
    .prepare("SELECT * FROM suggestions WHERE state = 'waiting' AND what LIKE '%role%'")
    .all() as unknown as SuggestionRow[];

  // 5. `employer_spelling` requires >= 2 distinct canonical employer keys sharing an `employerCore`.
  const coreToKeys = new Map<string, Set<string>>();
  const addEmployerKey = (label: string): boolean => {
    const canonicalKey = careerNodeKey("employer", label);
    const core = employerCore(label);
    if (!core) return false;
    let set = coreToKeys.get(core);
    if (!set) coreToKeys.set(core, (set = new Set()));
    set.add(canonicalKey);
    return set.size >= 2;
  };
  const addEmployerName = (raw: string | null | undefined): boolean => {
    if (!raw || !raw.trim()) return false;
    const norm = careerNodeKey("employer", raw);
    const resolved = facts.employerKeys.get(norm) ?? norm;
    const canonicalLabel = resolved.startsWith("node:")
      ? (facts.byId.get(Number(resolved.slice(5)))?.[0]?.row.name ?? raw)
      : raw;
    return addEmployerKey(canonicalLabel);
  };
  // Register each active employer node directly by its own name (matching `findEmployerSpellingClusters` keying by `node:<id>`),
  // so two active employer nodes where one aliases the other are never collapsed.
  for (const entries of facts.byId.values()) {
    const row = entries[0]?.row;
    if (row && !row.invalidated_at && row.kind === "employer" && addEmployerKey(row.name)) return true;
  }
  const empSqlRows = db
    .prepare(
      `SELECT DISTINCT
         CASE
           WHEN json_extract(what, '$.kind') = 'employer' THEN json_extract(what, '$.name')
           WHEN json_extract(what, '$.do') = 'tie' AND json_extract(what, '$.to.kind') = 'employer' THEN json_extract(what, '$.to.name')
           ELSE json_extract(what, '$.employer')
         END AS emp1,
         CASE
           WHEN json_extract(what, '$.do') = 'tie' THEN json_extract(what, '$.to.employer')
           ELSE NULL
         END AS emp2
       FROM suggestions
       WHERE state = 'waiting'`,
    )
    .all() as Array<{ emp1: string | null; emp2: string | null }>;
  for (const r of empSqlRows) {
    if (addEmployerName(r.emp1) || addEmployerName(r.emp2)) return true;
  }

  // 6. `one_or_two` is only possible if `mergeRoleStays` can unite >= 2 distinct role titles at an employer.
  //    In `mergeRoleStays`, two role lines CANNOT unite if their claims satisfy `"promotion"`.
  //    Be strictly conservative:
  //    - If any employer-less filed role or any glued-title ("... at ...") waiting/filed role exists, return `true`.
  //    - Key waiting claims by exact `(title.trim().toLowerCase(), from, to)`; if any title at an employer has >1
  //      distinct exact `(title.trim().toLowerCase(), from, to)` or >1 filed node, return `true`.
  //    - For every pair of distinct titles at an employer, require EVERY claim pair to satisfy `"promotion"`, else return `true`.
  if (roleRows.length > 0) {
    const sourceKey = sourceKeyOf(db);
    const evHolds = evidenceHolds(db, holds);
    const aside = evidenceSetAside(db);
    const waitingByEmpAndTitle = new Map<string, Map<string, Map<string, TitleClaimTuple>>>();
    const filedByEmpAndTitle = new Map<string, Map<string, TitleClaimTuple[]>>();
    const empKeyOf = (empName: string): string => {
      const k = careerNodeKey("employer", empName);
      return facts.employerKeys.get(k) ?? k;
    };
    const addWaitingRoleClaim = (empKey: string, title: string, source: string, from: string | null, to: string | null) => {
      let byTitle = waitingByEmpAndTitle.get(empKey);
      if (!byTitle) waitingByEmpAndTitle.set(empKey, (byTitle = new Map()));
      const titleKey = careerNodeKey("role", title);
      let exactMap = byTitle.get(titleKey);
      if (!exactMap) byTitle.set(titleKey, (exactMap = new Map()));
      const exactKey = `${title.trim().toLowerCase()}|${from ?? ""}|${to ?? ""}`;
      let tuple = exactMap.get(exactKey);
      if (!tuple) {
        tuple = {
          title,
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
          sources: new Set(),
        };
        exactMap.set(exactKey, tuple);
      }
      tuple.sources.add(source);
    };
    for (const row of roleRows) {
      const free = saidFreely(row, holds);
      if (!free || free.change.do !== "fact" || free.change.kind !== "role") continue;
      const norm = normalizedDates(free.change);
      if (norm.do !== "fact") continue;
      if (splitGluedRole(norm.name)) return true;
      const empKey = norm.employer ? empKeyOf(norm.employer) : "";
      for (const s of free.sources) {
        addWaitingRoleClaim(empKey, norm.name, sourceKey(s.source), norm.from ?? null, norm.to ?? null);
      }
    }
    const evStmt = hasTable(db, "career_evidence")
      ? db.prepare("SELECT id, source, source_kind, stance FROM career_evidence WHERE target = ? ORDER BY id")
      : null;
    for (const entries of facts.byId.values()) {
      const first = entries[0];
      if (!first || first.row.invalidated_at || first.row.kind !== "role") continue;
      if (!first.identity.employer || splitGluedRole(first.row.name)) return true;
      const empKey = first.identity.employer;
      if (!waitingByEmpAndTitle.has(empKey)) continue;
      const title = first.row.name;
      const d = datesOf({
        kind: first.row.kind,
        validFrom: first.row.valid_from,
        validTo: first.row.valid_to,
        attributes: parseNodeAttrs(first.row.attributes),
      });
      // Match `claimTuplesOfRoleLine`: each filed role node stands separately and contributes only its first unheld affirming source (or `node:<id>`).
      let firstSource: string | null = null;
      if (evStmt) {
        const evRows = evStmt.all(`node:${first.row.id}`) as Array<{ id: number; source: string; source_kind: string; stance: string | null }>;
        for (const ev of evRows) {
          if (ev.stance === "denies" || aside.has(Number(ev.id)) || /^sosia:(?:suggestion|fact)\//.test(ev.source) || evHolds({ id: Number(ev.id), source: ev.source }) !== null) {
            continue;
          }
          firstSource = sourceKey(ev.source, ev.source_kind);
          break;
        }
      }
      const titleKey = careerNodeKey("role", title);
      let byTitle = filedByEmpAndTitle.get(empKey);
      if (!byTitle) filedByEmpAndTitle.set(empKey, (byTitle = new Map()));
      let list = byTitle.get(titleKey);
      if (!list) byTitle.set(titleKey, (list = []));
      list.push({
        title,
        ...(d.from ? { from: d.from } : {}),
        ...(d.to ? { to: d.to } : {}),
        sources: new Set([firstSource ?? `node:${first.row.id}`]),
      });
    }
    for (const [empKey, waitingByTitle] of waitingByEmpAndTitle) {
      const filedByTitle = filedByEmpAndTitle.get(empKey);
      const allTitleKeys = new Set<string>([...waitingByTitle.keys(), ...(filedByTitle?.keys() ?? [])]);
      if (allTitleKeys.size < 2) continue;
      for (const tk of allTitleKeys) {
        if ((waitingByTitle.get(tk)?.size ?? 0) > 1 || (filedByTitle?.get(tk)?.length ?? 0) > 1) {
          return true;
        }
      }
      const titleGroups = [...allTitleKeys].map((tk) => [
        ...(waitingByTitle.get(tk)?.values() ?? []),
        ...(filedByTitle?.get(tk) ?? []),
      ]);
      for (let i = 0; i < titleGroups.length; i++) {
        for (let j = i + 1; j < titleGroups.length; j++) {
          for (const ca of titleGroups[i]!) {
            for (const cb of titleGroups[j]!) {
              if (!pairHasTitleRelation(ca, cb, "promotion")) return true;
            }
          }
        }
      }
    }
  }

  return false;
}

function countDisputedWaiting(db: DatabaseSync, holds: Holds, facts?: FactIdentities): number {
  if (!hasTable(db, "suggestions")) return 0;
  const waitingCount = Number(
    (db.prepare("SELECT count(*) AS n FROM suggestions WHERE state = 'waiting'").get() as { n: number } | undefined)?.n ?? 0,
  );
  if (waitingCount === 0) return 0;
  if (waitingCount > 500 && !canHaveDisputedWaiting(db, holds, facts ?? factIdentities(db))) {
    return 0;
  }
  const waiting = runAll(waitingForAuto(db));
  let count = 0;
  for (const line of waiting) {
    if (line.candidate === "tie") {
      if (line.tieItems.some((it) => it.said.some((one) => holds(one.source) !== null))) continue;
      if (line.against || line.farAgainst || hasBlockingQuestion(line.openQuestions) || hasBlockingQuestion(line.farOpenQuestions)) {
        count++;
      }
    } else {
      if (line.items.some((it) => it.said.some((one) => holds(one.source) !== null))) continue;
      if (line.against || hasBlockingQuestion(line.openQuestions)) {
        count++;
      }
    }
  }
  return count;
}

export interface AutoOverviewOptions {
  before?: number;
  limit?: number;
  pass?: number;
  job?: string;
  kind?: string;
  passesLimit?: number;
  open?: boolean;
}

interface RawAcceptRow {
  id: number;
  pass_id: number;
  line_kind: string;
  state: "active" | "undone";
  target: string;
  sources_count: number;
  open_dates: string;
  accepted_at: string;
}

/** The switch and the log, grouped by pass and job, newest first, a page of 50 lines at a time. */
export function autoOverview(db: DatabaseSync, opts: AutoOverviewOptions = {}): AutoLog {
  const limit = Math.min(50, Math.max(1, opts.limit ?? 50));
  const passesLimit = Math.min(200, Math.max(1, opts.passesLimit ?? 50));
  const settings = autoSettings(db, opts);
  const open = isOpen(opts.open);
  const holds = sourceHolds(db);
  const rawOffSince = open && !settings.enabled ? getMeta(db, "auto_off_since") : null;
  const offSince = rawOffSince && rawOffSince.trim() ? rawOffSince.trim() : null;
  const notice = autoNotice(db, opts);

  if (!hasTable(db, "auto_passes") || !hasTable(db, "auto_accepts")) {
    const disputedCount = countDisputedWaiting(db, holds);
    return {
      ...settings,
      open,
      passes: [],
      lines: [],
      next: null,
      disputedCount,
      totalLines: 0,
      totalInUse: 0,
      totalPasses: 0,
      offSince,
      notice,
    };
  }

  const totals = db
    .prepare(
      `SELECT
         (SELECT count(*) FROM auto_accepts) AS totalLines,
         (SELECT count(*) FROM auto_accepts WHERE state = 'active') AS totalInUse,
         (SELECT count(*) FROM auto_passes p WHERE EXISTS (SELECT 1 FROM auto_accepts a WHERE a.pass_id = p.id)) AS totalPasses`,
    )
    .get() as { totalLines: number; totalInUse: number; totalPasses: number };

  const rawPasses = db
    .prepare(
      `SELECT id, started_at AS startedAt, finished_at AS finishedAt, level, rule_version AS ruleVersion, accepted_count AS accepted, status,
      (SELECT count(*) FROM auto_accepts a WHERE a.pass_id = p.id AND a.state = 'active') AS inUse
      FROM auto_passes p
      WHERE EXISTS (SELECT 1 FROM auto_accepts a WHERE a.pass_id = p.id)
      ORDER BY id DESC LIMIT ?`,
    )
    .all(passesLimit) as Array<Omit<AutoLogPass, "jobs">>;

  if (!rawPasses.length) {
    const disputedCount = countDisputedWaiting(db, holds);
    return {
      ...settings,
      open,
      passes: [],
      lines: [],
      next: null,
      disputedCount,
      totalLines: Number(totals.totalLines),
      totalInUse: Number(totals.totalInUse),
      totalPasses: Number(totals.totalPasses),
      offSince,
      notice,
    };
  }

  const states = statesFor(db, holds);
  const facts = factIdentities(db);
  const disputedCount = countDisputedWaiting(db, holds, facts);

  // Build per-pass job summaries from lightweight rows (no passages or evidence bodies loaded).
  const passIds = rawPasses.map((p) => Number(p.id));
  const passAccepts = db
    .prepare(
      `SELECT id, pass_id, line_kind, state, target, sources_count
       FROM auto_accepts
       WHERE pass_id IN (SELECT value FROM json_each(?))
       ORDER BY id DESC`,
    )
    .all(JSON.stringify(passIds)) as Array<Pick<RawAcceptRow, "id" | "pass_id" | "line_kind" | "state" | "target" | "sources_count">>;

  // Batch-load referenced career_edges and active employer-link edges so resolving 1,000 accepts stays O(1) queries.
  const edges = new Map<number, { from_id: number; to_id: number; from_name: string; to_name: string }>();
  const empEdgesByFrom = new Map<number, number[]>();
  if (hasTable(db, "career_edges") && hasTable(db, "career_nodes")) {
    const edgeIds = [
      ...new Set(
        passAccepts
          .filter((r) => r.state !== "undone" && r.target.startsWith("edge:"))
          .map((r) => Number(r.target.slice(5)))
          .filter(Number.isSafeInteger),
      ),
    ];
    if (edgeIds.length) {
      for (const e of db
        .prepare(
          `SELECT e.id, e.from_id, e.to_id, f.name AS from_name, t.name AS to_name
           FROM career_edges e
           JOIN career_nodes f ON f.id = e.from_id
           JOIN career_nodes t ON t.id = e.to_id
           WHERE e.id IN (SELECT value FROM json_each(?))`,
        )
        .all(JSON.stringify(edgeIds)) as Array<{ id: number; from_id: number; to_id: number; from_name: string; to_name: string }>) {
        edges.set(Number(e.id), {
          from_id: Number(e.from_id),
          to_id: Number(e.to_id),
          from_name: e.from_name,
          to_name: e.to_name,
        });
      }
    }
    for (const e of db
      .prepare(
        `SELECT e.from_id, e.to_id
         FROM career_edges e
         JOIN career_nodes n ON n.id = e.to_id
         WHERE e.relation IN ('role_at', 'part_of', 'client_of') AND n.kind = 'employer' AND e.invalidated_at IS NULL`,
      )
      .all() as Array<{ from_id: number; to_id: number }>) {
      const fromId = Number(e.from_id);
      let list = empEdgesByFrom.get(fromId);
      if (!list) empEdgesByFrom.set(fromId, (list = []));
      list.push(Number(e.to_id));
    }
  }
  const cache: OverviewLookupCache = { facts, edges, empEdgesByFrom };
  const details = factsShown(db, { evHolds: evidenceHolds(db, holds) });

  const jobsByPass = new Map<number, Map<string, AutoLogJob>>();
  const resolvedCache = new Map<number, { name: string | null; employer: string | null; employerHeld: boolean; job: ResolvedJob }>();
  const resolveRow = (row: Pick<RawAcceptRow, "id" | "pass_id" | "line_kind" | "state" | "target">) => {
    let cached = resolvedCache.get(row.id);
    if (!cached) {
      const name = nameOfAccept(db, row, { holds, states, cache });
      const empRes = name === null ? { employer: null, employerHeld: false } : employerOfAccept(db, row, holds, states, facts, details, cache);
      const job = jobOfAccept(db, row, name, empRes.employer, states, facts, cache);
      cached = { name, employer: empRes.employer, employerHeld: empRes.employerHeld, job };
      resolvedCache.set(row.id, cached);
    }
    return cached;
  };

  for (const row of passAccepts) {
    const passId = Number(row.pass_id);
    const { job } = resolveRow(row);
    let jobMap = jobsByPass.get(passId);
    if (!jobMap) jobsByPass.set(passId, (jobMap = new Map()));
    const existing = jobMap.get(job.jobKey);
    const srcCount = Math.max(1, Number(row.sources_count) || 1);
    if (existing) {
      existing.count += 1;
      if (row.state === "active") existing.inUse += 1;
      if (srcCount < existing.minSources) existing.minSources = srcCount;
    } else {
      jobMap.set(job.jobKey, {
        key: job.jobKey,
        pass: passId,
        jobId: job.jobId,
        name: job.jobName,
        count: 1,
        inUse: row.state === "active" ? 1 : 0,
        minSources: srcCount,
      });
    }
  }

  const passes: AutoLogPass[] = rawPasses.map((p) => {
    const passId = Number(p.id);
    const jobs = [...(jobsByPass.get(passId)?.values() ?? [])].sort((a, b) => {
      if (a.name === NO_EMPLOYER && b.name !== NO_EMPLOYER) return 1;
      if (b.name === NO_EMPLOYER && a.name !== NO_EMPLOYER) return -1;
      return b.count - a.count || a.name.localeCompare(b.name);
    });
    return {
      ...p,
      id: passId,
      accepted: Number(p.accepted),
      inUse: Number(p.inUse),
      jobs,
    };
  });

  // Paginated line selection (at most 50 lines per page).
  const clauses = ["id < ?"];
  const args: Array<string | number> = [opts.before ?? Number.MAX_SAFE_INTEGER];
  if (opts.pass !== undefined) {
    clauses.push("pass_id = ?");
    args.push(opts.pass);
  }
  if (opts.kind !== undefined && opts.kind !== "all") {
    clauses.push("line_kind = ?");
    args.push(opts.kind);
  }

  let pageRows: RawAcceptRow[];
  let hasMore = false;
  if (opts.job !== undefined) {
    const stmt = db.prepare(
      `SELECT id, pass_id, line_kind, state, target, sources_count, open_dates, accepted_at
       FROM auto_accepts WHERE ${clauses.join(" AND ")} ORDER BY id DESC`,
    );
    const collected: RawAcceptRow[] = [];
    for (const raw of stmt.iterate(...args) as IterableIterator<RawAcceptRow>) {
      const { job } = resolveRow(raw);
      if (job.jobKey !== opts.job) continue;
      if (collected.length < limit) {
        collected.push(raw);
      } else {
        hasMore = true;
        break;
      }
    }
    pageRows = collected;
  } else {
    const rows = db
      .prepare(
        `SELECT id, pass_id, line_kind, state, target, sources_count, open_dates, accepted_at
         FROM auto_accepts WHERE ${clauses.join(" AND ")} ORDER BY id DESC LIMIT ?`,
      )
      .all(...args, limit + 1) as unknown as RawAcceptRow[];
    hasMore = rows.length > limit;
    pageRows = rows.slice(0, limit);
  }

  // Enrich only the <= 50 lines on this page with press, oneSourceNow, dates, and unheld sources.
  const undoneIds = pageRows.filter((r) => r.state === "undone").map((r) => Number(r.id));
  const pressByAccept = new Map<number, string>();
  if (undoneIds.length && hasTable(db, "undone")) {
    const pressRows = db
      .prepare(
        `SELECT l.accept_id AS id, u.press
         FROM auto_accept_suggestions l
         JOIN undone u ON u.suggestion_id = l.suggestion_id
         WHERE l.accept_id IN (SELECT value FROM json_each(?))
         ORDER BY u.undone_at DESC`,
      )
      .all(JSON.stringify(undoneIds)) as Array<{ id: number; press: string }>;
    for (const pr of pressRows) {
      const id = Number(pr.id);
      if (!pressByAccept.has(id) && pr.press) pressByAccept.set(id, pr.press);
    }
  }

  const hasActiveOnPage = pageRows.some((r) => r.state === "active");
  const oneSourceIds = hasActiveOnPage ? new Set<number>(onOneSource(db)) : new Set<number>();
  const evHolds = evidenceHolds(db, holds);
  const aside = evidenceSetAside(db);
  const docNames = new Map<number, string>();
  const epCache = { byId: new Map<number, string>(), byExt: new Map<string, { id: number; title: string }>() };

  const keyOf = sourceKeyOf(db);
  const ratingOf = hasTable(db, "auto_ratings") ? db.prepare("SELECT rating FROM auto_ratings WHERE accept_id = ?") : null;
  const lines: AutoLogLine[] = pageRows.map((row) => {
    const { name, employer, employerHeld, job } = resolveRow(row);
    const link =
      row.state !== "active"
        ? null
        : row.target.startsWith("node:")
          ? `sosia:fact/${factOf(row)}`
          : row.target.startsWith("edge:")
            ? `sosia:edge/${edgeOf(row)}`
            : null;
    const sourcesList = name === null ? [] : sourcesOfAccept(db, row, holds, evHolds, aside, keyOf, docNames, epCache, employerHeld);
    const when = name === null ? null : whenOfAccept(db, row, holds, details);
    const rating = name === null ? null : ((ratingOf?.get(row.id) as { rating: AutoRating } | undefined)?.rating ?? null);
    const yes = name !== null && row.state === "active" && states(row.target.startsWith("edge:") ? { edgeId: edgeOf(row) } : { nodeId: factOf(row) }).state === "yes";
    return {
      id: Number(row.id),
      pass: Number(row.pass_id),
      kind: row.line_kind,
      state: row.state,
      link,
      name,
      employer,
      sources: (row.state === "active" && sourcesList.length) || Number(row.sources_count),
      openDates: JSON.parse(row.open_dates) as string[],
      at: row.accepted_at,
      press: row.state === "undone" ? (pressByAccept.get(Number(row.id)) ?? null) : null,
      oneSourceNow: row.state === "active" && oneSourceIds.has(Number(row.id)),
      when,
      jobId: job.jobId,
      jobKey: job.jobKey,
      sourcesList,
      rating,
      yes,
      yesWent: rating === "right" && !yes && !hasRatedYes(db, row.id),
      kept: rating === "wrong" && row.state === "active" ? goesWith(db, db.prepare(`${LOGGED} WHERE id = ?`).get(row.id) as unknown as Logged, { holds, states, cache }).keeps : null,
    };
  });

  return {
    ...settings,
    open,
    passes,
    lines,
    next: hasMore && lines.length ? lines.at(-1)!.id : null,
    disputedCount,
    totalLines: Number(totals.totalLines),
    totalInUse: Number(totals.totalInUse),
    totalPasses: Number(totals.totalPasses),
    offSince,
    notice,
  };
}

/** The switch and the log, newest first, a page of lines at a time. */
export function autoLog(db: DatabaseSync, opts: AutoOverviewOptions = {}): AutoLog {
  return autoOverview(db, opts);
}

// ---- judging what was taken in (rt-86) ----

interface JudgedAccept { id: number; pass_id: number; line_kind: string; state: "active" | "undone"; target: string; made: number; rating: AutoRating | null }
const JUDGED = "SELECT a.id, a.pass_id, a.line_kind, a.state, a.target, a.made, r.rating FROM auto_accepts a LEFT JOIN auto_ratings r ON r.accept_id = a.id";

/** The last judgement in each twin. Two quick presses are two answers, one after the other. */
const judging = new Map<string, Promise<unknown>>();
function inTurn<T>(home: string, work: () => Promise<T>): Promise<T> {
  const twin = resolveTwin(home);
  const mine = (judging.get(twin) ?? Promise.resolve()).then(work, work);
  const settled = mine.catch(() => undefined).finally(() => { if (judging.get(twin) === settled) judging.delete(twin); });
  judging.set(twin, settled);
  return mine;
}

function judgedAccept(db: DatabaseSync, id: number): JudgedAccept {
  const row = hasTable(db, "auto_ratings") ? (db.prepare(`${JUDGED} WHERE a.id = ?`).get(id) as unknown as JudgedAccept | undefined) : undefined;
  if (!row) throw new DecisionError("not_found", "That line is not in the log");
  return row;
}

function writeRating(db: DatabaseSync, id: number, rating: AutoRating, reason: AutoReason | null, now: string): void {
  db.prepare(
    `INSERT INTO auto_ratings (accept_id, rating, reason, rated_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (accept_id) DO UPDATE SET rating = excluded.rating, reason = excluded.reason, updated_at = excluded.updated_at`,
  ).run(id, rating, reason, now, now);
}
const dropRating = (db: DatabaseSync, id: number): void => { db.prepare("DELETE FROM auto_ratings WHERE accept_id = ?").run(id); };

/** The yes that "right" gave, kept in the undo of each suggestion of the line, so that one of them forgotten loses nothing. */
function ratedYesOf(db: DatabaseSync, accept: number): RatedYes | null {
  for (const id of suggestionsOf(db, accept)) {
    const { undo } = db.prepare("SELECT undo FROM suggestions WHERE id = ?").get(id) as { undo: string | null };
    const right = undo ? (JSON.parse(undo) as { right?: RatedYes }).right : undefined;
    if (right) return right;
  }
  return null;
}
function keepRatedYes(db: DatabaseSync, accept: number, right: RatedYes | null): void {
  for (const id of suggestionsOf(db, accept)) {
    const { undo } = db.prepare("SELECT undo FROM suggestions WHERE id = ?").get(id) as { undo: string | null };
    if (!undo) continue;
    const { right: _, ...rest } = JSON.parse(undo) as Record<string, unknown>;
    db.prepare("UPDATE suggestions SET undo = ? WHERE id = ?").run(JSON.stringify(right ? { ...rest, right } : rest), id);
  }
}

/** Takes back the yes that this line's "right" gave. Any other yes to the fact stays. */
function dropRatedYes(db: DatabaseSync, accept: number): void {
  const right = ratedYesOf(db, accept);
  if (!right) return;
  takeBackRatedYesIn(db, right);
  keepRatedYes(db, accept, null);
}

/** Whether the yes of this line's "right" is still on file. A forgotten paper can take it away. */
function hasRatedYes(db: DatabaseSync, accept: number): boolean {
  const right = ratedYesOf(db, accept);
  return right !== null && Boolean(db.prepare("SELECT 1 FROM career_evidence WHERE id = ? AND source_kind = 'owner'").get(right.evidence));
}

/** What tells whether a line may be named, read once. */
interface NameContext { holds: Holds; states: ReturnType<typeof statesFor>; cache?: OverviewLookupCache }
const nameContext = (db: DatabaseSync): NameContext => { const holds = sourceHolds(db); return { holds, states: statesFor(db, holds) }; };

const UNDER: Record<string, string> = {
  "confirmed by the owner": "something under it is confirmed by the owner",
  "edited by the owner": "something under it is edited by the owner",
  "joined with another fact; undo the join first": "something under it is joined with another fact; undo the join first",
  "you said no to it since": "you said no to something under it since",
  "its employer is joined with another; undo the join first": "something under it is joined with another fact; undo the join first",
};
const ELSE_RESTS = "something else on file rests on it";

/**
 * What goes with a line that is judged wrong: what passes put under a fact they made, and that rests only on it. Its
 * ties, and for an employer its jobs and projects with theirs. `order`: the lines as they are undone. `under`: how many
 * things that is. `keeps`: why it all has to stay, because the owner said yes to one of them or changed it. What is held
 * goes along and is in neither: not in the count, and as a reason it is only "something else".
 */
function goesWith(db: DatabaseSync, row: Logged, ctx: NameContext): { order: number[]; under: number; keeps: string | null } {
  const on = db.prepare(`${LOGGED} WHERE target = ? AND state = 'active' ORDER BY id`);
  const linesOn = (target: string): Logged[] => on.all(target) as unknown as Logged[];
  const whyStays = (lines: readonly Logged[], skipEdges?: ReadonlySet<number>): string | null => {
    const made = lines.some((line) => line.made), added = lines.flatMap((line) => idsIn(line.added)), { target } = lines[0]!;
    const suggestionRows = db.prepare("SELECT id, undo FROM suggestions WHERE id IN (SELECT value FROM json_each(?))").all(JSON.stringify(lines.flatMap((line) => suggestionsOf(db, line.id)))) as Array<Pick<SuggestionRow, "id" | "undo">>;
    return workedOnSince(db, target.startsWith("edge:") ? { edge: edgeOf(lines[0]!), made, added } : { fact: factOf(lines[0]!), made, added }, {
      suggestionRows, allowAutoEdges: true, acceptIds: lines.map((line) => line.id), ...(skipEdges ? { skipEdges } : {}),
    });
  };
  if (!row.made || row.target.startsWith("edge:")) return { order: [row.id], under: 0, keeps: whyStays(row.made ? linesOn(row.target) : [row]) };

  const edgesOf = db.prepare("SELECT id, from_id, to_id, relation, confirmation_state, invalidated_at FROM career_edges WHERE from_id = ? OR to_id = ? ORDER BY id");
  const nodeState = db.prepare("SELECT confirmation_state AS state, invalidated_at AS gone FROM career_nodes WHERE id = ?");
  const seen = new Set<string>([row.target]), ties: number[] = [], facts: number[] = [], reasons: string[] = [];
  let under = 0;
  const shown = (line: Logged): boolean => nameOfAccept(db, { id: line.id, target: line.target, state: "active" }, ctx) !== null;
  /** What goes along, or has to stay, as the owner may see it. */
  const note = (lines: readonly Logged[], why: string | null): void => {
    const show = shown(lines[0]!);
    if (show) under += 1;
    if (why) reasons.push(show ? why : ELSE_RESTS);
  };
  /** The links of a fact whose far side is looked at on its own. */
  const look = (fact: number): Set<number> => {
    const looked = new Set<number>();
    for (const edge of edgesOf.all(fact, fact) as unknown as EdgeOnFile[]) {
      const tied = linesOn(`edge:${edge.id}`);
      if (tied.length) {
        looked.add(Number(edge.id));
        if (seen.has(tied[0]!.target)) continue;
        seen.add(tied[0]!.target);
        ties.push(...tied.map((line) => line.id));
        note(tied, whyStays(tied));
        continue;
      }
      if (Number(edge.to_id) !== fact || (edge.relation !== "role_at" && edge.relation !== "part_of")) continue;
      looked.add(Number(edge.id));
      const job = linesOn(`node:${edge.from_id}`);
      if (job.length && isAutoEmployerEdge(db, edge)) {
        if (seen.has(job[0]!.target)) continue;
        seen.add(job[0]!.target);
        facts.push(...job.map((line) => line.id));
        note(job, whyStays(job, job.some((line) => line.made) ? look(Number(edge.from_id)) : undefined));
        continue;
      }
      const from = nodeState.get(edge.from_id) as { state: string; gone: string | null };
      reasons.push(ctx.states({ nodeId: Number(edge.from_id) }).state === "held" ? ELSE_RESTS : edge.confirmation_state === "owner_confirmed" || from.state === "owner_confirmed" ? "confirmed by the owner" : edge.invalidated_at || from.gone ? "you said no to it since" : ELSE_RESTS);
    }
    return looked;
  };
  const own = whyStays(linesOn(row.target), look(factOf(row)));
  const why = [...Object.keys(UNDER), ...reasons].find((one) => one && reasons.includes(one));
  return { order: [...ties, ...facts, row.id], under, keeps: own ?? (why === undefined ? null : UNDER[why] ?? ELSE_RESTS) };
}

/** Whether any paper this line rests on is held, or what it is about may not be named. */
function heldAccept(db: DatabaseSync, row: Pick<JudgedAccept, "id" | "target" | "state">, ctx: NameContext): boolean {
  return hasAnyHeldSuggestion(db, ctx.holds, new Set(suggestionsOf(db, row.id))) || nameOfAccept(db, row, ctx) === null;
}

/** What "wrong" said no to, kept with the rating that did. */
interface WrongUndo extends AsWas {
  rated: number;
  /** The lines that went, this one too. */
  lines: readonly number[];
}
const refusedBy = (db: DatabaseSync, id: number) =>
  db.prepare("SELECT id, state, decided_at, undo, accepted_by FROM suggestions WHERE state = 'no' AND json_extract(undo, '$.rated') = ? ORDER BY id").all(id) as Array<Record<string, string | number | null>>;

/** Throws unless the line can be judged now. */
function judgeable(db: DatabaseSync, row: JudgedAccept, state: "active" | "undone" = "active"): void {
  if (row.state !== state) throw new DecisionError("not_in_use", "It is no longer in use");
  const holds = sourceHolds(db);
  if (heldAccept(db, row, { holds, states: statesFor(db, holds) })) throw new DecisionError("not_in_use", "A paper of it is held, so it cannot be judged now");
}

/**
 * What the owner says of one line. Right is their yes to it. Wrong takes it out with what came in under it, and says no
 * to it in the same write, so it does not come back; once the owner said yes to any of that or changed it, all of it
 * stays (`kept`). Not sure changes nothing else. Saying something else takes the first answer back first.
 */
export function rateAuto(
  home: string,
  input: { id: number; rating: AutoRating; reason?: AutoReason },
  opts: { now?: string; open?: boolean } = {},
): Promise<AutoRated> {
  const { id, rating, reason = null } = input;
  return inTurn(home, async () => {
    if (reason !== null && rating !== "wrong") throw new DecisionError("decided", "Only a wrong line takes a reason");
    const now = opts.now ?? new Date().toISOString();
    const before = reading(home, (db) => {
      const row = judgedAccept(db, id);
      const out = row.state === "undone" && row.rating === "wrong";
      // Only what the rating took out can come back by another one. It is looked at first, so a refusal leaves the old rating.
      if (out && rating !== "wrong") judgeable(db, row, refusedBy(db, id).length ? "undone" : "active");
      return { row, out };
    });
    if (before.out && rating === "wrong") {
      await writeWhenFree(home, (db) => writeRating(db, id, "wrong", reason, now));
      return { rating };
    }
    if (rating !== "wrong") {
      // In one write with what comes back for it: a refusal leaves the old answer and all it did.
      const answer = () => writeWhenFree(home, (db) => {
        if (before.out) takeBackWrongIn(db, before.row, now);
        const row = judgedAccept(db, id);
        judgeable(db, row);
        if (rating === "not_sure") dropRatedYes(db, id);
        else if (!hasRatedYes(db, id)) {
          const lead = db.prepare("SELECT id, what FROM suggestions WHERE id = ?").get(suggestionsOf(db, id)[0]!) as Pick<SuggestionRow, "id" | "what">;
          keepRatedYes(db, id, sayYesByRatingIn(db, row.target, id, lead, now));
        }
        writeRating(db, id, rating, null, now);
      });
      await (before.out ? alone(home, answer) : answer());
      return { rating };
    }
    return alone(home, async () => {
      closeStoppedPasses(home, { now });
      return writeWhenFree(home, (db) => judgeWrongIn(db, id, reason, now));
    });
  });
}

/** How these lines stand now, for an undo that puts all of it back. */
function howItStands(db: DatabaseSync, lines: readonly number[]): AsWas {
  const among = JSON.stringify(lines);
  const undated: Record<string, Array<"from" | "to">> = {}, ends: Record<string, [number, number]> = {}, lent: Record<string, number[]> = {};
  for (const one of db.prepare("SELECT a.id, n.valid_from, n.valid_to FROM auto_accepts a JOIN career_nodes n ON a.target = 'node:' || n.id WHERE a.made = 1 AND a.id IN (SELECT value FROM json_each(?))").all(among) as Array<{ id: number; valid_from: string | null; valid_to: string | null }>) {
    const open = [...(one.valid_from ? [] : ["from" as const]), ...(one.valid_to ? [] : ["to" as const])];
    if (open.length) undated[one.id] = open;
  }
  const employers = (db.prepare("SELECT DISTINCT json_extract(s.undo, '$.madeEmployer.id') AS id FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id IN (SELECT value FROM json_each(?)) AND json_extract(s.undo, '$.madeEmployer.id') IS NOT NULL").all(among) as Array<{ id: number }>).map((one) => Number(one.id));
  const alone = (db.prepare(
    `SELECT a.id FROM auto_accepts a JOIN career_nodes n ON a.target = 'node:' || n.id
     WHERE a.id IN (SELECT value FROM json_each(?)) AND n.kind <> 'employer'
       AND NOT EXISTS (SELECT 1 FROM career_edges e WHERE e.from_id = n.id AND e.relation IN ('role_at', 'part_of') AND e.invalidated_at IS NULL)`,
  ).all(among) as Array<{ id: number }>).map((one) => Number(one.id));
  const loaned = db.prepare("SELECT source, passage FROM career_evidence WHERE target = ? AND id IN (SELECT value FROM json_each(?))");
  const tiesWaiting = db.prepare("SELECT * FROM suggestions WHERE state = 'waiting' AND json_extract(what, '$.do') = 'tie' ORDER BY id");
  for (const tie of db.prepare("SELECT a.id, a.target, a.added, e.from_id, e.to_id FROM auto_accepts a JOIN career_edges e ON a.target = 'edge:' || e.id WHERE a.id IN (SELECT value FROM json_each(?))").all(among) as Array<{ id: number; target: string; added: string; from_id: number; to_id: number }>) {
    ends[tie.id] = [Number(tie.from_id), Number(tie.to_id)];
    const words = (rows: readonly SuggestionRow[]): Set<string> => new Set(rows.flatMap((row) => sourcesOf(row).map((one) => `${one.source}\n${one.passage.trim()}`)));
    const own = words(db.prepare("SELECT s.* FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id = ?").all(tie.id) as unknown as SuggestionRow[]);
    const others = new Set((loaned.all(tie.target, tie.added) as Array<{ source: string; passage: string }>).map((one) => `${one.source}\n${one.passage}`).filter((one) => !own.has(one)));
    if (others.size) lent[tie.id] = (tiesWaiting.all() as unknown as SuggestionRow[]).filter((row) => [...words([row])].some((one) => others.has(one))).map((row) => Number(row.id));
  }
  const top = Number((db.prepare("SELECT max(id) AS id FROM career_nodes").get() as { id: number | null }).id ?? 0);
  return { top, undated, employers, alone, ends, lent };
}

/** "Wrong", inside a write that is running: all of it or nothing. */
function judgeWrongIn(db: DatabaseSync, id: number, reason: AutoReason | null, now: string): AutoRated {
  refuseWhilePassRuns(db);
  const row = judgedAccept(db, id);
  judgeable(db, row);
  dropRatedYes(db, id);
  const line = db.prepare(`${LOGGED} WHERE id = ?`).get(id) as unknown as Logged;
  const ctx = nameContext(db), { order, under, keeps } = goesWith(db, line, ctx);
  writeRating(db, id, "wrong", reason, now);
  if (keeps !== null) return { rating: "wrong", kept: keeps };

  // A pass that added papers to the fact since is a line of its own on it.
  const lines = [...new Set([...order, ...(row.made ? (db.prepare("SELECT id FROM auto_accepts WHERE target = ? AND state = 'active'").all(row.target) as Array<{ id: number }>).map((one) => Number(one.id)) : [])])];
  // Only what can have a card is told: a line with a held paper has none, also where its fact may be named.
  const loud = new Set(lines.filter((one) => !heldAccept(db, db.prepare("SELECT id, target, state FROM auto_accepts WHERE id = ?").get(one) as Pick<JudgedAccept, "id" | "target" | "state">, ctx)));
  const was = howItStands(db, lines);
  const token = newPressToken(), step = undoStep(db, { hasUndone: hasTable(db, "undone"), sugsByAccept: new Map(), suggestionRows: new Map() }, `${token}:0:`, now);
  for (const one of order) {
    step.waits.length = 0;
    undoLineIn(db, step, one);
    if (step.kept.length) throw new DecisionError("decided", `It cannot be taken out: ${step.kept[0]!.reason}`);
  }
  db.prepare("UPDATE undone SET press = ? WHERE press = ?").run(encodePress(token, step.undone), `${token}:0:`);
  indexUndone(db, step.took);
  // Only the line itself gets the no. What rested on it waits for the owner, as after an undo.
  const holds = sourceHolds(db), facts = factIdentities(db);
  for (const one of step.waits) {
    refuseOneIn(db, one, now, holds, { facts });
    db.prepare("UPDATE suggestions SET undo = json_patch(undo, ?) WHERE id = ?").run(JSON.stringify({ ...was, rated: id, lines } satisfies WrongUndo), one);
    // The fact stays when it was on file before. Then the no is to these papers, not to the fact.
    if (!row.made) db.prepare("UPDATE suggestions SET undo = json_set(undo, '$.refusal.whole', json('false')) WHERE id = ?").run(one);
  }
  const also = step.undone.filter((one) => one !== id && loud.has(one)).sort((a, b) => a - b);
  return { rating: "wrong", ...(also.length ? { also } : {}), ...(under ? { under } : {}), ...(row.made ? {} : { stays: true as const }) };
}

/** Takes a judgement back, and what it did: the yes it gave goes, or what it took out is taken in again. */
export function takeBackRating(home: string, id: number, opts: { now?: string; open?: boolean } = {}): Promise<AutoRatedBack> {
  return inTurn(home, async () => {
    const now = opts.now ?? new Date().toISOString();
    const row = reading(home, (db) => judgedAccept(db, id));
    if (row.rating === "wrong" && row.state === "undone") return alone(home, () => writeWhenFree(home, (db) => takeBackWrongIn(db, row, now)));
    await writeWhenFree(home, (db) => {
      dropRatedYes(db, id);
      dropRating(db, id);
    });
    return { left: 0 };
  });
}

/** What says that a line of the log needs no way back: the owner's own yes has it on file. */
const HAS_YES: ReadonlySet<Why> = new Set(["confirmed", "answered"]);

/**
 * Takes a wrong line in again with all that went along, inside one write: all of it stands as before, or nothing is
 * changed and the reason is thrown. What is held since, or was held then, is put back as well and stays held; nothing
 * is said of it. What the owner said yes to in between is left as it is.
 */
function takeBackWrongIn(db: DatabaseSync, row: JudgedAccept, now: string): AutoRatedBack {
  refuseWhilePassRuns(db);
  const said = refusedBy(db, row.id);
  // Nothing of it was said no to by this judgement any more: only the row is left.
  if (!said.length) { dropRating(db, row.id); return { left: 0 }; }
  const was = JSON.parse(String(said[0]!.undo)) as WrongUndo;
  const undone = db.prepare('SELECT suggestion_id, print, press, "by", undone_at FROM undone').all() as Array<Record<"suggestion_id" | "print" | "press" | "by" | "undone_at", string | number>>;
  const open = db.prepare("UPDATE suggestions SET state = 'waiting', decided_at = NULL, undo = NULL WHERE id = ?");
  for (const one of said) open.run(one.id!);

  const heldNow = factIdentities(db), took: TookIn[] = [], out: Array<{ id: number; why: Why }> = [];
  pastHolds(db, () => {
    const { todo, left } = asTheyWere(db, was), rules = rulesNow(db), facts: Facts = new Map();
    out.push(...left);
    for (const id of was.employers) rules.madeEmployerIds.add(id);
    for (const one of todo) {
      const done = takeNext(db, rules, one, facts, { now, heldNow });
      if (typeof done === "string") out.push({ id: one.again!.accept, why: done });
      else took.push(done);
    }
  });
  const own = out.find((one) => one.id === row.id);
  if (own && !HAS_YES.has(own.why)) throw new DecisionError("decided", `It cannot be taken in again: ${WHY[own.why]}`);
  indexTakenIn(db, took);
  // A free paper on a link whose job is held is not found either.
  if (db.prepare("SELECT 1 FROM held_evidence LIMIT 1").get()) indexEvidence(db, took.flatMap((one) => [...one.added, ...("fact" in one ? [...(one.madeEmployer?.added ?? []), ...(one.employerEdge?.added ?? [])] : [])]));
  dropRating(db, row.id);
  // What else was undone stays so, also where it says the same as what came back.
  const stays = db.prepare('INSERT OR IGNORE INTO undone (suggestion_id, print, press, "by", undone_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM suggestions WHERE id = ? AND state <> \'yes\')');
  for (const one of undone) stays.run(one.suggestion_id, one.print, one.press, one.by, one.undone_at, one.suggestion_id);
  const ctx = nameContext(db), loud = out.filter(({ id, why }) => !HAS_YES.has(why) && nameOfAccept(db, { id, target: "", state: "undone" }, ctx) !== null).map(({ id }) => id);
  return { left: loud.length, ...(loud.length ? { out: loud } : {}) };
}

/** The lines that a judgement took out and that are still out, each with its own papers and no other, in the order they are taken in. */
function asTheyWere(db: DatabaseSync, was: WrongUndo): { todo: Todo[]; left: Array<{ id: number; why: Why }> } {
  const lines = db
    .prepare("SELECT a.id, a.target, a.made, p.level FROM auto_accepts a JOIN auto_passes p ON p.id = a.pass_id WHERE a.state = 'undone' AND a.id IN (SELECT value FROM json_each(?)) ORDER BY a.id")
    .all(JSON.stringify(was.lines)) as unknown as Array<Omit<Asked, "ids">>;
  const ids = new Map(lines.map((one) => [one.id, new Set(suggestionsOf(db, one.id))]));
  const waiting = runAll(waitingForAuto(db, [], [...ids.values()].flatMap((some) => [...some])));
  const todo: Todo[] = [], left: Array<{ id: number; why: Why }> = [];
  const stateOf = db.prepare("SELECT state FROM suggestions WHERE id = ?"), keyOf = sourceKeyOf(db);
  for (const { id, level, target, made } of lines) {
    const own = ids.get(id)!, states = [...own].map((one) => (stateOf.get(one) as { state: string }).state);
    if (!own.size) continue;
    if (states.includes("yes")) { left.push({ id, why: "answered" }); continue; }
    if (states.includes("no")) { left.push({ id, why: "refused" }); continue; }
    // All of it was one line. Without what stood beside it then, its papers can look like two.
    const parts = waiting.filter((line) => (line.candidate === "tie" ? line.tieItems : line.items).some((item) => own.has(item.id))), whole = parts[0];
    if (!whole) { left.push({ id, why: "changed" }); continue; }
    const mine = <T extends { id: number }>(of: (line: AutoCandidate) => readonly T[]): T[] => parts.flatMap(of).filter((item) => own.has(item.id)).sort((a, b) => a.id - b.id);
    const line: AutoCandidate = whole.candidate === "tie"
      ? { ...whole, tieItems: mine((one) => (one.candidate === "tie" ? one.tieItems : [])) }
      : { ...whole, items: mine((one) => (one.candidate === "fact" ? one.items : [])) };
    const extraSources = (was.lent[id] ?? []).flatMap((one) => {
      const row = db.prepare("SELECT * FROM suggestions WHERE id = ? AND state = 'waiting'").get(one) as SuggestionRow | undefined;
      return row ? sourcesOf(row).map(({ source, passage }): ExtraStaySource => ({ suggestionId: one, identity: keyOf(source), source, passage, program: programOf(source) })) : [];
    });
    todo.push({ line, level, ...(extraSources.length ? { staySupport: { extraSources } } : {}), again: { accept: id, whole, was: target, made: made === 1, asWas: was } });
  }
  // The line that made a fact makes it again.
  todo.sort((a, b) => candidateOrder(a.line)[0] - candidateOrder(b.line)[0] || candidateOrder(a.line)[1] - candidateOrder(b.line)[1] || Number(b.again!.made) - Number(a.again!.made));
  return { todo, left };
}

/** The facts and ties on file that a paper which waits speaks against, or that the owner is asked about. A date that is open is no dispute. */
function disputedNow(db: DatabaseSync, holds: Holds, facts: FactIdentities): { nodes: ReadonlySet<number>; ties: ReadonlySet<string> } {
  const nodes = new Set<number>(), ties = new Set<string>();
  const waiting = Number((db.prepare("SELECT count(*) AS n FROM suggestions WHERE state = 'waiting'").get() as { n: number }).n);
  if (!waiting || (waiting > 500 && !canHaveDisputedWaiting(db, holds, facts))) return { nodes, ties };
  for (const line of runAll(waitingForAuto(db))) {
    if (line.candidate === "fact") {
      if (line.fact && (line.against || hasBlockingQuestion(line.openQuestions))) nodes.add(Number(line.fact.row.id));
    } else if (line.against || line.farAgainst || hasBlockingQuestion(line.openQuestions) || hasBlockingQuestion(line.farOpenQuestions)) {
      ties.add(`${careerNodeKey(line.nearKind, line.name)}|${careerNodeKey(line.farKind, line.farName)}`);
    }
  }
  // A paper that only says no has no line of its own.
  for (const { what, from_source } of db.prepare("SELECT what, from_source FROM suggestions WHERE state = 'waiting' AND json_extract(what, '$.stance') = 'denies'").all() as Array<{ what: string; from_source: string }>) {
    if (holds(from_source) !== null) continue;
    const { sure, maybe } = factMatches(JSON.parse(what) as Change, facts);
    for (const row of [...sure, ...maybe]) nodes.add(Number(row.id));
  }
  return { nodes, ties };
}

/** Lines in a hand, and the fewest that make one. */
const HAND = 20, FEWEST = 5;
/** Careful is spoken for only after this many lines taken in at wide were judged, and when fewer than this share were right. */
const ENOUGH = 20, WELL = 0.9;

type CareerKind = Parameters<typeof careerNodeKey>[0];
interface EdgeEnds { relation: string; from_id: number; from_kind: CareerKind; from_name: string; to_id: number; to_kind: CareerKind; to_name: string }
interface OpenLine { row: JudgedAccept; name: string; employer: string | null; ends: EdgeEnds | null }
const IN_USE = `${JUDGED} WHERE a.state = 'active' ORDER BY a.pass_id DESC, a.id DESC`;

/** The lines in use that can be judged now, one for each fact. With `only`, which of those. */
function openToJudge(db: DatabaseSync, holds: Holds, all: readonly JudgedAccept[], only?: ReadonlySet<number>) {
  const states = statesFor(db, holds), facts = factIdentities(db), disputed = disputedNow(db, holds, facts);
  const evHolds = evidenceHolds(db, holds), aside = evidenceSetAside(db);
  const judged = new Set(all.filter((row) => row.rating).map((row) => row.target));
  const byTarget = new Map<string, JudgedAccept>();
  for (const row of all) if (!judged.has(row.target) && (!only || only.has(row.id)) && (!byTarget.has(row.target) || row.made)) byTarget.set(row.target, row);
  const edgeOn = db.prepare("SELECT e.relation, f.id AS from_id, f.kind AS from_kind, f.name AS from_name, t.id AS to_id, t.kind AS to_kind, t.name AS to_name FROM career_edges e JOIN career_nodes f ON f.id = e.from_id JOIN career_nodes t ON t.id = e.to_id WHERE e.id = ?");
  const denied = db.prepare("SELECT id, source FROM career_evidence WHERE target = ? AND stance = 'denies'");
  const rest = db.prepare("SELECT id, source FROM career_evidence WHERE target = ?");

  const open: OpenLine[] = [], details = factsShown(db, { evHolds });
  for (const row of all) {
    if (byTarget.get(row.target) !== row) continue;
    const edge = row.target.startsWith("edge:"), id = edge ? edgeOf(row) : factOf(row);
    if (!["taken_in", "gigradar", "waits"].includes(states(edge ? { edgeId: id } : { nodeId: id }).state)) continue;
    if ((rest.all(row.target) as Array<{ id: number; source: string }>).some((one) => evHolds({ id: Number(one.id), source: one.source }) !== null)) continue;
    if (heldAccept(db, row, { holds, states }) || (denied.all(row.target) as unknown[]).length) continue;
    const ends = edge ? (edgeOn.get(id) as EdgeEnds | undefined) ?? null : null;
    if (ends) {
      const [from, to] = [careerNodeKey(ends.from_kind, ends.from_name), careerNodeKey(ends.to_kind, ends.to_name)];
      if (disputed.nodes.has(ends.from_id) || disputed.nodes.has(ends.to_id) || disputed.ties.has(`${from}|${to}`) || disputed.ties.has(`${to}|${from}`)) continue;
    } else if (edge || disputed.nodes.has(id)) continue;
    const at = employerOfAccept(db, row, holds, states, facts, details);
    if (at.employerHeld) continue;
    open.push({ row, name: nameOfAccept(db, row, { holds, states })!, employer: at.employer, ends });
  }
  return { open, states, evHolds, aside, details };
}

/** What "wrong" would do to a line now, as its card says it. */
function wrongOf(db: DatabaseSync, id: number, ctx: NameContext): Pick<JudgeLine, "under" | "keeps"> {
  const { under, keeps } = goesWith(db, db.prepare(`${LOGGED} WHERE id = ?`).get(id) as unknown as Logged, ctx);
  return { under, keeps };
}

/** The cards that are left of a hand, after an answer or an undo changed what they rest on. One that cannot be judged now is not among them. */
export function judgeAgain(db: DatabaseSync, ids: readonly number[]): JudgeRest[] {
  const holds = sourceHolds(db), { open, states } = openToJudge(db, holds, db.prepare(IN_USE).all() as unknown as JudgedAccept[], new Set(ids));
  const still = new Set(open.map(({ row }) => Number(row.id)));
  return ids.filter((id) => still.has(id)).map((id) => ({ id, ...wrongOf(db, id, { holds, states }) }));
}

/**
 * A hand of lines to judge: in use, without a judgement, the newest pass first and the kinds mixed. One card for a
 * fact, however many passes added to it. What is held or disputed, or has the owner's answer, is in no count either.
 */
export function judgeHand(db: DatabaseSync, opts: { fewest?: number } = {}): JudgeHand {
  const lessons = readLessons(db), atWide = lessons.filter((one) => one.level === "wide" && one.rating !== "not_sure");
  const tally = {
    rated: lessons.length,
    right: lessons.filter((one) => one.rating === "right").length,
    careful: autoSettings(db).level === "wide" && atWide.length >= ENOUGH && atWide.filter((one) => one.rating === "right").length < atWide.length * WELL,
  };
  const all = hasTable(db, "auto_ratings") ? (db.prepare(IN_USE).all() as unknown as JudgedAccept[]) : [];
  if (!all.length) return { lines: [], ...tally, open: 0 };
  const holds = sourceHolds(db), { open, states, evHolds, aside, details } = openToJudge(db, holds, all);
  if (open.length < (opts.fewest ?? FEWEST)) return { lines: [], ...tally, open: open.length };

  // Pass by pass, one of each kind in turn.
  const dealt: typeof open = [];
  for (let at = 0; at < open.length && dealt.length < HAND; ) {
    const pass = open[at]!.row.pass_id, kinds = new Map<string, typeof open>();
    for (; at < open.length && open[at]!.row.pass_id === pass; at += 1) {
      const one = open[at]!, list = kinds.get(one.row.line_kind);
      if (list) list.push(one);
      else kinds.set(one.row.line_kind, [one]);
    }
    for (let turn = 0; [...kinds.values()].some((list) => turn < list.length); turn += 1) for (const list of kinds.values()) if (list[turn]) dealt.push(list[turn]!);
  }
  const level = db.prepare("SELECT level FROM auto_passes WHERE id = ?");
  const docNames = new Map<number, string>(), episodes = { byId: new Map<number, string>(), byExt: new Map<string, { id: number; title: string }>() };
  const keyOf = sourceKeyOf(db);
  const lines = dealt.slice(0, HAND).map(({ row, name, employer, ends }): JudgeLine => ({
    id: Number(row.id),
    pass: Number(row.pass_id),
    level: (level.get(row.pass_id) as { level: AutoLevel }).level,
    kind: row.line_kind,
    name,
    employer,
    when: whenOfAccept(db, row, holds, details),
    link: ends ? `sosia:edge/${edgeOf(row)}` : `sosia:fact/${factOf(row)}`,
    made: row.made === 1,
    ...wrongOf(db, row.id, { holds, states }),
    ends: ends && { from: ends.from_name, to: ends.to_name, fromKind: ends.from_kind, toKind: ends.to_kind, relation: ends.relation },
    sourcesList: sourcesOfAccept(db, row, holds, evHolds, aside, keyOf, docNames, episodes),
  }));
  return { lines, ...tally, open: open.length };
}

/** The papers of an undone line that are still here, and never more than it counted: its own, and those of the fact it only added to. */
function papersLeft(db: DatabaseSync, row: { id: number; target: string; sources_count: number }, keyOf: ReturnType<typeof sourceKeyOf>): number {
  const own = (db.prepare("SELECT s.* FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id = ?").all(row.id) as unknown as SuggestionRow[]).flatMap((one) => sourcesOf(one));
  const filed = db.prepare("SELECT source FROM career_evidence WHERE target = ? AND source_kind <> 'owner'").all(row.target) as Array<{ source: string }>;
  return Math.min(Number(row.sources_count), new Set([...own, ...filed].map((one) => keyOf(one.source))).size);
}

/** What a judgement teaches. Ids and words of this file only: no name, no employer, no word of a paper (D51). */
export interface AutoLesson { id: number; line_kind: string; sources_count: number; level: AutoLevel; rule_version: string; rating: AutoRating; reason: AutoReason | null }

/** Every judgement, without those whose paper is held. Never read by the training of the voice. */
export function readLessons(db: DatabaseSync): AutoLesson[] {
  if (!hasTable(db, "auto_ratings")) return [];
  const rows = db
    .prepare(
      `SELECT a.id, a.target, a.state, a.line_kind, a.sources_count, p.level, p.rule_version, r.rating, r.reason
       FROM auto_ratings r JOIN auto_accepts a ON a.id = r.accept_id JOIN auto_passes p ON p.id = a.pass_id ORDER BY a.id`,
    )
    .all() as unknown as Array<AutoLesson & { target: string; state: "active" | "undone" }>;
  if (!rows.length) return [];
  const holds = sourceHolds(db), states = statesFor(db, holds), evHolds = evidenceHolds(db, holds), aside = evidenceSetAside(db), keyOf = sourceKeyOf(db);
  const docNames = new Map<number, string>(), episodes = { byId: new Map<number, string>(), byExt: new Map<string, { id: number; title: string }>() };
  return rows
    .filter((row) => !heldAccept(db, row, { holds, states }))
    .map((row) => {
      const { id, line_kind, level, rule_version, rating, reason } = row;
      const inUse = row.state === "active" ? sourcesOfAccept(db, row, holds, evHolds, aside, keyOf, docNames, episodes).length : 0;
      return { id: Number(id), line_kind, sources_count: inUse || papersLeft(db, row, keyOf), level, rule_version, rating, reason };
    });
}


/** Writes the lessons beside the twin, one JSON object a line, for the owner's eyes only. */
export function writeLessons(home: string): { file: string; lessons: number } {
  const file = path.join(home, LESSONS_FILE), making = `${file}.new`;
  const lessons = reading(home, readLessons);
  fs.rmSync(making, { force: true });
  fs.writeFileSync(making, lessons.map((one) => `${JSON.stringify(one)}\n`).join(""), { mode: 0o600, flag: "wx" });
  fs.renameSync(making, file);
  return { file, lessons: lessons.length };
}
