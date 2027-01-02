// A time limit says what the code may take on a computer at rest. When other programs use it too, everything takes longer,
// this code no more than any other. So a small task that never changes is timed just before and just after, and what the
// code took is divided by how much slower that task went. Slow code stays slow: it takes longer than the task does.
import { DatabaseSync } from "node:sqlite";

/** What the task takes at rest, on the computer the limits were measured on. A faster one gets no stricter limit. */
const TASK_MS = 10;
/** Past this the computer is too busy to tell anything, and a limit that is missed is missed. */
const MOST = 4;

const made = (): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE lines (id INTEGER PRIMARY KEY, what TEXT); BEGIN");
  const put = db.prepare("INSERT INTO lines (what) VALUES (?)");
  for (let n = 0; n < 4000; n += 1) put.run(JSON.stringify({ do: "fact", kind: "skill", name: `Glaze ${n}`, from: `${1960 + (n % 60)}-02`, parts: [n, n * 7, `x${n % 97}`] }));
  db.exec("COMMIT");
  return db;
};
let lines: DatabaseSync | undefined;

/** The kind of work Sosia does: rows out of SQLite, read as JSON, sorted into a map. */
export function task(): number {
  const seen = new Map<string, number[]>();
  for (const row of (lines ??= made()).prepare("SELECT id, what FROM lines ORDER BY what").all() as Array<{ id: number; what: string }>) {
    const what = JSON.parse(row.what) as { name: string; from: string }, key = `${what.name.toLowerCase().slice(0, 7)}|${what.from}`;
    seen.set(key, [...(seen.get(key) ?? []), row.id]);
  }
  return [...seen.keys()].sort().length;
}

/** "clock": as a clock on the wall sees it. "processor": only the time this thread was given. */
export type By = "clock" | "processor";
export function took(by: By, work: () => unknown): number {
  const start = performance.now(), used = process.threadCpuUsage();
  work();
  if (by === "clock") return performance.now() - start;
  const { user, system } = process.threadCpuUsage(used);
  return (user + system) / 1000;
}

/** How many times longer everything takes right now: 1 at rest. */
export function slower(by: By): number {
  const times = Array.from({ length: 20 }, () => took(by, task)).slice(5).sort((a, b) => a - b);
  return Math.min(MOST, Math.max(1, times[7]! / TASK_MS));
}

/** What `measure` gives in milliseconds, as it would be at rest. */
export function atRest(by: By, measure: () => number): number {
  const before = slower(by), ms = measure(), after = slower(by);
  return ms / ((before + after) / 2);
}
