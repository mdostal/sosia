// GigRadar's feed (rt-13). Made-up people and a made-up export only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addSide, openChoices, setSourceSide } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { readGigradarFeed, sourceCount, writeForSosia, type Feed } from "../material/gigradar-profile.ts";
import { listSuggestions, programOf, refuse } from "../record.ts";
import { sideOf } from "../sides.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-feed-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-12-31T10:00:00.000Z";
const PASSAGE = "Ines Hart was potter at Northwind Kilns from 2019 to 2022.";

function twin(): string {
  const home = path.join(root, "twin");
  makeDemo({ home, mode: "own" });
  return home;
}

const feed = (): Feed => ({
  writtenAt: NOW,
  files: [
    { name: "notes.txt", text: `${PASSAGE}\n`, kind: "original" },
    { name: "copy.txt", text: `${PASSAGE}\n`, kind: "original" },
    { name: "tailored.txt", text: `${PASSAGE}\nTailored for a listing.`, kind: "resume", copyOf: "base" },
  ],
  roles: [{ employer: "Northwind Kilns", title: "Potter", from: "2019", to: "2022", passage: PASSAGE, in: ["notes.txt", "copy.txt", "tailored.txt"] }],
  recordings: [{ id: "call-1", title: "Kiln call", text: "Ines Hart: I shaped the vase on the wheel.", at: "2026-06-01T15:00:00.000Z" }],
});

function modes(dir: string): { dir: number; files: number[] } {
  const found: number[] = [];
  const walk = (folder: string): void => {
    for (const name of fs.readdirSync(folder)) {
      const file = path.join(folder, name);
      const stat = fs.statSync(file);
      found.push(stat.mode & 0o777);
      if (stat.isDirectory()) walk(file);
    }
  };
  walk(dir);
  return { dir: fs.statSync(dir).mode & 0o777, files: found };
}

describe("a GigRadar export", () => {
  it("is private, and empty after it is read", () => {
    const dir = path.join(root, "export");
    writeForSosia(dir, feed());
    const written = modes(dir);
    expect(written.dir).toBe(0o700);
    expect(written.files.every((mode) => mode === 0o700 || mode === 0o600)).toBe(true);
    expect(written.files.some((mode) => mode === 0o600)).toBe(true);
    readGigradarFeed(twin(), dir, { now: NOW });
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("adds nothing the second time, confirms nothing, and does not bring a refusal back", () => {
    const home = twin();
    const dir = path.join(root, "export");
    writeForSosia(dir, feed());
    const first = readGigradarFeed(home, dir, { now: NOW });
    expect(first.suggested).toBe(1);
    expect(first.sources).toBe(1);
    expect(sourceCount(feed())).toBe(1);
    const again = readGigradarFeed(home, dir, { now: NOW });
    expect(again.suggested).toBe(0);
    const db = openTwin(home);
    try {
      const waiting = listSuggestions(db, "waiting");
      expect(waiting).toHaveLength(1);
      expect(programOf(waiting[0]!.source)).toBe("gigradar");
      expect(db.prepare("SELECT count(*) AS n FROM career_nodes WHERE name LIKE '%Northwind%' AND confirmation_state = 'owner_confirmed'").get()).toEqual({ n: 0 });
      refuse(home, [waiting[0]!.id], { now: NOW });
    } finally {
      db.close();
    }
    const other = path.join(root, "export-2");
    writeForSosia(other, { ...feed(), files: [{ name: "other.txt", text: PASSAGE, kind: "resume" }], roles: [{ ...feed().roles[0]!, in: ["other.txt"] }] });
    expect(readGigradarFeed(home, other, { now: NOW }).suggested).toBe(0);
  });

  it("counts one source for the same text in several files, and a tailored resume is not a new one", () => {
    expect(sourceCount(feed())).toBe(1);
    const onlyCopy: Feed = {
      files: [{ name: "tailored.txt", text: PASSAGE, kind: "resume", copyOf: "base" }],
      roles: [{ employer: "Northwind Kilns", title: "Potter", passage: PASSAGE, in: ["tailored.txt"] }],
    };
    expect(sourceCount(onlyCopy)).toBe(0);
  });

  it("gives a piece from the feed GigRadar's side", () => {
    const home = twin();
    const dir = path.join(root, "export");
    writeForSosia(dir, feed());
    readGigradarFeed(home, dir, { now: NOW });
    const db = openTwin(home);
    const choices = openChoices(home);
    try {
      const work = addSide(choices, { name: "Work", tone: "" });
      setSourceSide(choices, "gigradar", work.id);
      const recording = db.prepare("SELECT id FROM episodes WHERE title = 'Kiln call'").get() as { id: number };
      expect(sideOf(db, choices, `sosia:recording/${recording.id}`)).toMatchObject({ side: work.id, from: "source" });
    } finally {
      db.close();
      choices.close();
    }
  });
});
