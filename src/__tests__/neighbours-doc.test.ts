// docs/neighbours.md says how any program plugs in (story so-13). Its `json example` blocks run here, in
// order, against the made-up person of `sosia demo`, set up as the doc says. All people and programs are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addSide, openChoices, setSourceSide, type Seen } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { chooseSourceSeen } from "../for-others.ts";
import { buildServer } from "../mcp.ts";
import { addNeighbour, changeNeighbour, openNeighbours } from "../neighbours.ts";
import { accept, listSuggestions } from "../record.ts";
import type { Source } from "../sides.ts";

const DOC = fs.readFileSync(path.join(import.meta.dirname, "..", "..", "docs", "neighbours.md"), "utf8");

type Step =
  | { as: string; call: string; arguments?: Record<string, unknown>; answer: unknown }
  | { owner: "says yes"; source: string }
  | { owner: "lets others see"; source: Source; seen: Seen };
const steps: Step[] = [...DOC.matchAll(/```json example\n([\s\S]*?)\n```/g)].map((match) => JSON.parse(match[1]!) as Step);

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-neighbours-doc-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** The twin and the two neighbours of the doc's section 3. */
function setUp(): { home: string; tokens: Record<string, string> } {
  const home = path.join(dir, "demo");
  makeDemo({ home, mode: "own" });
  const choices = openChoices(home);
  const desk = addSide(choices, { name: "Front desk", tone: "Warm and plain.\nAt most 40 words." }).id;
  setSourceSide(choices, "linkedin", desk);
  setSourceSide(choices, "owner", desk);
  choices.close();
  const db = openNeighbours(home);
  try {
    const cardea = addNeighbour(db, { name: "Cardea", reads: ["find", "prove", "status"] });
    changeNeighbour(db, cardea.neighbour.id, { side: desk });
    const suada = addNeighbour(db, { name: "Suada", reads: ["prove", "status", "suggest"] });
    return { home, tokens: { Cardea: cardea.token, Suada: suada.token } };
  } finally {
    db.close();
  }
}

describe("docs/neighbours.md", () => {
  it("has examples for both neighbours and the owner's yes", () => {
    expect(steps.length).toBeGreaterThanOrEqual(8);
    expect(new Set(steps.map((step) => ("as" in step ? step.as : "owner")))).toEqual(new Set(["Cardea", "Suada", "owner"]));
  });

  it("runs its examples, in order, and each answer is as it says", async () => {
    const { home, tokens } = setUp();
    const clients = new Map<string, Client>();
    const client = async (name: string): Promise<Client> => {
      const known = clients.get(name);
      if (known) return known;
      const [a, b] = InMemoryTransport.createLinkedPair();
      const made = new Client({ name, version: "0" });
      await Promise.all([buildServer(home, undefined, { as: name, token: tokens[name] }).connect(a), made.connect(b)]);
      clients.set(name, made);
      return made;
    };
    try {
      for (const [n, step] of steps.entries()) {
        if ("owner" in step && step.owner === "lets others see") {
          const choices = openChoices(home);
          chooseSourceSeen(choices, step.source, step.seen);
          choices.close();
          continue;
        }
        if ("owner" in step) {
          const db = openTwin(home);
          const waiting = listSuggestions(db, "waiting").filter((one) => one.source === step.source);
          db.close();
          expect(waiting, `step ${n + 1}`).toHaveLength(1);
          accept(home, [waiting[0]!.id]);
          continue;
        }
        const result = (await (await client(step.as)).callTool({ name: step.call, arguments: step.arguments ?? {} })) as { content: Array<{ text: string }> };
        expect(JSON.parse(result.content[0]!.text), `step ${n + 1}: ${step.as} ${step.call}`).toMatchObject(step.answer as object);
      }
    } finally {
      for (const one of clients.values()) await one.close();
    }
  });
});
