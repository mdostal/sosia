import fs from "node:fs";
import path from "node:path";

export const UPDATE_DAY = 24 * 60 * 60 * 1000;

/** One check per day, including failed attempts. Explicit checks may bypass the
 * deadline but still share an in-flight check. Persist the attempt before I/O,
 * so reopening the app cannot turn an unavailable release into a retry loop. */
export function updateSchedule<T>(options: {
  home: string;
  enabled: () => boolean;
  check: () => Promise<T>;
  now?: () => number;
  automatic?: boolean;
}) {
  const now = options.now ?? Date.now;
  const file = path.join(options.home, "update-check.json");
  let last: number | undefined;
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8")) as { attempted?: unknown };
    if (typeof saved.attempted === "number" && Number.isFinite(saved.attempted)) last = saved.attempted;
  } catch { /* First start, or an unreadable timestamp: look when enabled. */ }
  let flight: Promise<T> | undefined;
  let value: T | undefined;
  let stopped = false;
  function run(manual = false): Promise<T | undefined> {
    if (stopped || !options.enabled()) return Promise.resolve(value);
    if (flight) return flight;
    const at = now();
    if (!manual && last !== undefined && at - last < UPDATE_DAY) return Promise.resolve(value);
    last = at;
    try {
      fs.mkdirSync(options.home, { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, JSON.stringify({ attempted: at }), { mode: 0o600 });
    } catch { /* Memory still enforces the interval if the folder is read-only. */ }
    flight = Promise.resolve().then(options.check).then(result => (value = result)).finally(() => { flight = undefined; });
    return flight;
  }
  const timer = setInterval(() => { if (options.automatic !== false) void run().catch(() => {}); }, 60_000);
  timer.unref();
  return {
    run,
    get value() { return value; },
    stop() { stopped = true; clearInterval(timer); },
  };
}
