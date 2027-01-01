// Release (b) checks (rt-60): fixed answers for the made-up career papers,
// format-8 -> format-10 upgrade with nothing lost and way back to 0.13.0,
// and plain-words breaking release note checks. Made-up data only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { describeCommits, installedVersion } from "../app/update.ts";
import { CAREER_PAPERS, makeDemo } from "../demo.ts";
import { openTwin, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { readDocument } from "../material/suggest.ts";
import { careerAnswer, fakeCareerModel } from "../model/fake.ts";
import { holdPaper } from "../paper-hold.ts";
import { accept, addDocument, suggest } from "../record.ts";
import { waitingSpans } from "../spans.ts";
import { LAST_VERSION, upgradeBack } from "../upgrade-back.ts";
import { upgradeTwin } from "../upgrade.ts";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const NOW = "2027-01-04T12:00:00.000Z";
const FORMAT_10_INDEXES = [
  "piece_copy_original",
  "suggestions_waiting_not_tied",
  "suggestions_yes_edge_from",
  "suggestions_yes_edge_to",
  "suggestions_yes_node",
  "undone_press",
  "undone_print",
];
const FORMAT_10_TABLES = ["piece_copy", "paper_holds", "undone", "question_answers"];

type Row = Record<string, unknown>;

let root: string;
let next = 0;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-release-b-"));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function freshHome(): string {
  return path.join(root, `twin-${++next}`);
}

function read<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function readRaw<T>(file: string, work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function docId(home: string, name: string): number {
  return read(home, (db) => (db.prepare("SELECT id FROM documents WHERE name = ?").get(name) as { id: number }).id);
}

/** Downgrades a fresh own twin to format 8 (as Sosia 0.13.0 wrote it). */
function toFormatEight(home: string): void {
  const db = new DatabaseSync(twinDbPath(home));
  try {
    db.exec(`
      ${FORMAT_10_INDEXES.map((name) => `DROP INDEX IF EXISTS ${name};`).join("")}
      ${FORMAT_10_TABLES.map((name) => `DROP TABLE IF EXISTS ${name};`).join("")}
      ALTER TABLE held_evidence DROP COLUMN source;
      DROP TABLE IF EXISTS auto_ratings;
      DROP TABLE IF EXISTS auto_accept_suggestions;
      DROP TABLE IF EXISTS auto_accepts;
      DROP TABLE IF EXISTS auto_passes;
      DROP INDEX IF EXISTS suggestions_yes;
      ALTER TABLE suggestions DROP COLUMN accepted_by;
      PRAGMA user_version = 8;
    `);
  } finally {
    db.close();
  }
}

function allRows(file: string): Record<string, Row[]> {
  return readRaw(file, (db) => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB 'find_index*' ORDER BY name")
      .all() as Array<{ name: string }>;
    return Object.fromEntries(
      tables.map(({ name }) => [
        name,
        (db.prepare(`SELECT * FROM "${name}"`).all() as Row[]).map((row) => ({ ...row })),
      ]),
    );
  });
}

describe("fixed answers for the made-up career papers", () => {
  it("gives two outline ? spans (2009-04..2012-08 and 2012-09..2016-02) when marlo-resume.txt is read", async () => {
    const home = freshHome();
    makeDemo({ home, mode: "own", career: true });
    const id = docId(home, "marlo-resume.txt");
    const model = fakeCareerModel();
    const outcome = await readDocument(home, id, model, { now: NOW });

    expect(model.asked).toHaveLength(1);
    expect(outcome.ties).toBe(2);
    expect(outcome.dropped).toBe(0);
    expect(outcome.unreadable).toBe(0);

    const spans = read(home, (db) => waitingSpans(db));
    expect(spans).toHaveLength(2);
    expect(
      spans.map(({ viaName, from, to, end, draw, state }) => ({ viaName, from, to, end, draw, state })),
    ).toEqual([
      { viaName: "Systems developer", from: "2009-04", to: "2012-08", end: "known", draw: "outline", state: "waits" },
      { viaName: "Senior developer", from: "2012-09", to: "2016-02", end: "known", draw: "outline", state: "waits" },
    ]);

    // Holding the paper removes the bars from it.
    holdPaper(home, id);
    expect(read(home, (db) => waitingSpans(db))).toEqual([]);
  });

  it("answers marlo-resume-short.txt and timetable-notes.txt cleanly and returns nothing for hostile-notes.txt", async () => {
    for (const paper of CAREER_PAPERS) {
      const home = freshHome();
      makeDemo({ home, mode: "own", career: true });
      const id = docId(home, paper.name);
      const outcome = await readDocument(home, id, fakeCareerModel(), { now: NOW });
      expect(outcome.dropped, paper.name).toBe(0);
      expect(outcome.unreadable, paper.name).toBe(0);

      const spans = read(home, (db) => waitingSpans(db));
      if (paper.name === "marlo-resume.txt" || paper.name === "marlo-resume-short.txt") {
        expect(outcome.ties, paper.name).toBe(2);
        expect(spans.map((s) => [s.from, s.to, s.draw])).toEqual([
          ["2009-04", "2012-08", "outline"],
          ["2012-09", "2016-02", "outline"],
        ]);
      } else if (paper.name === "timetable-notes.txt") {
        expect(outcome.ties, paper.name).toBe(1);
        expect(spans.map((s) => [s.viaName, s.from, s.to, s.draw])).toEqual([
          ["Gullwing Ferries", "2009-04", "2012-08", "outline"],
        ]);
      } else if (paper.name === "hostile-notes.txt") {
        expect(outcome.suggestions).toEqual([]);
        expect(outcome.ties).toBe(0);
        expect(spans).toEqual([]);
      }
    }
  });

  it("returns empty JSON for an unknown document prompt", () => {
    expect(JSON.parse(careerAnswer("The document is called: unknown-note.txt\nHello."))).toEqual({
      suggestions: [],
      ties: [],
    });
  });
});

describe("format 8 -> format 10 upgrade and way back", () => {
  it("preserves every old row with nothing lost, creates one snapshot, and names 0.13.0 on the way back", () => {
    const home = freshHome();
    makeDemo({ home, mode: "own", career: true });
    // Add an accepted suggestion and a waiting suggestion before downgrading to format 8.
    const note = addDocument(home, { name: "kiln-log.txt", text: "Built a wood kiln for stoneware.\nGlazed twelve bowls." }, { now: "2026-06-15T10:00:00.000Z" });
    expect(
      suggest(
        home,
        { source: `${note.link}#line=1`, change: { do: "fact", kind: "skill", name: "Kiln building" }, passage: "Built a wood kiln for stoneware.", place: "line 1" },
        { now: "2026-06-15T10:00:00.000Z" },
      ),
    ).toBe("added");
    expect(
      suggest(
        home,
        { source: `${note.link}#line=2`, change: { do: "fact", kind: "skill", name: "Bowl glazing" }, passage: "Glazed twelve bowls.", place: "line 2" },
        { now: "2026-06-15T10:00:00.000Z" },
      ),
    ).toBe("added");
    const firstSuggestion = read(home, (db) => (db.prepare("SELECT MIN(id) AS id FROM suggestions").get() as { id: number }).id);
    accept(home, [firstSuggestion], { now: "2026-06-15T11:00:00.000Z" });

    toFormatEight(home);
    const before = allRows(twinDbPath(home));
    expect(before.career_nodes!.length).toBeGreaterThan(0);
    expect(before.career_edges!.length).toBeGreaterThan(0);
    expect(before.career_evidence!.length).toBeGreaterThan(0);
    expect(before.documents!.length).toBeGreaterThan(0);
    expect(before.episodes!.length).toBeGreaterThan(0);
    expect(before.passages!.length).toBeGreaterThan(0);
    expect(before.suggestions!.length).toBe(2);
    expect(before.twin_meta!.length).toBeGreaterThan(0);

    const report = upgradeTwin(home, { now: new Date(NOW) });
    expect(report).not.toBeNull();
    expect(report).toMatchObject({ from: 8, to: 10 });
    expect(TWIN_FORMAT).toBe(10);

    const userVersion = readRaw(twinDbPath(home), (db) => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version));
    expect(userVersion).toBe(10);

    const snapshots = fs.readdirSync(home).filter((name) => name.startsWith("twin.db.before-format-"));
    expect(snapshots).toEqual([report!.snapshot]);
    expect(report!.snapshot).toMatch(/^twin\.db\.before-format-8-/);

    const after = allRows(twinDbPath(home));
    for (const [table, oldRows] of Object.entries(before)) {
      const nextRows = after[table];
      expect(nextRows, `table ${table}`).toBeDefined();
      expect(nextRows!.length, `table ${table} count`).toBe(oldRows.length);
      oldRows.forEach((row, i) => expect(nextRows![i], `${table}[${i}]`).toMatchObject(row));
    }

    // Way back reports format 8 and LAST_VERSION[8] ("0.13.0").
    const back = upgradeBack(home);
    expect(back.to).toBe(8);
    expect(back.snapshot).toBe(report!.snapshot);
    expect(LAST_VERSION[8]).toBe("0.13.0");
    expect(LAST_VERSION[9]).toBe("0.14.0");
    expect(LAST_VERSION[10]).toBe("0.14.0");
    expect(back.installVersion).toBe(LAST_VERSION[8]);

    // Going back and updating again round-trips cleanly.
    const gone = upgradeBack(home, { yes: true, now: new Date("2027-01-05T12:00:00.000Z") });
    expect(gone.to).toBe(8);
    expect(gone.installVersion).toBe("0.13.0");
    const again = upgradeTwin(home, { asked: true, now: new Date("2027-01-06T12:00:00.000Z") });
    expect(again).toMatchObject({ from: 8, to: 10 });
  });
});

describe("release 0.14.0 words and version", () => {
  it("passes scripts/release plain-words and breaking checks", () => {
    const version = installedVersion();
    expect(version).toBe("0.14.0");

    const webPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "web", "package.json"), "utf8")) as { version: string };
    expect(webPkg.version).toBe("0.14.0");
    const cargo = fs.readFileSync(path.join(ROOT, "desktop", "Cargo.toml"), "utf8");
    expect(cargo).toMatch(/^version = "0\.14\.0"$/m);

    const wordsPath = path.join(ROOT, "docs", "releases", `${version}.json`);
    expect(fs.existsSync(wordsPath), `missing ${wordsPath}`).toBe(true);
    const words = JSON.parse(fs.readFileSync(wordsPath, "utf8")) as { summary: unknown; changes: unknown; breaks: unknown };

    // Exact plain-words check from scripts/release.
    const plain = (line: unknown): line is string =>
      typeof line === "string" && line.trim() !== "" && line.length <= 300 && !/PANT-|#\d|^[a-z]+(\([^)]*\))?!?:/.test(line);

    expect(plain(words.summary)).toBe(true);
    expect(Array.isArray(words.changes) && words.changes.length > 0).toBe(true);
    expect(Array.isArray(words.breaks) && words.breaks.length > 0).toBe(true);
    expect([...(words.changes as unknown[]), ...(words.breaks as unknown[])].every(plain)).toBe(true);

    // Commits with feat!: mark the release breaking and match non-empty breaks.
    expect(describeCommits(["feat!: release 0.14.0, what you worked with"]).kind).toBe("breaking");

    // Required owner-facing statements.
    const breaksText = (words.breaks as string[]).join(" ");
    expect(breaksText).toMatch(/older running copy/i);
    expect(breaksText).toMatch(/sosia mcp/i);
    expect(breaksText).toMatch(/stops answering/i);

    const allText = [words.summary as string, ...(words.changes as string[]), ...(words.breaks as string[])].join(" ");
    expect(allText).toMatch(/cannot be answered yet.*not even with a no/i);
  });
});
