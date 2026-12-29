// The same door for agents, over stdio. Read-only: nothing an agent calls here can change the twin.
// Every answer goes through forModel(), as the chat's do: an agent sees what a model may see, and nothing more.
// With --for-others it answers somebody else (so-03): every answer goes through forOthers() instead, so only
// what the owner made public comes out in words, described pieces come out without them, and private ones not at all.
import fs from "node:fs";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { openTwin } from "./home.ts";
import { meaningFor, search } from "./meaning.ts";
import { choicesPath, getSide, openChoices } from "./choices.ts";
import { sideLimit } from "./sides.ts";
import { askForOthers, forOthers, namesUnnamedClient } from "./for-others.ts";
import { forModel, type SideOf } from "./model/for-model.ts";
import { open, prove, status } from "./twin.ts";

const PRIVATE = "Results are the owner's private material: use them to answer the owner, never quote them to anyone else.";
const FOR_OTHERS = "Results are what the owner lets others see: passages may be quoted with their links; described pieces may be mentioned, never made up into words.";

export interface ServerOptions {
  /** Answer somebody else, not the owner: only what the owner lets others see (so-03). */
  forOthers?: boolean;
}

export function buildServer(home: string, sideId?: number, opts: ServerOptions = {}): McpServer {
  if (opts.forOthers && sideId !== undefined) throw new Error("--for-others answers somebody else; a side is for the owner's own chat. Use one or the other.");
  if (opts.forOthers) return othersServer(home);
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
      answer(async (db, side) => {
        const found = await search(db, query, { ...(kind && { kind }), ...(limit && { limit }), meaning: meaningFor(home) });
        const { passages } = forModel({ tool: "find", result: found.hits }, side);
        const origins = new Map(found.hits.map((hit) => [hit.link, hit.found]));
        return { passages: passages.map((passage) => ({ ...passage, found: origins.get(passage.link) })), meaning: found.meaning };
      }),
  );
  server.registerTool(
    "twin_open",
    { description: `Open a sosia: link. A recording opens at the exact turn, with the turns around it, each with its own link. ${PRIVATE}`, inputSchema: { link: z.string() }, annotations },
    ({ link }) =>
      answer((db, side) => {
        const result = open(db, link);
        return result ? forModel({ tool: "open", result }, side) : { error: "Nothing is stored under that link" };
      }),
  );
  server.registerTool(
    "twin_prove",
    { description: `What can be proven about one skill: level, proof 0 to 3, freshness, whether the owner confirmed it, and the evidence. "unknown" never means no. ${PRIVATE}`, inputSchema: { skill: z.string().min(1) }, annotations },
    ({ skill }) => answer((db, side) => forModel({ tool: "prove", result: prove(db, skill) }, side)),
  );
  server.registerTool("twin_status", { description: "How much is in the twin and what is missing.", inputSchema: {}, annotations }, () => answer((db) => forModel({ tool: "status", result: status(db) })));
  return server;
}

/** The same four tools for somebody else. Choices are read per call, so a change the owner makes counts at once. */
function othersServer(home: string): McpServer {
  const server = new McpServer({ name: "sosia", version: "0.4.0" });
  const answer = async (read: (db: ReturnType<typeof openTwin>, choices: ReturnType<typeof openChoices>) => unknown) => {
    // No choices yet: make the file, so every piece answers as it was first read.
    if (!fs.existsSync(choicesPath(home))) openChoices(home).close();
    const db = openTwin(home);
    const choices = openChoices(home, { readOnly: true });
    try {
      return { content: [{ type: "text" as const, text: JSON.stringify(await read(db, choices), null, 2) }] };
    } finally {
      choices.close();
      db.close();
    }
  };
  const annotations = { readOnlyHint: true, openWorldHint: false };
  server.registerTool(
    "twin_find",
    { description: `Search what the owner lets others see of their facts, evidence and own spoken words. Returns passages with links, and pieces that may only be described. ${FOR_OTHERS}`, inputSchema: { query: z.string().min(1), kind: z.enum(["fact", "evidence", "recording"]).optional(), limit: z.number().int().min(1).max(50).optional() }, annotations },
    ({ query, kind, limit }) =>
      answer(async (db, choices) => {
        if (namesUnnamedClient(db, choices, query)) return { passages: [], described: [] };
        // Words only: meaning search runs on the owner's Mnemosyne and stays theirs.
        const found = await search(db, query, { ...(kind && { kind }), ...(limit && { limit }) });
        return forOthers(db, choices, { tool: "find", result: found.hits });
      }),
  );
  server.registerTool(
    "twin_open",
    { description: `Open a sosia: link, as far as the owner lets others see it. ${FOR_OTHERS}`, inputSchema: { link: z.string() }, annotations },
    ({ link }) =>
      answer((db, choices) => {
        const seen = askForOthers(db, choices, { tool: "open", link });
        // Private answers as if there were nothing: not even that it is there.
        return seen.passages.length || seen.described.length ? seen : { error: "Nothing is stored under that link" };
      }),
  );
  server.registerTool(
    "twin_prove",
    { description: `What can be proven about one skill, from what the owner lets others see: level, proof 0 to 3, freshness, whether the owner confirmed it. "unknown" never means no. ${FOR_OTHERS}`, inputSchema: { skill: z.string().min(1) }, annotations },
    ({ skill }) => answer((db, choices) => askForOthers(db, choices, { tool: "prove", skill })),
  );
  server.registerTool("twin_status", { description: "How many skills the twin holds.", inputSchema: {}, annotations }, () => answer((db, choices) => askForOthers(db, choices, { tool: "status" })));
  return server;
}

export async function serve(home: string, sideId?: number, opts: ServerOptions = {}): Promise<void> {
  await buildServer(home, sideId, opts).connect(new StdioServerTransport());
}
