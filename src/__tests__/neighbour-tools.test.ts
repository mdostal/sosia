// What tools/list names (PANT-4798): a neighbour is told of the tools it may use now and of no other.
// All programs and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { addSide, openChoices } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { buildServer, type ServerOptions } from "../mcp.ts";
import { addNeighbour, changeNeighbour, notAllowed, openNeighbours, ownerToken, READS, removeNeighbour, setNames, switchedOff, UNKNOWN_NEIGHBOUR, type Read } from "../neighbours.ts";

const NAME = "Ledger Fox";
/** Each tool, the right it needs and a call it would take. */
const TOOLS: Record<string, { needs: Read; args: Record<string, unknown> }> = {
  twin_find: { needs: "find", args: { query: "design" } },
  twin_open: { needs: "open", args: { link: "sosia:fact/1" } },
  twin_prove: { needs: "prove", args: { skill: "TypeScript" } },
  twin_hardly_shown: { needs: "prove", args: {} },
  twin_status: { needs: "status", args: {} },
  twin_skills: { needs: "skills", args: {} },
  twin_suggest_test: { needs: "suggest", args: { skill: "Brazing", level: "advanced", test: "Joint test", source: "https://tests.example/1", passage: "Passed." } },
  twin_draft: { needs: "draft", args: { message: "Shall we meet?", reply: "Yes." } },
  twin_draft_result: { needs: "draft", args: { id: "00000000-0000-4000-8000-000000000000", notUsed: true } },
};
const DRAFTS = ["twin_draft", "twin_draft_result"];
const FOR_ANYBODY = ["twin_find", "twin_hardly_shown", "twin_open", "twin_prove", "twin_status"];
const OWNER = [...FOR_ANYBODY, "twin_suggest"].sort();
const toolsFor = (...reads: Read[]) => Object.keys(TOOLS).filter((tool) => reads.includes(TOOLS[tool]!.needs)).sort();

let home: string;
const clients: Client[] = [];
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-neighbour-tools-"));
  makeDemo({ home, mode: "own" });
});
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
  fs.rmSync(home, { recursive: true, force: true });
});

function store<T>(work: (db: ReturnType<typeof openNeighbours>) => T): T {
  const db = openNeighbours(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}
function add(...reads: Read[]) {
  const { neighbour, token } = store((db) => addNeighbour(db, { name: NAME, reads }));
  return { token, id: neighbour.id, change: (value: Parameters<typeof changeNeighbour>[2]) => store((db) => changeNeighbour(db, neighbour.id, value)) };
}
async function connect(opts: ServerOptions = {}, sideId?: number): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  clients.push(client);
  await Promise.all([buildServer(home, sideId, opts).connect(a), client.connect(b)]);
  return client;
}
const names = async (client: Client) => (await client.listTools()).tools.map((tool) => tool.name).sort();
async function call(client: Client, name: string): Promise<{ error?: string }> {
  const result = (await client.callTool({ name, arguments: TOOLS[name]!.args })) as { content: Array<{ text: string }> };
  return JSON.parse(result.content[0]!.text);
}

describe("tools/list for a neighbour", () => {
  it("names nothing without a right, and every call is refused in the same words as before", async () => {
    const { token } = add();
    const client = await connect({ as: NAME, token });
    expect(await names(client)).toEqual([]);
    for (const [tool, { needs }] of Object.entries(TOOLS))
      if (!DRAFTS.includes(tool)) expect(await call(client, tool)).toEqual({ error: notAllowed(NAME, needs) });
    for (const tool of DRAFTS) expect((await call(client, tool)).error).toMatch(/^Draft unavailable\./);
    expect(await call(client, "twin_find")).toEqual({ error: "The owner has not let Ledger Fox search the twin. Nothing was read." });
  });

  it.each(READS)("with only %s names the tools that answer with it", async (read) => {
    const { token } = add(read);
    const client = await connect({ as: NAME, token });
    const listed = await names(client);
    expect(listed).toEqual(toolsFor(read));
    for (const [tool, { needs }] of Object.entries(TOOLS))
      if (!DRAFTS.includes(tool)) expect((await call(client, tool)).error === notAllowed(NAME, needs), tool).toBe(!listed.includes(tool));
  });

  it("with every right names every tool, each with its description and input", async () => {
    const { token } = add(...READS);
    const { tools } = await (await connect({ as: NAME, token })).listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(Object.keys(TOOLS).sort());
    for (const tool of tools) expect(tool).toMatchObject({ description: expect.stringMatching(/\w/), inputSchema: { type: "object" }, annotations: { openWorldHint: false } });
    expect(tools.find((tool) => tool.name === "twin_find")!.inputSchema.required).toEqual(["query"]);
  });

  it("a right taken away between list and call: the call is refused, and the next list is without it", async () => {
    const { token, change } = add("find", "prove");
    const client = await connect({ as: NAME, token });
    expect(await names(client)).toEqual(toolsFor("find", "prove"));
    change({ reads: ["prove"] });
    expect(await call(client, "twin_find")).toEqual({ error: notAllowed(NAME, "find") });
    expect(await names(client)).toEqual(toolsFor("prove"));
  });

  it("a right given while connected is in the next list, and answers", async () => {
    const { token, change } = add();
    const client = await connect({ as: NAME, token });
    expect(await names(client)).toEqual([]);
    change({ reads: ["status"] });
    expect(await names(client)).toEqual(["twin_status"]);
    expect(await call(client, "twin_status")).not.toHaveProperty("error");
  });

  it("switched off, removed, or with a wrong token names nothing; the words of a refusal stay", async () => {
    const { token, id, change } = add(...READS);
    const client = await connect({ as: NAME, token });
    const wrong = await connect({ as: NAME, token: "made-up" });
    expect(await names(wrong)).toEqual([]);
    expect(await call(wrong, "twin_find")).toEqual({ error: UNKNOWN_NEIGHBOUR });
    change({ on: false });
    expect(await names(client)).toEqual([]);
    expect(await call(client, "twin_find")).toEqual({ error: switchedOff(NAME) });
    expect(switchedOff(NAME)).toBe("The owner has switched Ledger Fox off in Sosia. Nothing was read.");
    change({ on: true });
    expect(await names(client)).toHaveLength(Object.keys(TOOLS).length);
    store((db) => removeNeighbour(db, id));
    expect(await names(client)).toEqual([]);
  });

  it("the network door names the same, read again for each request", async () => {
    const { token, change } = add("status");
    const app = await startServer({ home, session: new Session() });
    const client = new Client({ name: "test", version: "0" });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${app.port}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
      expect(await names(client)).toEqual(["twin_status"]);
      change({ reads: ["status", "find"] });
      expect(await names(client)).toEqual(["twin_find", "twin_status"]);
      change({ reads: [] });
      expect(await names(client)).toEqual([]);
      expect(await call(client, "twin_status")).toEqual({ error: notAllowed(NAME, "status") });
    } finally {
      await client.close();
      await app.close();
    }
  });
});

describe("notifications/tools/list_changed", () => {
  it("tells a connected neighbour once when its tools change, and not when they stay the same", async () => {
    const { token, change } = add("status");
    const client = await connect({ as: NAME, token });
    expect(client.getServerCapabilities()?.tools?.listChanged).toBe(true);
    let told = 0;
    client.setNotificationHandler(ToolListChangedNotificationSchema, () => void told++);
    expect(await names(client)).toEqual(["twin_status"]);
    // An asked question writes to the same file, and "words" adds no tool: neither is a change of the list.
    await call(client, "twin_status");
    change({ reads: ["status", "words"] });
    await new Promise((done) => setTimeout(done, 2500));
    expect(told).toBe(0);
    change({ reads: ["status", "find"] });
    await vi.waitFor(() => expect(told).toBe(1), { timeout: 10_000, interval: 50 });
    expect(await names(client)).toEqual(["twin_find", "twin_status"]);
    await new Promise((done) => setTimeout(done, 1500));
    expect(told).toBe(1);
  });
});

describe("the lists that stay as they are", () => {
  it("the nameless caller of --for-others: the five reads, names on or off, and each of them answers", async () => {
    const client = await connect({ forOthers: true });
    expect(await names(client)).toEqual(FOR_ANYBODY);
    store((db) => setNames(db, true));
    expect(await names(client)).toEqual(FOR_ANYBODY);
    for (const tool of ["twin_find", "twin_prove", "twin_status", "twin_hardly_shown"]) expect(await call(client, tool), tool).not.toHaveProperty("error");
  });

  it("the owner's, the owner's chat's and a side's", async () => {
    const choices = openChoices(home);
    const side = addSide(choices, { name: "Workshop", tone: "Plain." }).id;
    choices.close();
    const lists = async (opts: ServerOptions = {}) => {
      expect(await names(await connect(opts))).toEqual(OWNER);
      expect(await names(await connect(opts, side))).toEqual(OWNER);
      expect(await names(await connect({ ...opts, readsOnly: true }))).toEqual(["twin_find", "twin_open", "twin_prove", "twin_status"]);
    };
    await lists();
    add();
    store((db) => setNames(db, true));
    await lists({ ownerToken: ownerToken(home)! });
  });
});
