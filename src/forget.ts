// Forget by link (story so-16). One link names a source: a document, a
// recording or a piece of writing. Forgetting it takes it out of the record,
// the index, the kept files, the chats that were sent it and the training
// set, in this folder's older snapshots and backups too, and keeps a print of
// it (a hash, never a word) so it does not come back.
//
// A mirror is not Sosia's to write, but what it shows is: the piece is taken
// out here and left where it came from. The next import leaves it out.
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { BACKUP_APPLICATION_ID, BACKUPS_DIR, unfinishedRestores } from "./backup.ts";
import { addForgotten, choicesPath, dropChoicesFor, forgottenIn, ForgottenError, openChoices } from "./choices.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { assertTwin, BUSY_WAIT_MS, busyAsBusyError, getMeta, openTwin, TWIN_APPLICATION_ID, twinDbPath } from "./home.ts";
import { takeLock } from "./lock.ts";
import { parseTranscript, recordingPrint } from "./recordings.ts";
import { SOSIA_CHAT, WRITING_APPLICATION_ID, writingPrint } from "./writing.ts";

export { ForgottenError, forgottenIn, recordingPrint };

export type SourceKind = "document" | "recording" | "writing";
const LINK = /^sosia:(document|recording|writing)\/(\d+)$/;

/** A link that does not name a source, or a source that is not here. */
export class ForgetError extends Error {
  readonly code: "not_a_source" | "not_found";
  constructor(code: "not_a_source" | "not_found", message: string) {
    super(message);
    this.code = code;
  }
}

/** What forgetting takes away, said before it does. */
export interface WhatGoes {
  link: string;
  kind: SourceKind;
  name: string;
  /** Where the piece still is when this twin is a mirror: forgetting hides it here and leaves it there. */
  stillIn: "GigRadar" | null;
  evidence: number;
  facts: { gone: string[]; weaker: string[] };
  suggestions: number;
  files: number;
  chats: number;
  writing: number;
  /** Older snapshots and backups in the folder that hold it. */
  snapshots: number;
  backups: number;
  /** What is out of reach and stays as it is. */
  outOfReach: string;
}

const OUT_OF_REACH =
  "Backups written outside this folder, and copies a restore set aside beside it, are not changed. A model already trained on it keeps what it learned until it is trained again.";

const sha256 = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");
/** A kept file is named by the hash of its bytes. */
const fileHash = (file: string | null | undefined): string | null => /^[0-9a-f]{64}/.exec(path.basename(file ?? ""))?.[0] ?? null;

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = ? AND type IN ('table', 'view')").get(table));
const hasColumn = (db: DatabaseSync, table: string, column: string): boolean =>
  (db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>).some((c) => c.name === column);
const pragma = (db: DatabaseSync, name: string): number => Number(Object.values(db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown>)[0]);

/** Words only, padded, so a quote matches whole words whatever the punctuation (as held.ts does). */
const squeeze = (text: string): string => ` ${keyTokens(foldText(text)).join(" ")} `;
/** A quote shorter than this says too little to tell where it came from. */
const QUOTE_MIN = 24;

function parse(link: string): { kind: SourceKind; id: number } {
  const match = LINK.exec(link.trim());
  if (!match) throw new ForgetError("not_a_source", "Forget takes a document, a recording or a piece of writing: sosia:document/<n>, sosia:recording/<n> or sosia:writing/<n>");
  return { kind: match[1] as SourceKind, id: Number(match[2]) };
}

// ---------------------------------------------------------------- the twin

interface Source {
  /** Prints kept in choices.db, so the source stays out. */
  prints: string[];
  name: string;
}

/** The source as the live twin has it, and the prints it is known by. */
function sourceIn(db: DatabaseSync, kind: "document" | "recording", id: number): Source {
  if (kind === "document") {
    const row = hasTable(db, "documents") ? (db.prepare("SELECT name, hash, file, text FROM documents WHERE id = ?").get(id) as { name: string; hash: string; file: string | null; text: string } | undefined) : undefined;
    if (!row) throw new ForgetError("not_found", `No document ${id}`);
    return { name: row.name, prints: [row.hash, sha256(row.text), fileHash(row.file)].filter((p): p is string => Boolean(p)) };
  }
  const row = db.prepare("SELECT * FROM episodes WHERE id = ?").get(id) as { title: string; source: string; external_id: string; content_hash?: string | null; file_path?: string | null } | undefined;
  if (!row) throw new ForgetError("not_found", `No recording ${id}`);
  return { name: row.title, prints: [recordingPrint(row.source, row.external_id), row.content_hash ?? null, fileHash(row.file_path)].filter((p): p is string => Boolean(p)) };
}

/** What a scrub of one twin-shaped file takes out. */
interface Plan {
  documents: Array<{ id: number; file: string | null; text: string }>;
  episodes: Array<{ id: number; file: string | null; body: string }>;
  /** The source links, here: `sosia:document/<id>`, `sosia:recording/<id>`. */
  links: string[];
  evidence: Set<number>;
  suggestions: number[];
  nodesGone: Array<{ id: number; name: string }>;
  weaker: Array<{ id: number; name: string }>;
  edgesGone: number[];
  versionsGone: number[];
}

const startsWith = (value: string, link: string): boolean => value === link || value.startsWith(`${link}#`);

/** Finds every document and recording known by one of the prints, and everything that hangs on them. Reads only. */
function plan(db: DatabaseSync, prints: ReadonlySet<string>): Plan {
  const documents = hasTable(db, "documents")
    ? (db.prepare("SELECT id, hash, file, text FROM documents").all() as Array<{ id: number; hash: string; file: string | null; text: string }>).filter(
        (row) => prints.has(row.hash) || prints.has(sha256(row.text)) || prints.has(fileHash(row.file) ?? ""),
      )
    : [];
  const episodeCols = hasTable(db, "episodes") ? ["content_hash", "file_path"].filter((c) => hasColumn(db, "episodes", c)) : null;
  const episodes = episodeCols
    ? (db.prepare(`SELECT id, source, external_id, body${episodeCols.map((c) => `, ${c}`).join("")} FROM episodes`).all() as Array<{ id: number; source: string; external_id: string; body: string; content_hash?: string | null; file_path?: string | null }>).filter(
        (row) => prints.has(recordingPrint(row.source, row.external_id)) || prints.has(row.content_hash ?? "") || prints.has(fileHash(row.file_path) ?? ""),
      )
    : [];
  const links = [...documents.map((row) => `sosia:document/${row.id}`), ...episodes.map((row) => `sosia:recording/${row.id}`)];
  const episodeSources = new Set(episodes.map((row) => `episode:${row.source}:${row.external_id}`));
  const result: Plan = {
    documents: documents.map((row) => ({ id: Number(row.id), file: row.file, text: row.text })),
    episodes: episodes.map((row) => ({ id: Number(row.id), file: row.file_path ?? null, body: row.body })),
    links,
    evidence: new Set(),
    suggestions: [],
    nodesGone: [],
    weaker: [],
    edgesGone: [],
    versionsGone: [],
  };
  if (!links.length || !hasTable(db, "career_evidence")) return result;

  // The words of the source, line by line and turn by turn, to find evidence that quotes it without naming it.
  const wholes = [...documents.map((row) => row.text), ...episodes.map((row) => parseTranscript(row.body).map((turn) => turn.text).join("\n"))].map(squeeze);
  const units = [...documents.flatMap((row) => row.text.split("\n")), ...episodes.flatMap((row) => parseTranscript(row.body).map((turn) => turn.text))]
    .map(squeeze)
    .filter((unit) => unit.length >= QUOTE_MIN);
  const quotes = (passage: string): boolean => {
    const said = squeeze(passage);
    return units.some((unit) => said.includes(unit)) || (said.length >= QUOTE_MIN && wholes.some((whole) => whole.includes(said)));
  };

  if (hasTable(db, "suggestions")) {
    result.suggestions = (db.prepare("SELECT id, from_source FROM suggestions").all() as Array<{ id: number; from_source: string }>)
      .filter((row) => links.some((link) => startsWith(row.from_source, link)))
      .map((row) => Number(row.id));
  }
  const ownerEvidence = new Set(result.suggestions.map((id) => `sosia:suggestion/${id}`));
  const rows = db.prepare("SELECT id, target, source, passage FROM career_evidence").all() as Array<{ id: number; target: string; source: string; passage: string }>;
  const targets = new Set<string>();
  for (const row of rows) {
    if (links.some((link) => startsWith(row.source, link)) || episodeSources.has(row.source) || ownerEvidence.has(row.source) || quotes(row.passage)) {
      result.evidence.add(Number(row.id));
      targets.add(row.target);
    }
  }
  const left = (target: string): number => rows.filter((row) => row.target === target && !result.evidence.has(Number(row.id))).length;
  const nodeName = (id: number): string | null => (db.prepare("SELECT name FROM career_nodes WHERE id = ?").get(id) as { name: string } | undefined)?.name ?? null;
  const edges = new Set<number>();
  const versions = new Set<number>();
  for (const target of targets) {
    const [what, raw] = target.split(":") as [string, string];
    const id = Number(raw);
    const empty = left(target) === 0;
    if (what === "node") {
      const name = nodeName(id);
      if (name === null) continue;
      if (empty) result.nodesGone.push({ id, name });
      else result.weaker.push({ id, name });
    } else if (what === "edge" && empty) edges.add(id);
    else if (what === "version" && empty) versions.add(id);
  }
  // A fact that goes takes its links and versions with it, and what proved them.
  for (const node of result.nodesGone) {
    if (hasTable(db, "career_edges")) for (const row of db.prepare("SELECT id FROM career_edges WHERE from_id = ? OR to_id = ?").all(node.id, node.id) as Array<{ id: number }>) edges.add(Number(row.id));
    if (hasTable(db, "career_skill_versions")) for (const row of db.prepare("SELECT id FROM career_skill_versions WHERE skill_id = ?").all(node.id) as Array<{ id: number }>) versions.add(Number(row.id));
  }
  for (const row of rows) {
    const [what, raw] = row.target.split(":") as [string, string];
    if ((what === "edge" && edges.has(Number(raw))) || (what === "version" && versions.has(Number(raw)))) result.evidence.add(Number(row.id));
  }
  result.edgesGone = [...edges];
  result.versionsGone = [...versions];
  return result;
}

/** The links a plan takes out of the index and out of anything that points at them. */
function goneLinks(p: Plan): string[] {
  return [...p.links, ...[...p.evidence].map((id) => `sosia:evidence/${id}`), ...p.nodesGone.map((node) => `sosia:fact/${node.id}`), ...p.suggestions.map((id) => `sosia:suggestion/${id}`)];
}

/** Takes the plan out of one twin-shaped file. Runs inside the caller's transaction. */
function apply(db: DatabaseSync, p: Plan): void {
  const run = (sql: string, ...values: Array<string | number>): void => {
    db.prepare(sql).run(...values);
  };
  const ifTable = (table: string, sql: string, ...values: Array<string | number>): void => {
    if (hasTable(db, table)) run(sql, ...values);
  };
  for (const id of p.evidence) {
    run("DELETE FROM career_evidence WHERE id = ?", id);
    ifTable("held_evidence", "DELETE FROM held_evidence WHERE evidence_id = ?", id);
    ifTable("evidence_set_aside", "DELETE FROM evidence_set_aside WHERE evidence_id = ?", id);
  }
  for (const id of p.suggestions) {
    ifTable("evidence_set_aside", "DELETE FROM evidence_set_aside WHERE suggestion_id = ?", id);
    run("DELETE FROM suggestions WHERE id = ?", id);
  }
  for (const id of p.edgesGone) run("DELETE FROM career_edges WHERE id = ?", id);
  for (const id of p.versionsGone) run("DELETE FROM career_skill_versions WHERE id = ?", id);
  for (const node of p.nodesGone) {
    ifTable("career_facets", "DELETE FROM career_facets WHERE node_id = ?", node.id);
    ifTable("owner_yes", "DELETE FROM owner_yes WHERE node_id = ?", node.id);
    run("UPDATE career_nodes SET supersedes_id = NULL WHERE supersedes_id = ?", node.id);
    run("DELETE FROM career_nodes WHERE id = ?", node.id);
  }
  // A fact that stays, with nothing of the owner's left behind it, is no longer confirmed: the yes went with its source.
  const ownerKind = hasColumn(db, "career_evidence", "owner_confirmed") ? "owner_confirmed = 1 OR source_kind = 'owner'" : "source_kind = 'owner'";
  for (const node of p.weaker) {
    if (db.prepare(`SELECT 1 FROM career_evidence WHERE target = ? AND (${ownerKind})`).get(`node:${node.id}`)) continue;
    ifTable("owner_yes", "DELETE FROM owner_yes WHERE node_id = ?", node.id);
    if (hasColumn(db, "career_nodes", "confirmation_state")) run("UPDATE career_nodes SET confirmation_state = 'inferred' WHERE id = ? AND confirmation_state = 'owner_confirmed'", node.id);
  }
  for (const episode of p.episodes) {
    ifTable("passages", "DELETE FROM passages WHERE recording_id = ?", episode.id);
    ifTable("held_recordings", "DELETE FROM held_recordings WHERE recording_id = ?", episode.id);
    if (hasTable(db, "consolidation_proposals") && hasColumn(db, "consolidation_proposals", "episode_id")) run("DELETE FROM consolidation_proposals WHERE episode_id = ?", episode.id);
    run("DELETE FROM episodes WHERE id = ?", episode.id);
  }
  for (const document of p.documents) run("DELETE FROM documents WHERE id = ?", document.id);
  if (hasTable(db, "career_facets") && hasColumn(db, "career_facets", "source")) for (const link of p.links) run("DELETE FROM career_facets WHERE source = ? OR substr(source, 1, ?) = ?", link, link.length + 1, `${link}#`);
  if (hasTable(db, "find_index")) {
    const drop = db.prepare("DELETE FROM find_index WHERE link = ?");
    for (const link of goneLinks(p)) drop.run(link);
    for (const link of p.links) run("DELETE FROM find_index WHERE substr(link, 1, ?) = ?", link.length + 1, `${link}#`);
    // Merges the index into one piece, so no word of what was taken out is left in an older one.
    run("INSERT INTO find_index (find_index) VALUES ('optimize')");
  }
}

/**
 * Leaves forgotten recordings and documents out of a twin being built (the
 * import, story so-16). Runs after the tables are copied and before they are
 * indexed. True when anything was taken out; the caller vacuums the file.
 */
export function keepForgottenOut(db: DatabaseSync, prints: ReadonlySet<string>): boolean {
  if (!prints.size) return false;
  db.exec("PRAGMA secure_delete = ON");
  const p = plan(db, prints);
  if (!p.links.length) return false;
  apply(db, p);
  return true;
}

/** Scrubs one twin-shaped file on disk. The links it took out, or null when it held nothing of the source. */
function scrubTwinFile(file: string, prints: ReadonlySet<string>): { links: string[]; plan: Plan } | null {
  const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
  try {
    db.exec("PRAGMA secure_delete = ON");
    const p = plan(db, prints);
    if (!p.links.length) return null;
    db.exec("BEGIN IMMEDIATE");
    apply(db, p);
    db.exec("COMMIT");
    db.exec("VACUUM");
    return { links: goneLinks(p), plan: p };
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}

// ------------------------------------------------------- chats and writing

/** The chats that were sent one of these links. */
function chatsSent(db: DatabaseSync, links: readonly string[]): string[] {
  if (!hasTable(db, "sent")) return [];
  const ids = new Set<string>();
  const sources = links.filter((link) => LINK.test(link));
  for (const row of db.prepare("SELECT DISTINCT chat_id, link FROM sent").all() as Array<{ chat_id: string; link: string }>) {
    if (links.includes(row.link) || sources.some((link) => startsWith(row.link, link))) ids.add(row.chat_id);
  }
  return [...ids];
}

function dropChats(file: string, links: readonly string[]): string[] {
  if (!fs.existsSync(file)) return [];
  const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
  try {
    const ids = chatsSent(db, links);
    if (!ids.length) return [];
    db.exec("PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; BEGIN IMMEDIATE");
    for (const id of ids) for (const table of ["sent", "said"]) if (hasTable(db, table)) db.prepare(`DELETE FROM ${table} WHERE chat_id = ?`).run(id);
    for (const id of ids) db.prepare("DELETE FROM chats WHERE id = ?").run(id);
    db.exec("COMMIT");
    db.exec("VACUUM");
    return ids;
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}

/** Takes pieces out of the training set: by print, or the turns of a deleted chat. Prints are kept, so they are never taken back. */
function dropWritingIn(file: string, prints: readonly string[], chatIds: readonly string[], remember: boolean, at: string): number {
  if (!fs.existsSync(file)) return 0;
  const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
  try {
    if (pragma(db, "application_id") !== WRITING_APPLICATION_ID || !hasTable(db, "pieces")) return 0;
    db.exec("PRAGMA secure_delete = ON; BEGIN IMMEDIATE");
    let dropped = 0;
    for (const print of prints) dropped += Number(db.prepare("DELETE FROM pieces WHERE fingerprint = ?").run(print).changes);
    for (const id of chatIds) dropped += Number(db.prepare("DELETE FROM pieces WHERE source = ? AND substr(external_id, 1, ?) = ?").run(SOSIA_CHAT, id.length + 1, `${id}/`).changes);
    if (remember) {
      db.exec("CREATE TABLE IF NOT EXISTS forgotten (fingerprint TEXT PRIMARY KEY, forgotten_at TEXT NOT NULL)");
      for (const print of prints) db.prepare("INSERT OR IGNORE INTO forgotten (fingerprint, forgotten_at) VALUES (?, ?)").run(print, at);
    }
    db.exec("COMMIT");
    db.exec("VACUUM");
    return dropped;
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}

/** The print the training set knows a document by (writing.ts masks it the same way). */
const documentPrint = (text: string): string => writingPrint({ kind: "document", text });

// ------------------------------------------------------------- the folder

/** Every other twin-shaped file in the folder: the snapshots an upgrade or a restore leaves. */
function snapshotsIn(home: string): string[] {
  const live = path.resolve(twinDbPath(home));
  return fs
    .readdirSync(home, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.startsWith("twin.db.before-"))
    .map((entry) => path.join(home, entry.name))
    .filter((file) => path.resolve(file) !== live && isSqlite(file));
}

const SQLITE_HEADER = Buffer.from("SQLite format 3\0", "latin1");
function isSqlite(file: string): boolean {
  const fd = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(16);
    return fs.readSync(fd, head, 0, 16, 0) === 16 && head.equals(SQLITE_HEADER);
  } finally {
    fs.closeSync(fd);
  }
}

function backupsIn(home: string): string[] {
  const dir = path.join(home, BACKUPS_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sosia"))
    .map((entry) => path.join(dir, entry.name))
    .filter(isSqlite);
}

interface Work {
  prints: Set<string>;
  /** Kept files to delete, by their path in the folder (`files/<name>`). */
  files: string[];
  links: string[];
  chats: string[];
  writingPrints: string[];
}

/** Applies the same work to every file inside one backup. True when the backup held any of it. */
function scrubBackup(home: string, file: string, work: Work, at: string): boolean {
  const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
  let changed = false;
  try {
    if (pragma(db, "application_id") !== BACKUP_APPLICATION_ID) return false;
    db.exec("PRAGMA secure_delete = ON");
    const rows = db.prepare("SELECT path, data FROM files WHERE kind = 'file'").all() as Array<{ path: string; data: Uint8Array }>;
    db.exec("BEGIN IMMEDIATE");
    for (const row of rows) {
      if (work.files.includes(row.path)) {
        db.prepare("DELETE FROM files WHERE path = ?").run(row.path);
        changed = true;
        continue;
      }
      const data = Buffer.from(row.data);
      if (data.length < 16 || !data.subarray(0, 16).equals(SQLITE_HEADER)) continue;
      const tmp = path.join(home, `.forget-${process.pid}-${randomBytes(4).toString("hex")}.tmp`);
      try {
        fs.writeFileSync(tmp, data, { mode: 0o600 });
        if (!scrubCopy(tmp, path.basename(row.path), work, at)) continue;
        const clean = fs.readFileSync(tmp);
        db.prepare("UPDATE files SET data = ?, size = ?, sha256 = ? WHERE path = ?").run(clean, clean.length, sha256(clean), row.path);
        changed = true;
      } finally {
        fs.rmSync(tmp, { force: true });
        fs.rmSync(`${tmp}-journal`, { force: true });
      }
    }
    db.exec("COMMIT");
    if (changed) db.exec("VACUUM");
    return changed;
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}

/** One store copied out of a backup: scrubbed the way its live file is. */
function scrubCopy(file: string, name: string, work: Work, at: string): boolean {
  const id = (() => {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return pragma(db, "application_id");
    } finally {
      db.close();
    }
  })();
  if (id === TWIN_APPLICATION_ID) return scrubTwinFile(file, work.prints) !== null;
  if (id === WRITING_APPLICATION_ID) return dropWritingIn(file, work.writingPrints, work.chats, true, at) > 0;
  if (name === "chats.db") return dropChats(file, work.links).length > 0;
  if (name === "choices.db") {
    const db = new DatabaseSync(file);
    try {
      return dropChoicesFor(db, work.links) > 0;
    } finally {
      db.close();
    }
  }
  return false;
}

/** The piece of writing a link names, from the live training set. */
function pieceIn(home: string, id: number): { name: string; fingerprint: string } {
  const file = path.join(home, "writing.db");
  const db = fs.existsSync(file) ? new DatabaseSync(file, { readOnly: true }) : null;
  try {
    const row = db && hasTable(db, "pieces") ? (db.prepare("SELECT source, kind, title, fingerprint FROM pieces WHERE id = ?").get(id) as { source: string; kind: string; title: string | null; fingerprint: string } | undefined) : undefined;
    if (!row) throw new ForgetError("not_found", `No piece of writing ${id}`);
    return { name: row.title || `${row.kind} from ${row.source}`, fingerprint: row.fingerprint };
  } finally {
    db?.close();
  }
}

/** Reads what forgetting a link would take, and from where. Writes nothing. */
function survey(home: string, link: string): { goes: WhatGoes; work: Work; kind: SourceKind } {
  const { kind, id } = parse(link);
  const canonical = `sosia:${kind}/${id}`;
  const base = { link: canonical, kind, evidence: 0, facts: { gone: [] as string[], weaker: [] as string[] }, suggestions: 0, files: 0, chats: 0, writing: 0, snapshots: 0, backups: 0, outOfReach: OUT_OF_REACH };
  if (kind === "writing") {
    const piece = pieceIn(home, id);
    const work: Work = { prints: new Set(), files: [], links: [canonical], chats: [], writingPrints: [piece.fingerprint] };
    return { kind, work, goes: { ...base, name: piece.name, stillIn: null, writing: 1, backups: backupsIn(home).length } };
  }
  const db = openTwin(home);
  try {
    const source = sourceIn(db, kind, id);
    const prints = new Set(source.prints);
    const p = plan(db, prints);
    const links = goneLinks(p);
    const files = [...p.documents.map((row) => row.file), ...p.episodes.map((row) => row.file)].filter((f): f is string => Boolean(f && fileHash(f) && fs.existsSync(path.join(home, "files", path.basename(f)))));
    const chatsFile = path.join(home, "chats.db");
    let chats: string[] = [];
    if (fs.existsSync(chatsFile)) {
      const c = new DatabaseSync(chatsFile, { readOnly: true });
      try {
        chats = chatsSent(c, links);
      } finally {
        c.close();
      }
    }
    const writingPrints = p.documents.map((row) => documentPrint(row.text)).filter(Boolean);
    const work: Work = { prints, files: files.map((f) => `files/${path.basename(f)}`), links, chats, writingPrints };
    const mirror = getMeta(db, "mode") === "mirror";
    return {
      kind,
      work,
      goes: {
        ...base,
        name: source.name,
        stillIn: mirror ? "GigRadar" : null,
        evidence: p.evidence.size,
        facts: { gone: p.nodesGone.map((n) => n.name), weaker: p.weaker.map((n) => n.name) },
        suggestions: p.suggestions.length,
        files: files.length,
        chats: chats.length,
        writing: chats.length + writingPrints.length,
        snapshots: snapshotsIn(home).length,
        backups: backupsIn(home).length,
      },
    };
  } finally {
    db.close();
  }
}

/** What forgetting this link takes away. Says it before anything is removed (the button asks with this). */
export function whatGoes(home: string, link: string): WhatGoes {
  return survey(home, link).goes;
}

/**
 * Forgets one source everywhere in the folder and keeps it from coming back.
 * Returns what went. Works on a mirror: the piece is taken out here and stays
 * in the program that owns it.
 */
export function forget(home: string, link: string, opts: { now?: string } = {}): WhatGoes {
  parse(link);
  const left = unfinishedRestores(home);
  if (left.length) throw new Error(`A restore was stopped before it finished; nothing was forgotten. ${left[0]!.say}`);
  // An older twin is upgraded first, under its own lock, so its snapshot is there to be cleaned too.
  openTwin(home).close();
  const at = opts.now ?? new Date().toISOString();
  const release = takeLock(home, "forget");
  try {
    return busyAsBusyError(home, () => {
      const { goes, work, kind } = survey(home, link);
      // The prints first: if anything below stops half way, the source still never comes back.
      if (kind !== "writing") {
        const choices = openChoices(home);
        try {
          addForgotten(choices, kind, work.prints, at);
        } finally {
          choices.close();
        }
        const twinFile = twinDbPath(home);
        const check = new DatabaseSync(twinFile, { readOnly: true });
        try {
          assertTwin(check, twinFile);
        } finally {
          check.close();
        }
        scrubTwinFile(twinFile, work.prints);
        for (const file of work.files) fs.rmSync(path.join(home, file), { force: true });
      }
      const chats = dropChats(path.join(home, "chats.db"), work.links);
      work.chats = [...new Set([...work.chats, ...chats])];
      dropWritingIn(path.join(home, "writing.db"), work.writingPrints, work.chats, true, at);
      if (fs.existsSync(choicesPath(home))) {
        const choices = openChoices(home);
        try {
          dropChoicesFor(choices, work.links);
          choices.exec("PRAGMA secure_delete = ON; VACUUM");
        } finally {
          choices.close();
        }
      }
      for (const file of snapshotsIn(home)) scrubTwinFile(file, work.prints);
      for (const file of backupsIn(home)) scrubBackup(home, file, work, at);
      return goes;
    });
  } finally {
    release();
  }
}
