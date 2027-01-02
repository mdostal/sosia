// The only writer of what the twin holds as true (story so-06). Others
// suggest; a suggestion changes no answer until the owner says yes. A yes
// writes the fact, the passage it came from, "the owner said it" with the
// date, and the index, in one transaction and under the folder's lock. A yes
// can be taken back, to the row; a no is remembered, so the same suggestion
// never comes back. A mirror is never written to.
//
// The graph's own writes only ever raise a fact and never clear a withdrawal,
// so this file sets those columns itself, and keeps what was there before in
// the suggestion's undo.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { certificateTwins } from "./certificate-guard.ts";
import { certificateNameKey, certificateKey, certificateCovers, sameCertificate, exactCertificate, type CertificateIdentity } from "./certificates.ts";
import { unfinishedRestores } from "./backup-leftovers.ts";
import { detachChoices, forgottenIn, ForgottenError } from "./choices.ts";
import { answersSaw, leaveAnswersIn, yearsSaidSince } from "./answers-taken.ts";
import { sameAnswers, samePrint, type SameAnswer } from "./same-name-key.ts";
import { sweepGiven } from "./forget-given.ts";
import { keepName, keepNamesOf } from "./kept-names.ts";
import { anyFill, settleFills } from "./join-held.ts";
import { saidSince } from "./join-fill.ts";
import { carriedLife, carryMarks, dropCarried, everForgotten, piecesOfYes, sameEvidence, sameNumber, type Carried } from "./own-marks.ts";
import { COMMIT, commitKey } from "./commit-link.ts";
import { pruneEmptyAutoMadeEmployer, takeBackEmployer, writeEmployerEdge, type EmployerEdge, type MadeEmployer } from "./employer-edges.ts";
import { factsShown } from "./fact-shown.ts";
import { joinWords, withoutWords } from "./facet-words.ts";
import { idsIn } from "./gone-pieces.ts";
import { addCareerEvidence, careerNodeKey, checkedDate, getCareerNode, invalidateCareerEdge, linkCareerNodes, invalidateCareerNode, listCareerFacets, removeCareerEdge, restoreCareerFacet, saveCareerFacet, upsertCareerNode, type CareerEvidence, type CareerFacetValue, type CareerNodeKind, type FluencyTier, type LifeMark } from "./graph/index.ts";
import { readWrittenDate } from "./graph/dates.ts";
import { CAREER_FACETS, CAREER_NODE_KINDS, type CareerEdgeRelation } from "./graph/schema.ts";
import { evidenceHolds, holdEvidence, holdEvidenceAgain, indexEvidence } from "./held.ts";
import { assertTwin, BUSY_WAIT_MS, busyAsBusyError, getMeta, openTwin, twinDbPath } from "./home.ts";
import { choicesOf, metadataOf, reindexRecording, CHECKED_SQL, type Choices } from "./index-recordings.ts";
import { INTERVIEW } from "./interview/kept.ts";
import { takeLock } from "./lock.ts";
import { readFile, ReadError, type Read } from "./material/read.ts";
import { placeOf, slideNumbers } from "./material/slides.ts";
import { type Holds, recordingHoldOf, sourceHeld, sourceHolds, speakersIn } from "./recording-hold.ts";
import { checkPaperIn } from "./paper-hold.ts";
import { readTranscript, recordingPrint, writeTranscript } from "./recordings.ts";
import { factHidden, pieceHidden, statesFor } from "./state.ts";
import { endsNamed } from "./tie-heading.ts";
import { certRowMatchesTieEnd, endOnFile, liveEdge, relationOf, sameTie, tieKey, TieSchema, type Tie } from "./ties.ts";
import { levelOf, QuestionError, tierOnFile, type Level } from "./twin.ts";
import { sayYes } from "./yes.ts";
import { yesWent } from "./yes-went.ts";
import { keepWhatOwnerSaw, shownNow } from "./certificate-shown.ts";
import { type Details, detailsOfRow, watchOwnerSaw } from "./owner-saw.ts";
import { followHolds } from "./writing-holds.ts";

import { SCOPED, suggestionBucket, sameSuggestionIdentity, sameFactExceptSummary, oneMeant, suggestionIdentity, suggestionKey, gluedRoleIdentity, graphKey, freeKey, factIdentities, factMatches, factChoices, heldBeside, employerOf, matchingFact, changeKey, activeCertificates, certificateIdentity, normalizedDates, saysTheSame, undonePrint, type FactIdentities, type FactRow } from "./suggestion-identity.ts";

import { type LineRefusal, refusalIndex, refusedAcross, refusedTie, recordRefusal } from "./suggestion-refusals.ts";
export { changeKey } from "./suggestion-identity.ts";
export { refusalIndex, refusedAcross, refusedTie } from "./suggestion-refusals.ts";

const kind = z.enum(CAREER_NODE_KINDS);
const name = z.string().trim().min(1);
const date = z.string().trim().refine((value) => {
  const read = readWrittenDate(value);
  return !!read && "at" in read && read.at === value;
}, "Must be a valid ISO date such as 2019, 2019-03 or 2019-03-12");
const level = z.enum(["entry", "intermediate", "advanced", "expert"]);
/** What a document, a program or a model may suggest. */
export const ChangeSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("fact"), kind, name, employer: z.string().trim().min(1).max(200).optional(), summary: z.string().trim().min(1).optional(), from: date.optional(), to: date.optional(), issuer: z.string().trim().min(1).max(300).optional(), credentialId: z.string().trim().min(1).max(300).optional(), skills: z.array(name).max(100).optional() }).strict(),
  z.object({ do: z.literal("level"), kind, name, level }).strict(),
  z.object({ do: z.literal("evidence"), kind, name, stance: z.enum(["affirms", "denies"]) }).strict(),
  // A passed test (so-13): the level it shows, and the test's name. The suggestion's source is the test result's address.
  z.object({ do: z.literal("test"), kind, name, level, test: z.string().trim().min(1).max(200) }).strict(),
]);
/** What a suggestion can hold: those, the owner's own words on one facet of a thing (so-24), and a tie between two things (rt-46b). */
export const KeptChangeSchema = z.discriminatedUnion("do", [
  ChangeSchema.options[0].extend({ from: z.string().optional(), to: z.string().optional() }),
  ChangeSchema.options[1], ChangeSchema.options[2], ChangeSchema.options[3],
  z.object({ do: z.literal("facet"), kind, name, facet: z.enum(CAREER_FACETS), value: z.string().trim().min(1).max(20_000) }).strict(),
  TieSchema,
]);
/** Owner edits accept written dates only after comparison with the stored suggestion. */
export const EditedChangeSchema = z.discriminatedUnion("do", [
  // Null takes the employer away; left out, it stays as it is on file.
  KeptChangeSchema.options[0].extend({ employer: name.nullable().optional() }), ...ChangeSchema.options.slice(1),
]);
export type EditedChange = Change | z.infer<typeof EditedChangeSchema>;
function editedChange(input: EditedChange, own: Change): Change {
  const { employer, ...rest } = EditedChangeSchema.parse(input) as Extract<EditedChange, { do: "fact" }>;
  const change = { ...rest, ...(employer ? { employer } : {}) } as Change;
  if (change.do === "fact") {
    for (const field of ["from", "to"] as const) {
      const value = change[field];
      if (value !== undefined && !(own.do === "fact" && value === own[field])) date.parse(value);
    }
  }
  return change;
}
const NewKeptChangeSchema = z.discriminatedUnion("do", [...ChangeSchema.options, KeptChangeSchema.options[4], KeptChangeSchema.options[5]]);
export type Change = z.infer<typeof KeptChangeSchema>;

export interface NewSuggestion {
  /** Where it was read: `sosia:document/<id>`, a link, or a recording's link. */
  source: string;
  change: Change;
  /** The words it was read from. */
  passage: string;
  /** Where in the source, when it is known. */
  place?: string;
  /** The program that offered it. Supplies the origin; the shared refusal policy decides its scope. */
  program?: string;
}

export type SuggestionState = "waiting" | "yes" | "no";
export interface Suggestion {
  id: number;
  source: string;
  change: Change;
  passage: string;
  place: string | null;
  fingerprint: string;
  state: SuggestionState;
  madeAt: string;
  decidedAt: string | null;
  sources?: SuggestionSource[];
}

/** The level the owner says, as the graph keeps it. */
const TIER_OF: Readonly<Record<Level, FluencyTier>> = { entry: "exposure", intermediate: "working", advanced: "proficient", expert: "architect" };
const LEVEL_RANK: Readonly<Record<Level, number>> = { entry: 0, intermediate: 1, advanced: 2, expert: 3 };

/** The level on file for the fact with this key (changeKey), or null when there is none of the four, or only a held source gives the fact or the level. */
export function levelOnFile(db: DatabaseSync, kind: CareerNodeKind, key: string | null): Level | null {
  const row = db.prepare("SELECT id FROM career_nodes WHERE kind = ? AND key = ?").get(kind, key) as { id: number } | undefined;
  const level = row ? levelOf(factsShown(db).level(row.id, tierOnFile(db, row.id))) : null;
  return level && factHidden(statesFor(db), row!.id) ? null : level;
}

/** The level a yes leaves: a passed test never lowers the one on file. */
export const levelAfterTest = (onFile: Level | null, passed: Level): Level => (onFile && LEVEL_RANK[onFile] > LEVEL_RANK[passed] ? onFile : passed);

/**
 * What a yes does to the level, in the words Waiting and a review's read-back use.
 * `passed`: the levels of the tests it takes in. One test that raises the level says so by itself.
 */
export function yesWill(onFile: Level | null, after: Level, passed: readonly Level[]): string {
  const moves = !onFile ? `goes to ${after}` : onFile === after ? `stays ${after}` : `goes from ${onFile} to ${after}`;
  const raises = onFile !== null && LEVEL_RANK[after] > LEVEL_RANK[onFile] && passed.length === 1 && passed[0] === after;
  if (!passed.length || raises) return moves;
  return `${moves}; the ${passed.length === 1 ? "test is" : "tests are"} added as proof`;
}

/** For a test in a review: the level the whole answer leaves the skill at, and whether the owner said that level themselves. */
export interface Leaves {
  level: Level;
  said: boolean;
}

export class MirrorError extends Error {
  constructor() {
    super("This twin is a mirror: another program owns its records, so nothing is written to it here");
  }
}

/** A decision that cannot be made: no such suggestion, decided already, or a later yes on the same fact. */
export class DecisionError extends Error {
  /** `not_in_use`: the line is out by now, so asking again cannot help. */
  readonly code: "not_found" | "decided" | "not_in_use";
  constructor(code: "not_found" | "decided" | "not_in_use", message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * The source, change and fact key identify ordinary suggestions. Certificates
 * instead share an identity across sources; their giver and credential stay
 * distinct. Neither fingerprint includes the passage's wording.
 */
export function fingerprint(s: Pick<NewSuggestion, "source" | "change" | "program">): string {
  const c = s.change;
  if (c.do === "fact" && c.kind === "certification") return createHash("sha256").update(certificateKey(c)).digest("hex");
  // Feed grouping is separate; refusals are decided only by suggestion-refusals.ts.
  const source = s.program === "gigradar" ? "gigradar" : s.source.trim();
  if (c.do === "tie") return createHash("sha256").update(JSON.stringify([source, "tie", tieKey(c)])).digest("hex");
  const value = c.do === "test" ? [c.level,c.test] : c.do === "level" ? c.level : c.do === "evidence" ? c.stance : c.do === "facet" ? [c.facet, c.value] : null;
  return createHash("sha256").update(JSON.stringify([source, c.do, c.kind, changeKey(c), value])).digest("hex");
}

function refusedSaid(row: SuggestionRow): { change: Change; sources: Array<{ source: string; change?: Change }> } | null {
  if (row.state !== "no" || !row.undo) return null;
  try {
    const parsed = JSON.parse(row.undo) as {
      refusal?: { said?: { change?: unknown; sources?: Array<{ source?: unknown; change?: unknown }> } };
    };
    const said = parsed?.refusal?.said;
    if (!said || !Array.isArray(said.sources)) return null;
    const change = KeptChangeSchema.safeParse(said.change);
    if (!change.success) return null;
    const sources: Array<{ source: string; change?: Change }> = [];
    for (const entry of said.sources) {
      if (typeof entry?.source !== "string") continue;
      const entryChange = entry.change !== undefined ? KeptChangeSchema.safeParse(entry.change) : null;
      sources.push({ source: entry.source, ...(entryChange?.success ? { change: entryChange.data } : {}) });
    }
    return { change: change.data, sources };
  } catch {
    return null;
  }
}

function sourceChangesOf(row: SuggestionRow, source: string, kept: Change, holds: Holds): Change[] {
  const said = refusedSaid(row);
  if (said) {
    return said.sources
      .filter((entry) => entry.source === source)
      .map((entry) => entry.change ?? said.change);
  }
  const stored = JSON.parse(row.sources ?? "[]") as SuggestionSource[];
  if (stored.length > 0) {
    const allUnheld = stored.every((entry) => holds(entry.source) === null);
    const changes: Change[] = [];
    for (const entry of stored) {
      if (entry.source !== source) continue;
      if (entry.change !== undefined) changes.push(KeptChangeSchema.parse(entry.change));
      else if (allUnheld) changes.push(kept);
    }
    return changes;
  }
  return row.from_source === source ? [kept] : [];
}

/**
 * What was made before and is the same ask: the source, the kind of change and
 * the fact agree, whatever the wording. Twins from before employers and starts
 * counted keep their fingerprints by name alone, and tests by their level.
 */
function askedBefore(
  db: DatabaseSync,
  s: Pick<NewSuggestion, "source" | "change">,
  facts: ReturnType<typeof factIdentities>,
  holds: Holds,
): { row: SuggestionRow; kept: Change } | undefined {
  const c = s.change;
  if (c.do === "tie") return undefined;
  const source = s.source.trim();
  const matches = (kept: Change): boolean =>
    kept.do === c.do && sameSuggestionIdentity(kept, c, facts) && (kept.do !== "test" || c.do !== "test" || kept.test === c.test);
  const matchRow = (row: SuggestionRow): Change | undefined => {
    const kept = KeptChangeSchema.parse(JSON.parse(row.what));
    return sourceChangesOf(row, source, kept, holds).find(matches);
  };
  const old = createHash("sha256").update(JSON.stringify([source, c.do, c.kind, careerNodeKey(c.kind, c.name), c.do === "level" || c.do === "test" ? c.level : c.do === "evidence" ? c.stance : c.do === "facet" ? [c.facet, c.value] : null])).digest("hex");
  for (const print of new Set([fingerprint(s), old])) {
    const row = db.prepare("SELECT * FROM suggestions WHERE fingerprint = ?").get(print) as SuggestionRow | undefined;
    if (!row) continue;
    const matched = matchRow(row);
    if (matched) return { row, kept: matched };
  }
  const bySource = db
    .prepare("SELECT * FROM suggestions WHERE sources <> '[]' AND EXISTS (SELECT 1 FROM json_each(sources) WHERE json_extract(value, '$.source') = ?)")
    .all(source) as unknown as SuggestionRow[];
  for (const row of bySource) {
    const matched = matchRow(row);
    if (matched) return { row, kept: matched };
  }
  return undefined;
}

/** The program a suggestion came from, when one was kept. */
export function programOf(source: string): "gigradar" | null {
  return source.trim().startsWith("gigradar:") ? "gigradar" : null;
}

/** Remembers which program a piece came from, so its side still works after the twin owns its records. */
export function noteProgram(db: DatabaseSync, piece: string, program: string, saidYes = false): void {
  db.prepare("INSERT INTO piece_origin (piece, program, said_yes) VALUES (?, ?, ?) ON CONFLICT (piece) DO UPDATE SET program = excluded.program, said_yes = max(piece_origin.said_yes, excluded.said_yes)").run(piece, program, saidYes ? 1 : 0);
}

/** Per-transaction index, never reused across writes. */
export function suggestionBatch(db: DatabaseSync) {
  db.exec("CREATE INDEX IF NOT EXISTS suggestions_kind ON suggestions(json_extract(what, '$.kind')); CREATE INDEX IF NOT EXISTS suggestions_state ON suggestions(state, id)");
  const certificates = new Map<string, SuggestionRow[]>();
  for (const row of db.prepare("SELECT * FROM suggestions WHERE json_extract(what, '$.kind') = 'certification'").all() as SuggestionRow[]) {
    const key = certificateNameKey((JSON.parse(row.what) as Change).name);
    const list = certificates.get(key) ?? []; list.push(row); certificates.set(key, list);
  }
  const refusals=refusalIndex(db);
  const waves=new Map<string,SuggestionRow[]>();
  for(const row of db.prepare("SELECT s.* FROM suggestions s WHERE COALESCE(json_extract(s.what, '$.do'), '') <> 'tie' AND (EXISTS (SELECT 1 FROM piece_origin p WHERE p.piece='sosia:suggestion/' || s.id AND p.program='gigradar') OR s.from_source LIKE 'gigradar:%' OR EXISTS (SELECT 1 FROM json_each(s.sources) WHERE json_extract(value,'$.program')='gigradar'))").all() as SuggestionRow[]) {
    const key=suggestionBucket(KeptChangeSchema.parse(JSON.parse(row.what)),refusals.facts), list=waves.get(key)??[]; list.push(row); waves.set(key,list);
  }
  return {
    certificates,
    waves,
    refusals,
    holds: sourceHolds(db),
    documents: new Map<number, CachedDocument | null>(),
    paperTies: new Map<string, SuggestionRow[]>(),
    waitingScoped: null as Map<string, SuggestionRow[]> | null,
    states: null as ReturnType<typeof statesFor> | null,
  };
}

interface CachedDocument {
  name: string;
  text: string;
  words: string;
  lineOf: number[];
  lines: string[];
  slides: number | null;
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

function cachedDocument(db: DatabaseSync, id: number, batch?: ReturnType<typeof suggestionBatch>): CachedDocument | null {
  if (batch?.documents.has(id)) return batch.documents.get(id)!;
  const row = db.prepare("SELECT name, text FROM documents WHERE id = ?").get(id) as { name: string; text: string } | undefined;
  if (!row) {
    batch?.documents.set(id, null);
    return null;
  }
  const lines = row.text.split("\n");
  const entry: CachedDocument = { name: row.name, text: row.text, ...squeezeWithLines(row.text), lines, slides: slideNumbers(row.name, lines)?.at(-1) ?? null };
  batch?.documents.set(id, entry);
  return entry;
}

/** A document, or one line or slide of it (1 is the first). */
export const DOCUMENT = /^sosia:document\/(\d+)(?:#(?:line|slide)=(\d+))?$/;
/** One turn of a recording. */
const RECORDING_TURN = /^sosia:recording\/(\d+)#turn=(\d+)$/;
/** Whether a link is a turn of an interview Sosia led: the owner's own typed words. */
function interviewTurn(db: DatabaseSync, source: string): { recording: number; turn: number } | null {
  const match = RECORDING_TURN.exec(source.trim());
  if (!match || !db.prepare("SELECT 1 FROM episodes WHERE id = ? AND source = ?").get(Number(match[1]), INTERVIEW)) return null;
  return { recording: Number(match[1]), turn: Number(match[2]) };
}
/** Words only; spaces and line breaks do not count. */
const squeeze = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The twin as a writer() has it open between two writes. */
interface Connection { db?: DatabaseSync; file?: string; version?: number; untouched?: boolean }

/**
 * Several writes, one after the other, for what is read once and used in all of them. Each is a write() of its own, and
 * the lock is free in between. `untouched`: nobody else changed the twin since the write before, so what was read then
 * still holds, but for what that write did itself. Never keep it longer than the call it was made for.
 */
export function writer(home: string): { write<T>(work: (db: DatabaseSync, untouched: boolean) => T): T; close(): void } {
  const on: Connection = {};
  return { write: (work) => write(home, (db) => work(db, on.untouched === true), { on }), close: () => { if (on.db?.isOpen) on.db.close(); } };
}

/**
 * At a start: a join an earlier Sosia made can still show what only a held source says. Every write puts that right; this
 * does it before the first one. A twin of another format, or a copy, is left as it is.
 */
export function settleAtStart(home: string): void {
  const file = twinDbPath(home);
  if (!fs.existsSync(file)) return;
  const db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
  let due = false;
  try {
    assertTwin(db, file);
    due = getMeta(db, "mode") === "own" && anyFill(db);
  } finally {
    db.close();
  }
  if (due) write(home, () => undefined);
}

/**
 * Runs one write. Refused while a restore is stopped half way, on anything
 * that is not a twin of this format, and on a mirror. Takes the lock, so a
 * restore, backup or import that runs makes it wait: the caller gets a
 * BusyError and nothing was written.
 */
export function write<T>(home: string, work: (db: DatabaseSync) => T, opts: { lockHeld?: boolean; on?: Connection } = {}): T {
  const stopped = (): void => {
    const left = unfinishedRestores(home);
    if (left.length) throw new Error(`A restore was stopped before it finished; nothing was written. ${left[0]!.say}`);
  };
  stopped();
  // An older twin is upgraded first, under its own lock.
  openTwin(home).close();
  const release = opts.lockHeld ? () => {} : takeLock(home, "record");
  try {
    stopped();
    const file = twinDbPath(home), { on } = opts;
    if (on) {
      // A restore puts another file in its place: one that was open before it is not the twin any more.
      const { dev, ino } = fs.statSync(file, { bigint: true }), print = `${dev}:${ino}`;
      if (on.file !== print) { on.db?.close(); delete on.db; delete on.version; on.file = print; }
    }
    // A reader can hold the file for a moment: wait for it, then say what is running, never "database is locked".
    const db = on?.db ?? new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
    if (on) on.db = db;
    try {
      return busyAsBusyError(home, () => {
        db.exec("PRAGMA foreign_keys = ON");
        assertTwin(db, file);
        if (getMeta(db, "mode") !== "own") throw new MirrorError();
        db.exec("BEGIN IMMEDIATE");
        // Changes when another connection wrote, never for what this one wrote.
        const version = on && (db.prepare("PRAGMA data_version").get() as { data_version: number }).data_version;
        if (on) on.untouched = on.version === version;
        const settleOwnerSaw = watchOwnerSaw(db);
        const result = work(db);
        settleFills(db);
        settleOwnerSaw();
        sweepGiven(db);
        db.exec("COMMIT");
        // Read under the lock, kept only now: work that stopped half way may not have read what somebody else changed.
        if (on) on.version = version!;
        return result;
      });
    } finally {
      if (db.isTransaction) db.exec("ROLLBACK");
      if (on) detachChoices(db);
      else db.close();
    }
  } finally {
    release();
  }
}

/** Keeps a document word for word, so the passages taken from it can be checked. The same text is kept once. */
export function addDocument(home: string, input: { name: string; text: string; file?: string }, opts: { now?: string } = {}): { id: number; link: string; added: boolean } {
  if (!squeeze(input.text)) throw new Error("The document is empty");
  return write(home, (db) => addDocumentIn(db, home, input, opts));
}

/** addDocument(), inside a write that is running. */
export function addDocumentIn(db: DatabaseSync, home: string, input: { name: string; text: string; file?: string }, opts: { now?: string } = {}): { id: number; link: string; added: boolean } {
  const text = input.text;
  if (!squeeze(text)) throw new Error("The document is empty");
  const hash = createHash("sha256").update(text).digest("hex");
  keptOut(home, "document", [hash]);
  const now = opts.now ?? new Date().toISOString();
  const name = input.name.trim() || "document";
  const added = db
    .prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (hash) DO NOTHING")
    .run(name, hash, input.file ?? null, text, now);
  const row = db.prepare("SELECT id, name FROM documents WHERE hash = ?").get(hash) as { id: number; name: string };
  checkPaperIn(db, Number(row.id), row.name, text, { now });
  return { id: row.id, link: `sosia:document/${row.id}`, added: Number(added.changes) > 0 };
}

/**
 * Keeps a suggestion until the owner decides. "seen" when the same one was
 * made before, whatever was decided; "refused" on a mirror, or when it comes
 * from a document that does not hold its passage word for word.
 */
export function suggest(home: string, s: NewSuggestion, opts: { now?: string } = {}): "added" | "seen" | "refused" {
  // Checked before the twin is opened, so a change that is no change is an error whatever the twin is.
  const change = NewKeptChangeSchema.parse(s.change);
  try {
    return write(home, (db) => suggestIn(db, { ...s, change }, opts));
  } catch (error) {
    if (error instanceof MirrorError) return "refused";
    throw error;
  }
}

/** Whether the passage stands word for word in its source (recording turn, commit, or document) and its line/slide is in range. */
function passageHolds(db: DatabaseSync, source: string, passage: string, holds?: ReturnType<typeof sourceHolds>, batch?: ReturnType<typeof suggestionBatch>): boolean {
  const trimmed = source.trim();
  const turn = RECORDING_TURN.exec(trimmed);
  if (turn) {
    // A turn quoted as a source is the owner's, says it, and is not held. A turn taken back is no passage any more.
    const row = db.prepare("SELECT text FROM passages WHERE recording_id = ? AND seq = ? AND own = 1").get(Number(turn[1]), Number(turn[2])) as { text: string } | undefined;
    if (!row || (holds ?? sourceHolds(db))(trimmed) !== null || !squeeze(row.text).includes(squeeze(passage))) return false;
  }
  const commit = COMMIT.exec(trimmed);
  if (commit) {
    const row = db.prepare("SELECT text FROM documents WHERE hash = ?").get(commitKey(commit[1]!)) as { text: string } | undefined;
    if (!row || !squeeze(row.text).includes(squeeze(passage))) return false;
    if (commit[2] && (Number(commit[2]) < 1 || Number(commit[2]) > row.text.split("\n").length)) return false;
  }
  const doc = DOCUMENT.exec(trimmed);
  if (doc) {
    const entry = cachedDocument(db, Number(doc[1]), batch);
    // Nothing is taken from a held paper: nobody reads it.
    if (!entry || (holds ?? sourceHolds(db))(trimmed) !== null || !entry.words.includes(squeeze(passage))) return false;
    if (doc[2]) {
      // The place must be one that opens: a slide of a presentation, or a line of any document.
      const last = /#slide=/.test(doc[0]) ? (entry.slides ?? 0) : entry.lines.length;
      if (Number(doc[2]) < 1 || Number(doc[2]) > last) return false;
    }
  }
  return true;
}

/** Every line span (1-indexed) where `passage` stands in `words`/`lineOf`, apart from spaces and line breaks. */
function passageSpansIn(words: string, lineOf: number[], passage: string): Array<{ from: number; to: number }> {
  const want = squeeze(passage);
  if (!want) return [];
  const spans: Array<{ from: number; to: number }> = [];
  for (let at = words.indexOf(want); at >= 0; at = words.indexOf(want, at + 1)) {
    spans.push({ from: lineOf[at]!, to: lineOf[at + want.length - 1]! });
  }
  return spans;
}

/** Every line span (1-indexed) where `passage` stands in `text`, apart from spaces and line breaks. */
function passageSpans(text: string, passage: string): Array<{ from: number; to: number }> {
  const { words, lineOf } = squeezeWithLines(text);
  return passageSpansIn(words, lineOf, passage);
}

/** Whether the source's passage (and reaching job heading, for documents/commits) names both ends of the tie. */
function tieEndsNamed(db: DatabaseSync, source: string, passage: string, tie: Tie, batch?: ReturnType<typeof suggestionBatch>, note = false): boolean {
  const doc = DOCUMENT.exec(source);
  if (doc) {
    const entry = cachedDocument(db, Number(doc[1]), batch);
    if (!entry) return false;
    const all = passageSpansIn(entry.words, entry.lineOf, passage);
    const lineNum = doc[2] && /#line=/.test(doc[0]) ? Number(doc[2]) : null;
    const spans = lineNum !== null ? all.filter((span) => span.from <= lineNum && lineNum <= span.to) : all;
    return spans.some((span) => endsNamed(entry.lines, span.from, span.to, tie, [], note ? { note: true } : undefined));
  }
  const commit = COMMIT.exec(source);
  if (commit) {
    const row = db.prepare("SELECT text FROM documents WHERE hash = ?").get(commitKey(commit[1]!)) as { text: string } | undefined;
    if (!row) return false;
    const lines = row.text.split("\n");
    const all = passageSpans(row.text, passage);
    const lineNum = commit[2] ? Number(commit[2]) : null;
    const spans = lineNum !== null ? all.filter((span) => span.from <= lineNum && lineNum <= span.to) : all;
    return spans.some((span) => endsNamed(lines, span.from, span.to, tie));
  }
  const lines = passage.split("\n");
  return endsNamed(lines, 1, lines.length, tie);
}

const fullerDate = (a: string | undefined, b: string | undefined): string | undefined =>
  !a ? b : !b ? a : b.length > a.length ? b : a;

/** Whether `fuller` carries every optional detail of `sparser` at equal or greater precision (both already match by `sameTie`). */
const subsumesTie = (fuller: Tie, sparser: Tie): boolean =>
  (!sparser.employer || Boolean(fuller.employer)) &&
  (!sparser.to.employer || Boolean(fuller.to.employer)) &&
  (!sparser.to.from || (fuller.to.from !== undefined && fuller.to.from.length >= sparser.to.from.length)) &&
  (!sparser.to.issuer || Boolean(fuller.to.issuer)) &&
  (!sparser.to.credentialId || Boolean(fuller.to.credentialId));

/** Keeps every detail either version of the same tie states (D82: fuller claim wins on a waiting row). */
function fullerTie(kept: Tie, incoming: Tie): Tie {
  const from = fullerDate(kept.to.from, incoming.to.from);
  const to: Tie["to"] = {
    ...kept.to,
    ...(!kept.to.employer && incoming.to.employer ? { employer: incoming.to.employer } : {}),
    ...(from ? { from } : {}),
    ...(!kept.to.issuer && incoming.to.issuer ? { issuer: incoming.to.issuer } : {}),
    ...(!kept.to.credentialId && incoming.to.credentialId ? { credentialId: incoming.to.credentialId } : {}),
  };
  return {
    ...kept,
    ...(!kept.employer && incoming.employer ? { employer: incoming.employer } : {}),
    to,
  };
}

/** Suggests one tie: one row per paper and tie, keeping the fuller claim when the same tie arrives again (D82). */
function suggestTie(
  db: DatabaseSync,
  s: NewSuggestion,
  tie: Tie,
  refusals: ReturnType<typeof refusalIndex>,
  opts: { now?: string; batch?: ReturnType<typeof suggestionBatch>; touched?: Set<number>; note?: boolean },
): "added" | "seen" | "refused" {
  const source = s.source.trim();
  const passage = s.passage.trim();
  if (!relationOf(tie.kind, tie.to.kind)) return "refused";
  const holds = opts.batch?.holds ?? sourceHolds(db);
  if (holds(source) !== null) return "refused";
  if (refusedTie(tie, refusals)) return "seen";
  if (!passageHolds(db, source, passage, holds, opts.batch)) return "refused";
  if (!tieEndsNamed(db, source, passage, tie, opts.batch, opts.note)) return "refused";

  const paper = source.split("#")[0]!;
  let fromPaper = opts.batch?.paperTies.get(paper);
  if (!fromPaper) {
    const likePaper = `${paper.replace(/[\\%_]/g, (c) => `\\${c}`)}#%`;
    fromPaper = db
      .prepare(
        `SELECT * FROM suggestions
         WHERE json_extract(what, '$.do') = 'tie'
           AND state IN ('waiting', 'yes')
           AND (from_source = ? OR from_source LIKE ? ESCAPE '\\')
         ORDER BY id`,
      )
      .all(paper, likePaper) as unknown as SuggestionRow[];
    opts.batch?.paperTies.set(paper, fromPaper);
  }
  const matches = fromPaper.filter((row) => {
    const kept = KeptChangeSchema.parse(JSON.parse(row.what));
    return kept.do === "tie" && sameTie(kept, tie, refusals.facts);
  });
  if (matches.length > 0) {
    const waiting = matches.filter((row) => row.state === "waiting");
    if (waiting.length === 1) {
      const row = waiting[0]!;
      const kept = KeptChangeSchema.parse(JSON.parse(row.what)) as Tie;
      const merged = fullerTie(kept, tie);
      if (JSON.stringify(merged) !== JSON.stringify(kept)) {
        const storedSources = JSON.parse(row.sources ?? "[]") as SuggestionSource[];
        const storedProgram =
          (db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(`sosia:suggestion/${row.id}`) as { program: string } | undefined)?.program ??
          storedSources.find((entry) => entry.program)?.program ??
          programOf(row.from_source);
        const strictlySubsumes = subsumesTie(tie, kept) && !subsumesTie(kept, tie);
        const nextWhat = strictlySubsumes ? tie : merged;
        let nextSource = row.from_source;
        let nextPassage = row.passage;
        let nextPlace = row.place;
        let nextSources = row.sources ?? "[]";
        if (strictlySubsumes) {
          nextSource = source;
          nextPassage = passage;
          nextPlace = s.place ?? null;
          nextSources = storedProgram
            ? JSON.stringify([{ source: nextSource, passage: nextPassage, place: nextPlace, change: nextWhat, program: storedProgram }])
            : "[]";
        } else if (source === row.from_source && passage === row.passage) {
          nextPlace = row.place ?? s.place ?? null;
          if (storedSources.length > 0) {
            const entries = storedSources.map((entry) =>
              entry.source === source && entry.passage === passage ? { ...entry, place: entry.place ?? nextPlace, change: nextWhat } : entry,
            );
            nextSources = JSON.stringify(entries);
          }
        } else {
          const entries: SuggestionSource[] = storedSources.length
            ? storedSources.map((entry) => ({ ...entry }))
            : [{ source: row.from_source, passage: row.passage, place: row.place, change: kept }];
          const existing = entries.find((entry) => entry.source === source && entry.passage === passage);
          if (existing) {
            existing.change = existing.change?.do === "tie" ? fullerTie(existing.change, tie) : tie;
            existing.place = existing.place ?? s.place ?? null;
          } else {
            entries.push({ source, passage, place: s.place ?? null, change: tie, ...(s.program ? { program: s.program } : {}) });
          }
          nextSources = JSON.stringify(entries);
        }
        const nextPrint = fingerprint({ source: nextSource, change: nextWhat, ...(storedProgram ? { program: storedProgram } : {}) });
        const taken = db.prepare("SELECT 1 FROM suggestions WHERE fingerprint = ? AND id <> ?").get(nextPrint, row.id);
        const finalPrint = taken ? row.fingerprint : nextPrint;
        const serializedWhat = JSON.stringify(nextWhat);
        db.prepare("UPDATE suggestions SET from_source = ?, what = ?, passage = ?, place = ?, sources = ?, fingerprint = ? WHERE id = ?").run(
          nextSource,
          serializedWhat,
          nextPassage,
          nextPlace,
          nextSources,
          finalPrint,
          row.id,
        );
        row.from_source = nextSource;
        row.what = serializedWhat;
        row.passage = nextPassage;
        row.place = nextPlace;
        row.sources = nextSources;
        row.fingerprint = finalPrint;
        opts.touched?.add(row.id);
      }
    }
    return "seen";
  }

  const now = opts.now ?? new Date().toISOString();
  const print = fingerprint({ source, change: tie, ...(s.program ? { program: s.program } : {}) });
  const serializedWhat = JSON.stringify(tie);
  const added = db
    .prepare("INSERT INTO suggestions (from_source, what, passage, place, fingerprint, made_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (fingerprint) DO NOTHING")
    .run(source, serializedWhat, passage, s.place ?? null, print, now);
  if (Number(added.changes)) {
    const id = Number(added.lastInsertRowid);
    opts.touched?.add(id);
    let storedSources = "[]";
    if (s.program) {
      noteProgram(db, `sosia:suggestion/${id}`, s.program);
      storedSources = JSON.stringify([{ source, passage, place: s.place ?? null, change: tie, program: s.program }]);
      db.prepare("UPDATE suggestions SET sources = ? WHERE id = ?").run(storedSources, id);
    }
    fromPaper.push({
      id,
      from_source: source,
      what: serializedWhat,
      passage,
      place: s.place ?? null,
      fingerprint: print,
      state: "waiting",
      made_at: now,
      decided_at: null,
      undo: null,
      sources: storedSources,
    });
  }
  return Number(added.changes) ? "added" : "seen";
}

/** suggest(), inside a write that is running. */
export function suggestIn(db: DatabaseSync, s: NewSuggestion, opts: { now?: string; batch?: ReturnType<typeof suggestionBatch>; touched?: Set<number>; note?: boolean } = {}): "added" | "seen" | "refused" {
  const change = NewKeptChangeSchema.parse(s.change);
  const passage = s.passage.trim();
  if (!passage || !s.source.trim()) return "refused";
  const refusals = opts.batch?.refusals ?? refusalIndex(db);
  if (change.do === "tie") return suggestTie(db, s, change, refusals, opts);
  if (change.kind === "certification" && change.do !== "fact" && changeKey(change, db, refusals.facts) === null) {
    // Only a no may wait for a certificate that itself still waits, and only when the no could be kept (deniedCertificate).
    const hasWaitingCert = change.do === "evidence" && change.stance === "denies" && factMatches(change, refusals.facts, { withdrawn: true }).sure.length <= 1 && (
      opts.batch?.certificates.get(certificateNameKey(change.name)) ??
      (db.prepare("SELECT * FROM suggestions WHERE state = 'waiting' AND json_extract(what, '$.kind') = 'certification'").all() as unknown as SuggestionRow[])
    ).some((row) => {
      const waits = KeptChangeSchema.parse(JSON.parse(row.what));
      return row.state === "waiting" && waits.do === "fact" && sameSuggestionIdentity(change, waits, refusals.facts);
    });
    if (!hasWaitingCert) return "refused";
  }
  if (refusedAcross(db, change, refusals, s.source.trim())) return "seen";
  if (change.do === "facet" && !interviewTurn(db, s.source)) return "refused";
  const holds = opts.batch?.holds ?? sourceHolds(db);
  if (!passageHolds(db, s.source, passage, holds, opts.batch)) return "refused";
  if (change.do === "fact" && change.kind === "certification") {
    if (change.from && change.to && change.from.slice(0, Math.min(change.from.length, change.to.length)) > change.to.slice(0, Math.min(change.from.length, change.to.length))) throw new QuestionError("Certificate earned date must not be after its expiry date");
    const rows = opts.batch?.certificates.get(certificateNameKey(change.name)) ?? (opts.batch ? [] : db.prepare("SELECT * FROM suggestions WHERE json_extract(what, '$.kind') = 'certification' ORDER BY id").all() as unknown as SuggestionRow[]);
    const matches = rows.filter((row) => { const old = KeptChangeSchema.parse(JSON.parse(row.what)); return old.do === "fact" && old.kind === "certification" && sameCertificate(normalizedDates(old) as CertificateIdentity, change); });
    // A no covers its own detail, not every later credential with that name.
    if (matches.some((row) => row.state === "yes" && sourcesOf(row).some((item) => {
      // The same detail or less, whatever way its dates were written; a skill it did not name is new.
      const old = item.change ?? KeptChangeSchema.parse(JSON.parse(row.what));
      return item.source === s.source.trim() && item.passage === passage && old.do === "fact" && certificateCovers(normalizedDates(old) as CertificateIdentity, change) && (change.skills ?? []).every((skill) => old.skills?.includes(skill));
    }))) return "seen";
    const touched = opts.touched ?? new Set<number>();
    const result = regroupCertificates(db, rows.filter((row) => row.state === "waiting"), { source: s.source.trim(), passage, place: s.place ?? null, change, ...(s.program ? { program: s.program } : {}) }, opts.now ?? new Date().toISOString(), touched);
    if (opts.batch) {
      const ids = new Set([...rows.map(r => r.id), ...touched]);
      const get = db.prepare("SELECT * FROM suggestions WHERE id = ?");
      opts.batch.certificates.set(certificateNameKey(change.name), [...ids].map(id => get.get(id) as SuggestionRow | undefined).filter((r): r is SuggestionRow => !!r));
    }
    return result;
  }
  if (s.program === "gigradar") {
    const batch=opts.batch ?? suggestionBatch(db), key=suggestionBucket(change,batch.refusals.facts), allRows=batch.waves.get(key)??[], rows=allRows.filter(row=>sameSuggestionIdentity(change,JSON.parse(row.what),batch.refusals.facts) && sourcesOf(row).every(source=>!source.change || sameSuggestionIdentity(change,source.change,batch.refusals.facts)));
    const incoming: SuggestionSource={source:s.source.trim(),passage,place:s.place??null,change,program:s.program};
    const same=(old:SuggestionSource)=>old.source===incoming.source && old.passage===incoming.passage && JSON.stringify(old.change)===JSON.stringify(change);
    if(rows.some(row=>row.state==='yes' && sourcesOf(row).some(same))) return "seen";
    // The same line of the same document, asked before the feed knew it.
    if(change.do==='fact' && (db.prepare("SELECT what FROM suggestions WHERE from_source=? AND state<>'no'").all(incoming.source) as Array<{what:string}>).some(row=>{ const old=JSON.parse(row.what) as Change; return old.do==='fact' && sameSuggestionIdentity(old,change,batch.refusals.facts) && (['summary','from','to','employer'] as const).every(field=>change[field]===undefined || change[field]===old[field]); })) return "seen";
    const known=matchingFact(change,batch.refusals.facts);
    if(known && known.confirmation_state==='owner_confirmed' && !known.invalidated_at && change.do==='fact' && change.name===known.name && (change.summary===undefined || change.summary===known.summary) && (change.from===undefined || change.from===known.valid_from) && (change.to===undefined || change.to===known.valid_to) && db.prepare("SELECT 1 FROM career_evidence WHERE target=? AND source=?").get(`node:${known.id}`,incoming.source)) return "seen";
    const waitingRows=rows.filter(row=>row.state==='waiting');
    const waiting=waitingRows.length===1?waitingRows[0]:undefined;
    if(waiting) {
      const sources=sourcesOf(waiting);
      if(!sources.some(same)) { sources.push(incoming); waiting.sources=JSON.stringify(sources); db.prepare("UPDATE suggestions SET sources=? WHERE id=?").run(waiting.sources,waiting.id); opts.touched?.add(waiting.id); }
      return "seen";
    }
    const made=db.prepare("INSERT INTO suggestions (from_source,what,passage,place,sources,fingerprint,made_at) VALUES (?,?,?,?,?,?,?)").run(incoming.source,JSON.stringify(change),passage,incoming.place,JSON.stringify([incoming]),createHash("sha256").update(JSON.stringify([key,rows.length,incoming])).digest("hex"),opts.now??new Date().toISOString());
    const row=db.prepare("SELECT * FROM suggestions WHERE id=?").get(made.lastInsertRowid) as SuggestionRow;
    allRows.push(row); batch.waves.set(key,allRows); opts.touched?.add(row.id); return "added";
  }
  const before = askedBefore(db, { source: s.source, change }, refusals.facts, holds);
  // A no on a fact covers a reworded summary too (D23); other kinds of change compare their own words.
  if (before) {
    if (before.row.state !== "no") return "seen";
    const kept = before.kept;
    if (JSON.stringify(kept) === JSON.stringify(change)) return "seen";
    if (kept.do === "fact" && change.do === "fact" && sameFactExceptSummary(kept, change, refusals.facts)) return "seen";
  }
  // A waiting scoped row without an employer gains it when only one waiting row can be meant (D23).
  if (change.do === "fact" && SCOPED.has(change.kind) && change.employer && holds(s.source.trim()) === null) {
    const scopedKey = `${change.kind}:${careerNodeKey(change.kind, change.name)}`;
    let scopedRows: SuggestionRow[];
    if (opts.batch) {
      if (!opts.batch.waitingScoped) {
        const map = new Map<string, SuggestionRow[]>();
        const addScopedRow = (k: string, row: SuggestionRow): void => {
          const list = map.get(k) ?? [];
          if (!list.includes(row)) list.push(row);
          map.set(k, list);
        };
        const allWaiting = db
          .prepare("SELECT * FROM suggestions WHERE state = 'waiting' AND json_extract(what, '$.do') = 'fact' AND json_extract(what, '$.kind') IN ('role', 'project', 'outcome') ORDER BY id")
          .all() as unknown as SuggestionRow[];
        for (const row of allWaiting) {
          const parsed = KeptChangeSchema.parse(JSON.parse(row.what));
          if (parsed.do !== "fact") continue;
          addScopedRow(`${parsed.kind}:${careerNodeKey(parsed.kind, parsed.name)}`, row);
          if (parsed.kind === "role") {
            const glued = gluedRoleIdentity(parsed, refusals.facts);
            if (glued) addScopedRow(`role:${glued.key}`, row);
          }
        }
        opts.batch.waitingScoped = map;
      }
      scopedRows = opts.batch.waitingScoped.get(scopedKey) ?? [];
    } else {
      scopedRows = (
        db
          .prepare("SELECT * FROM suggestions WHERE state = 'waiting' AND json_extract(what, '$.do') = 'fact' AND json_extract(what, '$.kind') = ? ORDER BY id")
          .all(change.kind) as unknown as SuggestionRow[]
      );
    }
    const candidates = scopedRows
      .filter((row) => sourcesOf(row).every((src) => holds(src.source) === null))
      .map((row) => ({ row, change: KeptChangeSchema.parse(JSON.parse(row.what)) }));
    let localStates: ReturnType<typeof statesFor> | null = opts.batch?.states ?? null;
    const visible = (nodeId: number): boolean => {
      localStates ??= statesFor(db, holds);
      if (opts.batch) opts.batch.states = localStates;
      const st = localStates({ nodeId }).state;
      return st !== "held" && st !== "denied";
    };
    const meant = oneMeant(change, candidates, refusals.facts, { visible });
    if (meant) {
      const row = meant.row;
      const kept = meant.change as Extract<Change, { do: "fact" }>;
      // Attach only the employer; never overwrite the row's other words or its fingerprint.
      const nextChange: Extract<Change, { do: "fact" }> = { ...kept, employer: change.employer };
      const incomingSource: SuggestionSource = {
        source: s.source.trim(),
        passage,
        place: s.place ?? null,
        change,
        ...(s.program ? { program: s.program } : {}),
      };
      const existingSources = sourcesOf(row, kept).map((entry) => ({ ...entry }));
      const samePassage = existingSources.find((entry) => entry.source === incomingSource.source && entry.passage === incomingSource.passage);
      if (samePassage) {
        samePassage.place = samePassage.place ?? incomingSource.place;
        samePassage.change =
          existingSources.length === 1
            ? nextChange
            : samePassage.change?.do === "fact"
              ? { ...samePassage.change, employer: change.employer }
              : nextChange;
      } else {
        existingSources.push(incomingSource);
      }
      const serializedWhat = JSON.stringify(nextChange);
      const serializedSources = JSON.stringify(existingSources);
      db.prepare("UPDATE suggestions SET what = ?, sources = ? WHERE id = ?").run(serializedWhat, serializedSources, row.id);
      row.what = serializedWhat;
      row.sources = serializedSources;
      opts.touched?.add(row.id);
      return "seen";
    }
  }
  const basePrint = fingerprint({ source: s.source, change });
  const partialCollision =
    !before &&
    Boolean(
      db
        .prepare("SELECT 1 FROM suggestions WHERE fingerprint = ? AND state = 'no' AND json_extract(undo, '$.refusal.said') IS NOT NULL")
        .get(basePrint),
    );
  const print =
    before || partialCollision
      ? createHash("sha256").update(JSON.stringify([basePrint, change])).digest("hex")
      : basePrint;
  const now = opts.now ?? new Date().toISOString();
  const serializedWhat = JSON.stringify(change);
  const added = db
    .prepare("INSERT INTO suggestions (from_source, what, passage, place, fingerprint, made_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (fingerprint) DO NOTHING")
    .run(s.source.trim(), serializedWhat, passage, s.place ?? null, print, now);
  if (Number(added.changes)) {
    const id = Number(added.lastInsertRowid);
    opts.touched?.add(id);
    let storedSources = "[]";
    if (s.program) {
      noteProgram(db, `sosia:suggestion/${id}`, s.program);
      storedSources = JSON.stringify([{ source: s.source.trim(), passage, place: s.place ?? null, change, program: s.program }]);
      db.prepare("UPDATE suggestions SET sources = ? WHERE id = ?").run(storedSources, id);
    }
    if (opts.batch?.waitingScoped && change.do === "fact" && SCOPED.has(change.kind)) {
      const inserted: SuggestionRow = {
        id,
        from_source: s.source.trim(),
        what: serializedWhat,
        passage,
        place: s.place ?? null,
        fingerprint: print,
        state: "waiting",
        undo: null,
        made_at: now,
        decided_at: null,
        sources: storedSources,
      };
      const addScoped = (k: string): void => {
        const list = opts.batch!.waitingScoped!.get(k) ?? [];
        if (!list.includes(inserted)) list.push(inserted);
        opts.batch!.waitingScoped!.set(k, list);
      };
      addScoped(`${change.kind}:${careerNodeKey(change.kind, change.name)}`);
      if (change.kind === "role") {
        const glued = gluedRoleIdentity(change, refusals.facts);
        if (glued) addScoped(`role:${glued.key}`);
      }
    }
  }
  return Number(added.changes) ? "added" : "seen";
}

/** Takes away what still waits from one turn: nothing was decided, so it is no refusal and may be suggested again. The ones with a yes are given back. */
export function withdraw(db: DatabaseSync, source: string): { withdrawn: number; yes: number[] } {
  const matching = (db.prepare("SELECT * FROM suggestions WHERE state IN ('waiting', 'yes') ORDER BY id").all() as unknown as SuggestionRow[]).filter((row) => sourcesOf(row).some((item) => item.source === source));
  const hasUndone = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'undone'").get());
  const dropUndone = hasUndone ? db.prepare("DELETE FROM undone WHERE suggestion_id = ?") : null;
  let withdrawn = 0;
  for (const row of matching) if (row.state === "waiting") {
    dropUndone?.run(row.id);
    withdrawn += Number(db.prepare("DELETE FROM suggestions WHERE id = ?").run(row.id).changes);
  }
  return { withdrawn, yes: matching.filter((row) => row.state === "yes").map((row) => row.id) };
}

/** A row of the suggestions table, as src/career-cards.ts reads it too. */
export type SuggestionRow = { id: number; from_source: string; what: string; passage: string; place: string | null; fingerprint: string; state: SuggestionState; undo: string | null; made_at: string; decided_at: string | null; sources?: string; accepted_by?: "owner" | "auto" | null };
export interface SuggestionSource { program?: string; source: string; passage: string; place: string | null; change?: Change }
export function sourcesOf(row: SuggestionRow, parsedOwn?: Change): SuggestionSource[] {
  const stored = JSON.parse(row.sources ?? "[]") as SuggestionSource[], own = (): Change => parsedOwn ?? KeptChangeSchema.parse(JSON.parse(row.what));
  if (stored.length === 1) return [{ ...stored[0]!, change: stored[0]!.change ?? own() }];
  return stored.length ? stored : [{ source: row.from_source, passage: row.passage, place: row.place, change: own() }];
}

type CertificateFact = Extract<Change, { do: "fact" }>;
/** The source that says most of a certificate goes first, whichever came first. */
const byDetail = (a: { change: CertificateFact; source: string }, b: { change: CertificateFact; source: string }): number => {
  const precision = ({ change }: { change: CertificateFact }) => [change.issuer, change.credentialId, change.from, change.to].reduce<number>((n, field) => n + (field ? 100 + field.length : 0), 0);
  return precision(b) - precision(a) || certificateKey(a.change).localeCompare(certificateKey(b.change)) || a.source.localeCompare(b.source);
};
/** Two sources of one certificate as one: the most detail either gives, and the skills of both. */
function together(a: CertificateFact, b: CertificateFact): CertificateFact {
  const both = exactCertificate(normalizedDates(a) as CertificateFact, normalizedDates(b) as CertificateFact);
  if (both.skills || b.skills) both.skills = [...new Set([...(both.skills ?? []), ...(b.skills ?? [])])];
  return both;
}

/** What a suggestion says as far as it may be shown. */
export interface Said {
  change: Change;
  /** The source it is shown from: the first one, or the first that does not wait. */
  from: SuggestionSource;
  /** Every source that does not wait. */
  sources: SuggestionSource[];
  /** Set when another source of it waits. */
  waits?: true;
}

/**
 * What a suggestion says and who says it, without the sources that wait. Whoever shows, matches or stores what a
 * suggestion says asks here, never the row. When one of several waits, its words may be in what they say together
 * (`row.what`), so only the free ones speak, whichever came first: those of a certificate are put together again.
 * Null when all wait, and when no free one kept its own words (rows from before that): nothing tells them apart.
 */
export function saidFreely(row: SuggestionRow, holds: Holds): Said | null {
  const own = KeptChangeSchema.parse(JSON.parse(row.what)), all = sourcesOf(row, own), sources = all.filter((source) => holds(source.source) === null);
  if (!sources.length) return null;
  if (sources.length === all.length) return { change: own, from: { source: row.from_source, passage: row.passage, place: row.place }, sources };
  const speak = sources.filter((source): source is SuggestionSource & { change: Change } => source.change !== undefined);
  const from = speak.find((source) => source.source === row.from_source) ?? speak[0];
  if (!from) return null;
  if (own.do !== "fact" || own.kind !== "certification") return { change: from.change, from, sources, waits: true };
  return { change: (speak as Array<SuggestionSource & { change: CertificateFact }>).sort(byDetail).map((source) => source.change).reduce(together), from, sources, waits: true };
}
/** saidFreely() for a yes, which needs something to say. */
function freely(row: SuggestionRow, holds: Holds): Said {
  const said = saidFreely(row, holds);
  if (!said) throw new DecisionError("decided", `Suggestion ${row.id} comes from a recording that is held. Let the recording in first`);
  return said;
}

/** Reconsider only undecided sources: a sparse source must not choose a giver
 * just because that giver arrived first. Original source changes let it split
 * back out when a second incompatible credential arrives later. */
function regroupCertificates(db: DatabaseSync, waiting: SuggestionRow[], incoming: SuggestionSource & { change: Extract<Change, { do: "fact" }> }, now: string, touched = new Set<number>()): "added" | "seen" {
  type Part = SuggestionSource & { row?: SuggestionRow };
  /** What is grouped: one source with its own words, or an older row whose sources kept none, which stays whole. */
  type Unit = { change: CertificateFact; source: string; parts: Part[] };
  const rows = waiting.filter((row) => {
    const c = KeptChangeSchema.parse(JSON.parse(row.what));
    return c.do === "fact" && c.kind === "certification" && sameCertificate({ name: c.name }, { name: incoming.change.name });
  });
  const units = rows.flatMap((row): Unit[] => {
    const parts: Part[] = sourcesOf(row).map((source) => ({ ...source, row }));
    // What they say together is never written down as what one of them said: another of them may be held later.
    if (parts.some((part) => !part.change)) return [{ change: KeptChangeSchema.parse(JSON.parse(row.what)) as CertificateFact, source: row.from_source, parts }];
    return parts.map((part) => ({ change: part.change as CertificateFact, source: part.source, parts: [part] }));
  });
  if (units.some((unit) => unit.parts.some((part) => part.source === incoming.source && part.passage === incoming.passage && certificateCovers(normalizedDates(part.change ?? unit.change) as CertificateIdentity, incoming.change)))) return "seen";
  units.push({ change: incoming.change, source: incoming.source, parts: [incoming] });
  units.sort(byDetail);
  const groups: Array<{ change: CertificateFact; parts: Part[] }> = [];
  const onFile = activeCertificates(db);
  for (const unit of units) {
    const change = normalizedDates(unit.change) as CertificateFact;
    const matches = groups.filter((group) => sameCertificate(normalizedDates(group.change) as CertificateIdentity, change));
    const known = onFile.filter((node) => sameCertificate(node, change));
    if (matches.length === 1 && known.length <= 1 && (!known[0] || sameCertificate(normalizedDates(matches[0]!.change) as CertificateIdentity, known[0]))) {
      const group = matches[0]!;
      group.change = together(group.change, change);
      group.parts.push(...unit.parts);
    } else groups.push({ change: unit.change, parts: [...unit.parts] });
  }
  const used = new Set<number>();
  let added = false;
  for (const group of groups) {
    // Keep a stable waiting id when its source still belongs to this group.
    const row = group.parts.map((part) => part.row).find((row) => row && !used.has(row.id));
    const first = group.parts.find((part) => part.source === row?.from_source) ?? group.parts[0]!;
    const sources = group.parts.map(({ row: _row, ...source }) => source);
    let print = createHash("sha256").update(JSON.stringify([certificateKey(group.change), first.source, first.passage])).digest("hex");
    // An answered ask from the same words keeps its own row.
    const taken = db.prepare("SELECT 1 FROM suggestions WHERE fingerprint = ? AND id IS NOT ?");
    while (taken.get(print, row?.id ?? null)) print = createHash("sha256").update(JSON.stringify([print, group.change])).digest("hex");
    if (row) {
      used.add(row.id); touched.add(row.id);
      db.prepare("UPDATE suggestions SET from_source = ?, what = ?, passage = ?, place = ?, sources = ?, fingerprint = ? WHERE id = ?").run(first.source, JSON.stringify(group.change), first.passage, first.place, JSON.stringify(sources), print, row.id);
      if (first.program) noteProgram(db, `sosia:suggestion/${row.id}`, first.program);
    } else {
      const made = db.prepare("INSERT INTO suggestions (from_source, what, passage, place, sources, fingerprint, made_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(first.source, JSON.stringify(group.change), first.passage, first.place, JSON.stringify(sources), print, now);
      const id = Number(made.lastInsertRowid);
      touched.add(id);
      if (first.program) noteProgram(db, `sosia:suggestion/${id}`, first.program);
    }
    if (group.parts.includes(incoming)) added = group.parts.length === 1;
  }
  const hasUndone = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'undone'").get());
  const dropUndone = hasUndone ? db.prepare("DELETE FROM undone WHERE suggestion_id = ?") : null;
  for (const row of rows) if (!used.has(row.id)) {
    dropUndone?.run(row.id);
    db.prepare("DELETE FROM piece_origin WHERE piece = ?").run(`sosia:suggestion/${row.id}`);
    db.prepare("DELETE FROM suggestions WHERE id = ?").run(row.id);
  }
  return added ? "added" : "seen";
}
const toSuggestion = (row: SuggestionRow): Suggestion => ({
  id: row.id,
  source: row.from_source,
  change: KeptChangeSchema.parse(JSON.parse(row.what)),
  passage: row.passage,
  place: row.place,
  fingerprint: row.fingerprint,
  state: row.state,
  madeAt: row.made_at,
  decidedAt: row.decided_at,
  ...(sourcesOf(row).length > 1 ? { sources: sourcesOf(row) } : {}),
});

/** The suggestions, oldest first. */
export function listSuggestions(db: DatabaseSync, state?: SuggestionState): Suggestion[] {
  const rows = (state
    ? db.prepare("SELECT * FROM suggestions WHERE state = ? ORDER BY id").all(state)
    : db.prepare("SELECT * FROM suggestions ORDER BY id").all()) as unknown as SuggestionRow[];
  return rows.map(toSuggestion);
}

type Row = Record<string, string | number | null>;
/** What a yes changed, kept in the suggestion until it is taken back. */
interface Marked {
  id: number;
  owner_confirmed: number;
  stance: string | null;
  /** Left out in a yes from before a test could take over a passage that was on file as something else. */
  source_kind?: string;
}

/** What a yes to a tie changed, kept in the suggestion until it is taken back. */
interface EdgeUndo {
  id: number;
  /** The edge's row before the yes; null when the yes made it. */
  was: Row | null;
  fromId: number;
  toId: number;
  added: number[];
  marked: Marked[];
}

interface Undo {
  forgotten?: boolean;
  /** Counts every yes, so a yes taken back knows whether a later one changed the same fact. */
  seq: number;
  /** Omitted on a tie yes so taking back an earlier fact yes is never blocked by a later tie yes. */
  nodeId?: number;
  /** The fact's row before the yes; null when the yes made it. */
  node?: Row | null;
  yes?: Row | null;
  /** What had put it on file before this yes was forgotten since (yes-went.ts): the fact goes with it. `node` still tells what stood there. */
  nothing?: true;
  /** A yes to a tie: the edge it made or updated, and the evidence it added or marked. */
  edge?: EdgeUndo;
  /** The evidence the yes added: all a take-back removes. */
  added?: number[];
  /** Evidence links created by this yes; pre-existing links are left alone. */
  certificateEdges?: number[];
  /** Links to an employer this yes closed, opened, confirmed or made, with copies in `added`; `was` is undefined when a yes made the edge. */
  employerEdges?: EmployerEdge[];
  /** Employer created as `proposed` when not yet on file, with this yes's copied evidence ids. */
  madeEmployer?: MadeEmployer;
  /** Evidence that was there before and that the yes marked, as it was. No passages: a held passage must not live on here. */
  marked?: Marked[];
  /** Pairs of ids: a fact this yes is about, and one of the same name that was held then. Once both show, same-name.ts asks whether they are one. */
  beside?: Array<[number, number]>;
  /** The certificates on file this one could have been, when the owner said that it is another one. */
  apart?: number[];
  /** The owner's marks on a held fact that went onto the one this yes made beside it (own-marks.ts). */
  carried?: Carried[];
  /** Written before `added`: every piece of evidence before the yes, passages included. Read only to take an old yes back. */
  evidence?: Row[];
  /** What the yes set aside. */
  setAside: number[];
  change: Change;
  /** What of `change` was filled in from the record: neither the suggestion nor the owner gave it. */
  filed?: string[];
  /** A yes to words on a facet: how the facet stood before, without its words. What the yes added is in `change`. */
  facet?: { had: Pick<CareerFacetValue, "status" | "source" | "updatedAt"> | null };
}

const one = (db: DatabaseSync, sql: string, ...args: Array<string | number | null>): Row | null => {
  const row = db.prepare(sql).get(...args) as Row | undefined;
  return row ? { ...row } : null;
};
const many = (db: DatabaseSync, sql: string, ...args: Array<string | number | null>): Row[] => (db.prepare(sql).all(...args) as Row[]).map((row) => ({ ...row }));

function waitingRow(db: DatabaseSync, id: number): SuggestionRow {
  const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
  if (!row) throw new DecisionError("not_found", `No suggestion ${id}`);
  if (row.state !== "waiting") throw new DecisionError("decided", `Suggestion ${id} was decided already (${row.state})`);
  return row;
}

/** What waits as the owner may answer it. A page opened before a recording was held can still send its yes: nothing is stored, and it waits as before. */
function waitingFreely(db: DatabaseSync, id: number, holds: Holds): { row: SuggestionRow; own: Change } {
  const row = waitingRow(db, id);
  return { row, own: freely(row, holds).change };
}

/** One no. It covers what the owner could read: what a source that waits says stays open. */
export function refuseOneIn(db: DatabaseSync, id: number, now: string, holds: Holds, opts: { line?: LineRefusal; facts?: ReturnType<typeof factIdentities> } = {}): void {
  refuseOne(db, id, now, holds, opts);
}

/** One no. It covers what the owner could read: what a source that waits says stays open. */
function refuseOne(db: DatabaseSync, id: number, now: string, holds: Holds, opts: { line?: LineRefusal; facts?: ReturnType<typeof factIdentities> } = {}): void {
  const row = waitingRow(db, id), said = saidFreely(row, holds);
  const part = said && said.sources.length < sourcesOf(row).length ? { change: said.change, sources: said.sources.map(({ source, change }) => ({ source, ...(change ? { change } : {}) })) } : undefined;
  recordRefusal(db, id, now, { ...opts, ...(part ? { said: part } : {}) });
}

/** The kind of source a passage comes from: a document, or what the fact already says of that source. */
function sourceKindOf(db: DatabaseSync, target: string, source: string): CareerEvidence["sourceKind"] {
  if (DOCUMENT.test(source)) return "document";
  // A commit is something to show (proof 3).
  if (COMMIT.test(source)) return "repo";
  // The owner typed it, in answer to a question or directly as their own fact.
  if (source.startsWith("sosia:owner/") || interviewTurn(db, source)) return "owner";
  const known = db.prepare("SELECT source_kind FROM career_evidence WHERE target = ? AND source = ? ORDER BY id LIMIT 1").get(target, source) as { source_kind: CareerEvidence["sourceKind"] } | undefined;
  return known?.source_kind ?? "document";
}

/** Puts one fact and its evidence back in the index by the rules of indexFacts (import-gigradar.ts). */
export function reindexFact(db: DatabaseSync, nodeId: number, evidenceIds: Iterable<number>): void {
  reindex(db, nodeId, evidenceIds);
}

/** Puts one fact and its evidence back in the index by the rules of indexFacts (import-gigradar.ts). */
const reindex = (db: DatabaseSync, nodeId: number, evidenceIds: Iterable<number>): void => reindexFacts(db, [nodeId], evidenceIds);
/** reindex() for several facts at once. `evidenceIds`: evidence that may have gone since. */
function reindexFacts(db: DatabaseSync, nodeIds: Iterable<number>, evidenceIds: Iterable<number>): void {
  const ids = [...nodeIds];
  const extra = [...evidenceIds];
  if (!ids.length && !extra.length) return;
  const nodes = JSON.stringify(ids);
  const evidence = ids.length
    ? (db.prepare("SELECT id, source FROM career_evidence WHERE target IN (SELECT 'node:' || value FROM json_each(?)) ORDER BY id").all(nodes) as Array<{ id: number; source: string }>)
    : [];
  const links = [...ids.map((id) => `sosia:fact/${id}`), ...new Set([...extra, ...evidence.map((item) => item.id)].map((id) => `sosia:evidence/${id}`))];
  // In one pass: a link has no index here, so each one on its own would read the whole table.
  db.prepare("DELETE FROM find_index WHERE link IN (SELECT value FROM json_each(?))").run(JSON.stringify(links));
  if (!ids.length) return;
  db.prepare("INSERT INTO find_index (text, link, kind) SELECT name || ' ' || COALESCE(summary, '') || CASE WHEN kind = 'certification' THEN ' certificate certificates ' || COALESCE(json_extract(attributes, '$.issuer'), '') ELSE '' END, 'sosia:fact/' || id, 'fact' FROM career_nodes WHERE id IN (SELECT value FROM json_each(?)) AND invalidated_at IS NULL").run(nodes);
  const holds = evidenceHolds(db);
  db.prepare(
    `INSERT INTO find_index (text, link, kind)
       SELECT e.passage, 'sosia:evidence/' || e.id, 'evidence' FROM career_evidence e
       WHERE e.id IN (SELECT value FROM json_each(?))
         AND NOT EXISTS (SELECT 1 FROM career_nodes n WHERE e.target = 'node:' || n.id AND n.invalidated_at IS NOT NULL)`,
  ).run(JSON.stringify(evidence.filter((item) => holds(item) === null).map((item) => item.id)));
}

const said = (change: Change, leaves: Leaves | null): string => {
  switch (change.do) {
    case "level":
      return `${change.name} at ${change.level} level`;
    case "test": {
      if (!leaves || leaves.level === change.level) return `${change.name} at ${change.level} level, shown by a passed test (${change.test})`;
      // The skill is at another level than the test: only the test was passed at this one.
      return `${change.name}${leaves.said ? ` at ${leaves.level} level;` : ":"} a test was passed at ${change.level} level (${change.test})`;
    }
    case "evidence":
      return `${change.name}: ${change.stance === "denies" ? "no" : "yes"}`;
    case "fact":
      return change.name;
    case "facet":
      return `${change.name}, ${change.facet}`;
    case "tie":
      return `${change.name} and ${change.to.name}`;
  }
};

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** Clears undone rows with this suggestion's print — and any undone row saying the same (including D82 sameTie) — when the owner says yes (D81). */
function clearUndone(
  db: DatabaseSync,
  row: Pick<SuggestionRow, "id" | "fingerprint">,
  change: Change,
  kept: Change = change,
  facts?: FactIdentities,
): void {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'undone'").get()) return;
  const prints = new Set<string>([row.fingerprint, undonePrint(change), undonePrint(kept)]);
  for (const found of db.prepare("SELECT print FROM undone WHERE suggestion_id = ?").all(row.id) as Array<{ print: string }>) {
    prints.add(found.print);
  }
  db.prepare("DELETE FROM undone WHERE print IN (SELECT value FROM json_each(?))").run(JSON.stringify([...prints]));
  const remaining = db
    .prepare("SELECT u.suggestion_id, u.print, s.what FROM undone u JOIN suggestions s ON s.id = u.suggestion_id")
    .all() as Array<{ suggestion_id: number; print: string; what: string }>;
  if (!remaining.length) return;
  const resolved = facts ?? factIdentities(db);
  const extraPrints = new Set<string>();
  const matchesCleared = (other: Change, print: string, target: Change): boolean => {
    if (!saysTheSame(other, target, resolved)) return false;
    if (print !== undonePrint(other)) {
      // Preserve synthetic/legacy prints in tests and cross-stay isolation when a dated tie is accepted
      // against an undated-tie heir holding prints moved from other stays (e.g., 2009 vs 2014).
      if (!SHA256_HEX.test(print)) return false;
      if (other.do === "tie" && !other.to.from && target.do === "tie" && Boolean(target.to.from)) return false;
    }
    return true;
  };
  for (const item of remaining) {
    let other: Change;
    try {
      other = KeptChangeSchema.parse(JSON.parse(item.what));
    } catch {
      continue;
    }
    if (matchesCleared(other, item.print, change) || (kept !== change && matchesCleared(other, item.print, kept))) {
      extraPrints.add(item.print);
    }
  }
  if (extraPrints.size) {
    db.prepare("DELETE FROM undone WHERE print IN (SELECT value FROM json_each(?))").run(JSON.stringify([...extraPrints]));
  }
}

/** Records a new undone row when the owner takes back their own yes, so later passes skip it (rt-67). */
function noteOwnerTakeBackUndone(db: DatabaseSync, row: SuggestionRow, change: Change, press: string, now: string): void {
  if (row.accepted_by === "auto") return;
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'undone'").get()) return;
  const print = undonePrint(change);
  db.prepare('INSERT OR REPLACE INTO undone (suggestion_id, print, press, "by", undone_at) VALUES (?, ?, ?, \'owner\', ?)').run(row.id, print, press, now);
}

/** Puts newly added free evidence on an edge into find_index. */
function reindexEdgeEvidence(db: DatabaseSync, edgeId: number, evidenceIds: readonly number[]): void {
  if (!evidenceIds.length) return;
  const links = evidenceIds.map((id) => `sosia:evidence/${id}`);
  db.prepare("DELETE FROM find_index WHERE link IN (SELECT value FROM json_each(?))").run(JSON.stringify(links));
  const edge = db.prepare("SELECT invalidated_at FROM career_edges WHERE id = ?").get(edgeId) as { invalidated_at: string | null } | undefined;
  if (!edge || edge.invalidated_at !== null) return;
  const holds = evidenceHolds(db);
  const rows = db
    .prepare("SELECT id, source FROM career_evidence WHERE target = ? AND id IN (SELECT value FROM json_each(?))")
    .all(`edge:${edgeId}`, JSON.stringify(evidenceIds)) as Array<{ id: number; source: string }>;
  const free = rows.filter((item) => holds(item) === null).map((item) => item.id);
  if (!free.length) return;
  db.prepare(
    "INSERT INTO find_index (text, link, kind) SELECT passage, 'sosia:evidence/' || id, 'evidence' FROM career_evidence WHERE id IN (SELECT value FROM json_each(?))",
  ).run(JSON.stringify(free));
}

/**
 * Accepts a tie suggestion inside a running write transaction: resolves both
 * ends on file, creates or reuses the edge (only the owner revives a withdrawn
 * one), attaches free source passages (marking copies in `piece_copy`) plus the
 * owner row when `by === "owner"`, runs `holdEvidence`, indexes edge evidence,
 * and saves an undo entry without `nodeId`.
 */
export function acceptTie(
  db: DatabaseSync,
  row: SuggestionRow,
  tie: Tie,
  now: string,
  by: "owner" | "auto" = "owner",
  opts: { holds?: Holds; answer?: string; nearId?: number; farId?: number } = {},
): { id: number; link: string } {
  const rel = relationOf(tie.kind, tie.to.kind);
  if (!rel) throw new DecisionError("decided", "These two kinds have no tie");
  const holds = opts.holds ?? sourceHolds(db);
  const sources = sourcesOf(row).filter((source) => holds(source.source) === null);
  if (!sources.length) throw new DecisionError("decided", `Suggestion ${row.id} comes from a held source. Let it in first`);

  const facts = factIdentities(db);
  const states = statesFor(db, holds);
  const visible = (nodeId: number): boolean => {
    const st = states({ nodeId }).state;
    return st !== "held" && st !== "denied";
  };
  const picked = opts.nearId === undefined ? undefined : facts.byId.get(opts.nearId)?.[0]?.row;
  const near =
    opts.nearId === undefined
      ? endOnFile({ kind: tie.kind, name: tie.name, ...(tie.employer ? { employer: tie.employer } : {}) }, facts, { visible })
      : picked && !picked.invalidated_at && picked.kind === tie.kind && visible(picked.id) ? picked : "none";
  if (near === "none") throw new DecisionError("not_found", `${tie.name} is not on file yet`);
  if (near === "several") throw new DecisionError("decided", `${tie.name}: which stay?`);
  let far: ReturnType<typeof endOnFile>;
  if (opts.farId !== undefined) {
    const picked = facts.byId.get(opts.farId)?.[0]?.row;
    if (picked && !picked.invalidated_at && picked.kind === tie.to.kind && visible(picked.id)) {
      far = tie.to.kind === "certification" ? (certRowMatchesTieEnd(picked, tie.to, { versions: true }) ? picked : "none") : picked;
    } else {
      far = "none";
    }
  } else {
    far = endOnFile(tie.to, facts, { visible });
  }
  if (far === "none") throw new DecisionError("not_found", `${tie.to.name} is not on file yet`);
  if (far === "several") throw new DecisionError("decided", `${tie.to.name}: which stay?`);

  const fromId = rel.fromNear ? near.id : far.id;
  const toId = rel.fromNear ? far.id : near.id;
  const existing = liveEdge(db, near.id, far.id, rel.relation);
  if (existing?.invalidatedAt && by !== "owner") {
    throw new DecisionError("decided", "This tie was withdrawn; only the owner can bring it back");
  }
  const was = existing ? one(db, "SELECT * FROM career_edges WHERE id = ?", existing.id) : null;
  const edge =
    existing ??
    linkCareerNodes({ fromId, toId, relation: rel.relation, confirmationState: by === "owner" ? "owner_confirmed" : "proposed" }, { db, now });
  if (by === "owner") {
    db.prepare("UPDATE career_edges SET invalidated_at = NULL, confirmation_state = 'owner_confirmed', updated_at = ? WHERE id = ?").run(now, edge.id);
  }

  const edgeTarget = `edge:${edge.id}`;
  const evidenceBefore = many(db, "SELECT id, owner_confirmed, stance, source_kind FROM career_evidence WHERE target = ? ORDER BY id", edgeTarget) as unknown as Marked[];
  const had = new Map(evidenceBefore.map((item) => [Number(item.id), item]));
  const from = sources[0]!;
  const program =
    (db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(`sosia:suggestion/${row.id}`) as { program: string } | undefined)?.program ??
    programOf(from.source);
  if (!was && program) noteProgram(db, `sosia:edge/${edge.id}`, program);

  const onEdge = { edgeId: edge.id };
  for (const source of madeForYes(row) ? [] : sources) {
    const passage = source.passage.trim();
    const evidence = addCareerEvidence(
      onEdge,
      { sourceKind: sourceKindOf(db, edgeTarget, source.source), source: source.source, passage, ownerConfirmed: by === "owner" },
      { db, now },
    );
    if (!had.has(evidence.id)) {
      evidence.id = sameEvidence(db, evidence.id, "own", [row.id], "words");
      const sourceProgram = source.program ?? programOf(source.source) ?? (JSON.parse(row.sources ?? "[]").length ? null : program);
      if (sourceProgram) noteProgram(db, `sosia:evidence/${evidence.id}`, sourceProgram);
    }
  }
  if (by === "owner") {
    const answer = opts.answer;
    const ownerEvidence = addCareerEvidence(
      onEdge,
      {
        sourceKind: "owner",
        source: `sosia:suggestion/${row.id}`,
        passage: `The owner said it on ${now.slice(0, 10)}: ${said(tie, null)}.${answer ? ` In their words: "${answer}"` : ""}`,
        stance: "affirms",
      },
      { db, now },
    );
    if (!had.has(ownerEvidence.id)) ownerEvidence.id = sameEvidence(db, ownerEvidence.id, "own", [row.id]);
    if (program && !had.has(ownerEvidence.id)) noteProgram(db, `sosia:evidence/${ownerEvidence.id}`, program);
  }

  const afterRows = many(db, "SELECT id, owner_confirmed, stance, source_kind FROM career_evidence WHERE target = ?", edgeTarget) as unknown as Marked[];
  const added = afterRows.map((item) => Number(item.id)).filter((id) => !had.has(id));
  const afterMap = new Map(afterRows.map((item) => [Number(item.id), item]));
  const marked = evidenceBefore.filter((item) => {
    const later = afterMap.get(Number(item.id));
    return later && (later.owner_confirmed !== item.owner_confirmed || later.stance !== item.stance || later.source_kind !== item.source_kind);
  });

  if (added.length) {
    holdEvidence(db, added);
    reindexEdgeEvidence(db, edge.id, added);
  }

  const undo: Undo = {
    seq: nextSeq(db),
    setAside: [],
    change: tie,
    edge: { id: edge.id, was, fromId: edge.fromId, toId: edge.toId, added, marked },
  };
  db.prepare("UPDATE suggestions SET state = 'yes', decided_at = ?, undo = ?, accepted_by = ? WHERE id = ?").run(now, JSON.stringify(undo), by, row.id);
  if (by === "owner") clearUndone(db, row, tie, tie, facts);
  return { id: row.id, link: `sosia:edge/${edge.id}` };
}

/**
 * The owner's yes to their own words on one facet: the words go after what is
 * on file, and count as the owner's evidence. It does not confirm the thing
 * itself: they said words about one side of it, not that all of it is right.
 */
function acceptFacet(db: DatabaseSync, row: SuggestionRow, change: Extract<Change, { do: "facet" }>, now: string): { id: number; link: string } {
  const node = one(db, "SELECT * FROM career_nodes WHERE kind = ? AND key = ? AND invalidated_at IS NULL", change.kind, changeKey(change, db));
  // Never by name: it can be one that only a held source gives.
  if (!node) throw new DecisionError("not_found", "What these words are about is not in the record now");
  const nodeId = Number(node.id);
  const before = listCareerFacets(nodeId, { db }).find((facet) => facet.facet === change.facet) ?? null;
  const had = new Set(many(db, "SELECT id FROM career_evidence WHERE target = ?", `node:${nodeId}`).map((item) => Number(item.id)));
  saveCareerFacet({ nodeId, facet: change.facet, status: "answered", value: joinWords(before?.value, change.value), source: row.from_source }, { db, now });
  addCareerEvidence({ nodeId }, { sourceKind: "owner", source: row.from_source, passage: row.passage }, { db, now });
  const after = many(db, "SELECT id FROM career_evidence WHERE target = ?", `node:${nodeId}`).map((item) => Number(item.id));
  const undo: Undo = { seq: nextSeq(db), nodeId, node, yes: null, added: after.filter((id) => !had.has(id)), marked: [], setAside: [], change, facet: { had: before && { status: before.status, source: before.source, updatedAt: before.updatedAt } } };
  db.prepare("UPDATE suggestions SET state = 'yes', decided_at = ?, undo = ?, accepted_by = 'owner' WHERE id = ?").run(now, JSON.stringify(undo), row.id);
  clearUndone(db, row, change);
  return { id: row.id, link: `sosia:fact/${nodeId}` };
}

/** After the yeses of one transaction, once for all of them: what they added is held or not, and their facts are in the index. */
function indexYeses(db: DatabaseSync, ids: readonly number[]): void {
  const undos = (db.prepare("SELECT undo FROM suggestions WHERE id IN (SELECT value FROM json_each(?))").all(JSON.stringify(ids)) as Array<{ undo: string }>).map((row) => JSON.parse(row.undo) as Undo);
  holdEvidence(
    db,
    undos.flatMap((undo) => [
      ...(undo.added ?? []),
      ...(undo.edge?.added ?? []),
      ...(undo.employerEdges?.flatMap((edge) => edge.added ?? []) ?? []),
      ...(undo.madeEmployer?.added ?? []),
    ]),
  );
  const nodeIds = new Set<number>();
  for (const undo of undos) {
    if (undo.nodeId !== undefined) nodeIds.add(undo.nodeId);
    if (undo.madeEmployer) nodeIds.add(undo.madeEmployer.id);
  }
  reindexFacts(db, nodeIds, []);
}

/** Above every yes that stands, and above what a join or an answer saw: a yes that is taken back gives its number free, and a later one must not look older than those. */
export const nextSeq = (db: DatabaseSync): number => {
  const yes = Number((db.prepare("SELECT MAX(COALESCE(MAX(json_extract(undo, '$.seq')), 0), COALESCE(MAX(json_extract(undo, '$.right.seq')), 0)) AS seq FROM suggestions").get() as { seq: number }).seq);
  const join = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'joins'").get()
    ? Number((db.prepare("SELECT COALESCE(MAX(json_extract(moved, '$[0].seq')), 0) AS seq FROM joins WHERE undone_at IS NULL").get() as { seq: number }).seq)
    : 0;
  return Math.max(yes, join, answersSaw(db)) + 1;
};

/** Whether a fact would end before it starts, compared at the precision both dates have. */
function backwards(change: Change): boolean {
  if (change.do !== "fact" || !change.from || !change.to) return false;
  const shared = Math.min(change.from.length, change.to.length);
  return change.from.slice(0, shared) > change.to.slice(0, shared);
}

/**
 * The owner named another employer, or none: the links to the old one close,
 * since they say where a fact belongs. The new one is linked when it is on file.
 * Only the employer that was shown is replaced, if the fact has more than one.
 */
function moveEmployer(db: DatabaseSync, id: number, change: Extract<Change, { do: "fact" }>, facts: ReturnType<typeof factIdentities>, none: boolean, now: string): NonNullable<Undo["employerEdges"]> {
  const wanted = change.employer ? facts.employerKeys.get(careerNodeKey("employer", change.employer)) ?? careerNodeKey("employer", change.employer) : null;
  if (!SCOPED.has(change.kind)) return [];
  const shown = facts.byId.get(id)?.[0]?.identity.employer;
  if (!none && (!wanted || facts.byId.get(id)?.some((entry) => entry.identity.employer === wanted))) return [];
  const moved: NonNullable<Undo["employerEdges"]> = [];
  // A write, on every edge there is: `shown` leaves out one that is held.
  for (const edge of db.prepare("SELECT e.id, e.confirmation_state, e.updated_at FROM career_edges e JOIN career_nodes n ON n.id = e.to_id WHERE e.from_id = ? AND e.relation IN ('part_of', 'role_at') AND n.kind = 'employer' AND e.invalidated_at IS NULL AND 'node:' || e.to_id = ?").all(id, shown ?? null) as Array<{ id: number; confirmation_state: string; updated_at: string }>) {
    db.prepare("UPDATE career_edges SET invalidated_at = ?, updated_at = ? WHERE id = ?").run(now, now, edge.id);
    moved.push({ id: edge.id, was: null, wasState: edge.confirmation_state, wasUpdatedAt: edge.updated_at });
  }
  db.prepare("UPDATE career_nodes SET attributes = json_remove(attributes, '$.suggestionEmployer', '$.suggestionEmployerId') WHERE id = ?").run(id);
  const to = wanted?.startsWith("node:") ? Number(wanted.slice(5)) : null;
  if (none || to === null) return moved;
  const target = db.prepare("SELECT invalidated_at FROM career_nodes WHERE id = ? AND kind = 'employer'").get(to) as { invalidated_at: string | null } | undefined;
  if (!target || target.invalidated_at) return moved;
  const relation = change.kind === "role" ? "role_at" : "part_of";
  const had = db.prepare("SELECT id, invalidated_at, confirmation_state, updated_at FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = ?").get(id, to, relation) as { id: number; invalidated_at: string | null; confirmation_state: string; updated_at: string } | undefined;
  const edge = linkCareerNodes({ fromId: id, toId: to, relation, confirmationState: "owner_confirmed" }, { db, now });
  db.prepare("UPDATE career_edges SET invalidated_at = NULL WHERE id = ?").run(edge.id);
  moved.push(had ? { id: edge.id, was: had.invalidated_at, wasState: had.confirmation_state, wasUpdatedAt: had.updated_at } : { id: edge.id });
  return moved;
}

/** The owner's answer to "which fact is this?": one on file, or none of them. */
export type Target = number | "new";

/**
 * "Not so" about a certificate that is not on file yet: the owner's no is kept under its name, as for any
 * other fact. Null when several on file have that name, since it does not say which one.
 */
function deniedCertificate(change: Change, db: DatabaseSync, facts: ReturnType<typeof factIdentities>): string | null {
  if (change.kind !== "certification" || change.do !== "evidence" || change.stance !== "denies") return null;
  const { sure } = factMatches(change, facts, { withdrawn: true });
  if (sure.length > 1) return null;
  return sure[0]?.key ?? freeKey({ do: "fact", kind: change.kind, name: change.name }, db);
}

/** Whether an edit made this certificate say the same as another one on file that may be shown, which it did not before. */
function becomesAnother(db: DatabaseSync, before: Row, facts: FactIdentities): boolean {
  const identity = (row: Row): CertificateIdentity => certificateIdentity(row as unknown as FactRow);
  const was = identity(before), is = identity(one(db, "SELECT * FROM career_nodes WHERE id = ?", Number(before.id))!);
  return factMatches({ do: "fact", kind: "certification", ...is }, facts).sure.some((other) => other.id !== before.id && !sameCertificate(was, certificateIdentity(other)));
}

/** The held facts that the fact of this yes, and the employer it names, stand beside (Undo.beside). */
function besideHeld(db: DatabaseSync, facts: FactIdentities, id: number, change: Change, employer: string | undefined, edges: readonly EmployerEdge[]): Array<[number, number]> {
  const pairs = heldBeside(change, facts).map((held): [number, number] => [id, held]);
  const held = employer ? heldBeside({ do: "fact", kind: "employer", name: employer }, facts) : [];
  if (held.length) {
    const open = edges.filter((edge) => edge.was !== null).at(-1);
    const own = open && (db.prepare("SELECT to_id FROM career_edges WHERE id = ?").get(open.id) as { to_id: number } | undefined);
    if (own) pairs.push(...held.map((one): [number, number] => [Number(own.to_id), one]));
  }
  return pairs;
}

/** One yes. The caller ends with indexYeses(). */
function acceptOne(db: DatabaseSync, row: SuggestionRow, change: Change, now: string, holds: Holds, answer?: string, edited = false, aim?: Target, noEmployer = false, onto?: Target, answered?: Leaves, typed?: Pick<CertificateFact, "from" | "to">): { id: number; link: string } {
  change = normalizedDates(change);
  // Only what the free sources say: a word of a held one must not choose the fact this goes onto.
  const { change: kept, from, sources } = freely(row, holds);
  // What the owner had before them: the words of the free sources, and their own. Nothing that is filled in from the record below.
  const ownerHad = [...(madeForYes(row) ? [] : [kept]), ...(typed ? [typed] : edited ? [change] : [])].map((one) => one as Partial<CertificateFact>);
  if (kept.do === "facet" || change.do === "facet") {
    // The owner's own words have no other wording than the one they typed.
    if (kept.do !== "facet" || JSON.stringify(kept) !== JSON.stringify(change)) throw new DecisionError("decided", `Suggestion ${row.id} is the owner's own words, so they are kept as said`);
    return acceptFacet(db, row, kept, now);
  }
  if (kept.do === "tie" || change.do === "tie") {
    if (kept.do !== "tie" || JSON.stringify(kept) !== JSON.stringify(change) || edited) throw new DecisionError("decided", `Suggestion ${row.id} is a tie and cannot be edited`);
    return acceptTie(db, row, kept, now, "owner", { holds, ...(answer ? { answer } : {}) });
  }
  if(edited && change.do!=='fact' && change.name!==kept.name) throw new DecisionError('decided','Rename the fact in Record before editing this evidence or level');
  if (edited && change.kind !== kept.kind) throw new DecisionError("decided", "An edit must keep the kind of fact");
  if (backwards(change)) throw new Error('Start must not be after end');
  const identities=factIdentities(db);
  // `onto`: a career card settled which fact this is (acceptLineIn), so nothing is left to choose.
  const settled=typeof onto==='number' ? identities.byId.get(onto)?.[0]?.row : undefined;
  if(typeof onto==='number' && !settled) throw new DecisionError('not_found',`No fact ${onto}`);
  // Which employer it belongs to is said by the fact itself, when it says so.
  if(settled && !edited && change.do==='fact' && employerOf(settled.id,identities)) { change={...change}; delete change.employer; }
  const unclear=onto===undefined && factChoices(kept,identities).length>0;
  // On an unclear ask the emptied box held the ask's employer, not one a fact on file has.
  const cleared=noEmployer && !unclear, fresh=aim==='new';
  if(fresh && !unclear) throw new DecisionError('decided','No fact on file could be this one, so there is nothing to choose. Reload Waiting');
  const selected=typeof aim==='number'?factMatches(kept,identities).maybe.find(node=>node.id===aim):undefined;
  if(typeof aim==='number' && !selected) throw new DecisionError('decided','That record is not one of the matching facts. Reload Waiting and choose again');
  // The owner's own wording can say which one it is, or that it is another one.
  if(unclear && !selected && !fresh && (!edited || factChoices(change,identities).length)) throw new DecisionError('decided','This could be more than one fact. Choose the one it is, or say that it is a new one');
  const originalKey = settled?.key ?? selected?.key ?? (edited && !unclear ? changeKey(kept, db, identities) : null);
  const key = fresh || onto === "new" ? freeKey(change, db) : originalKey !== null && db.prepare("SELECT 1 FROM career_nodes WHERE kind = ? AND key = ?").get(kept.kind, originalKey) ? originalKey : changeKey(change, db, identities) ?? deniedCertificate(change, db, identities);
  if (key === null) throw new DecisionError("not_found", "This certificate name does not identify one record. Review the individual certificate in Record.");
  const before = one(db, "SELECT * FROM career_nodes WHERE kind = ? AND key = ?", change.kind, key);
  if (edited && unclear && before && change.do === "fact") {
    // The wording said which fact on file this is, without showing that fact's own details: none of them is
    // taken away, and what the owner confirmed stays as they confirmed it.
    const filed = { summary: before.summary, from: before.valid_from, to: before.valid_to } as Record<"summary" | "from" | "to", string | null>;
    const firm = before.confirmation_state === "owner_confirmed", merged = { ...change, name: firm ? String(before.name) : change.name };
    for (const field of ["summary", "from", "to"] as const) {
      const value = firm ? filed[field] ?? change[field] : change[field] ?? filed[field];
      if (value) merged[field] = value; else delete merged[field];
    }
    if (firm && employerOf(Number(before.id), identities)) delete merged.employer;
    if (backwards(merged)) throw new DecisionError("decided", factsShown(db).touched(Number(before.id)) ? "That fact is on file with dates that do not fit these. Change the dates first" : `That fact is on file from ${filed.from ?? "unknown"} to ${filed.to ?? "unknown"}, which does not fit these dates. Change the dates first`);
    change = merged;
  }
  let certificate = change.do === "fact" && change.kind === "certification" ? change : null;
  if (certificate && before && !edited) {
    const known = activeCertificates(db).find((node) => node.key === key);
    if (known) { certificate = exactCertificate(certificate, known); change = certificate; }
  }
  const details: Details = before ? detailsOfRow(before as never) : {}, shownBefore = before && change.do === "fact" ? shownNow(db, Number(before.id)) : null;
  const target = before ? `node:${Number(before.id)}` : null;
  const evidenceBefore = target ? (many(db, "SELECT id, owner_confirmed, stance, source_kind FROM career_evidence WHERE target = ? ORDER BY id", target) as unknown as Marked[]) : [];
  const yesBefore = before ? one(db, "SELECT * FROM owner_yes WHERE node_id = ?", Number(before.id)) : null;
  const denies = change.do === "evidence" && change.stance === "denies";
  const tierBefore = tierOnFile(db, before ? Number(before.id) : null);
  let leaves: Leaves | null = null;
  if (change.do === "level") leaves = { level: change.level, said: true };
  if (change.do === "test") {
    // Another level than the test had is the owner's own.
    const said = edited && kept.do === "test" && kept.level !== change.level;
    leaves = answered ?? { level: said ? change.level : levelAfterTest(levelOf(tierBefore), change.level), said };
  }
  /** What the owner says yes to: a level that only waited, or was withdrawn, does not come in with it. */
  const tier = leaves ? TIER_OF[leaves.level] : tierBefore;

  const employerEdges = before && edited && change.do === "fact" ? moveEmployer(db, Number(before.id), change, identities, cleared, now) : [];
  const upserted = upsertCareerNode(
    {
      kind: change.kind,
      name: before ? String(before.name) : change.name,
      identityKey: key,
      ...(change.do === "fact" && change.employer ? { attributes: { suggestionEmployer: change.employer, ...(identities.employerKeys.get(careerNodeKey("employer",change.employer))?.startsWith("node:") ? {suggestionEmployerId:Number(identities.employerKeys.get(careerNodeKey("employer",change.employer))!.slice(5))}: {}) } } : {}),
      ...(certificate && (!before || edited) ? { attributes: { issuer: certificate.issuer ?? null, credentialId: certificate.credentialId ?? null } } : {}),
      ...(change.do === "fact" ? {
        summary: before ? before.summary as string | null : change.summary ?? null,
        validFrom: before ? before.valid_from as string | null : change.from ?? null,
        validTo: before ? before.valid_to as string | null : change.to ?? null,
      } : {}),
      ...(leaves ? { fluencyTier: TIER_OF[leaves.level] } : {}),
      confirmationState: "owner_confirmed",
    },
    { db, now },
  );
  const node = before ? upserted : { ...upserted, id: sameNumber(db, upserted.id, change, [row.id], identities) };
  const joinedNameMatch =
    !edited &&
    !!before &&
    change.do === "fact" &&
    change.kind !== "certification" &&
    careerNodeKey(change.kind, change.name) !== careerNodeKey(change.kind, String(before.name)) &&
    Boolean(identities.joinedAliasOf?.get(`${change.kind}:${careerNodeKey(change.kind, change.name)}`)?.has(Number(before.id)));
  if (before && (edited || before.confirmation_state !== "owner_confirmed") && change.do === "fact" && kept.do === "fact") {
    // What is on file and was not shown was not before the owner: a card without it says nothing about it, and takes nothing away.
    const unseen = (field: "summary" | "from" | "to"): boolean => {
      const filed = details[field] ?? (field === "to" ? details.going : null) ?? null, shown = shownBefore === null ? filed : field === "to" && !details.to ? shownBefore.going : shownBefore[field];
      if (filed === null || shown === filed) return false;
      return !change[field as "from"] || (shown !== undefined && shown !== null && change[field as "from"] === shown && filed.startsWith(shown));
    };
    if(edited || change.kind!=="certification") for (const [end, field] of [["start", "from"], ["end", "to"]] as const) if (!unseen(field)) db.prepare("UPDATE career_nodes SET attributes = json_remove(attributes, ?) WHERE id=?").run(`$.${end}`, node.id);
    for (const [field, column] of [["name", "name"], ["summary", "summary"], ["from", "valid_from"], ["to", "valid_to"]] as const) {
      if (field === "name" ? joinedNameMatch : unseen(field)) continue;
      // What the owner made private is private under the name it had as well.
      if (field === "name" && change.name !== String(before.name)) keepName(db, node.id, now);
      db.prepare(`UPDATE career_nodes SET ${column} = ? WHERE id = ?`).run(change[field] ?? null, node.id);
    }
  }
  if (before && (edited || (change.kind !== 'certification' && before.confirmation_state !== 'owner_confirmed')) && change.do === 'fact') {
    // The employer comes from the fact itself, links included: an edit of something else leaves it alone.
    const id=Number(before.id), had=employerOf(id,identities) ?? undefined, employer=cleared ? undefined : change.employer ?? had;
    const effectiveName = joinedNameMatch ? String(before.name) : change.name;
    const meant={...change,name:effectiveName,employer}, was={do:'fact',kind:change.kind,name:String(before.name),employer:had,from:identities.byId.get(id)?.[0]?.identity.start ?? undefined} as Change;
    const same=change.kind!=='certification' && suggestionKey(meant,identities)===suggestionKey(was,identities);
    const newKey = change.kind === 'certification' ? certificateKey(change) : same ? key : graphKey(meant);
    const holder=db.prepare('SELECT id FROM career_nodes WHERE kind=? AND key=? AND id<>?').get(change.kind,newKey,id) as {id:number}|undefined;
    // An older fact can have another key, so facts are compared by what they are.
    const collision=change.kind==='certification' ? becomesAnother(db,before,identities) : !same && factMatches(meant,identities).sure.some(other=>other.id!==id);
    if(collision) throw new DecisionError('decided','That name and dates already identify another fact. Review both facts separately');
    if(change.kind==='employer' && effectiveName!==before.name) {
      const attributes=JSON.parse(String(before.attributes));
      const aliases=[...new Set([...(Array.isArray(attributes.aliases)?attributes.aliases:[]),String(before.name)])];
      db.prepare("UPDATE career_nodes SET attributes=json_set(attributes,'$.aliases',json(?)) WHERE id=?").run(JSON.stringify(aliases),node.id);
    }
    db.prepare('UPDATE career_nodes SET key=? WHERE id=?').run(holder ? freeKey(meant as Change,db) : newKey,node.id);
  }
  // The graph never clears a withdrawal: the owner's yes does.
  db.prepare("UPDATE career_nodes SET invalidated_at = NULL, confirmation_state = 'owner_confirmed', updated_at = ? WHERE id = ?").run(now, node.id);
  // What was withdrawn had no level on file, so it comes back without its old one.
  if (before?.invalidated_at && !leaves) db.prepare("UPDATE career_nodes SET fluency_tier = NULL WHERE id = ?").run(node.id);
  const certificateEdges: number[] = [];
  for (const skillName of certificate?.skills ?? []) {
    const skill = factMatches({ do: "evidence", kind: "skill", name: skillName, stance: "affirms" }, identities).sure[0];
    if (!skill || db.prepare("SELECT 1 FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'evidenced_by'").get(Number(skill.id), node.id)) continue;
    const edge = linkCareerNodes({ fromId: Number(skill.id), toId: node.id, relation: "evidenced_by", confirmationState: "owner_confirmed" }, { db, now });
    certificateEdges.push(edge.id);
  }
  const on = { nodeId: node.id };
  const nodeTarget = `node:${node.id}`;
  const program = (db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(`sosia:suggestion/${row.id}`) as { program: string } | undefined)?.program ?? programOf(from.source);
  if (!before && program) noteProgram(db, `sosia:fact/${node.id}`, program);
  // The sources the lists show: what they hide, a yes does not take in.
  for (const source of madeForYes(row) ? [] : sources) {
    const evidence = addCareerEvidence(on, { sourceKind: change.do === "test" ? "test" : sourceKindOf(db, nodeTarget, source.source), source: source.source, passage: source.passage, ownerConfirmed: true, stance: change.do === "evidence" ? change.stance : null }, { db, now });
    if (!evidenceBefore.some((e) => Number(e.id) === evidence.id)) evidence.id = sameEvidence(db, evidence.id, "own", [row.id]);
    // The same words were on file already, not as a test.
    if (change.do === "test") db.prepare("UPDATE career_evidence SET source_kind = 'test' WHERE id = ?").run(evidence.id);
    const sourceProgram = source.program ?? programOf(source.source) ?? (JSON.parse(row.sources ?? "[]").length ? null : program);
    if (sourceProgram && !evidenceBefore.some(e => Number(e.id) === evidence.id)) noteProgram(db, `sosia:evidence/${evidence.id}`, sourceProgram);
  }
  keepWhatOwnerSaw(db, node.id, row.id, before?.confirmation_state === "owner_confirmed", [...ownerHad.map(({ from, to, summary, issuer, credentialId, employer }) => ({ from, to, summary, issuer, credentialId, "attr.suggestionEmployer": employer && JSON.stringify(employer) })), ...(leaves ? [{ level: TIER_OF[leaves.level] }] : [])], before ? details : undefined);
  const ownerEvidence = addCareerEvidence(on, { sourceKind: "owner", source: `sosia:suggestion/${row.id}`, passage: `The owner said it on ${now.slice(0, 10)}: ${said(change, leaves)}.${answer ? ` In their words: "${answer}"` : ""}`, stance: denies ? "denies" : "affirms" }, { db, now });
  if (!evidenceBefore.some((e) => Number(e.id) === ownerEvidence.id)) ownerEvidence.id = sameEvidence(db, ownerEvidence.id, "own", [row.id]);
  if (program && !evidenceBefore.some(e => Number(e.id) === ownerEvidence.id)) noteProgram(db, `sosia:evidence/${ownerEvidence.id}`, program);
  db.prepare("INSERT INTO owner_yes (node_id, said_at, fluency_tier) VALUES (?, ?, ?) ON CONFLICT (node_id) DO UPDATE SET said_at = excluded.said_at, fluency_tier = excluded.fluency_tier")
    .run(node.id, now, tier);

  // Two sources that disagree: the owner's yes picks this one. The others still open; they no longer count.
  const against = (db.prepare("SELECT id, stance FROM career_evidence WHERE target = ? AND source <> ? AND source <> ? AND id NOT IN (SELECT evidence_id FROM evidence_set_aside)").all(nodeTarget, from.source, `sosia:suggestion/${row.id}`) as Array<{ id: number; stance: string | null }>)
    .filter((item) => (denies ? item.stance !== "denies" : item.stance === "denies"))
    .map((item) => item.id);
  const aside = db.prepare("INSERT INTO evidence_set_aside (evidence_id, suggestion_id, at) VALUES (?, ?, ?)");
  for (const id of against) aside.run(id, row.id, now);

  const after = (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(nodeTarget) as Array<{ id: number }>).map((item) => item.id);

  let madeEmployer: MadeEmployer | undefined, createdEmployer = false;
  const namedEmployer =
    !noEmployer && SCOPED.has(change.kind)
      ? (change.do === "fact" ? change.employer : undefined) ?? (kept.do === "fact" ? kept.employer : undefined)
      : undefined;
  if (namedEmployer) {
    const edgeResult = writeEmployerEdge(db, node.id, namedEmployer, row, "owner", now, { change });
    if (edgeResult) {
      const existing = employerEdges.find((edge) => edge.id === edgeResult.edge.id);
      if (existing) {
        if (edgeResult.edge.added?.length) existing.added = edgeResult.edge.added;
      } else {
        employerEdges.push(edgeResult.edge);
      }
      if (edgeResult.madeEmployer) { madeEmployer = edgeResult.madeEmployer; createdEmployer = edgeResult.createdEmployer === true; }
    }
  }

  const seq = nextSeq(db);
  const had = new Map(evidenceBefore.map((item) => [Number(item.id), item]));
  const added = after.filter((item) => !had.has(item));
  const afterRows = new Map((many(db, "SELECT id, owner_confirmed, stance, source_kind FROM career_evidence WHERE target = ?", nodeTarget) as unknown as Marked[]).map((item) => [Number(item.id), item]));
  const marked = evidenceBefore.filter((item) => {
    const later = afterRows.get(Number(item.id));
    return later && (later.owner_confirmed !== item.owner_confirmed || later.stance !== item.stance || later.source_kind !== item.source_kind);
  });
  const beside = besideHeld(db, identities, node.id, change, namedEmployer, employerEdges);
  // "This is another one": the certificates it could have been, so that the two stay two.
  const apart = change.kind === "certification" && !before && (fresh || onto === "new") ? factMatches(change, identities).sure.map((other) => other.id) : [];
  const carried = carryMarks(db, beside, [...(before ? [] : [node.id]), ...(madeEmployer && createdEmployer ? [madeEmployer.id] : [])], now);
  // `change` is filled up from the record: what stood there is not the owner's word, and goes when its own source is forgotten (join-held.ts).
  const filed = (["summary", "from", "to", "issuer", "credentialId"] as const).filter((field) => { const value = (change as Partial<CertificateFact>)[field]; return value && !ownerHad.some((had) => had[field] === value); });
  const undo: Undo = { seq, nodeId: node.id, node: before, yes: yesBefore, added, marked, setAside: against, change, ...(filed.length || (change.kind === "certification" && before) ? { filed } : {}), certificateEdges, employerEdges, ...(madeEmployer ? { madeEmployer } : {}), ...(beside.length ? { beside } : {}), ...(apart.length ? { apart } : {}), ...(carried.length ? { carried } : {}) };
  db.prepare("UPDATE suggestions SET state = 'yes', decided_at = ?, undo = ?, accepted_by = 'owner' WHERE id = ?").run(now, JSON.stringify(undo), row.id);
  clearUndone(db, row, change, kept, identities);
  return { id: row.id, link: `sosia:fact/${node.id}` };
}

/** The row a yes made for itself says nothing a file says: "the owner said it" is its only evidence. */
const CARD_SOURCE = "sosia:owner/card/";
const madeForYes = (row: SuggestionRow): boolean => row.from_source.startsWith(CARD_SOURCE);
function cardRow(db: DatabaseSync, change: Extract<Change, { do: "fact" }>, now: string): SuggestionRow {
  const source = `${CARD_SOURCE}${randomUUID()}`;
  db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, ?, ?, ?)").run(source, JSON.stringify(change), change.name, createHash("sha256").update(source).digest("hex"), now);
  return db.prepare("SELECT * FROM suggestions WHERE from_source = ?").get(source) as SuggestionRow;
}

/** One line of a career card: what waits on it, the fact on file it is, and how the owner wants it kept. */
export interface CardLine {
  /** The waiting suggestions of the line; the first gives a new fact its details. */
  ids: readonly number[];
  /** The fact on file this line is, or null when there is none. */
  fact: number | null;
  /** The line is a fact of its own, though a fact on file could be taken for it. */
  apart?: boolean;
  /** The line as the owner says it. */
  change: Extract<Change, { do: "fact" }>;
  /** Whether `change` rewrites the fact on file. A fact that is made is always made from it. */
  edit: boolean;
  /** Only the dates the owner typed or picked, when `change` also carries what is on file: their yes covers no other. */
  typed?: { from?: string; to?: string };
}

/**
 * The owner's yes to one line of a career card, inside a write that is running: every suggestion of
 * it goes onto one fact. Only the first may set its dates; the others add their source. Gives back
 * the yeses in the order they have to be taken back; after that the twin is as it was.
 */
export function acceptLineIn(db: DatabaseSync, line: CardLine, now: string): { fact: number; takeBack: number[] } {
  const rows = line.ids.map((id) => waitingRow(db, id));
  const holds = sourceHolds(db);
  const own = (row: SuggestionRow): Change => freely(row, holds).change;
  const waits = line.fact === null ? null : one(db, "SELECT * FROM career_nodes WHERE id = ?", line.fact);
  const evidenceOf = (id: number): Marked[] => many(db, "SELECT id, owner_confirmed, stance FROM career_evidence WHERE target = ? ORDER BY id", `node:${id}`) as unknown as Marked[];
  const stood = waits && waits.confirmation_state !== "owner_confirmed" ? { node: waits, yes: one(db, "SELECT * FROM owner_yes WHERE node_id = ?", line.fact), evidence: evidenceOf(line.fact!) } : null;
  if (stood) sayYesIn(db, line.fact!, now);
  // An edit rests on a suggestion of the fact itself. A line without one gets a row that holds the owner's yes.
  const edit = line.edit || line.fact === null;
  const lead = rows.find((row) => own(row).do === "fact") ?? (line.edit ? undefined : rows[0]) ?? cardRow(db, line.change, now);
  const plain = own(lead).do !== "fact";
  const first = acceptOne(db, lead, edit && !plain ? line.change : own(lead), now, holds, undefined, edit && !plain, undefined, false, line.fact ?? (line.apart ? "new" : undefined), undefined, line.typed);
  const fact = Number(first.link.slice("sosia:fact/".length));
  if (stood) {
    // Both the yes to the fact and this one are taken back at once.
    const undo = JSON.parse((db.prepare("SELECT undo FROM suggestions WHERE id = ?").get(lead.id) as { undo: string }).undo) as Undo;
    const had = new Set(stood.evidence.map((item) => Number(item.id)));
    const after = new Map(evidenceOf(fact).map((item) => [Number(item.id), item]));
    Object.assign(undo, { node: stood.node, yes: stood.yes, added: [...after.keys()].filter((id) => !had.has(id)), marked: stood.evidence.filter((item) => { const later = after.get(Number(item.id)); return later && (later.owner_confirmed !== item.owner_confirmed || later.stance !== item.stance); }) });
    db.prepare("UPDATE suggestions SET undo = ? WHERE id = ?").run(JSON.stringify(undo), lead.id);
  }
  const rest = rows.filter((row) => row.id !== lead.id);
  for (const row of rest) acceptOne(db, row, own(row), now, holds, undefined, false, undefined, false, fact);
  indexYeses(db, [lead.id, ...rest.map((row) => row.id)]);
  return { fact, takeBack: [lead.id, ...rest.map((row) => row.id)].reverse() };
}

/**
 * The owner's no to one line of a career card, inside a write that is running. `fact`: a fact on file
 * that waits, withdrawn with it. `about`: the fact the line was about. The no covers the line, so
 * another file that says it is not asked about.
 */
export function refuseLineIn(db: DatabaseSync, line: { ids: readonly number[]; fact: number | null; about: number | null; change: Extract<Change, { do: "fact" }> }, now: string): void {
  const rows = line.ids.map((id) => waitingRow(db, id));
  if (line.fact !== null) sayNoIn(db, line.fact, now);
  const said = { from: line.change.from ?? null, to: line.change.to ?? null, fact: line.about };
  const facts = factIdentities(db), holds = sourceHolds(db);
  for (const row of rows.length ? rows : [cardRow(db, line.change, now)]) refuseOne(db, row.id, now, holds, { line: said, facts });
}

/**
 * The owner's no to a tie line of a career card, inside a write that is running.
 * Refuses only the tie suggestions and touches neither end.
 */
export function refuseTiesIn(db: DatabaseSync, ids: readonly number[], now: string): void {
  const holds = sourceHolds(db);
  for (const id of ids) {
    waitingRow(db, id);
    refuseOne(db, id, now, holds);
  }
}

/**
 * The owner's yes, to one or more suggestions, in one transaction. `change`
 * is the owner's own wording of a single suggestion, used in its place.
 * `refuse`: waiting suggestions on the other side of a dispute, given a no
 * in the same transaction. `check`: runs first in the transaction, and stops
 * it when what the owner was shown no longer holds.
 */
export function accept(home: string, ids: readonly number[], opts: { change?: EditedChange; refuse?: readonly number[]; now?: string; target?: Target; check?: (db: DatabaseSync) => void } = {}): Array<{ id: number; link: string }> {
  if ((opts.change || opts.target!==undefined) && ids.length !== 1) throw new Error("A change of wording is for one suggestion at a time");
  const refused = opts.refuse ?? [];
  if (refused.some((id) => ids.includes(id))) throw new Error("A suggestion cannot get a yes and a no at once");
  const now = opts.now ?? new Date().toISOString();
  return write(home, (db) => {
    opts.check?.(db);
    const holds = sourceHolds(db);
    // The other side of a dispute that was still waiting: a no in the same transaction, so the dispute is settled at once.
    for (const id of refused) refuseOne(db, id, now, holds);
    const yes = ids.map((id) => {
      const { row, own } = waitingFreely(db, id, holds);
      return acceptOne(db, row, opts.change ? editedChange(opts.change, own) : own, now, holds, undefined, !!opts.change, opts.target, opts.change?.do === "fact" && opts.change.employer === null);
    });
    indexYeses(db, ids);
    return yes;
  });
}

/** Explicit owner entry, never called by program/model suggestion adapters. */
export function addOwnFact(home: string, change: Extract<Change, { do: "fact" }>, opts: { now?: string; another?: boolean; check?: (db: DatabaseSync) => Target | void } = {}): { id: number; link: string } {
  const checked = ChangeSchema.options[0].parse(change);
  return write(home, db => {
    const target = opts.check?.(db) ?? (opts.another ? "new" : undefined);
    const now = opts.now ?? new Date().toISOString();
    const source = `sosia:owner/${randomUUID()}`;
    db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, ?, ?, ?)").run(source, JSON.stringify(checked), checked.summary ?? checked.name, createHash("sha256").update(source).digest("hex"), now);
    const row = db.prepare("SELECT * FROM suggestions WHERE from_source = ?").get(source) as SuggestionRow;
    const yes = acceptOne(db, row, checked, now, sourceHolds(db), undefined, true, undefined, false, target);
    indexYeses(db, [yes.id]);
    return yes;
  });
}

/**
 * The owner says where one piece belongs (rt-85): the tie and their yes to it in one write. Ties that already wait for
 * the same two get this yes, all of them, and no row of its own is made (`waited`); `suggestions` is what sayWhereUndone() takes
 * back. Never called by a program or a model.
 */
export function sayWhere(home: string, fact: number, to: number, opts: { now?: string } = {}): { suggestions: number[]; link: string; waited: boolean } {
  const now = opts.now ?? new Date().toISOString();
  return write(home, (db) => {
    const holds = sourceHolds(db), states = statesFor(db, holds), facts = factIdentities(db);
    const visible = (id: number): boolean => !factHidden(states, id) && states({ nodeId: id }).state !== "denied";
    const rowOf = (id: number): FactRow => {
      const row = facts.byId.get(id)?.[0]?.row;
      if (!row || row.invalidated_at || !visible(id)) throw new DecisionError("not_found", `No fact ${id}`);
      return row;
    };
    const ends = [rowOf(fact), rowOf(to)] as const;
    const [near, far] = relationOf(ends[0].kind, ends[1].kind) ? ends : [ends[1], ends[0]];
    const rel = relationOf(near.kind, far.kind);
    if (!rel) throw new DecisionError("decided", "These two kinds have no tie");
    const edge = liveEdge(db, near.id, far.id, rel.relation);
    if (edge && !edge.invalidatedAt && states({ edgeId: edge.id }).state === "yes") throw new DecisionError("decided", "That is on file already, with your yes");

    const waiting = (db.prepare("SELECT * FROM suggestions WHERE state = 'waiting' AND json_extract(what, '$.do') = 'tie' ORDER BY id").all() as unknown as SuggestionRow[]).flatMap((row) => {
      const own = saidFreely(row, holds)?.change;
      if (own?.do !== "tie" || own.kind !== near.kind || own.to.kind !== far.kind) return [];
      const a = endOnFile({ kind: own.kind, name: own.name, ...(own.employer ? { employer: own.employer } : {}) }, facts, { visible });
      const b = endOnFile(own.to, facts, { visible });
      return typeof a === "object" && typeof b === "object" && a.id === near.id && b.id === far.id ? [{ row, tie: own }] : [];
    });
    const waited = waiting.length > 0;
    if (!waited) {
      const tie: Tie = TieSchema.parse({ do: "tie", kind: near.kind, name: near.name, to: { kind: far.kind, name: far.name } });
      const source = `sosia:owner/${randomUUID()}`;
      db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, ?, ?, ?)").run(source, JSON.stringify(tie), said(tie, null), createHash("sha256").update(source).digest("hex"), now);
      waiting.push({ row: db.prepare("SELECT * FROM suggestions WHERE from_source = ?").get(source) as unknown as SuggestionRow, tie });
    }
    let link = "";
    for (const { row, tie } of waiting) link = acceptTie(db, row, tie, now, "owner", { holds, nearId: near.id, farId: far.id }).link;
    return { suggestions: waiting.map(({ row }) => row.id), link, waited };
  });
}

/** Takes sayWhere() back: every yes it gave, in one write, or none. */
export function sayWhereUndone(home: string, suggestions: readonly number[]): void {
  write(home, (db) => {
    for (const id of suggestions) {
      const row = db.prepare("SELECT json_extract(what, '$.do') AS what FROM suggestions WHERE id = ?").get(id) as { what: string } | undefined;
      if (row?.what !== "tie") throw new DecisionError("not_found", `No tie ${id}`);
    }
    // The last one first: each rests on what the one before it left.
    for (const id of [...suggestions].reverse()) takeBackIn(db, id);
  });
}

/** One yes in decide(): a suggestion, and the owner's own wording of it when they changed it. */
export interface Decision {
  id: number;
  change?: Change;
  leaves?: Leaves;
}

/** What the owner's answer may hold, as evidence, at most. */
export const SAID_MAX = 4000;

/**
 * Many yeses and nos in one transaction (story so-05): all are written, or
 * none. `said` is the owner's answer in their own words; each yes keeps it as
 * the owner's evidence. A change of wording stays on the same fact: same kind,
 * same name. A suggestion cannot get a yes and a no at once, and none is
 * decided twice. `check` as in accept().
 */
export function decide(home: string, input: { yes: readonly Decision[]; no?: readonly number[]; said?: string; now?: string; check?: (db: DatabaseSync) => void }): { yes: Array<{ id: number; link: string }>; no: number[] } {
  const no = [...(input.no ?? [])];
  const yesIds = input.yes.map((item) => item.id);
  if (new Set([...yesIds, ...no]).size !== yesIds.length + no.length) throw new Error("A suggestion cannot get a yes and a no at once");
  const said = input.said?.trim().slice(0, SAID_MAX) || undefined;
  const now = input.now ?? new Date().toISOString();
  return write(home, (db) => {
    input.check?.(db);
    const holds = sourceHolds(db);
    for (const id of no) refuseOne(db, id, now, holds);
    const yes = input.yes.map((item) => {
      const { row, own } = waitingFreely(db, item.id, holds);
      const change = item.change ? editedChange(item.change, own) : null;
      if (change && (change.kind !== own.kind || careerNodeKey(change.kind, change.name) !== careerNodeKey(own.kind, own.name))) {
        throw new Error(`A change of wording must stay on the same fact (suggestion ${item.id})`);
      }
      return acceptOne(db, row, change ?? own, now, holds, said, !!item.change, undefined, false, undefined, item.leaves);
    });
    indexYeses(db, yesIds);
    return { yes, no };
  });
}

/** The owner's no. Kept with its fingerprint, so the same suggestion never comes back. */
export function refuse(home: string, ids: readonly number[], opts: { now?: string } = {}): void {
  const now = opts.now ?? new Date().toISOString();
  write(home, (db) => {
    const holds = sourceHolds(db);
    for (const id of ids) refuseOne(db, id, now, holds);
  });
}

/** A fact only held sources give never stood on the owner's screen: it takes no yes, no no and no mark, and is not told from one that is not there. */
const notShown = (db: DatabaseSync, nodeId: number): boolean => factHidden(statesFor(db), nodeId);

/** A fact that waits for the owner: there, shown, not withdrawn, and without their yes. */
function waitingFact(db: DatabaseSync, nodeId: number): { id: number; name: string } {
  const node = db.prepare("SELECT id, name, confirmation_state, invalidated_at FROM career_nodes WHERE id = ?").get(nodeId) as { id: number; name: string; confirmation_state: string; invalidated_at: string | null } | undefined;
  if (!node || notShown(db, nodeId)) throw new DecisionError("not_found", `No fact ${nodeId}`);
  if (node.invalidated_at) throw new DecisionError("decided", `Fact ${nodeId} was said no to already`);
  if (node.confirmation_state === "owner_confirmed") throw new DecisionError("decided", `Fact ${nodeId} has the owner's yes already`);
  return { id: Number(node.id), name: node.name };
}

const MARKED = new Set(["skill", "project", "concept", "methodology"]);
const LIFE_KEYS = ["life", "since", "sinceOwn", "sinceWords"] as const;

/**
 * What the owner says of one skill or project, in one write: its mark (null: not said), and since when they do it
 * (null: not said). Their words and the date read from them are kept apart, and are no last use.
 */
export function sayOfFact(home: string, nodeId: number, says: { life?: LifeMark | null; since?: string | null }, opts: { now?: string } = {}): { link: string } {
  const said = says.since?.trim();
  const today = (opts.now ?? new Date().toISOString()).slice(0, 10);
  let since: Record<string, unknown> = {};
  if (says.since !== undefined && says.since !== null) {
    const date = checkedDate(/(?<!\d)\d{4}(?:-\d{2}(?:-\d{2})?(?!\d))?(?!\d)/.exec(said!)?.[0] ?? "");
    if (!date || date < "1900" || date > today) throw new DecisionError("decided", "Say a year that has begun, such as 2009");
    since = { since: date, sinceOwn: true, sinceWords: said };
  }
  return write(home, (db) => {
    const node = getCareerNode(nodeId, { db });
    if (!node || node.invalidatedAt || notShown(db, nodeId)) throw new DecisionError("not_found", "That fact is not here");
    if (!MARKED.has(node.kind)) throw new DecisionError("decided", "Only a skill or a project takes this mark");
    const gone = [...(says.life !== undefined ? ["life"] : []), ...(says.since !== undefined ? ["since", "sinceOwn", "sinceWords"] : [])];
    const attributes = { ...Object.fromEntries(Object.entries(node.attributes).filter(([key]) => !gone.includes(key))), ...(says.life ? { life: says.life } : {}), ...since };
    db.prepare("UPDATE career_nodes SET attributes = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(attributes), new Date().toISOString(), node.id);
    if (says.since !== undefined) saidSince(db, node.id);
    return { link: `sosia:fact/${node.id}` };
  });
}
export const setLifeMark = (home: string, nodeId: number, life: LifeMark | null): { link: string } => sayOfFact(home, nodeId, { life });
export const saySince = (home: string, nodeId: number, since: string | null): { link: string } => sayOfFact(home, nodeId, { since });

/**
 * The owner's yes to a fact that waits (one a document or an import put in
 * the record without their yes). It covers the fact as it stands: its level
 * and the evidence attached. "The owner said it" is added with the date.
 */
export function sayYesToFact(home: string, nodeId: number, opts: { now?: string } = {}): { link: string } {
  const now = opts.now ?? new Date().toISOString();
  return write(home, (db) => sayYesIn(db, nodeId, now));
}

/** sayYesToFact(), inside a write that is running. */
function sayYesIn(db: DatabaseSync, nodeId: number, now: string): { link: string } {
  const node = waitingFact(db, nodeId);
  sayYes(db, node.id, { now });
  addCareerEvidence({ nodeId: node.id }, { sourceKind: "owner", source: `sosia:fact/${node.id}`, passage: `The owner said it on ${now.slice(0, 10)}: ${node.name}.`, stance: "affirms" }, { db, now });
  reindex(db, node.id, (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${node.id}`) as Array<{ id: number }>).map((item) => item.id));
  return { link: `sosia:fact/${node.id}` };
}

/**
 * The owner's no to a fact that waits. The fact is withdrawn, not removed:
 * its row and evidence stay, it leaves the index and every answer, and an
 * import that finds it again never brings it back (the graph never clears a
 * withdrawal; only the owner's yes to a suggestion does).
 */
export function sayNoToFact(home: string, nodeId: number, opts: { now?: string } = {}): void {
  const now = opts.now ?? new Date().toISOString();
  write(home, (db) => sayNoIn(db, nodeId, now));
}

/** A no the owner gave with the answer to "are these one?" (same-name.ts): gives back when the fact was last changed before it. */
export function sayNoInto(db: DatabaseSync, nodeId: number, now: string): string {
  const { updated_at: was } = db.prepare("SELECT updated_at FROM career_nodes WHERE id = ?").get(nodeId) as { updated_at: string };
  sayNoIn(db, nodeId, now);
  return was;
}
/** Takes that second no back: the fact stands as it did. Only a yes the owner gave it since is not undone. */
export function takeBackSecondNo(db: DatabaseSync, { pair: [, other], no }: SameAnswer): void {
  if (!no || !db.prepare("UPDATE career_nodes SET invalidated_at = NULL, updated_at = ? WHERE id = ? AND invalidated_at = ?").run(no.was, other, no.at).changes) return;
  reindex(db, other, (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${other}`) as Array<{ id: number }>).map((item) => item.id));
}
/** The answers about the pairs of a yes that is taken back: a second no rests on the first, and "two" on a fact that may be gone. */
function takeBackSame(db: DatabaseSync, beside: Undo["beside"]): void {
  if (!beside?.length) return;
  const here = db.prepare("SELECT 1 FROM career_nodes WHERE id = ?"), drop = db.prepare("DELETE FROM question_answers WHERE question = ?");
  for (const said of sameAnswers(db)) {
    const [own, other] = said.pair;
    if (!beside.some(([a, b]) => a === own && b === other) || (!said.no && here.get(own))) continue;
    takeBackSecondNo(db, said);
    drop.run(samePrint(own, other));
  }
}

/** sayNoToFact(), inside a write that is running. */
function sayNoIn(db: DatabaseSync, nodeId: number, now: string): void {
  const node = waitingFact(db, nodeId);
  invalidateCareerNode(node.id, {}, { db, now });
  reindex(db, node.id, (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${node.id}`) as Array<{ id: number }>).map((item) => item.id));
}

/**
 * What a rating "right" changed (rt-86): the yes it gave, and how the fact or tie stood before. Ids, times and
 * states only. It is kept with the automatic suggestions of the line, so a take-back removes this yes and no other.
 */
export interface RatedYes {
  target: string;
  /** A yes of the owner from this count on, and a join after this one, rest on it. */
  seq: number;
  join: number;
  state: string;
  at: string;
  said: string;
  /** The row that says the owner said it. Every "right" has its own. */
  evidence: number;
  /** It had another yes already, which carries the fact: this one takes over when that one goes. */
  beside?: true;
}

/** The owner's yes to what a pass took in, said by a rating, inside a write that is running. */
export function sayYesByRatingIn(db: DatabaseSync, target: string, line: number, lead: Pick<SuggestionRow, "id" | "what">, now: string): RatedYes {
  const [of, raw] = target.split(":") as [string, string], id = Number(raw);
  const was = db.prepare(`SELECT confirmation_state AS state, updated_at AS at, invalidated_at AS gone FROM ${of === "edge" ? "career_edges" : "career_nodes"} WHERE id = ?`).get(id) as { state: string; at: string; gone: string | null } | undefined;
  if (!was) throw new DecisionError("not_in_use", "It is no longer in use");
  if (was.gone) throw new DecisionError("decided", "You said no to it since");
  const seq = nextSeq(db), join = Number(hasJoins(db) ? (db.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM joins").get() as { id: number }).id : 0);
  const beside = was.state === "owner_confirmed";
  // Its own row, also beside a yes the owner gave to the fact on the same day. It names the line, so it is never the same.
  let evidence: number;
  if (of === "edge") {
    if (!beside) db.prepare("UPDATE career_edges SET confirmation_state = 'owner_confirmed', updated_at = ? WHERE id = ?").run(now, id);
    evidence = addCareerEvidence({ edgeId: id }, { sourceKind: "owner", source: `sosia:suggestion/${lead.id}`, passage: `The owner said it on ${now.slice(0, 10)}: ${said(KeptChangeSchema.parse(JSON.parse(lead.what)), null)}.`, stance: "affirms" }, { db, now }).id;
    reindexEdgeEvidence(db, id, [evidence]);
  } else {
    const { name } = db.prepare("SELECT name FROM career_nodes WHERE id = ?").get(id) as { name: string };
    if (!beside) sayYes(db, id, { now });
    evidence = addCareerEvidence({ nodeId: id }, { sourceKind: "owner", source: `sosia:fact/${id}`, passage: `The owner judged it right on ${now.slice(0, 10)}, line ${line} of what was taken in: ${name}.`, stance: "affirms" }, { db, now }).id;
    reindex(db, id, (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(target) as Array<{ id: number }>).map((item) => item.id));
  }
  return { target, seq, join, state: was.state, at: was.at, said: now, evidence: Number(evidence), ...(beside ? { beside: true as const } : {}) };
}

/** The ratings that say yes to this fact or tie and still have their row. */
function ratedYesesOn(db: DatabaseSync, target: string): RatedYes[] {
  const found = new Map<number, RatedYes>();
  for (const { right } of db.prepare("SELECT json_extract(undo, '$.right') AS right FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.right.target') = ? ORDER BY id").all(target) as Array<{ right: string }>) {
    const one = JSON.parse(right) as RatedYes;
    if (db.prepare("SELECT 1 FROM career_evidence WHERE id = ? AND target = ? AND source_kind = 'owner'").get(one.evidence, target)) found.set(one.evidence, one);
  }
  return [...found.values()].sort((a, b) => a.evidence - b.evidence);
}

/** When the yes that carried a fact or tie was taken back: a rating that says yes to it carries it from now on. */
export function carryRatedYesIn(db: DatabaseSync, target: string): void {
  const [of, raw] = target.split(":") as [string, string], id = Number(raw), table = of === "edge" ? "career_edges" : "career_nodes";
  const now = db.prepare(`SELECT confirmation_state AS state, updated_at AS at FROM ${table} WHERE id = ? AND invalidated_at IS NULL`).get(id) as { state: string; at: string } | undefined;
  const next = now && now.state !== "owner_confirmed" ? ratedYesesOn(db, target)[0] : undefined;
  if (!now || !next) return;
  if (of === "edge") db.prepare("UPDATE career_edges SET confirmation_state = 'owner_confirmed', updated_at = ? WHERE id = ?").run(next.said, id);
  else sayYes(db, id, { now: next.said });
  const { beside: _, ...rest } = next, carries = JSON.stringify({ ...rest, seq: nextSeq(db), state: now.state, at: now.at });
  db.prepare("UPDATE suggestions SET undo = json_set(undo, '$.right', json(?)) WHERE json_extract(undo, '$.right.evidence') = ? AND json_extract(undo, '$.right.target') = ?").run(carries, next.evidence, target);
}

const hasJoins = (db: DatabaseSync): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'joins'").get());

/**
 * Takes back the yes a rating gave, inside a write that is running: the fact or tie is as it was before it, and
 * another yes to it stays. One that something later rests on is refused with what to do first.
 */
export function takeBackRatedYesIn(db: DatabaseSync, rated: RatedYes): void {
  const [of, raw] = rated.target.split(":") as [string, string], id = Number(raw), edge = of === "edge";
  const table = edge ? "career_edges" : "career_nodes";
  const now = db.prepare(`SELECT confirmation_state AS state, updated_at AS at FROM ${table} WHERE id = ?`).get(id) as { state: string; at: string } | undefined;
  const own = db.prepare("SELECT 1 FROM career_evidence WHERE id = ? AND source_kind = 'owner'").get(rated.evidence);
  if (!now || !own) return;
  const joins = readActiveJoins(db).filter((join) => join.id > rated.join);
  const ends = edge ? (db.prepare("SELECT from_id AS fromId, to_id AS toId FROM career_edges WHERE id = ?").get(id) as { fromId: number; toId: number }) : null;
  if (ends ? joinTouchingEdge(joins, id, 0, ends) !== null : joins.some((join) => join.keepId === id || join.dropId === id)) {
    throw new DecisionError("decided", "It was joined with another fact since. Undo that join first");
  }
  // A later yes that went with its paper left its time there, but nothing else says yes any more then.
  const last = (): boolean => db.prepare("SELECT 1 FROM career_evidence WHERE target = ? AND id <> ? AND (source_kind = 'owner' OR owner_confirmed = 1)").get(rated.target, rated.evidence) === undefined;
  const carries = !rated.beside && now.state === "owner_confirmed" && (edge || last() || (db.prepare("SELECT said_at FROM owner_yes WHERE node_id = ?").get(id) as { said_at: string } | undefined)?.said_at === rated.said);
  if (!rated.beside && db.prepare(`SELECT 1 FROM suggestions WHERE state = 'yes' AND accepted_by = 'owner' AND json_extract(undo, '${edge ? "$.edge.id" : "$.nodeId"}') = ? AND json_extract(undo, '$.seq') >= ? LIMIT 1`).get(id, rated.seq)) {
    throw new DecisionError("decided", "You said yes to it again since. Take that yes back first");
  }
  if (carries) {
    if (!edge) db.prepare("DELETE FROM owner_yes WHERE node_id = ?").run(id);
    db.prepare(`UPDATE ${table} SET confirmation_state = ?, updated_at = ? WHERE id = ?`).run(rated.state, now.at === rated.said ? rated.at : now.at, id);
  }
  db.prepare("DELETE FROM career_evidence WHERE id = ?").run(rated.evidence);
  db.prepare("DELETE FROM held_evidence WHERE evidence_id = ?").run(rated.evidence);
  db.prepare("DELETE FROM piece_origin WHERE piece = ?").run(`sosia:evidence/${rated.evidence}`);
  db.prepare("DELETE FROM find_index WHERE link = ?").run(`sosia:evidence/${rated.evidence}`);
  if (!edge) reindex(db, id, (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(rated.target) as Array<{ id: number }>).map((item) => item.id));
  carryRatedYesIn(db, rated.target);
}

/**
 * The owner's no to a tie on file. The edge is withdrawn, not removed:
 * neither end is touched, its evidence leaves the index, it hides from every
 * reader, and re-suggesting the same pair from another paper is seen.
 */
export function sayNoToTie(home: string, edgeId: number, opts: { now?: string } = {}): void {
  const now = opts.now ?? new Date().toISOString();
  write(home, (db) => sayNoToTieIn(db, edgeId, now));
}

/** Whether a graph edge is a tie edge (matching relationOf in either direction, treating uses_skill and practiced_in as equivalent). */
function isTieEdge(fromKind: CareerNodeKind, toKind: CareerNodeKind, relation: string): boolean {
  const matches = (rel: ReturnType<typeof relationOf>): boolean =>
    rel !== null &&
    (rel.relation === relation ||
      ((rel.relation === "uses_skill" || rel.relation === "practiced_in") &&
        (relation === "uses_skill" || relation === "practiced_in")));
  return matches(relationOf(fromKind, toKind)) || matches(relationOf(toKind, fromKind));
}

/** sayNoToTie(), inside a write that is running. */
function sayNoToTieIn(db: DatabaseSync, edgeId: number, now: string): void {
  const edge = db
    .prepare(
      `SELECT e.id, e.from_id, e.to_id, e.relation, e.invalidated_at, f.kind AS from_kind, t.kind AS to_kind
       FROM career_edges e
       LEFT JOIN career_nodes f ON f.id = e.from_id
       LEFT JOIN career_nodes t ON t.id = e.to_id
       WHERE e.id = ?`,
    )
    .get(edgeId) as
    | { id: number; from_id: number; to_id: number; relation: string; invalidated_at: string | null; from_kind: CareerNodeKind | null; to_kind: CareerNodeKind | null }
    | undefined;
  const states = statesFor(db);
  if (!edge || pieceHidden(states, { edgeId }) || (edge.from_kind && notShown(db, edge.from_id)) || (edge.to_kind && notShown(db, edge.to_id))) throw new DecisionError("not_found", `No tie ${edgeId}`);
  if (!edge.from_kind || !edge.to_kind || !isTieEdge(edge.from_kind, edge.to_kind, edge.relation)) {
    throw new DecisionError("decided", `Edge ${edgeId} is not a tie`);
  }
  if (edge.invalidated_at) throw new DecisionError("decided", `Tie ${edgeId} was said no to already`);
  invalidateCareerEdge(edge.id, { db, now });
  const evIds = (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`edge:${edge.id}`) as Array<{ id: number }>).map((item) => Number(item.id));
  if (evIds.length) {
    const links = evIds.map((id) => `sosia:evidence/${id}`);
    db.prepare("DELETE FROM find_index WHERE link IN (SELECT value FROM json_each(?))").run(JSON.stringify(links));
  }
}

function putBack(db: DatabaseSync, table: string, row: Row): void {
  const columns = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).run(...columns.map((c) => row[c] ?? null));
}

interface ActiveJoinRow {
  id: number;
  keep_id: number;
  drop_id: number;
  moved: string;
}

interface JoinMovedEntryLike {
  t?: string;
  id?: number;
  from?: number;
  was?: number;
  to?: number;
  seq?: number;
  auto?: number;
}

function readActiveJoins(db: DatabaseSync): Array<{ id: number; keepId: number; dropId: number; seq: number; auto: number; moved: JoinMovedEntryLike[] }> {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'joins'").get()) return [];
  const rows = db.prepare("SELECT id, keep_id, drop_id, moved FROM joins WHERE undone_at IS NULL ORDER BY id").all() as unknown as ActiveJoinRow[];
  return rows.map((row) => {
    let moved: JoinMovedEntryLike[] = [];
    try {
      const parsed = JSON.parse(row.moved) as unknown;
      if (Array.isArray(parsed)) moved = parsed as JoinMovedEntryLike[];
    } catch {
      moved = [];
    }
    const meta = moved.find((e) => e.t === "meta");
    return {
      id: Number(row.id),
      keepId: Number(row.keep_id),
      dropId: Number(row.drop_id),
      seq: typeof meta?.seq === "number" ? meta.seq : 0,
      auto: typeof meta?.auto === "number" ? meta.auto : 0,
      moved,
    };
  });
}

function joinTouchingEdge(
  joins: ReturnType<typeof readActiveJoins>,
  edgeId: number,
  seq: number,
  ends?: { fromId?: number; toId?: number },
): number | null {
  for (const join of joins) {
    if (ends && (join.dropId === ends.fromId || join.dropId === ends.toId)) return join.id;
    const preJoin = seq <= join.seq;
    for (const e of join.moved) {
      if ((e.t === "edge_drop" && e.id === edgeId) || (e.t === "edge_new" && e.from === edgeId) || (e.t === "ev_edge" && e.was === edgeId)) {
        return join.id;
      }
      if (preJoin && ((e.t === "edge_new" && e.id === edgeId) || (e.t === "ev_edge" && e.to === edgeId) || (e.t === "edge_drop" && e.to === edgeId))) {
        return join.id;
      }
    }
  }
  return null;
}

/** Takes a yes to a tie back: restores the edge and its evidence to the row, and puts the tie back to waiting. */
function takeBackTie(db: DatabaseSync, row: SuggestionRow, undo: Undo & { edge: EdgeUndo }, press?: string, now?: string): void {
  const { edge } = undo;
  const activeJoin = joinTouchingEdge(readActiveJoins(db), edge.id, undo.seq, { fromId: edge.fromId, toId: edge.toId });
  if (activeJoin !== null) {
    throw new DecisionError("decided", `A later join (join ${activeJoin}) rests on this tie; undo that join first`);
  }
  const later = db
    .prepare("SELECT id FROM suggestions WHERE state = 'yes' AND id <> ? AND json_extract(undo, '$.edge.id') = ? AND json_extract(undo, '$.seq') > ? LIMIT 1")
    .get(row.id, edge.id, undo.seq) as { id: number } | undefined;
  if (later) throw new DecisionError("decided", `A later yes (suggestion ${later.id}) changed the same tie; take that one back first`);

  const target = `edge:${edge.id}`;
  db.prepare("DELETE FROM evidence_set_aside WHERE suggestion_id = ?").run(row.id);
  const hasPieceCopy = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'piece_copy'").get());
  const dropEv = db.prepare("DELETE FROM career_evidence WHERE id = ? AND target = ?");
  const dropHeld = db.prepare("DELETE FROM held_evidence WHERE evidence_id = ?");
  const dropOrigin = db.prepare("DELETE FROM piece_origin WHERE piece = ?");
  const dropCopy = hasPieceCopy ? db.prepare("DELETE FROM piece_copy WHERE copy_id = ? OR original_id = ?") : null;
  const dropAside = db.prepare("DELETE FROM evidence_set_aside WHERE evidence_id = ?");
  const dropIndex = db.prepare("DELETE FROM find_index WHERE link = ?");
  for (const evidenceId of edge.added) {
    dropEv.run(evidenceId, target);
    dropHeld.run(evidenceId);
    dropOrigin.run(`sosia:evidence/${evidenceId}`);
    dropCopy?.run(evidenceId, evidenceId);
    dropAside.run(evidenceId);
    dropIndex.run(`sosia:evidence/${evidenceId}`);
  }
  const unmark = db.prepare("UPDATE career_evidence SET owner_confirmed = ?, stance = ?, source_kind = COALESCE(?, source_kind) WHERE id = ? AND target = ?");
  for (const item of edge.marked) {
    unmark.run(item.owner_confirmed, item.stance, item.source_kind ?? null, item.id, target);
  }
  const edgeEnds =
    edge.was === null
      ? (db.prepare("SELECT from_id, to_id FROM career_edges WHERE id = ?").get(edge.id) as { from_id: number; to_id: number } | undefined)
      : undefined;
  if (edge.was === null) {
    removeCareerEdge(edge.id, { db });
    dropOrigin.run(`sosia:edge/${edge.id}`);
  } else {
    const { id: edgeId, ...fields } = edge.was;
    const columns = Object.keys(fields);
    db.prepare(`UPDATE career_edges SET ${columns.map((c) => `"${c}" = ?`).join(", ")} WHERE id = ?`).run(
      ...columns.map((c) => fields[c] ?? null),
      edgeId ?? edge.id,
    );
    carryRatedYesIn(db, target);
  }
  if (waitAgain(db, row)) {
    const change = KeptChangeSchema.parse(JSON.parse(row.what));
    noteOwnerTakeBackUndone(db, row, change, press ?? `tb_${randomBytes(8).toString("hex")}`, now ?? new Date().toISOString());
  }
  if (edgeEnds) {
    pruneEmptyAutoMadeEmployer(db, Number(edgeEnds.from_id));
    pruneEmptyAutoMadeEmployer(db, Number(edgeEnds.to_id));
  }
}

/** Takes a yes back: every row it changed is as it was before, and the suggestion waits again. */
export function takeBack(home: string, id: number): void {
  write(home, (db) => keepCertificatesOne(db, () => takeBackIn(db, id)));
}

/**
 * Takes back a certificate the owner typed (rt-103): all that their typing made, or nothing. `suggestion` and `fact`
 * are what saving it answered. Stricter than takeBack(), which would take a later tie or no along with the fact: here
 * whatever came after stays, and the certificate with it. A paper that only waits rests on nothing and stays.
 */
export function typedCertificateUndone(home: string, suggestion: number, fact: number): void {
  write(home, (db) => {
    const row = db
      .prepare("SELECT undo FROM suggestions WHERE id = ? AND state = 'yes' AND from_source GLOB 'sosia:owner/*' AND from_source NOT GLOB 'sosia:owner/card/*' AND json_extract(what, '$.do') = 'fact' AND json_extract(what, '$.kind') = 'certification'")
      .get(suggestion) as { undo: string | null } | undefined;
    const undo = row?.undo ? (JSON.parse(row.undo) as Undo) : null;
    if (!undo || undo.nodeId !== fact || undo.node) throw new DecisionError("not_found", `No typed certificate ${fact}`);
    const own = new Set(undo.added ?? []), ownTies = new Set(undo.certificateEdges ?? []);
    const evidence = db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${fact}`) as Array<{ id: number }>;
    const ties = db.prepare("SELECT id FROM career_edges WHERE from_id = ? OR to_id = ?").all(fact, fact) as Array<{ id: number }>;
    if (evidence.some((one) => !own.has(Number(one.id))) || ties.some((one) => !ownTies.has(Number(one.id)))) throw new DecisionError("decided", LATER_RESTS);
    keepCertificatesOne(db, () => takeBackIn(db, suggestion));
  });
}

/** What is said when something newer stands where an undo would put a certificate again. */
export const LATER_RESTS = "A later change rests on this line; take that one back first.";

/**
 * The one guard of everything that takes something back, inside a write that is running: when it would leave two
 * certificates on file that say the same, and did not before, nothing is changed. Of a held one it says nothing and
 * is not stopped by it.
 */
export function keepCertificatesOne<T>(db: DatabaseSync, undo: () => T, refusal: () => Error = () => new DecisionError("decided", LATER_RESTS)): T {
  const before = certificateTwins(db);
  const done = undo();
  for (const pair of certificateTwins(db)) if (!before.has(pair)) throw refusal();
  return done;
}

/** takeBack(), inside a write that is running. */
export function takeBackIn(db: DatabaseSync, id: number): void {
  const row = db.prepare("SELECT undo FROM suggestions WHERE id = ?").get(id) as { undo: string | null } | undefined;
  const wentWithIt = row?.undo ? piecesOfYes(db, id, JSON.parse(row.undo) as Undo) : null;
  takeBackYes(db, id);
  wentWithIt?.();
}
function takeBackYes(db: DatabaseSync, id: number): void {
    const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
    if (!row) throw new DecisionError("not_found", `No suggestion ${id}`);
    if (row.state !== "yes" || !row.undo) throw new DecisionError("decided", `Suggestion ${id} has no yes to take back`);
    const undo = JSON.parse(row.undo) as Undo;
    if (row.accepted_by === "auto" && !undo.edge) throw new DecisionError("decided", "That was taken in automatically. Undo it in the log of automatic acceptances");
    if (undo.forgotten) throw new DecisionError("decided", "Part of this decision was forgotten; it cannot be restored");
    if (undo.nothing) undo.node = undo.yes = null;
    const press = `tb_${randomBytes(8).toString("hex")}`;
    const undoneAt = new Date().toISOString();
    if (undo.edge) {
      takeBackTie(db, row, undo as Undo & { edge: EdgeUndo }, press, undoneAt);
      return;
    }
    const nodeId = undo.nodeId;
    if (nodeId === undefined) throw new DecisionError("decided", `Suggestion ${id} has no yes to take back`);
    const activeJoins = readActiveJoins(db);
    if (activeJoins.length) {
      for (const join of activeJoins) {
        if (join.dropId === nodeId || (join.keepId === nodeId && (undo.seq <= join.seq || (!undo.node && !undo.facet)))) {
          throw new DecisionError("decided", `A later join (join ${join.id}) rests on this fact; undo that join first`);
        }
        if (undo.madeEmployer && (join.dropId === undo.madeEmployer.id || (join.keepId === undo.madeEmployer.id && undo.seq <= join.seq))) {
          throw new DecisionError("decided", `A later join (join ${join.id}) rests on this fact; undo that join first`);
        }
      }
      for (const empEdge of undo.employerEdges ?? []) {
        const hit = joinTouchingEdge(activeJoins, empEdge.id, undo.seq);
        if (hit !== null) {
          throw new DecisionError("decided", `A later join (join ${hit}) rests on this fact; undo that join first`);
        }
      }
    }
    const later = db.prepare("SELECT id FROM suggestions WHERE state = 'yes' AND id <> ? AND json_extract(undo, '$.nodeId') = ? AND json_extract(undo, '$.seq') > ? LIMIT 1").get(id, nodeId, undo.seq) as { id: number } | undefined;
    if (later) throw new DecisionError("decided", `A later yes (suggestion ${later.id}) changed the same fact; take that one back first`);

    // A yes before this one can have gone with its paper since, in a twin from before forgetting settled that (yes-went.ts).
    const went = undo.node?.confirmation_state === "owner_confirmed" && undo.yes && undo.added && !undo.facet ? yesWent(db, nodeId, () => everForgotten(db), undo.added, undo.marked) : null;
    if (went) undo.yes = null;
    if (went === "nothing") undo.node = null;
    else if (went) undo.node!.confirmation_state = "inferred";

    // When this fact goes with the take-back (undo.node === null), first take back every accepted tie on it, newest seq first (D35).
    if (!undo.node && !undo.facet) {
      const ties = (
        db
          .prepare(
            `SELECT * FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.edge.fromId') = ?
             UNION
             SELECT * FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.edge.toId') = ?`,
          )
          .all(nodeId, nodeId) as unknown as SuggestionRow[]
      )
        .map((tieRow) => ({ row: tieRow, undo: tieRow.undo ? (JSON.parse(tieRow.undo) as Undo) : null }))
        .filter((item): item is { row: SuggestionRow; undo: Undo & { edge: EdgeUndo } } => Boolean(item.undo?.edge))
        .sort((a, b) => b.undo.seq - a.undo.seq);
      for (const tie of ties) {
        if (tie.undo.forgotten) throw new DecisionError("decided", "Part of a tie on this fact was forgotten; it cannot be restored");
        takeBackTie(db, tie.row, tie.undo, press, undoneAt);
      }
    }

    const target = `node:${nodeId}`;
    const hasPieceCopy = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'piece_copy'").get());
    const now = (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(target) as Array<{ id: number }>).map((item) => item.id);
    // Only what the yes did is undone. Evidence the owner removed since stays removed; nothing is put back.
    const before = new Set((undo.evidence ?? []).map((evidence) => Number(evidence.id)));
    const added = undo.added ?? now.filter((evidenceId) => !before.has(evidenceId));
    const marked: Marked[] = undo.marked ?? (undo.evidence ?? []).map((evidence) => ({ id: Number(evidence.id), owner_confirmed: Number(evidence.owner_confirmed), stance: (evidence.stance as string | null) ?? null }));
    db.prepare("DELETE FROM evidence_set_aside WHERE suggestion_id = ?").run(id);
    const drop = db.prepare("DELETE FROM career_evidence WHERE id = ? AND target = ?");
    const dropCopy = hasPieceCopy ? db.prepare("DELETE FROM piece_copy WHERE copy_id = ? OR original_id = ?") : null;
    for (const evidenceId of added) {
      drop.run(evidenceId, target);
      db.prepare("DELETE FROM piece_origin WHERE piece = ?").run(`sosia:evidence/${evidenceId}`);
      dropCopy?.run(evidenceId, evidenceId);
    }
    const unhold = db.prepare("DELETE FROM held_evidence WHERE evidence_id = ?");
    for (const evidenceId of added) unhold.run(evidenceId);
    const unmark = db.prepare("UPDATE career_evidence SET owner_confirmed = ?, stance = ?, source_kind = COALESCE(?, source_kind) WHERE id = ? AND target = ?");
    for (const item of marked) unmark.run(item.owner_confirmed, item.stance, item.source_kind ?? null, item.id, target);
    if (undo.facet && undo.change.do === "facet") {
      // Only this answer's words go; what was there before, and a yes said to the thing itself since, stay.
      const { facet, value } = undo.change;
      const onFile = listCareerFacets(nodeId, { db }).find((item) => item.facet === facet) ?? null;
      const left = withoutWords(onFile?.value ?? null, value);
      const { had } = undo.facet;
      const base = { nodeId, facet };
      if (onFile && left !== null) {
        // Words are left: what stood before the yes, or what was written since.
        const stood = had?.status === "answered" ? had : { status: "answered" as const, source: onFile.source === row.from_source ? `sosia:fact/${nodeId}` : onFile.source, updatedAt: onFile.updatedAt };
        restoreCareerFacet(nodeId, facet, { ...base, ...stood, value: left }, { db });
      } else restoreCareerFacet(nodeId, facet, had?.status === "skipped" ? { ...base, ...had, value: null } : null, { db });
      reindex(db, nodeId, now);
      if (waitAgain(db, row)) noteOwnerTakeBackUndone(db, row, KeptChangeSchema.parse(JSON.parse(row.what)), press, undoneAt);
      pruneEmptyAutoMadeEmployer(db, nodeId);
      return;
    }
    const dropTargetEvidence = (targetKey: string): void => {
      const evIds = (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(targetKey) as Array<{ id: number }>).map((item) => Number(item.id));
      for (const evId of evIds) {
        db.prepare("DELETE FROM career_evidence WHERE id = ?").run(evId);
        db.prepare("DELETE FROM held_evidence WHERE evidence_id = ?").run(evId);
        db.prepare("DELETE FROM piece_origin WHERE piece = ?").run(`sosia:evidence/${evId}`);
        dropCopy?.run(evId, evId);
        db.prepare("DELETE FROM evidence_set_aside WHERE evidence_id = ?").run(evId);
        db.prepare("DELETE FROM find_index WHERE link = ?").run(`sosia:evidence/${evId}`);
      }
    };
    for (const edge of undo.certificateEdges ?? []) {
      dropTargetEvidence(`edge:${edge}`);
      db.prepare("DELETE FROM career_edges WHERE id = ? AND to_id = ?").run(edge, nodeId);
      db.prepare("DELETE FROM piece_origin WHERE piece = ?").run(`sosia:edge/${edge}`);
    }
    if (!undo.node) keepNamesOf(db, [nodeId], new Date().toISOString());
    takeBackEmployer(db, id, undo);
    db.prepare("DELETE FROM owner_yes WHERE node_id = ?").run(nodeId);
    if (undo.yes) putBack(db, "owner_yes", undo.yes);
    if (undo.node) {
      const live = db.prepare("SELECT name, attributes FROM career_nodes WHERE id = ?").get(nodeId) as { name: string; attributes: string } | undefined;
      const kept = live ? JSON.parse(live.attributes) as Record<string, unknown> : {};
      const raw = undo.node.attributes;
      const restored = typeof raw === "string" ? JSON.parse(raw) as Record<string, unknown> : raw && typeof raw === "object" ? { ...(raw as Record<string, unknown>) } : {};
      for (const key of LIFE_KEYS) {
        if (key in kept) restored[key] = kept[key];
        else delete restored[key];
      }
      undo.node.attributes = JSON.stringify(restored);
      const years = yearsSaidSince(db, nodeId, undo.seq, { from: (undo.node.valid_from ?? null) as string | null, to: (undo.node.valid_to ?? null) as string | null });
      Object.assign(undo.node, { valid_from: years.from, valid_to: years.to });
      const { id: restoredId, ...fields } = undo.node;
      const columns = Object.keys(fields);
      if (live && fields.name !== live.name) keepName(db, Number(restoredId ?? nodeId), new Date().toISOString());
      db.prepare(`UPDATE career_nodes SET ${columns.map((c) => `"${c}" = ?`).join(", ")} WHERE id = ?`).run(...columns.map((c) => fields[c] ?? null), restoredId ?? nodeId);
    } else {
      // Remove evidence of every remaining edge touching this node before DELETE FROM career_nodes cascades career_edges.
      for (const edge of db.prepare("SELECT id FROM career_edges WHERE from_id = ? OR to_id = ?").all(nodeId, nodeId) as Array<{ id: number }>) {
        dropTargetEvidence(`edge:${edge.id}`);
        db.prepare("DELETE FROM piece_origin WHERE piece = ?").run(`sosia:edge/${edge.id}`);
      }
      dropTargetEvidence(target);
      db.prepare("DELETE FROM career_nodes WHERE id = ?").run(nodeId);
      db.prepare("DELETE FROM piece_origin WHERE piece = ?").run(`sosia:fact/${nodeId}`);
    }
    if (undo.node) carryRatedYesIn(db, target);
    reindex(db, nodeId, now);
    if (waitAgain(db, row)) noteOwnerTakeBackUndone(db, row, KeptChangeSchema.parse(JSON.parse(row.what)), press, undoneAt);
    if (undo.node) pruneEmptyAutoMadeEmployer(db, nodeId);
    dropCarried(db, undo.carried);
    takeBackSame(db, undo.beside);
}

/** A yes taken back waits again, unless it came from an answer the owner took back meanwhile, or was made for the yes: then it goes. Returns true when kept as waiting. */
function waitAgain(db: DatabaseSync, row: SuggestionRow): boolean {
  const gone = madeForYes(row) || row.from_source.startsWith("sosia:owner/") || sourcesOf(row).some((source) => {
    const turn = interviewTurn(db, source.source);
    return turn && !db.prepare("SELECT 1 FROM passages WHERE recording_id = ? AND seq = ?").get(turn.recording, turn.turn);
  });
  if (gone) {
    db.prepare("DELETE FROM suggestions WHERE id = ?").run(row.id);
    return false;
  }
  db.prepare("UPDATE suggestions SET state = 'waiting', decided_at = NULL, undo = NULL, accepted_by = NULL WHERE id = ?").run(row.id);
  return true;
}

// ---- Material the owner adds (story ap-09) ----

/** The original files the owner added, kept under the twin's folder by their hash. */
export const FILES_DIR = "files";
const EXTENSIONS = new Set([".pdf", ".docx", ".doc", ".odt", ".rtf", ".html", ".htm", ".txt", ".md", ".vtt", ".srt", ".text"]);

/** Only the file's own name: a folder it came from can say more than the owner meant to. */
export const fileName = (name: string): string => path.basename(name.replaceAll("\\", "/")).trim().slice(0, 200) || "document";

/** Keeps the original bytes once, as files/<sha256><ext>, and gives that name back. */
function keptName(hash: string, name: string, read: Read): string {
  const ext = path.extname(name).toLowerCase();
  return `${hash}${EXTENSIONS.has(ext) ? ext : read.kind === "text" ? ".txt" : `.${read.kind}`}`;
}

function writeKept(home: string, kept: string, bytes: Uint8Array): void {
  const dir = path.join(home, FILES_DIR);
  const file = path.join(dir, kept);
  if (fs.existsSync(file)) return;
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, bytes, { mode: 0o600 });
  fs.renameSync(part, file);
}

export type Added =
  | { as: "document"; link: string; id: number; name: string; added: boolean; lines: number; pages: number | null; note: "no text" | "pictures only" | null }
  | { as: "recording"; link: string; id: number; name: string; added: boolean; turns: number; held: string | null; searchable: number };

/**
 * Adds one file the owner gave: its text comes out, the file is kept under
 * files/, and it becomes a document, or a recording when it is a transcript.
 * The same file twice is one document. A PDF without text is kept, and says
 * so. Throws a ReadError that says why when the file cannot be read.
 */
export async function addFile(home: string, input: { name: string; bytes: Uint8Array; as?: "document" | "transcript"; date?: string }, opts: { now?: string } = {}): Promise<Added> {
  const name = fileName(input.name);
  const read = await readFile(name, input.bytes);
  return write(home, db => addFileIn(db, home, input, read, opts));
}

/** Prepared by the caller before the transaction; caller holds the folder lock. */
export function addFileIn(db: DatabaseSync, home: string, input: { name: string; bytes: Uint8Array; as?: "document" | "transcript"; date?: string }, read: Read, opts: { now?: string } = {}): Added {
  const name = fileName(input.name);
  const hash = createHash("sha256").update(input.bytes).digest("hex");
  const kept = keptName(hash, name, read);
  if (input.as === "transcript") return addTranscriptIn(db, home, { name, text: read.text, file: kept, bytes: input.bytes, ...(input.date ? { date: input.date } : {}) }, opts);
  keptOut(home, "document", [hash, createHash("sha256").update(read.text).digest("hex")]);
  return (() => {
    const now = opts.now ?? new Date().toISOString();
    writeKept(home, kept, input.bytes);
    const added = db.prepare("INSERT INTO documents (name, hash, file, text, added_at, read_note) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (hash) DO NOTHING").run(name, hash, kept, read.text, now, read.note ?? null);
    const row = db.prepare("SELECT id, name, text, read_note FROM documents WHERE hash = ?").get(hash) as { id: number; name: string; text: string; read_note: "pictures only" | null };
    checkPaperIn(db, Number(row.id), row.name, row.text, { now });
    return {
      as: "document",
      link: `sosia:document/${row.id}`,
      id: Number(row.id),
      name: row.name,
      added: Number(added.changes) > 0,
      lines: row.text ? row.text.split("\n").length : 0,
      pages: read.pages,
      note: row.text.trim() ? null : row.read_note ?? "no text",
    };
  })();
}

/**
 * Adds a transcript as a recording, held by the same rules as one the import
 * brings: until the owner's voice is named in it and nothing in it looks
 * private. Only the owner's turns become searchable.
 */
export function addTranscript(home: string, input: { name: string; text: string; date?: string; file?: string; bytes?: Uint8Array }, opts: { now?: string } = {}): Added {
  return write(home, db => addTranscriptIn(db, home, input, opts));
}

export function addTranscriptIn(db: DatabaseSync, home: string, input: { name: string; text: string; date?: string; file?: string; bytes?: Uint8Array }, opts: { now?: string } = {}): Added {
  const turns = readTranscript(input.text);
  if (!turns.length) throw new ReadError("No one speaks in this text. A transcript has lines like \"Name: what they said\", with or without a time.");
  const body = writeTranscript(turns);
  const hash = createHash("sha256").update(body).digest("hex");
  const title = input.name.trim().replace(/\.(txt|md|vtt|srt|text|pdf|docx|doc|odt|rtf|html?)$/i, "") || "Transcript";
  keptOut(home, "recording", [hash, recordingPrint("transcript", hash), ...(input.bytes ? [createHash("sha256").update(input.bytes).digest("hex")] : [])]);
  return (() => {
    const now = opts.now ?? new Date().toISOString();
    if (input.file && input.bytes) writeKept(home, input.file, input.bytes);
    const added = db
      .prepare(
        `INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, file_path, ingested_at, updated_at)
         VALUES ('transcript', ?, ?, ?, ?, ?, '{}', ?, ?, ?, ?) ON CONFLICT (source, external_id) DO NOTHING`,
      )
      .run(hash, input.date ?? now, title, JSON.stringify([...new Set(turns.map((turn) => turn.speaker))]), body, hash, input.file ?? null, now, now);
    const row = db.prepare("SELECT id, title FROM episodes WHERE source = 'transcript' AND external_id = ?").get(hash) as { id: number; title: string };
    const id = Number(row.id);
    const result = reindexRecording(db, id, namesOf(db));
    return { as: "recording", link: `sosia:recording/${id}`, id, name: row.title, added: Number(added.changes) > 0, turns: turns.length, ...result };
  })();
}

/** A source the owner forgot (so-16) is not taken back, by any of its prints. */
export function keptOut(home: string, what: "document" | "recording", prints: readonly string[]): void {
  const forgotten = forgottenIn(home);
  if (prints.some((print) => forgotten.has(print))) throw new ForgottenError(what);
}

/**
 * Keeps one commit's record word for word (so-23): its message and the names
 * of the files it touched, never their contents. The same commit is kept
 * once. Its link is sosia:commit/<hash>.
 */
export function addCommit(home: string, input: { hash: string; text: string; name: string }, opts: { now?: string } = {}): { link: string; added: boolean } {
  const hash = input.hash.toLowerCase();
  if (!COMMIT.test(`sosia:commit/${hash}`)) throw new Error(`Not a commit's hash: ${input.hash}`);
  if (!squeeze(input.text)) throw new Error("The commit's record is empty");
  return write(home, (db) => {
    const added = db
      .prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, NULL, ?, ?) ON CONFLICT (hash) DO NOTHING")
      .run(input.name.trim().slice(0, 200) || "Commit", commitKey(hash), input.text, opts.now ?? new Date().toISOString());
    return { link: `sosia:commit/${hash}`, added: Number(added.changes) > 0 };
  });
}

/** Pasted text, kept as a document word for word. */
export function addText(home: string, input: { name: string; text: string }, opts: { now?: string } = {}): Added {
  const text = input.text.replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "");
  if (!squeeze(text)) throw new ReadError("There is no text to add.");
  const name = input.name.trim().slice(0, 200) || "Pasted text";
  const { id, link, added } = addDocument(home, { name, text }, opts);
  return { as: "document", link, id, name, added, lines: text.split("\n").length, pages: null, note: null };
}

/** The names the owner goes by, as the twin keeps them. */
export const namesOf = (db: DatabaseSync): string[] => {
  try {
    const names = JSON.parse(getMeta(db, "owner_names") ?? "[]") as unknown;
    return Array.isArray(names) ? names.filter((name): name is string => typeof name === "string") : [];
  } catch {
    return [];
  }
};

/** Changes what the owner said about one recording, then checks it again. */
function choose(home: string, link: number | string, change: (choices: Choices, db: DatabaseSync, id: number) => Choices): { link: string; held: string | null; searchable: number } {
  const id = typeof link === "number" ? link : Number(/^(?:sosia:recording\/)?(\d+)$/.exec(String(link))?.[1] ?? Number.NaN);
  if (!Number.isInteger(id)) throw new DecisionError("not_found", `Not a recording: ${String(link)}`);
  return write(home, (db) => {
    const row = db.prepare(`SELECT metadata, ${CHECKED_SQL} AS checked FROM episodes WHERE id = ?`).get(id) as { metadata: string | null; checked: number } | undefined;
    if (!row) throw new DecisionError("not_found", `There is no recording ${id}`);
    const metadata = metadataOf(row.metadata);
    const next = change(choicesOf(row.metadata), db, id);
    db.prepare("UPDATE episodes SET metadata = ?, updated_at = ? WHERE id = ?").run(JSON.stringify({ ...metadata, sosia: next }), new Date().toISOString(), id);
    if (row.checked) return { link: `sosia:recording/${id}`, ...reindexRecording(db, id, namesOf(db)) };
    // One from another program has no words in the index: whether it waits is asked on reading, and what it holds back with it.
    holdEvidenceAgain(db);
    indexEvidence(db);
    return { link: `sosia:recording/${id}`, held: recordingHoldOf(db, id), searchable: 0 };
  });
}

/** The owner says "that is me": this speaker's words in this recording are theirs. */
export function nameSpeaker(home: string, recording: number | string, speaker: string) {
  const said = speaker.trim();
  return choose(home, recording, (choices, db, id) => {
    if (!speakersIn(db, id).some((one) => one.name === said)) throw new DecisionError("not_found", `No one called "${said}" speaks in this recording`);
    return { ...choices, ownerSpeakers: [...new Set([...(choices.ownerSpeakers ?? []), said])] };
  });
}

/** Takes back "that is me". */
export function unnameSpeaker(home: string, recording: number | string, speaker: string) {
  return choose(home, recording, (choices) => {
    const left = (choices.ownerSpeakers ?? []).filter((name) => name !== speaker.trim());
    const { ownerSpeakers: _drop, ...rest } = choices;
    return left.length ? { ...rest, ownerSpeakers: left } : rest;
  });
}

/** The owner has looked and it is not private: it may be searched, once their voice is named in it. */
export function releaseRecording(home: string, recording: number | string) {
  const result = choose(home, recording, (choices) => {
    const { heldByOwner: _drop, ...rest } = choices;
    return { ...rest, notPrivate: true };
  });
  followHolds(home);
  return result;
}

/** The owner holds it again: nothing in it is searched, whatever else is true. */
export function holdRecording(home: string, recording: number | string) {
  return choose(home, recording, (choices) => {
    const { notPrivate: _drop, ...rest } = choices;
    return { ...rest, heldByOwner: true };
  });
}

/**
 * The owner marks lines of a document and says what they show: one
 * suggestion, from `sosia:document/<id>#line=<first>` (`#slide=<n>` in a
 * presentation), so the evidence it becomes opens the document there. It waits for the owner's yes
 * like any other.
 */
export function suggestFromLines(home: string, input: { document: number; from: number; to?: number; change: Change }, opts: { now?: string } = {}): "added" | "seen" | "refused" {
  const from = Math.trunc(input.from);
  const to = Math.trunc(input.to ?? input.from);
  if (!(from >= 1) || to < from) return "refused";
  const db = openTwin(home);
  let row: { name: string; text: string } | undefined;
  try {
    row = db.prepare("SELECT name, text FROM documents WHERE id = ?").get(input.document) as { name: string; text: string } | undefined;
  } finally {
    db.close();
  }
  const lines = row?.text.split("\n") ?? [];
  if (!row || to > lines.length) return "refused";
  const passage = lines.slice(from - 1, to).join("\n");
  const { at, place } = placeOf(row.name, lines, from, to);
  return suggest(home, { source: `sosia:document/${input.document}${at}`, change: input.change, passage, place }, opts);
}

// ---- taken in without the owner's yes (rt-27b, rt-66) ----

/** One fact line a pass takes in: its waiting suggestions, and the fact on file it is about or null. */
export interface AutoLine {
  rows: readonly SuggestionRow[];
  fact: number | null;
  change: Extract<Change, { do: "fact" }>;
  /** As it was before a judgement took it out: the number its fact had, and whether it had no employer on file. */
  number?: number;
  alone?: boolean;
}
/** One tie line a pass takes in: its waiting tie suggestions, resolved ends, and any extra stay passages (D36). */
export interface AutoTieLine {
  rows: readonly SuggestionRow[];
  nearId: number;
  farId: number;
  relation: CareerEdgeRelation;
  fromNear: boolean;
  extraSources?: ReadonlyArray<{ source: string; passage: string; program?: string | null }>;
}
/** What a pass did, and what undoing it takes away. */
export type TookIn =
  | {
      fact: number;
      made: boolean;
      added: number[];
      /** Employer node touched as a `madeEmployer` alongside this fact, for holding, indexing, and pass state. */
      madeEmployer?: { id: number; name: string; created: boolean; added: number[] };
      /** Employer edge touched alongside this fact, for holding, indexing, and pass state. */
      employerEdge?: { id: number; created: boolean; added: number[] };
    }
  | { edge: number; made: boolean; added: number[] };

/**
 * Puts one fact line to use, inside a write that is running, and marks it as automatic. It never writes
 * the owner's yes, a summary or a level. A fact that is on file keeps its row as it is and only gets the sources.
 * Updates `facts` incrementally so later lines and ties in the same pass see newly made ends without regrouping.
 * The caller ends with indexTakenIn().
 */
export function takeInIn(
  db: DatabaseSync,
  line: AutoLine,
  { now, holds, facts, seq, skipSource, madeEmployerIds, heldNow = facts }: { now: string; holds: Holds; facts: ReturnType<typeof factIdentities>; seq: number; skipSource?: (source: string, passage: string) => boolean; madeEmployerIds?: Set<number>; /** The facts with what is held now, when `facts` looks past that. */ heldNow?: FactIdentities },
): Extract<TookIn, { fact: number }> {
  const { change } = line, made = line.fact === null;
  const employer = change.employer ? facts.employerKeys.get(careerNodeKey("employer", change.employer)) : undefined;
  const attributes: Record<string, string | number | boolean | string[] | null> | undefined =
    change.kind === "certification"
      ? { issuer: change.issuer ?? null, credentialId: change.credentialId ?? null }
      : change.employer
        ? { suggestionEmployer: change.employer, ...(employer?.startsWith("node:") ? { suggestionEmployerId: Number(employer.slice(5)) } : {}) }
        : undefined;
  const fact = line.fact ?? sameNumber(db, upsertCareerNode({
    kind: change.kind,
    name: change.name,
    identityKey: freeKey(change, db),
    validFrom: change.from ?? null,
    validTo: change.to ?? null,
    confirmationState: "proposed",
    ...(attributes ? { attributes } : {}),
  }, { db, now }).id, change, line.rows.map((row) => row.id), facts, line.number);
  if (made) {
    // Later lines and ties in the same pass see this end immediately without reloading factIdentities.
    if (change.kind === "employer") {
      const empKey = careerNodeKey("employer", change.name);
      const empRef = `node:${fact}`;
      facts.employerKeys.set(empKey, empRef);
      for (const entry of facts.entries) {
        if (entry.identity.employer === empKey) entry.identity.employer = empRef;
      }
      if (facts.gluedByKey) {
        for (const list of facts.gluedByKey.values()) {
          for (const entry of list) {
            if (entry.identity.employer === empKey) entry.identity.employer = empRef;
          }
        }
      }
    }
    const row = db.prepare("SELECT n.*, NULL AS said_at FROM career_nodes n WHERE n.id = ?").get(fact) as FactRow | undefined;
    if (row) {
      const id = suggestionIdentity(change, facts);
      const storedEmployer = employer?.startsWith("node:") ? employer : id.employer;
      const entry = { row, identity: { ...id, employer: SCOPED.has(row.kind) ? storedEmployer : null } };
      facts.entries.push(entry);
      const byId = facts.byId.get(fact) ?? [];
      byId.push(entry);
      facts.byId.set(fact, byId);
      const key = `${id.kind}:${id.key}`;
      const byKey = facts.byKey.get(key) ?? [];
      byKey.push(entry);
      facts.byKey.set(key, byKey);
    }
  }
  const target = `node:${fact}`, added: number[] = [];
  const known = db.prepare("SELECT 1 FROM career_evidence WHERE target = ? AND source = ? AND passage = ?");
  const updateSug = db.prepare("UPDATE suggestions SET state = 'yes', decided_at = ?, undo = ?, accepted_by = 'auto' WHERE id = ?");
  const namedEmployer = !line.alone && SCOPED.has(change.kind) && change.employer?.trim() ? change.employer.trim() : null;
  let madeEmployer: { id: number; name: string; created: boolean; added: number[] } | undefined;
  let employerEdge: { id: number; created: boolean; added: number[] } | undefined;
  for (const row of line.rows) {
    const said = JSON.parse(row.what) as Change;
    const origin = (db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(`sosia:suggestion/${row.id}`) as { program: string } | undefined)?.program ?? programOf(row.from_source);
    if (made && origin) noteProgram(db, `sosia:fact/${fact}`, origin);
    for (const source of sourcesOf(row)) {
      if (holds(source.source) !== null || skipSource?.(source.source, source.passage) || known.get(target, source.source, source.passage.trim())) continue;
      const evidence = addCareerEvidence({ nodeId: fact }, { sourceKind: sourceKindOf(db, target, source.source), source: source.source, passage: source.passage, stance: said.do === "evidence" ? said.stance : null }, { db, now });
      evidence.id = sameEvidence(db, evidence.id, "own", [row.id]);
      added.push(evidence.id);
      const program = source.program ?? programOf(source.source) ?? (JSON.parse(row.sources ?? "[]").length ? null : origin);
      if (program) noteProgram(db, `sosia:evidence/${evidence.id}`, program);
    }
    let rowEmployerEdges: EmployerEdge[] | undefined;
    let rowMadeEmployer: MadeEmployer | undefined, createdEmployer = false;
    if (namedEmployer) {
      const edgeResult = writeEmployerEdge(db, fact, namedEmployer, row, "auto", now, {
        change,
        facts,
        deferHold: true,
        ...(madeEmployerIds ? { madeEmployerIds } : {}),
      });
      if (edgeResult) {
        rowEmployerEdges = [edgeResult.edge];
        if (!employerEdge) {
          employerEdge = {
            id: edgeResult.edge.id,
            created: edgeResult.createdEdge === true,
            added: [...(edgeResult.edge.added ?? [])],
          };
        } else {
          if (edgeResult.createdEdge) employerEdge.created = true;
          if (edgeResult.edge.added?.length) employerEdge.added.push(...edgeResult.edge.added);
        }
        if (edgeResult.madeEmployer) {
          rowMadeEmployer = edgeResult.madeEmployer;
          createdEmployer = edgeResult.createdEmployer === true;
          if (!madeEmployer) {
            madeEmployer = {
              id: edgeResult.madeEmployer.id,
              name: edgeResult.employerName ?? namedEmployer,
              created: edgeResult.createdEmployer === true,
              added: [...edgeResult.madeEmployer.added],
            };
          } else {
            if (edgeResult.createdEmployer) madeEmployer.created = true;
            if (edgeResult.madeEmployer.added.length) madeEmployer.added.push(...edgeResult.madeEmployer.added);
          }
        }
      }
    }
    const beside = besideHeld(db, heldNow, fact, change, namedEmployer ?? undefined, rowEmployerEdges ?? []);
    // The first row makes the fact; the others find the marks on it already.
    const carried = carryMarks(db, beside, [...(made && row === line.rows[0] ? [fact] : []), ...(rowMadeEmployer && createdEmployer ? [rowMadeEmployer.id] : [])], now);
    const undo: Record<string, unknown> = {
      seq,
      nodeId: fact,
      ...(rowEmployerEdges ? { employerEdges: rowEmployerEdges } : {}),
      ...(rowMadeEmployer ? { madeEmployer: rowMadeEmployer } : {}),
      ...(beside.length ? { beside } : {}),
      ...(carried.length ? { carried } : {}),
    };
    updateSug.run(now, JSON.stringify(undo), row.id);
  }
  return {
    fact,
    made,
    added,
    ...(madeEmployer ? { madeEmployer } : {}),
    ...(employerEdge ? { employerEdge } : {}),
  };
}

/**
 * Puts one tie line to use, inside a write that is running, and marks it as automatic.
 * Never revives a withdrawn edge, never modifies an existing edge row (D68), and leaves `extraSources` suggestions waiting (D36).
 * The caller ends with indexTakenIn().
 */
export function takeInTieIn(
  db: DatabaseSync,
  line: AutoTieLine,
  { now, holds, seq, skipSource }: { now: string; holds: Holds; seq: number; skipSource?: (source: string, passage: string) => boolean },
): { edge: number; made: boolean; added: number[] } {
  const fromId = line.fromNear ? line.nearId : line.farId;
  const toId = line.fromNear ? line.farId : line.nearId;
  const existing = liveEdge(db, line.nearId, line.farId, line.relation);
  if (existing?.invalidatedAt) {
    throw new DecisionError("decided", "This tie was withdrawn; only the owner can bring it back");
  }
  const made = existing === null;
  const edge = existing ?? linkCareerNodes({ fromId, toId, relation: line.relation, confirmationState: "proposed" }, { db, now });
  const target = `edge:${edge.id}`, added: number[] = [];
  const known = db.prepare("SELECT 1 FROM career_evidence WHERE target = ? AND source = ? AND passage = ?");
  const addSource = (source: string, passage: string, program: string | null): void => {
    const clean = passage.trim();
    if (holds(source) !== null || skipSource?.(source, clean) || known.get(target, source, clean)) return;
    const ev = addCareerEvidence({ edgeId: edge.id }, { sourceKind: sourceKindOf(db, target, source), source, passage: clean, ownerConfirmed: false }, { db, now });
    ev.id = sameEvidence(db, ev.id, "own", line.rows.map((row) => row.id), "words");
    added.push(ev.id);
    if (program) noteProgram(db, `sosia:evidence/${ev.id}`, program);
  };

  for (const row of line.rows) {
    const origin = (db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(`sosia:suggestion/${row.id}`) as { program: string } | undefined)?.program ?? programOf(row.from_source);
    if (made && origin) noteProgram(db, `sosia:edge/${edge.id}`, origin);
    for (const source of sourcesOf(row)) {
      const program = source.program ?? programOf(source.source) ?? (JSON.parse(row.sources ?? "[]").length ? null : origin);
      addSource(source.source, source.passage, program);
    }
    db.prepare("UPDATE suggestions SET state = 'yes', decided_at = ?, undo = ?, accepted_by = 'auto' WHERE id = ?").run(now, JSON.stringify({ seq, edgeId: edge.id }), row.id);
  }
  for (const extra of line.extraSources ?? []) {
    addSource(extra.source, extra.passage, extra.program ?? programOf(extra.source));
  }
  return { edge: edge.id, made, added };
}

/** After the lines of one transaction, once for all of them: what they added is held or not, and their facts and edge evidence are in the index. */
export function indexTakenIn(db: DatabaseSync, took: readonly TookIn[]): void {
  const allAdded: number[] = [];
  const factIds = new Set<number>();
  const edgeEvIds: number[] = [];
  for (const one of took) {
    allAdded.push(...one.added);
    if ("fact" in one) {
      factIds.add(one.fact);
      if (one.madeEmployer) {
        factIds.add(one.madeEmployer.id);
        allAdded.push(...one.madeEmployer.added);
      }
      if (one.employerEdge) {
        allAdded.push(...one.employerEdge.added);
        edgeEvIds.push(...one.employerEdge.added);
      }
    } else {
      edgeEvIds.push(...one.added);
    }
  }
  if (allAdded.length) holdEvidence(db, allAdded);
  if (factIds.size) reindexFacts(db, factIds, []);
  if (edgeEvIds.length) {
    const links = edgeEvIds.map((id) => `sosia:evidence/${id}`);
    db.prepare("DELETE FROM find_index WHERE link IN (SELECT value FROM json_each(?))").run(JSON.stringify(links));
    const holds = evidenceHolds(db);
    const rows = db
      .prepare(
        `SELECT e.id, e.source FROM career_evidence e
         WHERE e.id IN (SELECT value FROM json_each(?))
           AND NOT EXISTS (SELECT 1 FROM career_edges g WHERE e.target = 'edge:' || g.id AND g.invalidated_at IS NOT NULL)`,
      )
      .all(JSON.stringify(edgeEvIds)) as Array<{ id: number; source: string }>;
    const free = rows.filter((item) => holds(item) === null).map((item) => item.id);
    if (free.length) {
      db.prepare("INSERT INTO find_index (text, link, kind) SELECT passage, 'sosia:evidence/' || id, 'evidence' FROM career_evidence WHERE id IN (SELECT value FROM json_each(?))").run(JSON.stringify(free));
    }
  }
}

/** Pre-prepared statements for fast transactional undo in undoAuto (S4). */
export interface UndoTakenInStmts {
  hasPieceCopy: boolean;
  dropEv: ReturnType<DatabaseSync["prepare"]>;
  dropHeld: ReturnType<DatabaseSync["prepare"]>;
  dropOrigin: ReturnType<DatabaseSync["prepare"]>;
  dropCopy: ReturnType<DatabaseSync["prepare"]> | null;
  dropEdge: ReturnType<DatabaseSync["prepare"]>;
  dropNode: ReturnType<DatabaseSync["prepare"]>;
  getAutoSug: ReturnType<DatabaseSync["prepare"]>;
  resetSug: ReturnType<DatabaseSync["prepare"]>;
  delSug: ReturnType<DatabaseSync["prepare"]>;
  hasPassage: ReturnType<DatabaseSync["prepare"]>;
}

/** Prepares statements once per transaction for bulk undo (S4). */
export function prepareUndoTakenIn(db: DatabaseSync): UndoTakenInStmts {
  const hasPieceCopy = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'piece_copy'").get());
  return {
    hasPieceCopy,
    dropEv: db.prepare("DELETE FROM career_evidence WHERE id = ? AND target = ?"),
    dropHeld: db.prepare("DELETE FROM held_evidence WHERE evidence_id = ?"),
    dropOrigin: db.prepare("DELETE FROM piece_origin WHERE piece = ?"),
    dropCopy: hasPieceCopy ? db.prepare("DELETE FROM piece_copy WHERE copy_id = ? OR original_id = ?") : null,
    dropEdge: db.prepare("DELETE FROM career_edges WHERE id = ?"),
    dropNode: db.prepare("DELETE FROM career_nodes WHERE id = ?"),
    getAutoSug: db.prepare("SELECT * FROM suggestions WHERE id = ? AND state = 'yes' AND accepted_by = 'auto'"),
    resetSug: db.prepare("UPDATE suggestions SET state = 'waiting', decided_at = NULL, undo = NULL, accepted_by = NULL WHERE id = ?"),
    delSug: db.prepare("DELETE FROM suggestions WHERE id = ?"),
    hasPassage: db.prepare("SELECT 1 FROM passages WHERE recording_id = ? AND seq = ?"),
  };
}

function hasOtherYesListingEmployerEdge(
  db: DatabaseSync,
  fact: number,
  edgeId: number,
  excludeSuggestionIds: ReadonlySet<number>,
): boolean {
  const rows = db
    .prepare("SELECT id, undo FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ? AND undo IS NOT NULL")
    .all(fact) as Array<{ id: number; undo: string }>;
  for (const row of rows) {
    if (excludeSuggestionIds.has(Number(row.id))) continue;
    try {
      const parsed = JSON.parse(row.undo) as { employerEdges?: EmployerEdge[] };
      if (parsed.employerEdges?.some((item) => item && Number(item.id) === edgeId)) return true;
    } catch {
      // ignore malformed undo JSON
    }
  }
  return false;
}

/** A link between two facts, as it is stored. */
export interface EdgeOnFile { id: number; from_id: number; to_id: number; relation: string; confirmation_state: string; invalidated_at: string | null }

/** Whether passes alone made this link of a fact to its employer, and nothing but their papers is on it. */
export function isAutoEmployerEdge(db: DatabaseSync, edge: EdgeOnFile): boolean {
  if (edge.relation !== "role_at" && edge.relation !== "part_of") return false;
  if (edge.confirmation_state !== "proposed" || edge.invalidated_at !== null) return false;
  const edgeId = Number(edge.id);
  const fromId = Number(edge.from_id);
  const sugRows = db
    .prepare("SELECT id, accepted_by, undo FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ? AND undo IS NOT NULL")
    .all(fromId) as Array<{ id: number; accepted_by: string | null; undo: string }>;
  const autoAdded = new Set<number>();
  let foundAuto = false;
  for (const row of sugRows) {
    let parsed: { employerEdges?: EmployerEdge[] };
    try {
      parsed = JSON.parse(row.undo) as { employerEdges?: EmployerEdge[] };
    } catch {
      continue;
    }
    const matching = (parsed.employerEdges ?? []).filter((entry) => entry && Number(entry.id) === edgeId);
    if (!matching.length) continue;
    if (row.accepted_by !== "auto") return false;
    if (matching.some((entry) => entry.was !== undefined)) return false;
    foundAuto = true;
    for (const entry of matching) {
      for (const evId of entry.added ?? []) autoAdded.add(Number(evId));
    }
  }
  if (!foundAuto) return false;
  const edgeExtra = db
    .prepare("SELECT 1 FROM career_evidence WHERE target = ? AND id NOT IN (SELECT value FROM json_each(?)) LIMIT 1")
    .get(`edge:${edgeId}`, JSON.stringify([...autoAdded]));
  if (edgeExtra) return false;
  return true;
}

/**
 * Checks whether an incoming `role_at` / `part_of` edge onto an auto-created employer node
 * is purely an unworked auto-created employer edge whose source fact is also an unworked
 * auto-accepted line (so a full undo / `keptLines` preview knows it is NOT an owner addition).
 */
function isUnworkedAutoEmployerEdge(db: DatabaseSync, edge: EdgeOnFile): boolean {
  if (!isAutoEmployerEdge(db, edge)) return false;
  const fromId = Number(edge.from_id);
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auto_accepts'").get()) return false;
  const srcAccepts = db
    .prepare("SELECT id, made, added FROM auto_accepts WHERE target = ? AND state = 'active' ORDER BY id")
    .all(`node:${fromId}`) as Array<{ id: number; made: number; added: string }>;
  if (!srcAccepts.length) return false;
  const srcSugRows = db
    .prepare(
      `SELECT DISTINCT s.id, s.undo FROM auto_accept_suggestions l
       JOIN suggestions s ON s.id = l.suggestion_id
       WHERE l.accept_id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(srcAccepts.map((r) => Number(r.id)))) as Array<Pick<SuggestionRow, "undo"> & { id: number }>;
  const srcReason = workedOnSince(
    db,
    {
      fact: fromId,
      made: srcAccepts.some((r) => r.made === 1),
      added: srcAccepts.flatMap((r) => idsIn(r.added)),
    },
    { suggestionRows: srcSugRows, allowAutoEdges: true, allowAutoEmployerEdges: false, acceptIds: srcAccepts.map((r) => Number(r.id)) },
  );
  return srcReason === null;
}

/**
 * Why what a pass did to a fact or tie has to stay: the owner has worked on it since.
 * Upgrades (`addEmployerEdges`, touching `updated_at`) and other passes are NEVER treated as owner edits.
 */
export function workedOnSince(
  db: DatabaseSync,
  took: TookIn,
  opts: { suggestionRows?: ReadonlyArray<Pick<SuggestionRow, "undo"> & { id?: number }>; allowAutoEdges?: boolean; allowAutoEmployerEdges?: boolean; acceptIds?: readonly number[]; /** Links the caller looks at itself. */ skipEdges?: ReadonlySet<number> } = {},
): string | null {
  const activeJoins = readActiveJoins(db);
  const acceptIds = opts.acceptIds;
  if ("edge" in took) {
    if (activeJoins.length) {
      const addedSet = new Set(took.added);
      for (const join of activeJoins) {
        const preJoin = acceptIds ? acceptIds.some((aid) => aid <= join.auto) : false;
        for (const e of join.moved) {
          if (e.t === "edge_drop" && e.id === took.edge) return "joined with another fact; undo the join first";
          if (e.t === "auto_edge" && e.to === took.edge && (!acceptIds || (typeof e.id === "number" && acceptIds.includes(e.id)))) {
            return "joined with another fact; undo the join first";
          }
          if (e.t === "ev_edge" && e.to === took.edge && typeof e.id === "number" && addedSet.has(e.id)) {
            return "joined with another fact; undo the join first";
          }
          if (
            (took.made || preJoin) &&
            ((e.t === "edge_new" && e.id === took.edge) || (e.t === "ev_edge" && e.to === took.edge) || (e.t === "edge_drop" && e.to === took.edge))
          ) {
            return "joined with another fact; undo the join first";
          }
        }
      }
    }
    const edge = db.prepare("SELECT confirmation_state, invalidated_at FROM career_edges WHERE id = ?").get(took.edge) as { confirmation_state: string; invalidated_at: string | null } | undefined;
    if (!edge) return null;
    if (
      edge.confirmation_state === "owner_confirmed" ||
      db.prepare("SELECT 1 FROM suggestions WHERE state = 'yes' AND accepted_by = 'owner' AND json_extract(undo, '$.edge.id') = ? LIMIT 1").get(took.edge)
    ) {
      return "confirmed by the owner";
    }
    if (edge.invalidated_at) return "you said no to it since";
    if (!took.made) return null;
    const more = db
      .prepare("SELECT 1 FROM career_evidence WHERE target = ? AND id NOT IN (SELECT value FROM json_each(?))")
      .get(`edge:${took.edge}`, JSON.stringify(took.added));
    return more ? "something was added to it since" : null;
  }
  if (activeJoins.length) {
    const addedSet = new Set(took.added);
    for (const join of activeJoins) {
      const preJoin = acceptIds ? acceptIds.some((aid) => aid <= join.auto) : false;
      if (join.dropId === took.fact) return "joined with another fact; undo the join first";
      if (join.keepId === took.fact) {
        if (took.made || preJoin) return "joined with another fact; undo the join first";
        if (join.moved.some((e) => e.t === "ev_node" && typeof e.id === "number" && addedSet.has(e.id))) {
          return "joined with another fact; undo the join first";
        }
      }
    }
  }
  const node = db.prepare("SELECT confirmation_state, invalidated_at, attributes FROM career_nodes WHERE id = ?").get(took.fact) as { confirmation_state: string; invalidated_at: string | null; attributes: string } | undefined;
  if (!node) return null;
  if (
    node.confirmation_state === "owner_confirmed" ||
    db.prepare("SELECT 1 FROM owner_yes WHERE node_id = ? LIMIT 1").get(took.fact) ||
    db.prepare("SELECT 1 FROM suggestions WHERE state = 'yes' AND accepted_by = 'owner' AND json_extract(undo, '$.nodeId') = ? LIMIT 1").get(took.fact)
  ) {
    return "confirmed by the owner";
  }
  if (node.invalidated_at) return "you said no to it since";

  const upgradeEdges = new Map<number, { entries: EmployerEdge[]; added: Set<number> }>();
  const lineSuggestionIds = new Set<number>();
  for (const sRow of opts.suggestionRows ?? []) {
    if (sRow.id !== undefined) lineSuggestionIds.add(Number(sRow.id));
    if (!sRow.undo) continue;
    try {
      const parsed = JSON.parse(sRow.undo) as { employerEdges?: EmployerEdge[] };
      for (const empEdge of parsed.employerEdges ?? []) {
        const edgeId = Number(empEdge.id);
        const info = upgradeEdges.get(edgeId) ?? { entries: [], added: new Set<number>() };
        info.entries.push(empEdge);
        for (const evId of empEdge.added ?? []) info.added.add(evId);
        upgradeEdges.set(edgeId, info);
      }
    } catch {
      // ignore malformed undo JSON
    }
  }
  if (upgradeEdges.size) {
    const getEdge = db.prepare("SELECT confirmation_state, invalidated_at FROM career_edges WHERE id = ?");
    for (const [edgeId, info] of upgradeEdges) {
      const edge = getEdge.get(edgeId) as { confirmation_state: string; invalidated_at: string | null } | undefined;
      if (!edge) continue;
      if (
        edge.confirmation_state === "owner_confirmed" &&
        info.entries.some((empEdge) => empEdge.was === undefined || empEdge.wasState !== "owner_confirmed")
      ) {
        return "confirmed by the owner";
      }
      if (edge.invalidated_at !== null && info.entries.some((empEdge) => edge.invalidated_at !== empEdge.was)) {
        // A join of its employer withdraws the link and makes one like it: no word of the owner's about the job.
        if (activeJoins.some((join) => join.moved.some((e) => e.t === "edge_drop" && e.id === edgeId))) return "its employer is joined with another; undo the join first";
        return "you said no to it since";
      }
      if (
        !took.made &&
        info.entries.some((empEdge) => empEdge.was === undefined) &&
        !hasOtherYesListingEmployerEdge(db, took.fact, edgeId, lineSuggestionIds)
      ) {
        const edgeExtra = db
          .prepare("SELECT 1 FROM career_evidence WHERE target = ? AND id NOT IN (SELECT value FROM json_each(?)) LIMIT 1")
          .get(`edge:${edgeId}`, JSON.stringify([...info.added]));
        if (edgeExtra) return "something was added to it since";
      }
    }
  }

  if (!took.made) return null;
  const { fact } = took, target = `node:${fact}`, attributes = JSON.parse(node.attributes) as Record<string, unknown>;
  const carries = took.made ? (db.prepare("SELECT undo FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ? AND json_type(undo, '$.carried') = 'array'").all(fact) as Array<{ undo: string }>) : [];
  const life = carries.map((row) => carriedLife((JSON.parse(row.undo) as Undo).carried, fact)).find((mark) => mark !== undefined);
  if (LIFE_KEYS.some((key) => (key === "life" ? attributes.life !== life : key in attributes))) return "edited by the owner";
  // An answer on a card (a date, a spelling) changed the fact without a yes. "I do not know" changed nothing, and an
  // answer on the line before the pass took it in goes back to the line with it.
  if (
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'question_answers'").get() &&
    db.prepare("SELECT 1 FROM question_answers WHERE state = 'answered' AND answer <> 'unknown' AND (undo IS NULL OR json_type(undo, '$.taken') IS NULL) AND (about = ? OR json_extract(undo, '$.factId') = ?) LIMIT 1").get(target, fact)
  ) return "edited by the owner";
  if (db.prepare("SELECT 1 FROM career_facets WHERE node_id = ? LIMIT 1").get(fact)) return "edited by the owner";
  if (db.prepare("SELECT 1 FROM career_skill_versions WHERE skill_id = ? LIMIT 1").get(fact)) return "something was added to it since";

  const edges = db.prepare("SELECT id, from_id, to_id, relation, confirmation_state, invalidated_at FROM career_edges WHERE from_id = ? OR to_id = ?").all(fact, fact) as Array<{
    id: number;
    from_id: number;
    to_id: number;
    relation: string;
    confirmation_state: string;
    invalidated_at: string | null;
  }>;
  if (edges.length) {
    const autoEdgeStmt = opts.allowAutoEdges
      ? db.prepare("SELECT id, made, added FROM auto_accepts WHERE target = ? AND state = 'active' ORDER BY id")
      : null;
    for (const edge of edges) {
      if (opts.skipEdges?.has(Number(edge.id))) continue;
      const upgradeInfo = upgradeEdges.get(Number(edge.id));
      if (upgradeInfo) {
        if (edge.confirmation_state === "owner_confirmed") return "confirmed by the owner";
        if (edge.invalidated_at) return "you said no to it since";
        const edgeExtra = db
          .prepare("SELECT 1 FROM career_evidence WHERE target = ? AND id NOT IN (SELECT value FROM json_each(?)) LIMIT 1")
          .get(`edge:${edge.id}`, JSON.stringify([...upgradeInfo.added]));
        if (edgeExtra) return "something was added to it since";
        continue;
      }
      if (autoEdgeStmt) {
        const autoRows = autoEdgeStmt.all(`edge:${edge.id}`) as Array<{ id: number; made: number; added: string }>;
        if (autoRows.length) {
          const edgeReason = workedOnSince(
            db,
            {
              edge: Number(edge.id),
              made: autoRows.some((r) => r.made === 1),
              added: autoRows.flatMap((r) => idsIn(r.added)),
            },
            { acceptIds: autoRows.map((r) => Number(r.id)) },
          );
          if (edgeReason) return edgeReason;
          continue;
        }
      }
      if (opts.allowAutoEmployerEdges && Number(edge.to_id) === fact && isUnworkedAutoEmployerEdge(db, edge)) {
        continue;
      }
      return "something was added to it since";
    }
  }

  const moreEvidence = db
    .prepare("SELECT 1 FROM career_evidence WHERE target = ? AND id NOT IN (SELECT value FROM json_each(?))")
    .get(target, JSON.stringify(took.added));
  return moreEvidence ? "something was added to it since" : null;
}

/** Undoes what passes did to one fact or tie, inside a write that is running: every table is as it was before, and its suggestions wait again. The caller ends with indexUndone(). */
export function undoTakenInIn(
  db: DatabaseSync,
  took: TookIn,
  suggestions: readonly number[],
  opts: { suggestionRows?: ReadonlyMap<number, SuggestionRow>; stmts?: UndoTakenInStmts } = {},
): SuggestionRow[] {
  const s = opts.stmts ?? prepareUndoTakenIn(db);
  const target = "edge" in took ? `edge:${took.edge}` : `node:${took.fact}`;
  const restored: SuggestionRow[] = [];

  for (const id of took.added) {
    s.dropEv.run(id, target);
    s.dropHeld.run(id);
    s.dropOrigin.run(`sosia:evidence/${id}`);
    s.dropCopy?.run(id, id);
  }

  // First read auto suggestions (preferring preloaded map so 1,000-line undo asks suggestions once for the whole undo).
  const toRestore: Array<{ row: SuggestionRow; employerUndo?: Undo }> = [];
  for (const id of suggestions) {
    const pre = opts.suggestionRows?.get(id);
    const row = pre && pre.state === "yes" && pre.accepted_by === "auto"
      ? pre
      : pre
        ? undefined
        : (s.getAutoSug.get(id) as SuggestionRow | undefined);
    if (!row) continue;
    let employerUndo: Undo | undefined;
    if (!("edge" in took) && row.undo) {
      try {
        const parsed = JSON.parse(row.undo) as Undo;
        if (parsed.employerEdges?.length || parsed.madeEmployer) employerUndo = parsed;
      } catch {
        // ignore
      }
    }
    toRestore.push({ row, ...(employerUndo ? { employerUndo } : {}) });
  }

  // Reset suggestions before takeBackEmployer so otherYesesListingEdge sees them as no longer 'yes'.
  for (const { row } of toRestore) {
    const gone =
      madeForYes(row) ||
      sourcesOf(row).some((source) => {
        const turn = interviewTurn(db, source.source);
        return turn && !s.hasPassage.get(turn.recording, turn.turn);
      });
    if (gone) {
      s.delSug.run(row.id);
    } else {
      s.resetSug.run(row.id);
      restored.push(row);
    }
  }

  if (!("edge" in took)) {
    for (const { row, employerUndo } of toRestore) {
      if (employerUndo) takeBackEmployer(db, row.id, employerUndo);
    }
  }
  if (took.made) {
    if ("edge" in took) {
      s.dropEdge.run(took.edge);
      s.dropOrigin.run(`sosia:edge/${took.edge}`);
    } else {
      s.dropNode.run(took.fact);
      leaveAnswersIn(db, took.fact);
      s.dropOrigin.run(`sosia:fact/${took.fact}`);
    }
  }
  for (const { row } of toRestore) {
    if (!row.undo?.includes('"beside"')) continue;
    const undo = JSON.parse(row.undo) as Undo;
    dropCarried(db, undo.carried);
    takeBackSame(db, undo.beside);
  }
  return restored;
}

/** After the undos of one transaction, once for all of them: their facts and evidence are in the index as they stand now. */
export function indexUndone(db: DatabaseSync, took: readonly TookIn[]): void {
  const factIds = new Set<number>();
  for (const one of took) if ("fact" in one) factIds.add(one.fact);
  reindexFacts(db, factIds, took.flatMap((one) => one.added));
}
