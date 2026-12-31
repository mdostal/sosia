// What a program at the door hears when something goes wrong (rt-40a): a plain
// sentence, never this computer's folders, for every caller, tool and way in.
// The full error goes to stderr. Made-up twins only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { RESTORE_NOT_FINISHED } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { twinDbPath } from "../home.ts";
import { buildServer, readForApp, type ServerOptions } from "../mcp.ts";
import { addNeighbour, neighboursPath, openNeighbours } from "../neighbours.ts";

const SECRET = "Secret-Folder-Q77";
const NAME = "Made-up caller";
let root: string;
let home: string;
let token: string;
let app: AppServer | undefined;
let clients: Client[] = [];
let logged: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-door-errors-"));
  home = path.join(root, SECRET);
  makeDemo({ home, mode: "own" });
  const db = openNeighbours(home);
  token = addNeighbour(db, { name: NAME, reads: ["find", "open", "prove", "status", "words", "skills", "suggest"] }).token;
  db.close();
  logged = "";
  vi.spyOn(console, "error").mockImplementation((...said) => { logged += said.map((one) => (one instanceof Error ? `${one.stack} ${String(one.cause)}` : String(one))).join(" "); });
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const client of clients) await client.close();
  clients = [];
  await app?.close();
  app = undefined;
  fs.rmSync(root, { recursive: true, force: true });
});

const older = () => {
  const db = new DatabaseSync(twinDbPath(home));
  db.exec("DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version = 7;");
  db.close();
};
async function http(): Promise<Client> {
  app = await startServer({ home, session: new Session() });
  const client = new Client({ name: "agent", version: "1" });
  clients.push(client);
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${app.port}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  return client;
}
async function inside(opts: ServerOptions = {}): Promise<Client> {
  const client = new Client({ name: "agent", version: "1" });
  clients.push(client);
  const [near, far] = InMemoryTransport.createLinkedPair();
  await buildServer(home, undefined, opts).connect(far);
  await client.connect(near);
  return client;
}
type Answer = { isError?: boolean; content: Array<{ text: string }> };
const ask = async (client: Client, name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as Answer;
const said = (answer: Answer): string => (JSON.parse(answer.content[0]!.text) as { error: string }).error;

const ASKS: Array<[string, Record<string, unknown>]> = [
  ["twin_status", {}],
  ["twin_find", { query: "brazing" }],
  ["twin_open", { link: "sosia:fact/1" }],
  ["twin_prove", { skill: "TypeScript" }],
  ["twin_hardly_shown", {}],
];
const NEIGHBOUR_ASKS: typeof ASKS = [
  ...ASKS,
  ["twin_skills", {}],
  ["twin_suggest_test", { skill: "Brazing", level: "advanced", test: "Made-up test", source: "https://tests.example/1", passage: "Passed." }],
];
const OWNER_ASKS: typeof ASKS = [...ASKS, ["twin_suggest", { source: "https://pages.example/1", change: { do: "fact", kind: "skill", name: "Lugged frames" }, passage: "Lugged frames" }]];
const FAULTS: Array<[string, RegExp]> = [
  ["ENOSPC", /not enough free room/],
  ["EACCES", /^Sosia could not open the twin\. It was left as it was\. Try again in a moment\.$/],
];

describe("a twin that does not open", () => {
  it.each(FAULTS)("says so plainly for %s to every caller and tool, over HTTP and inside", async (code, sentence) => {
    older();
    const doors: Array<[Client, typeof ASKS]> = [
      [await http(), NEIGHBOUR_ASKS],
      [await inside({ as: NAME, token }), NEIGHBOUR_ASKS],
      [await inside({ forOthers: true }), ASKS],
      [await inside(), OWNER_ASKS],
    ];
    vi.spyOn(fs, "copyFileSync").mockImplementation((from, to) => { throw Object.assign(new Error(`${code}: made up, copyfile '${String(from)}' -> '${String(to)}'`), { code }); });
    for (const [client, asks] of doors) {
      for (const [tool, args] of asks) {
        logged = "";
        const answer = await ask(client, tool, args);
        expect(answer.isError, tool).toBe(true);
        expect(said(answer), tool).toMatch(sentence);
        expect(JSON.stringify(answer), tool).not.toContain(SECRET);
        expect(logged, tool).toContain(SECRET);
      }
    }
    await expect(readForApp(home, NAME, token, "", { tool: "status" }).catch((error: Error) => { throw new Error(error.message); })).rejects.toThrow(sentence);
  });

  it("says what is needed when the room is too little, that another program holds it, and that its check failed", async () => {
    older();
    const client = await http();
    const statfs = vi.spyOn(fs, "statfsSync").mockReturnValue({ ...fs.statfsSync(home), bsize: 512, bavail: 1 } as fs.StatsFs);
    expect(said(await ask(client, "twin_status"))).toMatch(/^The upgrade needs .* MB of free room and found .* MB; nothing was changed\.$/);
    statfs.mockRestore();
    const other = new DatabaseSync(twinDbPath(home));
    other.exec("BEGIN");
    other.prepare("SELECT count(*) FROM career_nodes").get();
    expect(said(await ask(client, "twin_status"))).toMatch(/^Something else has the twin open; close it and try again/);
    other.close();
    const db = new DatabaseSync(twinDbPath(home));
    db.exec("DROP TABLE held_evidence");
    db.close();
    expect(said(await ask(client, "twin_status"))).toMatch(/^This twin is from an older Sosia and could not be upgraded\./);
  });

  it("says there is none without naming the folder", async () => {
    const client = await inside();
    fs.rmSync(twinDbPath(home));
    expect(said(await ask(client, "twin_status"))).toBe("There is no twin yet.");
  });

  it.each<[string, string[]]>([["the owner's own", []], ["somebody else", ["--for-others"]], ["a neighbour", ["--as", NAME]]])("over stdio, to %s, with the full error on stderr", async (_who, args) => {
    older();
    // The child's disk is full: its copy of the twin fails as Node says it, with both paths.
    const full = path.join(root, "full.mjs");
    fs.writeFileSync(full, `import fs from "node:fs"; fs.copyFileSync = (from, to) => { throw Object.assign(new Error("ENOSPC: no space left on device, copyfile '" + from + "' -> '" + to + "'"), { code: "ENOSPC" }); };`);
    const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", full, path.resolve("src/cli.ts"), "mcp", "--home", home, ...args], env: { ...(process.env as Record<string, string>), SOSIA_TOKEN: token }, stderr: "pipe" });
    let stderr = "";
    transport.stderr!.on("data", (chunk) => { stderr += String(chunk); });
    const client = new Client({ name: "agent", version: "1" });
    clients.push(client);
    await client.connect(transport);
    const answer = await ask(client, "twin_status");
    expect(said(answer)).toMatch(/not enough free room/);
    expect(JSON.stringify(answer)).not.toContain(SECRET);
    await vi.waitFor(() => expect(stderr).toContain(SECRET));
  });
});

describe("an error nobody expected", () => {
  it("in a tool says no folder", async () => {
    // A restore stopped half way names the folder beside this one.
    const beside = `${home}.before-restore-2026-01-02T03-04-05Z`;
    fs.mkdirSync(beside);
    fs.writeFileSync(path.join(beside, RESTORE_NOT_FINISHED), "made up");
    const suggest = OWNER_ASKS.at(-1)!;
    const own = await ask(await inside(), ...suggest);
    const theirs = await ask(await http(), ...NEIGHBOUR_ASKS.at(-1)!);
    for (const answer of [own, theirs]) {
      expect(answer.isError).toBe(true);
      expect(said(answer)).toMatch(/^Sosia could not answer that/);
      expect(JSON.stringify(answer)).not.toContain(SECRET);
    }
    expect(logged).toContain(SECRET);
  });

  it("in the list of tools says no folder", async () => {
    const client = await http();
    const stat = fs.statSync;
    vi.spyOn(fs, "statSync").mockImplementation(((file: fs.PathLike, opts?: fs.StatSyncOptions) => {
      if (String(file) === neighboursPath(home) && opts?.bigint) throw Object.assign(new Error(`EACCES: permission denied, stat '${String(file)}'`), { code: "EACCES" });
      return stat(file, opts);
    }) as typeof fs.statSync);
    const error = await client.listTools().then(() => null, (e: Error) => e);
    expect(error?.message).toMatch(/Sosia could not answer that/);
    expect(error?.message).not.toContain(SECRET);
    expect(logged).toContain(SECRET);
  });

  it("still tells a caller what was wrong with its own question", async () => {
    const answer = await ask(await inside(), "twin_open", { link: "https://pages.example/1" });
    expect(answer.isError).toBe(true);
    expect(said(answer)).toBe("Not a twin link: https://pages.example/1");
  });
});
