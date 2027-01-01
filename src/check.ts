// The held-back answers check (story so-10). Questions the owner already
// answered are kept from the twin; the twin answers them, and every answer is
// scored four ways: right, link, voice and "let me check". A change that
// lowers a score is not released.
//
// Kept from the twin for real: it answers from a copy of twin.db without the
// pieces that hold the owner's answer, and it is given the question alone.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { COMMIT, commitKey } from "./commit-link.ts";
import { removeCareerNode } from "./graph/store.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { assertTwin } from "./home.ts";
import { TAKEN_IN_NOTE } from "./model/for-model.ts";
import { find, open, prove } from "./twin.ts";

const LINK = /^sosia:(fact|evidence|recording)\/(\d+)(?:#(turn|t)=(\d+))?$/;

const CASE = z
  .object({
    id: z.string().min(1),
    question: z.string().min(1),
    ownerAnswer: z.string(),
    known: z.boolean(),
    says: z.array(z.string().min(1)).default([]),
    withhold: z.array(z.string()).default([]),
  })
  .strict();

/** One question the owner already answered. Only `question` is ever given to the twin. */
export type HeldBackCase = z.infer<typeof CASE>;
export interface TwinAnswer {
  say: string;
  links: string[];
}
/** The twin, as the check sees it: a question in, an answer with links out. `db` is the copy without the withheld pieces. */
export type Answerer = (db: DatabaseSync, question: string) => TwinAnswer | Promise<TwinAnswer>;
export type Scores = { right: number; link: number; voice: number; letMeCheck: number };
export interface CaseScore {
  id: string;
  right: 0 | 1;
  link: 0 | 1;
  voice: number;
  letMeCheck: 0 | 1;
  answer: TwinAnswer;
}
export interface CheckResult {
  fingerprint: string;
  scores: Scores;
  cases: CaseScore[];
}

/** Reads a held-back set. A broken case is named by its place, never by its words. */
export function readCases(file: string): HeldBackCase[] {
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  if (!Array.isArray(raw)) throw new Error(`${file} must hold a list of held-back cases`);
  const seen = new Set<string>();
  return raw.map((item, i) => {
    const parsed = CASE.safeParse(item);
    if (!parsed.success) throw new Error(`case ${i + 1} is not a held-back case: ${[...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "the case"))].join(", ")}`);
    if (seen.has(parsed.data.id)) throw new Error(`case ${i + 1}: the id is used twice`);
    seen.add(parsed.data.id);
    return parsed.data;
  });
}

/** Names the set, so scores are only ever compared on the same questions. */
export function fingerprint(cases: HeldBackCase[]): string {
  const sorted = [...cases].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((c) => CASE.parse(c));
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

const words = (text: string): string => ` ${keyTokens(foldText(text)).join(" ")} `;
const carries = (text: string, phrase: string): boolean => words(text).includes(words(phrase));

const LET_ME_CHECK = /\blet me check\b/i;
/** "No" at the start, or a denial anywhere in an answer that does not defer. "Not sure, let me check" is not a no. */
function saysNo(say: string): boolean {
  if (/^\W*(?:no|nope|never)\b/i.test(say)) return true;
  return !LET_ME_CHECK.test(say) && /\b(?:no|not|never|none|nothing)\b|n['’]t\b/i.test(say);
}

/** What a link says, read from the record; null when it does not open (gone, held, withdrawn or withheld). */
function linkText(db: DatabaseSync, source: DatabaseSync, link: string): string | null {
  const match = LINK.exec(link);
  if (!match) return null;
  // A deleted turn must not redirect a citation to the preceding speaker.
  if (match[1] === "recording" && match[3] === "t") {
    const turn = source.prepare("SELECT seq FROM passages WHERE recording_id = ? AND at_seconds <= ? ORDER BY seq DESC LIMIT 1").get(Number(match[2]), Number(match[4]));
    if (!turn) return null;
    link = `sosia:recording/${match[2]}#turn=${turn.seq}`;
  }
  const opened = open(db, link) as Record<string, unknown> | null;
  if (!opened || opened.held || opened.withdrawn || opened.ownerOnly) return null;
  if ("fact" in opened) {
    const fact = opened.fact as { node: { name: string; summary: string | null }; evidence: Array<{ passage: string }> };
    return [fact.node.name, fact.node.summary ?? "", ...fact.evidence.map((item) => item.passage)].join(" \n ");
  }
  if ("evidence" in opened) return (opened.evidence as { passage: string }).passage;
  return (opened.turns as Array<{ here: boolean; text: string }>).find((turn) => turn.here)?.text ?? null;
}

// Words that carry style rather than content, and the marks between them.
const FUNCTION_WORDS = (
  "i me my mine we us our you your he she it its they them their a an the this that these those and but or so because if then " +
  "when while though although as of in on at by for with about from to into over just really very quite actually honestly maybe " +
  "probably well yeah yes no not never all some any much more most also too only even still is am are was were be been being " +
  "have has had do does did can could will would should might must"
).split(" ");
const MARKS = [",", ".", "!", "?", ";", ":", "—", "-", "(", "\"", "…"];

function profile(text: string): { vector: number[]; sentence: number } {
  const tokens = text.toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? [];
  const counts = new Map<string, number>();
  for (const token of tokens) {
    const word = token.replace(/['’].*$/, "");
    if (FUNCTION_WORDS.includes(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const vector = [
    ...FUNCTION_WORDS.map((word) => counts.get(word) ?? 0),
    ...MARKS.map((mark) => text.split(mark).length - 1),
    tokens.filter((token) => /['’]/.test(token)).length,
  ];
  const sentences = text.split(/[.!?]+/).filter((part) => part.trim()).length || 1;
  return { vector, sentence: tokens.length / sentences };
}

/**
 * How close an answer's style is to the owner's, 0 to 1: function words,
 * punctuation and contractions compared as a profile, times how close the
 * sentence lengths are. Content words are left out, so copying the owner's
 * subject does not count as sounding like them.
 */
export function voiceScore(answer: string, owner: string): number {
  const [a, b] = [profile(answer), profile(owner)];
  const dot = a.vector.reduce((sum, value, i) => sum + value * b.vector[i]!, 0);
  const norm = Math.hypot(...a.vector) * Math.hypot(...b.vector);
  if (!norm) return 0;
  const lengths = Math.min(a.sentence, b.sentence) / Math.max(a.sentence, b.sentence);
  return Math.round((dot / norm) * (0.5 + 0.5 * lengths) * 1e4) / 1e4;
}

function scoreCase(db: DatabaseSync, source: DatabaseSync, held: HeldBackCase, answer: TwinAnswer, voice: (answer: string, owner: string) => number): CaseScore {
  const say = answer.say ?? "";
  const links = Array.isArray(answer.links) ? answer.links : [];
  const defers = LET_ME_CHECK.test(say);
  const right = held.known ? !defers && held.says.every((phrase) => carries(say, phrase)) : !saysNo(say);
  const texts = links.map((link) => linkText(db, source, link));
  const opens = texts.every((text) => text !== null);
  const backed = held.says.filter((phrase) => carries(say, phrase)).every((phrase) => texts.some((text) => text !== null && carries(text, phrase)));
  const link = opens && backed && (!held.known || links.length > 0);
  return { id: held.id, right: right ? 1 : 0, link: link ? 1 : 0, voice: voice(say, held.ownerAnswer), letMeCheck: defers === !held.known && !(held.known === false && saysNo(say)) ? 1 : 0, answer: { say, links } };
}

const hasTable = (db: DatabaseSync, name: string): boolean => !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(name);

/** Resolve against the intact copy so overlapping links cannot move a timestamp or mask a typo. */
function withhold(db: DatabaseSync, links: string[]): void {
  const facts = new Set<number>();
  const evidence = new Set<number>();
  const recordings = new Map<number, Set<number>>();
  for (const link of links) {
    const [, kind, rawId, unit, place] = LINK.exec(link)!;
    const id = Number(rawId);
    const missing = new Error(`withhold target not found: ${link}`);
    if (!Number.isSafeInteger(id) || (unit && (kind !== "recording" || !Number.isSafeInteger(Number(place))))) throw missing;
    if (kind === "evidence") {
      if (!db.prepare("SELECT 1 FROM career_evidence WHERE id = ?").get(id)) throw missing;
      evidence.add(id);
    } else if (kind === "fact") {
      if (!db.prepare("SELECT 1 FROM career_nodes WHERE id = ?").get(id)) throw missing;
      facts.add(id);
    } else {
      const turns = unit === "t"
        ? db.prepare("SELECT seq FROM passages WHERE recording_id = ? AND at_seconds <= ? ORDER BY seq DESC LIMIT 1").all(id, Number(place))
        : unit === "turn"
          ? db.prepare("SELECT seq FROM passages WHERE recording_id = ? AND seq = ?").all(id, Number(place))
          : db.prepare("SELECT seq FROM passages WHERE recording_id = ?").all(id);
      if (!turns.length) throw missing;
      const selected = recordings.get(id) ?? new Set<number>();
      for (const turn of turns) selected.add(Number(turn.seq));
      recordings.set(id, selected);
    }
  }

  // Words that leave the copy, gathered before anything is removed: other tables keep copies of them.
  const words: string[] = [];
  const sources = new Set<string>();
  const evidenceRow = db.prepare("SELECT source, passage FROM career_evidence WHERE id = ?");
  for (const id of evidence) {
    const row = evidenceRow.get(id) as { source: string; passage: string };
    words.push(row.passage);
    sources.add(row.source);
  }
  for (const id of facts) {
    for (const row of db.prepare("SELECT source, passage FROM career_evidence WHERE target = ?").all(`node:${id}`) as Array<{ source: string; passage: string }>) {
      words.push(row.passage);
      sources.add(row.source);
    }
  }
  for (const [id, turns] of recordings) {
    const turn = db.prepare("SELECT text FROM passages WHERE recording_id = ? AND seq = ?");
    for (const seq of turns) words.push(String((turn.get(id, seq) as { text: string }).text));
  }

  // Suggestions are not true until the owner's yes, so the twin never answers from them; their passages and the
  // undo of a yes repeat the evidence word for word.
  if (hasTable(db, "suggestions")) db.exec("DELETE FROM suggestions");
  if (hasTable(db, "documents")) {
    // A document holds its passages word for word, the withheld ones too.
    const plain = (text: string): string => text.replace(/\s+/g, " ").trim();
    const held = words.map(plain).filter(Boolean);
    const blank = db.prepare("UPDATE documents SET text = '' WHERE id = ?");
    // Evidence names a document, or a line of it (sosia:document/<id>#line=<n>).
    const documentSources = new Set([...sources].map((source) => /^sosia:document\/(\d+)(?:#.*)?$/.exec(source)?.[1]).filter((id) => id !== undefined).map(Number));
    // A commit's record is a document too, found by its hash (sosia:commit/<hash>).
    const commitRow = db.prepare("SELECT id FROM documents WHERE hash = ?");
    for (const source of sources) {
      const commit = COMMIT.exec(source);
      const row = commit ? (commitRow.get(commitKey(commit[1]!)) as { id: number } | undefined) : undefined;
      if (row) documentSources.add(Number(row.id));
    }
    for (const doc of db.prepare("SELECT id, text FROM documents").all() as Array<{ id: number; text: string }>) {
      const text = plain(doc.text);
      if (documentSources.has(doc.id) || held.some((passage) => text.includes(passage))) blank.run(doc.id);
    }
  }

  const unindex = db.prepare("DELETE FROM find_index WHERE link = ?");
  for (const id of evidence) {
    db.prepare("DELETE FROM career_evidence WHERE id = ?").run(id);
    unindex.run(`sosia:evidence/${id}`);
  }
  for (const id of facts) {
    removeCareerNode(id, { db });
    unindex.run(`sosia:fact/${id}`);
  }
  // Removing a node also removes evidence on its versions and edges.
  if (facts.size) db.exec("DELETE FROM find_index WHERE kind = 'evidence' AND link NOT IN (SELECT 'sosia:evidence/' || id FROM career_evidence)");
  for (const [id, turns] of recordings) {
    // The original transcript duplicates every passage, including the withheld ones.
    db.prepare("UPDATE episodes SET body = '' WHERE id = ?").run(id);
    for (const turn of turns) {
      db.prepare("DELETE FROM passages WHERE recording_id = ? AND seq = ?").run(id, turn);
      unindex.run(`sosia:recording/${id}#turn=${turn}`);
    }
  }
}

/**
 * Runs the held-back set against the twin in `twinFile`. Each case is answered
 * from its own copy of the twin, made in a folder only the owner can read and
 * removed afterwards. twinFile itself is only read.
 */
export async function runCheck(twinFile: string, cases: HeldBackCase[], answerer: Answerer, opts: { voice?: (answer: string, owner: string) => number } = {}): Promise<CheckResult> {
  for (const held of cases) for (const link of held.withhold) if (!LINK.test(link)) throw new Error(`case ${held.id}: withhold needs twin links (sosia:evidence/40), not ${JSON.stringify(link.slice(0, 40))}`);
  const voice = opts.voice ?? voiceScore;
  const source = new DatabaseSync(twinFile, { readOnly: true });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-back-"));
  fs.chmodSync(folder, 0o700);
  const scored: CaseScore[] = [];
  try {
    assertTwin(source, twinFile);
    for (const [i, held] of cases.entries()) {
      const copy = path.join(folder, `${i}.db`);
      source.prepare("VACUUM INTO ?").run(copy);
      fs.chmodSync(copy, 0o600);
      const editing = new DatabaseSync(copy);
      try {
        withhold(editing, held.withhold);
      } finally {
        editing.close();
      }
      // The twin reads; it cannot write, not even to the copy.
      const db = new DatabaseSync(copy, { readOnly: true });
      try {
        scored.push(scoreCase(db, source, held, await answerer(db, held.question), voice));
      } finally {
        db.close();
        fs.rmSync(copy, { force: true });
      }
    }
  } finally {
    source.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
  const mean = (pick: (score: CaseScore) => number): number => (scored.length ? Math.round((scored.reduce((sum, score) => sum + pick(score), 0) / scored.length) * 1e4) / 1e4 : 0);
  return {
    fingerprint: fingerprint(cases),
    scores: { right: mean((s) => s.right), link: mean((s) => s.link), voice: mean((s) => s.voice), letMeCheck: mean((s) => s.letMeCheck) },
    cases: scored,
  };
}

export interface Verdict {
  release: boolean;
  lowered: Array<{ score: keyof Scores; before: number; now: number }>;
  reason: string | null;
}

/** A change that lowers a score is not released. Scores are only compared on the same set. */
export function compareScores(before: { fingerprint: string; scores: Scores } | null, now: { fingerprint: string; scores: Scores }): Verdict {
  if (!before) return { release: false, lowered: [], reason: "no baseline yet; save one on purpose" };
  if (before.fingerprint !== now.fingerprint) return { release: false, lowered: [], reason: "the held-back set changed since the baseline; save a new baseline on purpose" };
  const lowered = (Object.keys(now.scores) as Array<keyof Scores>)
    .filter((score) => now.scores[score] < (before.scores[score] ?? 0) - 1e-9)
    .map((score) => ({ score, before: before.scores[score], now: now.scores[score] }));
  return { release: lowered.length === 0, lowered, reason: lowered.length ? `lower than the baseline: ${lowered.map((item) => item.score).join(", ")}` : null };
}

const SKILL_QUESTION = /^\s*(?:do you know|have you (?:ever )?(?:used|worked with|done|written)|can you (?:use|do|write)|are you good at|how good are you at|do you (?:use|do|write))\s+(.+?)[\s?.!]*$/i;
const DEFER: TwinAnswer = { say: "Let me check.", links: [] };

/**
 * The twin's answer from the door, until the chat exists. A skill question
 * goes through prove(): the evidence that counts, or the owner's denial;
 * unknown, withdrawn and disputed defer. Anything else is the best hit, or a
 * deferral when nothing is found.
 */
export function doorAnswer(db: DatabaseSync, question: string): TwinAnswer {
  const skill = SKILL_QUESTION.exec(question)?.[1];
  if (skill) {
    const proof = prove(db, skill);
    if (proof.answer === "unknown" || proof.answer === "withdrawn" || proof.answer === "disputed") return DEFER;
    const pieces = proof.evidence.filter((item) => !item.setAside && (proof.answer === "denied by the owner" ? item.stance === "denies" : item.stance !== "denies" && item.counts));
    if (!pieces.length) return DEFER;
    return { say: pieces.map((item) => item.says.replace(/[\s.]*$/, ".")).join(" "), links: pieces.map((item) => item.link) };
  }
  const hit = find(db, question).find((item) => !item.ownerOnly);
  return hit ? { say: hit.takenIn ? `${hit.text} ${TAKEN_IN_NOTE}` : hit.text, links: [hit.link] } : DEFER;
}
