// The app fetches what waits on the owner's website (ap-31). The website never
// calls this computer: the app asks it, with the owner token from site.json,
// and never shows the token to the window. All people and words are made up.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { SITE_LINK_FILE } from "../site-link.ts";
import { startSite, type Site } from "../../site/server.ts";
import { scriptedPublicEngine, writePublicCopy } from "./public-fixture.ts";

const TOKEN = "o".repeat(40);
let dir: string;
let server: AppServer | null = null;
let site: Site | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-site-"));
});
afterEach(async () => {
  await server?.close();
  await site?.close();
  server = null;
  site = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

function call(port: number, opts: { method?: string; path?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; text: string; json: () => any }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path ?? "/", headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: body, json: () => JSON.parse(body) }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

async function begin(home: string, siteFetch?: typeof fetch) {
  const session = new Session();
  server = await startServer({ home, session, ...(siteFetch ? { siteFetch } : {}) });
  const port = server.port;
  const traded = await call(port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
  const key = traded.json().key as string;
  return (method: string, where: string, body?: unknown) =>
    call(port, { method, path: where, headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

async function startTheSite() {
  const folder = path.join(dir, "site");
  fs.mkdirSync(folder);
  writePublicCopy(folder);
  site = await startSite({ folder, config: { copy: path.join(folder, "public.db"), model: { provider: "anthropic", model: "m", key: "k" }, ownerToken: TOKEN }, engine: scriptedPublicEngine(["I have not written that down."]) });
  return site;
}

describe("the website routes", () => {
  it("link the site, fetch what waits there and delete it once seen; the token never comes back", async () => {
    const home = path.join(dir, "home");
    fs.mkdirSync(home);
    const s = await startTheSite();
    await fetch(`${s.url}/api/ask`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visitor: "visitor-0001", text: "Do you fire wood kilns?" }) });
    await fetch(`${s.url}/api/message`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visitor: "visitor-0001", name: "Sam", reach: "sam@example.invalid", text: "A mug order?" }) });

    const send = await begin(home);
    expect((await send("GET", "/api/site")).json()).toEqual({ site: null });
    expect((await send("GET", "/api/site/waiting")).json().error.code).toBe("no_link");
    expect((await send("PUT", "/api/site", { address: "http://site.example.invalid", token: TOKEN })).status).toBe(400);
    expect((await send("PUT", "/api/site", { address: s.url, token: "short" })).status).toBe(400);

    const linked = await send("PUT", "/api/site", { address: `${s.url}/`, token: TOKEN });
    expect(linked.status).toBe(200);
    expect(linked.text).not.toContain(TOKEN);
    expect(linked.json().site).toEqual({ address: s.url, token: true });
    expect(fs.statSync(path.join(home, SITE_LINK_FILE)).mode & 0o777).toBe(0o600);

    const waiting = await send("GET", "/api/site/waiting");
    expect(waiting.status).toBe(200);
    expect(waiting.json().questions.map((q: { question: string }) => q.question)).toEqual(["Do you fire wood kilns?"]);
    expect(waiting.json().messages.map((m: { text: string }) => m.text)).toEqual(["A mug order?"]);

    const id = waiting.json().questions[0].id as string;
    expect((await send("DELETE", `/api/site/waiting/question/${id}`)).status).toBe(200);
    expect((await send("GET", "/api/site/waiting")).json().questions).toEqual([]);

    expect((await send("DELETE", "/api/site")).json()).toEqual({ site: null });
    expect(fs.existsSync(path.join(home, SITE_LINK_FILE))).toBe(false);
  });

  it("say why when the site refuses the token, and never follow a redirect", async () => {
    const home = path.join(dir, "home");
    fs.mkdirSync(home);
    const s = await startTheSite();
    let send = await begin(home);
    await send("PUT", "/api/site", { address: s.url, token: "x".repeat(40) });
    const refused = await send("GET", "/api/site/waiting");
    expect(refused.status).toBe(502);
    expect(refused.json().error.message).toMatch(/refused the owner token/);
    await server!.close();

    const seen: RequestInit[] = [];
    const redirecting = (async (_url: string, init: RequestInit) => {
      seen.push(init);
      return new Response(null, { status: 302, headers: { location: "https://elsewhere.example.invalid/" } });
    }) as unknown as typeof fetch;
    send = await begin(home, redirecting);
    const moved = await send("GET", "/api/site/waiting");
    expect(moved.json().error.message).toMatch(/somewhere else/);
    expect(seen[0]!.redirect).toBe("manual");
  });
});
