// Vulcan connections v1. Pending answers and codes are short-lived and
// process-local. Only the poller can collect a key, never the owner's window.
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import type { IncomingHttpHeaders } from "node:http";
import { z } from "zod";
import { readForApp } from "../mcp.ts";
import { changeNeighbour, whoAsks, type Read } from "../neighbours.ts";
import { grant, incoming, pairs, revoke, save, store, type Pair, type Peer } from "./connection-store.ts";
import { NAME_RE, pidAlive, readEntry, type LocalNameEntry } from "./local-names.ts";
import { same } from "./guard.ts";

const id = z.string().regex(/^[a-zA-Z0-9_.:-]{1,128}$/);
const peer = z.object({ id, name: z.string().regex(NAME_RE), version: z.string().max(50).nullish() });
const request = z.object({
  from: peer,
  asks: z.array(z.object({ scope: z.string(), why: z.string().max(500).optional() })).min(1).max(10),
  code: z.string().optional(),
});
const question = z.discriminatedUnion("tool", [
  z.object({ tool: z.literal("status") }),
  z.object({ tool: z.literal("find"), query: z.string().min(1).max(1000), limit: z.number().int().positive().max(50).optional() }),
  z.object({ tool: z.literal("prove"), skill: z.string().min(1).max(200) }),
  z.object({ tool: z.literal("open"), link: z.string().max(1000) }),
]);
const scopes = ["find", "open", "prove", "status", "words"] as const;
const scope = (read: string) => "twin." + read;
const ttl = 15 * 60_000;
const secret = () => randomBytes(32).toString("base64url");
const ok = (body: unknown, status = 200) => ({ status, body });
const error = (status: number, code: string) => ok({ error: code }, status);
const missing = () => error(404, "not_found");
const refused = () => error(401, "not_connected");
interface Ask {
  id: string;
  from: Peer;
  remote: boolean;
  items: { read: Read; why: string }[];
  poll: string;
  expires: number;
  answer?: Read[];
}

function localApps(dir: string, self: Peer) {
  const apps = new Map<string, LocalNameEntry>();
  try {
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".json") || !NAME_RE.test(file.slice(0, -5))) continue;
      const app = readEntry(file.slice(0, -5), { dir });
      if (!app || file !== app.name + ".json" || app.id === self.id || !pidAlive(app.pid) || !peer.safeParse(app).success) continue;
      if (app.connect && (typeof app.connect !== "string" || !/^\/[\w/-]+$/.test(app.connect) || app.connect.startsWith("//"))) continue;
      apps.set(app.id, app);
    }
  } catch { /* A missing list does not stop manual neighbours. */ }
  return apps;
}

export function connections(dir: string, self: Peer) {
  const asks = new Map<string, Ask>();
  const waiting = new Map<string, Pending>();
  let invitation: { code: string; expires: number } | undefined;
  const apps = () => localApps(dir, self);
  function expire() {
    for (const [key, ask] of asks) if (ask.expires <= Date.now()) asks.delete(key);
    for (const [key, ask] of waiting) if (ask.expires <= Date.now()) waiting.delete(key);
  }
  async function external(home: string, method: string, path: string, headers: IncomingHttpHeaders, body: unknown) {
    expire();
    const key = headers.authorization?.match(/^Bearer (.+)$/)?.[1] ?? "";
    const caller = headers["x-app-id"];
    if (method === "POST" && path === "/connect/asks") {
      const input = request.safeParse(body);
      if (!input.success || input.data.from.id === self.id) return error(400, "bad_ask");
      const { from, code } = input.data;
      const local = apps().get(from.id);
      const remote = !!code || !local || local.name !== from.name;
      const items: Ask["items"] = [];
      for (const item of input.data.asks) {
        const read = scopes.find(r => scope(r) === item.scope);
        if (!read) return error(400, "unknown_scope");
        if (!items.some(i => i.read === read)) items.push({ read, why: item.why ?? "" });
      }
      if (remote) {
        if (!code || !invitation || invitation.expires <= Date.now() || !same(code, invitation.code)) return error(403, "code_required");
        invitation = undefined;
      }
      for (const [key, a] of asks) if (a.from.id === from.id && !a.answer) asks.delete(key);
      if (asks.size >= 100) return error(429, "busy");
      const id = randomUUID(), poll = secret();
      asks.set(id, { id, from, items, remote, poll, expires: Date.now() + ttl });
      return ok({ ask_id: id, poll_token: poll }, 202);
    }
    if (method === "GET" && path.startsWith("/connect/asks/")) {
      const ask = asks.get(path.slice("/connect/asks/".length));
      if (!ask || !same(key, ask.poll)) return missing();
      if (!ask.answer) return ok({ status: "pending" });
      asks.delete(ask.id);
      const reads = ask.answer;
      if (!reads.length) return ok({ status: "denied" });
      const token = store(home, db => grant(db, ask.from, ask.remote, reads));
      return ok({ status: "granted", key: token, scopes: reads.map(scope) });
    }
    if (!key || typeof caller !== "string") return refused();
    const neighbour = store(home, db => {
      const pair = pairs(db).find(p => p.id === caller);
      if (!pair) return null;
      const n = incoming(db, pair);
      if (!n) return null;
      const auth = whoAsks(home, n.name, key);
      if (!auth.ok && !auth.neighbour) return null;
      if (method === "POST" && path === "/connect/end") revoke(db, pair);
      return n;
    });
    if (!neighbour) return refused();
    if (method === "POST" && path === "/connect/end") return ok({ ended: true });
    if (method === "GET" && path === "/connect/check") return ok({ scopes: neighbour.reads.map(scope), paused: !neighbour.on });
    if (!neighbour.on) return error(403, "paused");
    if (method !== "POST" || path !== "/connect/read") return missing();
    const q = question.safeParse(body);
    if (!q.success) return error(400, "bad_question");
    if (!neighbour.reads.includes(q.data.tool)) return error(403, "scope_not_granted");
    return ok(await readForApp(home, neighbour.name, key, q.data));
  }
