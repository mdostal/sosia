// Notes other programs keep about the owner (story rt-20): an adapter reads a
// folder of Markdown notes, lists only titles and dates without storing
// anything, respects folders marked never read, keeps ticked notes as documents
// with suggestions that open at their line and carry their origin, shows
// corrections beside the piece they correct without taking either away, and
// suggests only what is new on re-read or edits. Made-up people and folders only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { refuseFolder } from "../intake.ts";
import { listNotesFolder, readTickedNotes } from "../material/notes.ts";
import { listWaiting } from "../owner.ts";
import { accept, listSuggestions, refuse } from "../record.ts";
import { open } from "../twin.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-notes-"));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const NOW = "2026-07-01T10:00:00.000Z";

function twin(mode: "own" | "mirror" = "own"): string {
  const home = path.join(root, `twin-${mode}`);
  makeDemo({ home, mode });
  return home;
}

function read<T>(home: string, work: (db: ReturnType<typeof openTwin>) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function put(file: string, text: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
  return file;
}

describe("notes adapter (rt-20)", () => {
  it("lists only titles and dates from a folder of made-up notes, and stores nothing until one is ticked (AC 1)", () => {
    const home = twin();
    const folder = path.join(root, "mnemosyne");
    put(
      path.join(folder, "2025-kiln-role.md"),
      [
        "---",
        "title: Cedar Kilns role",
        "date: 2025-04-12",
        "---",
        "# Cedar Kilns role",
        "",
        "Role: Lead Potter at Cedar Kilns (2023-2025)",
        "Skill: Glaze chemistry",
      ].join("\n"),
    );
    put(
      path.join(folder, "workshop-training.md"),
      ["# Raku Firing Workshop", "", "Training: High-temp Raku firing (2024)"].join("\n"),
    );

    const docsBefore = read(home, (db) => db.prepare("SELECT count(*) AS n FROM documents").get() as { n: number }).n;
    const suggestionsBefore = read(home, (db) => listSuggestions(db).length);

    const listed = listNotesFolder(home, folder);
    expect(listed.refused).toBe(false);
    expect(listed.notes).toHaveLength(2);
    for (const note of listed.notes) {
      expect(Object.keys(note).sort()).toEqual(["date", "path", "title"]);
      expect(note.title).toBeTruthy();
      expect(note.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(listed.notes.map((n) => n.title)).toContain("Cedar Kilns role");
    expect(listed.notes.map((n) => n.title)).toContain("Raku Firing Workshop");

    // Nothing was stored in the twin.
    const docsAfter = read(home, (db) => db.prepare("SELECT count(*) AS n FROM documents").get() as { n: number }).n;
    const suggestionsAfter = read(home, (db) => listSuggestions(db).length);
    expect(docsAfter).toBe(docsBefore);
    expect(suggestionsAfter).toBe(suggestionsBefore);

    // Folder itself is untouched (read-only).
    expect(fs.readdirSync(folder).sort()).toEqual(["2025-kiln-role.md", "workshop-training.md"]);
  });

  it("hides all titles from a folder marked never read, including refused subfolders (AC 2)", () => {
    const home = twin();
    const folder = path.join(root, "notes");
    const family = path.join(folder, "family-health");
    put(path.join(folder, "work.md"), "# Studio work\n\nSkill: Wheel throwing\n");
    put(path.join(family, "private.md"), "# Family checkup\n\nPrivate note that must never appear.\n");

    refuseFolder(home, family);

    // Listing parent skips refused subfolder completely.
    const parentListed = listNotesFolder(home, folder);
    expect(parentListed.refused).toBe(false);
    expect(parentListed.skippedFolders).toBe(1);
    expect(parentListed.notes.map((n) => n.title)).toEqual(["Studio work"]);

    // Listing the refused folder directly lists no titles at all.
    const refusedListed = listNotesFolder(home, family);
    expect(refusedListed.refused).toBe(true);
    expect(refusedListed.notes).toEqual([]);

    // Attempting to tick a note inside a refused folder refuses it and stores nothing.
    const tried = readTickedNotes(home, { folder, notes: ["family-health/private.md"] }, { now: NOW });
    expect(tried.read).toEqual([]);
    expect(tried.refused).toBe(1);
  });

  it("keeps a ticked note as a document, gives waiting suggestions with origin, and opens at the line (AC 3)", () => {
    const home = twin();
    const folder = path.join(root, "mnemosyne");
    const noteText = [
      "---",
      "title: Cedar Kilns notes",
      "date: 2025-06-10",
      "---",
      "# Cedar Kilns notes",
      "",
      "Role: Lead Potter at Cedar Kilns (2023-2025)",
      "Skill: Glaze chemistry",
      "Decision: Switched studio to electric kilns (2024)",
    ].join("\n");
    put(path.join(folder, "cedar.md"), noteText);

    const outcome = readTickedNotes(home, { folder, notes: ["cedar.md"], program: "mnemosyne" }, { now: NOW });
    expect(outcome.read).toHaveLength(1);
    expect(outcome.read[0]!.added).toBe(true);
    expect(outcome.suggested).toBe(3);
    expect(outcome.seen).toBe(0);

    const docLink = outcome.read[0]!.link;
    const waiting = read(home, (db) => listWaiting(db).items.filter((row) => row.from?.startsWith(docLink)));
    expect(waiting).toHaveLength(3);

    // Every suggestion waits for the owner, has a line anchor that opens to the exact line, and carries origin.
    for (const row of waiting) {
      expect(row.from).toMatch(new RegExp(`^${docLink}#line=\\d+$`));
      const opened = read(home, (db) => open(db, row.from!));
      expect(opened).not.toBeNull();
      expect(opened && "lines" in opened ? opened.lines.find((line) => line.here)?.text : null).toBe(row.passage);
      const origin = read(home, (db) => db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(`sosia:suggestion/${row.id}`) as { program: string } | undefined);
      expect(origin).toEqual({ program: "mnemosyne" });
    }

    // Document itself also carries origin, and nothing became confirmed without the owner's yes.
    const docOrigin = read(home, (db) => db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(docLink) as { program: string } | undefined);
    expect(docOrigin).toEqual({ program: "mnemosyne" });
    const confirmedGlaze = read(home, (db) => db.prepare("SELECT id FROM career_nodes WHERE name = 'Glaze chemistry'").get());
    expect(confirmedGlaze).toBeUndefined();
  });

  it("shows a correction beside the piece it corrects when both notes are ticked, without taking either away (AC 4)", () => {
    const home = twin();
    const folder = path.join(root, "mnemosyne");
    put(
      path.join(folder, "earlier.md"),
      ["# Tooling note", "", "Skill: Terraform"].join("\n"),
    );
    put(
      path.join(folder, "correction.md"),
      [
        "---",
        "title: Tooling correction",
        "date: 2025-07-01",
        "---",
        "# Tooling correction",
        "",
        "Corrects: Skill: Terraform — never used Terraform in production",
      ].join("\n"),
    );

    const outcome = readTickedNotes(home, { folder, notes: ["earlier.md", "correction.md"] }, { now: NOW });
    expect(outcome.read).toHaveLength(2);
    expect(outcome.suggested).toBe(2);

    const waiting = read(home, (db) => listWaiting(db).items.filter((row) => row.change?.name === "Terraform"));
    expect(waiting).toHaveLength(2);
    const original = waiting.find((row) => row.change?.do === "fact")!;
    const correction = waiting.find((row) => row.change?.do === "evidence" && row.change.stance === "denies")!;
    expect(original).toBeDefined();
    expect(correction).toBeDefined();

    // Both stand beside each other in `against`, and neither is taken away.
    expect(correction.against).toContainEqual(expect.objectContaining({ link: original.link, suggestion: original.id, stance: "affirms" }));
    expect(original.against).toContainEqual(expect.objectContaining({ link: correction.link, suggestion: correction.id, stance: "denies" }));
  });

  it("suggests only what is new when the same note is read twice or changed and read again (AC 5)", () => {
    const home = twin();
    const folder = path.join(root, "mnemosyne");
    const file = put(
      path.join(folder, "skills.md"),
      ["# Ceramic skills", "", "Skill: Glaze chemistry", "Skill: Wheel throwing"].join("\n"),
    );

    const first = readTickedNotes(home, { folder, notes: ["skills.md"] }, { now: NOW });
    expect(first.suggested).toBe(2);
    expect(first.seen).toBe(0);

    // Same note read again: nothing new suggested.
    const second = readTickedNotes(home, { folder, notes: ["skills.md"] }, { now: NOW });
    expect(second.suggested).toBe(0);
    expect(second.seen).toBe(2);
    expect(second.read[0]!.added).toBe(false);

    // Owner accepts one and refuses the other; then the note is edited to add a third skill.
    const waiting = read(home, (db) => listWaiting(db).items.filter((row) => row.change?.name === "Glaze chemistry" || row.change?.name === "Wheel throwing"));
    accept(home, [waiting.find((w) => w.change?.name === "Glaze chemistry")!.id], { now: NOW });
    refuse(home, [waiting.find((w) => w.change?.name === "Wheel throwing")!.id], { now: NOW });

    put(
      file,
      ["# Ceramic skills", "", "Skill: Glaze chemistry", "Skill: Wheel throwing", "Skill: Kiln repair"].join("\n"),
    );

    const third = readTickedNotes(home, { folder, notes: ["skills.md"] }, { now: NOW });
    expect(third.suggested).toBe(1);
    expect(third.seen).toBe(2);
    const nowWaiting = read(home, (db) => listWaiting(db).items.filter((row) => row.change?.name === "Kiln repair"));
    expect(nowWaiting).toHaveLength(1);
  });
});
