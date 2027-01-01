// Reading all papers in the server (rt-73, PANT-4868).
// Made-up people, firms, papers and scripted models only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { PASSES_OPEN } from "../auto-accept.ts";
import { LEFT_OUT, makeBackup, readBackupList } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { makeOwnTwin } from "../first-run.ts";
import { forget } from "../forget.ts";
import { openTwin, setMeta } from "../home.ts";
import { planToRead, readAll, READING_LOCK_FILE, ReadingBusyError } from "../material/read-all.ts";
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
import { holdPaper } from "../paper-hold.ts";
import { addDocument, listSuggestions, MirrorError, write } from "../record.ts";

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

  it("AC8: finished reading with passes shut runs no pass and shows no error; never auto-starts the first time", async () => {
    expect(PASSES_OPEN).toBe(false);
    addPaper("cert-note.txt", "Nadia Voss earned Harbour Rigging certification from Maritime Guild in 2021.");

    // resumeReading before any reading was ever started does nothing.
    const spyModel = fakeModel([emptyAnswer]);
    resumeReading(home, spyModel);
    await new Promise((r) => setTimeout(r, 30));
    expect(spyModel.asked).toHaveLength(0);
    expect(fs.existsSync(readingPath(home))).toBe(false);

    // Complete a reading with passes shut: runAuto throws NotYetError and is silently swallowed.
    startReading(home, fakeModel([emptyAnswer]));
    const done = await waitForReading(home);
    expect(done).toMatchObject({ state: "done", read: 1, left: 0, stopped: null });

    const passes = withDb((db) => db.prepare("SELECT COUNT(*) AS n FROM auto_passes").get() as { n: number });
    expect(passes.n).toBe(0);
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
    const slowModel: ModelClient = {
      model: "scripted",
      async ask() {
        inProgress();
        await new Promise((r) => setTimeout(r, 25));
        return emptyAnswer;
      },
    };

    startReading(home, slowModel);
    await started;

    const backupFile = path.join(root, "live-backup.sosia");
    await makeBackup({ home, to: backupFile });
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
});
