// A forget can be stopped anywhere: another program holds a file, the disk is full, the machine goes off. What is left to do is
// noted in the folder, and the next forget does it to the end, for the source it was about, whichever source that one names.
// Here it is stopped at every write there is, one after the other. Every name, paper and chat is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openChats, saveChat } from "../app/chats.ts";
import { makeBackup } from "../backup.ts";
import { openChoices } from "../choices.ts";
import { chooseSeen, chooseSourceSeen, seenOf } from "../for-others.ts";
import { DamagedCopyError, forget, ForgetError } from "../forget.ts";
import { createTwin, setMeta, twinDbPath, UNFINISHED_FORGET_FILE } from "../home.ts";
import { accept, addDocument, suggest, type Change } from "../record.ts";
import { addWriting, listWriting, openWriting, SOSIA_CHAT } from "../writing.ts";
import { stopAt } from "./stop-at.ts";

const KEPT = "twin.db.after-switch-2026-06-01T10-00-00Z";
let root: string, start: string, n = 0;
const A = { chat: "00000000-0000-4000-8000-0000000000aa", name: "Long Shelf", code: "code 4471" }, B = { chat: "00000000-0000-4000-8000-0000000000bb", name: "Wide Shelf", code: "code 5582" };
const at = (): { now: string } => ({ now: new Date(Date.parse("2026-07-01T10:00:00.000Z") + 60_000 * (n += 1)).toISOString() });
const read = <T>(home: string, work: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(twinDbPath(home), { readOnly: true }); try { return work(db); } finally { db.close(); } };
const both = <T>(home: string, work: (db: DatabaseSync, marks: DatabaseSync) => T): T => { const marks = openChoices(home); try { return read(home, (db) => work(db, marks)); } finally { marks.close(); } };
const one = (name: string, code?: string): Change => ({ do: "fact", kind: "project", name, ...(code ? { summary: code } : {}) }) as Change;
function yes(home: string, change: Change, words: string, file?: string): { link: string; fact: number } {
  const { link } = addDocument(home, { name: `sheet-${(n += 1)}.txt`, text: words, ...(file ? { file } : {}) }, at());
  suggest(home, { source: link, passage: words, change }, at());
  return { link, fact: Number(accept(home, [read(home, (db) => Number(db.prepare("SELECT max(id) AS id FROM suggestions").get()!.id))], at())[0]!.link.split("/")[1]) };
}
const withChat = (home: string, { chat, code }: typeof A, links: string[]): void => {
  const chats = openChats(home);
  try { saveChat(chats, { id: chat, said: [{ by: "owner", text: "What does the sheet say?" }, { by: "model", text: `It says ${code}.` }], sent: links }, 0); } finally { chats.close(); }
  const writing = openWriting(home);
  try { addWriting(writing, { source: SOSIA_CHAT, id: `${chat}/0`, kind: "chat", writtenAt: "2026-07-01", text: `Tell me what is meant with ${code} and how long the whole thing was`, thread: chat }); } finally { writing.close(); }
};
/** Every file of the folder that has this in it, and every file in a backup. */
const traces = (home: string, value: string): string[] => fs.readdirSync(home, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).flatMap((entry) => {
  const file = path.join(entry.parentPath, entry.name), own = fs.readFileSync(file).includes(value) ? [entry.name] : [];
  if (!entry.name.endsWith(".sosia")) return own;
  const db = new DatabaseSync(file, { readOnly: true });
  try { return [...own, ...(db.prepare("SELECT path, data FROM files WHERE kind = 'file'").all() as Array<{ path: string; data: Uint8Array }>).filter((row) => Buffer.from(row.data).includes(value)).map((row) => `${entry.name}:${row.path}`)]; } finally { db.close(); }
});
let a: { link: string; fact: number }, b: typeof a;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-stopped-"));
  start = path.join(root, "start");
  const db = createTwin(twinDbPath(start), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
  b = yes(start, one(B.name, B.code), `Wide Shelf, ${B.code}.`);
  a = yes(start, one(A.name, A.code), `Long Shelf, ${A.code}.`);
  both(start, (db, marks) => { chooseSourceSeen(marks, "facts", "public"); for (const { fact } of [a, b]) chooseSeen(db, marks, `sosia:fact/${fact}`, "private"); });
  for (const [who, had] of [[A, a], [B, b]] as const) withChat(start, who, [had.link, `sosia:fact/${had.fact}`]);
  await makeBackup({ home: start, now: new Date(at().now) });
  fs.copyFileSync(twinDbPath(start), `${twinDbPath(start)}.before-upgrade`);
  // And the twin that is kept when the owner goes back to GigRadar's copy.
  fs.copyFileSync(twinDbPath(start), path.join(start, KEPT));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("a forget that is stopped at any write", () => {
  it.each(["the same source", "another source", "another source that has its number"])("is done to the end by forgetting %s", (next) => {
    for (let stop = 1, done = false; !done; stop += 1) {
      const home = path.join(root, "now"), where = `stopped at write ${stop}`;
      fs.rmSync(home, { recursive: true, force: true });
      fs.cpSync(start, home, { recursive: true });
      done = stopAt(stop, () => void forget(home, a.link, at()));
      const noted = fs.existsSync(path.join(home, UNFINISHED_FORGET_FILE)), there = read(home, (db) => db.prepare("SELECT 1 FROM documents WHERE id = ?").get(Number(a.link.split("/")[1])) !== undefined);
      if (!noted && traces(home, A.code).length) expect(there, `${where}: nothing is noted and it cannot be forgotten`).toBe(true);
      if (!there && noted) for (const name of fs.readdirSync(home)) if (name.startsWith(".forget-un")) expect(fs.readFileSync(path.join(home, name), "utf8"), where).not.toContain("Shelf");
      let other = b, stays: string | undefined;
      if (next !== "the same source") {
        if (next.endsWith("number") && !there) {
          // What was written since has nothing to do with it.
          other = yes(home, one("Tall Shelf"), "Tall Shelf, plain sheet.");
          expect(other.link, where).toBe(a.link);
          stays = "00000000-0000-4000-8000-0000000000cc";
          const third = yes(home, one("Low Shelf"), "Low Shelf, plain sheet.");
          withChat(home, { ...A, chat: stays, code: "nothing much" }, [third.link, `sosia:fact/${third.fact}`]);
        }
        forget(home, other.link, at());
        if (!noted && there) forget(home, a.link, at());
      } else try { forget(home, a.link, at()); } catch (error) {
        expect(error, where).toBeInstanceOf(ForgetError);
        expect([noted, there], `${where}: it can be forgotten again until all is gone`).toEqual([false, false]);
      }
      expect(traces(home, A.code), where).toEqual([]);
      expect(fs.existsSync(path.join(home, UNFINISHED_FORGET_FILE)), `${where}: the note`).toBe(false);
      const writing = openWriting(home), chats = openChats(home);
      try {
        expect(chats.prepare("SELECT 1 FROM chats WHERE id = ?").get(A.chat), where).toBeUndefined();
        expect(JSON.stringify(listWriting(writing)), where).not.toContain(A.code);
        // And nothing else is.
        if (other !== b || next === "the same source") expect(chats.prepare("SELECT 1 FROM chats WHERE id = ?").get(B.chat), where).toBeDefined();
        if (stays) expect(chats.prepare("SELECT 1 FROM chats WHERE id = ?").get(stays), where).toBeDefined();
      } finally { writing.close(); chats.close(); }
      // What the owner made private still is.
      const back = yes(home, one(A.name), "Long Shelf says it again.").fact;
      expect(both(home, (db, marks) => seenOf(db, marks, `sosia:fact/${back}`).seen), where).toBe("private");
      if (done) expect(stop).toBeGreaterThan(20);
    }
  }, 120_000);

  it("is done to the end when a copy got damaged meanwhile and the owner leaves that one", () => {
    const home = path.join(root, "broke");
    fs.cpSync(start, home, { recursive: true });
    const other = new DatabaseSync(path.join(home, "chats.db"));
    other.exec("BEGIN IMMEDIATE");
    try { expect(() => forget(home, a.link, at())).toThrow(/stopped half way/); } finally { other.exec("ROLLBACK"); other.close(); }
    const bytes = fs.readFileSync(path.join(home, KEPT));
    fs.writeFileSync(path.join(home, KEPT), bytes.subarray(0, bytes.length / 2));
    expect(() => forget(home, b.link, at())).toThrow(DamagedCopyError);
    expect(fs.existsSync(path.join(home, UNFINISHED_FORGET_FILE))).toBe(true);
    expect(forget(home, b.link, { ...at(), leave: [KEPT] }).copiesLeft).toEqual([KEPT]);
    expect([...traces(home, A.code), ...traces(home, B.code)].filter((name) => name !== KEPT)).toEqual([]);
    expect(fs.existsSync(path.join(home, UNFINISHED_FORGET_FILE))).toBe(false);
  }, 30_000);

  it("takes away what a killed forget was working on, and no backup takes that in", async () => {
    const home = path.join(root, "killed");
    fs.cpSync(start, home, { recursive: true });
    const left = [".forget-4242-0a1b2c3d.tmp", ".forget-4242-0a1b2c3d.tmp-twin", ".forget-4242-0a1b2c3d.tmp-journal"];
    for (const name of left) fs.copyFileSync(twinDbPath(home), path.join(home, name));
    const made = await makeBackup({ home, now: new Date(at().now) });
    const db = new DatabaseSync(made.file, { readOnly: true });
    try { expect(db.prepare("SELECT path FROM files WHERE path LIKE '.forget-%'").all()).toEqual([]); } finally { db.close(); }
    forget(home, a.link, at());
    expect(fs.readdirSync(home).filter((name) => name.startsWith(".forget-"))).toEqual([]);
    expect(traces(home, A.code)).toEqual([]);
  }, 30_000);

  it.each(["a snapshot", "a backup"])("goes on when a kill left a journal beside %s", (which) => {
    const home = path.join(root, `journal-${which.slice(2)}`);
    fs.cpSync(start, home, { recursive: true });
    const snapshot = which === "a snapshot", name = snapshot ? "twin.db.before-upgrade" : path.join("backups", fs.readdirSync(path.join(home, "backups")).find((file) => file.endsWith(".sosia"))!);
    const file = path.join(home, name), db = new DatabaseSync(file);
    // The file half written, with its journal beside it: what is on the disk when the process is killed here.
    db.exec("PRAGMA journal_mode = DELETE; PRAGMA cache_size = 1; BEGIN IMMEDIATE");
    db.exec(snapshot ? "UPDATE documents SET text = text || hex(zeroblob(20000))" : "UPDATE files SET data = zeroblob(length(data)) WHERE data IS NOT NULL");
    for (const end of ["", "-journal"]) fs.copyFileSync(`${file}${end}`, path.join(root, `half${end}`));
    db.exec("ROLLBACK");
    db.close();
    for (const end of ["", "-journal"]) fs.renameSync(path.join(root, `half${end}`), `${file}${end}`);
    expect(forget(home, a.link, at()).copiesLeft).toBeUndefined();
    expect(traces(home, A.code)).toEqual([]);
    expect(traces(home, B.code)).not.toEqual([]);
  }, 30_000);

  it("is not stopped by what macOS writes beside a file, or by a folder with a name like its own", () => {
    const home = path.join(root, "beside");
    fs.cpSync(start, home, { recursive: true });
    fs.writeFileSync(path.join(home, "backups", "._one.sosia"), "Mac OS X        attributes");
    fs.mkdirSync(path.join(home, ".forget-1-0a1b2c3d.tmp"));
    expect(forget(home, a.link, at()).copiesLeft).toBeUndefined();
    fs.rmSync(path.join(home, "backups", "._one.sosia"));
    expect(traces(home, A.code)).toEqual([]);
  }, 30_000);

  it.each(["a snapshot", "a backup"])("names %s whose first page is gone: the words can still be in it", (which) => {
    const home = path.join(root, `no-head-${which.slice(2)}`);
    fs.cpSync(start, home, { recursive: true });
    const name = which === "a snapshot" ? "twin.db.before-upgrade" : path.join("backups", fs.readdirSync(path.join(home, "backups")).find((file) => file.endsWith(".sosia"))!);
    const bytes = fs.readFileSync(path.join(home, name));
    fs.writeFileSync(path.join(home, name), bytes.fill(0, 0, 4096));
    expect(bytes.includes(A.code)).toBe(true);
    expect(() => forget(home, a.link, at())).toThrow(DamagedCopyError);
    expect(read(home, (db) => db.prepare("SELECT 1 FROM documents WHERE id = ?").get(Number(a.link.split("/")[1])))).toBeDefined();
    expect(forget(home, a.link, { ...at(), leave: [name] }).copiesLeft).toEqual([name]);
    fs.rmSync(path.join(home, name));
    expect(traces(home, A.code)).toEqual([]);
  }, 30_000);

  it("says so, and leaves the chats of a source that is not done to the next one", () => {
    const home = path.join(root, "held");
    fs.cpSync(start, home, { recursive: true });
    const other = new DatabaseSync(path.join(home, "chats.db"));
    other.exec("BEGIN IMMEDIATE");
    try { expect(() => forget(home, a.link, at())).toThrow("Another program holds one of the twin's files. The forget stopped half way. Forget the same source again, or any other, to finish it."); } finally { other.exec("ROLLBACK"); other.close(); }
    expect(traces(home, A.code)).toContain("chats.db");
    forget(home, b.link, at());
    expect([traces(home, A.code), traces(home, B.code)]).toEqual([[], []]);
    expect(() => forget(home, a.link, at())).toThrow(`No document ${a.link.split("/")[1]}`);
  }, 30_000);
});
