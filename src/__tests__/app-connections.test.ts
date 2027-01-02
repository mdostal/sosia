import http from "node:http";
import { setDevicesEnabled } from "../app/devices.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Session } from "../app/launch.ts";
import { readEntry } from "../app/local-names.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { addNeighbour, openNeighbours, whoAsks } from "../neighbours.ts";
import { makeDemo } from "../demo.ts";
import { gigradarDb, OWNER } from "./held-fixture.ts";
import { importGigradar } from "../import-gigradar.ts";
import { frontDoorStandIn } from "./front-door-stand-in.ts";
import { chooseSourceSeen } from "../for-others.ts";
import { openChoices } from "../choices.ts";

let dir: string;
const servers: AppServer[] = [];
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "pair-")); });
async function stop() {
  for (const server of servers.splice(0)) await server.close();
}
afterEach(async () => {
  await stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function app(name: string) {
  const home = path.join(dir, name);
  if (!fs.existsSync(home)) makeDemo({ home, mode: "own" });
  const session = new Session();
  const server = await startServer({ home, session, localName: name, localNamesDir: dir });
  servers.push(server);
  const entry = readEntry(name, { dir })!;
  const call = async (route: string, body?: unknown, key = "", id = "") => {
    const response = await fetch(entry.url + route, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", "x-app-id": id, authorization: "Bearer " + key,
        ...(route.startsWith("/api/") && { origin: entry.url }) },
      body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() as any };
  };
  const owner = async (action?: unknown) => {
    const reply = await call("/api/neighbours/connections", action, session.key);
    expect(reply.status).toBe(200);
    return reply.data;
  };
  return { entry, call, owner, home, session };
}

it("discovers a late start, waits for yes and uses the pair on new ports", async () => {
  let a = await app("finch");
  expect((await a.owner()).local).toEqual([]);
  expect(Array.isArray((await a.call("/api/connections", undefined, a.session.key)).data)).toBe(true);
  let b = await app("reed");
  const { id } = b.entry;
  expect((await a.owner()).local).toMatchObject([{ id, name: "reed" }]);
  await a.owner({ action: "connect", id });
  const [ask] = (await b.owner()).asks;
  expect((await b.call("/api/neighbours/connections", { action: "allow", id: ask.id, reads: ["status"] })).status).toBe(401);
  expect((await a.owner()).connected).toEqual([]);
  await b.owner({ action: "allow", id: ask.id, reads: ["status"] });
  expect((await a.owner()).connected).toMatchObject([{ id, there: ["twin.status"] }]);
  const old = [a.entry, b.entry];
  await stop();
  a = await app("finch");
  b = await app("reed");
  for (const [i, peer] of [a,b].entries()) {
    expect(peer.entry.id).toBe(old[i]!.id);
    expect(peer.entry.url).not.toBe(old[i]!.url);
  }
  expect((await a.owner({ action: "use", id })).answer).toBeDefined();
  await a.owner({ action: "disconnect", id });
  expect((await b.owner()).connected).toEqual([]);
});

it("binds one collection to the caller, keeps holds and legacy tokens, pauses and revokes immediately", async () => {
  const home = path.join(dir, "reed");
  const source = path.join(dir, "example.db");
  gigradarDb(source);
  importGigradar({ source, home, ownerNames: [OWNER], now: "2026-10-03T00:00:00.000Z" });
  const choices = openChoices(home);
  chooseSourceSeen(choices, "gigradar", "public");
  choices.close();
  const db = openNeighbours(home);
  const legacy = addNeighbour(db, { name: "finch", reads: ["find"] });
  db.close();
  const b = await app("reed");
  const { entry: from } = await app("finch");
  const ask = { from, asks: ["find", "words", "open"].map(read => ({ scope: "twin." + read, why: "Look up pottery" })) };
  const reply = await b.call("/connect/asks", ask);
  expect(reply.status).toBe(202);
  const { ask_id, poll_token } = reply.data;
  const poll = () => b.call("/connect/asks/" + ask_id, undefined, poll_token);
  const find = (key: string, id = from.id) => b.call("/connect/read", { tool: "find", query: "glaze" }, key, id);
  expect((await poll()).data).toEqual({ status: "pending" });
  expect((await find(poll_token)).status).toBe(401);
  await b.owner({ action: "allow", id: ask_id, reads: ["find", "words"] });
  const { key } = (await poll()).data;
  expect((await poll()).status).toBe(404);
  expect((await find(key, "wrong")).status).toBe(401);
  const paired = (await b.call("/api/neighbours", undefined, b.session.key)).data.neighbours.find((n: { name: string }) => n.name !== "finch");
  expect(whoAsks(home, paired.name, key).ok).toBe(false);
  expect((await b.call("/connect/read", { tool: "open", link: "sosia:fact/1" }, key, from.id)).status).toBe(403);
  const result = await find(key);
  expect(result.status).toBe(200);
  expect(JSON.stringify(result.data)).toMatch(/glaze/i);
  expect(JSON.stringify(result.data)).not.toMatch(/marker/i);
  await b.owner({ action: "pause", id: from.id, paused: true });
  expect((await find(key)).status).toBe(403);
  await b.owner({ action: "disconnect", id: from.id });
  expect((await find(key)).status).toBe(401);
  expect(whoAsks(home, "finch", legacy.token).ok).toBe(true);
});

it("requires a single-use code off the list and still requires consent", async () => {
  const b = await app("reed");
  const ask = { from: { id: "away", name: "elsewhere" }, asks: [{ scope: "twin.status" }] };
  expect((await b.call("/connect/asks", ask)).status).toBe(403);
  const { code } = await b.owner({ action: "code" });
  const send = () => b.call("/connect/asks", { ...ask, code });
  const { data, status } = await send();
  expect(status).toBe(202);
  expect((await send()).status).toBe(403);
  await b.owner({ action: "deny", id: data.ask_id });
  expect((await b.call("/connect/asks/" + data.ask_id, undefined, data.poll_token)).data.status).toBe("denied");
});

it("keeps the install id and held secrets out of a portable backup", async () => {
  const a = await app("finch");
  const { makeBackup } = await import("../backup.ts");
  const { save, store } = await import("../app/connection-store.ts");
  const key = crypto.randomUUID();
  store(a.home, db => save(db, { id: "reed", name: "reed", seen: Date.now(), held: { key, scopes: ["twin.status"], paused: false } }));
  const made = await makeBackup({ home: a.home, to: path.join(dir, "sample.sosia") });
  const bytes = fs.readFileSync(made.file);
  expect(bytes.includes(key)).toBe(false);
  expect(bytes.includes(a.entry.id)).toBe(false);
});

it("reflects the other owner's pause and forgets a revoked bearer", async () => {
  const a = await app("finch"), b = await app("reed");
  await a.owner({ action: "connect", id: b.entry.id });
  const [ask] = (await b.owner()).asks;
  await b.owner({ action: "allow", id: ask.id, reads: ["status"] });
  expect((await a.owner()).connected).toHaveLength(1);
  await b.owner({ action: "pause", id: a.entry.id, paused: true });
  expect((await a.owner()).connected[0].pausedThere).toBe(true);
  await b.owner({ action: "disconnect", id: a.entry.id });
  expect((await a.owner()).connected).toEqual([]);
});

it("requires a code over the tailnet name even for a listed app id", async () => {
  const door = frontDoorStandIn(dir);
  const a = await app("finch"), b = await app("reed");
  const host = "reed.example-tailnet.example.test";
  await door.answer([{ name: "reed", on: true, state: "ready", host }]);
  setDevicesEnabled(b.home, true);
  const ask = (code?: string) => new Promise<number>((resolve, reject) => {
    const req = http.request(b.entry.url + "/connect/asks", {
      method: "POST", headers: { host, "content-type": "application/json", ...door.vouch({ app: "reed" }) },
    }, res => { res.resume(); resolve(res.statusCode!); });
    req.on("error", reject);
    req.end(JSON.stringify({ from: a.entry, asks: [{ scope: "twin.status" }], code }));
  });
  expect(await ask()).toBe(403);
  const invite = await b.owner({ action: "code" });
  expect(invite.address).toBe("https://" + host + "/#" + b.entry.id);
  expect(await ask(invite.code)).toBe(202);
  expect(await ask(invite.code)).toBe(403);
  await door.close();
});
