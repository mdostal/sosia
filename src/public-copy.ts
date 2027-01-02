// A public copy with only what the owner made public (story ap-30). The
// website reads public.db; the twin itself is never reachable from the
// internet. The copy is a new SQLite file written row by row from what the
// owner marked public, never twin.db copied and cut down: SQLite keeps
// deleted text in free pages, so a cut-down copy could still hold it.
//
// Only a piece the owner marked public goes: its own choice with the print it
// has now, or the narrowest source the owner chose for. A piece that is merely
// public on first read (a website, a profile) is not marked and stays out, and
// so does one whose words changed since the owner chose. Unnamed clients are
// put as "a client" in every word that goes. Nothing is written without the
// owner's yes to the plan as it is now, and nothing is sent anywhere.
import { factsShown } from "./fact-shown.ts";
import { certificateDetails } from "./linked-certificates.ts";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  type PublicAbout,
  type PublicCopyRecord,
  openChoices,
  publicAbout,
  publicCopies,
  recordPublicCopy,
  setPublicAbout,
  sourceSeen,
} from "./choices.ts";
import { scrubText, seenLimit, unnamedClients } from "./for-others.ts";
import { evidenceSetAside, heldEvidence, originalOf, originOf } from "./held.ts";
import { getMeta, openTwin } from "./home.ts";
import { takeLock } from "./lock.ts";
import { ownSeen } from "./kept-names.ts";
import { fromGigradar, heldBack, hiddenFromWork, infoOf, pieces as allPieces, type PieceInfo } from "./sides.ts";
import { edgesShown, statesFor } from "./state.ts";
import { getCareerNode } from "./graph/index.ts";
import { PROOF_MEANS, PROOF_OF, type Proof, deniedFacts, proveNode } from "./twin.ts";

export const PUBLIC_APPLICATION_ID = 0x534f5350; // "SOSP"
export const PUBLIC_FORMAT = 1;
export const PUBLIC_FILE = "public.db";
export const publicPath = (home: string): string => path.join(home, PUBLIC_FILE);

export class PublicCopyError extends Error {
  readonly code: "not_seen" | "bad_place";
  constructor(code: "not_seen" | "bad_place", message: string) {
    super(message);
    this.code = code;
  }
}

/** One piece as it goes into the copy. `people` is for the owner's look only and is never written. */
export interface PublicPiece {
  link: string;
  kind: "evidence" | "recording" | "fact";
  title: string;
  words: string;
  /** A recording's day; null for anything else. */
  date: string | null;
  /** Where it came from, in words for a stranger. */
  from: string;
  /** A web address for a website, a profile or a repository; null for anything else. */
  where: string | null;
  /** The public skills it backs. */
  skills: string[];
  /** Other people the words seem to name, pointed out before the yes. */
  people: string[];
}

export interface PublicSkill {
  name: string;
  link: string;
  kind: string;
  answer: "proven" | "not proven yet";
  level: string | null;
  /** Proof from public pieces only. */
  proof: Proof;
  proofMeans: string;
  confirmed: boolean;
  /** The public pieces behind it. */
  pieces: string[];
}

export interface PlanItem {
  link: string;
  title: string | null;
  /** The start of its words, for the owner to tell pieces apart. Null when the piece is gone from the twin. */
  words: string | null;
  /** Where it came from, in the words the copy uses. */
  from: string | null;
}

export interface PlanChanges {
  added: PlanItem[];
  removed: PlanItem[];
  changed: PlanItem[];
  skillsAdded: string[];
  skillsRemoved: string[];
  about: boolean;
}

export interface CopyState {
  file: string;
  madeAt: string;
  /** current: as the plan is now; behind: lacks something newly public; replace: holds something that may no longer go. */
  state: "current" | "behind" | "replace";
  /** Pieces and skills in it that may no longer go, or went with other words. */
  goes: number;
  /** Pieces and skills the plan has that it lacks. */
  new: number;
  /** The file is not where it was written. */
  missing: boolean;
}

export interface Plan {
  /** What the owner says yes to. Any change to what would go changes it. */
  print: string;
  about: PublicAbout;
  skills: PublicSkill[];
  pieces: PublicPiece[];
  /** How many pieces stay out, and why. Only numbers. */
  out: { private: number; described: number; unmarked: number; changed: number; held: number; unnamedClient: number; unconfirmed: number; outsideWork: number };
  /** Skills and facts that would go once the owner says yes to them. */
  waiting: PlanItem[];
  /** What differs from the last copy made; null before the first. */
  changes: PlanChanges | null;
  copies: CopyState[];
}

type Mark = "public" | "private" | "described" | "unmarked" | "changed";

const sha = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Words for a stranger, never the owner's own file names or raw sources. */
const FROM: Readonly<Record<string, string>> = {
  linkedin: "LinkedIn",
  document: "A document",
  answer: "In the owner's words",
  owner: "In the owner's words",
  site: "A website",
  repo: "A repository",
  test: "A passed test",
  recordings: "A recording",
  facts: "A fact",
};
const WEB = new Set(["site", "linkedin", "repo"]);
const SKILL_KINDS = ["skill", "methodology", "concept"];

/** Capitalised words in a row: a guess at a person's name, only to point it out. */
const NAME_LIKE = /\b\p{Lu}[\p{Ll}'’-]+(?:\s+\p{Lu}[\p{Ll}'’-]+)+/gu;
const SPEAKER = /^speaker\s*\d+$/i;

function markOf(info: PieceInfo, own: { seen: string; print: string } | null, bySource: Map<string, string>): Mark {
  if (own) return own.print === info.print ? (own.seen as Mark) : "changed";
  for (const source of [...info.sources].reverse()) {
    const seen = bySource.get(source);
    if (seen) return seen as Mark;
  }
  return "unmarked";
}

function ownerNames(db: DatabaseSync): string[] {
  try {
    const names = JSON.parse(getMeta(db, "owner_names") ?? "[]") as unknown;
    return Array.isArray(names) ? names.filter((name): name is string => typeof name === "string") : [];
  } catch {
    return [];
  }
}

const fold = (name: string): string => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Words that open a title or a sentence and are no part of a name: "From Workshop walkthrough". Not "An", "My" or "To": those are names too, and one flag too many is better than one missing. */
const OPENS = new Set(["a", "about", "after", "all", "and", "at", "before", "by", "for", "from", "how", "i", "in", "new", "of", "on", "our", "the", "this", "what", "when", "why", "with"]);

/** `things`: names the owner said yes to for companies, projects and skills. A guess that is one of them is no person. */
function peopleIn(texts: string[], known: string[], owner: string[], things: ReadonlySet<string>): string[] {
  const own = new Set(owner.map(fold));
  const ownParts = new Set(owner.flatMap((name) => fold(name).split(" ")));
  const found = new Map<string, string>();
  const add = (name: string) => {
    const key = fold(name);
    if (!key || own.has(key) || SPEAKER.test(name.trim()) || found.has(key)) return;
    found.set(key, name.trim().replace(/\s+/g, " "));
  };
  for (const text of texts) {
    const folded = fold(text);
    for (const name of known) if (name && folded.includes(fold(name))) add(name);
    for (const match of text.matchAll(NAME_LIKE)) {
      // "Marlo Quill" is the owner; a guess made only of the owner's names is not someone else.
      const parts = match[0].split(/\s+/);
      const opens = /(?:^|[.!?:;\n"“(])\s*$/.test(text.slice(0, match.index));
      while (opens && parts.length && OPENS.has(fold(parts[0]!))) parts.shift();
      const guess = parts.join(" ");
      if (parts.length < 2 || things.has(fold(guess))) continue;
      if (parts.every((part) => ownParts.has(fold(part)))) continue;
      add(guess);
    }
  }
  return [...found.values()];
}

function participantsOf(db: DatabaseSync, recordingId: number): string[] {
  const row = db.prepare("SELECT participants FROM episodes WHERE id = ?").get(recordingId) as { participants: string | null } | undefined;
  try {
    const list = JSON.parse(row?.participants ?? "[]") as unknown;
    return Array.isArray(list) ? list.map((item) => (item && typeof item === "object" ? String((item as { name?: unknown }).name ?? "") : String(item ?? ""))).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/** The row a piece is written as; its print is the print of exactly this. */
const pieceRow = (piece: PublicPiece) => ({ link: piece.link, kind: piece.kind, title: piece.title, words: piece.words, date: piece.date, from: piece.from, where: piece.where, skills: piece.skills });
const skillRow = (skill: PublicSkill) => ({ name: skill.name, link: skill.link, kind: skill.kind, answer: skill.answer, level: skill.level, proof: skill.proof, confirmed: skill.confirmed });
const piecePrint = (piece: PublicPiece): string => sha(pieceRow(piece));
/** A skill's print leaves out its list of pieces: a piece that goes is counted once, as a piece. */
const skillPrint = (skill: PublicSkill): string => sha(skillRow(skill));
const aboutPrint = (about: PublicAbout): string => sha(about);

interface Content {
  about: PublicAbout;
  skills: PublicSkill[];
  pieces: PublicPiece[];
}
const contentPrint = (content: Content): string => sha({ about: content.about, skills: content.skills.map((skill) => ({ ...skillRow(skill), pieces: skill.pieces })), pieces: content.pieces.map(pieceRow) });

/** What would go now, and how many pieces stay out. */
function contentOf(db: DatabaseSync, choices: DatabaseSync): { content: Content; out: Plan["out"]; waiting: PlanItem[] } {
  const mirror = fromGigradar(db);
  const bySource = sourceSeen(choices) as Map<string, string>, own = ownSeen(db, choices);
  const unnamed = unnamedClients(db, choices);
  const scrub = (text: string): string => scrubText(text, unnamed);
  const owner = ownerNames(db);
  const out: Plan["out"] = { private: 0, described: 0, unmarked: 0, changed: 0, held: 0, unnamedClient: 0, unconfirmed: 0, outsideWork: 0 };
  const waiting: PlanItem[] = [];
  out.held =
    heldEvidence(db).size +
    Number((db.prepare("SELECT count(*) AS n FROM held_recordings").get() as { n: number }).n);
  const clientNames = (db.prepare("SELECT name FROM career_nodes WHERE kind = 'client'").all() as Array<{ name: string }>).map((row) => row.name);

  // What the owner said is a company, a project or a skill. Not a client: that may be one person, so those are always
  // pointed out. Nor a guess of an import, or one taken back: "Ada Fenwick" read as an employer is still a person.
  const things = new Set((db.prepare("SELECT name FROM career_nodes WHERE kind <> 'client' AND invalidated_at IS NULL AND confirmation_state = 'owner_confirmed'").all() as Array<{ name: string }>).map((row) => fold(row.name)));

  // First, which pieces are marked public.
  const aside = evidenceSetAside(db);
  const marked = new Map<string, PieceInfo>();
  for (const link of allPieces(db)) {
    const info = infoOf(db, link, mirror);
    if (!info) continue;
    const ev = /^sosia:evidence\/(\d+)$/.exec(link);
    if (ev && aside.has(Number(ev[1]))) continue;
    const orig = originalOf(db, link);
    const origInfo = orig === link ? info : infoOf(db, orig, mirror);
    if (!origInfo) continue;
    // Whoever reads the copy may ask for work: what is marked outside work goes only when the owner let it into a side about work.
    if (hiddenFromWork(db, choices, link)) {
      out.outsideWork += 1;
      continue;
    }
    const mark = markOf(origInfo, own(orig, origInfo.print), bySource);
    if (mark === "public") marked.set(link, info);
    else out[mark] += 1;
  }

  const states = statesFor(db), told = factsShown(db);
  const visible = seenLimit(db, choices, states);
  const showsEdge = edgesShown(
    db,
    "public",
    (link) => marked.has(link) || (infoOf(db, link, mirror)?.skill === true && visible(link) !== "private" && !hiddenFromWork(db, choices, link)),
    states,
  );
  const found: PublicPiece[] = [];
  // The owner's no is an answer: such a fact waits for nothing.
  const denied = deniedFacts(db);
  const wait = (item: PlanItem): void => {
    if (denied.has(Number(item.link.split("/")[1]))) return;
    // A skill can be here twice: marked public as a fact, and backed by a public piece.
    if (waiting.some((one) => one.link === item.link)) return;
    waiting.push(item);
    out.unconfirmed += 1;
  };
  for (const [link, info] of marked) {
    const [, kind, raw] = /^sosia:(\w+)\/(\d+)$/.exec(link)!;
    const id = Number(raw);
    if (kind === "evidence") {
      const row = db.prepare("SELECT target, source, source_kind, passage FROM career_evidence WHERE id = ?").get(id) as { target: string; source: string; source_kind: string; passage: string };
      if (row.target.startsWith("edge:") && !showsEdge(Number(row.target.slice(5)))) continue;
      const origin = originOf(db, { source: row.source, sourceKind: row.source_kind as never });
      const words = scrub(row.passage);
      let title: string;
      let where: string | null = null;
      let from = FROM[row.source_kind] ?? FROM.document!;
      const named: string[] = [];
      if (origin.from === "recording" || origin.from === "recording that cannot be found" || origin.from === "episode") {
        from = FROM.recordings!;
        title = "From a recording";
        if (origin.from === "recording") {
          const recording = origin.link;
          named.push(...participantsOf(db, Number(recording.split("/")[1])));
          // The recording's title goes only when the recording itself goes.
          if (marked.has(recording)) title = scrub(marked.get(recording)!.title.startsWith("From ") ? marked.get(recording)!.title : `From ${marked.get(recording)!.title}`);
        }
      } else if (WEB.has(row.source_kind) && /^https?:\/\/\S+$/i.test(row.source) && scrub(row.source) === row.source) {
        where = row.source;
        title = row.source;
      } else title = from;
      found.push({ link, kind: "evidence", title, words, date: null, from, where, skills: [], people: peopleIn([words, title], [...named, ...clientNames], owner, things) });
    } else if (kind === "recording") {
      const row = db.prepare("SELECT occurred_at FROM episodes WHERE id = ?").get(id) as { occurred_at: string | null };
      const turns = (db.prepare("SELECT text FROM passages WHERE recording_id = ? AND own = 1 ORDER BY seq").all(id) as Array<{ text: string }>).map((turn) => turn.text.trim()).filter(Boolean);
      const words = scrub(turns.join("\n"));
      const title = scrub(info.title);
      const date = /^\d{4}-\d{2}-\d{2}/.test(row.occurred_at ?? "") ? row.occurred_at!.slice(0, 10) : null;
      found.push({ link, kind: "recording", title, words, date, from: FROM.recordings!, where: null, skills: [], people: peopleIn([title, words, ...participantsOf(db, id)], [...participantsOf(db, id), ...clientNames], owner, things) });
    } else {
      const row = told.row(db.prepare("SELECT id, kind, name, summary, confirmation_state AS state FROM career_nodes WHERE id = ?").get(id) as { id: number; kind: string; name: string; summary: string | null; state: string });
      const title = scrub(`${row.kind}: ${row.name}`);
      if (row.kind === "client" && title !== `${row.kind}: ${row.name}`) {
        out.unnamedClient += 1;
        continue;
      }
      // Nothing becomes true without the owner's yes, least of all in public (PANT-4349).
      if (row.state !== "owner_confirmed") {
        wait({ link, title, words: start(row.summary ?? ""), from: FROM.facts! });
        continue;
      }
      const details = certificateDetails(db, id);
      const words = scrub([row.summary, details?.words].filter(Boolean).join("; "));
      found.push({ link, kind: "fact", title, words, date: details?.date ?? null, from: FROM.facts!, where: null, skills: [], people: peopleIn([title, words], clientNames.filter((name) => !unnamed.includes(name)), owner, things) });
    }
  }
  const byLink = new Map(found.map((piece) => [piece.link, piece]));

  // Then the skills a public piece backs; their proof counts only public pieces.
  const skills: PublicSkill[] = [];
  const nodes = db.prepare(`SELECT id, kind, name FROM career_nodes WHERE invalidated_at IS NULL AND kind IN (${SKILL_KINDS.map(() => "?").join(", ")}) ORDER BY name, id`).all(...SKILL_KINDS) as Array<{ id: number; kind: string; name: string }>;
  for (const node of nodes) {
    const link = `sosia:fact/${node.id}`;
    if (visible(link) === "private" || hiddenFromWork(db, choices, link)) continue;
    const r = proveNode(db, node.name, getCareerNode(node.id, { db }));
    if (r.answer !== "proven" && r.answer !== "not proven yet") continue;
    if (r.link !== link) continue;
    const backing = r.evidence.filter((item) => byLink.has(item.link) && item.counts && !item.setAside && item.stance !== "denies");
    if (!backing.length) continue;
    if (!r.confirmed) {
      wait({ link, title: `${node.kind}: ${r.skill}`, words: null, from: FROM.facts! });
      continue;
    }
    const proof = Math.max(...backing.map((item) => PROOF_OF[item.from])) as Proof;
    const answer = r.answer === "proven" && proof >= 2 ? "proven" : "not proven yet";
    skills.push({ name: r.skill, link, kind: node.kind, answer, level: r.level, proof, proofMeans: PROOF_MEANS[proof], confirmed: r.confirmed, pieces: backing.map((item) => item.link) });
    for (const item of backing) byLink.get(item.link)!.skills.push(r.skill);
  }
  for (const piece of found) piece.skills = [...new Set(piece.skills)].sort();
  return { content: { about: publicAbout(choices), skills, pieces: found }, out, waiting };
}

const start = (words: string): string | null => {
  const line = words.replace(/\s+/g, " ").trim();
  return line ? (line.length > 160 ? `${line.slice(0, 159).trimEnd()}…` : line) : null;
};
const itemOf = (piece: PublicPiece): PlanItem => ({ link: piece.link, title: piece.title, words: start(piece.words), from: piece.from });

/** A piece that goes no more, as the owner's own twin has it now. */
function itemNow(db: DatabaseSync, link: string): PlanItem {
  const found = infoOf(db, link, fromGigradar(db)), info = found && heldBack(db)(link, found);
  if (!info) return { link, title: null, words: null, from: null };
  const [, kind, id] = /^sosia:(\w+)\/(\d+)$/.exec(link) ?? [];
  if (kind === "evidence") {
    const row = db.prepare("SELECT passage FROM career_evidence WHERE id = ?").get(Number(id)) as { passage: string } | undefined;
    return { link, title: info.title, words: info === found ? start(row?.passage ?? "") : null, from: FROM[info.sources.at(-1) ?? ""] ?? FROM.document! };
  }
  return { link, title: info.title, words: null, from: kind === "recording" ? FROM.recordings! : FROM.facts! };
}

function changesFrom(db: DatabaseSync, content: Content, last: PublicCopyRecord | undefined): PlanChanges | null {
  if (!last) return null;
  const was = new Map(last.pieces);
  const now = new Map(content.pieces.map((piece) => [piece.link, piecePrint(piece)]));
  const items = new Map(content.pieces.map((piece) => [piece.link, itemOf(piece)]));
  const skillsWas = new Map(last.skills);
  const skillsNow = new Set(content.skills.map((skill) => skill.link));
  const skillName = (link: string): string => {
    const row = db.prepare("SELECT name FROM career_nodes WHERE id = ?").get(Number(link.split("/")[1])) as { name: string } | undefined;
    return row?.name ?? link;
  };
  return {
    added: content.pieces.filter((piece) => !was.has(piece.link)).map(itemOf),
    changed: [...now].filter(([link, print]) => was.has(link) && was.get(link) !== print).map(([link]) => items.get(link)!),
    removed: [...was.keys()].filter((link) => !now.has(link)).map((link) => itemNow(db, link)),
    skillsAdded: content.skills.filter((skill) => !skillsWas.has(skill.link)).map((skill) => skill.name),
    skillsRemoved: [...skillsWas.keys()].filter((link) => !skillsNow.has(link)).map(skillName),
    about: last.about !== aboutPrint(content.about),
  };
}

function stateOf(record: PublicCopyRecord, content: Content): CopyState {
  const pieceNow = new Map(content.pieces.map((piece) => [piece.link, piecePrint(piece)]));
  const skillNow = new Map(content.skills.map((skill) => [skill.link, skillPrint(skill)]));
  const pieceWas = new Map(record.pieces);
  const skillWas = new Map(record.skills);
  const goes = record.pieces.filter(([link, print]) => pieceNow.get(link) !== print).length + record.skills.filter(([link, print]) => skillNow.get(link) !== print).length;
  const added =
    [...pieceNow].filter(([link, print]) => pieceWas.get(link) !== print).length +
    [...skillNow].filter(([link, print]) => skillWas.get(link) !== print).length +
    (record.about === aboutPrint(content.about) ? 0 : 1);
  return { file: record.file, madeAt: record.madeAt, state: goes > 0 ? "replace" : added > 0 ? "behind" : "current", goes, new: added, missing: !fs.existsSync(record.file) };
}

function planFrom(db: DatabaseSync, choices: DatabaseSync): { plan: Plan; content: Content } {
  const { content, out, waiting } = contentOf(db, choices);
  const records = publicCopies(choices);
  const plan: Plan = {
    print: contentPrint(content),
    about: content.about,
    skills: content.skills,
    pieces: content.pieces,
    out,
    waiting,
    changes: changesFrom(db, content, records[0]),
    copies: records.map((record) => stateOf(record, content)),
  };
  return { plan, content };
}

function withBoth<T>(home: string, work: (db: DatabaseSync, choices: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    const choices = openChoices(home);
    try {
      return work(db, choices);
    } finally {
      choices.close();
    }
  } finally {
    db.close();
  }
}

/** What a copy would hold now, what stays out, what changed since the last copy, and how each copy made stands. */
export function planCopy(home: string): Plan {
  return withBoth(home, (db, choices) => planFrom(db, choices).plan);
}

/** How each copy made stands against what may go now. */
export function copiesOf(home: string): CopyState[] {
  return planCopy(home).copies;
}

/** What the owner offers and how to reach them. Goes into the next copy, after the owner's yes. */
export function setAbout(home: string, input: Partial<PublicAbout>, opts: { now?: string } = {}): PublicAbout {
  const choices = openChoices(home);
  try {
    return setPublicAbout(choices, input, opts.now);
  } finally {
    choices.close();
  }
}

/** Where a copy may go: the twin's folder only as public.db, anywhere else the owner names. */
function placeOf(home: string, to: string | undefined): string {
  const inFolder = path.resolve(publicPath(home));
  if (!to) return inFolder;
  const file = path.resolve(to);
  if (file === inFolder) return file;
  const rel = path.relative(path.resolve(home), file);
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) throw new PublicCopyError("bad_place", "Inside the twin's folder the copy is public.db and nothing else.");
  if (fs.existsSync(file) && !isPublicCopy(file)) throw new PublicCopyError("bad_place", "Something that is not a public copy is already there; nothing was written.");
  return file;
}

function isPublicCopy(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return Number((db.prepare("PRAGMA application_id").get() as { application_id: number }).application_id) === PUBLIC_APPLICATION_ID;
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

/** Writes the copy into a new file beside the target and renames it over: never an old file cut down. */
function writeFile(file: string, content: Content, madeAt: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${Date.now()}.new`);
  fs.closeSync(fs.openSync(tmp, "wx", 0o600));
  try {
    const db = new DatabaseSync(tmp);
    try {
      db.exec(`
        PRAGMA application_id = ${PUBLIC_APPLICATION_ID};
        PRAGMA user_version = ${PUBLIC_FORMAT};
        PRAGMA journal_mode = DELETE;
        CREATE TABLE about (name TEXT NOT NULL, offers TEXT NOT NULL, reach TEXT NOT NULL, made_at TEXT NOT NULL);
        CREATE TABLE skills (name TEXT PRIMARY KEY, kind TEXT NOT NULL, answer TEXT NOT NULL, level TEXT, proof INTEGER NOT NULL, proof_means TEXT NOT NULL, confirmed INTEGER NOT NULL, link TEXT NOT NULL, pieces TEXT NOT NULL);
        CREATE TABLE pieces (link TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, words TEXT NOT NULL, date TEXT, from_source TEXT NOT NULL, place TEXT, skills TEXT NOT NULL);
      `);
      db.exec("BEGIN");
      db.prepare("INSERT INTO about (name, offers, reach, made_at) VALUES (?, ?, ?, ?)").run(content.about.name, content.about.offers, content.about.reach, madeAt);
      const skill = db.prepare("INSERT INTO skills (name, kind, answer, level, proof, proof_means, confirmed, link, pieces) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
      for (const item of content.skills) skill.run(item.name, item.kind, item.answer, item.level, item.proof, item.proofMeans, item.confirmed ? 1 : 0, item.link, JSON.stringify(item.pieces));
      const piece = db.prepare("INSERT INTO pieces (link, kind, title, words, date, from_source, place, skills) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
      for (const item of content.pieces) piece.run(item.link, item.kind, item.title, item.words, item.date, item.from, item.where, JSON.stringify(item.skills));
      db.exec("COMMIT");
    } finally {
      db.close();
    }
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, file);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}

function record(choices: DatabaseSync, file: string, content: Content, madeAt: string): void {
  recordPublicCopy(choices, {
    file,
    madeAt,
    print: contentPrint(content),
    pieces: content.pieces.map((piece) => [piece.link, piecePrint(piece)]),
    skills: content.skills.map((skill) => [skill.link, skillPrint(skill)]),
    about: aboutPrint(content.about),
  });
}

/**
 * Writes the copy the owner said yes to. `yes` is the print of the plan the
 * owner saw; when what would go has changed since, nothing is written. The
 * copy is only written to a file: Sosia sends it nowhere.
 */
export function makeCopy(home: string, opts: { yes: string; to?: string; now?: string }): { file: string; plan: Plan } {
  const release = takeLock(home, "public");
  try {
    return withBoth(home, (db, choices) => {
      const { plan, content } = planFrom(db, choices);
      if (!opts.yes || opts.yes !== plan.print) throw new PublicCopyError("not_seen", "What would go has changed since you looked, or you have not looked yet. Look again and say yes to it; nothing was written.");
      const file = placeOf(home, opts.to);
      const madeAt = opts.now ?? new Date().toISOString();
      writeFile(file, content, madeAt);
      record(choices, file, content, madeAt);
      return { file, plan: planFrom(db, choices).plan };
    });
  } finally {
    release();
  }
}

/** Resolve directory aliases without following a redirected copy file itself. */
function copyLocation(file: string): string {
  try { return path.join(fs.realpathSync(path.dirname(file)), path.basename(file)); }
  catch { return path.resolve(file); }
}

/**
 * The copies outside the folder that hold one of these, asked before it is
 * forgotten: the owner will have to replace them (PANT-4348). The copy in the
 * folder is not named: Sosia writes that one again itself.
 */
export function copiesHolding(home: string, links: readonly string[]): CopyState[] {
  if (!links.length || !fs.existsSync(path.join(home, "choices.db"))) return [];
  const gone = new Set(links);
  const own = copyLocation(publicPath(home));
  const choices = openChoices(home);
  try {
    return publicCopies(choices)
      .filter((copy) => copyLocation(copy.file) !== own)
      .map((copy) => ({ copy, goes: [...copy.pieces, ...copy.skills].filter(([link]) => gone.has(link)).length }))
      .filter(({ goes }) => goes > 0)
      .map(({ copy, goes }) => ({ file: copy.file, madeAt: copy.madeAt, state: "replace" as const, goes, new: 0, missing: !fs.existsSync(copy.file) }));
  } finally {
    choices.close();
  }
}

/**
 * After something is forgotten or taken back: the copy in the twin's folder is
 * written again with only what it held that may still go, as it was, so the
 * folder keeps nothing of it. Nothing new goes in without a yes. Copies
 * elsewhere cannot be reached; they are returned so the owner is told to
 * replace them. Takes no lock: the caller holds one.
 */
export function shrinkCopy(home: string, opts: { now?: string } = {}): CopyState[] {
  if (!fs.existsSync(path.join(home, "choices.db"))) return [];
  const file = path.resolve(publicPath(home));
  const ownLoc = copyLocation(file);
  const check = openChoices(home);
  let records: PublicCopyRecord[];
  try {
    records = publicCopies(check);
  } finally {
    check.close();
  }
  const own = records.find((item) => copyLocation(item.file) === ownLoc);
  const others = records.filter((item) => copyLocation(item.file) !== ownLoc);
  if (!records.length) return [];
  return withBoth(home, (db, choices) => {
    const { content } = contentOf(db, choices);
    // What a copy held and is not so any more: its print goes, and the copy is still told apart from what is here.
    const pieceNow = new Map(content.pieces.map((piece) => [piece.link, piecePrint(piece)])), skillNow = new Map(content.skills.map((skill) => [skill.link, skillPrint(skill)]));
    const same = (now: ReadonlyMap<string, string>, was: PublicCopyRecord["pieces"]): PublicCopyRecord["pieces"] => was.map(([link, print]) => [link, now.get(link) === print ? print : ""]);
    for (const item of records) if (!(item === own && fs.existsSync(file)) && item.print !== contentPrint(content)) recordPublicCopy(choices, { ...item, print: "", pieces: same(pieceNow, item.pieces), skills: same(skillNow, item.skills) });
    if (own && fs.existsSync(file)) {
      const keepPiece = new Map(own.pieces);
      const keepSkill = new Map(own.skills);
      const pieces = content.pieces.filter((piece) => keepPiece.get(piece.link) === piecePrint(piece));
      const kept = new Set(pieces.map((piece) => piece.link));
      const skills = content.skills.filter((skill) => keepSkill.get(skill.link) === skillPrint(skill)).map((skill) => ({ ...skill, pieces: skill.pieces.filter((link) => kept.has(link)) }));
      const names = new Set(skills.map((skill) => skill.name));
      const shrunk: Content = {
        about: own.about === aboutPrint(content.about) ? content.about : { name: "", offers: "", reach: "" },
        skills,
        pieces: pieces.map((piece) => ({ ...piece, skills: piece.skills.filter((name) => names.has(name)) })),
      };
      const madeAt = opts.now ?? new Date().toISOString();
      writeFile(file, shrunk, madeAt);
      record(choices, own.file, shrunk, madeAt);
    }
    if (!others.length) return [];
    return others.map((item) => stateOf(item, content)).filter((copy) => copy.state === "replace");
  });
}

