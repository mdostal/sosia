// Copies the twin's records out of a GigRadar database. GigRadar keeps
// owning them for now, so the result is a mirror: built in a new file,
// compared row by row, and only then put in place of the previous one. The
// source is opened read-only and read in one transaction.
import { createHash } from "node:crypto";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { assertTwin, createTwin, getMeta, setMeta, twinDbPath } from "./home.ts";
import { holdEvidence } from "./held.ts";
import { withLock } from "./lock.ts";
import { holdReason, isOwner, parseTranscript } from "./recordings.ts";

/** Parents first, so foreign keys hold while copying. */
const GRAPH_TABLES = ["career_nodes", "career_edges", "career_skill_versions", "career_evidence", "career_facets"];
/** Kept exactly as they are until their own code moves here. */
const CARRIED_TABLES = ["episodes", "corpus_sources", "consolidation_proposals", "interview_sessions", "interview_turns"];

export interface ImportReport {
  file: string;
  tables: Record<string, number>;
  recordings: { searchable: number; held: Record<string, number> };
  ownPassages: number;
  heldEvidence: number;
}

type Row = Record<string, null | number | bigint | string | Uint8Array>;
const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const columns = (db: DatabaseSync, table: string): string[] => (db.prepare(`PRAGMA table_info(${quote(table)})`).all() as Array<{ name: string }>).map((c) => c.name);
const createSql = (db: DatabaseSync, table: string): string | undefined =>
  (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { sql: string } | undefined)?.sql;

function fingerprint(db: DatabaseSync, table: string, cols: readonly string[]): { count: number; hash: string } {
  const list = cols.map(quote).join(", ");
  const hash = createHash("sha256");
  let count = 0;
  for (const row of db.prepare(`SELECT ${list} FROM ${quote(table)} ORDER BY ${list}`).iterate()) {
    hash.update(JSON.stringify(Object.values(row as Row), (_key, value) => (typeof value === "bigint" ? `${value}n` : value)) + "\n");
    count += 1;
  }
  return { count, hash: hash.digest("hex") };
}

function copyTable(from: DatabaseSync, to: DatabaseSync, table: string): number {
  const cols = columns(from, table);
  const unknown = cols.filter((name) => !columns(to, table).includes(name));
  if (unknown.length) throw new Error(`${table} has columns this Sosia does not know: ${unknown.join(", ")}`);
  const insert = to.prepare(`INSERT INTO ${quote(table)} (${cols.map(quote).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`);
  // career_nodes and career_edges point at rows of their own table (supersedes_id), in any order.
  for (const row of from.prepare(`SELECT * FROM ${quote(table)}`).iterate()) insert.run(...cols.map((name) => (row as Row)[name]!));
  const [before, after] = [fingerprint(from, table, cols), fingerprint(to, table, cols)];
  if (before.count !== after.count || before.hash !== after.hash) throw new Error(`${table} does not match after copying (${before.count} rows, got ${after.count})`);
  return after.count;
}

export function indexRecordings(db: DatabaseSync, ownerNames: readonly string[]): Pick<ImportReport, "recordings" | "ownPassages"> {
  const held: Record<string, number> = {};
  let searchable = 0;
  let ownPassages = 0;
  const hold = db.prepare("INSERT INTO held_recordings (recording_id, reason) VALUES (?, ?)");
  const passage = db.prepare("INSERT INTO passages (recording_id, seq, at_seconds, speaker, text, own) VALUES (?, ?, ?, ?, ?, ?)");
  const index = db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, 'recording')");
  const recordings = db.prepare("SELECT id, title, body FROM episodes WHERE source = 'circleback' ORDER BY id").all() as Array<{ id: number; title: string; body: string }>;
  for (const recording of recordings) {
    const turns = parseTranscript(recording.body);
    const reason = holdReason(recording.title, turns, ownerNames);
    if (reason) {
      hold.run(recording.id, reason);
      held[reason] = (held[reason] ?? 0) + 1;
    } else searchable += 1;
    turns.forEach((turn, seq) => {
      const own = isOwner(turn.speaker, ownerNames);
      passage.run(recording.id, seq, turn.atSeconds, turn.speaker, turn.text, own ? 1 : 0);
      if (!own || reason) return;
      index.run(turn.text, `sosia:recording/${recording.id}#turn=${seq}`);
      ownPassages += 1;
    });
  }
  return { recordings: { searchable, held }, ownPassages };
}

/** Current facts, and evidence that is not held and does not hang on a withdrawn fact. */
export function indexFacts(db: DatabaseSync): void {
  db.exec(`
    INSERT INTO find_index (text, link, kind)
      SELECT name || ' ' || COALESCE(summary, ''), 'sosia:fact/' || id, 'fact' FROM career_nodes WHERE invalidated_at IS NULL;
    INSERT INTO find_index (text, link, kind)
      SELECT e.passage, 'sosia:evidence/' || e.id, 'evidence' FROM career_evidence e
      WHERE e.id NOT IN (SELECT evidence_id FROM held_evidence)
        AND NOT EXISTS (SELECT 1 FROM career_nodes n WHERE e.target = 'node:' || n.id AND n.invalidated_at IS NOT NULL);
  `);
}

/** Refuses anything at `file` that is not a mirror twin. A twin from an older Sosia may be replaced. */
function assertReplaceable(db: DatabaseSync, file: string): void {
  assertTwin(db, file, { olderIsFine: true });
  if (getMeta(db, "mode") !== "mirror") throw new Error("This twin owns its records now; importing would overwrite them");
}

/**
 * Puts the new file in place of the old one. The old one is locked and its
 * mode read again first, so a twin that came to own its records while this
 * import ran is never replaced.
 */
function replace(building: string, file: string): void {
  if (!fs.existsSync(file)) {
    // link fails when a file appeared meanwhile, where rename would replace it.
    fs.linkSync(building, file);
    fs.rmSync(building);
    return;
  }
  const current = new DatabaseSync(file);
  try {
    current.exec("BEGIN EXCLUSIVE");
    assertReplaceable(current, file);
    fs.renameSync(building, file);
  } finally {
    if (current.isTransaction) current.exec("ROLLBACK");
    current.close();
  }
}

export function importGigradar(input: {
  source: string;
  home: string;
  ownerNames: readonly string[];
  now?: string;
  /** Called once the new twin is built and before it replaces the old one. For tests. */
  beforeReplace?: () => void;
}): ImportReport {
  if (!input.ownerNames.some((name) => name.trim())) throw new Error("Name the owner as the transcripts spell it, or nobody's words can be told apart");
  if (!fs.existsSync(input.source)) throw new Error(`${input.source} does not exist`);
  // One lock for the folder (ap-10): never under a restore, an upgrade, a backup or the switch.
  return withLock(input.home, "import", () => build(input));
}

function build(input: Parameters<typeof importGigradar>[0]): ImportReport {
  const file = twinDbPath(input.home);
  if (fs.existsSync(file)) {
    const current = new DatabaseSync(file, { readOnly: true });
    try {
      assertReplaceable(current, file);
    } finally {
      current.close();
    }
  }
  const building = `${file}.new`;
  fs.rmSync(building, { force: true });
  const source = new DatabaseSync(input.source, { readOnly: true });
  let twin: DatabaseSync | null = null;
  try {
    source.exec("BEGIN");
    for (const table of ["career_nodes", "career_evidence", "episodes"]) if (!createSql(source, table)) throw new Error(`${input.source} has no ${table} table; is it a GigRadar database?`);
    twin = createTwin(building, "mirror");
    twin.exec("BEGIN; PRAGMA defer_foreign_keys = ON;");
    const tables: Record<string, number> = {};
    for (const table of GRAPH_TABLES) if (createSql(source, table)) tables[table] = copyTable(source, twin, table);
    for (const table of CARRIED_TABLES) {
      const sql = createSql(source, table);
      if (!sql) continue;
      // An empty twin has its own copy of some of these; the source's definition wins, new columns and all.
      twin.exec(`DROP TABLE IF EXISTS ${quote(table)}`);
      twin.exec(sql);
      tables[table] = copyTable(source, twin, table);
    }
    const spoken = indexRecordings(twin, input.ownerNames);
    const heldEvidence = holdEvidence(twin);
    indexFacts(twin);
    setMeta(twin, "imported_at", input.now ?? new Date().toISOString());
    setMeta(twin, "owner_names", JSON.stringify(input.ownerNames));
    twin.exec("COMMIT");
    twin.close();
    twin = null;
    input.beforeReplace?.();
    replace(building, file);
    return { file, tables, ...spoken, heldEvidence };
  } catch (error) {
    twin?.close();
    fs.rmSync(building, { force: true });
    throw error;
  } finally {
    source.close();
  }
}
