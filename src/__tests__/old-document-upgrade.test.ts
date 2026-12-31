// rt-15: format-5 documents survive the addition of persisted scan metadata.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { makeDemo } from "../demo.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { addText } from "../record.ts";
import { open } from "../twin.ts";
import { upgradeTwin } from "../upgrade.ts";

it("upgrades format-5 documents without changing their text, names or line links", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-old-document-upgrade-"));
  try {
    makeDemo({ home, mode: "own" });
    const added = addText(home, { name: "Earlier notes", text: "I mixed the glaze.\nI fired the kiln." });
    const old = new DatabaseSync(twinDbPath(home));
    try {
      // Build the former schema from a synthetic current twin, as upgrade.test.ts does.
      const columns = old.prepare("PRAGMA table_info(documents)").all() as Array<{ name: string }>;
      if (columns.some((column) => column.name === "read_note")) old.exec("ALTER TABLE documents DROP COLUMN read_note");
      old.exec("PRAGMA user_version = 5");
    } finally { old.close(); }
    const upgraded = upgradeTwin(home);
    expect(upgraded?.from).toBe(5);
    expect(upgraded!.to).toBeGreaterThan(5);
    const db = openTwin(home);
    try {
      expect(open(db, `${added.link}#line=2`)).toMatchObject({ name: "Earlier notes", note: null, lines: expect.arrayContaining([expect.objectContaining({ text: "I fired the kiln.", here: true })]) });
    } finally { db.close(); }
    expect(upgradeTwin(home)).toBeNull();
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
