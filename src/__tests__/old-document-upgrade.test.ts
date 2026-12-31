// rt-15: format-5 documents survive the addition of persisted scan metadata.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { makeDemo } from "../demo.ts";
import { openTwin, twinDbPath, TWIN_FORMAT } from "../home.ts";
import { addText } from "../record.ts";
import { open } from "../twin.ts";
import { upgradeTwin } from "../upgrade.ts";

it.each([5, 6])("upgrades format-%i documents and suggestions through their separate steps", (format) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-old-document-upgrade-"));
  try {
    makeDemo({ home, mode: "own" });
    const added = addText(home, { name: "Earlier notes", text: "I mixed the glaze.\nI fired the kiln." });
    const old = new DatabaseSync(twinDbPath(home));
    try {
      // Build the former schema from a synthetic current twin, as upgrade.test.ts does.
      const columns = old.prepare("PRAGMA table_info(documents)").all() as Array<{ name: string }>;
      if (format === 5 && columns.some((column) => column.name === "read_note")) old.exec("ALTER TABLE documents DROP COLUMN read_note");
      old.exec(`ALTER TABLE suggestions DROP COLUMN sources; PRAGMA user_version = ${format}`);
      if (format === 6) old.prepare("UPDATE documents SET read_note = 'pictures only' WHERE id = ?").run(added.id);
    } finally { old.close(); }
    const upgraded = upgradeTwin(home);
    expect(upgraded?.from).toBe(format);
    expect(upgraded!.to).toBe(TWIN_FORMAT);
    const db = openTwin(home);
    try {
      expect(db.prepare("SELECT read_note FROM documents WHERE id = ?").get(added.id)).toEqual({read_note: format === 6 ? "pictures only" : null});
      expect(db.prepare("SELECT name FROM pragma_table_info('suggestions') WHERE name='sources'").get()).toBeTruthy();
      expect(open(db, `${added.link}#line=2`)).toMatchObject({ name: "Earlier notes", note: null, lines: expect.arrayContaining([expect.objectContaining({ text: "I fired the kiln.", here: true })]) });
    } finally { db.close(); }
    expect(upgradeTwin(home)).toBeNull();
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
