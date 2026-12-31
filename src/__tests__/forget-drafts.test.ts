import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { makeBackup } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { forget, whatGoes } from "../forget.ts";
import { addWriting, openWriting, writingPrint } from "../writing.ts";
let home: string;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-forget-drafts-")); makeDemo({ home }); });
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));
const id = "11111111-1111-4111-8111-111111111111";
const draft = "draftquartzmarker I would like to arrange our meeting tomorrow";
const approved = "approvedquartzmarker I would like to meet with you next week";
const fingerprint = (text: string) => writingPrint({ kind: "chat", text });
for (const training of [false, true]) it(`forgets ${training ? "approved training" : "pending"} pair from live store and backup`, async () => {
  const db = openWriting(home);
  let piece = 0;
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS draft_pairs (id TEXT PRIMARY KEY, neighbour TEXT, draft TEXT, approved TEXT, state TEXT, fingerprint TEXT, draft_fingerprint TEXT, model TEXT, side TEXT)`);
    db.prepare("INSERT INTO draft_pairs (id, neighbour, draft, approved, state, fingerprint, draft_fingerprint, model, side) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, "Writer", draft, approved, training ? "own" : "ask", fingerprint(approved), fingerprint(draft), "test", "work");
    if (training) {
      addWriting(db, { source: "neighbour-draft", id, kind: "chat", writtenAt: "2020-01-01", text: approved });
      piece = Number(db.prepare("SELECT id FROM pieces WHERE external_id = ?").get(id)!.id);
    }
  } finally { db.close(); }
  await makeBackup({ home });
  const link = training ? `sosia:writing/${piece}` : `sosia:draft/${id}`;
  expect(whatGoes(home, link).kind).toBe(training ? "writing" : "draft");
  await forget(home, link);
  const clean = openWriting(home);
  try {
    expect(clean.prepare("SELECT * FROM draft_pairs").all()).toEqual([]);
    expect(clean.prepare("SELECT * FROM pieces WHERE external_id = ?").all(id)).toEqual([]);
    for (const text of [draft, approved]) expect(clean.prepare("SELECT 1 FROM forgotten WHERE fingerprint = ?").get(fingerprint(text))).toBeTruthy();
  } finally { clean.close(); }
  for (const file of [path.join(home, "writing.db"), ...fs.readdirSync(path.join(home, "backups")).map(name => path.join(home, "backups", name))]) {
    const bytes = fs.readFileSync(file);
    expect(bytes.includes("draftquartzmarker")).toBe(false);
    expect(bytes.includes("approvedquartzmarker")).toBe(false);
  }
});
for (const backupOnly of [false, true]) it(`forgets shared draft pairs and training pieces (${backupOnly ? "backup only" : "live and backup"})`, async () => {
  const otherId = "22222222-2222-4222-8222-222222222222";
  const otherApproved = "otherquartzmarker I prefer to meet you next Friday instead";
  const db = openWriting(home);
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS draft_pairs (id TEXT PRIMARY KEY, neighbour TEXT, draft TEXT, approved TEXT, state TEXT, fingerprint TEXT, draft_fingerprint TEXT, model TEXT, side TEXT)`);
    for (const [key, text] of [[id, approved], [otherId, otherApproved]]) {
      db.prepare("INSERT INTO draft_pairs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(key!, "Writer", draft, text!, "own", fingerprint(text!), fingerprint(draft), "test", "work");
      addWriting(db, { source: "neighbour-draft", id: key!, kind: "chat", writtenAt: "2020-01-01", text: text! });
    }
  } finally { db.close(); }
  await makeBackup({ home });
  // The second pair survives only in the older backup; expansion must happen there too.
  const live = openWriting(home);
  try {
    live.exec("PRAGMA secure_delete = ON");
    if (backupOnly) {
      live.prepare("DELETE FROM draft_pairs WHERE id = ?").run(otherId);
      live.prepare("DELETE FROM pieces WHERE external_id = ?").run(otherId);
    }
    live.exec("VACUUM");
  } finally { live.close(); }
  await forget(home, `sosia:draft/${id}`);
  for (const file of [path.join(home, "writing.db"), ...fs.readdirSync(path.join(home, "backups")).map(name => path.join(home, "backups", name))]) {
    const bytes = fs.readFileSync(file);
    for (const marker of ["draftquartzmarker", "approvedquartzmarker", "otherquartzmarker"]) expect(bytes.includes(marker)).toBe(false);
  }
});
