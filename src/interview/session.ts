// The career interview (story so-24). Sosia asks, the owner types, and what an
// answer shows waits for the owner's yes. Code picks and words every
// question; a model only ever reads an answer (read.ts), so this works with
// none. It is one recording with a turn for each question and each answer,
// and writes only through record.ts.
//
// A skip, a chapter skipped, a wrap-up or silence says nothing: nothing is
// written to the twin for it, least of all a no.
import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { factsShown } from "../fact-shown.ts";
import { withoutSaw } from "../owner-saw.ts";
import { getCareerNode, listAllCareerEvidence, listCareerEdges, listCareerFacets, listCareerNodes, type CareerNodeKind } from "../graph/index.ts";
import { DEPTH_PACING, detectCareerDepth, planChapters, probeKey, type CareerDepth, type CareerDepthProfile, type GapProbe, type GraphSnapshot, rankGapProbes } from "../graph/interviewer.ts";
import { hasColumn, hasTable } from "../forget-twin.ts";
import { evidenceHolds, evidenceSetAside, facetsShown, recordingHold, shown } from "../held.ts";
import { getMeta } from "../home.ts";
import { choicesOf, metadataOf, reindexRecording } from "../index-recordings.ts";
import { DecisionError, KeptChangeSchema, namesOf, saidFreely, sourcesOf, suggestIn, suggestionBatch, withdraw, write, type Change, type SuggestionRow, type SuggestionState } from "../record.ts";
import { sourceHolds } from "../recording-hold.ts";
import { looksPrivate, parseTranscript, writeTranscript } from "../recordings.ts";
import { edgesShown, factHidden, statesFor } from "../state.ts";
import { factIdentities, factMatches } from "../suggestion-identity.ts";
import { facetsOfHeld } from "../waiting-facets.ts";
import { followHolds } from "../writing-holds.ts";
import { addWriting, leaveOut, openWriting, SOSIA_INTERVIEW } from "../writing.ts";
import { chooseFollowUp, probesAsked } from "./follow-up.ts";
import { ASKER, INTERVIEW, keptInterview, keptInterviews, type Asked, type Kept, type Progress } from "./kept.ts";
import { quietIn } from "./quiet.ts";
import { nextQuestion, openKey, OUTSIDE_QUESTIONS, type Question } from "./next.ts";

/** The most one answer may hold. */
export const ANSWER_MAX_CHARS = 20_000;
export const turnLink = (recording: number, turn: number): string => `sosia:recording/${recording}#turn=${turn}`;

// ---- what the questions are picked from ----

const TURN = /^sosia:recording\/(\d+)#turn=\d+$/;
/** Evidence of a fact a GigRadar interview staged, not an answer disputing a source. */
const isProposalSource = (source: string): boolean => /^interview:\d+:turn:\d+:p\d+$/.test(source);

/**
 * The current record as the interviewer reads it. Runs inside a read or a
 * write. Without what is held, and without evidence the owner set aside: a
 * question can quote what it is about. A side of a thing whose words are held
 * still counts as answered.
 */
export function snapshotOf(db: DatabaseSync): GraphSnapshot {
  const holds = sourceHolds(db), states = statesFor(db, holds), shows = edgesShown(db, "owner", undefined, states);
  const nodes = listCareerNodes({ current: true }, { db }).filter((node) => !factHidden(states, node.id));
  const ids = new Set(nodes.map((node) => node.id));
  const confirmed = new Set(nodes.filter((node) => node.confirmationState === "owner_confirmed").map((node) => `node:${node.id}`));
  const interviews = new Set(keptInterviews(db).map((kept) => kept.recording));
  // A yes to words about one side of a thing does not say the whole of it is right (record.ts), so it may still be asked.
  const oneSide = (target: string, source: string): boolean => !confirmed.has(target) && interviews.has(Number(TURN.exec(source)?.[1]));
  const aside = evidenceSetAside(db), told = factsShown(db, { aside });
  return {
    nodes: nodes.map((node) => told.node(node)).map((node) => ({ id: node.id, kind: node.kind, name: node.name, summary: node.summary, attributes: withoutSaw(node.attributes), validFrom: node.validFrom, validTo: node.validTo, lengthUnknown: node.datesRead && node.end === "unknown", confirmationState: node.confirmationState, fluencyTier: node.fluencyTier, lastPracticedAt: node.lastPracticedAt })),
    edges: listCareerEdges({ current: true }, { db })
      .filter((edge) => ids.has(edge.fromId) && ids.has(edge.toId) && shows(edge.id))
      .map((edge) => ({ id: edge.id, fromId: edge.fromId, toId: edge.toId, relation: edge.relation, confirmationState: edge.confirmationState })),
    evidence: shown(db, listAllCareerEvidence({ db }), evidenceHolds(db, holds)).filter((item) => !aside.has(item.id)).map((item) => ({ target: item.target, sourceKind: item.sourceKind, passage: item.passage, ownerConfirmed: item.ownerConfirmed && !oneSide(item.target, item.source), stance: item.stance, proposal: isProposalSource(item.source) })),
    facets: nodes.flatMap((node) => {
      const facets = listCareerFacets(node.id, { db });
      const words = new Map(facetsShown(db, node.id, facets, holds).map((facet) => [facet.facet, facet.value]));
      return facets.map((facet) => ({ nodeId: facet.nodeId, facet: facet.facet, status: facet.status, value: words.get(facet.facet) ?? null }));
    }),
  };
}

/**
 * A question may quote what other sources say: two that disagree, or the
 * summary on file. Those words are shown to the owner while it waits
 * (inFull), but never kept in the interview or sent to a model. Otherwise
 * they would stay here after their own source was held or forgotten. Every
 * other question names things and quotes nothing.
 */
const canQuote = (question: Pick<Question, "probe" | "facet">): boolean => question.probe === "ambiguity" || question.facet === "summary";

function withoutQuotes(db: DatabaseSync, question: Question): Question {
  if (question.nodeId === null || !canQuote(question)) return question;
  const { choices: _quotes, ...rest } = question;
  if (question.probe === "ambiguity") {
    const about = question.facet === "dates" ? "the dates for " : "";
    return { ...rest, text: `Two of your sources disagree about ${about}${question.nodeName}. Which is right, and what's the accurate version?` };
  }
  const about = getCareerNode(question.nodeId, { db });
  return about && factsShown(db).node(about).summary ? { ...rest, text: `Is what I have on file about ${question.nodeName} right? Correct it or add who it was for.` } : question;
}

/** The question that waits, with the words it is about as they stand now; as kept when there are none to show. */
function inFull(db: DatabaseSync, kept: Kept, asked: Asked): Pick<GapProbe, "text" | "choices"> {
  if (asked.nodeId === null || !canQuote(asked)) return asked;
  return rankGapProbes(snapshotOf(db), { profile: kept.depth, nodeIds: [asked.nodeId], facets: ["summary"] }).find((probe) => probe.facet === asked.facet && (probe.probe === asked.probe || asked.facet === "summary")) ?? asked;
}

const live = (progress: { asked: Asked[] } | Asked[]): Asked[] => (Array.isArray(progress) ? progress : progress.asked).filter((one) => !one.takenBack);

/** Everything that is not asked: what this interview asked, what the owner ever skipped, what waits, and what GigRadar's interviews asked. */
function notAsked(db: DatabaseSync, kept: Kept): Set<string> {
  const keys = new Set<string>();
  for (const one of live(kept.progress)) if (one.nodeId !== null && !one.passed) keys.add(probeKey(one.nodeId, one.probe, one.facet));
  for (const other of keptInterviews(db)) {
    for (const key of other.progress.skipped) keys.add(key);
    if (other.recording === kept.recording) continue;
    // An answer that is about no facet leaves nothing in the record to tell it was given.
    for (const one of live(other.progress)) if (one.nodeId !== null && one.facet === null && one.how === "answered") keys.add(probeKey(one.nodeId, one.probe, null));
  }
  for (const key of kept.progress.skipped) keys.add(key);
  const facets = db.prepare("SELECT what FROM suggestions WHERE state = 'waiting' AND json_extract(what, '$.do') = 'facet'").all() as Array<{ what: string }>;
  const facts = facets.length ? factIdentities(db) : null;
  for (const row of facets) {
    const change = KeptChangeSchema.parse(JSON.parse(row.what));
    if (change.do !== "facet") continue;
    for (const node of factMatches(change, facts!).sure) keys.add(probeKey(node.id, "gap", change.facet));
  }
  if (hasTable(db, "interview_turns") && ["role", "node_id", "facet", "probe", "retracted_at"].every((column) => hasColumn(db, "interview_turns", column))) {
    for (const row of db.prepare("SELECT node_id, facet, probe FROM interview_turns WHERE role = 'interviewer' AND node_id IS NOT NULL AND retracted_at IS NULL").all() as Array<{ node_id: number; facet: string | null; probe: string | null }>) keys.add(probeKey(Number(row.node_id), row.probe ?? "gap", row.facet as never));
  }
  return keys;
}

/** A thing the owner said yes to, from an answer about nothing on file, joins the chapter it was said in. That chapter opens again while it has questions left. */
function joinChapters(db: DatabaseSync, kept: Kept): void {
  const yes = db.prepare("SELECT undo FROM suggestions WHERE from_source = ? AND state = 'yes' AND json_extract(what, '$.do') = 'fact' ORDER BY id");
  for (const one of live(kept.progress)) {
    if (one.nodeId !== null || one.a === null) continue;
    const chapter = kept.progress.chapters.find((item) => item.key === one.chapter);
    if (!chapter) continue;
    for (const row of yes.all(turnLink(kept.recording, one.a)) as Array<{ undo: string }>) {
      const id = Number((JSON.parse(row.undo) as { nodeId: number }).nodeId);
      const node = getCareerNode(id, { db });
      // Only things this chapter is about: a tool named while telling about a project is not a project.
      if (!node || node.invalidatedAt || chapter.nodeIds.includes(id) || (chapter.attachKind !== null && node.kind !== chapter.attachKind && kept.progress.names[one.a]?.kind !== node.kind)) continue;
      chapter.nodeIds.push(id);
      if (chapter.status === "done" && chapter.asked < chapter.budget) chapter.status = "pending";
    }
  }
}

// ---- keeping it ----

interface Episode {
  external_id: string;
  body: string;
  metadata: string | null;
}
const episodeOf = (db: DatabaseSync, recording: number): Episode => db.prepare("SELECT external_id, body, metadata FROM episodes WHERE id = ?").get(recording) as unknown as Episode;

/** Who the owner is in the transcript. Never the name the questions are under. */
const ownerIn = (db: DatabaseSync): string => namesOf(db).find((name) => name.trim() && name.trim().toLowerCase() !== "sosia") ?? "Me";

/** Adds one turn at the end and gives its number. Turns are never moved or taken out, so links to them hold. */
function addTurn(db: DatabaseSync, recording: number, by: "sosia" | "owner", text: string, now: string): number {
  const turns = parseTranscript(episodeOf(db, recording).body);
  turns.push({ atSeconds: null, speaker: by === "sosia" ? ASKER : ownerIn(db), text });
  const body = writeTranscript(turns);
  db.prepare("UPDATE episodes SET body = ?, content_hash = ?, updated_at = ? WHERE id = ?").run(body, createHash("sha256").update(body).digest("hex"), now, recording);
  return turns.length - 1;
}

function save(db: DatabaseSync, kept: Kept, now: string): void {
  kept.updatedAt = now;
  db.prepare("INSERT INTO interviews (recording_id, depth, state, progress, started_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (recording_id) DO UPDATE SET state = excluded.state, progress = excluded.progress, updated_at = excluded.updated_at")
    .run(kept.recording, kept.depth, kept.state, JSON.stringify(kept.progress), kept.startedAt, now);
}

/** The search index as the transcript and the owner's take-backs now say. */
const index = (db: DatabaseSync, kept: Kept) => reindexRecording(db, kept.recording, namesOf(db));

/** Puts a question in the transcript and makes it the one that waits. */
function post(db: DatabaseSync, kept: Kept, full: Question, now: string): void {
  const question = withoutQuotes(db, full);
  const q = addTurn(db, kept.recording, "sosia", question.intro ? `${question.intro} ${question.text}` : question.text, now);
  kept.progress.asked.push({ ...question, q, a: null, how: "waiting", before: kept.progress.chapters.map((chapter) => [chapter.asked, chapter.status, chapter.nodeIds.length]) });
}

/** The next question, with the chapters as it leaves them. The time at a held employer is passed by, and waits. */
function pickNext(db: DatabaseSync, kept: Kept, now: string): ReturnType<typeof nextQuestion> {
  joinChapters(db, kept);
  const quiet = quietIn(db, statesFor(db)), { chapters } = kept.progress;
  const waits = new Set(chapters.filter((one) => one.status === "pending" && quiet.chapter(one.key)).map((one) => one.key));
  const next = nextQuestion({ snapshot: snapshotOf(db), depth: kept.depth, chapters: chapters.map((one) => (waits.has(one.key) ? { ...one, status: "done" } : one)), asked: notAsked(db, kept), opened: new Set(live(kept.progress).filter((one) => !one.passed).map((one) => one.chapter)), now });
  return { ...next, chapters: next.chapters.map((one) => (waits.has(one.key) ? { ...one, status: "pending" } : one)) };
}

function askNext(db: DatabaseSync, kept: Kept, now: string): void {
  const next = pickNext(db, kept, now);
  kept.progress.chapters = next.chapters;
  if (next.question) post(db, kept, next.question, now);
}

/** Whether the question that waits names something that became held since it was asked. */
function namesHeld(db: DatabaseSync, pending: Asked | null): pending is Asked {
  if (!pending) return false;
  const quiet = quietIn(db, statesFor(db));
  return quiet.question(pending) || quiet.chapter(pending.chapter);
}

/** Goes on to the next question when the one that waits names something held. It is not skipped: it can come back. */
function passHeld(db: DatabaseSync, kept: Kept, now: string): boolean {
  const pending = waitingQuestion(kept);
  if (!namesHeld(db, pending)) return false;
  pending.how = "moved on";
  pending.passed = true;
  askNext(db, kept, now);
  return true;
}

const waitingQuestion = (kept: Kept): Asked | null => {
  const last = live(kept.progress).at(-1);
  return last?.how === "waiting" ? last : null;
};

/** The interview that goes on or is paused: there is one at most. */
export const openInterview = (db: DatabaseSync): Kept | null => keptInterviews(db).find((kept) => kept.state !== "done") ?? null;

/** Runs one step of the interview that is open, and keeps what it changed. A paused one goes on. */
function step<T>(home: string, now: string, work: (db: DatabaseSync, kept: Kept) => T, opts: { last?: true } = {}): T {
  return write(home, (db) => {
    const kept = openInterview(db);
    if (!kept) throw new DecisionError("not_found", "No interview is going");
    kept.state = "going";
    // What was shown is the question after a held one (viewInterview), so that is the one this step is about.
    if (!opts.last) passHeld(db, kept, now);
    const result = work(db, kept);
    save(db, kept, now);
    index(db, kept);
    return result;
  });
}

/**
 * The question that waits, when it is the one the owner looked at. What they say or press is about that one: when another
 * waits by now (its source was held or let go, or another window went on), or no turn is given, nothing is changed.
 */
function askedOf(kept: Kept, turn: number, none: string): Asked {
  const pending = waitingQuestion(kept);
  if (!pending) throw new DecisionError("decided", none);
  if (!Number.isInteger(turn)) throw new DecisionError("decided", "Say which question this is about: send its turn");
  if (turn !== pending.q) throw new DecisionError("decided", "Another question waits now. Look at it first");
  return pending;
}

function inWriting(home: string, work: (writing: DatabaseSync) => void): void {
  const writing = openWriting(home);
  try {
    work(writing);
  } finally {
    writing.close();
  }
}

// ---- what an answer becomes ----

/**
 * The owner's words from each answer that has none yet, as a suggestion: words
 * on the facet that was asked, or the thing the owner named. Nothing while
 * the interview is held. Runs after the index is right, as a suggestion is
 * checked against the turn it quotes.
 */
function suggestOwnWords(db: DatabaseSync, kept: Kept, now: string): void {
  if (recordingHold(db, kept.recording) !== null) return;
  const text = db.prepare("SELECT text FROM passages WHERE recording_id = ? AND seq = ?");
  // Making a batch reads all that waits: it is worth it for more than the one answer just given.
  const batch = kept.progress.unsuggested.length > 1 ? suggestionBatch(db) : undefined;
  for (const turn of kept.progress.unsuggested) {
    const one = live(kept.progress).find((item) => item.a === turn);
    const said = (text.get(kept.recording, turn) as { text: string } | undefined)?.text;
    if (!one || !said) continue;
    const change = ownChange(db, kept, one, turn, said);
    if (change) suggestIn(db, { source: turnLink(kept.recording, turn), change, passage: said }, { now, ...(batch ? { batch } : {}) });
  }
  kept.progress.unsuggested = [];
}

function ownChange(db: DatabaseSync, kept: Kept, one: Asked, turn: number, said: string): Change | null {
  if (one.nodeId !== null && one.facet) {
    const node = getCareerNode(one.nodeId, { db });
    return node && !node.invalidatedAt ? { do: "facet", kind: node.kind, name: node.name, facet: one.facet, value: said } : null;
  }
  const named = kept.progress.names[turn];
  return named ? { do: "fact", kind: named.kind, name: named.name } : null;
}

// ---- the owner's side ----

export interface Named {
  kind?: CareerNodeKind;
  name: string;
}

/** Starts an interview and asks its first question. One goes at a time: starting another ends the one before, and what it suggested still waits. */
export function startInterview(home: string, opts: { depth?: CareerDepthProfile; now?: string; topic?: "outside" } = {}): number {
  const now = opts.now ?? new Date().toISOString();
  return write(home, (db) => {
    const before = openInterview(db);
    if (before) save(db, { ...before, state: "done" }, now);
    const snapshot = snapshotOf(db);
    const depth = opts.depth ?? detectCareerDepth(snapshot, now).profile;
    const id = randomUUID();
    const body = writeTranscript([]);
    const metadata = JSON.stringify({ sosia: { ownerSpeakers: [ownerIn(db)] } });
    const made = db
      .prepare("INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(INTERVIEW, id, now, `Sosia's questions, ${now.slice(0, 10)}`, JSON.stringify([ownerIn(db)]), body, metadata, createHash("sha256").update(id).digest("hex"), now, now);
    const kept: Kept = {
      recording: Number(made.lastInsertRowid),
      depth,
      state: "going",
      startedAt: now,
      updatedAt: now,
      progress: { id, chapters: (opts.topic === "outside" ? [{ key: "outside", title: "Life outside work", intro: "Life outside work: what you do, not who employed you.", nodeIds: [], facets: [], openPrompt: null, attachKind: "skill" as const, budget: 5, leadProbe: null }] : planChapters(snapshot, depth)).map((chapter) => ({ ...chapter, status: "pending" as const, asked: 0 })), asked: [], skipped: [], unsuggested: [], unread: [], names: {} },
    };
    askNext(db, kept, now);
    save(db, kept, now);
    index(db, kept);
    return kept.recording;
  });
}

export interface Answered {
  recording: number;
  /** The answer's turn number. */
  turn: number;
  held: string | null;
}

/**
 * The owner's answer to the question that waits. It is kept and searchable at
 * once; what it shows waits for a yes. `about` names the thing an answer is
 * about when the question was about none. `moveOn`: no follow-up.
 */
export function answerQuestion(home: string, input: { text: string; /** The turn of the question it answers, as shown. */ turn: number; pasted?: boolean; about?: Named; moveOn?: boolean }, opts: { now?: string } = {}): Answered {
  const now = opts.now ?? new Date().toISOString();
  const text = input.text.trim().slice(0, ANSWER_MAX_CHARS);
  if (!text) throw new Error("An answer needs words");
  return step(home, now, (db, kept) => {
    const pending = askedOf(kept, input.turn, "No question waits for an answer");
    const turn = addTurn(db, kept.recording, "owner", text, now);
    pending.a = turn;
    pending.how = "answered";
    const chapter = kept.progress.chapters.find((item) => item.key === pending.chapter)!;
    if (input.about?.name.trim() && pending.nodeId === null) kept.progress.names[turn] = { kind: input.about.kind ?? chapter.attachKind ?? "project", name: input.about.name.trim() };
    kept.progress.unsuggested.push(turn);
    kept.progress.unread.push(turn);
    // Letting an interview go says what was in it then is not private. It says nothing of what comes after.
    if (looksPrivate(text)) {
      const { metadata } = episodeOf(db, kept.recording);
      const { notPrivate: _drop, ...choices } = choicesOf(metadata);
      db.prepare("UPDATE episodes SET metadata = ? WHERE id = ?").run(JSON.stringify({ ...metadataOf(metadata), sosia: choices }), kept.recording);
    }
    save(db, kept, now);
    const { held } = index(db, kept);
    suggestOwnWords(db, kept, now);
    const followUp = input.moveOn ? null : followUpOn(db, kept, pending);
    if (followUp) {
      chapter.asked++;
      post(db, kept, followUp, now);
    } else askNext(db, kept, now);
    // Before the twin keeps the answer: when this fails nothing is kept, and answering again writes the same piece.
    const { id } = kept.progress;
    inWriting(home, (writing) => addWriting(writing, { source: SOSIA_INTERVIEW, id: `${id}/${turn}`, kind: "chat", writtenAt: now.slice(0, 10), title: null, text, thread: id, ...(input.pasted ? { pasted: true } : {}), ...(held ? { held: true } : {}) }));
    return { recording: kept.recording, turn, held };
  });
}

/** A follow-up on the facet just answered, judged on what is on file for it and everything said on it in this interview. */
function followUpOn(db: DatabaseSync, kept: Kept, answered: Asked): Question | null {
  const { nodeId, facet } = answered;
  const chapter = kept.progress.chapters.find((item) => item.key === answered.chapter)!;
  if (nodeId === null || !facet || chapter.status !== "pending" || chapter.asked >= chapter.budget) return null;
  const node = getCareerNode(nodeId, { db });
  if (!node || quietIn(db, statesFor(db)).question(answered)) return null;
  const turns = parseTranscript(episodeOf(db, kept.recording).body);
  const said = live(kept.progress).filter((one) => one.nodeId === nodeId && one.facet === facet && one.a !== null).map((one) => turns[one.a!]!.text);
  const onFile = facetsShown(db, nodeId, listCareerFacets(nodeId, { db })).find((item) => item.facet === facet)?.value;
  const next = chooseFollowUp(node, facet, [...(onFile ? [onFile] : []), ...said].join("\n\n"), probesAsked(live(kept.progress), nodeId, facet), DEPTH_PACING[kept.depth].maxFollowUps);
  return next && { nodeId, nodeName: node.name, facet, probe: next.probe, text: next.text, chapter: answered.chapter, intro: null, followUp: true };
}

/** Passes the question that waits by, named by its `turn` as shown. It is not asked again, and says nothing about the answer. */
export function skipQuestion(home: string, turn: number, opts: { now?: string } = {}): void {
  const now = opts.now ?? new Date().toISOString();
  step(home, now, (db, kept) => {
    const pending = askedOf(kept, turn, "No question waits to be skipped");
    pending.how = "skipped";
    const outsideAt = OUTSIDE_QUESTIONS.indexOf(pending.text as (typeof OUTSIDE_QUESTIONS)[number]);
    kept.progress.skipped.push(pending.chapter === "outside" && outsideAt >= 0 ? `${openKey(pending.chapter)}:${outsideAt}` : pending.nodeId === null ? openKey(pending.chapter) : probeKey(pending.nodeId, pending.probe, pending.facet));
    askNext(db, kept, now);
  });
}

/** On to the next question: this one is not marked as skipped, so a later interview may ask it. */
export function keepGoing(home: string, opts: { now?: string } = {}): void {
  const now = opts.now ?? new Date().toISOString();
  step(home, now, (db, kept) => {
    const pending = waitingQuestion(kept);
    if (pending) pending.how = "moved on";
    askNext(db, kept, now);
  });
}

/** Leaves the chapter of the question that waits, named by its `turn` as shown. Its facets may come up in a later interview. */
export function skipChapter(home: string, turn: number, opts: { now?: string } = {}): void {
  const now = opts.now ?? new Date().toISOString();
  step(home, now, (db, kept) => {
    const pending = askedOf(kept, turn, "No chapter is open");
    pending.how = "moved on";
    kept.progress.chapters.find((item) => item.key === pending.chapter)!.status = "skipped";
    askNext(db, kept, now);
  });
}

/** Ends the interview. What it suggested and nobody decided still waits; the number is given back. */
export function wrapUp(home: string, opts: { now?: string } = {}): { waiting: number } {
  const now = opts.now ?? new Date().toISOString();
  return step(home, now, (db, kept) => {
    const pending = waitingQuestion(kept);
    if (pending) pending.how = "moved on";
    kept.state = "done";
    const quiet = facetsOfHeld(db);
    return { waiting: (db.prepare("SELECT id FROM suggestions WHERE state = 'waiting' AND from_source LIKE ?").all(`sosia:recording/${kept.recording}#%`) as Array<{ id: number }>).filter((row) => !quiet.has(Number(row.id))).length };
  }, { last: true });
}

/** Stops for now. The question that waits is kept, and is asked when the owner goes on. */
export function pauseInterview(home: string, opts: { now?: string } = {}): void {
  const now = opts.now ?? new Date().toISOString();
  step(home, now, (_db, kept) => {
    kept.state = "paused";
  });
}

/** Goes on where it stopped: the same question waits, and is not put in the transcript twice. */
export function resumeInterview(home: string, opts: { now?: string } = {}): void {
  step(home, opts.now ?? new Date().toISOString(), () => {});
}

/**
 * Takes the last answer back and asks its question again. The turn keeps its
 * number and is found nowhere; what waited from it goes, which is no refusal.
 * Suggestions from it with the owner's yes are given back, to be taken back
 * by the owner: never silently.
 */
export function takeBackAnswer(home: string, opts: { now?: string } = {}): { turn: number; yes: number[] } {
  const now = opts.now ?? new Date().toISOString();
  const taken = step(home, now, (db, kept) => {
    const { progress } = kept;
    const quiet = quietIn(db, statesFor(db));
    // The last one that is shown. An answer about a held thing is not, so it is not taken back unseen.
    const last = live(progress).filter((one) => one.a !== null && !quiet.question(one)).at(-1);
    if (!last) throw new DecisionError("decided", "There is no answer to take back");
    const turn = last.a!;
    for (const one of progress.asked) if (one.q >= last.q && !(one.a !== null && quiet.question(one))) one.takenBack = true;
    progress.chapters = progress.chapters.map((chapter, i) => {
      const [asked, status, things] = last.before[i]!;
      return { ...chapter, asked, status, nodeIds: chapter.nodeIds.slice(0, things) };
    });
    progress.unsuggested = progress.unsuggested.filter((one) => one !== turn);
    progress.unread = progress.unread.filter((one) => one !== turn);
    delete progress.names[turn];
    const { yes } = withdraw(db, turnLink(kept.recording, turn));
    const { nodeId, nodeName, facet, probe, chapter, intro, text, choices, followUp } = last;
    post(db, kept, { nodeId, nodeName, facet, probe, chapter, intro, text, ...(choices ? { choices } : {}), ...(followUp ? { followUp } : {}) }, now);
    // Before the twin keeps the taking back: stopped between the two, the words are out of the voice's store and it can be taken back again.
    inWriting(home, (writing) => leaveOut(writing, SOSIA_INTERVIEW, `${progress.id}/${turn}`));
    return { turn, yes };
  });
  // Taking a private answer back can let the interview go. Only once the twin has kept that do the other answers follow.
  followHolds(home);
  return taken;
}

/** After the owner let a held interview go: the words of the answers given meanwhile are suggested, once and in order. */
export function catchUp(home: string, recording: number, opts: { now?: string } = {}): void {
  const now = opts.now ?? new Date().toISOString();
  followHolds(home);
  write(home, (db) => {
    const kept = keptInterview(db, recording);
    if (!kept || !kept.progress.unsuggested.length) return;
    suggestOwnWords(db, kept, now);
    save(db, kept, now);
  });
}

// ---- what the screen shows ----

export interface AnswerSuggestion {
  id: number;
  state: SuggestionState;
  change: Change;
  passage: string;
  /** Whose words it is: the owner's own, or the model's reading of them. */
  by: "you" | "model";
}
export interface InterviewTurn {
  turn: number;
  link: string;
  by: "sosia" | "you";
  text: string;
  intro: string | null;
  followUp: boolean;
  facet: string | null;
  about: string | null;
  skipped: boolean;
  takenBack: boolean;
  suggestions: AnswerSuggestion[];
}
export interface InterviewView {
  recording: number;
  link: string;
  state: Kept["state"];
  depth: CareerDepthProfile;
  minutes: number;
  startedAt: string;
  updatedAt: string;
  held: string | null;
  chapters: Array<{ key: string; title: string; status: "done" | "skipped" | "now" | "next"; asked: number; budget: number }>;
  question: { turn: number; intro: string | null; text: string; followUp: boolean; facet: string | null; about: string | null; choices: string[]; chapter: string; /** The kind of thing an answer may name, or null when it needs none. */ names: CareerNodeKind | null } | null;
  turns: InterviewTurn[];
  waiting: number;
  unread: number;
  answers: number;
}

/** The question that waits. When it names something that became held, the one after it, under the turn it gets with the next step: looking writes nothing. */
function shownQuestion(db: DatabaseSync, kept: Kept, turns: number): Asked | null {
  const pending = waitingQuestion(kept);
  if (!namesHeld(db, pending)) return pending;
  const then = structuredClone(kept), last = waitingQuestion(then)!;
  last.how = "moved on";
  last.passed = true;
  const { question } = pickNext(db, then, new Date().toISOString());
  return question && { ...withoutQuotes(db, question), q: turns, a: null, how: "waiting", before: [] };
}

/**
 * One interview as the owner sees it. A held one shows no turns, and so no suggestions, until it is let go: it says that
 * it is held, how far it got in numbers, and the question that waits, which code worded and which quotes nothing held.
 */
export function viewInterview(db: DatabaseSync, recording: number): InterviewView | null {
  const kept = keptInterview(db, recording);
  if (!kept) return null;
  const { progress } = kept;
  const said = parseTranscript(episodeOf(db, recording).body);
  const link = `sosia:recording/${recording}`, holds = sourceHolds(db), held = holds(link);
  const states = statesFor(db, holds), quiet = quietIn(db, states), unseen = facetsOfHeld(db, states);
  const rows = (db.prepare("SELECT * FROM suggestions WHERE from_source LIKE ? ORDER BY id").all(`${link}#%`) as unknown as SuggestionRow[]).filter((row) => !unseen.has(Number(row.id)));
  const from = (turn: number): AnswerSuggestion[] =>
    rows
      .filter((row) => row.from_source === turnLink(recording, turn))
      .map((row) => {
        // What another source of it says is not shown while that one is held.
        const change = saidFreely(row, holds)?.change ?? sourcesOf(row).find((source) => source.source === row.from_source)?.change ?? KeptChangeSchema.parse(JSON.parse(row.what));
        const named = progress.names[turn];
        const own = change.do === "facet" || (change.do === "fact" && named?.name === change.name && named.kind === change.kind);
        return { id: Number(row.id), state: row.state, change, passage: row.passage, by: own ? "you" : "model" };
      });
  // What is about a held thing is left out whole, its answer too: that stays in the recording, in the owner's own words.
  const seen = progress.asked.filter((one) => !quiet.question(one) && !one.passed);
  const turns = held !== null ? [] : seen.flatMap((one): InterviewTurn[] => {
    const base = { facet: one.facet, about: one.nodeName, followUp: Boolean(one.followUp), takenBack: Boolean(one.takenBack), skipped: one.how === "skipped" };
    const asked: InterviewTurn = { ...base, turn: one.q, link: turnLink(recording, one.q), by: "sosia", text: one.text, intro: quiet.chapter(one.chapter) ? null : one.intro, suggestions: [] };
    if (one.a === null) return [asked];
    return [asked, { ...base, turn: one.a, link: turnLink(recording, one.a), by: "you", text: said[one.a]!.text, intro: null, suggestions: from(one.a) }];
  });
  const pending = kept.state === "done" ? null : shownQuestion(db, kept, said.length);
  const now = pending?.chapter ?? null;
  const full = pending && inFull(db, kept, pending);
  return {
    recording,
    link,
    state: kept.state,
    depth: kept.depth,
    minutes: DEPTH_PACING[kept.depth].targetMinutes,
    startedAt: kept.startedAt,
    updatedAt: kept.updatedAt,
    held,
    chapters: progress.chapters.filter(({ key }) => !quiet.chapter(key)).map(({ key, title, status, asked, budget }) => ({ key, title, status: key === now ? "now" : status === "pending" ? "next" : status, asked, budget })),
    question: pending && full && { turn: pending.q, intro: pending.intro, text: full.text, followUp: Boolean(pending.followUp), facet: pending.facet, about: pending.nodeName, choices: full.choices ?? [], chapter: pending.chapter, names: pending.nodeId === null ? (progress.chapters.find((chapter) => chapter.key === pending.chapter)?.attachKind ?? null) : null },
    turns,
    waiting: rows.filter((row) => row.state === "waiting").length,
    unread: progress.unread.filter((turn) => !progress.asked.some((one) => one.a === turn && quiet.question(one))).length,
    answers: live(seen).filter((one) => one.a !== null).length,
  };
}

export interface PastInterview {
  id: number;
  title: string;
  at: string;
  answers: number;
}
export interface Questions {
  mirror: boolean;
  /** The depth guessed from the record, and why. */
  guess: CareerDepth;
  depths: Array<{ depth: CareerDepthProfile; minutes: number }>;
  open: InterviewView | null;
  past: PastInterview[];
  /** Interviews GigRadar led, as they came. Read only. */
  gigradar: PastInterview[];
}

/** What the Questions screen opens with. */
export function questionsView(db: DatabaseSync, opts: { now?: string } = {}): Questions {
  const open = openInterview(db), quiet = quietIn(db, statesFor(db));
  return {
    mirror: getMeta(db, "mode") !== "own",
    guess: detectCareerDepth(snapshotOf(db), opts.now ?? new Date()),
    depths: (["early_career", "mid_career", "staff_exec"] as const).map((depth) => ({ depth, minutes: DEPTH_PACING[depth].targetMinutes })),
    open: open && viewInterview(db, open.recording),
    past: keptInterviews(db).filter((kept) => kept.state === "done").map((kept) => ({ id: kept.recording, title: "Sosia's questions", at: kept.startedAt, answers: live(kept.progress).filter((one) => one.a !== null && !quiet.question(one)).length })),
    gigradar: gigradarInterviews(db),
  };
}

const CARRIED = (db: DatabaseSync): boolean =>
  hasTable(db, "interview_sessions") && hasTable(db, "interview_turns") && hasColumn(db, "interview_sessions", "topic") && hasColumn(db, "interview_sessions", "created_at") && ["session_id", "seq", "role", "text", "retracted_at"].every((column) => hasColumn(db, "interview_turns", column));

/** GigRadar keeps a skip or a control as a turn in brackets; it is no answer. */
const NO_ANSWER = "('(skip)', '(keep going)', '(skip chapter)', '(wrap up)')";

function gigradarInterviews(db: DatabaseSync): PastInterview[] {
  if (!CARRIED(db)) return [];
  const rows = db.prepare(`SELECT s.id, s.topic, s.created_at, (SELECT count(*) FROM interview_turns t WHERE t.session_id = s.id AND t.role = 'owner' AND t.retracted_at IS NULL AND t.text NOT IN ${NO_ANSWER}) AS answers FROM interview_sessions s ORDER BY s.created_at DESC, s.id DESC`).all() as Array<{ id: number; topic: string; created_at: string; answers: number }>;
  return rows.map((row) => ({ id: Number(row.id), title: row.topic, at: row.created_at, answers: Number(row.answers) }));
}

/** One of GigRadar's interviews, turn by turn, without what was taken back. Null when it is not here. */
export function openGigradarInterview(db: DatabaseSync, id: number): (PastInterview & { turns: Array<{ by: "gigradar" | "you"; text: string }> }) | null {
  const session = gigradarInterviews(db).find((one) => one.id === id);
  if (!session) return null;
  const turns = db.prepare("SELECT role, text FROM interview_turns WHERE session_id = ? AND retracted_at IS NULL ORDER BY seq").all(id) as Array<{ role: string; text: string }>;
  return { ...session, turns: turns.map((turn) => ({ by: turn.role === "owner" ? "you" : "gigradar", text: turn.text })) };
}
