import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { addDevice, setDevicesEnabled } from "../app/devices.ts";
import { frontDoorStandIn } from "./front-door-stand-in.ts";
import { makeDemo } from "../demo.ts";
import { addNeighbour, changeNeighbour, neighboursView, openNeighbours, ownerToken, setNames } from "../neighbours.ts";
import { CALLER_GUIDE } from "../mcp.ts";
import { installedVersion } from "../app/update.ts";
import { takeLock } from "../lock.ts";
import { addSide, openChoices, setSourceSide } from "../choices.ts";

let home: string;
let app: AppServer;
let session: Session;
let token: string;
let id: number;
let client: Client | undefined;
const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } } };
beforeEach(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-mcp-http-"));
  makeDemo({ home, mode: "own" });
  const db = openNeighbours(home);
  const made = addNeighbour(db, { name: "Made-up caller", reads: ["find", "open", "prove", "status", "words"] });
  token = made.token;
  id = made.neighbour.id;
  setNames(db, true);
  db.close();
  session = new Session();
  app = await startServer({ home, session });
});
afterEach(async () => {
  await client?.close();
  client = undefined;
  await app.close();
  fs.rmSync(home, { recursive: true, force: true });
});
function post(bearer: string | undefined = token, headers: Record<string, string> = {}, body: unknown = init, requestPath = "/mcp") {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port: app.port, path: requestPath, method: "POST", headers: {
      "content-type": "application/json", accept: "application/json, text/event-stream", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...headers,
    } }, (res) => {
      let body = "";
      res.on("data", (chunk) => body += chunk);
      res.on("end", () => resolve({ status: res.statusCode!, body }));
    });
    req.on("error", reject);
    req.end(JSON.stringify(body));
  });
}
function change(value: Parameters<typeof changeNeighbour>[2]) {
  const db = openNeighbours(home);
  try { return changeNeighbour(db, id, value); } finally { db.close(); }
}
async function connect() {
  client = new Client({ name: "Made-up agent", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${app.port}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  return client;
}

describe("the neighbour MCP HTTP door", () => {
  it("initializes a real SDK client, publishes its guide and answers with the shared tools", async () => {
    const c = await connect();
    expect(c.getInstructions()).toBe(CALLER_GUIDE);
    expect(c.getServerVersion()).toMatchObject({ name: "sosia", version: installedVersion() });
    expect((await c.listResources()).resources.map((r) => r.uri)).toEqual(["sosia://guide/callers"]);
    expect((await c.readResource({ uri: "sosia://guide/callers" })).contents[0]).toMatchObject({ text: CALLER_GUIDE });
    const answer = await c.callTool({ name: "twin_status", arguments: {} });
    expect(answer.isError).not.toBe(true);
    expect(JSON.stringify(answer)).not.toContain('"error"');
    expect(neighboursView(home).neighbours[0]?.lastAnswer).toBe("status: answered");
    change({ reads: [] });
    expect(JSON.stringify(await c.callTool({ name: "twin_status", arguments: {} }))).toContain("not let");
    change({ on: false });
    await expect(c.listTools()).rejects.toThrow();
  });

  it("keeps the stdio CLI and HTTP answers identical for the same neighbour", async () => {
    const c = await connect();
    const stdio = new Client({ name: "stdio regression", version: "1" });
    try {
      await stdio.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve("src/cli.ts"), "mcp", "--home", home, "--as", "Made-up caller"], env: { ...process.env as Record<string, string>, SOSIA_TOKEN: token }, stderr: "pipe" }));
      for (const name of ["twin_status", "twin_prove", "twin_find"]) {
        const args = name === "twin_prove" ? { skill: "TypeScript" } : name === "twin_find" ? { query: "design" } : {};
        expect(await c.callTool({ name, arguments: args })).toEqual(await stdio.callTool({ name, arguments: args }));
      }
    } finally { await stdio.close(); }
  });

  it("uses the neighbour's current side and refuses a missing side", async () => {
    const choices = openChoices(home);
    const side = addSide(choices, { name: "Front desk", tone: "Warm and plain." });
    setSourceSide(choices, "linkedin", side.id);
    choices.close();
    change({ side: side.id });
    const c = await connect();
    const answer = await c.callTool({ name: "twin_prove", arguments: { skill: "TypeScript" } }) as { content: Array<{ text: string }> };
    expect(JSON.parse(answer.content[0]!.text)).toMatchObject({ tone: { side: "Front desk", tone: "Warm and plain." } });
    change({ side: 999999 });
    expect(JSON.stringify(await c.callTool({ name: "twin_prove", arguments: { skill: "TypeScript" } }))).toContain("no longer there");
  });

  it("refuses absent, owner, start and device keys, even with names off; rotation revokes immediately", async () => {
    const device = addDevice(home, "Made-up device");
    for (const key of ["", "wrong", ownerToken(home)!, session.key, device.key]) expect((await post(key)).status).toBe(401);
    const db = openNeighbours(home); setNames(db, false); db.close();
    expect((await post("")).status).toBe(401);
    expect((await post()).status).toBe(200);
    const renewed = change({ newToken: true })!;
    expect((await post()).status).toBe(401);
    expect((await post(renewed.token)).status).toBe(200);
  });

  it("refuses a connected app's token here, and leaves no note as if it had asked", async () => {
    const before = neighboursView(home).neighbours[0];
    const db = openNeighbours(home);
    db.prepare("INSERT INTO settings VALUES (?, ?)").run("pair:made-up-app", JSON.stringify({ id: "made-up-app", neighbour: id }));
    db.close();
    expect((await post()).status).toBe(401);
    expect(neighboursView(home).neighbours[0]?.lastAnswer).toBe(before?.lastAnswer);
  });

  it("keeps Host, Origin and Funnel checks on local and tailnet requests", async () => {
    expect((await post(token, { host: "wrong.invalid" })).status).toBe(403);
    expect((await post(token, { origin: "https://wrong.invalid" })).status).toBe(403);
    expect((await post(token, { "tailscale-funnel-request": "true" })).status).toBe(403);
    await app.close();
    const names = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-mcp-names-"));
    try {
      const door = frontDoorStandIn(names);
      app = await startServer({ home, session, ...door.options });
      const host = "sosia.example-tailnet.example.test";
      setDevicesEnabled(home, true);
      expect((await post(token, { host, origin: `https://${host}`, ...door.vouch() })).status).toBe(200);
      expect((await post(token, { host, origin: `http://${host}`, ...door.vouch() })).status).toBe(403);
      expect((await post(token, { host, "tailscale-funnel-request": "true", ...door.vouch() })).status).toBe(403);
      expect((await post(token, { host, tailscale_funnel_request: "true", ...door.vouch() })).status).toBe(403);
      // Without the front door's proof a tailnet Host is somebody else's name.
      expect((await post(token, { host, "tailscale-user-login": "owner@example.test" })).status).toBe(403);
      setDevicesEnabled(home, false);
      expect((await post(token, { host, ...door.vouch() })).status).toBe(403);
    } finally {
      fs.rmSync(names, { recursive: true, force: true });
    }
  });

  it("does not extend native missing-Origin permission to window APIs or normalized paths", async () => {
    for (const requestPath of ["/api/start", "/mcp/../api/start", "/connect/asks/../../api/start", "/connect/../mcp"]) {
      expect((await post(session.key, {}, { code: session.pageCode }, requestPath)).status).toBe(403);
    }
  });

  it("refuses a folder swap and unsupported streaming methods", async () => {
    const release = takeLock(home, "restore");
    try { expect((await post()).status).toBe(409); } finally { release(); }
    for (const method of ["GET", "DELETE"]) {
      const res = await fetch(`http://127.0.0.1:${app.port}/mcp`, { method, headers: { authorization: `Bearer ${token}` } });
      expect(res.status).toBe(405);
    }
  });
});
