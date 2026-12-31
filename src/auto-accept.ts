// Automatic acceptance, kept apart from the owner's yes (story rt-27).
// "Nothing becomes true without the owner's yes" stays: an automatic acceptance
// puts a suggestion to use, marked as automatic, and never writes owner_yes,
// owner_confirmed, or confirmation_state = 'owner_confirmed'.
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { acceptAutoCareerLineIn, type AutoLineCandidate, careerLinesForAuto, distinctSources } from "./career-cards.ts";
import { careerNodeKey, type CareerNodeKind } from "./graph/index.ts";
import { getMeta, openTwin, setMeta } from "./home.ts";
import { sourceHeld } from "./recording-hold.ts";
import { DecisionError, sayYesIn, takeBackIn, write } from "./record.ts";

export const AUTO_LEVELS = ["careful", "wide"] as const;
export type AutoLevel = (typeof AUTO_LEVELS)[number];
export const AUTO_RULE_VERSION = "1";

export const AUTO_RATINGS = ["right", "wrong", "not_sure"] as const;
export type AutoRating = (typeof AUTO_RATINGS)[number];

export const AUTO_REASONS = ["wrong_date", "wrong_employer", "not_me", "doubled", "says_too_much", "other"] as const;
export type AutoReason = (typeof AUTO_REASONS)[number];

export { distinctSources };

export interface AutoSettings {
  enabled: boolean;
  level: AutoLevel;
  ruleVersion: string;
}

export interface AutoExample {
  key: string;
  kind: string;
  name: string;
  employer: string;
  sources: number;
  from: string | null;
  to: string | null;
}

export interface AutoLookResult {
  enabled: boolean;
  level: AutoLevel;
  ruleVersion: string;
  counts: {
    eligible: number;
    conflicts: number;
    oneSource: number;
    excluded: number;
    total: number;
  };
  examples: AutoExample[];
}

export interface AutoRoundResult {
  roundId: number;
  level: AutoLevel;
  ruleVersion: string;
  accepted: number;
  skipped: number;
  stopped: boolean;
}

export interface AutoUndoKept {
  id: number;
  lineKey: string;
  name: string;
  nodeId: number;
  reason: string;
}

export interface AutoUndoResult {
  undone: number[];
  kept: AutoUndoKept[];
}

export interface AutoLesson {
  id: number;
  autoAcceptId: number;
  lineKey: string;
  lineKind: string;
  lineName: string;
  employer: string | null;
  sourcesCount: number;
  level: AutoLevel;
  ruleVersion: string;
  rating: AutoRating;
  reason: AutoReason | null;
  ratedAt: string;
  updatedAt: string;
}

export interface AutoTally {
  level: AutoLevel;
  ruleVersion: string;
  rated: number;
  right: number;
  wrong: number;
  notSure: number;
  accuracy: number;
  warn: boolean;
  suggestion: AutoLevel | null;
}

export interface AutoLessonsResult {
  lessons: AutoLesson[];
  tally: AutoTally[];
  file: string | null;
}

const hasTable = (db: DatabaseSync, table: string): boolean =>
  !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);

/** Active in-process rounds per resolved twin home, preventing two rounds at once. */
const runningHomes = new Set<string>();

/** Current automatic acceptance settings. Default: on, level careful, on every twin. */
export function autoSettings(db: DatabaseSync): AutoSettings {
  const rawEnabled = getMeta(db, "auto_enabled");
  const rawLevel = getMeta(db, "auto_level");
  const enabled = rawEnabled === null ? true : rawEnabled === "1";
  const level: AutoLevel = rawLevel === "wide" ? "wide" : "careful";
  return { enabled, level, ruleVersion: AUTO_RULE_VERSION };
}

/** Update automatic acceptance settings (on/off and/or level). */
export function setAuto(home: string, input: { enabled?: boolean; level?: AutoLevel }): AutoSettings {
  if (input.level !== undefined && !(AUTO_LEVELS as readonly string[]).includes(input.level)) {
    throw new DecisionError("decided", `Unknown level "${String(input.level)}". Use careful or wide`);
  }
  return write(home, (db) => {
    if (input.enabled !== undefined) setMeta(db, "auto_enabled", input.enabled ? "1" : "0");
    if (input.level !== undefined) setMeta(db, "auto_level", input.level);
    return autoSettings(db);
  });
}

function passageNamesEmployerAndThing(line: AutoLineCandidate): boolean {
  const emp = line.employer.trim().toLowerCase();
  const thing = line.name.trim().toLowerCase();
  if (!emp || !thing) return false;
  return line.passages.some((p) => {
    const lower = p.toLowerCase();
    return lower.includes(emp) && lower.includes(thing);
  });
}

type LineClass = "eligible" | "conflict" | "one_source" | "excluded";

function withdrawnFactKeys(db: DatabaseSync): Set<string> {
  const rows = db.prepare("SELECT kind, name FROM career_nodes WHERE invalidated_at IS NOT NULL").all() as Array<{ kind: CareerNodeKind; name: string }>;
  return new Set(rows.map((r) => `${r.kind}|${careerNodeKey(r.kind, r.name)}`));
}

function ratedWrongLineKeys(db: DatabaseSync): Set<string> {
  if (!hasTable(db, "auto_ratings")) return new Set();
  const rows = db.prepare("SELECT line_key FROM auto_ratings WHERE rating = 'wrong'").all() as Array<{ line_key: string }>;
  return new Set(rows.map((r) => r.line_key));
}

function classifyCandidate(
  db: DatabaseSync,
  line: AutoLineCandidate,
  level: AutoLevel,
  withdrawn: ReadonlySet<string>,
  ratedWrong: ReadonlySet<string>,
): LineClass {
  // Conflicts always reach the owner.
  if (line.against || line.unplaced || line.from.length > 1 || line.to.length > 1) return "conflict";

  // Hard exclusions at every level.
  if (!line.employer.trim()) return "excluded";
  if (line.fact?.confirmed) return "excluded";
  if (line.suggestionDos.some((d) => d !== "fact" && d !== "evidence")) return "excluded";
  if (withdrawn.has(`${line.kind}|${careerNodeKey(line.kind, line.name)}`)) return "excluded";
  if (ratedWrong.has(line.key)) return "excluded";
  if (line.rawSources.some((src) => sourceHeld(db, src) !== null)) return "excluded";

  if (line.sources >= 2) return "eligible";
  if (line.sources === 1) {
    if (level === "wide" && passageNamesEmployerAndThing(line)) return "eligible";
    return "one_source";
  }
  return "excluded";
}

/** Preview what automatic acceptance would do at `level`, storing nothing. */
export function lookAuto(db: DatabaseSync, level?: AutoLevel): AutoLookResult {
  const settings = autoSettings(db);
  const chosenLevel = level ?? settings.level;
  if (!(AUTO_LEVELS as readonly string[]).includes(chosenLevel)) {
    throw new DecisionError("decided", `Unknown level "${String(chosenLevel)}". Use careful or wide`);
  }
  const candidates = careerLinesForAuto(db);
  const withdrawn = withdrawnFactKeys(db);
  const ratedWrong = ratedWrongLineKeys(db);

  let eligible = 0;
  let conflicts = 0;
  let oneSource = 0;
  let excluded = 0;
  const examples: AutoExample[] = [];

  for (const line of candidates) {
    const cls = classifyCandidate(db, line, chosenLevel, withdrawn, ratedWrong);
    if (cls === "eligible") {
      eligible++;
      if (examples.length < 10) {
        examples.push({
          key: line.key,
          kind: line.kind,
          name: line.name,
          employer: line.employer,
          sources: line.sources,
          from: line.from[0]?.at ?? null,
          to: line.to[0]?.at ?? null,
        });
      }
    } else if (cls === "conflict") {
      conflicts++;
    } else if (cls === "one_source") {
      oneSource++;
    } else {
      excluded++;
    }
  }

  return {
    enabled: settings.enabled,
    level: chosenLevel,
    ruleVersion: AUTO_RULE_VERSION,
    counts: { eligible, conflicts, oneSource, excluded, total: candidates.length },
    examples,
  };
}

/**
 * Run one automatic acceptance round, accepting eligible lines one by one in separate transactions.
 * Can be stopped mid-round via `stop` or `signal`, and guards against concurrent rounds.
 */
export function runAuto(
  home: string,
  opts: { level?: AutoLevel; now?: string; stop?: () => boolean; signal?: AbortSignal; limit?: number } = {},
): AutoRoundResult {
  const resolved = path.resolve(home);
  if (runningHomes.has(resolved)) {
    throw new DecisionError("decided", "An automatic acceptance round is already running");
  }
  runningHomes.add(resolved);
  try {
    const now = opts.now ?? new Date().toISOString();
    // Start the round and collect eligible lines.
    const { roundId, level, eligible } = write(home, (db) => {
      const settings = autoSettings(db);
      if (!settings.enabled) {
        throw new DecisionError("decided", "Automatic acceptance is turned off");
      }
      const running = db.prepare("SELECT id FROM auto_rounds WHERE status = 'running' LIMIT 1").get() as { id: number } | undefined;
      if (running) {
        throw new DecisionError("decided", `Automatic acceptance round ${running.id} is already running`);
      }
      const chosenLevel = opts.level ?? settings.level;
      if (!(AUTO_LEVELS as readonly string[]).includes(chosenLevel)) {
        throw new DecisionError("decided", `Unknown level "${String(chosenLevel)}". Use careful or wide`);
      }
      const candidates = careerLinesForAuto(db);
      const withdrawn = withdrawnFactKeys(db);
      const ratedWrong = ratedWrongLineKeys(db);
      const elig = candidates.filter((line) => classifyCandidate(db, line, chosenLevel, withdrawn, ratedWrong) === "eligible");

      const info = db
        .prepare("INSERT INTO auto_rounds (started_at, level, rule_version, accepted_count, status) VALUES (?, ?, ?, 0, 'running')")
        .run(now, chosenLevel, AUTO_RULE_VERSION);
      return { roundId: Number(info.lastInsertRowid), level: chosenLevel, eligible: elig };
    });

    let accepted = 0;
    let skipped = 0;
    let stopped = false;

    for (const line of eligible) {
      if (opts.signal?.aborted || opts.stop?.() || (opts.limit !== undefined && accepted >= opts.limit)) {
        stopped = true;
        break;
      }
      const didAccept = write(home, (db) => {
        // Re-check held recordings for every line right before accepting.
        if (line.rawSources.some((src) => sourceHeld(db, src) !== null)) return false;
        const result = acceptAutoCareerLineIn(db, line.key, now);
        if (!result) return false;
        db.prepare(
          `INSERT INTO auto_accepts (
            round_id, line_key, line_kind, line_name, employer, node_id,
            suggestion_ids, take_back_ids, sources_count, level, rule_version, accepted_at, state
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
        ).run(
          roundId,
          line.key,
          line.kind,
          line.name,
          line.employer || null,
          result.fact,
          JSON.stringify(line.ids),
          JSON.stringify(result.takeBack),
          line.sources,
          level,
          AUTO_RULE_VERSION,
          now,
        );
        db.prepare("UPDATE auto_rounds SET accepted_count = accepted_count + 1 WHERE id = ?").run(roundId);
        return true;
      });
      if (didAccept) accepted++;
      else skipped++;
    }

    const finishedAt = opts.now ?? new Date().toISOString();
    write(home, (db) => {
      db.prepare("UPDATE auto_rounds SET status = ?, finished_at = ? WHERE id = ?").run(stopped ? "stopped" : "done", finishedAt, roundId);
    });

    return { roundId, level, ruleVersion: AUTO_RULE_VERSION, accepted, skipped, stopped };
  } finally {
    runningHomes.delete(resolved);
  }
}

interface AutoAcceptRow {
  id: number;
  round_id: number;
  line_key: string;
  line_kind: string;
  line_name: string;
  employer: string | null;
  node_id: number;
  suggestion_ids: string;
  take_back_ids: string;
  sources_count: number;
  level: AutoLevel;
  rule_version: string;
  accepted_at: string;
  state: "active" | "undone" | "owner_yes" | "owner_no";
}

function ownerTouchedReason(db: DatabaseSync, row: AutoAcceptRow): string | null {
  const node = db
    .prepare("SELECT id, confirmation_state, updated_at FROM career_nodes WHERE id = ?")
    .get(row.node_id) as { id: number; confirmation_state: string; updated_at: string } | undefined;
  if (!node) return null;
  if (node.confirmation_state === "owner_confirmed") return "confirmed by the owner";
  const yes = db.prepare("SELECT 1 FROM owner_yes WHERE node_id = ?").get(row.node_id);
  if (yes) return "confirmed by the owner";
  if (node.updated_at > row.accepted_at) return "edited by the owner";
  const takeBackIds = JSON.parse(row.take_back_ids) as number[];
  if (takeBackIds.length) {
    const placeholders = takeBackIds.map(() => "?").join(", ");
    const maxSeq = db
      .prepare(`SELECT COALESCE(MAX(json_extract(undo, '$.seq')), 0) AS seq FROM suggestions WHERE id IN (${placeholders})`)
      .get(...takeBackIds) as { seq: number };
    const later = db
      .prepare(
        `SELECT id FROM suggestions WHERE state = 'yes' AND accepted_by = 'owner' AND json_extract(undo, '$.nodeId') = ? AND json_extract(undo, '$.seq') > ? LIMIT 1`,
      )
      .get(row.node_id, maxSeq.seq) as { id: number } | undefined;
    if (later) return "built on by a later owner yes";
  }
  return null;
}

/**
 * Undo one automatic acceptance line, one round, or all automatic acceptances.
 * Uses `takeBackIn` so every table is restored as before. What the owner has since
 * confirmed, edited, or built on stays and is named in `kept`.
 */
export function undoAuto(home: string, target: { line: number } | { round: number } | { all: true }): AutoUndoResult {
  const undone: number[] = [];
  const kept: AutoUndoKept[] = [];
  const touchedRounds = new Set<number>();

  write(home, (db) => {
    let rows: AutoAcceptRow[];
    if ("line" in target) {
      rows = db.prepare("SELECT * FROM auto_accepts WHERE id = ? AND state = 'active' ORDER BY id DESC").all(target.line) as unknown as AutoAcceptRow[];
    } else if ("round" in target) {
      rows = db.prepare("SELECT * FROM auto_accepts WHERE round_id = ? AND state = 'active' ORDER BY id DESC").all(target.round) as unknown as AutoAcceptRow[];
    } else {
      rows = db.prepare("SELECT * FROM auto_accepts WHERE state = 'active' ORDER BY id DESC").all() as unknown as AutoAcceptRow[];
    }

    for (const row of rows) {
      touchedRounds.add(row.round_id);
      const reason = ownerTouchedReason(db, row);
      if (reason) {
        kept.push({ id: row.id, lineKey: row.line_key, name: row.line_name, nodeId: row.node_id, reason });
        continue;
      }
      const takeBackIds = JSON.parse(row.take_back_ids) as number[];
      for (const tid of takeBackIds) {
        const s = db.prepare("SELECT state, undo FROM suggestions WHERE id = ?").get(tid) as { state: string; undo: string | null } | undefined;
        if (s?.state === "yes" && s.undo) takeBackIn(db, tid);
      }
      db.prepare("UPDATE auto_accepts SET state = 'undone' WHERE id = ?").run(row.id);
      undone.push(row.id);
    }

    for (const roundId of touchedRounds) {
      const remaining = db
        .prepare("SELECT COUNT(*) AS n FROM auto_accepts WHERE round_id = ? AND state = 'active'")
        .get(roundId) as { n: number };
      if (remaining.n === 0) {
        db.prepare("UPDATE auto_rounds SET status = 'undone' WHERE id = ?").run(roundId);
      }
    }
  });

  return { undone, kept };
}

/**
 * Rate an automatic acceptance: right, wrong, or not_sure, with an optional reason.
 * - right: promotes to owner-accepted while keeping accepted_by = 'auto' in the log.
 * - wrong: takes it out and marks suggestions as 'no' so it does not come back.
 * - not_sure: changes nothing on the fact or suggestions.
 * Ratings can be changed and outlive undo and new rounds.
 */
export function rateAuto(
  home: string,
  input: { id: number; rating: AutoRating; reason?: AutoReason | null },
  opts: { now?: string } = {},
): AutoLesson {
  if (!(AUTO_RATINGS as readonly string[]).includes(input.rating)) {
    throw new DecisionError("decided", `Unknown rating "${String(input.rating)}". Use right, wrong, or not_sure`);
  }
  if (input.reason !== undefined && input.reason !== null && !(AUTO_REASONS as readonly string[]).includes(input.reason)) {
    throw new DecisionError("decided", `Unknown reason "${String(input.reason)}"`);
  }
  const now = opts.now ?? new Date().toISOString();

  return write(home, (db) => {
    const row = db.prepare("SELECT * FROM auto_accepts WHERE id = ?").get(input.id) as AutoAcceptRow | undefined;
    if (!row) throw new DecisionError("not_found", `No automatic acceptance ${input.id}`);

    const suggestionIds = JSON.parse(row.suggestion_ids) as number[];
    const takeBackIds = JSON.parse(row.take_back_ids) as number[];

    if (input.rating === "right") {
      const node = db
        .prepare("SELECT id, confirmation_state, invalidated_at FROM career_nodes WHERE id = ?")
        .get(row.node_id) as { id: number; confirmation_state: string; invalidated_at: string | null } | undefined;
      if (node && !node.invalidated_at && node.confirmation_state !== "owner_confirmed") {
        sayYesIn(db, row.node_id, now);
      }
      db.prepare("UPDATE auto_accepts SET state = 'owner_yes' WHERE id = ?").run(row.id);
    } else if (input.rating === "wrong") {
      if (row.state === "active") {
        for (const tid of takeBackIds) {
          const s = db.prepare("SELECT state, undo FROM suggestions WHERE id = ?").get(tid) as { state: string; undo: string | null } | undefined;
          if (s?.state === "yes" && s.undo) takeBackIn(db, tid);
        }
      } else if (row.state === "owner_yes") {
        const node = db.prepare("SELECT id FROM career_nodes WHERE id = ?").get(row.node_id) as { id: number } | undefined;
        if (node) {
          db.prepare("UPDATE career_nodes SET invalidated_at = ?, updated_at = ? WHERE id = ?").run(now, now, row.node_id);
          db.prepare("DELETE FROM owner_yes WHERE node_id = ?").run(row.node_id);
        }
      }
      for (const sid of suggestionIds) {
        db.prepare("UPDATE suggestions SET state = 'no', decided_at = ?, undo = NULL WHERE id = ?").run(now, sid);
      }
      db.prepare("UPDATE auto_accepts SET state = 'owner_no' WHERE id = ?").run(row.id);
    }

    const existing = db.prepare("SELECT id, rated_at FROM auto_ratings WHERE auto_accept_id = ?").get(row.id) as { id: number; rated_at: string } | undefined;
    if (existing) {
      db.prepare("UPDATE auto_ratings SET rating = ?, reason = ?, updated_at = ? WHERE id = ?").run(input.rating, input.reason ?? null, now, existing.id);
    } else {
      db.prepare(
        `INSERT INTO auto_ratings (
          auto_accept_id, line_key, line_kind, line_name, employer, sources_count,
          level, rule_version, rating, reason, rated_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        row.id,
        row.line_key,
        row.line_kind,
        row.line_name,
        row.employer,
        row.sources_count,
        row.level,
        row.rule_version,
        input.rating,
        input.reason ?? null,
        now,
        now,
      );
    }

    const saved = db.prepare("SELECT * FROM auto_ratings WHERE auto_accept_id = ?").get(row.id) as {
      id: number;
      auto_accept_id: number;
      line_key: string;
      line_kind: string;
      line_name: string;
      employer: string | null;
      sources_count: number;
      level: AutoLevel;
      rule_version: string;
      rating: AutoRating;
      reason: AutoReason | null;
      rated_at: string;
      updated_at: string;
    };
    return {
      id: saved.id,
      autoAcceptId: saved.auto_accept_id,
      lineKey: saved.line_key,
      lineKind: saved.line_kind,
      lineName: saved.line_name,
      employer: saved.employer,
      sourcesCount: saved.sources_count,
      level: saved.level,
      ruleVersion: saved.rule_version,
      rating: saved.rating,
      reason: saved.reason,
      ratedAt: saved.rated_at,
      updatedAt: saved.updated_at,
    };
  });
}

function isLessonHeldOrForgotten(db: DatabaseSync, autoAcceptId: number): boolean {
  const row = db.prepare("SELECT suggestion_ids FROM auto_accepts WHERE id = ?").get(autoAcceptId) as { suggestion_ids: string } | undefined;
  if (!row) return true;
  const sids = JSON.parse(row.suggestion_ids) as number[];
  for (const sid of sids) {
    const s = db.prepare("SELECT from_source, undo FROM suggestions WHERE id = ?").get(sid) as { from_source: string; undo: string | null } | undefined;
    if (!s) continue;
    if (s.undo) {
      try {
        if ((JSON.parse(s.undo) as { forgotten?: boolean }).forgotten) return true;
      } catch {
        // ignore
      }
    }
    if (sourceHeld(db, s.from_source) !== null) return true;
  }
  return false;
}

/** Compute tallies per (level, rule_version). A level with >= 20 ratings and < 90% right suggests careful. */
export function computeTally(lessons: readonly AutoLesson[]): AutoTally[] {
  const groups = new Map<string, { level: AutoLevel; ruleVersion: string; right: number; wrong: number; notSure: number }>();
  for (const l of lessons) {
    const key = `${l.level}|${l.ruleVersion}`;
    const g = groups.get(key) ?? { level: l.level, ruleVersion: l.ruleVersion, right: 0, wrong: 0, notSure: 0 };
    if (l.rating === "right") g.right++;
    else if (l.rating === "wrong") g.wrong++;
    else g.notSure++;
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => {
    const rated = g.right + g.wrong + g.notSure;
    const accuracy = rated > 0 ? g.right / rated : 1;
    const warn = rated >= 20 && accuracy < 0.9;
    return {
      level: g.level,
      ruleVersion: g.ruleVersion,
      rated,
      right: g.right,
      wrong: g.wrong,
      notSure: g.notSure,
      accuracy,
      warn,
      suggestion: warn ? "careful" : null,
    };
  });
}

/**
 * Private lessons for training the judge, plus tallies per level and rule version.
 * Excludes held and forgotten material; never goes into voice training.
 */
export function autoLessons(home: string, opts: { writeFile?: boolean } = {}): AutoLessonsResult {
  const db = openTwin(home);
  try {
    const lessons = readLessons(db);
    const tally = computeTally(lessons);
    let file: string | null = null;
    if (opts.writeFile !== false) {
      file = path.join(home, "auto-lessons.jsonl");
      const content = lessons.map((l) => JSON.stringify(l)).join("\n") + (lessons.length ? "\n" : "");
      fs.writeFileSync(file, content, { mode: 0o600 });
    }
    return { lessons, tally, file };
  } finally {
    db.close();
  }
}

export function readLessons(db: DatabaseSync): AutoLesson[] {
  if (!hasTable(db, "auto_ratings")) return [];
  const rows = db.prepare("SELECT * FROM auto_ratings ORDER BY id ASC").all() as Array<{
    id: number;
    auto_accept_id: number;
    line_key: string;
    line_kind: string;
    line_name: string;
    employer: string | null;
    sources_count: number;
    level: AutoLevel;
    rule_version: string;
    rating: AutoRating;
    reason: AutoReason | null;
    rated_at: string;
    updated_at: string;
  }>;
  const lessons: AutoLesson[] = [];
  for (const r of rows) {
    if (isLessonHeldOrForgotten(db, r.auto_accept_id)) continue;
    lessons.push({
      id: r.id,
      autoAcceptId: r.auto_accept_id,
      lineKey: r.line_key,
      lineKind: r.line_kind,
      lineName: r.line_name,
      employer: r.employer,
      sourcesCount: r.sources_count,
      level: r.level,
      ruleVersion: r.rule_version,
      rating: r.rating,
      reason: r.reason,
      ratedAt: r.rated_at,
      updatedAt: r.updated_at,
    });
  }
  return lessons;
}

/** Overview for GET /api/auto. */
export function autoOverview(db: DatabaseSync) {
  const settings = autoSettings(db);
  const rounds = hasTable(db, "auto_rounds")
    ? (db.prepare("SELECT id, started_at AS startedAt, finished_at AS finishedAt, level, rule_version AS ruleVersion, accepted_count AS acceptedCount, status FROM auto_rounds ORDER BY id DESC LIMIT 20").all() as Array<Record<string, unknown>>)
    : [];
  const active = hasTable(db, "auto_accepts")
    ? (db.prepare("SELECT id, round_id AS roundId, line_key AS lineKey, line_kind AS lineKind, line_name AS lineName, employer, node_id AS nodeId, sources_count AS sourcesCount, level, rule_version AS ruleVersion, accepted_at AS acceptedAt, state FROM auto_accepts WHERE state = 'active' ORDER BY id DESC LIMIT 100").all() as Array<Record<string, unknown>>)
    : [];
  const lessons = readLessons(db);
  const tally = computeTally(lessons);
  return { ...settings, rounds, active, tally };
}

/** Whether a fact node is currently accepted automatically (and not confirmed by the owner). */
export function isAutoAcceptedNode(db: DatabaseSync, nodeId: number): boolean {
  if (!hasTable(db, "auto_accepts")) return false;
  return !!db.prepare("SELECT 1 FROM auto_accepts WHERE node_id = ? AND state = 'active' LIMIT 1").get(nodeId);
}
