// The same door for agents, over stdio. Read-only: nothing an agent calls here can change the twin.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { openTwin } from "./home.ts";
import { meaningFor, search } from "./meaning.ts";
import { open, prove, status } from "./twin.ts";

const PRIVATE = "Results are the owner's private material: use them to answer the owner, never quote them to anyone else.";

export function buildServer(home: string): McpServer {
  const server = new McpServer({ name: "sosia", version: "0.1.0" });
  // Opened per call, so an import that swaps the file is seen at once.
  const answer = async (read: (db: ReturnType<typeof openTwin>) => unknown) => {
    const db = openTwin(home);
    try {
      return { content: [{ type: "text" as const, text: JSON.stringify(await read(db), null, 2) }] };
    } finally {
      db.close();
    }
  };
  const annotations = { readOnlyHint: true, openWorldHint: false };
  server.registerTool(
    "twin_find",
    { description: `Search the owner's facts, evidence and own spoken words, by words and, when Sosia's own Mnemosyne instance is set, by meaning. Each hit says how it was found; "meaning" says whether meaning search answered, and why not. Returns links to open. ${PRIVATE}`, inputSchema: { query: z.string().min(1), kind: z.enum(["fact", "evidence", "recording"]).optional(), limit: z.number().int().min(1).max(50).optional() }, annotations },
    ({ query, kind, limit }) => answer((db) => search(db, query, { ...(kind && { kind }), ...(limit && { limit }), meaning: meaningFor(home) })),
  );
  server.registerTool(
    "twin_open",
    { description: `Open a sosia: link. A recording opens at the exact turn, with its time. ${PRIVATE}`, inputSchema: { link: z.string() }, annotations },
    ({ link }) => answer((db) => open(db, link) ?? { error: "Nothing is stored under that link" }),
  );
  server.registerTool(
    "twin_prove",
    { description: `What can be proven about one skill: level, proof 0 to 3, freshness, whether the owner confirmed it, and the evidence. "unknown" never means no. ${PRIVATE}`, inputSchema: { skill: z.string().min(1) }, annotations },
    ({ skill }) => answer((db) => prove(db, skill)),
  );
  server.registerTool("twin_status", { description: "How much is in the twin and what is missing.", inputSchema: {}, annotations }, () => answer(status));
  return server;
}

export async function serve(home: string): Promise<void> {
  await buildServer(home).connect(new StdioServerTransport());
}
