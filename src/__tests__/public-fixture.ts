// A made-up public copy for tests of Ask my twin (story ap-31). It has the
// same tables public-copy.ts writes, filled with an invented owner; no twin
// is opened to make it. All people, companies and words here are made up.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { NotBilled, type PublicEngine, type PublicEngineInput } from "../ask-public.ts";
import { ModelError, type ModelErrorCode } from "../model/client.ts";

export const MADE_UP = {
  name: "Robin Vale",
  offers: "I take on small kiln and glaze projects, remote or in my studio. A first call of thirty minutes is free.",
  reach: "robin@example.invalid",
};

export const PIECES = [
  { link: "sosia:evidence/11", kind: "evidence", title: "Kiln firing log", words: "I kept a firing log for the gas kiln and cut cracked pots by half.", date: "2025-03-02", from: "Studio notes", skills: ["Kiln firing"] },
  { link: "sosia:evidence/12", kind: "evidence", title: "Glaze test tiles", words: "I ran forty glaze test tiles to match an old celadon.", date: "2025-05-10", from: "Studio notes", skills: ["Glazing"] },
  { link: "sosia:fact/3", kind: "fact", title: "Teaching", words: "I teach a weekly wheel throwing class at the community workshop.", date: null, from: "Interview", skills: ["Teaching"] },
] as const;

/** Writes public.db at `file` (or in `dir`), as Sosia would. */
export function writePublicCopy(dir: string, opts: { offers?: string; file?: string } = {}): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = opts.file ?? path.join(dir, "public.db");
  const db = new DatabaseSync(file);
  try {
    db.exec(`
      PRAGMA application_id = ${0x534f5350};
      PRAGMA user_version = 1;
      CREATE TABLE about (name TEXT NOT NULL, offers TEXT NOT NULL, reach TEXT NOT NULL, made_at TEXT NOT NULL);
      CREATE TABLE skills (name TEXT PRIMARY KEY, kind TEXT NOT NULL, answer TEXT NOT NULL, level TEXT, proof INTEGER NOT NULL, proof_means TEXT NOT NULL, confirmed INTEGER NOT NULL, link TEXT NOT NULL, pieces TEXT NOT NULL);
      CREATE TABLE pieces (link TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, words TEXT NOT NULL, date TEXT, from_source TEXT NOT NULL, place TEXT, skills TEXT NOT NULL);
    `);
    db.prepare("INSERT INTO about VALUES (?, ?, ?, ?)").run(MADE_UP.name, opts.offers ?? MADE_UP.offers, MADE_UP.reach, "2026-07-01T10:00:00.000Z");
    const skills = new Map<string, string[]>();
    for (const piece of PIECES) for (const skill of piece.skills) skills.set(skill, [...(skills.get(skill) ?? []), piece.link]);
    let n = 1;
    for (const [name, links] of skills) db.prepare("INSERT INTO skills VALUES (?, 'skill', 'yes', NULL, 1, 'evidence', 1, ?, ?)").run(name, `sosia:fact/${100 + n++}`, JSON.stringify(links));
    for (const p of PIECES) db.prepare("INSERT INTO pieces VALUES (?, ?, ?, ?, ?, ?, NULL, ?)").run(p.link, p.kind, p.title, p.words, p.date, p.from, JSON.stringify(p.skills));
  } finally {
    db.close();
  }
  return file;
}

export type PublicStep = string | { call: "find"; query: string } | { call: "open"; link: string } | { fail: ModelErrorCode; billed?: false };

/** A model that follows a script, records what it saw and which tools it had. */
export function scriptedPublicEngine(steps: PublicStep[]): PublicEngine & { calls: number; seen: Omit<PublicEngineInput, "signal" | "tools">[]; tools: string[][] } {
  const engine = {
    calls: 0,
    seen: [] as Omit<PublicEngineInput, "signal" | "tools">[],
    tools: [] as string[][],
    async *run({ system, said, tools }: PublicEngineInput) {
      engine.calls += 1;
      engine.seen.push({ system, said: said.map((turn) => ({ ...turn })) });
      engine.tools.push(Object.keys(tools));
      for (const step of steps) {
        if (typeof step === "string") yield step;
        else if ("fail" in step) {
          throw step.billed === false ? new NotBilled(step.fail, "scripted failure") : new ModelError(step.fail, "scripted failure");
        } else if (step.call === "find") tools.find({ query: step.query });
        else tools.open({ link: step.link });
      }
    },
  };
  return engine;
}

/** A ledger kept in memory. */
export function memoryLedger(): { spent: Map<string, number>; asked: Map<string, number>; spentToday(day: string): number; charge(day: string, cents: number): void; refund(day: string, cents: number): void; askedToday(visitor: string, day: string): number } {
  const spent = new Map<string, number>();
  const asked = new Map<string, number>();
  return {
    spent,
    asked,
    spentToday: (day) => spent.get(day) ?? 0,
    charge: (day, cents) => void spent.set(day, (spent.get(day) ?? 0) + cents),
    refund: (day, cents) => void spent.set(day, (spent.get(day) ?? 0) - cents),
    askedToday: (visitor, day) => asked.get(`${visitor}|${day}`) ?? 0,
  };
}
