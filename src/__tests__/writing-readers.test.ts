// Who a piece was written to (rt-105): kept for the owner, gone with the piece.
// Every person and mail here is made up; every test makes its own twin.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DEMO_OWNER, makeDemo } from "../demo.ts";
import { forget } from "../forget.ts";
import { addFolder, syncIntake } from "../intake.ts";
import { readMail } from "../material/mail.ts";
import { addWriting, dropBoilerplate, leaveOut, listWriting, openWriting, ownerSays, SOSIA_CHAT, type WritingInput } from "../writing.ts";

const NOW = "2026-07-01T10:00:00.000Z";
const LONG = "I fixed the kiln door last night and it closes without a fight now.";
const READER = "Quillfeather Ambrose <quillfeather@example.com>";

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-readers-"));
  home = path.join(root, "twin");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function writing<T>(work: (db: DatabaseSync) => T): T {
  const db = openWriting(home);
  try { return work(db); } finally { db.close(); }
}
interface Row { state: string; reason: string | null; said: number; readers: string | null }
const rows = () => writing((db) => (db.prepare("SELECT state, reason, owner_said AS said, readers FROM pieces ORDER BY id").all() as unknown as Row[]).map((row) => ({ ...row, readers: row.readers === null ? null : JSON.parse(row.readers) as string[] })));
const piece = (over: Partial<WritingInput> = {}): WritingInput => ({ source: "mail", id: "1", kind: "email", writtenAt: "2014-05-02", title: "Kiln", text: LONG, readers: [READER], ...over });
/** Every byte of the store and whatever lies beside it, free pages too. */
const bytes = () => fs.readdirSync(home).filter((name) => name.startsWith("writing.db")).map((name) => fs.readFileSync(path.join(home, name)).toString("latin1")).join("\n").toLowerCase();

const eml = (headers: string[], text = LONG, date = "Fri, 2 May 2014 10:00:00 +0000") =>
  [`From: ${DEMO_OWNER} <juno@example.com>`, ...headers, `Date: ${date}`, "Subject: Kiln", "Message-ID: <one@example.com>", "Content-Type: text/plain; charset=utf-8", "", text].join("\n");

async function takeIn(message: string): Promise<string> {
  const folder = path.join(root, "mail"), file = path.join(folder, "one.eml");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(file, message);
  if (!fs.existsSync(home)) makeDemo({ home });
  addFolder(home, folder);
  await syncIntake(home, { now: NOW });
  return file;
}

const SENT = ["To: Robin Vale <robin@example.com>, sam@example.com", "Cc: \"Orr, Ada\" <ada@example.com>", "Bcc: Hidden Reader <hidden@example.com>"];
const BOTH = ["Robin Vale <robin@example.com>", "sam@example.com", "Orr, Ada <ada@example.com>"];

describe("who a sent mail was written to", () => {
  it("is everybody under To and Cc, and nobody under Bcc", async () => {
    await takeIn(eml(SENT));
    expect(rows()).toMatchObject([{ readers: BOTH }]);
    expect(bytes()).not.toContain("hidden");
  });

  it.each([
    ["encoded and folded names", ["To: =?utf-8?Q?Ren=C3=A9e_Marsh?= <renee@example.com>,", " =?utf-8?B?TG91LCBQZWxs?= <lou@example.com>"], ["Renée Marsh <renee@example.com>", "Lou, Pell <lou@example.com>"]],
    ["a group", ["To: Kiln crew: ada@example.com, \"Bo; the potter\" <bo@example.com>;"], ["ada@example.com", "Bo; the potter <bo@example.com>"]],
    ["an empty group", ["To: undisclosed-recipients:;"], null],
    ["whitespace-only encoded words", ["To: =?utf-8?B?ICAg?="], null],
    ["unmatched closing delimiters before a parenthesised comment", ["To: odd>, ada@example.com (Orr, Ada)"], ["odd>", "Orr, Ada <ada@example.com>"]],
    ["multiple To and Cc headers", ["To: Robin Vale <robin@example.com>", "To: Sam", " Orr <sam@example.com>", "Cc: ada@example.com", "Cc: bo@example.com", "Bcc: hidden@example.com"], ["Robin Vale <robin@example.com>", "Sam Orr <sam@example.com>", "ada@example.com", "bo@example.com"]],
  ])("reads %s", (_name, headers, readers) => {
    expect(readMail(Buffer.from(eml(headers))).readers).toEqual(readers);
  });

  it("is unknown when the source names nobody, and nothing says nobody", async () => {
    await takeIn(eml([]));
    writing((db) => addWriting(db, { source: SOSIA_CHAT, id: "c/0", kind: "chat", writtenAt: NOW.slice(0, 10), text: LONG.replace("kiln", "loom"), readers: [] }));
    expect(rows().map((row) => row.readers)).toEqual([null, null]);
    expect(writing((db) => db.prepare("SELECT count(*) AS n FROM pieces WHERE readers IS NULL").get()!.n)).toBe(2);
  });

  it("is filled in on a piece from before when the mail is read again, and the yes stays", async () => {
    const file = await takeIn(eml(SENT, LONG, "Thu, 2 May 2024 10:00:00 +0000"));
    writing((db) => ownerSays(db, "own", { kind: "email" }));
    writing((db) => db.exec("ALTER TABLE pieces DROP COLUMN readers"));
    fs.utimesSync(file, new Date(NOW), new Date(NOW));
    await syncIntake(home, { now: NOW });
    expect(rows()).toEqual([{ state: "own", reason: "written since assistants", said: 1, readers: BOTH }]);
  });

  it("is not lost when the piece comes again without it", () => {
    writing((db) => { addWriting(db, piece()); addWriting(db, piece({ readers: null })); });
    expect(rows()[0]!.readers).toEqual([READER]);
  });
});

describe("a piece that goes takes its readers with it", () => {
  const gone = () => {
    expect(rows().filter((row) => row.readers !== null)).toEqual([]);
    expect(bytes()).not.toContain("quillfeather");
  };
  /** Enough pieces that the store has many pages. */
  const many = (over: (n: number) => Partial<WritingInput> = () => ({})) =>
    writing((db) => { for (let n = 0; n < 60; n += 1) addWriting(db, piece({ id: String(n), text: `${LONG} It was try number ${n} of many.`, ...over(n) })); });

  it("taken back", () => {
    many();
    writing((db) => { for (let n = 0; n < 60; n += 1) leaveOut(db, "mail", String(n)); });
    gone();
  });

  it("left out when it is read again", () => {
    many();
    many(() => ({ title: "Fwd: Kiln" }));
    gone();
  });

  it("left out as only boilerplate", () => {
    const block = "Juno Pell weaves and fires for the made-up guild of the lower valley.";
    many(() => ({ text: block }));
    // The same words are one piece; five different pieces share the block.
    writing((db) => { for (let n = 100; n < 106; n += 1) addWriting(db, piece({ id: String(n), text: `${block}\n\nNote ${n}` })); });
    writing((db) => { db.prepare("DELETE FROM pieces WHERE CAST(external_id AS INTEGER) < 100").run(); expect(dropBoilerplate(db)).toBeGreaterThan(0); });
    expect(rows().every((row) => row.state === "left out")).toBe(true);
    gone();
  });

  it("forgotten", () => {
    makeDemo({ home });
    writing((db) => addWriting(db, piece()));
    forget(home, writing((db) => listWriting(db))[0]!.link, { now: NOW });
    gone();
  });

  it("never stored for one that is left out from the start", () => {
    writing((db) => addWriting(db, piece({ title: "Fwd: Kiln" })));
    gone();
  });
});

describe("the names stay with the owner", () => {
  it("are not in what the training script reads, nor in what the writing command prints", () => {
    writing((db) => addWriting(db, piece()));
    const trained = execFileSync("python3", ["-B", "-c", "import json, sys; sys.path.insert(0, sys.argv[1]); import voice; print(json.dumps(voice.pieces(sys.argv[2], 'email')))",
      path.resolve(import.meta.dirname, "../../training"), path.join(home, "writing.db")], { encoding: "utf8" });
    expect(trained).toContain("kiln door");
    const cli = path.resolve(import.meta.dirname, "../cli.ts");
    const printed = ["status", "list"].map((action) => execFileSync(process.execPath, [cli, "writing", action, "--home", home], { encoding: "utf8" })).join("\n");
    expect(`${trained}\n${printed}`.toLowerCase()).not.toContain("quillfeather");
  });
});
