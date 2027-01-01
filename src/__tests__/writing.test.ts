// All mail here is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addWriting, dropBoilerplate, dropWriting, leaveOut, SOSIA_CHAT, isHeldBack, mask, openWriting, ownerSays, recheck, typedPart, writingStatus, type WritingInput } from "../writing.ts";

let home: string;
let db: DatabaseSync;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-writing-"));
  db = openWriting(home);
});
afterEach(() => {
  db.close();
  fs.rmSync(home, { recursive: true, force: true });
});
const LONG = "I fixed the kiln door last night and it closes without a fight now.";
const piece = (over: Partial<WritingInput> = {}): WritingInput => ({ source: "mail", id: "1", kind: "email", writtenAt: "2014-05-02", title: "Kiln", text: LONG, ...over });
const row = (id = "1") => db.prepare("SELECT * FROM pieces WHERE external_id = ?").get(id) as Record<string, unknown>;

describe("what the owner typed", () => {
  it("drops quoted mail, also when the header wraps, and the signature", () => {
    expect(typedPart("Yes, do it.\r\n\r\nOn Tue, Jan 1, 2013 at 9:00 AM, Sam Orr\r\n<sam@example.com> wrote:\r\n> Should I?")).toBe("Yes, do it.");
    expect(typedPart("Fine.\n> old\nBut check it.\n--\nRobin Vale\nVale Kilns")).toBe("Fine.\nBut check it.");
    expect(typedPart("Ok\n\n-----Original Message-----\nFrom: x")).toBe("Ok");
    expect(typedPart("On Monday I will be there.\nSee you.")).toBe("On Monday I will be there.\nSee you.");
  });
  it("masks what a model could repeat, and leaves normal numbers alone", () => {
    expect(mask("Hi Sam Orr,\nCall +1 (402) 555-0100 or sam@example.com, https://example.com/a?b=1")).toBe("Hi [name],\nCall [number] or [email], [link]");
    expect(mask("Hey there, it cost $1,200 in 2014 for 35 parts.")).toBe("Hey there, it cost $1,200 in 2014 for 35 parts.");
  });
});

describe("what may be learned from", () => {
  it.each([
    ["own", null, {}],
    ["ask", "written since assistants", { writtenAt: "2023-01-04" }],
    ["ask", "written since assistants", { writtenAt: "2022" }],
    ["own", null, { writtenAt: "2022-11-29T10:00:00Z" }],
    ["ask", "no date", { writtenAt: null }],
    ["held", "may be private", { text: `${LONG} The biopsy is on Friday.` }],
    ["held", "may hold a secret", { text: `${LONG} The password is kiln.` }],
    ["left out", "forwarded", { title: "Fwd: Kiln" }],
    ["left out", "automatic", { title: "Accepted: Kiln review" }],
    ["left out", "too short", { text: "Ok thanks" }],
  ] as const)("%s, %s", (state, reason, over) => {
    addWriting(db, piece(over));
    expect(row()).toMatchObject({ state, reason });
    if (state === "left out") expect(row().text).toBe("");
  });
  it("takes words typed in Sosia as the owner's own, whatever the date; a paste waits, however short", () => {
    const chat = (over: Partial<WritingInput>) => piece({ source: SOSIA_CHAT, kind: "chat", writtenAt: "2026-12-29", title: null, ...over });
    addWriting(db, chat({ id: "c1/0", text: "I want to plan the next frame build" }));
    addWriting(db, chat({ id: "c1/2", text: "ok", pasted: true }));
    addWriting(db, chat({ id: "c1/6", text: "?", pasted: true }));
    expect(row("c1/6")).toMatchObject({ state: "ask", reason: "pasted" });
    addWriting(db, chat({ id: "c1/4", text: "Here is the password for the kiln shed", pasted: true }));
    addWriting(db, chat({ id: "c2/0", text: "The same kind of words but from somewhere else entirely", source: "elsewhere" }));
    expect(["c1/0", "c1/2", "c1/4", "c2/0"].map((id) => [row(id).state, row(id).reason])).toEqual([["own", null], ["ask", "pasted"], ["held", "may hold a secret"], ["ask", "written since assistants"]]);
    // A later recheck keeps them where they are.
    recheck(db);
    expect(row("c1/0").state).toBe("own");
  });
  it("forgets one chat's words and only that chat's", () => {
    addWriting(db, piece({ source: SOSIA_CHAT, kind: "chat", id: "c1/0", writtenAt: "2026-12-29", text: "I want to plan the next frame build" }));
    addWriting(db, piece({ source: SOSIA_CHAT, kind: "chat", id: "c10/0", writtenAt: "2026-12-29", text: "Tell me about the kiln door hinge now" }));
    expect(dropWriting(db, SOSIA_CHAT, "c1")).toBe(1);
    expect(db.prepare("SELECT external_id FROM pieces").all().map((r) => (r as { external_id: string }).external_id)).toEqual(["c10/0"]);
  });
  it("takes the same text once, and running it again changes nothing", () => {
    addWriting(db, piece());
    addWriting(db, piece({ id: "2" }));
    addWriting(db, piece());
    expect(row()).toMatchObject({ state: "own" });
    expect(row("2")).toMatchObject({ state: "left out", reason: "same text twice" });
  });
  it("keeps what the owner decided", () => {
    addWriting(db, piece({ writtenAt: "2024-01-01" }));
    db.exec("UPDATE pieces SET state = 'own', reason = NULL, owner_said = 1");
    addWriting(db, piece({ writtenAt: "2024-01-01" }));
    expect(row()).toMatchObject({ state: "own", text: LONG });
    // Re-adding an owner-approved piece whose new judge state is left out keeps its words.
    addWriting(db, piece({ title: "Fwd: Kiln", writtenAt: "2024-01-01" }));
    expect(row()).toMatchObject({ state: "own", text: LONG, words: 14 });
    // Re-adding a piece taken back with leaveOut never writes its words or readers back.
    expect(leaveOut(db, "mail", "1")).toBe(true);
    expect(addWriting(db, piece({ readers: ["Ada Orr <ada@example.com>"] }))).toBe("left out");
    expect(row()).toMatchObject({ state: "left out", reason: "taken back", text: "", words: 0, title: null, readers: null });
  });
  it("lets the owner decide about letters to a partner and pasted text", () => {
    addWriting(db, piece({ id: "letter", text: `${LONG} I love you.` }));
    addWriting(db, piece({ id: "poem", kind: "poem", text: `${LONG} I still love you.` }));
    addWriting(db, piece({ id: "log", text: "starting unit failed to open device. ".repeat(60) }));
    addWriting(db, piece({ id: "told", text: `${LONG} I told them so. `.repeat(30) }));
    expect(["letter", "poem", "log", "told"].map((id) => row(id).state)).toEqual(["held", "own", "ask", "own"]);
  });
  it("rechecks earlier pieces, but not what the owner decided", () => {
    for (const id of ["1", "2"]) addWriting(db, piece({ id, text: `${LONG} ${id}` }));
    db.prepare("UPDATE pieces SET text = text || ' I love you'").run();
    db.prepare("UPDATE pieces SET owner_said = 1 WHERE external_id = '2'").run();
    expect(recheck(db)).toBe(1);
    expect([row("1").state, row("2").state]).toEqual(["held", "own"]);
  });
  it("records the owner's word for one kind only, and keeps it", () => {
    addWriting(db, piece({ id: "poem", kind: "poem", writtenAt: null }));
    addWriting(db, piece({ id: "late", writtenAt: "2024-01-01", text: `${LONG} Late.` }));
    expect(ownerSays(db, "own", { kind: "poem" })).toBe(1);
    addWriting(db, piece({ id: "poem", kind: "poem", writtenAt: null }));
    expect([row("poem").state, row("late").state]).toEqual(["own", "ask"]);
    expect(() => ownerSays(db, "own", {})).toThrow();
  });
  it("cuts paragraphs that come back in many mails", () => {
    for (let i = 0; i < 6; i++) addWriting(db, piece({ id: `${i}`, text: `${LONG} Number ${i}.\n\nVale Kilns, 1 Clay Road, open all week for you` }));
    addWriting(db, piece({ id: "x", text: "Vale Kilns, 1 Clay Road, open all week for you" }));
    expect(dropBoilerplate(db)).toBe(7);
    expect(row("0").text).toBe(`${LONG} Number 0.`);
    expect(row("x")).toMatchObject({ state: "left out", reason: "only boilerplate" });
    expect(dropBoilerplate(db)).toBe(0);
  });
  it("holds back about one conversation in ten, whole", () => {
    const held = Array.from({ length: 2000 }, (_, i) => isHeldBack(`thread-${i}`)).filter(Boolean).length;
    expect(held).toBeGreaterThan(150);
    expect(held).toBeLessThan(260);
    addWriting(db, piece({ thread: "t" }));
    addWriting(db, piece({ id: "2", text: `${LONG} Again.`, thread: "t" }));
    expect(row().held_back).toBe(row("2").held_back);
  });
  it("counts by kind and state, and keeps the file private", () => {
    addWriting(db, piece());
    expect(writingStatus(db)).toMatchObject([{ kind: "email", state: "own", pieces: 1, words: 14 }]);
    expect(fs.statSync(path.join(home, "writing.db")).mode & 0o777).toBe(0o600);
  });
});
