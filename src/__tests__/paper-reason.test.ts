// Papers held by their words, and the first look after an upgrade (rt-54b).
// Every person, firm, hospital and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import { makeOwnTwin } from "../first-run.ts";
import { forget } from "../forget.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { evidenceHold, holdEvidence, indexEvidence } from "../held.ts";
import { openTwin, setMeta, twinDbPath } from "../home.ts";
import { readAll } from "../material/read-all.ts";
import { readDocument } from "../material/suggest.ts";
import type { ModelClient } from "../model/client.ts";
import { documentLookedAt, lookedAtDocuments } from "../paper-held.ts";
import {
  checkPapers,
  documentHeld,
  holdPaper,
  PAPER_HOLD_RULE,
  paperLook,
  paperReason,
  releasePaper,
  type PaperLookProgress,
} from "../paper-hold.ts";
import { addCommit, addDocument, addFile, addText, write } from "../record.ts";
import { find } from "../twin.ts";

const AT = { now: "2026-07-01T10:00:00.000Z" };
const OWNER = "Marlo Quill";

let root: string;
let home: string;
let server: AppServer | null = null;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-paper-reason-"));
  home = path.join(root, "twin");
  makeOwnTwin(home, OWNER);
});

afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(root, { recursive: true, force: true });
});

const read = <T>(work: (db: DatabaseSync) => T): T => {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
};

const holdRow = (id: number) =>
  read((db) => db.prepare("SELECT * FROM paper_holds WHERE document_id = ?").get(id) as Record<string, unknown> | undefined);

/** Inserts a document directly via SQL with no paper_holds row, as an upgraded twin has before the first look. */
function insertUnchecked(name: string, text: string): number {
  return write(home, (db) => {
    const hash = `unchecked-${Math.random().toString(16).slice(2)}-${name}`;
    return Number(
      db.prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, NULL, ?, ?)").run(name, hash, text, AT.now)
        .lastInsertRowid,
    );
  });
}

function scriptedModel(): ModelClient & { asked: string[] } {
  const asked: string[] = [];
  return {
    model: "scripted",
    asked,
    async ask(prompt: string) {
      asked.push(prompt);
      return JSON.stringify({ suggestions: [] });
    },
  } as never;
}

function httpGet(port: number, route: string, key: string): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method: "GET", path: route, headers: { host: `127.0.0.1:${port}`, authorization: `Bearer ${key}` } },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(body) }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

function httpPost(port: number, route: string, body: unknown): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: "POST",
        path: route,
        headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, "content-type": "application/json" },
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(data) }));
      },
    );
    req.on("error", reject);
    req.write(JSON.stringify(body));
    req.end();
  });
}

async function waitUntil(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error("Timed out waiting for paper look to finish");
}

const LAB_RESULT = [
  "Alderbrook Clinical Lab",
  "Patient: Marlo Quill",
  "Specimen: Whole Blood",
  "Hemoglobin: 14.3 g/dL (Reference range: 13.5 - 17.5)",
  "Fasting Glucose: 91 mg/dL",
].join("\n");

const TAX_FORM = [
  "Form W-2 Wage and Tax Statement 2025",
  "Employer identification number (EIN): 00-1234567",
  "Employee: Marlo Quill",
  "Wages, tips, other compensation: 84,500.00",
  "Federal income tax withheld: 14,120.00",
].join("\n");

const LEGAL_DOC = [
  "SETTLEMENT AGREEMENT AND RELEASE OF CLAIMS",
  "This Agreement is entered into between Gullwing Ferries and Marlo Quill.",
  "In witness whereof, the parties hereby agree to the terms of this release of claims.",
].join("\n");

const ROBIN_PAPER = [
  "Robin Vale",
  "Senior Systems Engineer",
  "",
  "Experience",
  "Lead Engineer, Harbourline Systems, 2019 - 2025",
  "Built scheduling pipelines in TypeScript and SQL.",
].join("\n");

const HOSPITAL_RESUME = [
  "Marlo Quill",
  "Systems Engineer",
  "",
  "Experience",
  "Systems Engineer, Alderbrook General Hospital, 2018 - 2022",
  "Built internal staff rostering tools and SQL reporting pipelines.",
  "",
  "Skills",
  "TypeScript, SQL, Linux",
].join("\n");

describe("paperReason", () => {
  it("holds a made-up lab result named scan-004.txt with reason health", () => {
    expect(paperReason("scan-004.txt", LAB_RESULT, [OWNER])).toBe("health");
  });

  it("holds papers whose file name matches the health rules of load.ts", () => {
    expect(paperReason("bloodwork-2026.pdf", "Routine follow-up summary.", [OWNER])).toBe("health");
    expect(paperReason("lab_results.txt", "Everything within range.", [OWNER])).toBe("health");
  });

  it("holds a made-up tax form with reason tax", () => {
    expect(paperReason("scan-009.txt", TAX_FORM, [OWNER])).toBe("tax");
    expect(paperReason("w2-2025.pdf", "Annual statement for Marlo Quill.", [OWNER])).toBe("tax");
    expect(
      paperReason(
        "filing.txt",
        "Form 1040 U.S. Individual Income Tax Return\nFiling status: Single\nAdjusted gross income: 79,000",
        [OWNER],
      ),
    ).toBe("tax");
  });

  it("holds a made-up legal document with reason legal", () => {
    expect(paperReason("scan-012.txt", LEGAL_DOC, [OWNER])).toBe("legal");
    expect(
      paperReason(
        "notice.txt",
        "Superior Court of Alderbrook County\nCase No. 2025-CV-00912\nPlaintiff v. Defendant\nCourt Order",
        [OWNER],
      ),
    ).toBe("legal");
  });

  it("holds a paper headed with made-up Robin Vale that never names owner Marlo with reason someone_else", () => {
    expect(paperReason("resume.txt", ROBIN_PAPER, ["Marlo"])).toBe("someone_else");
    expect(paperReason("resume.txt", ROBIN_PAPER, [OWNER])).toBe("someone_else");
    expect(paperReason("cv.txt", "ROBIN VALE\n\nExperience\nStaff Engineer, Moorhen Press, 2020 - 2024", [OWNER])).toBe("someone_else");
    expect(paperReason("bio.txt", "Name: Robin Vale\nProfile: Distributed systems engineer.", [OWNER])).toBe("someone_else");
    expect(paperReason("cv.txt", "Robin Vale — Resume\n\nBuilt timetable services for Gullwing Ferries.", [OWNER])).toBe("someone_else");
  });

  it("does not mark a paper headed with Robin Vale as someone_else when it names the owner", () => {
    const letter = "Robin Vale\nReference for Marlo Quill\nMarlo built the timetable service at Gullwing Ferries.";
    expect(paperReason("reference.txt", letter, [OWNER])).toBeNull();
  });

  it("leaves Marlo's resume naming a made-up hospital as employer free or unsure (never health)", () => {
    const reason = paperReason("marlo-resume.txt", HOSPITAL_RESUME, [OWNER]);
    expect([null, "unsure"]).toContain(reason);
  });

  it("errs towards holding with unsure for ambiguous papers and transcripts", () => {
    expect(paperReason("meeting-transcript.txt", "Notes from Tuesday afternoon.", [OWNER])).toBe("unsure");
    expect(paperReason("note.txt", "Reminder: check in at Alderbrook Clinic next Tuesday morning.", [OWNER])).toBe("unsure");
    expect(paperReason("statement.txt", "Bank account number: 00012345678\nRouting number: 000987654", [OWNER])).toBe("unsure");
  });

  it("never leaves words caught by looksPrivate free", () => {
    expect(paperReason("note.txt", "Follow up on the biopsy report next week.", [OWNER])).toBe("health");
    expect(paperReason("note.txt", "Met with the therapist on Monday.", [OWNER])).toBe("health");
    expect(paperReason("note.txt", "Divorce proceedings were filed in May.", [OWNER])).toBe("legal");
    expect(paperReason("note.txt", "Custody schedule for summer.", [OWNER])).toBe("legal");
    expect(paperReason("note.txt", "Social Security Number on file.", [OWNER])).toBe("tax");
  });

  it("leaves ordinary career papers free", () => {
    expect(
      paperReason(
        "marlo-resume.txt",
        `${OWNER}\n\nExperience\nSystems developer, Gullwing Ferries, 2009 - 2012\nBuilt the timetable service on Ledgerline.`,
        [OWNER],
      ),
    ).toBeNull();
    expect(paperReason("timetable-notes.txt", "Gullwing Ferries\n\nThe timetable service ran on Ledgerline.", [OWNER])).toBeNull();
  });

  it("does not let a single generic career word exempt clinic or hospital letters from soft health holding", () => {
    expect(
      paperReason(
        "letter.txt",
        "Alderbrook Dental Clinic\nPlease contact our office coordinator to schedule your dental cleaning.",
        [OWNER],
      ),
    ).toBe("unsure");
    expect(
      paperReason(
        "billing.txt",
        "Alderbrook Hospital Billing Statement\nAccount specialist: Pat\nBalance due: $420",
        [OWNER],
      ),
    ).toBe("unsure");
    expect(
      paperReason(
        "notice.txt",
        "Alderbrook Dental Clinic\nPlease contact our office coordinator about your visit.",
        [OWNER],
      ),
    ).toBe("unsure");
    expect(
      paperReason(
        "mixed.txt",
        `${HOSPITAL_RESUME}\n\nReminder: my appointment is on Tuesday afternoon.`,
        [OWNER],
      ),
    ).toBe("unsure");
  });

  it("catches someone else's paper across ALL-CAPS surnames, middle initials, lowercase common words, and surname variants", () => {
    expect(
      paperReason("cv.txt", "MARLO VALE\n\nExperience\nStaff Engineer, Moorhen Press, 2020 - 2024", [OWNER]),
    ).toBe("someone_else");
    expect(
      paperReason("cv.txt", "Marlo J. Vale\nSenior Systems Engineer\n\nExperience\nLead Engineer, Harbourline Systems", [OWNER]),
    ).toBe("someone_else");
    expect(
      paperReason(
        "cv.txt",
        "Robin Vale\nSenior Systems Engineer\n\nLeft a mark on the industry with distributed systems.",
        ["Mark Lee"],
      ),
    ).toBe("someone_else");
    expect(
      paperReason("cv.txt", "Marlo J. Quill\nSenior Systems Engineer\n\nExperience\nLead Engineer, Harbourline Systems", [OWNER]),
    ).toBeNull();
    for (const heading of ["Robin McDonald", "Robin O'Connor", "Robin Vale-Smith", "Robin Vale, PhD"]) {
      expect(
        paperReason("cv.txt", `${heading}\nSenior Systems Engineer\n\nExperience\nLead Engineer, Harbourline Systems`, [OWNER]),
        heading,
      ).toBe("someone_else");
    }
  });

  it("stays linear-time on adversarial long whitespace and punctuation runs (no ReDoS)", () => {
    const spaces = " ".repeat(40_000);
    const inputs = [
      `patient${spaces}x`,
      `case no${spaces}!`,
      `Robin Vale${spaces}x`,
      `Name${spaces}Robin Vale`,
      `Name${":".repeat(50_000)}Robin Vale`,
      `${",".repeat(50_000)}x`,
      `${";".repeat(50_000)}Robin Vale`,
    ];
    for (const text of inputs) {
      const t0 = performance.now();
      paperReason("scan.txt", text, [OWNER]);
      expect(performance.now() - t0, text.slice(0, 12)).toBeLessThan(50);
    }
  });
});

describe("checking on add, forget, and newer rules", () => {
  it("checks papers on addDocument, addText, and addFile without touching commits", async () => {
    const lab = addDocument(home, { name: "scan-004.txt", text: LAB_RESULT }, AT);
    expect(holdRow(lab.id)).toMatchObject({ document_id: lab.id, state: "held", by: "words", reason: "health", rule: PAPER_HOLD_RULE });
    expect(read((db) => documentHeld(db, lab.id))).toBe("may be private");

    const tax = addText(home, { name: "scan-009.txt", text: TAX_FORM }, AT);
    expect(holdRow(tax.id)).toMatchObject({ document_id: tax.id, state: "held", by: "words", reason: "tax", rule: PAPER_HOLD_RULE });

    const robin = await addFile(home, { name: "candidate.txt", bytes: Buffer.from(ROBIN_PAPER) }, AT);
    expect(holdRow(robin.id)).toMatchObject({ document_id: robin.id, state: "held", by: "words", reason: "someone_else", rule: PAPER_HOLD_RULE });

    const resume = addDocument(home, { name: "marlo-resume.txt", text: HOSPITAL_RESUME }, AT);
    const resumeRow = holdRow(resume.id)!;
    expect(["free", "held"]).toContain(resumeRow.state);
    if (resumeRow.state === "held") {
      expect(resumeRow.reason).toBe("unsure");
      expect(releasePaper(home, resume.id)).toEqual({ link: resume.link, held: null });
    }
    expect(read((db) => documentHeld(db, resume.id))).toBeNull();

    // Commits are kept in documents, but are not papers and get no paper_holds row.
    addCommit(home, { hash: "a".repeat(40), name: "Fix timetable", text: "Fix timetable import" }, AT);
    const commitId = read((db) => (db.prepare("SELECT id FROM documents WHERE hash LIKE 'commit:%'").get() as { id: number }).id);
    expect(holdRow(commitId)).toBeUndefined();
  });

  it("never overwrites a paper the owner let go or held, also when checkPapers runs with a newer rule", async () => {
    const lab = addDocument(home, { name: "scan-004.txt", text: LAB_RESULT }, AT);
    expect(holdRow(lab.id)).toMatchObject({ state: "held", by: "words", reason: "health" });
    releasePaper(home, lab.id);
    expect(holdRow(lab.id)).toMatchObject({ state: "free", by: "owner", reason: null, rule: null });

    const freeDoc = addDocument(home, { name: "notes.txt", text: `${OWNER} built the harbour timetable.` }, AT);
    holdPaper(home, freeDoc.id);
    expect(holdRow(freeDoc.id)).toMatchObject({ state: "held", by: "owner", reason: "owner", rule: null });

    const wordsDoc = addDocument(home, { name: "work.txt", text: `${OWNER} wrote SQL reports at Moorhen Press.` }, AT);
    expect(holdRow(wordsDoc.id)).toMatchObject({ state: "free", by: "words", rule: PAPER_HOLD_RULE });

    const report = await checkPapers(home, { rule: "2", now: "2026-07-02T10:00:00.000Z" });
    expect(report.checked).toBe(1);
    expect(holdRow(lab.id)).toMatchObject({ state: "free", by: "owner", reason: null, rule: null });
    expect(holdRow(freeDoc.id)).toMatchObject({ state: "held", by: "owner", reason: "owner", rule: null });
    expect(holdRow(wordsDoc.id)).toMatchObject({ state: "free", by: "words", rule: "2" });
  });

  it("checks a paper again when it is forgotten and added again (even when reusing its id)", () => {
    const first = addDocument(home, { name: "scan-004.txt", text: LAB_RESULT }, AT);
    releasePaper(home, first.id);
    expect(holdRow(first.id)).toMatchObject({ state: "free", by: "owner" });

    forget(home, first.link, AT);
    expect(holdRow(first.id)).toBeUndefined();

    // A revised copy (new hash, so not blocked by the forgotten print) reuses the deleted document id and is checked fresh.
    const again = addDocument(home, { name: "scan-004.txt", text: `${LAB_RESULT}\nNotes: fasting sample.` }, AT);
    expect(again.id).toBe(first.id);
    expect(holdRow(again.id)).toMatchObject({ document_id: again.id, state: "held", by: "words", reason: "health", rule: PAPER_HOLD_RULE });
    expect(read((db) => documentHeld(db, again.id))).toBe("may be private");
  });

  it("uses the stored document name when addDocument hits an existing hash", () => {
    const text = `${OWNER} routine summary with no clinical words.`;
    const existing = addDocument(home, { name: "bloodwork-2026.pdf", text }, AT);
    // Simulate an older/unlooked document row whose stored name is health-sensitive.
    write(home, (db) => {
      db.prepare("DELETE FROM paper_holds WHERE document_id = ?").run(existing.id);
    });
    const dup = addDocument(home, { name: "plain-notes.txt", text }, AT);
    expect(dup.id).toBe(existing.id);
    expect(dup.added).toBe(false);
    expect(holdRow(existing.id)).toMatchObject({ state: "held", by: "words", reason: "health", rule: PAPER_HOLD_RULE });
  });

  it("keeps going true while overlapping checkPapers runs are still active", async () => {
    for (let i = 0; i < 6; i += 1) {
      insertUnchecked(`overlap-${i}.txt`, `${OWNER} wrote timetable note ${i} at Gullwing Ferries.`);
    }
    let goingDuringSecond = false;
    const firstAc = new AbortController();
    const first = checkPapers(home, {
      max: 1,
      signal: firstAc.signal,
      retryBusy: true,
    });
    const second = checkPapers(home, {
      retryBusy: true,
      onProgress: () => {
        if (paperLook(home).going) goingDuringSecond = true;
      },
    });
    await first;
    await second;
    expect(goingDuringSecond).toBe(true);
    expect(paperLook(home)).toEqual({ going: false, looked: 6, all: 6 });
  });
});

describe("gate for papers with no paper_holds row and the first look", () => {
  it("sends no paper without a row in readAll or readDocument", async () => {
    const a = insertUnchecked("one.txt", `${OWNER} built the timetable service.`);
    const b = insertUnchecked("two.txt", `${OWNER} wrote SQL reports.`);
    const c = insertUnchecked("scan-004.txt", LAB_RESULT);

    expect(paperLook(home)).toEqual({ going: false, looked: 0, all: 3 });

    const lookReport = await readAll(home, null);
    expect(lookReport).toMatchObject({ left: 0, questionsLeft: 0, passedOver: { held: 3 } });

    const spy = scriptedModel();
    const runReport = await readAll(home, spy);
    expect(runReport).toMatchObject({ read: 0, left: 0, passedOver: { held: 3 } });
    expect(spy.asked).toEqual([]);

    for (const id of [a, b, c]) {
      await expect(readDocument(home, id, spy)).rejects.toMatchObject({ code: "decided" });
    }
    expect(spy.asked).toEqual([]);
  });

  it("goes paper by paper, can be stopped after one paper, hides held evidence, and resumes on next app start", async () => {
    const marker = "cobaltferry91";
    const labText = `${LAB_RESULT}\nLab note: ${marker} panel completed.`;
    const first = insertUnchecked("scan-004.txt", labText);
    const second = insertUnchecked("notes-a.txt", `${OWNER} built the harbour timetable.`);
    const third = insertUnchecked("tax.txt", TAX_FORM);

    // Existing evidence quoting the lab paper before the first look.
    const evId = write(home, (db) => {
      const skill = upsertCareerNode({ kind: "skill", name: "Notes", confirmationState: "owner_confirmed" }, { db, ...AT });
      const ev = addCareerEvidence({ nodeId: skill.id }, { sourceKind: "document", source: "letter", passage: `Lab note: ${marker} panel completed.` }, { db, ...AT });
      holdEvidence(db, [ev.id]);
      indexEvidence(db);
      return ev.id;
    });

    const ac = new AbortController();
    const seen: PaperLookProgress[] = [];
    const partial = await checkPapers(home, {
      signal: ac.signal,
      now: AT.now,
      onProgress: (p) => {
        seen.push({ ...p });
        if (p.looked >= 1) ac.abort();
      },
    });
    expect(partial).toMatchObject({ checked: 1, held: 1, free: 0, stopped: true, looked: 1, all: 3 });
    expect(seen).toEqual([{ going: true, looked: 1, all: 3 }]);
    expect(holdRow(first)).toMatchObject({ state: "held", by: "words", reason: "health", rule: PAPER_HOLD_RULE });
    expect(holdRow(second)).toBeUndefined();
    expect(holdRow(third)).toBeUndefined();
    // Evidence quoting the newly held paper was hidden and removed from find_index immediately.
    expect(read((db) => evidenceHold(db, evId))).toBe("it quotes a held paper");
    expect(read((db) => find(db, marker))).toEqual([]);

    // Next app start automatically resumes and finishes the remaining two papers.
    const session = new Session();
    server = await startServer({ home, session });
    await waitUntil(() => {
      const p = paperLook(home);
      return !p.going && p.looked === 3;
    });
    expect(paperLook(home)).toEqual({ going: false, looked: 3, all: 3 });
    expect(holdRow(second)).toMatchObject({ state: "free", by: "words", reason: null, rule: PAPER_HOLD_RULE });
    expect(holdRow(third)).toMatchObject({ state: "held", by: "words", reason: "tax", rule: PAPER_HOLD_RULE });

    // Only the free paper is now eligible for readAll.
    const spy = scriptedModel();
    expect(await readAll(home, spy)).toMatchObject({ read: 1, left: 0, passedOver: { held: 2 } });
    expect(spy.asked).toHaveLength(1);
    expect(spy.asked[0]).toContain("harbour timetable");
    expect(spy.asked[0]).not.toContain(marker);
    expect(spy.asked[0]).not.toContain("W-2");
  });

  it("starts the first look cooperatively without blocking server startup or requests, and logs no paper words", async () => {
    const secretWord = "velvetlantern77";
    for (let i = 0; i < 40; i += 1) {
      insertUnchecked(`paper-${i}.txt`, `${OWNER} documented ${secretWord} item ${i} at Gullwing Ferries.`);
    }

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const session = new Session();
      const t0 = Date.now();
      server = await startServer({ home, session });
      const startMs = Date.now() - t0;
      expect(startMs).toBeLessThan(2000);

      const traded = (await httpPost(server.port, "/api/start", { code: session.pageCode })).json as { key: string };
      const statusRes = await httpGet(server.port, "/api/status", traded.key);
      expect(statusRes.status).toBe(200);

      await waitUntil(() => {
        const p = paperLook(home);
        return !p.going && p.looked === 40;
      }, 10_000);
      expect(paperLook(home)).toEqual({ going: false, looked: 40, all: 40 });

      const allLogged = [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errSpy.mock.calls].flat().join(" ");
      expect(allLogged).not.toContain(secretWord);
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it("fails closed for a free gigradar-copy or same-words duplicate whose original has no paper_holds row yet", async () => {
    // 1. Free gigradar-copy (lower id) pointing to an unlooked-at paper (higher id).
    const copy = addDocument(home, { name: "notes.txt", text: `${OWNER} kept harbour notes for the pier.` }, AT);
    const originalId = insertUnchecked("bloodwork-2026.pdf", `${OWNER} routine follow-up summary.`);
    write(home, (db) => {
      const copyHash = (db.prepare("SELECT hash FROM documents WHERE id = ?").get(copy.id) as { hash: string }).hash;
      const origHash = (db.prepare("SELECT hash FROM documents WHERE id = ?").get(originalId) as { hash: string }).hash;
      setMeta(db, `gigradar-copy:${copyHash}`, origHash);
    });

    // 2. Free same-words duplicate (lower id) of another unlooked-at paper (higher id).
    const sameText = `${OWNER} drew the evening timetable for Gullwing Ferries.`;
    const freeDup = addDocument(home, { name: "draft.txt", text: sameText }, AT);
    const uncheckedDupId = insertUnchecked("bloodwork-copy.pdf", sameText.replace(" ", "   "));

    // 3. Transitive copy of the free same-words duplicate.
    const transCopy = addDocument(home, { name: "tailored.txt", text: `${OWNER} harbour summary.` }, AT);
    write(home, (db) => {
      const transHash = (db.prepare("SELECT hash FROM documents WHERE id = ?").get(transCopy.id) as { hash: string }).hash;
      const dupHash = (db.prepare("SELECT hash FROM documents WHERE id = ?").get(freeDup.id) as { hash: string }).hash;
      setMeta(db, `gigradar-copy:${transHash}`, dupHash);
    });

    // 4. Copy ring of two looked-at papers stays looked at without looping.
    const ringA = addDocument(home, { name: "ring-a.txt", text: `${OWNER} ring alpha notes.` }, AT);
    const ringB = addDocument(home, { name: "ring-b.txt", text: `${OWNER} ring beta notes.` }, AT);
    write(home, (db) => {
      const hashA = (db.prepare("SELECT hash FROM documents WHERE id = ?").get(ringA.id) as { hash: string }).hash;
      const hashB = (db.prepare("SELECT hash FROM documents WHERE id = ?").get(ringB.id) as { hash: string }).hash;
      setMeta(db, `gigradar-copy:${hashA}`, hashB);
      setMeta(db, `gigradar-copy:${hashB}`, hashA);
    });

    expect(read((db) => [copy.id, freeDup.id, transCopy.id].map((id) => documentLookedAt(db, id)))).toEqual([false, false, false]);
    expect(read((db) => [ringA.id, ringB.id].map((id) => documentLookedAt(db, id)))).toEqual([true, true]);
    const looked = read((db) => lookedAtDocuments(db));
    expect(looked.has(copy.id)).toBe(false);
    expect(looked.has(freeDup.id)).toBe(false);
    expect(looked.has(transCopy.id)).toBe(false);
    expect(looked.has(uncheckedDupId)).toBe(false);

    const spy = scriptedModel();
    for (const id of [copy.id, freeDup.id, transCopy.id]) {
      await expect(readDocument(home, id, spy)).rejects.toMatchObject({ code: "decided" });
    }
    expect(spy.asked).toEqual([]);

    const report = await readAll(home, spy);
    // Only ringA/ringB may be read (note: both are gigradar-copy so readAll skips them as copies); none of copy/freeDup/transCopy/originals are sent.
    expect(report.read).toBe(0);
    expect(report.passedOver.held).toBe(5);
    expect(spy.asked).toEqual([]);
  });

  it("leaves a format-8 mirror and a format-8 own twin byte-for-byte untouched on server start, and runs paper look once upgraded by a request", async () => {
    const snapshotDir = (dir: string): Record<string, string> =>
      Object.fromEntries(
        fs
          .readdirSync(dir, { recursive: true, withFileTypes: true })
          .filter((e) => e.isFile())
          .map((e): [string, string] => [path.relative(dir, path.join(e.parentPath, e.name)), fs.readFileSync(path.join(e.parentPath, e.name)).toString("base64")])
          .sort(([a], [b]) => a.localeCompare(b)),
      );
    const downgradeToFormat8 = (dir: string): void => {
      const db = new DatabaseSync(twinDbPath(dir));
      try {
        db.exec("DROP TABLE IF EXISTS paper_holds; DROP TABLE IF EXISTS piece_copy; DROP TABLE IF EXISTS undone; DROP TABLE IF EXISTS question_answers; PRAGMA user_version = 8;");
      } finally {
        db.close();
      }
    };

    // 1. Format-8 mirror stays byte-for-byte untouched on startup.
    const mirrorHome = path.join(root, "mirror-f8");
    makeDemo({ home: mirrorHome, mode: "mirror" });
    downgradeToFormat8(mirrorHome);
    const mirrorBefore = snapshotDir(mirrorHome);
    const mirrorServer = await startServer({ home: mirrorHome, session: new Session() });
    await new Promise((resolve) => setTimeout(resolve, 120));
    await mirrorServer.close();
    expect(snapshotDir(mirrorHome)).toEqual(mirrorBefore);

    // 2. Format-8 own twin stays byte-for-byte untouched on startup, then runs paper look once upgraded by an API request.
    const ownHome = path.join(root, "own-f8");
    makeOwnTwin(ownHome, OWNER);
    const labId = write(ownHome, (db) => {
      const id = Number(
        db
          .prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, NULL, ?, ?)")
          .run("scan-004.txt", "unchecked-f8-lab", LAB_RESULT, AT.now).lastInsertRowid,
      );
      return id;
    });
    downgradeToFormat8(ownHome);
    const ownBefore = snapshotDir(ownHome);

    const session = new Session();
    server = await startServer({ home: ownHome, session });
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(snapshotDir(ownHome)).toEqual(ownBefore);

    // An API request explicitly opens and upgrades the own twin, after which paperLook runs and holds the lab paper.
    const traded = (await httpPost(server.port, "/api/start", { code: session.pageCode })).json as { key: string };
    const statusRes = await httpGet(server.port, "/api/status", traded.key);
    expect(statusRes.status).toBe(200);

    await waitUntil(() => {
      const p = paperLook(ownHome);
      return !p.going && p.looked === 1;
    });
    const db = openTwin(ownHome);
    try {
      expect(db.prepare("SELECT state, reason FROM paper_holds WHERE document_id = ?").get(labId)).toEqual({ state: "held", reason: "health" });
    } finally {
      db.close();
    }
  });
});
