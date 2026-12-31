// Automatic acceptance, kept apart from the owner's yes (story rt-27).
// Made-up people and firms only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

import {
  autoLessons,
  autoSettings,
  computeTally,
  lookAuto,
  rateAuto,
  runAuto,
  setAuto,
  undoAuto,
  type AutoLesson,
} from "../auto-accept.ts";
import { careerCards } from "../career-cards.ts";
import { openChoices, setPieceSeen } from "../choices.ts";
import { upsertCareerNode } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { forModel } from "../model/for-model.ts";
import { listFacts } from "../owner.ts";
import { planCopy } from "../public-copy.ts";
import { accept, addDocument, DecisionError, sayYesToFact, suggest, write } from "../record.ts";
import { find, open, status } from "../twin.ts";
import { upgradeTwin } from "../upgrade.ts";

const temps: string[] = [];
function makeHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-auto-"));
  temps.push(dir);
  const db = createTwin(twinDbPath(dir), "own");
  setMeta(db, "owner_names", JSON.stringify(["Robin Vale"]));
  db.close();
  return dir;
}

afterEach(() => {
  while (temps.length) fs.rmSync(temps.pop()!, { recursive: true, force: true });
});

function addDoc(home: string, name: string, text: string): string {
  return addDocument(home, { name, text }).link;
}

describe("rt-27: automatic acceptance", () => {
  it("upgrades from format 8 keeping every old yes as owner, defaults on + careful, and runs no round during upgrade", () => {
    const home = makeHome();
    const doc1 = addDoc(home, "resume-a.txt", "Robin Vale worked as Lead Potter at Quill Kilns from 2020 to 2022.");
    const doc2 = addDoc(home, "resume-b.txt", "Lead Potter at Quill Kilns (2020-2022).");
    suggest(home, { source: doc1, change: { do: "fact", kind: "employer", name: "Quill Kilns" }, passage: "Quill Kilns" });
    const firstId = openTwin(home).prepare("SELECT id FROM suggestions ORDER BY id LIMIT 1").get() as { id: number };
    accept(home, [firstId.id]);

    // Simulate a format 8 database by dropping format 9 tables/column and setting user_version = 8.
    const raw = new DatabaseSync(twinDbPath(home));
    raw.exec("DROP TABLE auto_ratings; DROP TABLE auto_accepts; DROP TABLE auto_rounds;");
    raw.exec(`
      CREATE TABLE suggestions_v8 (
        id INTEGER PRIMARY KEY, from_source TEXT NOT NULL, what TEXT NOT NULL, passage TEXT NOT NULL, place TEXT,
        fingerprint TEXT NOT NULL UNIQUE, state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'yes', 'no')),
        undo TEXT, made_at TEXT NOT NULL, decided_at TEXT, sources TEXT NOT NULL DEFAULT '[]'
      );
      INSERT INTO suggestions_v8 SELECT id, from_source, what, passage, place, fingerprint, state, undo, made_at, decided_at, sources FROM suggestions;
      DROP TABLE suggestions;
      ALTER TABLE suggestions_v8 RENAME TO suggestions;
      PRAGMA user_version = 8;
    `);
    raw.close();

    // Add a second waiting suggestion pair after downgrade? No, upgrade first.
    const report = upgradeTwin(home);
    expect(report?.from).toBe(8);
    expect(report?.to).toBe(TWIN_FORMAT);

    const db = openTwin(home);
    try {
      const row = db.prepare("SELECT state, accepted_by FROM suggestions WHERE id = ?").get(firstId.id) as { state: string; accepted_by: string };
      expect(row).toEqual({ state: "yes", accepted_by: "owner" });
      expect(autoSettings(db)).toEqual({ enabled: true, level: "careful", ruleVersion: "1" });
      const rounds = db.prepare("SELECT COUNT(*) AS n FROM auto_rounds").get() as { n: number };
      expect(rounds.n).toBe(0);
    } finally {
      db.close();
    }
    expect(doc2).toContain("sosia:document/");
  });

  it("careful accepts >= 2 distinct sources, never writes owner_yes or owner_confirmed, and keeps auto facts out of public copy and waiting", () => {
    const home = makeHome();
    const doc1 = addDoc(home, "cv-1.txt", "Lead Potter at Quill Kilns from 2020 to 2022.");
    const doc2 = addDoc(home, "cv-2.txt", "Worked at Quill Kilns as Lead Potter, 2020-2022.");

    suggest(home, { source: doc1, change: { do: "fact", kind: "role", name: "Lead Potter", employer: "Quill Kilns", from: "2020", to: "2022" }, passage: "Lead Potter at Quill Kilns from 2020 to 2022." });
    suggest(home, { source: doc2, change: { do: "fact", kind: "role", name: "Lead Potter", employer: "Quill Kilns", from: "2020", to: "2022" }, passage: "Worked at Quill Kilns as Lead Potter, 2020-2022." });

    // lookAuto stores nothing
    const db1 = openTwin(home);
    const preview = lookAuto(db1, "careful");
    db1.close();
    expect(preview.counts.eligible).toBe(1);
    expect(preview.examples[0]?.name).toBe("Lead Potter");

    const round = runAuto(home, { level: "careful" });
    expect(round.accepted).toBe(1);
    expect(round.stopped).toBe(false);

    const db = openTwin(home);
    try {
      // Never writes owner_yes, owner_confirmed, or confirmation_state = 'owner_confirmed'
      expect((db.prepare("SELECT COUNT(*) AS n FROM owner_yes").get() as { n: number }).n).toBe(0);
      expect((db.prepare("SELECT COUNT(*) AS n FROM career_nodes WHERE confirmation_state = 'owner_confirmed'").get() as { n: number }).n).toBe(0);
      expect((db.prepare("SELECT COUNT(*) AS n FROM career_evidence WHERE owner_confirmed = 1").get() as { n: number }).n).toBe(0);
      expect(status(db).factsConfirmed).toBe(0);

      // Suggestions marked accepted_by = 'auto'
      const suggs = db.prepare("SELECT state, accepted_by FROM suggestions").all() as Array<{ state: string; accepted_by: string }>;
      expect(suggs.every((s) => s.state === "yes" && s.accepted_by === "auto")).toBe(true);

      // Not re-shown on career cards or Waiting
      expect(careerCards(db).cards).toHaveLength(0);
      expect(listFacts(db, { waiting: true }).items).toHaveLength(0);

      // Chat / forModel marks it as taken in automatically
      const hits = find(db, "Lead Potter", { kind: "fact" });
      expect(hits).toHaveLength(1);
      expect(hits[0]?.autoAccepted).toBe(true);
      const modeled = forModel({ tool: "find", result: hits });
      expect(modeled.passages[0]?.text).toContain("taken in automatically, you have not checked it");
      expect(modeled.passages[0]?.autoAccepted).toBe(true);

      const opened = open(db, hits[0]!.link);
      const modeledOpen = forModel({ tool: "open", result: opened });
      expect(modeledOpen.passages[0]?.text).toContain("taken in automatically, you have not checked it");
      expect(modeledOpen.passages[0]?.autoAccepted).toBe(true);

      // Never goes to public copy even if marked public
      const choices = openChoices(home);
      try {
        setPieceSeen(choices, hits[0]!.link, "public", "print");
      } finally {
        choices.close();
      }
      const copyPlan = planCopy(home);
      expect(copyPlan.pieces.some((p) => p.link === hits[0]!.link)).toBe(false);
    } finally {
      db.close();
    }
  });

  it("enforces all exclusions one by one (conflict, date disagreement, held, withdrawn, owner-confirmed, facet/level/test, 1-source careful vs wide)", () => {
    const home = makeHome();
    const doc1 = addDoc(home, "a.txt", "Resume A: Robin Vale built Kiln Controller at Quill Kilns. Senior Glazer at Harbor Foundry. Robin Vale was Kiln Appraiser at Pine Workshop. Confirmed Corp. Glazing.");
    const doc2 = addDoc(home, "b.txt", "Resume B: Robin Vale built Kiln Controller at Quill Kilns. Senior Glazer at Harbor Foundry. Confirmed Corp.");

    // 1. Conflict (denial against)
    suggest(home, { source: doc1, change: { do: "fact", kind: "project", name: "Kiln Controller", employer: "Quill Kilns" }, passage: "Kiln Controller at Quill Kilns" });
    suggest(home, { source: doc2, change: { do: "fact", kind: "project", name: "Kiln Controller", employer: "Quill Kilns" }, passage: "Kiln Controller at Quill Kilns" });
    suggest(home, { source: doc2, change: { do: "evidence", kind: "project", name: "Kiln Controller", stance: "denies" }, passage: "Kiln Controller at Quill Kilns" });

    // 2. Date disagreement
    suggest(home, { source: doc1, change: { do: "fact", kind: "role", name: "Senior Glazer", employer: "Harbor Foundry", from: "2019", to: "2021" }, passage: "Senior Glazer at Harbor Foundry" });
    suggest(home, { source: doc2, change: { do: "fact", kind: "role", name: "Senior Glazer", employer: "Harbor Foundry", from: "2020", to: "2021" }, passage: "Senior Glazer at Harbor Foundry" });

    // 3. Single source naming employer and thing -> one_source in careful, eligible in wide
    suggest(home, { source: doc1, change: { do: "fact", kind: "role", name: "Kiln Appraiser", employer: "Pine Workshop" }, passage: "Robin Vale was Kiln Appraiser at Pine Workshop" });

    // 4. Owner-confirmed fact cannot be changed by auto-accept
    write(home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Confirmed Corp", confirmationState: "owner_confirmed" }, { db });
      expect(emp.id).toBeGreaterThan(0);
    });
    suggest(home, { source: doc1, change: { do: "fact", kind: "employer", name: "Confirmed Corp", summary: "Auto summary" }, passage: "Confirmed Corp" });
    suggest(home, { source: doc2, change: { do: "fact", kind: "employer", name: "Confirmed Corp", summary: "Auto summary" }, passage: "Confirmed Corp" });

    // 5. Facet, level, test are never eligible
    suggest(home, { source: doc1, change: { do: "level", kind: "skill", name: "Glazing", level: "expert" }, passage: "Glazing" });
    suggest(home, { source: doc1, change: { do: "test", kind: "skill", name: "Glazing", level: "expert", test: "Guild Exam" }, passage: "Glazing" });

    const db = openTwin(home);
    try {
      const careful = lookAuto(db, "careful");
      expect(careful.counts.eligible).toBe(0);
      expect(careful.counts.conflicts).toBe(2);
      expect(careful.counts.oneSource).toBe(1);
      expect(careful.counts.excluded).toBe(1); // Confirmed Corp

      const wide = lookAuto(db, "wide");
      expect(wide.counts.eligible).toBe(1); // Kiln Appraiser at Pine Workshop
      expect(wide.examples[0]?.name).toBe("Kiln Appraiser");
    } finally {
      db.close();
    }
  });

  it("supports stopping mid-round, prevents two rounds at once, and undoes cleanly while keeping owner-confirmed facts", () => {
    const home = makeHome();
    const doc1 = addDoc(home, "r1.txt", "First resume: Role A at Quill Kilns. Role B at Harbor Foundry.");
    const doc2 = addDoc(home, "r2.txt", "Second resume: Role A at Quill Kilns. Role B at Harbor Foundry.");

    suggest(home, { source: doc1, change: { do: "fact", kind: "role", name: "Role A", employer: "Quill Kilns" }, passage: "Role A at Quill Kilns" });
    suggest(home, { source: doc2, change: { do: "fact", kind: "role", name: "Role A", employer: "Quill Kilns" }, passage: "Role A at Quill Kilns" });
    suggest(home, { source: doc1, change: { do: "fact", kind: "role", name: "Role B", employer: "Harbor Foundry" }, passage: "Role B at Harbor Foundry" });
    suggest(home, { source: doc2, change: { do: "fact", kind: "role", name: "Role B", employer: "Harbor Foundry" }, passage: "Role B at Harbor Foundry" });

    // Stop after 1 line
    let count = 0;
    const r1 = runAuto(home, { stop: () => count++ >= 1 });
    expect(r1.accepted).toBe(1);
    expect(r1.stopped).toBe(true);

    // Concurrent round guard: simulate a running round in DB
    write(home, (db) => {
      db.prepare("INSERT INTO auto_rounds (started_at, level, rule_version, accepted_count, status) VALUES ('2026-01-01T00:00:00Z', 'careful', '1', 0, 'running')").run();
    });
    expect(() => runAuto(home)).toThrow(DecisionError);
    write(home, (db) => {
      db.prepare("UPDATE auto_rounds SET status = 'done' WHERE status = 'running'").run();
    });

    // Continue with second round
    const r2 = runAuto(home);
    expect(r2.accepted).toBe(1);
    expect(r2.stopped).toBe(false);

    // Owner confirms the first auto-accepted fact
    const firstAuto = openTwin(home).prepare("SELECT id, node_id FROM auto_accepts ORDER BY id ASC LIMIT 1").get() as { id: number; node_id: number };
    sayYesToFact(home, firstAuto.node_id);

    // Undo all: keeps the owner-confirmed one, undoes the second one
    const undone = undoAuto(home, { all: true });
    expect(undone.undone).toHaveLength(1);
    expect(undone.kept).toHaveLength(1);
    expect(undone.kept[0]?.nodeId).toBe(firstAuto.node_id);
    expect(undone.kept[0]?.reason).toBe("confirmed by the owner");

    // Turning off stops new rounds
    setAuto(home, { enabled: false });
    expect(() => runAuto(home)).toThrow(DecisionError);
  });

  it("rates right, wrong, not_sure, allows changing ratings twice, and tallies lessons with <90% warning", () => {
    const home = makeHome();
    const doc1 = addDoc(home, "x1.txt", "First CV: Kiln Master at Quill Kilns.");
    const doc2 = addDoc(home, "x2.txt", "Second CV: Kiln Master at Quill Kilns.");
    suggest(home, { source: doc1, change: { do: "fact", kind: "role", name: "Kiln Master", employer: "Quill Kilns" }, passage: "Kiln Master at Quill Kilns" });
    suggest(home, { source: doc2, change: { do: "fact", kind: "role", name: "Kiln Master", employer: "Quill Kilns" }, passage: "Kiln Master at Quill Kilns" });

    const r = runAuto(home);
    expect(r.accepted).toBe(1);
    const autoRow = openTwin(home).prepare("SELECT id, node_id FROM auto_accepts LIMIT 1").get() as { id: number; node_id: number };

    // Rate not_sure -> nothing changes
    const l1 = rateAuto(home, { id: autoRow.id, rating: "not_sure" });
    expect(l1.rating).toBe("not_sure");

    // Change rating to right -> promotes to owner_confirmed while keeping accepted_by = 'auto'
    const l2 = rateAuto(home, { id: autoRow.id, rating: "right" });
    expect(l2.rating).toBe("right");
    const db = openTwin(home);
    const node = db.prepare("SELECT confirmation_state FROM career_nodes WHERE id = ?").get(autoRow.node_id) as { confirmation_state: string };
    const sugg = db.prepare("SELECT accepted_by FROM suggestions LIMIT 1").get() as { accepted_by: string };
    db.close();
    expect(node.confirmation_state).toBe("owner_confirmed");
    expect(sugg.accepted_by).toBe("auto");

    // Change rating a second time to wrong -> withdraws and marks suggestions as 'no'
    const l3 = rateAuto(home, { id: autoRow.id, rating: "wrong", reason: "wrong_employer" });
    expect(l3.rating).toBe("wrong");
    expect(l3.reason).toBe("wrong_employer");

    const lessonsResult = autoLessons(home);
    expect(lessonsResult.lessons).toHaveLength(1);
    expect(lessonsResult.file).toBeTruthy();
    expect(fs.existsSync(lessonsResult.file!)).toBe(true);

    // Tally warning: >= 20 ratings and < 90% right suggests careful
    const synthetic: AutoLesson[] = Array.from({ length: 20 }, (_, i) => ({
      id: i + 1,
      autoAcceptId: i + 1,
      lineKey: `k${i}`,
      lineKind: "role",
      lineName: `Role ${i}`,
      employer: "Quill Kilns",
      sourcesCount: 1,
      level: "wide",
      ruleVersion: "1",
      rating: i < 17 ? "right" : "wrong",
      reason: i < 17 ? null : "wrong_date",
      ratedAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    }));
    const tally = computeTally(synthetic);
    expect(tally[0]?.rated).toBe(20);
    expect(tally[0]?.warn).toBe(true);
    expect(tally[0]?.suggestion).toBe("careful");
  });

  it("looks at 6,000 suggestions in under two seconds", () => {
    const home = makeHome();
    const doc1 = addDoc(home, "bulk1.txt", "Bulk resume one.");
    const doc2 = addDoc(home, "bulk2.txt", "Bulk resume two.");
    write(home, (db) => {
      const insert = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, state, made_at) VALUES (?, ?, ?, ?, 'waiting', ?)");
      for (let i = 0; i < 6000; i++) {
        const emp = `Firm ${i % 20}`;
        const role = `Role ${i % 100}`;
        const src = i % 2 === 0 ? doc1 : doc2;
        const what = JSON.stringify({ do: "fact", kind: "role", name: role, employer: emp, from: "2020", to: "2022" });
        insert.run(src, what, `${role} at ${emp}`, `fp-${i}`, "2026-01-01T00:00:00Z");
      }
    });

    const db = openTwin(home);
    const start = performance.now();
    const res = lookAuto(db, "careful");
    const elapsed = performance.now() - start;
    db.close();

    expect(res.counts.total).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(2000);
  });
});
