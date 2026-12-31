// The switch (story so-15): the twin stops mirroring GigRadar and owns its
// records. It happens only when the owner calls Sosia solid, after two weeks
// in which GigRadar asked Sosia and no difference that mattered turned up,
// and only when every copied table and every link matches. For two weeks
// after, the way back names everything written since, and keeps it.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { BUSY_WAIT_MS, busyAsBusyError, getMeta, openTwin, setMeta, twinDbPath, type TwinMode } from "./home.ts";
import { readForSwitch, type TableMatch } from "./import-gigradar.ts";
import { makeVerifiedBackupLocked } from "./automatic-backup.ts";
import { withLock, withLockAsync } from "./lock.ts";
import { open } from "./twin.ts";

export const WAY_BACK_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;
const QUIET = WAY_BACK_DAYS * DAY;

const stamp = (now: Date): string => now.toISOString().replace(/\.\d+Z$/, "Z").replace(/[:]/g, "-");
const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const hasTable = (db: DatabaseSync, table: string): boolean => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !== undefined;
const columnsOf = (db: DatabaseSync, table: string): string[] => (db.prepare(`PRAGMA table_info(${quote(table)})`).all() as Array<{ name: string }>).map((c) => c.name);

export interface SwitchCheck {
  ready: boolean;
  /** Each reason the switch would not happen, in words. Empty when ready. */
  stops: string[];
  tables: Record<string, TableMatch>;
  quiet: { answeredAsks: number; mattering: number; notMattering: number };
  links: { checked: number; broken: string[] };
}

export interface SwitchState {
  mode: TwinMode;
  switchedAt: string | null;
  wayBackUntil: string | null;
  /** True while the way back is open. */
  wayBack: boolean;
}

/** Every link inside the twin, and every link GigRadar holds to it, that does not lead anywhere. */
function brokenLinks(db: DatabaseSync, held: ReadonlyArray<string | null>): { checked: number; broken: string[] } {
  let checked = 0;
  const broken: string[] = [];
  const exists = (table: string, id: unknown): boolean => db.prepare(`SELECT 1 FROM ${quote(table)} WHERE id = ?`).get(id as number) !== undefined;
  const pointing = (table: string, col: string, to: string, name: (row: Record<string, unknown>) => string, nullable = false): void => {
    if (!hasTable(db, table) || !hasTable(db, to) || !columnsOf(db, table).includes(col)) return;
    for (const row of db.prepare(`SELECT rowid AS rid, * FROM ${quote(table)}`).all() as Array<Record<string, unknown>>) {
      if (row[col] === null && nullable) continue;
      checked += 1;
      if (!exists(to, row[col])) broken.push(`${name(row)} → ${to} ${String(row[col])}`);
    }
  };
  if (hasTable(db, "career_evidence")) {
    const kinds: Record<string, string> = { node: "career_nodes", edge: "career_edges", version: "career_skill_versions" };
    for (const row of db.prepare("SELECT id, target FROM career_evidence").all() as Array<{ id: number; target: string }>) {
      checked += 1;
      const [kind, id] = row.target.split(":");
      const table = kind === undefined ? undefined : kinds[kind];
      if (!table || !hasTable(db, table) || !exists(table, Number(id))) broken.push(`sosia:evidence/${row.id} → ${row.target}`);
    }
  }
  pointing("career_edges", "from_id", "career_nodes", (r) => `career_edges ${String(r.id)}`);
  pointing("career_edges", "to_id", "career_nodes", (r) => `career_edges ${String(r.id)}`);
  pointing("career_edges", "supersedes_id", "career_edges", (r) => `career_edges ${String(r.id)}`, true);
  pointing("career_nodes", "supersedes_id", "career_nodes", (r) => `sosia:fact/${String(r.id)}`, true);
  pointing("career_skill_versions", "skill_id", "career_nodes", (r) => `career_skill_versions ${String(r.id)}`);
  pointing("career_facets", "node_id", "career_nodes", (r) => `career_facets ${String(r.rid)}`);
  pointing("owner_yes", "node_id", "career_nodes", (r) => `owner_yes ${String(r.node_id)}`);
  pointing("passages", "recording_id", "episodes", (r) => `passages ${String(r.id)}`);
  pointing("held_recordings", "recording_id", "episodes", (r) => `held_recordings ${String(r.recording_id)}`);
  pointing("held_evidence", "evidence_id", "career_evidence", (r) => `held_evidence ${String(r.evidence_id)}`);
  pointing("evidence_set_aside", "evidence_id", "career_evidence", (r) => `evidence_set_aside ${String(r.evidence_id)}`);
  const opens = (link: string): boolean => {
    checked += 1;
    try {
      return open(db, link) !== null;
    } catch {
      return false;
    }
  };
  if (hasTable(db, "find_index")) for (const { link } of db.prepare("SELECT DISTINCT link FROM find_index").all() as Array<{ link: string }>) if (!opens(link)) broken.push(link);
  for (const link of new Set(held)) if (link !== null && !opens(link)) broken.push(link);
  return { checked, broken };
}

function check(home: string, source: string, now: Date): SwitchCheck {
  const db = openTwin(home);
  try {
    const read = readForSwitch(source, db);
    const stops: string[] = [];
    for (const [table, match] of Object.entries(read.tables)) {
      if (match.gigradar !== match.twin) stops.push(`${table}: GigRadar has ${match.gigradar} rows, the twin ${match.twin}; import again first`);
      else if (!match.same) stops.push(`${table}: the same count, but rows differ; import again first`);
    }
    const since = now.getTime() - QUIET;
    const answered = (read.asks ?? []).filter((ask) => ask.answered > 0);
    if (read.asks === null || read.asks.length === 0) stops.push("GigRadar never asked Sosia for facts, so there are no two quiet weeks to show");
    else if (!answered.some((ask) => Date.parse(ask.askedAt) <= since)) stops.push("Sosia has answered GigRadar for less than two weeks");
    if (read.asks !== null && read.asks.length > 0 && !answered.some((ask) => Date.parse(ask.askedAt) > since)) stops.push("GigRadar has not asked Sosia in the last two weeks");
    const recent = (read.differences ?? []).filter((d) => Date.parse(d.askedAt) > since);
    const mattering = recent.filter((d) => d.matters).length;
    if (read.differences === null) stops.push("GigRadar keeps no log of differences with Sosia");
    else if (mattering > 0) stops.push(`${mattering} difference that matters in the last two weeks`);
    // so-24: a carried session must become an interview recording and a proposal a suggestion; until the interview runs in Sosia, there is nowhere for them to go.
    const { sessions, proposals } = read.interviews;
    if (sessions > 0 || proposals > 0) stops.push(`GigRadar holds ${sessions} interview session(s) and ${proposals} interview proposal(s); they move only once the interview runs in Sosia (so-24)`);
    const links = brokenLinks(db, (read.differences ?? []).map((d) => d.link));
    if (links.broken.length) stops.push(`links that do not open: ${links.broken.join(", ")}`);
    return {
      ready: stops.length === 0,
      stops,
      tables: read.tables,
      quiet: { answeredAsks: answered.length, mattering, notMattering: recent.length - mattering },
      links,
    };
  } finally {
    db.close();
  }
}

/** Compares GigRadar's records with the twin's and reads the two quiet weeks. Changes nothing. */
export function switchCheck(input: { home: string; source: string; now?: Date }): SwitchCheck {
  return check(input.home, input.source, input.now ?? new Date());
}

export function switchState(home: string, now = new Date()): SwitchState {
  const db = openTwin(home);
  try {
    const mode = (getMeta(db, "mode") ?? "mirror") as TwinMode;
    const switchedAt = getMeta(db, "switched_at");
    const wayBackUntil = getMeta(db, "way_back_until");
    return { mode, switchedAt, wayBackUntil, wayBack: mode === "own" && wayBackUntil !== null && now.getTime() <= Date.parse(wayBackUntil) };
  } finally {
    db.close();
  }
}

/**
 * The switch. Refuses without the owner's word, and unless the check passes.
 * A copy of the mirror is kept first; the way back starts from it.
 */
export async function switchOver(input: { home: string; source: string; solid: boolean; now?: Date }): Promise<{ snapshot: string; wayBackUntil: string }> {
  if (!input.solid) throw new Error("The switch happens only when the owner calls Sosia solid (sosia switch go --solid)");
  const now = input.now ?? new Date();
  return withLockAsync(input.home, "switch", async () => {
    const state = switchState(input.home, now);
    if (state.mode === "own") throw new Error(`This twin already owns its records${state.switchedAt ? ` (since ${state.switchedAt})` : ""}`);
    const found = check(input.home, input.source, now);
    if (!found.ready) throw new Error(`The switch did not happen:\n- ${found.stops.join("\n- ")}`);
    // Keep a complete, restore-tested mirror before changing its ownership.
    await makeVerifiedBackupLocked({ home: input.home, now });
    const file = twinDbPath(input.home);
    const snapshot = `${path.basename(file)}.before-switch-${stamp(now)}`;
    const wayBackUntil = new Date(now.getTime() + QUIET).toISOString();
    busyAsBusyError(input.home, () => {
      const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
      try {
        db.exec("BEGIN IMMEDIATE");
        if (getMeta(db, "mode") !== "mirror") throw new Error("This twin already owns its records");
        // No writer can come in while this transaction holds the file, so the copy is whole.
        fs.copyFileSync(file, path.join(input.home, snapshot), fs.constants.COPYFILE_EXCL);
        fs.chmodSync(path.join(input.home, snapshot), 0o600);
        setMeta(db, "mode", "own");
        setMeta(db, "switched_at", now.toISOString());
        setMeta(db, "way_back_until", wayBackUntil);
        setMeta(db, "switch_snapshot", snapshot);
        db.exec("COMMIT");
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK");
        fs.rmSync(path.join(input.home, snapshot), { force: true });
        throw error;
      } finally {
        db.close();
      }
    });
    return { snapshot, wayBackUntil };
  });
}

/** How one changed row is named: by its twin link where it has one. */
function nameRow(table: string, row: Record<string, unknown>): string {
  const n = (key: string) => String(row[key]);
  switch (table) {
    case "career_nodes":
      return `sosia:fact/${n("id")}`;
    case "career_skill_versions":
      return `sosia:fact/${n("skill_id")}`;
    case "career_facets":
    case "owner_yes":
      return `sosia:fact/${n("node_id")}`;
    case "career_evidence":
      return `sosia:evidence/${n("id")}`;
    case "held_evidence":
    case "evidence_set_aside":
      return `sosia:evidence/${n("evidence_id")}`;
    case "episodes":
      return `sosia:recording/${n("id")}`;
    case "held_recordings":
      return `sosia:recording/${n("recording_id")}`;
    case "passages":
      return `sosia:recording/${n("recording_id")}#turn=${n("seq")}`;
    case "documents":
      return typeof row.hash === "string" && row.hash.startsWith("commit:") ? `sosia:commit/${row.hash.slice("commit:".length)}` : `sosia:document/${n("id")}`;
    case "suggestions":
      return `sosia:suggestion/${n("id")}`;
    default:
      return `${table} row ${n("__rowid")}`;
  }
}

const RECORD_TABLES = "type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'find_index%' AND name <> 'twin_meta'";

/** Every row added, changed or removed in `now` since `before`, named. The search index and the twin's own settings follow from the rest. */
function writtenSince(before: DatabaseSync, now: DatabaseSync): string[] {
  const names = new Set<string>();
  const rows = (db: DatabaseSync, table: string): Map<string, { row: Record<string, unknown>; key: string }> => {
    const out = new Map<string, { row: Record<string, unknown>; key: string }>();
    if (!hasTable(db, table)) return out;
    for (const row of db.prepare(`SELECT rowid AS __rowid, * FROM ${quote(table)}`).all() as Array<Record<string, unknown>>) {
      out.set(String(row.__rowid), { row, key: JSON.stringify(row, (_k, v: unknown) => (typeof v === "bigint" ? `${v}n` : v instanceof Uint8Array ? Buffer.from(v).toString("base64") : v)) });
    }
    return out;
  };
  const tables = new Set<string>();
  for (const db of [before, now]) for (const { name } of db.prepare(`SELECT name FROM sqlite_master WHERE ${RECORD_TABLES} ORDER BY name`).all() as Array<{ name: string }>) tables.add(name);
  for (const table of [...tables].sort()) {
    const was = rows(before, table);
    const is = rows(now, table);
    for (const [id, row] of is) if (was.get(id)?.key !== row.key) names.add(nameRow(table, row.row));
    for (const [id, row] of was) if (!is.has(id)) names.add(`${nameRow(table, row.row)} (removed)`);
  }
  return [...names];
}

/**
 * The way back, for two weeks after the switch. Names everything written
 * since; with `yes` it keeps the twin as it is now next to it, puts the
 * mirror from before the switch back, and GigRadar owns the records again.
 */
export function switchBack(input: { home: string; yes?: boolean; now?: Date }): { done: boolean; writtenSince: string[]; keptAs?: string } {
  const now = input.now ?? new Date();
  const file = twinDbPath(input.home);
  const look = (): { snapshot: string; writtenSince: string[] } => {
    const state = switchState(input.home, now);
    if (state.mode !== "own" || state.switchedAt === null) throw new Error("This twin did not switch, so there is no way back to take");
    if (!state.wayBack) throw new Error(`The way back closed two weeks after the switch (${state.wayBackUntil ?? "no date kept"}); the twin keeps its records`);
    const db = openTwin(input.home);
    try {
      const name = getMeta(db, "switch_snapshot");
      const snapshot = name === null ? null : path.join(input.home, name);
      if (snapshot === null || !fs.existsSync(snapshot)) throw new Error(`The copy from before the switch (${name ?? "not named"}) is gone, so there is no way back`);
      const before = new DatabaseSync(snapshot, { readOnly: true });
      try {
        return { snapshot, writtenSince: writtenSince(before, db) };
      } finally {
        before.close();
      }
    } finally {
      db.close();
    }
  };
  if (!input.yes) return { done: false, writtenSince: look().writtenSince };
  return withLock(input.home, "switch", () => {
    const { snapshot, writtenSince: named } = look();
    const keptAs = `${path.basename(file)}.after-switch-${stamp(now)}`;
    const back = `${file}.new`;
    fs.rmSync(back, { force: true });
    busyAsBusyError(input.home, () => {
      const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
      try {
        db.exec("BEGIN IMMEDIATE");
        fs.copyFileSync(file, path.join(input.home, keptAs), fs.constants.COPYFILE_EXCL);
        fs.chmodSync(path.join(input.home, keptAs), 0o600);
        fs.copyFileSync(snapshot, back);
        const mirror = new DatabaseSync(back);
        try {
          setMeta(mirror, "mode", "mirror");
          setMeta(mirror, "went_back_at", now.toISOString());
          setMeta(mirror, "kept_after_switch", keptAs);
        } finally {
          mirror.close();
        }
        fs.chmodSync(back, 0o600);
        fs.renameSync(back, file);
        db.exec("ROLLBACK");
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK");
        fs.rmSync(back, { force: true });
        throw error;
      } finally {
        db.close();
      }
    });
    return { done: true, writtenSince: named, keptAs };
  });
}
