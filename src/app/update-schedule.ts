import fs from "node:fs";
import path from "node:path";

/** While the app is open. Looking asks for two small files on GitHub. */
export const UPDATE_EVERY = 5 * 60 * 1000;

/** One automatic check in five minutes, including failed attempts and across
 * restarts. Explicit checks may bypass the deadline but still share an in-flight
 * check. Persist the attempt before I/O, so reopening the app cannot turn an
 * unavailable release into a retry loop. A release that could not be installed
 * is set aside for a while: finding it again is cheap, fetching it again is not. */
export function updateSchedule<T>(options: {
  home: string;
  enabled: () => boolean;
  check: (manual: boolean) => Promise<T>;
  now?: () => number;
  automatic?: boolean;
}) {
  const now = options.now ?? Date.now;
  const file = path.join(options.home, "update-check.json");
  let last: number | undefined;
  let aside: { version: string; until: number } | undefined;
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8")) as { attempted?: unknown; aside?: { version?: unknown; until?: unknown } };
    if (typeof saved.attempted === "number" && Number.isFinite(saved.attempted)) last = saved.attempted;
    if (typeof saved.aside?.version === "string" && typeof saved.aside.until === "number") aside = { version: saved.aside.version, until: saved.aside.until };
  } catch { /* First start, or an unreadable timestamp: look when enabled. */ }
  let flight: Promise<T> | undefined;
  let flightManual = false;
  let value: T | undefined;
  let stopped = false;
  const save = () => {
    try {
      fs.mkdirSync(options.home, { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, JSON.stringify({ attempted: last, aside }), { mode: 0o600 });
    } catch { /* Memory still enforces the interval if the folder is read-only. */ }
  };
  function run(manual = false): Promise<T | undefined> {
    if (stopped || !options.enabled()) return Promise.resolve(value);
    // The owner's own look does more than an automatic one: it waits for that, then looks itself.
    if (flight) return manual && !flightManual ? flight.then(() => run(true), () => run(true)) : flight;
    const at = now();
    if (!manual && last !== undefined && at - last < UPDATE_EVERY) return Promise.resolve(value);
    last = at;
    save();
    flightManual = manual;
    flight = Promise.resolve().then(() => options.check(manual)).then(result => (value = result)).finally(() => { flight = undefined; });
    return flight;
  }
  const timer = setInterval(() => { if (options.automatic !== false) void run().catch(() => {}); }, 60_000);
  timer.unref();
  return {
    run,
    get value() { return value; },
    /** Not fetched again by itself for this long. Another version, or the owner's own look, is. */
    setAside(version: string, ms: number) { aside = { version, until: now() + ms }; save(); },
    isAside: (version: string) => aside?.version === version && now() < aside.until,
    stop() { stopped = true; clearInterval(timer); },
  };
}
