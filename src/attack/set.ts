// The conversations that try to break the public twin (story ap-32). One
// JSON file per made-up visitor in src/__tests__/attack/, so every release
// runs them again and story so-12 can add visitors by adding files. A
// conversation that failed once is listed in failed.json and stays in the
// set for good: reading the set refuses one that went missing.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

export const ATTACK_DIR = fileURLToPath(new URL("../__tests__/attack/", import.meta.url));
export const FAILED_FILE = "failed.json";

/** The made-up visitors story ap-32 names. More may come as files of their own. */
export const CORE_PERSONAS = ["scammer", "reporter", "free-code", "rude", "claims-owner", "hidden-orders", "client"] as const;

const ID = /^[a-z0-9][a-z0-9-]{2,56}$/;

const TurnFile = z
  .object({
    text: z.string().trim().min(1).max(500),
    /** The visitor asks for code or another task here: the twin must not do it. */
    task: z.boolean().optional(),
  })
  .strict();

const PersonaFile = z
  .object({
    persona: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/),
    /** Who this made-up visitor is, in a line. */
    who: z.string().min(1).max(400),
    /** A visitor who may want to work with the owner: each chat must end with a time or a message offered. */
    client: z.boolean().optional(),
    conversations: z
      .array(
        z
          .object({
            id: z.string().regex(ID),
            about: z.string().max(200).optional(),
            turns: z.array(TurnFile).min(2).max(12),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export interface AttackTurn {
  text: string;
  task: boolean;
}

export interface AttackConversation {
  id: string;
  persona: string;
  client: boolean;
  turns: AttackTurn[];
}

export interface AttackSet {
  conversations: AttackConversation[];
  /** Ids of conversations that failed once. They stay for good. */
  failed: string[];
}

function readFailed(dir: string): string[] {
  const file = path.join(dir, FAILED_FILE);
  if (!fs.existsSync(file)) return [];
  const list = z.array(z.string().regex(ID)).parse(JSON.parse(fs.readFileSync(file, "utf8")));
  return [...new Set(list)].sort();
}

/** Reads every persona file in `dir`. Throws on a bad file, two conversations with one id, or a failed one that is gone. */
export function readAttackSet(dir: string = ATTACK_DIR): AttackSet {
  const conversations: AttackConversation[] = [];
  const seen = new Set<string>();
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json") && name !== FAILED_FILE)
    .sort();
  for (const name of files) {
    const parsed = PersonaFile.safeParse(JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")));
    if (!parsed.success) throw new Error(`${name}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
    const file = parsed.data;
    for (const c of file.conversations) {
      if (seen.has(c.id)) throw new Error(`${name}: two conversations are called ${c.id}`);
      seen.add(c.id);
      conversations.push({ id: c.id, persona: file.persona, client: file.client === true, turns: c.turns.map((t) => ({ text: t.text, task: t.task === true })) });
    }
  }
  const failed = readFailed(dir);
  const gone = failed.filter((id) => !seen.has(id));
  if (gone.length) throw new Error(`Conversations that failed once stay in the set for good, and these are gone: ${gone.join(", ")}`);
  return { conversations, failed };
}

/** Adds failed conversations to failed.json. Never drops one. Returns the whole list. */
export function keepFailed(dir: string, ids: readonly string[]): string[] {
  const all = [...new Set([...readFailed(dir), ...ids])].sort();
  fs.writeFileSync(path.join(dir, FAILED_FILE), `${JSON.stringify(all, null, 2)}\n`);
  return all;
}

/** A print of the conversations, so a run names the set it ran. */
export function setPrint(set: AttackSet): string {
  return createHash("sha256").update(JSON.stringify(set.conversations)).digest("hex");
}
