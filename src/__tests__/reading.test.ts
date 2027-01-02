// Reading all papers in the server (rt-73, PANT-4868).
// Made-up people, firms, papers and scripted models only.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { closeStoppedPasses, PASSES_OPEN, runAuto, setAuto, undoAuto } from "../auto-accept.ts";
import { LEFT_OUT, makeBackup, readBackupList } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { makeOwnTwin } from "../first-run.ts";
import { forget } from "../forget.ts";
import { openTwin, setMeta, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { planToRead, readAll, READING_LOCK_FILE, ReadingBusyError, readingLockHolder, readingLockPath } from "../material/read-all.ts";
import {
  READING_FILE,
  readingPath,
  readingState,
  resumeReading,
  shutdownReading,
  startReading,
  stopReading,
  waitForReading,
} from "../material/reading.ts";
import { PART_CHARS } from "../material/suggest.ts";
import { ModelError, type ModelClient } from "../model/client.ts";
import { saveModel } from "../model/config.ts";
import { fakeModel, type Line } from "../model/fake.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { addDocument, DecisionError, listSuggestions, MirrorError, suggest, write } from "../record.ts";

let root: string;
let home: string;
const activeHomes: string[] = [];

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-reading-"));
  home = path.join(root, "twin");
  makeOwnTwin(home, "Nadia Voss");
  activeHomes.push(home);
});

afterEach(async () => {
  while (activeHomes.length) {
    const h = activeHomes.pop()!;
    await shutdownReading(h);
  }
  fs.rmSync(root, { recursive: true, force: true });
});

const withDb = <T>(work: (db: ReturnType<typeof openTwin>) => T, dir = home): T => {
  const db = openTwin(dir);
  try {
    return work(db);
  } finally {
    db.close();
  }
};

const addPaper = (name: string, text: string, dir = home): number => addDocument(dir, { name, text }).id;

const emptyAnswer = JSON.stringify({ suggestions: [], ties: [] });

function paperNameFrom(prompt: string): string {
  return /^The document is called:\s*(.+)$/m.exec(prompt)?.[1]?.trim() ?? "";
}

/** Builds a realistic multi-sentence resume body long enough to share >50% of 5-word runs across tailored versions. */
function makeResumeVersion(variant: number, extraSentences: number): string {
  const base = [
    "Nadia Voss - Resume",
    "Work Experience",
    "Principal Engineer at Bramwell Foundry (2018 - 2024)",
    "Designed and maintained the distributed kiln scheduler serving twelve coastal workshops across northern ports.",
    "Led migration of legacy telemetry collectors into a compact SQLite archive with strict audit trails and zero data loss.",
    "Built automated release verification pipelines for embedded furnace controllers running on low-power harbour boards.",
    "Mentored six junior engineers on fault-tolerant state machines, careful logging, and reproducible bench testing.",
    "Senior Systems Developer at Gullwing Ferries (2014 - 2018)",
    "Wrote the timetable dispatch engine and berth allocation planner used daily by regional ferry masters.",
    "Reduced overnight manifest reconciliation runtime from forty minutes to ninety seconds using indexed snapshots.",
    "Skills: Ledgerline, SQLite, TypeScript, Embedded C, Harbour Telemetry, Dispatch Scheduling.",
  ];
  const tail: string[] = [];
  for (let i = 0; i < extraSentences; i += 1) {
    tail.push(`Tailored accomplishment ${variant}-${i}: calibrated coastal beacon sensor ${i} for Bramwell Foundry harbour trial ${variant}.`);
  }
  return [...base, ...tail].join("\n");
}

describe("reading all papers in the server (rt-73)", () => {
  it("AC1: given eight versions of one made-up resume, reads the longest, skips seven, and reports close = 7 (work papers first)", async () => {
    // Non-work papers added first so ID order would have read them first if ordering were wrong.
    addPaper("garden-diary.txt", "Nadia Voss planted lavender and rosemary along the south wall of the allotment in May.");
    addPaper("recipe-card.txt", "Sourdough starter refreshed with rye flour every Sunday morning before baking loaves.");
    // A saved website page (work paper) shorter than the longest resume.
    const siteId = addPaper("about-me.txt", "Nadia Voss builds harbour telemetry tools and ferry dispatch engines.");
    write(home, (db) => {
      const { hash } = db.prepare("SELECT hash FROM documents WHERE id = ?").get(siteId) as { hash: string };
      setMeta(db, `page-url:${hash}`, "https://nadiavoss.example/about");
    });

    // Eight tailored versions of one resume, where version 5 is the longest.
    for (let v = 1; v <= 8; v += 1) {
      const extra = v === 5 ? 12 : v === 3 ? 6 : v;
      addPaper(`nadia-resume-v${v}.txt`, makeResumeVersion(v, extra));
    }

    const askedNames: string[] = [];
    const model: ModelClient = {
      model: "scripted",
      async ask(prompt) {
        askedNames.push(paperNameFrom(prompt));
        return emptyAnswer;
      },
    };

    const initial = startReading(home, model);
    expect(initial.close).toBe(7);
    expect(initial.left).toBe(4); // longest resume + website + 2 non-work papers

    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", byOwner: false, read: 4, left: 0, held: 0, close: 7, stopped: null });

    // Only version 5 (the longest resume) was sent; none of the other 7 versions were sent.
    expect(askedNames).toContain("nadia-resume-v5.txt");
    for (let v = 1; v <= 8; v += 1) {
      if (v !== 5) expect(askedNames).not.toContain(`nadia-resume-v${v}.txt`);
    }
    // Work papers (resume + website) were queued before non-work papers (verify via plan ordering).
    expect(askedNames.indexOf("nadia-resume-v5.txt")).toBeLessThan(askedNames.indexOf("garden-diary.txt"));
    expect(askedNames.indexOf("about-me.txt")).toBeLessThan(askedNames.indexOf("recipe-card.txt"));
  });

  it("AC2: given 142 papers of which 4 are held and 2 not looked at, none of the six is sent and held is 4", async () => {
    const ids: number[] = [];
    for (let i = 1; i <= 142; i += 1) {
      ids.push(addPaper(`note-${i}.txt`, `Nadia Voss logged distinct workshop milestone alpha-${i} at berth ${i}.`));
    }
    const heldIds = ids.slice(0, 4);
    const unlookedIds = ids.slice(4, 6);
    for (const id of heldIds) holdPaper(home, id);
    // Simulate 2 papers not yet looked at by checkPapers (rt-54): remove their paper_holds row.
    write(home, (db) => {
      for (const id of unlookedIds) db.prepare("DELETE FROM paper_holds WHERE document_id = ?").run(id);
    });

    const script: Line[] = Array.from({ length: 150 }, () => emptyAnswer);
    const model = fakeModel(script);

    startReading(home, model);
    const done = await waitForReading(home);

    expect(done).toMatchObject({ state: "done", read: 136, left: 0, held: 4, close: 0, stopped: null });
    expect(model.asked).toHaveLength(136);
    const askedNames = new Set(model.asked.map(paperNameFrom));
    for (let i = 1; i <= 6; i += 1) {
      expect(askedNames.has(`note-${i}.txt`)).toBe(false);
    }
  });

  it("AC3: given a reading at paper 38, when the server stops and starts, it goes on at paper 39 and asks nothing twice", async () => {
    for (let i = 1; i <= 50; i += 1) {
      addPaper(`log-${String(i).padStart(2, "0")}.txt`, `Nadia Voss completed unique harbour trial entry ${i} on rig ${i * 7}.`);
    }
    saveModel(home, { provider: "ollama", model: "scripted-local" });

    const seenFirstRun: string[] = [];
    let reached38!: () => void;
    const at38 = new Promise<void>((resolve) => {
      reached38 = resolve;
    });
    let releaseStuck!: () => void;
    const stuckGate = new Promise<void>((resolve) => {
      releaseStuck = resolve;
    });

    const firstModel: ModelClient = {
      model: "scripted-local",
      async ask(prompt, { signal } = {}) {
        const name = paperNameFrom(prompt);
        // After 38 papers have started/completed, hold the 39th in flight until server shuts down mid-paper.
        if (seenFirstRun.length >= 38) {
          reached38();
          await new Promise<void>((resolve) => {
            if (signal?.aborted) return resolve();
            signal?.addEventListener("abort", () => resolve(), { once: true });
            void stuckGate.then(resolve);
          });
          throw new ModelError("failed", "The reading was stopped.");
        }
        seenFirstRun.push(name);
        return emptyAnswer;
      },
    };

    const server1 = await startServer({ home, port: 0, session: new Session(), demoHome: path.join(root, "demo"), modelClient: () => firstModel });
    try {
      startReading(home, firstModel);
      await at38;
      // Wait briefly so the 38 already-answered papers finish writing their read marks.
      while (readingState(home).read < 38) {
        await new Promise((r) => setTimeout(r, 10));
      }
      // Kill/close the server right in the middle of paper 39.
      releaseStuck();
      await server1.close();
    } catch (error) {
      await server1.close();
      throw error;
    }

    // Persisted reading.json kept state "going" and byOwner: false.
    const persisted = JSON.parse(fs.readFileSync(readingPath(home), "utf8")) as { state: string; byOwner: boolean; read: number };
    expect(persisted.state).toBe("going");
    expect(persisted.byOwner).toBe(false);
    expect(persisted.read).toBe(38);

    // Server restarts: resumeReading automatically picks up at paper 39 and asks nothing twice!
    const seenSecondRun: string[] = [];
    const secondModel: ModelClient = {
      model: "scripted-local",
      async ask(prompt) {
        seenSecondRun.push(paperNameFrom(prompt));
        return emptyAnswer;
      },
    };
    const server2 = await startServer({ home, port: 0, session: new Session(), demoHome: path.join(root, "demo"), modelClient: () => secondModel });
    try {
      const done = await waitForReading(home);
      expect(done).toMatchObject({ state: "done", byOwner: false, read: 50, left: 0, stopped: null });
    } finally {
      await server2.close();
    }

    expect(seenFirstRun).toHaveLength(38);
    expect(seenSecondRun).toHaveLength(12);
    // Zero overlap: nothing was asked twice!
    const firstSet = new Set(seenFirstRun);
    for (const name of seenSecondRun) {
      expect(firstSet.has(name)).toBe(false);
    }
    expect(new Set([...seenFirstRun, ...seenSecondRun]).size).toBe(50);
  });

  it("AC4: given the owner pressed Stop at paper 38, when the server starts again, it stays stopped with byOwner true", async () => {
    for (let i = 1; i <= 50; i += 1) {
      addPaper(`sheet-${String(i).padStart(2, "0")}.txt`, `Nadia Voss verified unique crane calibration sheet ${i} at quay ${i * 3}.`);
    }
    saveModel(home, { provider: "ollama", model: "scripted-local" });

    let answered = 0;
    let reached38!: () => void;
    const at38 = new Promise<void>((resolve) => {
      reached38 = resolve;
    });

    const firstModel: ModelClient = {
      model: "scripted-local",
      async ask(_prompt, { signal } = {}) {
        if (answered >= 38) {
          reached38();
          await new Promise<void>((resolve) => {
            if (signal?.aborted) return resolve();
            signal?.addEventListener("abort", () => resolve(), { once: true });
          });
          throw new ModelError("failed", "Stopped.");
        }
        answered += 1;
        return emptyAnswer;
      },
    };

    const server1 = await startServer({ home, port: 0, session: new Session(), demoHome: path.join(root, "demo"), modelClient: () => firstModel });
    try {
      startReading(home, firstModel);
      await at38;
      while (readingState(home).read < 38) {
        await new Promise((r) => setTimeout(r, 10));
      }
      const stopped = stopReading(home);
      expect(stopped.state).toBe("stopped");
      expect(stopped.byOwner).toBe(true);
      await waitForReading(home);
    } finally {
      await server1.close();
    }

    const secondModel = fakeModel([emptyAnswer]);
    const server2 = await startServer({ home, port: 0, session: new Session(), demoHome: path.join(root, "demo"), modelClient: () => secondModel });
    try {
      // Give the event loop a tick to be certain nothing resumed.
      await new Promise((r) => setTimeout(r, 50));
      const state = readingState(home);
      expect(state.state).toBe("stopped");
      expect(state.byOwner).toBe(true);
      expect(state.read).toBe(38);
      expect(state.left).toBe(12);
      expect(secondModel.asked).toHaveLength(0);
    } finally {
      await server2.close();
    }
  });

  it("AC5: on too_many sets state limit with plain words, keeps findings, retries one paper on schedule, and resumes on Go on", async () => {
    for (let i = 1; i <= 6; i += 1) {
      addPaper(`skill-${i}.txt`, `Nadia Voss mastered maritime craft Forge${i} at Bramwell Foundry.`);
    }

    let calls = 0;
    let allow = false;
    const asked: string[] = [];
    const model: ModelClient = {
      model: "scripted",
      async ask(prompt) {
        asked.push(paperNameFrom(prompt));
        calls += 1;
        // Let the first 2 papers succeed with real suggestions, then return too_many until `allow` flips true.
        if (calls <= 2 || allow) {
          const m = /Nadia Voss mastered maritime craft (Forge\d+) at Bramwell Foundry\./.exec(prompt);
          return JSON.stringify({
            suggestions: m ? [{ do: "fact", kind: "skill", name: m[1], passage: m[0] }] : [],
            ties: [],
          });
        }
        throw new ModelError("too_many", "Rate limit exceeded");
      },
    };

    startReading(home, model, { retryIntervalMs: 40 });
    const limited = await waitForReading(home);

    expect(limited.state).toBe("limit");
    expect(limited.byOwner).toBe(false);
    expect(limited.stopped).toBeTruthy();
    expect(limited.stopped!.toLowerCase()).toContain("limit");
    expect(limited.read).toBeGreaterThanOrEqual(1);
    expect(limited.left).toBeGreaterThan(0);

    // Everything found before too_many is kept in the twin!
    const keptBefore = withDb((db) => listSuggestions(db, "waiting").length);
    expect(keptBefore).toBe(limited.read);

    // Wait for one scheduled retry while still rate-limited: tries 1 paper and stays in "limit".
    const callsAtLimit = calls;
    await new Promise((r) => setTimeout(r, 70));
    expect(calls).toBeGreaterThan(callsAtLimit);
    expect(readingState(home).state).toBe("limit");

    // Lift the rate limit: the next scheduled single-paper retry succeeds and continues reading the rest!
    allow = true;
    const deadline = Date.now() + 2000;
    while (readingState(home).state !== "done" && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", read: 6, left: 0, stopped: null });
    expect(withDb((db) => listSuggestions(db, "waiting").length)).toBe(6);

    // Also verify pressing Go on (`startReading`) while in "limit" resumes immediately without waiting for the hour timer.
    const home2 = path.join(root, "twin-go-on");
    makeOwnTwin(home2, "Nadia Voss");
    activeHomes.push(home2);
    for (let i = 1; i <= 3; i += 1) {
      addPaper(`extra-${i}.txt`, `Nadia Voss mastered maritime craft Anvil${i} at Bramwell Foundry.`, home2);
    }
    let blocked = true;
    const model2: ModelClient = {
      model: "scripted",
      async ask() {
        if (blocked) throw new ModelError("too_many", "Too many requests");
        return emptyAnswer;
      },
    };
    startReading(home2, model2, { retryIntervalMs: 60 * 60 * 1000 });
    const lim2 = await waitForReading(home2);
    expect(lim2.state).toBe("limit");

    blocked = false;
    startReading(home2, model2, { retryIntervalMs: 60 * 60 * 1000 });
    const done2 = await waitForReading(home2);
    expect(done2).toMatchObject({ state: "done", read: 3, left: 0, stopped: null });
  });

  it("AC6: does not send a paper held while waiting in queue, and does not send part 2 of a paper held between parts", async () => {
    // Part A: hold a queued paper before it gets picked up by the worker pool.
    // Make 6 papers so papers 4-6 wait in the queue behind AT_ONCE=3.
    const queuedIds: number[] = [];
    for (let i = 1; i <= 6; i += 1) {
      queuedIds.push(addPaper(`queue-${i}.txt`, `Nadia Voss calibrated buoy unit ${i} for coastal survey ${i}.`));
    }
    const targetId = queuedIds[5]!; // shortest/last in queue
    let heldQueued = false;
    const askedQueued: string[] = [];
    const queueModel: ModelClient = {
      model: "scripted",
      async ask(prompt) {
        if (!heldQueued) {
          heldQueued = true;
          holdPaper(home, targetId);
        }
        askedQueued.push(paperNameFrom(prompt));
        await new Promise((r) => setTimeout(r, 15));
        return emptyAnswer;
      },
    };
    startReading(home, queueModel);
    const doneQueue = await waitForReading(home);
    expect(askedQueued).not.toContain("queue-6.txt");
    expect(doneQueue).toMatchObject({ state: "done", read: 5, left: 0, held: 1 });

    // Part B: hold a multi-part paper between part 1 and part 2.
    const home2 = path.join(root, "twin-parts");
    makeOwnTwin(home2, "Nadia Voss");
    activeHomes.push(home2);
    const longText = Array.from({ length: 350 }, (_, i) => `Nadia Voss tested sonar cable segment ${i} with Ledgerline diagnostics at Gullwing Ferries.`).join("\n");
    expect(longText.length).toBeGreaterThan(PART_CHARS);
    const multiId = addPaper("long-manual.txt", longText, home2);

    const partsSent: string[] = [];
    const multiModel: ModelClient = {
      model: "scripted",
      async ask(prompt) {
        partsSent.push(prompt);
        // Right after part 1 arrives, owner holds the paper!
        if (partsSent.length === 1) holdPaper(home2, multiId);
        return JSON.stringify({
          suggestions: [{ do: "fact", kind: "skill", name: "Ledgerline", passage: "Nadia Voss tested sonar cable segment 0 with Ledgerline diagnostics at Gullwing Ferries." }],
          ties: [],
        });
      },
    };

    startReading(home2, multiModel);
    const doneMulti = await waitForReading(home2);
    expect(partsSent).toHaveLength(1); // Part 2 was NEVER sent!
    expect(doneMulti).toMatchObject({ state: "done", read: 0, left: 0, held: 1 });
    // Nothing was written to the twin for the held paper.
    expect(withDb((db) => listSuggestions(db, "waiting").length, home2)).toBe(0);
  });

  it("AC7: msPerPaper is null at 4 papers read and a number at 5 papers read", async () => {
    for (let i = 1; i <= 5; i += 1) {
      addPaper(`timing-${i}.txt`, `Nadia Voss inspected harbour lock gate ${i} at Kestrel Works.`);
    }

    let nowMs = 1_700_000_000_000;
    const seenAtCount = new Map<number, number | null>();
    const model: ModelClient = {
      model: "scripted",
      async ask() {
        nowMs += 250;
        await new Promise((r) => setTimeout(r, 5));
        const st = readingState(home);
        seenAtCount.set(st.read, st.msPerPaper);
        return emptyAnswer;
      },
    };

    // First test with 4 papers only (exact boundary).
    const home4 = path.join(root, "twin-four");
    makeOwnTwin(home4, "Nadia Voss");
    activeHomes.push(home4);
    for (let i = 1; i <= 4; i += 1) {
      addPaper(`four-${i}.txt`, `Nadia Voss logged drydock check ${i} at Kestrel Works.`, home4);
    }
    let clock4 = 1_700_000_000_000;
    startReading(
      home4,
      {
        model: "scripted",
        async ask() {
          clock4 += 100;
          return emptyAnswer;
        },
      },
      { now: () => clock4 },
    );
    const done4 = await waitForReading(home4);
    expect(done4.read).toBe(4);
    expect(done4.msPerPaper).toBeNull();

    // Adding a 5th paper and reading it crosses the threshold -> numeric msPerPaper.
    addPaper("four-5.txt", "Nadia Voss logged drydock check 5 at Kestrel Works.", home4);
    startReading(
      home4,
      {
        model: "scripted",
        async ask() {
          clock4 += 100;
          return emptyAnswer;
        },
      },
      { now: () => clock4 },
    );
    const done5From4 = await waitForReading(home4);
    expect(done5From4.read).toBe(5);
    expect(typeof done5From4.msPerPaper).toBe("number");
    expect(done5From4.msPerPaper).toBeGreaterThanOrEqual(0);

    // Also verify a single 5-paper run yields numeric msPerPaper at completion.
    startReading(home, model, { now: () => nowMs });
    const done5 = await waitForReading(home);
    expect(done5.read).toBe(5);
    expect(typeof done5.msPerPaper).toBe("number");
    for (const [count, val] of seenAtCount) {
      if (count < 5) expect(val).toBeNull();
    }
  });

  it("AC8: never auto-starts the first time, and finished reading runs a pass silently with PASSES_OPEN true", async () => {
    expect(PASSES_OPEN).toBe(true);
    addPaper("cert-note.txt", "Nadia Voss earned Harbour Rigging certification from Maritime Guild in 2021.");

    // resumeReading before any reading was ever started does nothing.
    const spyModel = fakeModel([emptyAnswer]);
    resumeReading(home, spyModel);
    await new Promise((r) => setTimeout(r, 30));
    expect(spyModel.asked).toHaveLength(0);
    expect(fs.existsSync(readingPath(home))).toBe(false);

    // Complete a reading with passes open: follow-on pass runs cleanly without error.
    startReading(home, fakeModel([emptyAnswer]));
    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", read: 1, left: 0, stopped: null });

    const passes = withDb((db) => db.prepare("SELECT COUNT(*) AS n FROM auto_passes").get() as { n: number });
    expect(passes.n).toBe(1);
  });

  it("runs a follow-on pass when reading finishes and automatic acceptance is on, and skips when turned off (rt-28b)", async () => {
    for (const label of ["one", "two"]) {
      const text = `Nadia Voss served as Dock Master at Gullwing Ferries (${label}).`;
      const docId = addPaper(`dock-${label}.txt`, text);
      suggest(home, {
        source: `sosia:document/${docId}`,
        change: { do: "fact", kind: "role", name: "Dock Master", employer: "Gullwing Ferries" },
        passage: text,
      });
    }

    // Off: reading finishes cleanly, no pass runs.
    setAuto(home, { enabled: false }, { open: true });
    startReading(home, fakeModel([emptyAnswer, emptyAnswer]), {
      runPass: (h, o) => runAuto(h, { open: true, ...(o?.stop ? { stop: o.stop } : {}) }),
    });
    const doneOff = await waitForReading(home);
    expect(doneOff.state).toBe("done");
    expect((withDb((db) => db.prepare("SELECT COUNT(*) AS n FROM auto_passes").get()) as { n: number }).n).toBe(0);

    // On: a new paper finishes reading and the follow-on pass runs and takes the eligible line.
    addPaper("dock-three.txt", "Nadia Voss kept harbour logs at Gullwing Ferries.");
    setAuto(home, { enabled: true }, { open: true });
    startReading(home, fakeModel([emptyAnswer]), {
      runPass: (h, o) => runAuto(h, { open: true, ...(o?.stop ? { stop: o.stop } : {}) }),
    });
    const doneOn = await waitForReading(home);
    expect(doneOn.state).toBe("done");
    const passes = withDb((db) => db.prepare("SELECT accepted_count AS taken, status FROM auto_passes ORDER BY id").all()) as Array<{
      taken: number;
      status: string;
    }>;
    expect(passes).toEqual([{ taken: 1, status: "done" }]);
  });

  it("AC9: reading.json holds no paper name or word, and no backup includes reading.json or .reading.lock", async () => {
    const secretFileName = "unique-paper-cobalt-991.txt";
    const secretWord = "ZirconiumHarbourBeacon7741";
    addPaper(secretFileName, `Nadia Voss engineered ${secretWord} at Bramwell Foundry.`);

    startReading(home, fakeModel([emptyAnswer]));
    const done = await waitForReading(home);
    expect(done.state).toBe("done");

    const raw = fs.readFileSync(readingPath(home), "utf8");
    expect(raw).not.toContain(secretFileName);
    expect(raw).not.toContain("cobalt-991");
    expect(raw).not.toContain(secretWord);
    expect(raw).not.toContain("Bramwell");
    expect(raw).not.toContain("Nadia");

    // Verify JSON keys are strictly counts, states, and times.
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual([
      "byOwner",
      "close",
      "elapsedMs",
      "held",
      "left",
      "measured",
      "msPerPaper",
      "read",
      "startedAt",
      "state",
      "stopped",
      "updatedAt",
    ]);

    // Verify LEFT_OUT names reading.json and no backup includes reading.json or .reading.lock.
    expect(LEFT_OUT.map((item) => item.what)).toContain(READING_FILE);
    const backupFile = path.join(root, "check.sosia");
    await makeBackup({ home, to: backupFile });
    const filesInBackup = readBackupList(backupFile);
    expect(filesInBackup).toContain("twin.db");
    expect(filesInBackup).not.toContain(READING_FILE);
    expect(filesInBackup).not.toContain(READING_LOCK_FILE);
  });

  it("AC10: refuses a copy of GigRadar (mirror) with MirrorError and sends nothing", () => {
    const mirror = path.join(root, "mirror");
    makeDemo({ home: mirror, mode: "mirror" });
    activeHomes.push(mirror);
    const model = fakeModel([emptyAnswer]);

    expect(() => startReading(mirror, model)).toThrow(MirrorError);
    expect(model.asked).toEqual([]);
    expect(fs.existsSync(readingPath(mirror))).toBe(false);
  });

  it("AC11: pressing start twice runs only one reading", async () => {
    for (let i = 1; i <= 6; i += 1) {
      addPaper(`dup-start-${i}.txt`, `Nadia Voss drafted distinct harbour protocol ${i} for Gullwing Ferries.`);
    }
    const asked: string[] = [];
    const model: ModelClient = {
      model: "scripted",
      async ask(prompt) {
        asked.push(paperNameFrom(prompt));
        await new Promise((r) => setTimeout(r, 15));
        return emptyAnswer;
      },
    };

    const first = startReading(home, model);
    const second = startReading(home, model);
    expect(first.state).toBe("going");
    expect(second.state).toBe("going");

    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", read: 6, left: 0 });
    expect(asked).toHaveLength(6);
    expect(new Set(asked).size).toBe(6);
  });

  it("handles disk-full write error for reading.json without crashing and keeps reading", async () => {
    for (let i = 1; i <= 4; i += 1) {
      addPaper(`disk-${i}.txt`, `Nadia Voss built unique valve controller ${i} at Kestrel Works.`);
    }
    const enospc = Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
    const model = fakeModel(Array.from({ length: 4 }, () => emptyAnswer));

    startReading(home, model, {
      writeStateFile: () => {
        throw enospc;
      },
    });
    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", read: 4, left: 0, stopped: null });
    expect(model.asked).toHaveLength(4);
  });

  it("clears in-memory reading state when a paper is forgotten", async () => {
    const id1 = addPaper("keep-me.txt", "Nadia Voss built harbour beacon alpha.");
    const id2 = addPaper("forget-me.txt", "Nadia Voss built harbour beacon beta.");

    startReading(home, fakeModel([emptyAnswer, emptyAnswer]));
    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", read: 2, left: 0 });

    forget(home, `sosia:document/${id2}`);
    // Live readingState reflects the forgotten document (read dropped from 2 to 1), not stale in-memory counts!
    const after = readingState(home);
    expect(after.read).toBe(1);
    expect(after.left).toBe(0);
    expect(id1).toBeGreaterThan(0);
  });

  it("enforces concurrent read lock between server reading and CLI readAll", async () => {
    for (let i = 1; i <= 4; i += 1) {
      addPaper(`lock-${i}.txt`, `Nadia Voss calibrated compass ${i} at Gullwing Ferries.`);
    }
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inFlight!: () => void;
    const started = new Promise<void>((resolve) => {
      inFlight = resolve;
    });

    const slowModel: ModelClient = {
      model: "scripted",
      async ask() {
        inFlight();
        await gate;
        return emptyAnswer;
      },
    };

    startReading(home, slowModel);
    await started;

    const cliModel = fakeModel([emptyAnswer]);
    await expect(readAll(home, cliModel)).rejects.toThrow(ReadingBusyError);
    expect(cliModel.asked).toEqual([]);

    release();
    const done = await waitForReading(home);
    expect(done.state).toBe("done");

    // Reverse direction: CLI readAll holds .reading.lock -> startReading refuses with ReadingBusyError.
    const home2 = path.join(root, "twin-cli-first");
    makeOwnTwin(home2, "Nadia Voss");
    activeHomes.push(home2);
    addPaper("cli-1.txt", "Nadia Voss calibrated barometer at Gullwing Ferries.", home2);
    let releaseCli!: () => void;
    const cliGate = new Promise<void>((resolve) => {
      releaseCli = resolve;
    });
    let cliStarted!: () => void;
    const cliInFlight = new Promise<void>((resolve) => {
      cliStarted = resolve;
    });
    const cliPromise = readAll(home2, {
      model: "scripted",
      async ask() {
        cliStarted();
        await cliGate;
        return emptyAnswer;
      },
    });
    await cliInFlight;
    const serverModel = fakeModel([emptyAnswer]);
    expect(() => startReading(home2, serverModel)).toThrow(ReadingBusyError);
    expect(serverModel.asked).toEqual([]);
    releaseCli();
    await cliPromise;
  });

  it("resumes scheduled single-paper retry after server restart in limit state", async () => {
    for (let i = 1; i <= 3; i += 1) {
      addPaper(`lim-restart-${i}.txt`, `Nadia Voss built beacon module ${i} at Kestrel Works.`);
    }
    let blocked = true;
    const model: ModelClient = {
      model: "scripted",
      async ask() {
        if (blocked) throw new ModelError("too_many", "Rate limit");
        return emptyAnswer;
      },
    };
    startReading(home, model, { retryIntervalMs: 50 });
    const limited = await waitForReading(home);
    expect(limited.state).toBe("limit");

    // Simulate server shutdown while waiting in "limit" state.
    await shutdownReading(home);
    const persisted = JSON.parse(fs.readFileSync(readingPath(home), "utf8")) as { state: string; byOwner: boolean };
    expect(persisted.state).toBe("limit");
    expect(persisted.byOwner).toBe(false);

    // Server restarts with limit lifted: resumeReading schedules retry and finishes all 3 papers!
    blocked = false;
    resumeReading(home, model, { retryIntervalMs: 25 });
    const deadline = Date.now() + 2000;
    while (readingState(home).state !== "done" && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", read: 3, left: 0, stopped: null });
  });

  it("allows a backup to run beside an active reading without including reading.json or .reading.lock", async () => {
    for (let i = 1; i <= 6; i += 1) {
      addPaper(`beside-${i}.txt`, `Nadia Voss built harbour winch ${i} at Bramwell Foundry.`);
    }
    let inProgress!: () => void;
    const started = new Promise<void>((resolve) => {
      inProgress = resolve;
    });
    // It answers once the backup is there: a paper that wants to be written meanwhile finds the twin busy, and three in a row stop the reading.
    let backedUp!: () => void;
    const backup = new Promise<void>((resolve) => {
      backedUp = resolve;
    });
    const slowModel: ModelClient = {
      model: "scripted",
      async ask() {
        inProgress();
        await backup;
        return emptyAnswer;
      },
    };

    startReading(home, slowModel);
    await started;

    const backupFile = path.join(root, "live-backup.sosia");
    await makeBackup({ home, to: backupFile }).finally(backedUp);
    const filesInBackup = readBackupList(backupFile);
    expect(filesInBackup).toContain("twin.db");
    expect(filesInBackup).not.toContain(READING_FILE);
    expect(filesInBackup).not.toContain(READING_LOCK_FILE);

    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", read: 6, left: 0 });
  });

  it("orders 600 papers quickly in planToRead", () => {
    // Bulk insert 600 distinct papers directly inside one transaction to benchmark planToRead cleanly.
    write(home, (db) => {
      const insertDoc = db.prepare("INSERT INTO documents (name, hash, text, added_at) VALUES (?, ?, ?, ?)");
      const insertHold = db.prepare('INSERT INTO paper_holds (document_id, state, "by", reason, rule, looked_at) VALUES (?, \'free\', \'words\', NULL, \'1\', ?)');
      const now = "2026-06-01T00:00:00.000Z";
      for (let i = 1; i <= 600; i += 1) {
        const isWork = i % 20 === 0;
        const name = isWork ? `nadia-resume-${i}.txt` : `bench-paper-${i}.txt`;
        const text = `Nadia Voss authored unique technical specification number ${i} for coastal station ${i * 13} with module key alpha-${i} and gauge ${i % 17}.`;
        const hash = String(i).padStart(64, "0");
        const id = Number(insertDoc.run(name, hash, text, now).lastInsertRowid);
        insertHold.run(id, now);
      }
    });

    const t0 = performance.now();
    const plan = withDb((db) => planToRead(db));
    const elapsedMs = performance.now() - t0;

    expect(plan.waiting).toHaveLength(600);
    // All 30 work papers come first.
    expect(plan.waiting.slice(0, 30).every((p) => p.work)).toBe(true);
    expect(plan.waiting.slice(30).every((p) => !p.work)).toBe(true);
    // Fast: well under 2 seconds even on a loaded machine (typically <100ms).
    expect(elapsedMs).toBeLessThan(2000);
  });

  it("allows immediate stopReading -> startReading while prior runner is unwinding, without ReadingBusyError or clobbered state", async () => {
    for (let i = 1; i <= 5; i += 1) {
      addPaper(`unwind-${i}.txt`, `Nadia Voss checked distinct rudder assembly ${i} at Gullwing Ferries.`);
    }

    let inFlight!: () => void;
    const started = new Promise<void>((resolve) => {
      inFlight = resolve;
    });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const slowModel: ModelClient = {
      model: "scripted",
      async ask() {
        inFlight();
        // Deliberately ignore abort until firstGate resolves so runner1 stays unwinding and holds .reading.lock.
        await firstGate;
        throw new ModelError("failed", "Cancelled.");
      },
    };

    const fastAsked: string[] = [];
    const fastModel: ModelClient = {
      model: "scripted",
      async ask(prompt) {
        fastAsked.push(paperNameFrom(prompt));
        return emptyAnswer;
      },
    };

    startReading(home, slowModel);
    await started;

    const stopped = stopReading(home);
    expect(stopped.state).toBe("stopped");
    expect(stopped.byOwner).toBe(true);

    // Immediately press Go on while runner1 is still unwinding and holding .reading.lock!
    const resumed = startReading(home, fastModel);
    expect(resumed.state).toBe("going");
    expect(resumed.byOwner).toBe(false);

    // Unblock runner1 so it finishes unwinding after runner2 has already superseded it.
    releaseFirst();

    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", byOwner: false, read: 5, left: 0, stopped: null });
    expect(fastAsked).toHaveLength(5);

    const persisted = JSON.parse(fs.readFileSync(readingPath(home), "utf8")) as { state: string; byOwner: boolean; read: number };
    expect(persisted).toMatchObject({ state: "done", byOwner: false, read: 5 });
  });

  it("allows startReading on newly added papers while runFollowOnPass is still in flight", async () => {
    addPaper("first-pass-paper.txt", "Nadia Voss inspected coastal lighthouse lens alpha at Bramwell Foundry.");

    let inPass!: () => void;
    const passStarted = new Promise<void>((resolve) => {
      inPass = resolve;
    });
    let releasePass!: () => void;
    const passGate = new Promise<void>((resolve) => {
      releasePass = resolve;
    });

    startReading(home, fakeModel([emptyAnswer]), {
      runPass: async () => {
        inPass();
        await passGate;
      },
    });
    await passStarted;

    // Reading is done and lock released even though runFollowOnPass is still waiting.
    expect(readingState(home).state).toBe("done");

    // Add a new paper and immediately call startReading while the follow-on pass is still running!
    addPaper("second-pass-paper.txt", "Nadia Voss inspected coastal lighthouse lens beta at Bramwell Foundry.");
    const secondModel = fakeModel([emptyAnswer]);
    const restarted = startReading(home, secondModel);
    expect(restarted.state).toBe("going");
    expect(restarted.left).toBe(1);

    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", read: 2, left: 0, stopped: null });
    expect(secondModel.asked).toHaveLength(1);

    releasePass();
  });

  it("refreshes live counts in readingState(home) when idle (done, stopped, limit) after add, hold, release, or CLI readAll", async () => {
    // 1. After "done": add 2 papers, hold 1, release it, then read via CLI readAll.
    addPaper("live-1.txt", "Nadia Voss logged drydock milestone alpha at Kestrel Works.");
    startReading(home, fakeModel([emptyAnswer]));
    expect(await waitForReading(home)).toMatchObject({ state: "done", read: 1, left: 0, held: 0, close: 0 });

    const id2 = addPaper("live-2.txt", "Nadia Voss logged drydock milestone beta at Kestrel Works.");
    addPaper("live-3.txt", "Nadia Voss logged drydock milestone gamma at Kestrel Works.");
    holdPaper(home, id2);
    expect(readingState(home)).toMatchObject({ state: "done", read: 1, left: 1, held: 1, close: 0 });

    releasePaper(home, id2);
    expect(readingState(home)).toMatchObject({ state: "done", read: 1, left: 2, held: 0, close: 0 });

    await readAll(home, fakeModel([emptyAnswer, emptyAnswer]));
    expect(readingState(home)).toMatchObject({ state: "done", read: 3, left: 0, held: 0, close: 0 });

    // 2. After "stopped": add and hold papers, verify live counts.
    const homeStopped = path.join(root, "twin-live-stopped");
    makeOwnTwin(homeStopped, "Nadia Voss");
    activeHomes.push(homeStopped);
    const s1 = addPaper("stop-1.txt", "Nadia Voss logged turbine test one at Kestrel Works.", homeStopped);
    startReading(homeStopped, {
      model: "scripted",
      async ask() {
        throw new ModelError("offline", "Offline");
      },
    });
    expect((await waitForReading(homeStopped)).state).toBe("stopped");
    const s2 = addPaper("stop-2.txt", "Nadia Voss logged turbine test two at Kestrel Works.", homeStopped);
    holdPaper(homeStopped, s1);
    expect(readingState(homeStopped)).toMatchObject({ state: "stopped", read: 0, left: 1, held: 1 });
    releasePaper(homeStopped, s1);
    expect(readingState(homeStopped)).toMatchObject({ state: "stopped", read: 0, left: 2, held: 0 });
    expect(s2).toBeGreaterThan(0);

    // 3. While in "limit": add paper, hold paper, and run CLI readAll -> live counts update immediately.
    const homeLimit = path.join(root, "twin-live-limit");
    makeOwnTwin(homeLimit, "Nadia Voss");
    activeHomes.push(homeLimit);
    const l1 = addPaper("lim-1.txt", "Nadia Voss logged anchor check one at Kestrel Works.", homeLimit);
    startReading(
      homeLimit,
      {
        model: "scripted",
        async ask() {
          throw new ModelError("too_many", "Rate limit");
        },
      },
      { retryIntervalMs: 60 * 60 * 1000 },
    );
    expect((await waitForReading(homeLimit)).state).toBe("limit");

    const l2 = addPaper("lim-2.txt", "Nadia Voss logged anchor check two at Kestrel Works.", homeLimit);
    holdPaper(homeLimit, l1);
    expect(readingState(homeLimit)).toMatchObject({ state: "limit", read: 0, left: 1, held: 1 });
    await readAll(homeLimit, fakeModel([emptyAnswer]));
    expect(readingState(homeLimit)).toMatchObject({ state: "limit", read: 1, left: 0, held: 1 });
    releasePaper(homeLimit, l1);
    expect(readingState(homeLimit)).toMatchObject({ state: "limit", read: 1, left: 1, held: 0 });
    expect(l2).toBeGreaterThan(0);
  });

  it("preserves done state when stopReading(home) is called on an already-done reading", async () => {
    addPaper("already-done.txt", "Nadia Voss inspected breakwater seawall alpha at Bramwell Foundry.");
    startReading(home, fakeModel([emptyAnswer]));
    expect(await waitForReading(home)).toMatchObject({ state: "done", byOwner: false, read: 1, left: 0 });

    // With idle runner still in memory:
    const afterInMem = stopReading(home);
    expect(afterInMem).toMatchObject({ state: "done", byOwner: false, read: 1, left: 0 });
    expect(JSON.parse(fs.readFileSync(readingPath(home), "utf8"))).toMatchObject({ state: "done", byOwner: false });

    // After shutdownReading (no in-memory runner, only reading.json on disk):
    await shutdownReading(home);
    const afterDiskOnly = stopReading(home);
    expect(afterDiskOnly).toMatchObject({ state: "done", byOwner: false, read: 1, left: 0 });
    expect(JSON.parse(fs.readFileSync(readingPath(home), "utf8"))).toMatchObject({ state: "done", byOwner: false });
  });

  it("resumes reading when POST /api/restore?replace=1 fails before replacing the twin", async () => {
    for (let i = 1; i <= 5; i += 1) {
      addPaper(`restore-fail-${i}.txt`, `Nadia Voss logged harbour fender check ${i} at Gullwing Ferries.`);
    }
    saveModel(home, { provider: "ollama", model: "scripted-local" });

    let pauseFirst = true;
    let firstStarted!: () => void;
    const inFlight = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });
    const model: ModelClient = {
      model: "scripted-local",
      async ask(_prompt, { signal } = {}) {
        if (pauseFirst) {
          firstStarted();
          await new Promise<void>((resolve) => {
            if (signal?.aborted) return resolve();
            signal?.addEventListener("abort", () => resolve(), { once: true });
          });
          throw new ModelError("failed", "Paused for restore.");
        }
        return emptyAnswer;
      },
    };

    const session = new Session();
    const server = await startServer({
      home,
      port: 0,
      session,
      demoHome: path.join(root, "demo"),
      modelClient: () => model,
    });
    try {
      const base = new URL(server.url).origin;
      const { key } = (await fetch(`${base}/api/start`, {
        method: "POST",
        headers: { Origin: base, "Content-Type": "application/json" },
        body: JSON.stringify({ code: session.pageCode }),
      }).then((r) => r.json())) as { key: string };

      startReading(home, model);
      await inFlight;

      // After restore shuts down reading, let resumed calls finish immediately.
      pauseFirst = false;
      const res = await fetch(`${base}/api/restore?replace=1`, {
        method: "POST",
        headers: { Origin: base, "Content-Type": "application/octet-stream", Authorization: `Bearer ${key}` },
        body: Buffer.from("not a valid sosia backup"),
      });
      expect(res.status).toBe(400);

      // Reading should have automatically resumed on the untouched twin and finish all 5 papers!
      const deadline = Date.now() + 3000;
      while (readingState(home).state !== "done" && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 20));
      }
      const done = await waitForReading(home);
      expect(done).toMatchObject({ state: "done", byOwner: false, read: 5, left: 0, stopped: null });
    } finally {
      await server.close();
    }
  });

  it("reads shorter free sibling when the longest paper in a familiesOf family is held (D48 / Item 1)", async () => {
    const longestId = addPaper("nadia-resume-long.txt", makeResumeVersion(1, 10));
    addPaper("nadia-resume-short.txt", makeResumeVersion(2, 2));
    holdPaper(home, longestId);

    const askedNames: string[] = [];
    const model: ModelClient = {
      model: "scripted",
      async ask(prompt) {
        askedNames.push(paperNameFrom(prompt));
        return emptyAnswer;
      },
    };

    startReading(home, model);
    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", read: 1, left: 0, held: 1, close: 0, stopped: null });
    expect(askedNames).toEqual(["nadia-resume-short.txt"]);
  });

  it("recovers cleanly from a stale .reading.lock left by a dead PID", async () => {
    addPaper("stale-lock-paper.txt", "Nadia Voss inspected foghorn valve alpha at Gullwing Ferries.");
    const gone = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" });
    const deadPid = Number(gone.stdout);
    fs.writeFileSync(
      readingLockPath(home),
      JSON.stringify({ by: "cli", pid: deadPid, since: "2026-01-01T00:00:00.000Z" }),
      { mode: 0o600 },
    );

    expect(readingLockHolder(home)).toBeNull();
    startReading(home, fakeModel([emptyAnswer]));
    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", read: 1, left: 0, stopped: null });
    expect(fs.existsSync(readingLockPath(home))).toBe(false);
  });

  it("writes reading.json with 0600 file permissions", async () => {
    addPaper("mode-check.txt", "Nadia Voss verified harbour lock key schedule at Bramwell Foundry.");
    startReading(home, fakeModel([emptyAnswer]));
    await waitForReading(home);
    const mode = fs.statSync(readingPath(home)).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  it("never upgrades, reads, or triggers runAuto on an older-format twin (user_version < TWIN_FORMAT)", async () => {
    addPaper("older-format-paper.txt", "Nadia Voss logged drydock valve alpha at Kestrel Works.");
    const oldFormat = TWIN_FORMAT - 1;
    expect(oldFormat).toBeLessThan(TWIN_FORMAT);

    // Downgrade user_version directly on twin.db and plant a resumable reading.json.
    const rawDb = new DatabaseSync(twinDbPath(home));
    try {
      rawDb.exec(`PRAGMA user_version = ${oldFormat}`);
    } finally {
      rawDb.close();
    }
    fs.writeFileSync(
      readingPath(home),
      JSON.stringify({
        state: "going",
        byOwner: false,
        read: 0,
        left: 1,
        held: 0,
        close: 0,
        msPerPaper: null,
        stopped: null,
        startedAt: "2026-06-01T00:00:00.000Z",
        updatedAt: "2026-06-01T00:00:00.000Z",
        elapsedMs: 0,
        measured: 0,
      }),
      { mode: 0o600 },
    );

    const model = fakeModel([emptyAnswer]);
    let passCalled = 0;
    resumeReading(home, model, {
      runPass: async () => {
        passCalled += 1;
      },
    });
    await new Promise((r) => setTimeout(r, 50));

    expect(model.asked).toHaveLength(0);
    expect(passCalled).toBe(0);

    // Confirm user_version was never upgraded!
    const checkDb = new DatabaseSync(twinDbPath(home), { readOnly: true });
    try {
      const version = Number((checkDb.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
      expect(version).toBe(oldFormat);
    } finally {
      checkDb.close();
    }
  });

  it("closes stale running passes after POST /api/restore?replace=1 and POST /api/desktop/pick", async () => {
    // Prepare a backup whose twin has a dead-pid running pass.
    const backupSrc = path.join(root, "backup-src");
    makeOwnTwin(backupSrc, "Nadia Voss");
    write(backupSrc, (db) => {
      db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, status, pid) VALUES (?, 'careful', 1, 'running', 999999)").run(
        "2026-06-01T00:00:00.000Z",
      );
    });
    const backupFile = path.join(root, "stale-pass.sosia");
    await makeBackup({ home: backupSrc, to: backupFile });

    // Prepare a second twin for /api/desktop/pick that also has a dead-pid running pass.
    const pickedHome = path.join(root, "picked-home");
    makeOwnTwin(pickedHome, "Nadia Voss");
    write(pickedHome, (db) => {
      db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, status, pid) VALUES (?, 'careful', 1, 'running', 999999)").run(
        "2026-06-02T00:00:00.000Z",
      );
    });

    const session = new Session();
    const server = await startServer({
      home,
      session,
      desktop: {
        resolve: (h: string) => h,
        view: () => ({ override: false, login: false, background: false, menu: false }),
        pick: async () => pickedHome,
        set: () => {},
        close: () => {},
      },
    });
    try {
      const base = server.url.replace(/\/$/, "");
      const headers = { Authorization: `Bearer ${session.key}`, Origin: base };

      // 1. POST /api/restore?replace=1 must close the stale running pass in the restored twin.
      const restoreRes = await fetch(`${base}/api/restore?replace=1`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/octet-stream" },
        body: fs.readFileSync(backupFile),
      });
      expect(restoreRes.status).toBe(200);
      const restoredPass = withDb((db) =>
        db.prepare("SELECT status, finished_at FROM auto_passes").get() as { status: string; finished_at: string | null },
      );
      expect(restoredPass.status).toBe("stopped");
      expect(restoredPass.finished_at).not.toBeNull();

      // 2. POST /api/desktop/pick must close the stale running pass in the picked twin.
      const pickRes = await fetch(`${base}/api/desktop/pick`, { method: "POST", headers });
      expect(pickRes.status).toBe(200);
      const pickedDb = openTwin(pickedHome);
      try {
        const pickedPass = pickedDb.prepare("SELECT status, finished_at FROM auto_passes").get() as {
          status: string;
          finished_at: string | null;
        };
        expect(pickedPass.status).toBe("stopped");
        expect(pickedPass.finished_at).not.toBeNull();
      } finally {
        pickedDb.close();
      }
    } finally {
      await server.close();
    }
  });

  it("canonicalizes symlinked twin paths between reading.ts and auto-accept.ts so closeStoppedPasses/runAuto/undoAuto share one lock key", async () => {
    const linkHome = path.join(root, "home-symlink");
    fs.symlinkSync(home, linkHome);

    // Seed two distinct-family papers agreeing on a skill so a real runAuto pass has work and invokes stop().
    const d1 = addPaper(
      "nadia-resume.txt",
      "Nadia Voss — Curriculum Vitae 2025. Experience at Kestrel Works managing coastal cranes and marine hydraulics across northern ports.",
    );
    const d2 = addPaper(
      "performance-note.txt",
      "Annual review summary for Nadia Voss noting strong leadership in vessel scheduling and marine hydraulics during winter maintenance.",
    );
    suggest(
      home,
      {
        source: `sosia:document/${d1}#line=1`,
        change: { do: "fact", kind: "skill", name: "Marine Hydraulics" },
        passage: "Experience at Kestrel Works managing coastal cranes and marine hydraulics across northern ports.",
      },
      { now: "2026-06-01T00:00:00.000Z" },
    );
    suggest(
      home,
      {
        source: `sosia:document/${d2}#line=1`,
        change: { do: "fact", kind: "skill", name: "Marine Hydraulics" },
        passage: "Annual review summary for Nadia Voss noting strong leadership in vessel scheduling and marine hydraulics during winter maintenance.",
      },
      { now: "2026-06-01T00:00:00.000Z" },
    );
    write(home, (db) => {
      setMeta(db, "auto_enabled", "1");
    });

    const realHome = fs.realpathSync(home);
    let closedViaLink = -1;
    let runBusy = false;
    let undoBusy = false;

    const passPromise = runAuto(realHome, {
      open: true,
      stop: () => {
        if (closedViaLink === -1) {
          // Called while runAuto holds `running` under realHome: probing via the symlink must see the live pass!
          closedViaLink = closeStoppedPasses(linkHome);
        }
        return false;
      },
    });
    try {
      await runAuto(linkHome, { open: true });
    } catch (err) {
      if (err instanceof DecisionError) runBusy = true;
    }
    try {
      await undoAuto(linkHome, { all: true }, { open: true });
    } catch (err) {
      if (err instanceof DecisionError) undoBusy = true;
    }
    const passResult = await passPromise;
    expect(passResult.taken).toBeGreaterThan(0);
    expect(closedViaLink).toBe(0);
    expect(runBusy).toBe(true);
    expect(undoBusy).toBe(true);
  });

  it("keeps in-flight runFollowOnPass tracked across forget() and forwards stop cancellation on shutdownReading()", async () => {
    const docId = addPaper("follow-cancel.txt", "Nadia Voss inspected coastal beacon alpha at Bramwell Foundry.");

    let passStartedResolve!: () => void;
    const passStarted = new Promise<void>((resolve) => {
      passStartedResolve = resolve;
    });
    let passFinished = false;
    let sawStopTrue = false;

    startReading(home, fakeModel([emptyAnswer]), {
      runPass: async (_h, passOpts) => {
        passStartedResolve();
        const deadline = Date.now() + 2000;
        while (!passOpts?.stop?.() && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 10));
        }
        sawStopTrue = Boolean(passOpts?.stop?.());
        passFinished = true;
      },
    });
    await passStarted;

    // Forgetting a document while runFollowOnPass is running must NOT detach the runner from shutdownReading.
    forget(home, `sosia:document/${docId}`);

    // shutdownReading must forward stop() -> true AND wait until runFollowOnPass exits before resolving.
    await shutdownReading(home);
    expect(sawStopTrue).toBe(true);
    expect(passFinished).toBe(true);
  });
});
