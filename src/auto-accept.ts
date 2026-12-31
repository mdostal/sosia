// Automatic acceptance (rt-27): a pass puts to use what enough sources agree on, marked as automatic.
// It is never the owner's yes: no owner_yes, no confirmed fact, no level. The log keeps ids only; names are
// read when they are shown. Passes are shut in every release so far (src/passes-open.ts).
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { agreedDate } from "./agreed-date.ts";
import { readOf, type Said, waitingLines, type WaitingLine } from "./career-cards.ts";
import { careerNodeKey } from "./graph/index.ts";
import { getMeta, openTwin, setMeta } from "./home.ts";
import { alive, BusyError } from "./lock.ts";
import { PASSES_OPEN } from "./passes-open.ts";
import { type Holds, sourceHolds } from "./recording-hold.ts";
import { type Change, DecisionError, indexTakenIn, indexUndone, nextSeq, saidFreely, type SuggestionRow, takeInIn, type TookIn, undoTakenInIn, workedOnSince, write } from "./record.ts";
import { factIdentities, factMatches, firstDay, lastDay, suggestionKey } from "./suggestion-identity.ts";
import { refusalIndex, refusedAcross } from "./suggestion-refusals.ts";

export const AUTO_LEVELS = ["careful", "wide"] as const;
export type AutoLevel = (typeof AUTO_LEVELS)[number];
/** Goes up when the rules below change, so the log says by which ones a line came in. */
export const RULE_VERSION = "1";

/** Passes have no screen yet, so nothing may start, set or undo one. */
export class NotYetError extends Error {
  constructor() { super("Not yet: automatic acceptance opens when its switch, log and undo have a screen"); }
}
const mustBeOpen = (): void => { if (!PASSES_OPEN) throw new NotYetError(); };

export interface AutoSettings { enabled: boolean; level: AutoLevel }
/** On and careful until the owner says otherwise. */
export const autoSettings = (db: DatabaseSync): AutoSettings => ({ enabled: getMeta(db, "auto_enabled") !== "0", level: getMeta(db, "auto_level") === "wide" ? "wide" : "careful" });
export function setAuto(home: string, input: Partial<AutoSettings>): AutoSettings {
  mustBeOpen();
  return write(home, (db) => {
    if (input.enabled !== undefined) setMeta(db, "auto_enabled", input.enabled ? "1" : "0");
    if (input.level !== undefined) setMeta(db, "auto_level", input.level);
    return autoSettings(db);
  });
}

// ---- the rules ----

const WHY = {
  against: "a source says it is not so",
  unplaced: "it could be more than one stay",
  confirmed: "you said yes to that fact, and a pass never changes it",
  undone: "you undid it",
  refused: "you said no to it",
  on_file: "a fact on file already says this",
  one_source: "only one source says it",
  held: "its source is held",
  gone: "what it was read from is gone",
  answered: "it has an answer already",
  changed: "it changed in the meantime",
} as const;
type Why = keyof typeof WHY;
type FactChange = Extract<Change, { do: "fact" }>;
interface Take { change: FactChange; sources: number; openDates: Array<"from" | "to"> }

/** What the rules ask of the twin, read once for one look or one transaction. */
function rulesNow(db: DatabaseSync) {
  const facts = factIdentities(db), refusals = refusalIndex(db);
  // A no only ever covers its own name, or the name of the fact it was about.
  const keyOf = (kind: string, name: string): string => `${kind}|${careerNodeKey(kind as Change["kind"], name)}`;
  const byName = new Map<string, typeof refusals.found>();
  for (const no of refusals.found) {
    const about = no.target ? facts.byId.get(Number(no.target.slice(5)))?.[0]?.row : undefined;
    for (const key of new Set([keyOf(no.change.kind, no.change.name), ...(about ? [keyOf(about.kind, about.name)] : [])])) byName.set(key, [...(byName.get(key) ?? []), no]);
  }
  // Undone by the owner: known by what the line's suggestions say, not by an id or by who says it.
  const undone = new Set((db.prepare("SELECT s.what FROM auto_accepts a JOIN auto_accept_suggestions l ON l.accept_id = a.id JOIN suggestions s ON s.id = l.suggestion_id WHERE a.state = 'undone'").all() as Array<{ what: string }>).map((row) => suggestionKey(JSON.parse(row.what) as Change)));
  const refused = (change: Change, source: string): boolean => {
    const found = byName.get(keyOf(change.kind, change.name));
    if (!found) return false;
    // A withdrawn fact counts whatever dates are given now.
    const { from: _from, to: _to, ...undated } = change as FactChange;
    return refusedAcross(db, change, { facts, found }, source) || factMatches(undated as Change, facts, { withdrawn: true }).maybe.some((row) => row.invalidated_at);
  };
  return { facts, undone, refused, holds: sourceHolds(db), seq: nextSeq(db) };
}
type Rules = ReturnType<typeof rulesNow>;

/** What a pass would take from a line at this level, or why it leaves it. `again`: the owner asks for a line they undid. */
function judge(line: Omit<WaitingLine, "fact"> & { fact: { confirmed: boolean; said: readonly Said[] } | null }, level: AutoLevel, rules: Rules, again = false): Take | Why {
  if (line.against) return "against";
  if (line.unplaced) return "unplaced";
  if (line.fact?.confirmed) return "confirmed";
  if (!again && line.items.some((item) => rules.undone.has(suggestionKey(item.change)))) return "undone";
  if (line.items.some((item) => item.said.some((one) => rules.refused(item.change, one.source)))) return "refused";
  const said = [...line.items.flatMap((item) => item.said), ...(line.fact?.said ?? [])], sources = new Set(said.map((one) => one.identity)).size;
  const names = (passage: string): boolean => [line.employer, line.name].every((word) => passage.toLowerCase().includes(word.trim().toLowerCase()));
  if (sources < 2 && !(sources === 1 && level === "wide" && said.some((one) => names(one.passage)))) return "one_source";

  const ends = { from: agreedDate(said.map((one) => ({ identity: one.identity, at: one.from })), level === "wide" ? 1 : 2), to: agreedDate(said.map((one) => ({ identity: one.identity, at: one.to })), level === "wide" ? 1 : 2) };
  if (ends.from.at && ends.to.at && firstDay(ends.from.at) > lastDay(ends.to.at)) ends.from = ends.to = { at: null, open: true };
  // Never a summary: no two sources say the same one.
  const change: FactChange = { do: "fact", kind: line.kind, name: line.name, ...(line.kind === "employer" ? {} : { employer: line.employer }), ...(ends.from.at ? { from: ends.from.at } : {}), ...(ends.to.at ? { to: ends.to.at } : {}) };
  if (!line.fact && factMatches(change, rules.facts).sure.some((row) => line.kind === "employer" || rules.facts.byId.get(row.id)!.some((entry) => entry.identity.employer))) return "on_file";
  return { change, sources, openDates: (["from", "to"] as const).filter((end) => ends[end].open) };
}
const asRead = (line: WaitingLine) => ({ ...line, fact: line.fact && { confirmed: line.fact.row.confirmation_state === "owner_confirmed", said: line.fact.said } });

// ---- in small steps, so the app goes on in between ----

const breathe = (ms = 0): Promise<void> => new Promise((resolve) => (ms ? setTimeout(resolve, ms) : setImmediate(resolve)));
/** How long one step may keep the app waiting. What a step has to read first comes on top. */
const STEP_MS = 50;

async function inSteps<T>(steps: Generator<void, T>): Promise<T> {
  for (let since = performance.now(); ;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() - since > STEP_MS) { await breathe(); since = performance.now(); }
  }
}
/** Everything that waits, each line with what a pass would do with it. Stores nothing. */
async function judged(home: string, level?: AutoLevel): Promise<{ settings: AutoSettings; level: AutoLevel; lines: Array<{ line: WaitingLine; said: Take | Why }> }> {
  const db = openTwin(home);
  try {
    const settings = autoSettings(db), at = level ?? settings.level;
    const waiting = await inSteps(waitingLines(db)), rules = rulesNow(db);
    const lines = await inSteps((function* () {
      const out: Array<{ line: WaitingLine; said: Take | Why }> = [];
      for (const line of waiting) { yield; out.push({ line, said: judge(asRead(line), at, rules) }); }
      return out;
    })());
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

/** Works through items in short transactions, each whole items only. True when it was stopped. */
async function inSlices<T, C>(home: string, items: readonly T[], slice: { stop?: (() => boolean) | undefined; open: (db: DatabaseSync) => C; each: (db: DatabaseSync, c: C, item: T) => void; close: (db: DatabaseSync, c: C) => void; saved: (c: C) => void }): Promise<boolean> {
  for (let at = 0; at < items.length;) {
    if (slice.stop?.()) return true;
    const done = await writeWhenFree(home, (db) => {
      const c = slice.open(db), begun = performance.now();
      let next = at;
      do slice.each(db, c, items[next++]!); while (next < items.length && performance.now() - begun < STEP_MS);
      slice.close(db, c);
      return { c, next };
    });
    at = done.next;
    slice.saved(done.c);
    await breathe();
  }
  return false;
}

// ---- look ----

export interface AutoLook extends AutoSettings {
  open: boolean;
  /** Lines: what a pass would take; what needs the owner; one source so far; undone by the owner; everything else. `openDates`: of those it would take, how many leave a date open. */
  counts: { take: number; conflicts: number; oneSource: number; undone: number; other: number; openDates: number };
  examples: Array<{ kind: string; name: string; employer: string; sources: number; from: string | null; to: string | null }>;
}
/** What a pass would do. Stores nothing. */
export async function lookAuto(home: string, level?: AutoLevel): Promise<AutoLook> {
  const read = await judged(home, level);
  const look: AutoLook = { ...read.settings, level: read.level, open: PASSES_OPEN, counts: { take: 0, conflicts: 0, oneSource: 0, undone: 0, other: 0, openDates: 0 }, examples: [] };
  for (const { line, said } of read.lines) {
    if (typeof said === "string") {
      look.counts[said === "against" || said === "unplaced" ? "conflicts" : said === "one_source" ? "oneSource" : said === "undone" ? "undone" : "other"]++;
      continue;
    }
    look.counts.take++;
    if (said.openDates.length) look.counts.openDates++;
    if (look.examples.length < 3) look.examples.push({ kind: line.kind, name: line.name, employer: line.employer, sources: said.sources, from: said.change.from ?? null, to: said.change.to ?? null });
  }
  return look;
}

// ---- a pass ----

/** A line to take in. `again`: the line of the log the owner asks for again, and the waiting line it is part of. */
interface Todo { line: WaitingLine; level: AutoLevel; again?: { accept: number; whole: WaitingLine } }
interface Left { todo: Todo; why: Why }

/** Takes lines in, each checked again right before it is written: the owner may have answered or held something since they were read. */
async function takeAll(home: string, todo: readonly Todo[], opts: { pass?: number; stop?: (() => boolean) | undefined; now: string }): Promise<{ taken: number; left: Left[]; stopped: boolean }> {
  let taken = 0, off = false;
  const left: Left[] = [];
  /** Two lines of the log can be one line that waits now: the second goes onto the fact the first made. */
  let facts = new Map<WaitingLine, { id: number; said: Said[] }>();
  const stopped = await inSlices(home, todo, {
    stop: () => off || !!opts.stop?.(),
    open: (db) => ({ rules: rulesNow(db), on: opts.pass === undefined || autoSettings(db).enabled, took: [] as TookIn[], left: [] as Left[], facts: new Map(facts) }),
    each: (db, c, one) => {
      if (!c.on) return;
      const took = takeOne(db, c.rules, one, c.facts.get(one.again?.whole ?? one.line), opts);
      if (typeof took === "string") { c.left.push({ todo: one, why: took }); return; }
      c.took.push(took);
      if (one.again) c.facts.set(one.again.whole, { id: took.fact, said: [...(c.facts.get(one.again.whole)?.said ?? one.line.fact?.said ?? []), ...one.line.items.flatMap((item) => item.said)] });
    },
    close: (db, c) => {
      indexTakenIn(db, c.took);
      if (opts.pass !== undefined) db.prepare("UPDATE auto_passes SET accepted_count = accepted_count + ? WHERE id = ?").run(c.took.length, opts.pass);
    },
    saved: (c) => { off = !c.on; taken += c.took.length; left.push(...c.left); facts = c.facts; },
  });
  return { taken, left, stopped: stopped || off };
}

function takeOne(db: DatabaseSync, rules: Rules, { line, level, again }: Todo, before: { id: number; said: Said[] } | undefined, opts: { pass?: number; now: string }): TookIn | Why {
  const rows: SuggestionRow[] = [];
  for (const item of line.items) {
    const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(item.id) as SuggestionRow | undefined;
    if (!row) return "gone";
    if (row.state !== "waiting") return "answered";
    if (readOf(row) !== item.read) return "changed";
    if (item.said.some((one) => rules.holds(one.source) !== null)) return "held";
    rows.push(row);
  }
  const filed = line.fact?.row;
  if (filed && JSON.stringify(rules.facts.byId.get(filed.id)?.[0]?.row) !== JSON.stringify(filed)) return "changed";
  const said = judge(before ? { ...line, fact: { confirmed: false, said: before.said } } : asRead(line), level, rules, !!again);
  if (typeof said === "string") return said;
  const took = takeInIn(db, { rows, fact: before?.id ?? filed?.id ?? null, change: said.change }, { ...rules, now: opts.now });
  const values = [`node:${took.fact}`, took.made ? 1 : 0, JSON.stringify(took.added), JSON.stringify(said.openDates), said.sources, opts.now];
  if (again) db.prepare("UPDATE auto_accepts SET target = ?, made = ?, added = ?, open_dates = ?, sources_count = ?, accepted_at = ?, state = 'active' WHERE id = ?").run(...values, again.accept);
  else {
    const { lastInsertRowid } = db.prepare("INSERT INTO auto_accepts (target, made, added, open_dates, sources_count, accepted_at, pass_id, line_kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(...values, opts.pass!, line.kind);
    for (const row of rows) db.prepare("INSERT INTO auto_accept_suggestions (accept_id, suggestion_id) VALUES (?, ?)").run(lastInsertRowid, row.id);
  }
  return took;
}

/** The twins with a pass that runs in this process. */
const running = new Set<string>();

export interface AutoPass { pass: number; level: AutoLevel; taken: number; stopped: boolean }
/**
 * One pass over everything that waits. Each line is whole or not at all, so it can be stopped at any time
 * and another pass goes on from there. One at a time; one whose process is gone is closed first.
 */
export async function runAuto(home: string, opts: { level?: AutoLevel; now?: string; stop?: () => boolean } = {}): Promise<AutoPass> {
  mustBeOpen();
  const twin = path.resolve(home), now = opts.now ?? new Date().toISOString();
  if (running.has(twin)) throw new DecisionError("decided", "An automatic pass runs already");
  running.add(twin);
  try {
    const { pass, level } = await writeWhenFree(home, (db) => {
      for (const { id, pid } of db.prepare("SELECT id, pid FROM auto_passes WHERE status = 'running'").all() as Array<{ id: number; pid: number }>) {
        if (pid !== process.pid && alive(pid)) throw new DecisionError("decided", "An automatic pass runs already");
        db.prepare("UPDATE auto_passes SET status = 'stopped', finished_at = ? WHERE id = ?").run(now, id);
      }
      const settings = autoSettings(db);
      if (!settings.enabled) throw new DecisionError("decided", "Automatic acceptance is off");
      const at = opts.level ?? settings.level;
      return { level: at, pass: Number(db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, pid) VALUES (?, ?, ?, ?)").run(now, at, RULE_VERSION, process.pid).lastInsertRowid) };
    });
    const todo = (await judged(home, level)).lines.flatMap(({ line, said }) => (typeof said === "string" ? [] : [{ line, level }]));
    const { taken, stopped } = await takeAll(home, todo, { pass, stop: opts.stop, now });
    await writeWhenFree(home, (db) => db.prepare("UPDATE auto_passes SET status = ?, finished_at = ? WHERE id = ?").run(stopped ? "stopped" : "done", opts.now ?? new Date().toISOString(), pass));
    return { pass, level, taken, stopped };
  } finally {
    running.delete(twin);
  }
}

// ---- undo, and take in again ----

/** Which lines of the log: one, those of one pass, or all. */
export type AutoWhich = { line: number } | { pass: number } | { all: true };
interface Logged { id: number; target: string; made: number; added: string }
const LOGGED = "SELECT id, target, made, added FROM auto_accepts";
const factOf = (row: Pick<Logged, "target">): number => Number(row.target.slice("node:".length));
const suggestionsOf = (db: DatabaseSync, accept: number): number[] => (db.prepare("SELECT suggestion_id AS id FROM auto_accept_suggestions WHERE accept_id = ? ORDER BY suggestion_id").all(accept) as Array<{ id: number }>).map((row) => row.id);
function chosen(db: DatabaseSync, which: AutoWhich, state: "active" | "undone"): Logged[] {
  const [where, args] = "line" in which ? ["id = ?", [which.line]] as const : "pass" in which ? ["pass_id = ?", [which.pass]] as const : ["1", []] as const;
  return db.prepare(`${LOGGED} WHERE ${where} AND state = ? ORDER BY id DESC`).all(...args, state) as unknown as Logged[];
}
/** Several reads of a twin that need no write. */
function reading<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
}

export interface LeftLine { id: number; name: string | null; reason: string }
export interface AutoUndo { undone: number[]; kept: LeftLine[]; stopped: boolean }
/**
 * Takes back what passes took in; later passes leave it alone until takeAgain(). A fact a pass made goes in
 * one press, with every later line that rests on it. What the owner has worked on since stays, and is named.
 */
export async function undoAuto(home: string, which: AutoWhich, opts: { stop?: () => boolean } = {}): Promise<AutoUndo> {
  mustBeOpen();
  const undone: number[] = [], kept: LeftLine[] = [];
  const stopped = await inSlices(home, reading(home, (db) => chosen(db, which, "active").map((row) => row.id)), {
    stop: opts.stop,
    open: (db) => ({ holds: sourceHolds(db), took: [] as TookIn[], undone: [] as number[], kept: [] as LeftLine[] }),
    each: (db, c, id) => {
      const row = db.prepare(`${LOGGED} WHERE id = ? AND state = 'active'`).get(id) as Logged | undefined;
      if (!row) return; // It went with a line it rested on.
      const lines = row.made ? (db.prepare(`${LOGGED} WHERE target = ? AND state = 'active' ORDER BY id`).all(row.target) as unknown as Logged[]) : [row];
      const took: TookIn = { fact: factOf(row), made: !!row.made, added: lines.flatMap((line) => JSON.parse(line.added) as number[]) };
      const reason = workedOnSince(db, took);
      if (reason) { c.kept.push({ id, name: nameOf(db, c.holds, id), reason }); return; }
      undoTakenInIn(db, took, lines.flatMap((line) => suggestionsOf(db, line.id)));
      for (const line of lines) db.prepare("UPDATE auto_accepts SET state = 'undone', added = '[]' WHERE id = ?").run(line.id);
      c.took.push(took);
      c.undone.push(...lines.map((line) => line.id));
    },
    close: (db, c) => indexUndone(db, c.took),
    saved: (c) => { undone.push(...c.undone); kept.push(...c.kept); },
  });
  return { undone, kept, stopped };
}

export interface AutoAgain { taken: number; left: LeftLine[]; stopped: boolean }
/**
 * The owner asks for undone lines again: the same set, and everything is checked anew. What is held, forgotten,
 * refused or no longer has enough sources stays out, and is named.
 */
export async function takeAgain(home: string, which: AutoWhich, opts: { now?: string; stop?: () => boolean } = {}): Promise<AutoAgain> {
  mustBeOpen();
  const asked = reading(home, (db) => {
    const targets = [...new Set(chosen(db, which, "undone").map((row) => row.target))];
    // What went in one press comes back in one.
    const rows = db.prepare("SELECT a.id, p.level FROM auto_accepts a JOIN auto_passes p ON p.id = a.pass_id WHERE a.state = 'undone' AND a.target IN (SELECT value FROM json_each(?)) ORDER BY a.id").all(JSON.stringify(targets)) as Array<{ id: number; level: AutoLevel }>;
    return rows.map((row) => ({ ...row, ids: new Set(suggestionsOf(db, row.id)) }));
  });
  if (!asked.length) return { taken: 0, left: [], stopped: false };
  const waiting = new Map<number, WaitingLine>();
  for (const { line } of (await judged(home)).lines) for (const item of line.items) waiting.set(item.id, line);
  const todo: Todo[] = [], out: Array<{ id: number; why: Why }> = [];
  reading(home, (db) => {
    for (const { id, level, ids } of asked) {
      const whole = [...ids].map((one) => waiting.get(one)).find((line) => line !== undefined);
      if (whole) { todo.push({ line: { ...whole, items: whole.items.filter((item) => ids.has(item.id)) }, level, again: { accept: id, whole } }); continue; }
      const states = (db.prepare("SELECT state FROM suggestions WHERE id IN (SELECT value FROM json_each(?))").all(JSON.stringify([...ids])) as Array<{ state: string }>).map((row) => row.state);
      out.push({ id, why: !states.length ? "gone" : states.includes("no") ? "refused" : states.includes("yes") ? "answered" : "held" });
    }
  });
  const { taken, left, stopped } = await takeAll(home, todo, { stop: opts.stop, now: opts.now ?? new Date().toISOString() });
  out.push(...left.map(({ todo: one, why }) => ({ id: one.again!.accept, why })));
  return { taken, stopped, left: reading(home, (db) => { const holds = sourceHolds(db); return out.map(({ id, why }) => ({ id, name: nameOf(db, holds, id), reason: WHY[why] })); }) };
}

// ---- the log ----

/** What a line of the log says, read now from its suggestions. Null when all of them are held or gone. */
function sayOf(db: DatabaseSync, holds: Holds, accept: number): Change | null {
  for (const row of db.prepare("SELECT s.* FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id = ? ORDER BY s.id").all(accept) as unknown as SuggestionRow[]) {
    const said = saidFreely(row, holds);
    if (said) return said.change;
  }
  return null;
}
const nameOf = (db: DatabaseSync, holds: Holds, accept: number): string | null => sayOf(db, holds, accept)?.name ?? null;

export interface AutoLogLine { id: number; pass: number; kind: string; state: "active" | "undone"; link: string | null; name: string | null; employer: string | null; sources: number; openDates: string[]; at: string }
export interface AutoLog extends AutoSettings {
  /** Whether passes may run in this release. */
  open: boolean;
  passes: Array<{ id: number; startedAt: string; finishedAt: string | null; level: AutoLevel; ruleVersion: string; accepted: number; inUse: number; status: "running" | "done" | "stopped" }>;
  lines: AutoLogLine[];
  /** Give it back as `before` for the next page. */
  next: number | null;
}
/** The switch and the log, newest first, a page of lines at a time. */
export function autoLog(db: DatabaseSync, opts: { before?: number; limit?: number } = {}): AutoLog {
  const limit = opts.limit ?? 50, holds = sourceHolds(db);
  const rows = db.prepare("SELECT id, pass_id, line_kind, state, target, sources_count, open_dates, accepted_at FROM auto_accepts WHERE id < ? ORDER BY id DESC LIMIT ?").all(opts.before ?? Number.MAX_SAFE_INTEGER, limit + 1) as Array<{ id: number; pass_id: number; line_kind: string; state: "active" | "undone"; target: string; sources_count: number; open_dates: string; accepted_at: string }>;
  const lines = rows.slice(0, limit).map((row): AutoLogLine => {
    const said = sayOf(db, holds, row.id);
    return {
      id: row.id, pass: row.pass_id, kind: row.line_kind, state: row.state, link: row.state === "active" ? `sosia:fact/${factOf(row)}` : null, name: said?.name ?? null,
      employer: said?.do === "fact" ? said.employer ?? null : null, sources: row.sources_count, openDates: JSON.parse(row.open_dates) as string[], at: row.accepted_at,
    };
  });
  const passes = db.prepare(`SELECT id, started_at AS startedAt, finished_at AS finishedAt, level, rule_version AS ruleVersion, accepted_count AS accepted, status,
    (SELECT count(*) FROM auto_accepts a WHERE a.pass_id = p.id AND a.state = 'active') AS inUse FROM auto_passes p ORDER BY id DESC LIMIT 50`).all() as unknown as AutoLog["passes"];
  return { ...autoSettings(db), open: PASSES_OPEN, passes: passes.map((pass) => ({ ...pass })), lines, next: rows.length > limit ? lines.at(-1)!.id : null };
}
