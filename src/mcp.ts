// The same door for agents, over stdio. It reads, and it can suggest (twin_suggest, ap-23): a suggestion waits
// for the owner's yes in the window and changes no answer until then. Nothing an agent calls here can say yes,
// say no, or take a yes back.
// Every answer goes through forModel(), as the chat's do: an agent sees what a model may see, and nothing more.
// With --for-others it answers somebody else (so-03): every answer goes through forOthers() instead, so only
// what the owner made public comes out in words, described pieces come out without them, and private ones not at all.
// With --as <name> it answers one neighbour (ap-07): its token comes from SOSIA_TOKEN, and its switch and what it
// may read are checked on every call. Once the owner turns names on, a caller without a name gets public pieces
// only, unless it gives the owner's own token (SOSIA_OWNER_TOKEN), as the owner's chat does. None of this is a wall:
// a program the owner runs as the owner can read twin.db itself.
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { openTwin } from "./home.ts";
import { meaningFor, search } from "./meaning.ts";
import { choicesPath, getSide, openChoices } from "./choices.ts";
import { sideLimit } from "./sides.ts";
import { askForOthers, forOthers, namesUnnamedClient, publicOnly, withoutWords, type OthersAnswer, type OthersAsk } from "./for-others.ts";
import { isOwnerToken, namesOn, notAllowed, noteAsked, whoAsks, type Read } from "./neighbours.ts";
import { forModel, type SideOf } from "./model/for-model.ts";
import { open, prove, status } from "./twin.ts";
import { ChangeSchema, suggest } from "./record.ts";
import { BusyError } from "./lock.ts";

const PRIVATE = "Results are the owner's private material: use them to answer the owner, never quote them to anyone else.";
const FOR_OTHERS = "Results are what the owner lets others see: passages may be quoted with their links; described pieces may be mentioned, never made up into words.";

export interface ServerOptions {
  /** Answer somebody else, not the owner: only what the owner lets others see (so-03). */
  forOthers?: boolean;
  /** Answer one neighbour by its name (ap-07), as far as the owner lets it read. */
  as?: string;
  /** The neighbour's token. It comes from the environment, never the command line. */
  token?: string;
  /** The owner's own token, which the owner's chat gives once names are on. */
  ownerToken?: string;
  /** The four reads and nothing else: the owner's chat asks for this, so its model cannot suggest (ap-23). */
  readsOnly?: boolean;
}

export function buildServer(home: string, sideId?: number, opts: ServerOptions = {}): McpServer {
  if (opts.forOthers && sideId !== undefined) throw new Error("--for-others answers somebody else; a side is for the owner's own chat. Use one or the other.");
  if (opts.as !== undefined && (opts.forOthers || sideId !== undefined)) throw new Error("--as answers one neighbour; it does not go with --for-others or a side.");
  if (opts.as !== undefined) return othersServer(home, neighbourGate(home, opts.as, opts.token));
  if (opts.forOthers) return othersServer(home, nameless(home));
  // Once the owner turns names on, a caller with neither a name nor the owner's token is somebody else (ap-07).
  const ownerOr = <T>(ask: OthersQuestion, work: () => Promise<T>) => (namesOn(home) && !isOwnerToken(home, opts.ownerToken) ? gated(home, nameless(home), ask) : work());
  const server = new McpServer({ name: "sosia", version: "0.4.0" });
  // Opened per call, so an import that swaps the file is seen at once.
  const answer = async (read: (db: ReturnType<typeof openTwin>, side?: SideOf) => unknown) => {
    const db = openTwin(home);
    let choices: ReturnType<typeof openChoices> | undefined;
    try {
      // The chat fixes the side at launch. A tool cannot select or clear it.
      let side: SideOf | undefined;
      if (sideId !== undefined) {
        choices = openChoices(home, { readOnly: true });
        if (!Number.isSafeInteger(sideId) || !getSide(choices, sideId)) throw new Error("Unknown side");
        side = sideLimit(db, choices, sideId);
      }
      return { content: [{ type: "text" as const, text: JSON.stringify(await read(db, side), null, 2) }] };
    } finally {
      choices?.close();
      db.close();
    }
  };
  const annotations = { readOnlyHint: true, openWorldHint: false };
  server.registerTool(
    "twin_find",
    { description: `Search the owner's facts, evidence and own spoken words, by words and, when Sosia's own Mnemosyne instance is set, by meaning. Each hit says how it was found; "meaning" says whether meaning search answered, and why not. Returns links to open. ${PRIVATE}`, inputSchema: { query: z.string().min(1), kind: z.enum(["fact", "evidence", "recording"]).optional(), limit: z.number().int().min(1).max(50).optional() }, annotations },
    ({ query, kind, limit }) =>
      ownerOr({ tool: "find", query, ...(kind && { kind }), ...(limit && { limit }) }, () =>
        answer(async (db, side) => {
          const found = await search(db, query, { ...(kind && { kind }), ...(limit && { limit }), meaning: meaningFor(home) });
          const { passages } = forModel({ tool: "find", result: found.hits }, side);
          const origins = new Map(found.hits.map((hit) => [hit.link, hit.found]));
          return { passages: passages.map((passage) => ({ ...passage, found: origins.get(passage.link) })), meaning: found.meaning };
        }),
      ),
  );
  server.registerTool(
    "twin_open",
    { description: `Open a sosia: link. A recording opens at the exact turn, with the turns around it, each with its own link. ${PRIVATE}`, inputSchema: { link: z.string() }, annotations },
    ({ link }) =>
      ownerOr({ tool: "open", link }, () =>
        answer((db, side) => {
          const result = open(db, link);
          return result ? forModel({ tool: "open", result }, side) : { error: "Nothing is stored under that link" };
        }),
      ),
  );
  server.registerTool(
    "twin_prove",
    { description: `What can be proven about one skill: level, proof 0 to 3, freshness, whether the owner confirmed it, and the evidence. "unknown" never means no. ${PRIVATE}`, inputSchema: { skill: z.string().min(1) }, annotations },
    ({ skill }) => ownerOr({ tool: "prove", skill }, () => answer((db, side) => forModel({ tool: "prove", result: prove(db, skill) }, side))),
  );
  server.registerTool("twin_status", { description: "How much is in the twin and what is missing.", inputSchema: {}, annotations }, () => ownerOr({ tool: "status" }, () => answer((db) => forModel({ tool: "status", result: status(db) }))));
  // The chat's own model only answers: it gets the four reads (claude-here.ts stops at any other tool).
  if (opts.readsOnly) return server;
  server.registerTool(
    "twin_suggest",
    {
      description:
        'Suggest one change to the owner\'s twin: a fact, a level, or a piece of evidence for or against a skill, with the exact words it was read from and where. It changes nothing: it waits for the owner\'s yes in the Sosia window, and no answer counts it until then. "added", "seen" when the same suggestion was made before (whatever the owner said), or "refused" on a mirror or when a document does not hold the passage word for word.',
      inputSchema: {
        source: z.string().trim().min(1).max(2000).describe("Where it was read: a sosia: link, sosia:document/<id>, or an address"),
        change: ChangeSchema,
        passage: z.string().trim().min(1).max(4000).describe("The exact words it was read from"),
        place: z.string().max(200).optional().describe("Where in the source, when known"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ source, change, passage, place }) => {
      // Once names are on, only the owner's own programs suggest; somebody else never adds to the twin.
      if (namesOn(home) && !isOwnerToken(home, opts.ownerToken)) return asText({ error: "Only the owner's own programs may suggest" });
      try {
        return asText({ suggestion: suggest(home, { source, change, passage, ...(place ? { place } : {}) }), waits: "for the owner's yes in the Sosia window" });
      } catch (error) {
        if (error instanceof BusyError) return asText({ error: error.message });
        throw error;
      }
    },
  );
  return server;
}

type OthersQuestion = { tool: "find"; query: string; kind?: "fact" | "evidence" | "recording"; limit?: number } | Exclude<OthersAsk, { tool: "find" }>;
type Reply = OthersAnswer | { error: string };

/** One question for somebody else, answered from what the owner lets others see. Choices are read per call, so a change counts at once. */
async function answerOthers(home: string, ask: OthersQuestion): Promise<Reply> {
  // No choices yet: make the file, so every piece answers as it was first read.
  if (!fs.existsSync(choicesPath(home))) openChoices(home).close();
  const db = openTwin(home);
  const choices = openChoices(home, { readOnly: true });
  try {
    switch (ask.tool) {
      case "find": {
        if (namesUnnamedClient(db, choices, ask.query)) return { passages: [], described: [] };
        // Words only: meaning search runs on the owner's Mnemosyne and stays theirs.
        const found = await search(db, ask.query, { ...(ask.kind && { kind: ask.kind }), ...(ask.limit && { limit: ask.limit }) });
        return forOthers(db, choices, { tool: "find", result: found.hits });
      }
      case "open": {
        const seen = askForOthers(db, choices, ask);
        // Private answers as if there were nothing: not even that it is there.
        return seen.passages.length || seen.described.length ? seen : { error: "Nothing is stored under that link" };
      }
      default:
        return askForOthers(db, choices, ask);
    }
  } finally {
    choices.close();
    db.close();
  }
}

/** What one caller gets of an answer for others: an error instead of anything, or the answer as far as it may see it. */
type Gate = (read: Read) => { error: string } | ((answer: OthersAnswer, db: () => DatabaseSync) => OthersAnswer);

const asText = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });

async function gated(home: string, gate: Gate, ask: OthersQuestion): Promise<ReturnType<typeof asText>> {
  const shape = gate(ask.tool);
  if (typeof shape !== "function") return asText(shape);
  const reply = await answerOthers(home, ask);
  if ("error" in reply) return asText(reply);
  let db: DatabaseSync | undefined;
  try {
    return asText(shape(reply, () => (db ??= openTwin(home))));
  } finally {
    db?.close();
  }
}

/** Answers for others as they are, or public pieces only when the owner has turned names on (ap-07). */
const nameless =
  (home: string): Gate =>
  () =>
    namesOn(home) ? publicOnly : (answer) => answer;

/** The four tools for one neighbour, checked on every call: its name and token, its switch, and what it may read (ap-07). */
function neighbourGate(home: string, name: string, token: string | undefined): Gate {
  return (read) => {
    const caller = whoAsks(home, name, token);
    if (!caller.ok) {
      if (caller.neighbour) noteAsked(home, caller.neighbour.id, `${read}: switched off, nothing was read`);
      return { error: caller.say };
    }
    const { neighbour } = caller;
    if (!neighbour.reads.includes(read)) {
      noteAsked(home, neighbour.id, `${read}: not allowed, nothing was read`);
      return { error: notAllowed(neighbour.name, read) };
    }
    noteAsked(home, neighbour.id, `${read}: answered`);
    return neighbour.reads.includes("words") ? (answer) => answer : (answer, db) => withoutWords(db(), answer);
  };
}

/** The same four tools for somebody else, each through its gate. */
function othersServer(home: string, gate: Gate): McpServer {
  const server = new McpServer({ name: "sosia", version: "0.4.0" });
  const annotations = { readOnlyHint: true, openWorldHint: false };
  server.registerTool(
    "twin_find",
    { description: `Search what the owner lets others see of their facts, evidence and own spoken words. Returns passages with links, and pieces that may only be described. ${FOR_OTHERS}`, inputSchema: { query: z.string().min(1), kind: z.enum(["fact", "evidence", "recording"]).optional(), limit: z.number().int().min(1).max(50).optional() }, annotations },
    ({ query, kind, limit }) => gated(home, gate, { tool: "find", query, ...(kind && { kind }), ...(limit && { limit }) }),
  );
  server.registerTool(
    "twin_open",
    { description: `Open a sosia: link, as far as the owner lets others see it. ${FOR_OTHERS}`, inputSchema: { link: z.string() }, annotations },
    ({ link }) => gated(home, gate, { tool: "open", link }),
  );
  server.registerTool(
    "twin_prove",
    { description: `What can be proven about one skill, from what the owner lets others see: level, proof 0 to 3, freshness, whether the owner confirmed it. "unknown" never means no. ${FOR_OTHERS}`, inputSchema: { skill: z.string().min(1) }, annotations },
    ({ skill }) => gated(home, gate, { tool: "prove", skill }),
  );
  server.registerTool("twin_status", { description: "How many skills the twin holds.", inputSchema: {}, annotations }, () => gated(home, gate, { tool: "status" }));
  return server;
}

export async function serve(home: string, sideId?: number, opts: ServerOptions = {}): Promise<void> {
  await buildServer(home, sideId, opts).connect(new StdioServerTransport());
}
