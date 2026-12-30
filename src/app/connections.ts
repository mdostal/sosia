// Vulcan connections v1. Pending answers and codes are short-lived and
// process-local. Only the poller can collect a key, never the owner's window.
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import type { IncomingHttpHeaders } from "node:http";
import { z } from "zod";
import { readForApp } from "../mcp.ts";
import { changeNeighbour, neighboursPath, whoAsks, type Read } from "../neighbours.ts";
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

export function appConnections(dir: string, self: Peer) {
  const asks = new Map<string, Ask>();
  const waiting = new Map<string, Pending>();
  let invitation: { code: string; expires: number } | undefined;
  const apps = () => localApps(dir, self);
  function expire() {
    for (const [key, ask] of asks) if (ask.expires <= Date.now()) asks.delete(key);
    for (const [key, ask] of waiting) if (ask.expires <= Date.now()) waiting.delete(key);
  }
  async function external(home: string, method: string, path: string, headers: IncomingHttpHeaders, body: unknown, offComputer: boolean) {
    expire();
    const key = headers.authorization?.match(/^Bearer (.+)$/)?.[1] ?? "";
    const caller = headers["x-app-id"];
    if (method === "POST" && path === "/connect/asks") {
      const input = request.safeParse(body);
      if (!input.success || input.data.from.id === self.id) return error(400, "bad_ask");
      const { from, code } = input.data;
      const local = apps().get(from.id);
      const remote = offComputer || !!code || !local || local.name !== from.name;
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
    if (!key || typeof caller !== "string" || !fs.existsSync(neighboursPath(home))) return refused();
    const neighbour = store(home, db => {
      const pair = pairs(db).find(p => p.id === caller);
      if (!pair) return null;
      const n = incoming(db, pair);
      if (!n) return null;
      const auth = whoAsks(home, n.name, key, caller);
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
    return ok(await readForApp(home, neighbour.name, key, caller, q.data));
  }

  // The status adapter asks for one read. Resolve the current port on every
  // call and never follow a redirect with a code, poll token or bearer.
  interface Pending {
    peer: Peer;
    address?: string;
    ask_id: string;
    poll_token: string;
    collecting?: boolean;
    expires: number;
  }
  async function call(target: Peer, address: string | undefined, suffix: string, token?: string, body?: unknown) {
    const local = address ? undefined : apps().get(target.id);
    const base = address ? address + "/connect" : local?.connect ? new URL(local.connect, local.url).href.replace(/\/$/, "") : null;
    if (!base) return null;
    try {
      const res = await fetch(base + suffix, {
        method: body || suffix === "/end" ? "POST" : "GET",
        redirect: "error", signal: AbortSignal.timeout(3000),
        headers: { "content-type": "application/json", "x-app-id": self.id, ...(token && { authorization: "Bearer " + token }) },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: await res.json() as unknown };
    } catch { return null; }
  }

  async function collect(home: string, pending: Pending) {
    const { peer, address, ask_id, poll_token } = pending;
    if (pending.collecting) return;
    pending.collecting = true;
    const result = await call(peer, address, "/asks/" + ask_id, poll_token);
    pending.collecting = false;
    if (!result || waiting.get(peer.id) !== pending) return;
    const answer = z.object({ status: z.enum(["pending", "denied", "granted"]), key: z.string().min(1).max(512).optional(),
      scopes: z.array(z.literal("twin.status")).length(1).optional() }).safeParse(result.body);
    if (answer.success && answer.data.status === "pending") return;
    waiting.delete(peer.id);
    if (result.status !== 200 || !answer.success || answer.data.status !== "granted") return;
    const { key, scopes } = answer.data;
    if (!key || !scopes) return;
    store(home, db => {
      const pair: Pair = pairs(db).find(p => p.id === peer.id) ?? { ...peer, seen: Date.now() };
      pair.held = { key, scopes, address, paused: false };
      save(db, pair);
    });
  }

  // Refresh only keys the owner chose to hold. Network I/O never holds
  // the SQLite transaction. A late response cannot restore a deleted key.
  async function checkHeld(home: string) {
    const paused = new Set<string>();
    if (!fs.existsSync(neighboursPath(home))) return paused;
    const held = store(home, pairs);
    await Promise.all(held.map(async pair => {
      if (!pair.held || pair.held.paused) return;
      const key = pair.held.key;
      const reply = await call(pair, pair.held.address, "/check", key);
      if (reply?.status === 401) {
        store(home, db => {
          const current = pairs(db).find(p => p.id === pair.id);
          if (current?.held?.key === key) {
            delete current.held;
            save(db, current);
          }
        });
      } else if (reply?.status === 200) {
        const check = z.object({ paused: z.boolean(), scopes: z.array(z.string()) }).safeParse(reply.body);
        if (check.success && (check.data.paused || !check.data.scopes.includes("twin.status"))) paused.add(pair.id);
      }
    }));
    return paused;
  }

  const action = z.object({
    action: z.enum(["allow", "deny", "connect", "pause", "disconnect", "use", "code"]),
    id: id.optional(), reads: z.array(z.enum(scopes)).optional(), paused: z.boolean().optional(),
    address: z.string().max(300).optional(), code: z.string().min(1).max(256).optional(),
  });
  async function owner(home: string, body: unknown, addressHere: string | null) {
    expire();
    const invalid = () => error(400, "bad_request");
    const unavailable = () => error(409, "unavailable");
    if (body === undefined) {
      await Promise.all(Array.from(waiting.values(), pending => collect(home, pending)));
      const pausedThere = await checkHeld(home);
      const live = apps();
      const connected = !fs.existsSync(neighboursPath(home)) ? [] : store(home, db => pairs(db).map(pair => {
        const n = incoming(db, pair);
        const remote = !!(pair.remote || pair.held?.address);
        const app = remote ? undefined : live.get(pair.id);
        if (app && Date.now() - pair.seen > 86400000) {
          pair.seen = Date.now();
          save(db, pair);
        }
        return {
          id: pair.id, name: app?.name ?? pair.name, remote,
          state: remote ? "Remote" : app ? "Running" : Date.now() - pair.seen >= 90 * 86400000 ? "Missing" : "Stopped",
          pausedThere: pausedThere.has(pair.id),
          here: n?.reads ?? [], there: pair.held?.scopes ?? [],
          last: [n?.lastAskedAt, pair.held?.used].filter(Boolean).sort().at(-1) ?? null,
          paused: !!(n && !n.on || pair.held?.paused), pending: waiting.has(pair.id),
        };
      }));
      return ok({
        asks: Array.from(asks.values()).filter(a => !a.answer).map(({ id, from, items, remote }) => ({ id, from, items, remote })),
        local: Array.from(live.values()).filter(app => !connected.some(p => p.id === app.id))
          .map(({ id, name, version, connect }) => ({ id, name, version, available: !!connect, pending: waiting.has(id) })),
        connected,
        remotePending: Array.from(waiting.values()).filter(w => w.address).map(w => w.peer.name),
      });
    }
    const parsed = action.safeParse(body);
    if (!parsed.success) return invalid();
    const { action: kind, id: target, reads, paused, address, code } = parsed.data;
    if (kind === "code") {
      invitation = { code: randomBytes(10).toString("hex"), expires: Date.now() + 600000 };
      return ok({ ...invitation, id: self.id, address: addressHere && addressHere + "/#" + self.id });
    }
    if (kind === "connect") {
      let app: Peer | undefined;
      let origin: string | undefined;
      if (address && code) {
        const url = URL.parse(address);
        if (!url || url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || !id.safeParse(url.hash.slice(1)).success) return invalid();
        app = { id: url.hash.slice(1), name: url.hostname };
        origin = url.origin;
      } else if (target && !address && !code) {
        const local = apps().get(target);
        if (local?.connect) app = peer.parse(local);
      }
      if (!app || app.id === self.id || waiting.has(app.id)) return invalid();
      const result = await call(app, origin, "/asks", undefined, { from: self, asks: [{ scope: "twin.status", why: "Show how many skills your twin knows." }], code });
      const answer = z.object({ ask_id: z.string().uuid(), poll_token: z.string().min(1).max(512) }).safeParse(result?.body);
      if (result?.status !== 202 || !answer.success) return unavailable();
      waiting.set(app.id, { peer: app, address: origin, ...answer.data, expires: Date.now() + ttl });
      return ok({ pending: true });
    }
    if (!target) return invalid();
    if (kind === "allow" || kind === "deny") {
      const ask = asks.get(target);
      if (!ask || ask.answer) return missing();
      if (kind === "allow" && (!reads?.length || reads.some(read => !ask.items.some(item => item.read === read)))) return invalid();
      for (const [key, a] of asks) if (a !== ask && a.from.id === ask.from.id) asks.delete(key);
      ask.answer = kind === "deny" ? [] : reads;
      ask.expires = Date.now() + ttl;
      return ok({ answered: true });
    }
    const pair = store(home, db => {
      const p = pairs(db).find(p => p.id === target);
      if (!p) return;
      if (kind === "pause" && paused !== undefined) {
        if (p.neighbour) changeNeighbour(db, p.neighbour, { on: !paused });
        if (p.held) p.held.paused = paused;
        save(db, p);
      }
      if (kind === "disconnect") {
        waiting.delete(target);
        for (const [key, a] of asks) if (a.from.id === target) asks.delete(key);
        revoke(db, { ...p, held: undefined });
      }
      return p;
    });
    if (!pair) return missing();
    const held = pair.held;
    if (kind === "disconnect" && held) await call(pair, held.address, "/end", held.key);
    if (kind !== "use") return ok({ changed: true });
    if (!held || held.paused || !held.scopes.includes("twin.status")) return unavailable();
    const response = await call(pair, held.address, "/read", held.key, { tool: "status" });
    const status = z.object({ status: z.object({ skills: z.number().int().nonnegative() }) }).safeParse(response?.body);
    if (response?.status !== 200 || !status.success) return unavailable();
    return store(home, db => {
      const current = pairs(db).find(p => p.id === target);
      if (!current?.held || current.held.key !== held.key || current.held.paused) return unavailable();
      current.held.used = new Date().toISOString();
      save(db, current);
      return ok({ answer: status.data.status.skills });
    });
  }
  return { external, owner, self };
}
