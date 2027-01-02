// The switch (story so-15): the twin stops mirroring GigRadar and owns its
// records. It happens only when the owner calls Sosia solid, after two weeks
// in which GigRadar asked Sosia and no difference that mattered turned up,
// and only when every copied table and every link matches. For two weeks
// after, the way back names everything written since, and keeps it.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { assertTwin, BUSY_WAIT_MS, busyAsBusyError, busyAsBusyErrorAsync, getMeta, openTwin, setMeta, twinDbPath, type TwinMode } from "./home.ts";
import { buildForSwitch, gigradarEverAsked, readForSwitch, type TableMatch } from "./import-gigradar.ts";
import { makeVerifiedBackupLocked } from "./backup.ts";
import { withLock, withLockAsync } from "./lock.ts";
import { COPYING, dropCutOffSwitch } from "./switch-leftovers.ts";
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
  return busyAsBusyError(input.home, () => check(input.home, input.source, input.now ?? new Date()));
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
    dropCutOffSwitch(input.home);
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
        keepWholeCopy(input.home, file, snapshot);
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

export type SwitchNowStage = "imported" | "checked" | "snapshot-created" | "snapshot" | "origins" | "downgraded" | "mode" | "committed" | "renamed" | "published" | `write:${number}`;

const ASKED_BEFORE = "GigRadar has asked Sosia before, so it must say itself that it keeps collecting (--gigradar); nothing was changed";
const EVIDENCE_WITHOUT_TARGET = /^sosia:evidence\/\d+ → (?:node|edge|version):\d+$/;

/** The explicitly early switch. All checks and publication share one folder lock. */
export async function switchNow(input: {
  home: string; source: string; solid: boolean; backup?: string;
  /** GigRadar's program folder, asked for its sign that it keeps collecting. */
  gigradar?: string;
  /**
   * For a GigRadar from before that sign: it has never asked Sosia anything, so it does not
   * learn of the switch and nothing in it stops. Its own log has to agree.
   */
  neverAsked?: boolean;
  now?: Date; stop?: (stage: SwitchNowStage) => void;
}): Promise<{snapshot: string; wayBackUntil: string; skipped: string; brokenBefore: string[]}> {
  if (!input.solid) throw new Error("The owner must call Sosia solid (sosia switch now --solid)");
  const now = input.now ?? new Date();
  if (!Number.isFinite(now.getTime())) throw new Error("The switch needs a valid time");
  return withLockAsync(input.home, "switch", () => busyAsBusyErrorAsync(input.home, async () => {
    const current = new DatabaseSync(twinDbPath(input.home), {readOnly: true, timeout: BUSY_WAIT_MS});
    let ownerNames: string[];
    let oldLinks: string[];
    let brokenInMirror: Set<string>;
    let brokenBefore: string[] = [];
    try {
      assertTwin(current, "The twin", {olderIsFine: true});
      if (getMeta(current, "mode") !== "mirror") throw new Error("This twin already owns its records or its mode is unknown");
      const names: unknown = JSON.parse(getMeta(current, "owner_names") ?? "null");
      if (!Array.isArray(names) || !names.length || !names.every(n => typeof n === "string" && n.trim())) throw new Error("The twin has no owner names for the final import");
      ownerNames = names as string[];
      if (current.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete") throw new Error("The twin needs DELETE journal mode before switching; nothing was changed");
      oldLinks = openingLinks(current);
      brokenInMirror = new Set(brokenLinks(current, []).broken.filter((one) => EVIDENCE_WITHOUT_TARGET.test(one)));
    } finally { current.close(); }
    if (input.gigradar !== undefined && !input.gigradar.trim() || (input.gigradar !== undefined) === (input.neverAsked === true)) throw new Error("Name either GigRadar's program or say it never asked Sosia; nothing was changed");
    if (input.neverAsked && gigradarEverAsked(input.source)) throw new Error(ASKED_BEFORE);
    if (input.gigradar !== undefined) try {
      const stdout = execFileSync(process.platform === "win32" ? "cmd.exe" : "npm", process.platform === "win32" ? ["/d", "/c", "npm", "run", "--silent", "sosia:capabilities"] : ["run", "--silent", "sosia:capabilities"], {
        cwd: input.gigradar, encoding: "utf8", timeout: 5000, maxBuffer: 4096, stdio: ["ignore", "pipe", "pipe"],
      });
      const lines = stdout.replace(/\r?\n$/, "").split(/\r?\n/);
      const sign: unknown = lines.length === 1 ? JSON.parse(lines[0]!) : null;
      if (!sign || typeof sign !== "object" || Object.keys(sign).sort().join(",") !== "keepsCollecting,version" || (sign as {keepsCollecting?:unknown}).keepsCollecting !== true || (sign as {version?:unknown}).version !== 1) throw new Error("unsupported sign");
    } catch { throw new Error("GigRadar gave no valid version 1 capability sign that it keeps collecting; nothing was changed"); }
    // Before the backup: it would take along a torn copy, and fail on it.
    dropCutOffSwitch(input.home);
    await makeVerifiedBackupLocked({home: input.home, to: input.backup, now});
    const snapshot = `twin.db.before-switch-${stamp(now)}-${randomBytes(4).toString("hex")}`;
    const snapshotFile = path.join(input.home, snapshot);
    const wayBackUntil = new Date(now.getTime() + QUIET).toISOString();
    let published = false;
    try {
      buildForSwitch({home: input.home, source: input.source, ownerNames, now: now.toISOString()}, (file, read) => {
        input.stop?.("imported");
        const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
        try {
          // Again on what is imported: it may have asked while the backup was made.
          if (input.neverAsked && read.everAsked) throw new Error(ASKED_BEFORE);
          if (read.interviews.openProposals) throw new Error("GigRadar still holds open interview proposals; finish them first");
          const links = brokenLinks(db, [...oldLinks, ...(read.differences ?? []).map(d => d.link)]);
          // What GigRadar itself left pointing at nothing (it removed the target, not the evidence) is
          // broken in the mirror too: it stays as it is and is named. Anything newly broken refuses.
          brokenBefore = links.broken.filter((one) => brokenInMirror.has(one));
          const newly = links.broken.filter((one) => !brokenInMirror.has(one));
          if (newly.length) throw new Error(`Links do not open: ${newly.join(", ")}`);
          if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" || db.prepare("PRAGMA foreign_key_check").all().length) throw new Error("The final import did not check whole");
          input.stop?.("checked");
          keepWholeCopy(input.home, file, snapshot, () => input.stop?.("snapshot-created"));
          input.stop?.("snapshot");
          db.exec("BEGIN IMMEDIATE");
          let writes = 0;
          const wrote = () => input.stop?.(`write:${++writes}`);
          const importedTables = [["career_nodes", "fact"], ["career_edges", "edge"], ["career_skill_versions", "version"], ["career_evidence", "evidence"], ["episodes", "recording"]] as const;
          for (const [table, kind] of importedTables) {
            const cols = columnsOf(db, table!);
            const mark = cols.includes("confirmation_state") ? "confirmation_state = 'owner_confirmed'" : cols.includes("owner_confirmed") ? "owner_confirmed = 1" : "0";
            db.exec(`INSERT INTO piece_origin (piece, program, said_yes) SELECT 'sosia:${kind}/' || id, 'gigradar', (${mark}) FROM ${quote(table!)}`);
            wrote();
          }
          input.stop?.("origins");
          for (const [table] of importedTables) {
            const cols = columnsOf(db, table);
            if (cols.includes("confirmation_state")) {
              db.exec(`UPDATE ${quote(table!)} SET confirmation_state = 'proposed' WHERE confirmation_state = 'owner_confirmed'`);
              wrote();
            }
            if (cols.includes("owner_confirmed")) {
              db.exec(`UPDATE ${quote(table!)} SET owner_confirmed = 0 WHERE owner_confirmed = 1`);
              wrote();
            }
          }
          input.stop?.("downgraded");
          setMeta(db, "mode", "own");
          wrote();
          setMeta(db, "switched_at", now.toISOString());
          wrote();
          setMeta(db, "way_back_until", wayBackUntil);
          wrote();
          setMeta(db, "switch_snapshot", snapshot);
          wrote();
          setMeta(db, "switch_skipped", "two quiet weeks");
          wrote();
          input.stop?.("mode");
          db.exec("COMMIT");
          input.stop?.("committed");
        } finally { if (db.isTransaction) db.exec("ROLLBACK"); db.close(); }
        syncFile(file);
      }, () => input.stop?.("renamed"));
      published = true;
      syncFolder(input.home);
      input.stop?.("published");
      return {snapshot, wayBackUntil, skipped: "two quiet weeks", brokenBefore};
    } finally {
      if (!published) {
        // A failure while closing the old connection can follow a successful rename.
        // Never remove the way back of a file already published.
        const active = new DatabaseSync(twinDbPath(input.home), {readOnly: true, timeout: BUSY_WAIT_MS});
        try {
          if (getMeta(active, "switch_snapshot") !== snapshot) fs.rmSync(snapshotFile, {force: true});
        } finally { active.close(); }
      }
    }
  }));
}

/** Writes the copy for the way back under a name of its own, and gives it the right one only once it is whole and on the disk. */
function keepWholeCopy(home: string, file: string, snapshot: string, copied?: () => void): void {
  const part = path.join(home, `${COPYING}${process.pid}-${randomBytes(8).toString("hex")}`);
  try {
    fs.copyFileSync(file, part, fs.constants.COPYFILE_EXCL);
    copied?.();
    fs.chmodSync(part, 0o600);
    syncFile(part);
    fs.renameSync(part, path.join(home, snapshot));
    syncFolder(home);
  } finally {
    fs.rmSync(part, { force: true });
  }
}

/** Existing addresses that opened before the last import must still resolve. */
function openingLinks(db: DatabaseSync): string[] {
  const links = new Set<string>();
  for (const [table, kind] of [["career_nodes", "fact"], ["career_evidence", "evidence"], ["episodes", "recording"], ["documents", "document"]]) {
    if (!hasTable(db, table!)) continue;
    for (const row of db.prepare(`SELECT id FROM ${quote(table!)}`).all() as Array<{id:number}>) links.add(`sosia:${kind}/${row.id}`);
  }
  if (hasTable(db, "passages")) for (const row of db.prepare("SELECT recording_id, seq, at_seconds FROM passages").all() as Array<{recording_id:number;seq:number;at_seconds:number|null}>) {
    links.add(`sosia:recording/${row.recording_id}#turn=${row.seq}`);
    if (row.at_seconds !== null) links.add(`sosia:recording/${row.recording_id}#t=${row.at_seconds}`);
  }
  if (hasTable(db, "find_index")) for (const row of db.prepare("SELECT DISTINCT link FROM find_index").all() as Array<{link:string}>) links.add(row.link);
  return [...links].filter(link => { try { return open(db, link) !== null; } catch { return false; } });
}

function syncFolder(folder: string): void {
  if (process.platform === "win32") return; // Windows does not open directory handles through fs.openSync.
  syncFile(folder);
}

function syncFile(file: string): void {
  const fd = fs.openSync(file, "r");
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

/** How one changed row is named: by its twin link where it has one. */
function nameRow(table: string, row: Record<string, unknown>): string {
  const n = (key: string) => String(row[key]);
  switch (table) {
    case "piece_origin":
      return n("piece");
    case "career_edges":
      return `sosia:edge/${n("id")}`;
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

const RECORD_TABLES = "type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'find_index%' AND name <> 'twin_meta' AND name <> 'piece_origin'";

/** Every row added, changed or removed in `now` since `before`, named. The search index and the twin's own settings follow from the rest. */
function writtenSince(before: DatabaseSync, now: DatabaseSync): string[] {
  const names = new Set<string>();
  const rows = (db: DatabaseSync, table: string): Map<string, { row: Record<string, unknown>; key: string }> => {
    const out = new Map<string, { row: Record<string, unknown>; key: string }>();
    if (!hasTable(db, table)) return out;
    for (const row of db.prepare(`SELECT rowid AS __rowid, * FROM ${quote(table)}`).all() as Array<Record<string, unknown>>) {
      if (db === before && hasTable(now, "piece_origin")) {
        const kinds: Record<string, string> = { career_nodes: "fact", career_edges: "edge", career_skill_versions: "version", career_evidence: "evidence", episodes: "recording" };
        const kind = kinds[table];
        if (kind && now.prepare("SELECT 1 FROM piece_origin WHERE piece = ? AND program = 'gigradar' AND said_yes = 1").get(`sosia:${kind}/${String(row.id)}`)) {
          if (row.confirmation_state === "owner_confirmed") row.confirmation_state = "proposed";
          if (row.owner_confirmed === 1) row.owner_confirmed = 0;
        }
      }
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
export function switchBack(input: { home: string; yes?: boolean; now?: Date; stop?: (stage: SwitchBackStage) => void }): { done: boolean; writtenSince: string[]; keptAs?: string } {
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
      const before = new DatabaseSync(snapshot, { readOnly: true, timeout: BUSY_WAIT_MS });
      try {
        return { snapshot, writtenSince: writtenSince(before, db) };
      } finally {
        before.close();
      }
    } finally {
      db.close();
    }
  };
  if (!input.yes) return busyAsBusyError(input.home, () => ({ done: false, writtenSince: look().writtenSince }));
  return withLock(input.home, "switch", () => busyAsBusyError(input.home, () => {
    cleanupSwitchBack(input.home);
    // Publication may have completed just before the previous process died.
    const active = openTwin(input.home);
    try {
      const keptAs = getMeta(active, "kept_after_switch");
      if (getMeta(active, "mode") === "mirror" && getMeta(active, "went_back_at") && keptAs) {
        return {done: true, writtenSince: [], keptAs};
      }
    } finally { active.close(); }
    const { snapshot, writtenSince: named } = look();
    const suffix = `${process.pid}-${randomBytes(8).toString("hex")}`;
    const keptAs = `${path.basename(file)}.after-switch-${stamp(now)}-${randomBytes(8).toString("hex")}`;
    const kept = path.join(input.home, keptAs);
    const part = `${kept}.part-${suffix}`;
    const back = `${file}.back-${suffix}`;
    const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
    try {
      // Exclude SQLite writers/readers as well as Sosia folder writers before copying.
      db.exec("BEGIN EXCLUSIVE");
      if (getMeta(db, "mode") !== "own") throw new Error("The twin no longer owns its records");
      if (db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete") throw new Error("The twin needs DELETE journal mode before going back; nothing was changed");
      fs.copyFileSync(file, part, fs.constants.COPYFILE_EXCL);
      input.stop?.("kept-created");
      fs.chmodSync(part, 0o600);
      checkWhole(part);
      syncFile(part);
      fs.renameSync(part, kept);
      syncFolder(input.home);
      input.stop?.("kept");
      fs.copyFileSync(snapshot, back, fs.constants.COPYFILE_EXCL);
      fs.chmodSync(back, 0o600);
      input.stop?.("restored");
      const mirror = new DatabaseSync(back, {timeout: BUSY_WAIT_MS});
      try {
        mirror.exec("BEGIN IMMEDIATE");
        setMeta(mirror, "mode", "mirror");
        input.stop?.("meta:1");
        setMeta(mirror, "went_back_at", now.toISOString());
        input.stop?.("meta:2");
        setMeta(mirror, "kept_after_switch", keptAs);
        input.stop?.("meta:3");
        mirror.exec("COMMIT");
        input.stop?.("committed");
        if (mirror.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") throw new Error("The mirror did not check whole; nothing was changed");
      } finally { if (mirror.isTransaction) mirror.exec("ROLLBACK"); mirror.close(); }
      syncFile(back);
      input.stop?.("checked");
      // No writes were made on the old handle, hence no journal can replay onto the replacement.
      if (process.platform === "win32") { db.exec("ROLLBACK"); db.close(); }
      fs.renameSync(back, file);
      syncFolder(input.home);
      input.stop?.("renamed");
      input.stop?.("published");
      return { done: true, writtenSince: named, keptAs };
    } finally {
      if (db.isOpen) { if (db.isTransaction) db.exec("ROLLBACK"); db.close(); }
      removeDatabaseStage(part);
      removeDatabaseStage(back);
      syncFolder(input.home);
    }
  }));
}

export type SwitchBackStage = "kept-created" | "kept" | "restored" | "meta:1" | "meta:2" | "meta:3" | "committed" | "checked" | "renamed" | "published";

function checkWhole(file: string): void {
  const db = new DatabaseSync(file, {readOnly: true, timeout: BUSY_WAIT_MS});
  try {
    if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") throw new Error("The saved twin did not check whole; nothing was changed");
  } finally { db.close(); }
}

function removeDatabaseStage(file: string): void {
  for (const suffix of ["", "-journal", "-wal", "-shm"]) removeFile(`${file}${suffix}`);
}

/** Removes a plain file, never a link or a folder of the same name. */
function removeFile(file: string): void {
  if (fs.lstatSync(file, {throwIfNoEntry: false})?.isFile()) fs.rmSync(file, {force:true});
}

/** Only this operation's incomplete files; finished after-switch copies are never discarded. */
function cleanupSwitchBack(home: string): void {
  removeDatabaseStage(path.join(home, "twin.db.new")); // old switch-back staging name, including hot journals
  for (const name of fs.readdirSync(home)) {
    const match = /^(?:twin\.db\.back-|twin\.db\.after-switch-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z-[0-9a-f]{16}\.part-)([1-9][0-9]*)-[0-9a-f]{16}(?:-journal|-wal|-shm)?$/.exec(name);
    if (!match) continue;
    try { process.kill(Number(match[1]), 0); continue; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") continue; }
    removeFile(path.join(home, name));
  }
  syncFolder(home);
}
