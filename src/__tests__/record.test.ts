// The one writer (story so-06): others suggest, the owner says yes or no.
// Made-up twins only: every test makes its own demo twin in a folder of its own.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { RESTORE_NOT_FINISHED } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { BusyError, takeLock } from "../lock.ts";
import { accept, addOwnFact, addDocument, fingerprint, listSuggestions, refuse, suggest, takeBack, type NewSuggestion } from "../record.ts";
import { find, open, prove, status } from "../twin.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-record-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-07-01T10:00:00.000Z";
const SKILLS = ["TypeScript", "SQL", "Brazing", "TIG welding", "Perl", "Kubernetes", "Terraform", "Salesforce", "Fortran", "Laser cutting"];
const NOTES = "Shop notes, spring.\nI run the laser cutter\n  for gussets every week.\nFortran came back for the jig maths.";

function twin(mode: "own" | "mirror" = "own"): string {
  const home = path.join(root, `twin-${mode}`);
  makeDemo({ home, mode });
  return home;
}

function read<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

/** Every read a caller can make, for the skills the demo has and one it does not. */
const answers = (home: string) =>
  read(home, (db) => ({
    status: status(db),
    prove: SKILLS.map((name) => prove(db, name)),
    find: ["laser", "terraform", "fortran", "typescript"].map((q) => find(db, q)),
  }));

/** Every row of every table, and the index's rows in a fixed order. */
function rows(home: string): Record<string, unknown[]> {
  const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
  try {
    // `undone` intentionally records taken-back owner yeses so passes skip them (rt-67).
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'find_index%' AND name <> 'undone' ORDER BY name").all() as Array<{ name: string }>;
    const all: Record<string, unknown[]> = {};
    for (const { name } of tables) all[name] = db.prepare(`SELECT * FROM "${name}" ORDER BY 1, 2`).all().map((row) => ({ ...row }));
    all.find_index = db.prepare("SELECT text, link, kind FROM find_index ORDER BY link, text").all().map((row) => ({ ...row }));
    return all;
  } finally {
    db.close();
  }
}

const waiting = (home: string) => read(home, (db) => listSuggestions(db, "waiting"));
const idOf = (home: string, s: NewSuggestion): number => read(home, (db) => listSuggestions(db).find((row) => row.fingerprint === fingerprint(s))!.id);

function notes(home: string): string {
  return addDocument(home, { name: "shop-notes.txt", text: NOTES }, { now: NOW }).link;
}

const laser = (source: string): NewSuggestion => ({ source, change: { do: "fact", kind: "skill", name: "Laser cutting", summary: "Cuts gussets on the shop's laser." }, passage: "I run the laser cutter for gussets every week." });
const fortran = (source: string): NewSuggestion => ({ source, change: { do: "fact", kind: "skill", name: "Fortran" }, passage: "Fortran came back for the jig maths." });
const REPO = "https://code.example/marlo/shop-site";
const terraform: NewSuggestion = { source: REPO, change: { do: "evidence", kind: "skill", name: "Terraform", stance: "affirms" }, passage: "infra/main.tf: the shop's site, written by the owner" };

describe("a suggestion", () => {
  it("changes no level, proof or answer before the yes", () => {
    const home = twin();
    const before = answers(home);
    const doc = notes(home);
    expect(suggest(home, laser(doc))).toBe("added");
    expect(suggest(home, fortran(doc))).toBe("seen");
    expect(suggest(home, terraform)).toBe("added");
    expect(suggest(home, { source: doc, change: { do: "level", kind: "skill", name: "TypeScript", level: "expert" }, passage: "Shop notes, spring." })).toBe("added");
    expect(suggest(home, { source: doc, change: { do: "evidence", kind: "skill", name: "SQL", stance: "denies" }, passage: "Shop notes, spring." })).toBe("added");
    expect(waiting(home)).toHaveLength(4);
    expect(answers(home)).toEqual(before);
  });

  it("from a document is dropped when its passage is not in the document word for word", () => {
    const home = twin();
    const doc = notes(home);
    expect(suggest(home, { ...laser(doc), passage: "I run the laser cutter for frames every week." })).toBe("refused");
    expect(suggest(home, { ...laser("sosia:document/999"), passage: "Shop notes, spring." })).toBe("refused");
    // Spaces and line breaks do not count.
    expect(suggest(home, { ...laser(doc), passage: "I run the laser cutter\n for gussets   every week." })).toBe("added");
    expect(waiting(home)).toHaveLength(1);
  });
});

describe("a yes", () => {
  it("proves the skill at once: proof 2 or more, confirmed, and found by search", () => {
    const home = twin();
    const doc = notes(home);
    suggest(home, laser(doc));
    const [done] = accept(home, [idOf(home, laser(doc))], { now: NOW });
    expect(done!.link).toMatch(/^sosia:fact\/\d+$/);
    read(home, (db) => {
      const p = prove(db, "Laser cutting");
      expect(p).toMatchObject({ answer: "proven", confirmed: true });
      expect((p as { proof: number }).proof).toBeGreaterThanOrEqual(2);
      expect(find(db, "laser cutting").map((hit) => hit.link)).toContain(done!.link);
      expect(open(db, done!.link)).not.toBeNull();
    });
    expect(waiting(home)).toHaveLength(0);
  });

  it("sets the level the owner said yes to", () => {
    const home = twin();
    const doc = notes(home);
    const s: NewSuggestion = { source: doc, change: { do: "level", kind: "skill", name: "TypeScript", level: "expert" }, passage: "Shop notes, spring." };
    suggest(home, s);
    accept(home, [idOf(home, s)], { now: NOW });
    read(home, (db) => expect(prove(db, "TypeScript")).toMatchObject({ level: "expert", answer: "proven" }));
  });

  it("only an explicit owner entry brings a withdrawn skill back", () => {
    const home = twin();
    read(home, (db) => expect(prove(db, "Fortran").answer).toBe("withdrawn"));
    const doc = notes(home);
    expect(suggest(home, fortran(doc))).toBe("seen");
    const own = addOwnFact(home, { do: "fact", kind: "skill", name: "Fortran" }, { now: NOW });
    read(home, (db) => {
      expect(prove(db, "Fortran")).toMatchObject({ answer: "proven", confirmed: true });
      expect(find(db, "fortran").some((hit) => hit.link.startsWith("sosia:fact/"))).toBe(true);
    });
    takeBack(home, own.id);
    read(home, db => expect(prove(db, "Fortran").answer).toBe("withdrawn"));
  });

  it("on a disputed skill picks one source: the other no longer counts but still opens", () => {
    const home = twin();
    const denial = read(home, (db) => {
      const p = prove(db, "Terraform") as { answer: string; evidence: Array<{ link: string; stance: string | null }> };
      expect(p.answer).toBe("disputed");
      return p.evidence.find((item) => item.stance === "denies")!.link;
    });
    suggest(home, terraform);
    accept(home, [idOf(home, terraform)], { now: NOW });
    read(home, (db) => {
      const p = prove(db, "Terraform") as { answer: string; evidence: Array<{ link: string; counts: boolean }> };
      expect(p.answer).toBe("proven");
      expect(p.evidence.find((item) => item.link === denial)).toMatchObject({ counts: false });
      expect(open(db, denial)).not.toBeNull();
    });
  });

  it("picks one of two waiting suggestions that disagree: one yes, the other no, together (ap-23)", () => {
    const home = twin();
    const against: NewSuggestion = { source: "https://notes.example/terraform", change: { do: "evidence", kind: "skill", name: "Terraform", stance: "denies" }, passage: "Never touched Terraform." };
    suggest(home, terraform);
    suggest(home, against);
    const yes = idOf(home, terraform);
    const no = idOf(home, against);
    expect(() => accept(home, [yes], { refuse: [yes], now: NOW })).toThrow(/a yes and a no/);
    accept(home, [yes], { refuse: [no], now: NOW });
    const states = read(home, (db) => listSuggestions(db).map((row) => [row.id, row.state]));
    expect(states).toEqual(expect.arrayContaining([[yes, "yes"], [no, "no"]]));
    // A refuse that is not waiting stops the whole decision, and nothing changes.
    suggest(home, laser(REPO));
    const other = idOf(home, laser(REPO));
    const before = rows(home);
    expect(() => accept(home, [other], { refuse: [no], now: NOW })).toThrow(/decided/);
    expect(rows(home)).toEqual(before);
  });

  it("waits a while for a busy twin, then says it is busy instead of failing", () => {
    const home = twin();
    const doc = notes(home);
    suggest(home, laser(doc));
    const id = idOf(home, laser(doc));
    const holder = new DatabaseSync(twinDbPath(home));
    holder.exec("BEGIN EXCLUSIVE");
    try {
      const started = Date.now();
      expect(() => accept(home, [id], { now: NOW })).toThrow(BusyError);
      expect(Date.now() - started).toBeGreaterThanOrEqual(1000);
      expect(() => openTwin(home)).toThrow(BusyError);
    } finally {
      holder.exec("ROLLBACK");
      holder.close();
    }
    accept(home, [id], { now: NOW });
    read(home, (db) => expect(prove(db, "Laser cutting").answer).toBe("proven"));
  }, 30_000);

  it("is refused on a mirror, and nothing is suggested there", () => {
    const home = twin("mirror");
    const before = rows(home);
    expect(suggest(home, terraform)).toBe("refused");
    expect(() => accept(home, [1], { now: NOW })).toThrow(/mirror/);
    expect(() => addDocument(home, { name: "x.txt", text: NOTES })).toThrow(/mirror/);
    expect(rows(home)).toEqual(before);
  });

  it("waits while a restore runs, and is never lost", () => {
    const home = twin();
    const doc = notes(home);
    suggest(home, laser(doc));
    const id = idOf(home, laser(doc));
    const release = takeLock(home, "restore");
    try {
      expect(() => accept(home, [id], { now: NOW })).toThrow(BusyError);
    } finally {
      release();
    }
    expect(waiting(home).map((row) => row.id)).toEqual([id]);
    accept(home, [id], { now: NOW });
    read(home, (db) => expect(prove(db, "Laser cutting").answer).toBe("proven"));
  });

  it("is refused while a restore that was stopped is not finished", () => {
    const home = twin();
    const doc = notes(home);
    suggest(home, laser(doc));
    const id = idOf(home, laser(doc));
    const left = `${home}.before-restore-2026-07-01T09-00-00Z`;
    fs.mkdirSync(left);
    fs.writeFileSync(path.join(left, RESTORE_NOT_FINISHED), "A restore stopped here.");
    expect(() => accept(home, [id], { now: NOW })).toThrow(/restore/i);
    expect(waiting(home).map((row) => row.id)).toEqual([id]);
  });
});

describe("a no", () => {
  it("keeps the same suggestion, in other words from the same source, from coming back", () => {
    const home = twin();
    const doc = notes(home);
    suggest(home, laser(doc));
    const before = answers(home);
    refuse(home, [idOf(home, laser(doc))], { now: NOW });
    expect(suggest(home, { ...laser(doc), passage: "Shop notes, spring." })).toBe("seen");
    expect(waiting(home)).toHaveLength(0);
    expect(read(home, (db) => listSuggestions(db, "no"))).toHaveLength(1);
    expect(answers(home)).toEqual(before);
  });

  it("keeps a reworded summary refused after a no, without creating a new row", () => {
    const home = twin();
    const doc = notes(home);
    const first: NewSuggestion = {
      source: doc,
      change: { do: "fact", kind: "skill", name: "Laser cutting", summary: "Cuts gussets on the shop's laser." },
      passage: "I run the laser cutter for gussets every week.",
    };
    expect(suggest(home, first, { now: NOW })).toBe("added");
    refuse(home, [idOf(home, first)], { now: NOW });
    expect(
      suggest(
        home,
        {
          source: doc,
          change: { do: "fact", kind: "skill", name: "Laser cutting", summary: "Operates the shop laser for gussets." },
          passage: "Shop notes, spring.",
        },
        { now: NOW },
      ),
    ).toBe("seen");
    expect(waiting(home)).toHaveLength(0);
    expect(read(home, (db) => listSuggestions(db, "no"))).toHaveLength(1);

    // Also when the fact is already confirmed on file (non-whole refusal): reworded summary from the same source stays no.
    const confirmed = addOwnFact(home, { do: "fact", kind: "project", name: "Tide table" }, { now: NOW });
    expect(confirmed.link).toMatch(/^sosia:fact\/\d+$/);
    const onConfirmed: NewSuggestion = {
      source: doc,
      change: { do: "fact", kind: "project", name: "Tide table", summary: "Made timetables." },
      passage: "Shop notes, spring.",
    };
    expect(suggest(home, onConfirmed, { now: NOW })).toBe("added");
    refuse(home, [idOf(home, onConfirmed)], { now: NOW });
    expect(
      suggest(
        home,
        {
          source: doc,
          change: { do: "fact", kind: "project", name: "Tide table", summary: "Wrote the timetables." },
          passage: "Shop notes, spring.",
        },
        { now: NOW },
      ),
    ).toBe("seen");
    expect(waiting(home)).toHaveLength(0);
  });
});

describe("a yes taken back", () => {
  for (const [what, make] of [
    ["a new skill", (doc: string) => laser(doc)],
    ["a disputed skill", () => terraform],
    ["a level", (doc: string): NewSuggestion => ({ source: doc, change: { do: "level", kind: "skill", name: "TypeScript", level: "expert" }, passage: "Shop notes, spring." })],
    ["a denial", (doc: string): NewSuggestion => ({ source: doc, change: { do: "evidence", kind: "skill", name: "SQL", stance: "denies" }, passage: "Shop notes, spring." })],
  ] as const) {
    it(`leaves every row as before the yes: ${what}`, () => {
      const home = twin();
      const doc = notes(home);
      const s = make(doc);
      suggest(home, s);
      const id = idOf(home, s);
      const before = rows(home);
      const said = answers(home);
      accept(home, [id], { now: NOW });
      expect(rows(home)).not.toEqual(before);
      takeBack(home, id);
      expect(rows(home)).toEqual(before);
      expect(answers(home)).toEqual(said);
    });
  }

  it("does not bring back evidence the owner removed after the yes", () => {
    const home = twin();
    suggest(home, terraform);
    const id = idOf(home, terraform);
    accept(home, [id], { now: NOW });
    const gone = (() => {
      const db = new DatabaseSync(twinDbPath(home));
      try {
        // The evidence that was there before the yes; the owner removes one piece of it.
        const row = db.prepare("SELECT e.id FROM career_evidence e JOIN career_nodes n ON e.target = 'node:' || n.id WHERE n.name = 'Terraform' AND e.source <> ? AND e.source NOT LIKE 'sosia:suggestion/%' ORDER BY e.id LIMIT 1").get(REPO) as { id: number };
        db.prepare("DELETE FROM evidence_set_aside WHERE evidence_id = ?").run(row.id);
        db.prepare("DELETE FROM career_evidence WHERE id = ?").run(row.id);
        db.prepare("DELETE FROM find_index WHERE link = ?").run(`sosia:evidence/${row.id}`);
        return row.id;
      } finally {
        db.close();
      }
    })();
    takeBack(home, id);
    const after = rows(home);
    expect((after.career_evidence as Array<{ id: number }>).map((row) => row.id)).not.toContain(gone);
    expect((after.find_index as Array<{ link: string }>).map((row) => row.link)).not.toContain(`sosia:evidence/${gone}`);
    expect(after.evidence_set_aside).toEqual([]);
    expect(waiting(home).map((row) => row.id)).toEqual([id]);
  });

  it("keeps no passage in what it needs to take a yes back", () => {
    const home = twin();
    suggest(home, terraform);
    const id = idOf(home, terraform);
    const passages = read(home, (db) => (db.prepare("SELECT passage FROM career_evidence").all() as Array<{ passage: string }>).map((row) => row.passage));
    accept(home, [id], { now: NOW });
    const undo = read(home, (db) => (db.prepare("SELECT undo FROM suggestions WHERE id = ?").get(id) as { undo: string }).undo);
    for (const passage of passages) expect(undo).not.toContain(passage);
  });

  it("is refused while a later yes changed the same fact", () => {
    const home = twin();
    const doc = notes(home);
    const level: NewSuggestion = { source: doc, change: { do: "level", kind: "skill", name: "Fortran", level: "intermediate" }, passage: "Fortran came back for the jig maths." };
    const first = addOwnFact(home, { do: "fact", kind: "skill", name: "Fortran" }, { now: NOW }).id;
    suggest(home, level);
    accept(home, [idOf(home, level)], { now: "2026-07-02T10:00:00.000Z" });
    expect(() => takeBack(home, first)).toThrow(/later/);
    takeBack(home, idOf(home, level));
    takeBack(home, first);
    read(home, (db) => expect(prove(db, "Fortran").answer).toBe("withdrawn"));
  });
});

describe("the format", () => {
  it("is at least 5, with the suggestions, the documents, evidence that is a test and interviews", () => {
    const home = twin();
    expect(TWIN_FORMAT).toBeGreaterThanOrEqual(5);
    const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
    try {
      const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((row) => row.name);
      expect(names).toEqual(expect.arrayContaining(["suggestions", "documents", "evidence_set_aside", "interviews"]));
    } finally {
      db.close();
    }
  });
});
