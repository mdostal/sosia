// A made-up twin with 100,000 spoken passages answers a search within 200 ms of CPU, through its index (ap-06).
// Every word here is made up; nothing comes from anybody's twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTwin, twinDbPath } from "../home.ts";
import { search } from "../meaning.ts";
import { openTwin } from "../home.ts";
import { upsertCareerNode } from "../graph/index.ts";
import { listFacts } from "../owner.ts";

const PASSAGES = 100_000;
const WORDS = ["jig", "frame", "weld", "tube", "brass", "flux", "torch", "bench", "spoke", "rim", "hub", "chain", "plan", "panel", "order", "steel", "alloy", "cut", "bend", "fit"];

let dir: string;
let home: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-speed-"));
  home = path.join(dir, "home");
  fs.mkdirSync(home, { recursive: true });
  const db = createTwin(twinDbPath(home), "own");
  try {
    db.exec("BEGIN");
    const now = "2025-01-01T00:00:00Z";
    const episode = db.prepare("INSERT INTO episodes (source, external_id, occurred_at, title, body, content_hash, ingested_at, updated_at) VALUES ('circleback', ?, ?, ?, '', ?, ?, ?)");
    const passage = db.prepare("INSERT INTO passages (recording_id, seq, at_seconds, speaker, text, own) VALUES (?, ?, ?, ?, ?, 1)");
    const indexed = db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, 'recording')");
    const perRecording = 500;
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);
    for (let r = 1; r <= PASSAGES / perRecording; r++) {
      episode.run(`made-up-${r}`, now, `Made-up meeting ${r}`, `hash-${r}`, now, now);
      for (let seq = 0; seq < perRecording; seq++) {
        const text = Array.from({ length: 12 }, () => WORDS[next() % WORDS.length]).join(" ");
        passage.run(r, seq, seq * 10, "Pell Ardent", text);
        indexed.run(text, `sosia:recording/${r}#turn=${seq}`);
      }
    }
    // A fact on a word every other passage holds, indexed after the recordings as the import does it.
    const node = upsertCareerNode({ kind: "skill", name: "Spoke lacing", summary: "Laces spoke wheels by hand", fluencyTier: "working", confidence: 0.5, evidenceRefs: [] }, { db });
    db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, 'fact')").run("Spoke lacing Laces spoke wheels by hand", `sosia:fact/${node.id}`);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}, 120_000);
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("search on a big twin", () => {
  it(`answers within 200 ms over ${PASSAGES.toLocaleString("en")} passages`, async () => {
    const db = openTwin(home);
    try {
      expect(Number((db.prepare("SELECT count(*) AS n FROM passages").get() as { n: number }).n)).toBe(PASSAGES);
      // Warm the page cache once, as a window open for a while would have it.
      await search(db, "jig");
      // A busy host stretches the clock on the wall (on a shared runner a query took 296 ms with load 40 to 65),
      // so the main thread's CPU time is what counts: a search by words runs there, synchronously, and that is
      // the time a quiet machine would take. The best of five tries counts, so one unlucky moment on a shared
      // core does not fail it. Without a meaning instance search() never waits on anything, so nothing else runs
      // on the thread while it is timed.
      const cpuMs = async <T>(run: () => T | Promise<T>): Promise<{ ms: number; wallMs: number; value: T }> => {
        let best = { ms: Infinity, wallMs: Infinity, value: undefined as T };
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const [cpu, started] = [process.threadCpuUsage(), performance.now()];
          const value = await run();
          const used = process.threadCpuUsage(cpu);
          const ms = (used.user + used.system) / 1000;
          if (ms < best.ms) best = { ms, wallMs: performance.now() - started, value };
        }
        return best;
      };
      for (const query of ["jig weld", "brass flux torch", "nothing-like-this-on-file", "spoke"]) {
        const took = await cpuMs(() => search(db, query, { limit: 50 }));
        expect(took.ms, `${query} took ${took.ms.toFixed(1)} ms of CPU (${took.wallMs.toFixed(1)} ms on the wall)`).toBeLessThan(200);
        if (query.startsWith("nothing")) expect(took.value.hits).toEqual([]);
        else expect(took.value.hits.length).toBeGreaterThan(0);
      }
      // A fast machine reads all 100,000 passages in well under 200 ms, so the limit alone lets a scan through.
      // A word on no passage tells them apart: the index answers it at once, a scan reads every passage first.
      // One plain pass over the passages, timed the same way on the same twin, is the yardstick.
      const scan = await cpuMs(() => db.prepare("SELECT count(*) AS n FROM passages WHERE text LIKE ?").get("%nothing-like-this-on-file%"));
      const miss = await cpuMs(() => search(db, "nothing-like-this-on-file", { limit: 50 }));
      expect(miss.ms, `a miss took ${miss.ms.toFixed(2)} ms of CPU, one pass over the passages ${scan.ms.toFixed(2)} ms`).toBeLessThan(scan.ms / 10);
      // Past the ranking bound the fact is still found, with or without a kind.
      expect((await search(db, "spoke", { kind: "fact" })).hits.map((hit) => hit.title)).toEqual(["skill: Spoke lacing"]);
      expect((await search(db, "spoke lacing")).hits.map((hit) => hit.kind)).toContain("fact");
      expect(listFacts(db).items).toHaveLength(1);
    } finally {
      db.close();
    }
  });
});
