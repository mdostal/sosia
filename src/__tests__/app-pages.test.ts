// The /api/pages/* routes (story rt-69): listing pages from the owner's website
// and taking ticked pages into the twin. Every person and site here is made up.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { PagesListAnswer, PagesTakeAnswer } from "../../web/src/api/pages.ts";
import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import type { TailscaleRunner } from "../app/tailscale.ts";
import { makeDemo } from "../demo.ts";
import type { PageAddress, PageLookup, PageRequest } from "../material/page.ts";
import { answers } from "./material/decks.ts";

const HOST = "example-box.example.test";
const PUBLIC: PageAddress = { address: "93.184.216.34", family: 4 };
const publicLookup: PageLookup = async () => [PUBLIC];

function fakeTailscale(): TailscaleRunner {
  const serve: { Web: Record<string, unknown>; TCP: Record<string, unknown> } = { Web: {}, TCP: {} };
  const ok = (stdout = "") => ({ ok: true, stdout, stderr: "", code: 0 });
  return async (args) => {
    if (args[0] === "status") return ok(JSON.stringify({ BackendState: "Running", Self: { DNSName: `${HOST}.` } }));
    if (args[1] === "status") return ok(JSON.stringify(serve));
    const port = /--https=(\d+)/.exec(args.join(" "))![1]!;
    serve.Web[`${HOST}:${port}`] = { Handlers: { "/": { Proxy: args.at(-1) } } };
    serve.TCP[port] = { HTTPS: true };
    return ok();
  };
}

function fakeSite(onRequest?: () => void): PageRequest {
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://marlo.example/</loc></url><url><loc>https://marlo.example/about</loc></url></urlset>`;
  return answers(async (rawUrl) => {
    onRequest?.();
    const u = new URL(rawUrl);
    if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
    if (u.pathname === "/sitemap.xml") return new Response(sitemap, { status: 200, headers: { "content-type": "application/xml" } });
    if (u.pathname === "/") return new Response("<html><head><title>Marlo Home</title></head><body><p>Pottery studio.</p></body></html>", { status: 200, headers: { "content-type": "text/html" } });
    if (u.pathname === "/about") return new Response("<html><head><title>About Marlo</title></head><body><p>Wood-fired stoneware.</p></body></html>", { status: 200, headers: { "content-type": "text/html" } });
    return new Response("Not found", { status: 404 });
  });
}

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-pages-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Sent {
  key?: string;
  body?: unknown;
  raw?: string;
  contentType?: string;
}
interface Reply {
  status: number;
  json: any;
}

async function started(mode: "own" | "mirror" | "none" = "own", pageRequest?: PageRequest) {
  const home = path.join(dir, `twin-${mode}`);
  if (mode !== "none") makeDemo({ home, mode });
  const session = new Session();
  server = await startServer({
    home,
    demoHome: path.join(dir, "demo"),
    session,
    tailscale: fakeTailscale(),
    pageRequest: pageRequest ?? fakeSite(),
    pageLookup: publicLookup,
  });
  const port = server.port;
  const asker = (host: string, scheme: string) => (method: string, route: string, sent: Sent = {}): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const payload = sent.raw !== undefined ? sent.raw : sent.body === undefined ? undefined : JSON.stringify(sent.body);
      const headers = {
        host,
        origin: `${scheme}://${host}`,
        ...(sent.key ? { authorization: `Bearer ${sent.key}` } : {}),
        ...(payload === undefined
          ? {}
          : {
              "content-type": sent.contentType ?? "application/json",
              "content-length": String(Buffer.byteLength(payload)),
            }),
      };
      const req = http.request({ host: "127.0.0.1", port, method, path: route, headers, agent: false }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(body) }));
      });
      req.on("error", reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  return { home, key: session.key, here: asker(`127.0.0.1:${port}`, "http"), there: asker(HOST, "https") };
}

describe("/api/pages routes", () => {
  it("lists pages and takes ticked ones through /api/pages/list and /api/pages/take", async () => {
    const app = await started();
    const listed = await app.here("POST", "/api/pages/list", { key: app.key, body: { url: "https://marlo.example/" } });
    expect(listed.status).toBe(200);
    const listBody = listed.json as PagesListAnswer;
    expect(listBody.cut).toBe(false);
    expect(listBody.pages).toEqual([
      { url: "https://marlo.example/", title: "Marlo Home" },
      { url: "https://marlo.example/about", title: "About Marlo" },
    ]);

    const taken = await app.here("POST", "/api/pages/take", {
      key: app.key,
      body: { list: listBody.list, urls: ["https://marlo.example/about"] },
    });
    expect(taken.status).toBe(200);
    const takeBody = taken.json as PagesTakeAnswer;
    expect(takeBody.failed).toEqual([]);
    expect(takeBody.added).toHaveLength(1);
    expect(takeBody.added[0]!.url).toBe("https://marlo.example/about");
    expect(takeBody.added[0]!.text).toContain("Wood-fired stoneware.");
  });

  it("refuses both routes with 401 when no key is sent", async () => {
    const app = await started();
    expect((await app.here("POST", "/api/pages/list", { body: { url: "https://marlo.example/" } })).status).toBe(401);
    expect((await app.here("POST", "/api/pages/take", { body: { list: "x", urls: ["https://marlo.example/"] } })).status).toBe(401);
  });

  it("answers a paired device and returns 401 once that device is removed", async () => {
    const app = await started();
    expect((await app.here("POST", "/api/devices/enable", { key: app.key })).status).toBe(200);
    const { code } = (await app.here("POST", "/api/devices/code", { key: app.key })).json;
    const paired = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json;

    const listed = await app.there("POST", "/api/pages/list", { key: paired.key, body: { url: "https://marlo.example/" } });
    expect(listed.status).toBe(200);
    const taken = await app.there("POST", "/api/pages/take", {
      key: paired.key,
      body: { list: listed.json.list, urls: ["https://marlo.example/"] },
    });
    expect(taken.status).toBe(200);

    expect((await app.here("DELETE", `/api/devices/${paired.device.id}`, { key: app.key })).status).toBe(200);
    expect((await app.there("POST", "/api/pages/list", { key: paired.key, body: { url: "https://marlo.example/" } })).status).toBe(401);
    expect(
      (await app.there("POST", "/api/pages/take", { key: paired.key, body: { list: listed.json.list, urls: ["https://marlo.example/"] } })).status,
    ).toBe(401);
  });

  it("returns 409 on a mirror without touching the network, and 409 no_twin without a twin", async () => {
    let called = 0;
    const mirror = await started("mirror", fakeSite(() => { called += 1; }));
    const mirrorList = await mirror.here("POST", "/api/pages/list", { key: mirror.key, body: { url: "https://marlo.example/" } });
    expect(mirrorList.status).toBe(409);
    expect(mirrorList.json.error.code).toBe("mirror");

    const mirrorTake = await mirror.here("POST", "/api/pages/take", {
      key: mirror.key,
      body: { list: "any", urls: ["https://marlo.example/"] },
    });
    expect(mirrorTake.status).toBe(409);
    expect(mirrorTake.json.error.code).toBe("mirror");
    expect(called).toBe(0);

    await server?.close();
    server = null;

    const none = await started("none");
    expect((await none.here("POST", "/api/pages/list", { key: none.key, body: { url: "https://marlo.example/" } })).status).toBe(409);
    expect((await none.here("POST", "/api/pages/take", { key: none.key, body: { list: "any", urls: ["https://marlo.example/"] } })).status).toBe(409);
  });

  it("refuses 61 addresses, extra fields, unlisted addresses, wrong methods, and oversized bodies", async () => {
    const app = await started();
    const listed = await app.here("POST", "/api/pages/list", { key: app.key, body: { url: "https://marlo.example/" } });
    expect(listed.status).toBe(200);
    const listId = listed.json.list as string;

    // 61 addresses refused with 400.
    const sixtyOne = Array.from({ length: 61 }, (_, i) => `https://marlo.example/p-${i}`);
    expect((await app.here("POST", "/api/pages/take", { key: app.key, body: { list: listId, urls: sixtyOne } })).status).toBe(400);

    // Empty list or unlisted URL refused with 400.
    expect((await app.here("POST", "/api/pages/take", { key: app.key, body: { list: listId, urls: [] } })).status).toBe(400);
    expect(
      (await app.here("POST", "/api/pages/take", { key: app.key, body: { list: listId, urls: ["https://marlo.example/unlisted"] } })).status,
    ).toBe(400);

    // Extra fields rejected (.strict()).
    expect((await app.here("POST", "/api/pages/list", { key: app.key, body: { url: "https://marlo.example/", extra: true } })).status).toBe(400);
    expect(
      (await app.here("POST", "/api/pages/take", { key: app.key, body: { list: listId, urls: ["https://marlo.example/"], extra: true } })).status,
    ).toBe(400);

    // Oversized bodies refused with 413.
    const tooBigList = JSON.stringify({ url: `https://marlo.example/${"a".repeat(5000)}` });
    expect((await app.here("POST", "/api/pages/list", { key: app.key, raw: tooBigList })).status).toBe(413);
    const tooBigTake = JSON.stringify({ list: listId, urls: [`https://marlo.example/${"a".repeat(140 * 1024)}`] });
    expect((await app.here("POST", "/api/pages/take", { key: app.key, raw: tooBigTake })).status).toBe(413);

    // Wrong content-type -> 415; GET -> 404.
    expect((await app.here("POST", "/api/pages/list", { key: app.key, raw: "url=https://marlo.example/", contentType: "text/plain" })).status).toBe(415);
    expect((await app.here("GET", "/api/pages/list", { key: app.key })).status).toBe(404);
    expect((await app.here("GET", "/api/pages/take", { key: app.key })).status).toBe(404);
  });
});
