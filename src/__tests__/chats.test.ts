// Kept chats (story ap-18). Every chat here is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CHATS_APPLICATION_ID, deleteChat, listChats, loadConversation, openChats, readChat, saveChat } from "../app/chats.ts";

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-chats-"));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const conversation = (id: string, question: string) => ({
  id,
  said: [{ by: "owner" as const, text: question }, { by: "model" as const, text: "A jig (sosia:fact/1). Made up (sosia:fact/9)." }],
  sent: ["sosia:fact/1"],
});

describe("chats.db", () => {
  it("is private, carries its own number, and refuses a newer format or another file", () => {
    openChats(home).close();
    const file = path.join(home, "chats.db");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    const raw = new DatabaseSync(file);
    expect(Number((raw.prepare("PRAGMA application_id").get() as { application_id: number }).application_id)).toBe(CHATS_APPLICATION_ID);
    raw.exec("PRAGMA user_version = 99");
    raw.close();
    expect(() => openChats(home)).toThrow(/newer/);
    const other = path.join(home, "other");
    fs.mkdirSync(other);
    new DatabaseSync(path.join(other, "chats.db")).exec("CREATE TABLE x (y)");
    expect(() => openChats(other)).toThrow(/not a chat store/);
  });

  it("saves, lists newest first in pages, reads with claims checked again, and deletes", () => {
    const db = openChats(home);
    for (let i = 0; i < 52; i++) saveChat(db, conversation(`00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, `Question number ${i}`), 0);
    const first = listChats(db);
    expect(first.items).toHaveLength(50);
    expect(first.items[0]!.title).toBe("Question number 51");
    const second = listChats(db, { after: first.next! });
    expect(second).toMatchObject({ items: [{ title: "Question number 1" }, { title: "Question number 0" }], next: null });
    const read = readChat(db, "00000000-0000-4000-8000-000000000000")!;
    expect(read.turns[1]).toMatchObject({ sent: ["sosia:fact/1"], claims: [{ good: true }, { good: false }] });
    expect(loadConversation(db, read.id)).toEqual(conversation(read.id, "Question number 0"));
    expect(deleteChat(db, read.id)).toBe(true);
    expect(readChat(db, read.id)).toBeNull();
    expect(deleteChat(db, read.id)).toBe(false);
    db.close();
  });

  it("adds only the turns that came since it was saved", () => {
    const db = openChats(home);
    const c = conversation("00000000-0000-4000-8000-000000000001", "First");
    saveChat(db, c, 0);
    c.said.push({ by: "owner", text: "Second" }, { by: "model", text: "Sure (sosia:fact/2)." });
    c.sent.push("sosia:fact/2");
    saveChat(db, c, 2);
    expect(readChat(db, c.id)!.turns.map((turn) => turn.text)).toEqual(["First", c.said[1]!.text, "Second", "Sure (sosia:fact/2)."]);
    expect(readChat(db, c.id)!.turns[3]).toMatchObject({ sent: ["sosia:fact/2"], claims: [{ good: true }] });
    db.close();
  });
});
