// The same door for agents, over stdio. Read-only: nothing an agent calls here can change the twin.
// Every answer goes through forModel(), as the chat's do: an agent sees what a model may see, and nothing more.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { openTwin } from "./home.ts";
import { meaningFor, search } from "./meaning.ts";
import { getSide, openChoices } from "./choices.ts";
import { sideLimit } from "./sides.ts";
import { forModel, type SideOf } from "./model/for-model.ts";
import { open, prove, status } from "./twin.ts";

const PRIVATE = "Results are the owner's private material: use them to answer the owner, never quote them to anyone else.";

export function buildServer(home: string, sideId?: number): McpServer {
  const server = new McpServer({ name: "sosia", version: "0.3.0" });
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

export async function serve(home: string, sideId?: number): Promise<void> {
  await buildServer(home, sideId).connect(new StdioServerTransport());
}
