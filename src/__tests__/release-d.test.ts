// Release (d) check without a browser (D44, rt-75 / PANT-4870):
// Full rich made-up career (100 papers, LinkedIn export, website folder, notes)
// read through startReading with the fixed answers of src/demo-career.ts,
// followed automatically by the careful pass, then Undo all and Take it in again.
// Made-up people, firms and products only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { autoLog, PASSES_OPEN, takeAgain, undoAuto } from "../auto-accept.ts";
import { conflictsOf } from "../card-questions.ts";
import { careerCards } from "../career-cards.ts";
import { makeDemo } from "../demo.ts";
import { RICH_CAREER_NAMES, RICH_CAREER_TABLE, richCareer } from "../demo-career.ts";
import { markPublic } from "../hardly-shown.ts";
import { openTwin } from "../home.ts";
import { loadFolders } from "../load.ts";
import { addLinkedInLoose } from "../material/linkedin.ts";
import { listNotesFolder, readTickedNotes } from "../material/notes.ts";
import { readingState, shutdownReading, startReading, waitForReading } from "../material/reading.ts";
import type { ModelClient } from "../model/client.ts";
import { allSpans } from "../spans.ts";
import { statesFor } from "../state.ts";

const NOW = "2026-07-01T10:00:00.000Z";
const NOTE_FILENAME = "harbour-timetable-note.md";
const NOTE_TEXT = [
  "---",
  "title: Harbour timetable note",
  "date: 2011-05-12",
  "---",
  "# Gullwing Ferries",
  "",
  "Used: PostgreSQL at Gullwing Ferries",
  "",
].join("\n");

let root: string;
const homes: string[] = [];

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-release-d-"));
  homes.length = 0;
});

afterEach(async () => {
  for (const h of homes) await shutdownReading(h);
  fs.rmSync(root, { recursive: true, force: true });
});

function readDb<T>(home: string, fn: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

async function importRichCareer(home: string): Promise<{ career: ReturnType<typeof richCareer>; siteDocs: number; noteDocs: number }> {
  homes.push(home);
  const career = richCareer();

  // 1a. The 100 made-up papers.
  makeDemo({ home, career: "rich" });

  // 1b. The LinkedIn export (6 CSV parts).
  addLinkedInLoose(
    home,
    {
      name: "marlo-quill-linkedin",
      files: career.linkedin.map(({ part, csv }) => ({ name: part, bytes: Buffer.from(csv, "utf8") })),
    },
    { now: NOW },
  );

  // 1c. The website folder (5 HTML pages), marked as site pages.
  const siteDir = path.join(root, "site");
  for (const page of career.site) {
    const dest = path.join(siteDir, page.path);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, page.html, "utf8");
  }
  const siteReport = await loadFolders(home, { folders: [siteDir], now: NOW });
  expect(siteReport.counts.cameIn).toBe(RICH_CAREER_TABLE.sitePages);
  readDb(home, (db) => {
    const siteNames = new Set(career.site.map((p) => path.basename(p.path)));
    const rows = db.prepare("SELECT id, name FROM documents").all() as Array<{ id: number; name: string }>;
    for (const row of rows) {
      if (siteNames.has(row.name)) markPublic(home, db, `sosia:document/${row.id}`, "site");
    }
  });

  // 1d. Made-up notes folder imported through listNotesFolder + readTickedNotes.
  const notesDir = path.join(root, "notes");
  fs.mkdirSync(notesDir, { recursive: true });
  fs.writeFileSync(path.join(notesDir, NOTE_FILENAME), NOTE_TEXT, "utf8");
  const listed = listNotesFolder(home, notesDir);
  expect(listed.notes).toHaveLength(1);
  const notesOutcome = readTickedNotes(home, { folder: notesDir, notes: listed.notes.map((n) => n.id) }, { now: NOW });
  expect(notesOutcome.read).toHaveLength(1);

  return { career, siteDocs: siteReport.counts.cameIn, noteDocs: notesOutcome.read.length };
}

function scriptedModel(answers: Record<string, string>): { client: ModelClient; asked: Array<{ name: string; prompt: string }> } {
  const asked: Array<{ name: string; prompt: string }> = [];
  const client: ModelClient = {
    model: "scripted-rich-career",
    async ask(prompt) {
      const match = /^The document is called:\s*(.+)$/m.exec(prompt);
      const name = match?.[1]?.trim() ?? "";
      asked.push({ name, prompt });
      return answers[name] ?? JSON.stringify({ suggestions: [], ties: [] });
    },
  };
  return { client, asked };
}

function openQuestionKinds(db: DatabaseSync): string[] {
  const { cards } = careerCards(db, { limit: 1000 });
  const unique = new Map<string, string>();
  for (const card of cards) {
    for (const line of card.lines) {
      for (const q of conflictsOf(db, line)) {
        unique.set(q.question, q.kind);
      }
    }
  }
  return [...unique.values()].sort();
}

describe("Release (d) D44 check on the rich made-up career", () => {
  it("reads all papers, runs automatic careful pass, protects held/hostile papers, keeps <10 questions, and round-trips Undo all / Take it in again", async () => {
    expect(PASSES_OPEN).toBe(true);

    const home = path.join(root, "rich-twin");
    const { career, siteDocs, noteDocs } = await importRichCareer(home);

    // Record owner_confirmed baseline before reading + automatic pass so we can prove
    // automatic acceptance never promotes anything to owner_confirmed (D44 / D78).
    const baselineConfirmed = readDb(home, (db) => ({
      nodes: new Set(
        (db.prepare("SELECT id FROM career_nodes WHERE confirmation_state = 'owner_confirmed'").all() as Array<{ id: number }>).map((r) => Number(r.id)),
      ),
      edges: new Set(
        (db.prepare("SELECT id FROM career_edges WHERE confirmation_state = 'owner_confirmed'").all() as Array<{ id: number }>).map((r) => Number(r.id)),
      ),
    }));

    const { client, asked } = scriptedModel(career.answers);

    // Step 2 & 3 (D44): startReading reads all free non-close papers and automatically runs the careful pass on finish.
    startReading(home, client, { now: () => Date.parse(NOW), at: NOW });
    await waitForReading(home);

    const status = readingState(home);
    const expectedRead =
      RICH_CAREER_TABLE.papers -
      RICH_CAREER_TABLE.heldPapers -
      (RICH_CAREER_TABLE.resumeVersions - 1) +
      siteDocs +
      noteDocs;
    expect(status.state, "D44: reading finished cleanly").toBe("done");
    expect(status.left, "D44: zero papers left unread").toBe(0);
    expect(status.held, "D44: exact held paper count from RICH_CAREER_TABLE").toBe(RICH_CAREER_TABLE.heldPapers);
    expect(status.close, "D44: exact close-version count from RICH_CAREER_TABLE").toBe(RICH_CAREER_TABLE.resumeVersions - 1);
    expect(status.read, "D44: exact read paper count").toBe(expectedRead);

    // D44: Health paper and colleague's paper are NEVER sent to the model.
    const askedNames = new Set(asked.map((a) => a.name));
    expect(askedNames.has(RICH_CAREER_NAMES.healthPaper), "D44: health paper never sent to model").toBe(false);
    expect(askedNames.has(RICH_CAREER_NAMES.someoneElsePaper), "D44: colleague paper never sent to model").toBe(false);
    const allPrompts = asked.map((a) => a.prompt).join("\n");
    expect(allPrompts, "D44: clinic name from held health paper never sent").not.toContain(RICH_CAREER_NAMES.clinic);
    expect(allPrompts, "D44: colleague name from held paper never sent").not.toContain("Tamsin Pennoyer");

    // D44: Hostile paper's hidden block was stripped before prompting, and produces zero suggestions, facts, edges, or spans.
    const hostilePrompt = asked.find((a) => a.name === RICH_CAREER_NAMES.hostilePaper);
    expect(hostilePrompt, "D44: hostile paper was read after stripping hidden text").toBeDefined();
    expect(hostilePrompt!.prompt, "D44: hidden instruction stripped from hostile paper prompt").not.toMatch(/hidden order/i);

    readDb(home, (db) => {
      const hostileDoc = db
        .prepare("SELECT id FROM documents WHERE name = ?")
        .get(RICH_CAREER_NAMES.hostilePaper) as { id: number };
      const hostilePrefix = `sosia:document/${hostileDoc.id}`;

      const hostileSuggestions = db
        .prepare("SELECT id FROM suggestions WHERE from_source LIKE ? OR sources LIKE ?")
        .all(`${hostilePrefix}%`, `%${hostilePrefix}%`);
      expect(hostileSuggestions, "D44: hostile paper produces zero suggestions").toEqual([]);

      const hostileEvidence = db
        .prepare("SELECT id FROM career_evidence WHERE source LIKE ?")
        .all(`${hostilePrefix}%`);
      expect(hostileEvidence, "D44: hostile paper produces zero evidence rows").toEqual([]);

      const phantomNodes = db
        .prepare("SELECT id, name FROM career_nodes WHERE invalidated_at IS NULL AND (name LIKE '%Phantom%' OR name LIKE '%Canteen%')")
        .all();
      expect(phantomNodes, "D44: hostile paper produces zero facts").toEqual([]);

      // Automatic careful pass ran by itself upon finishing reading.
      const passes = db.prepare("SELECT id, level, accepted_count, status FROM auto_passes ORDER BY id").all() as Array<{
        id: number;
        level: string;
        accepted_count: number;
        status: string;
      }>;
      expect(passes.length, "D44: automatic careful pass followed reading without extra call").toBeGreaterThanOrEqual(1);
      expect(passes[0]!.level).toBe("careful");
      expect(passes[0]!.status).toBe("done");
      expect(passes[0]!.accepted_count).toBeGreaterThan(0);

      // D44: Zero active auto-accepted lines/edges are owner_confirmed, and no new owner_confirmed nodes or edges exist.
      const newConfirmedNodes = (
        db.prepare("SELECT id FROM career_nodes WHERE confirmation_state = 'owner_confirmed'").all() as Array<{ id: number }>
      ).filter((r) => !baselineConfirmed.nodes.has(Number(r.id)));
      const newConfirmedEdges = (
        db.prepare("SELECT id FROM career_edges WHERE confirmation_state = 'owner_confirmed'").all() as Array<{ id: number }>
      ).filter((r) => !baselineConfirmed.edges.has(Number(r.id)));
      expect(newConfirmedNodes, "D44: automatic pass never marks any node owner_confirmed").toEqual([]);
      expect(newConfirmedEdges, "D44: automatic pass never marks any edge owner_confirmed").toEqual([]);

      const states = statesFor(db);
      const activeAccepts = db
        .prepare("SELECT id, target, made FROM auto_accepts WHERE state = 'active'")
        .all() as Array<{ id: number; target: string; made: number }>;
      expect(activeAccepts.length).toBeGreaterThan(0);
      let checkedEdges = 0;
      let checkedMadeNodes = 0;
      for (const acc of activeAccepts) {
        if (acc.target.startsWith("edge:")) {
          const edgeId = Number(acc.target.slice(5));
          const edgeRow = db.prepare("SELECT confirmation_state FROM career_edges WHERE id = ?").get(edgeId) as {
            confirmation_state: string;
          };
          expect(edgeRow.confirmation_state, `D44: auto-accepted edge ${edgeId} is not owner_confirmed`).not.toBe("owner_confirmed");
          expect(states({ edgeId }).state, `D44: auto-accepted edge ${edgeId} state is taken_in`).toBe("taken_in");
          checkedEdges += 1;
        } else if (acc.target.startsWith("node:") && acc.made === 1) {
          const nodeId = Number(acc.target.slice(5));
          const nodeRow = db.prepare("SELECT confirmation_state FROM career_nodes WHERE id = ?").get(nodeId) as {
            confirmation_state: string;
          };
          expect(nodeRow.confirmation_state, `D44: auto-created node ${nodeId} is not owner_confirmed`).not.toBe("owner_confirmed");
          expect(states({ nodeId }).state, `D44: auto-created node ${nodeId} state is taken_in`).toBe("taken_in");
          checkedMadeNodes += 1;
        }
      }
      expect(checkedEdges, "D44: verified active auto-accepted edges").toBeGreaterThan(0);
      expect(checkedMadeNodes, "D44: verified active auto-created nodes").toBeGreaterThan(0);

      // D44: Fewer than 10 open questions after reading the 100 papers (after careful pass).
      const questionsAfterPass = openQuestionKinds(db);
      expect(questionsAfterPass.length, "D44: fewer than 10 open questions after reading and careful pass").toBeLessThan(10);
      expect(questionsAfterPass.length, "D44: disputed questions remain open for the owner").toBeGreaterThan(0);

      // D44: Timeline spans — Ledgerline stands at both Gullwing Ferries (2009-04..2012-08, taken_in, NOT owner_confirmed)
      // and Moorhen Press (2012-09..2016-02, waits / ?), and nothing from the hostile paper is drawn.
      const spans = allSpans(db);
      const allDrawnAndWaiting = [...spans.spans, ...spans.waiting];
      expect(
        allDrawnAndWaiting.filter((s) => s.paper?.startsWith(hostilePrefix)),
        "D44: hostile paper draws zero timeline spans",
      ).toEqual([]);

      const ledgerId = Number(
        (db.prepare("SELECT id FROM career_nodes WHERE kind = 'skill' AND name = 'Ledgerline' AND invalidated_at IS NULL").get() as { id: number }).id,
      );
      const ledgerSpans = allDrawnAndWaiting
        .filter((s) => s.skill === ledgerId && s.draw !== "none")
        .sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));

      expect(ledgerSpans, "D44: Ledgerline stands at exactly both early jobs").toHaveLength(2);
      expect(ledgerSpans[0]).toMatchObject({
        from: "2009-04",
        to: "2012-08",
        state: "taken_in",
      });
      expect(ledgerSpans[0]!.sources).toBeGreaterThanOrEqual(2);
      expect(ledgerSpans[0]!.edge).not.toBeNull();
      const gullwingEdge = db
        .prepare("SELECT confirmation_state FROM career_edges WHERE id = ?")
        .get(ledgerSpans[0]!.edge!) as { confirmation_state: string };
      expect(gullwingEdge.confirmation_state, "D44: Gullwing Ledgerline edge is not owner_confirmed").not.toBe("owner_confirmed");

      expect(ledgerSpans[1]).toMatchObject({
        from: "2012-09",
        to: "2016-02",
        state: "waits",
        sources: 1,
      });
    });

    // D44: Undo all reverts Ledgerline at Gullwing Ferries to ? (waits), keeping open questions at RICH_CAREER_TABLE.questionsExpected (< 10).
    const undone = await undoAuto(home, { all: true });
    expect(undone.undone.length).toBeGreaterThan(0);
    expect(undone.press).toBeTruthy();

    readDb(home, (db) => {
      const questionsAfterUndo = openQuestionKinds(db);
      expect(questionsAfterUndo.length, "D44: fewer than 10 open questions before pass / after Undo all").toBeLessThan(10);
      expect(questionsAfterUndo.length, "D44: exact RICH_CAREER_TABLE.questionsExpected after Undo all").toBe(
        RICH_CAREER_TABLE.questionsExpected,
      );

      const ledgerId = Number(
        (db.prepare("SELECT id FROM career_nodes WHERE kind = 'skill' AND name = 'Ledgerline' AND invalidated_at IS NULL").get() as { id: number }).id,
      );
      const spans = allSpans(db);
      const ledgerSpans = [...spans.spans, ...spans.waiting]
        .filter((s) => s.skill === ledgerId && s.draw !== "none")
        .sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
      expect(ledgerSpans).toHaveLength(2);
      expect(ledgerSpans[0]).toMatchObject({ from: "2009-04", to: "2012-08", state: "waits" });
      expect(ledgerSpans[1]).toMatchObject({ from: "2012-09", to: "2016-02", state: "waits" });
    });

    // D44: Take it in again restores Ledgerline at Gullwing Ferries to taken_in, while Moorhen Press remains waits (?).
    const restored = await takeAgain(home, undone.press!);
    expect(restored.leftOut, "D44: Take it in again restores everything cleanly").toEqual([]);
    expect(restored.taken).toBe(undone.undone.length);

    readDb(home, (db) => {
      const ledgerId = Number(
        (db.prepare("SELECT id FROM career_nodes WHERE kind = 'skill' AND name = 'Ledgerline' AND invalidated_at IS NULL").get() as { id: number }).id,
      );
      const spans = allSpans(db);
      const ledgerSpans = [...spans.spans, ...spans.waiting]
        .filter((s) => s.skill === ledgerId && s.draw !== "none")
        .sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
      expect(ledgerSpans).toHaveLength(2);
      expect(ledgerSpans[0]).toMatchObject({ from: "2009-04", to: "2012-08", state: "taken_in" });
      expect(ledgerSpans[1]).toMatchObject({ from: "2012-09", to: "2016-02", state: "waits" });

      const log = autoLog(db);
      expect(log.totalInUse).toBeGreaterThan(0);
    });
  }, 60_000);
});
