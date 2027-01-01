// D34 invariant over every fact on the rich made-up career (rt-75 / PANT-4870):
// 1. Every live role, project, and outcome whose claim named an employer has its
//    live role_at or part_of employer edge.
// 2. Every live skill, certification, client, and project (excluding repo-only
//    projects) has EITHER a tie (yes, taken_in, or waiting) OR stands in
//    "Not tied to any work" (trays(db).untied); NONE is in neither, NONE is in both.
// 3. accountedPieces(db) has missing: [], doubleCounted: [], total === visibleFacts.length.
// Checked after reading + automatic careful pass, after Undo all, AND after Take it in again.
// Made-up people, firms and products only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PASSES_OPEN, takeAgain, undoAuto } from "../auto-accept.ts";
import { certificateNameKey } from "../certificates.ts";
import { makeDemo } from "../demo.ts";
import { RICH_CAREER_TABLE, richCareer } from "../demo-career.ts";
import { careerNodeKey, type CareerNodeKind } from "../graph/index.ts";
import { markPublic } from "../hardly-shown.ts";
import { openTwin } from "../home.ts";
import { loadFolders } from "../load.ts";
import { addLinkedInLoose } from "../material/linkedin.ts";
import { listNotesFolder, readTickedNotes } from "../material/notes.ts";
import { shutdownReading, startReading, waitForReading } from "../material/reading.ts";
import type { ModelClient } from "../model/client.ts";
import { careerStateSnapshot, counted } from "../state.ts";
import { relationOf, TieSchema } from "../ties.ts";
import { accountedPieces, trays } from "../untied.ts";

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
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-d34-nothing-in-neither-"));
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

function endKey(kind: CareerNodeKind, name: string): string {
  return `${kind}|${kind === "certification" ? certificateNameKey(name) : careerNodeKey(kind, name)}`;
}

function assertD34(home: string, stage: string): void {
  readDb(home, (db) => {
    // 1. D34 employer edges: every live visible role, project, and outcome whose claim named an employer
    // has its live role_at or part_of employer edge.
    const missingEmployerEdges = db
      .prepare(
        `SELECT n.id, n.kind, n.name, json_extract(n.attributes, '$.suggestionEmployer') AS emp
         FROM career_nodes n
         WHERE n.invalidated_at IS NULL
           AND n.kind IN ('role', 'project', 'outcome')
           AND TRIM(COALESCE(json_extract(n.attributes, '$.suggestionEmployer'), '')) <> ''
           AND NOT EXISTS (
             SELECT 1 FROM career_edges e
             JOIN career_nodes emp ON emp.id = e.to_id
             WHERE e.from_id = n.id
               AND e.relation IN ('role_at', 'part_of')
               AND e.invalidated_at IS NULL
               AND emp.kind = 'employer'
               AND emp.invalidated_at IS NULL
           )`,
      )
      .all() as Array<{ id: number; kind: string; name: string; emp: string }>;
    expect(missingEmployerEdges, `D34 (${stage}): every role/project/outcome naming an employer has its employer edge`).toEqual([]);

    // 2. D34 accounting: accountedPieces(db) has missing: [], doubleCounted: [], total === visibleFacts.length.
    const result = trays(db);
    const accounted = accountedPieces(db);
    expect(accounted.missing, `D34 (${stage}): zero missing facts`).toEqual([]);
    expect(accounted.doubleCounted, `D34 (${stage}): zero double-counted facts`).toEqual([]);
    expect(accounted.total, `D34 (${stage}): accounted total matches visible facts`).toBe(accounted.visibleFacts.length);

    // 3. D34 nothing-in-neither / nothing-in-both over every live visible skill, certification, client, and project
    // (excluding repo-only projects).
    const untiedIds = new Set(
      result.untied.filter((r) => r.link.startsWith("sosia:fact/")).map((r) => Number(r.link.slice(11))),
    );
    const repoIds = new Set(
      result.projectsFromRepositories.filter((r) => r.link.startsWith("sosia:fact/")).map((r) => Number(r.link.slice(11))),
    );

    const snapshot = careerStateSnapshot(db);
    const nodes = db
      .prepare("SELECT id, kind, name, attributes FROM career_nodes WHERE invalidated_at IS NULL")
      .all() as Array<{ id: number; kind: CareerNodeKind; name: string; attributes: string }>;
    const visibleNodes = nodes.filter((n) => {
      const st = snapshot.nodeStates({ nodeId: n.id }).state;
      return st !== "denied" && st !== "held";
    });
    const visibleIds = new Set(visibleNodes.map((n) => n.id));

    // Active ties (yes, taken_in, or waiting edge).
    const tiedByEdge = new Set<number>();
    for (const edge of snapshot.edges) {
      if (!visibleIds.has(edge.a) || !visibleIds.has(edge.b)) continue;
      const st = snapshot.edgeStates.get(edge.id);
      if (!st || (!counted(st) && st.state !== "waits")) continue;
      tiedByEdge.add(edge.a);
      tiedByEdge.add(edge.b);
    }

    // Waiting tie suggestions (unheld, schema-valid, near or far end).
    const tiedByWaiting = new Set<string>();
    const sugRows = db
      .prepare("SELECT from_source, what, NULLIF(sources, '[]') AS sources FROM suggestions WHERE state = 'waiting' AND (instr(what, '\"tie\"') OR instr(what, '\\u'))")
      .all() as Array<{ from_source: string; what: string; sources: string | null }>;
    for (const row of sugRows) {
      const free =
        row.sources === null
          ? snapshot.holds(row.from_source) === null
          : (JSON.parse(row.sources) as Array<{ source: string }>).some((item) => snapshot.holds(item.source) === null);
      if (!free) continue;
      const parsed = TieSchema.safeParse(JSON.parse(row.what));
      if (!parsed.success || !relationOf(parsed.data.kind, parsed.data.to.kind)) continue;
      tiedByWaiting.add(endKey(parsed.data.kind, parsed.data.name));
      tiedByWaiting.add(endKey(parsed.data.to.kind, parsed.data.to.name));
    }

    const inNeither: string[] = [];
    const inBoth: string[] = [];
    let checked = 0;

    for (const node of visibleNodes) {
      if (node.kind !== "skill" && node.kind !== "certification" && node.kind !== "client" && node.kind !== "project") {
        continue;
      }
      if (repoIds.has(node.id)) continue;
      checked += 1;
      const hasTie = tiedByEdge.has(node.id) || tiedByWaiting.has(endKey(node.kind, node.name));
      const inUntied = untiedIds.has(node.id);
      if (!hasTie && !inUntied) inNeither.push(`${node.kind}:${node.name} (#${node.id})`);
      if (hasTie && inUntied) inBoth.push(`${node.kind}:${node.name} (#${node.id})`);
    }

    expect(checked, `D34 (${stage}): checked live facts`).toBeGreaterThan(0);
    expect(inNeither, `D34 (${stage}): no fact in neither tied nor untied`).toEqual([]);
    expect(inBoth, `D34 (${stage}): no fact in both tied and untied`).toEqual([]);
  });
}

describe("D34: nothing in neither, nothing in both on the rich made-up career", () => {
  it("holds after reading + automatic careful pass, after Undo all, and after Take it in again", async () => {
    expect(PASSES_OPEN).toBe(true);

    const home = path.join(root, "rich-d34");
    homes.push(home);
    const career = richCareer();

    // 1. Import papers, LinkedIn export, website folder, and notes.
    makeDemo({ home, career: "rich" });
    addLinkedInLoose(
      home,
      {
        name: "marlo-quill-linkedin",
        files: career.linkedin.map(({ part, csv }) => ({ name: part, bytes: Buffer.from(csv, "utf8") })),
      },
      { now: NOW },
    );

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

    const notesDir = path.join(root, "notes");
    fs.mkdirSync(notesDir, { recursive: true });
    fs.writeFileSync(path.join(notesDir, NOTE_FILENAME), NOTE_TEXT, "utf8");
    const listed = listNotesFolder(home, notesDir);
    readTickedNotes(home, { folder: notesDir, notes: listed.notes.map((n) => n.id) }, { now: NOW });

    // 2. Read all papers with fixed answers (careful pass follows automatically with PASSES_OPEN = true).
    const client: ModelClient = {
      model: "scripted-rich-career",
      async ask(prompt) {
        const match = /^The document is called:\s*(.+)$/m.exec(prompt);
        const name = match?.[1]?.trim() ?? "";
        return career.answers[name] ?? JSON.stringify({ suggestions: [], ties: [] });
      },
    };
    startReading(home, client, { now: () => Date.parse(NOW), at: NOW });
    await waitForReading(home);

    const activeAuto = readDb(
      home,
      (db) => (db.prepare("SELECT COUNT(*) AS n FROM auto_accepts WHERE state = 'active'").get() as { n: number }).n,
    );
    expect(activeAuto, "D34: automatic careful pass took lines in").toBeGreaterThan(0);

    // Stage 1: after reading + automatic careful pass.
    assertD34(home, "after reading + careful pass");

    // Stage 2: after Undo all.
    const undone = await undoAuto(home, { all: true });
    expect(undone.undone.length).toBeGreaterThan(0);
    expect(undone.press).toBeTruthy();
    assertD34(home, "after Undo all");

    // Stage 3: after Take it in again.
    const again = await takeAgain(home, undone.press!);
    expect(again.leftOut).toEqual([]);
    assertD34(home, "after Take it in again");
  }, 60_000);
});
