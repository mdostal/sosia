// The /api/pages/* routes (story rt-69): listing pages from the owner's website
// and taking ticked pages into the twin. Every person and site here is made up.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { PagesListAnswer, PagesTakeAnswer } from "../../web/src/api/pages.ts";
import { SERVER_FORGOTTEN, SERVER_OTHER_HOST, SERVER_SCRIPT_ONLY } from "../../web/src/parts/states.ts";
import { Session } from "../app/launch.ts";
import { ForgottenError } from "../choices.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import type { PageAddress, PageLookup, PageRequest } from "../material/page.ts";
import { PAGE_LIST_FILE } from "../material/page-list.ts";
import { frontDoorStandIn, TAILNET_HOST as HOST, type FrontDoorStandIn } from "./front-door-stand-in.ts";
import { answers } from "./material/decks.ts";

const PUBLIC: PageAddress = { address: "93.184.216.34", family: 4 };
const publicLookup: PageLookup = async () => [PUBLIC];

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
let door: FrontDoorStandIn | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-pages-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  await door?.close();
  door = null;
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
  await door?.close();
  const frontDoor = (door = frontDoorStandIn(path.join(dir, `names-${mode}`)));
  server = await startServer({
    home,
    demoHome: path.join(dir, "demo"),
    session,
    ...frontDoor.options,
    pageRequest: pageRequest ?? fakeSite(),
    pageLookup: publicLookup,
  });
  const port = server.port;
  const asker = (host: string, scheme: string, proof: () => Record<string, string> = () => ({})) => (method: string, route: string, sent: Sent = {}): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const payload = sent.raw !== undefined ? sent.raw : sent.body === undefined ? undefined : JSON.stringify(sent.body);
      const headers = {
        host,
        origin: `${scheme}://${host}`,
        ...proof(),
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
  return { home, key: session.key, here: asker(`127.0.0.1:${port}`, "http"), there: asker(HOST, "https", () => frontDoor.vouch()) };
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

  it("says which listed pages are papers already, and only those", async () => {
    const app = await started();
    const url = "https://marlo.example/";
    const first = (await app.here("POST", "/api/pages/list", { key: app.key, body: { url } })).json as PagesListAnswer;
    expect(first.pages.some((page) => page.onFile)).toBe(false);
    await app.here("POST", "/api/pages/take", { key: app.key, body: { list: first.list, urls: ["https://marlo.example/about"] } });
    const again = (await app.here("POST", "/api/pages/list", { key: app.key, body: { url } })).json as PagesListAnswer;
    expect(again.pages.map((page) => page.onFile ?? false)).toEqual([false, true]);
  });

  it("refuses another host in the sentence the window knows", async () => {
    const away = await started("own", answers(async () => new Response("", { status: 302, headers: { location: "https://robins-shop.example/" } })));
    const moved = await away.here("POST", "/api/pages/list", { key: away.key, body: { url: "https://marlo.example/" } });
    expect(moved.json.error.message).toBe(SERVER_OTHER_HOST);
  });

  it("refuses a page without text in the sentence the window knows", async () => {
    const empty = await started("own", answers(async (raw) =>
      new URL(raw).pathname === "/"
        ? new Response("<html><body><div id=app></div><script src=a.js></script></body></html>", { status: 200, headers: { "content-type": "text/html" } })
        : new Response("", { status: 404 }),
    ));
    const scripts = await empty.here("POST", "/api/pages/list", { key: empty.key, body: { url: "https://marlo.example/" } });
    expect(scripts.json.error.message).toBe(SERVER_SCRIPT_ONLY);
  });

  it("says forgotten in the sentence the window knows", () => {
    expect(new ForgottenError("document").message).toBe(SERVER_FORGOTTEN);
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

  it("allows only one list or take at a time (409 busy without fetching or touching page-list.json) and frees the slot after success, failure, and disconnect", async () => {
    let gate: Promise<void> | null = null;
    let release: (() => void) | null = null;
    let failNext = false;
    let hangOnSignal = false;
    let entered: (() => void) | null = null;
    let fetchCount = 0;

    const baseSite = fakeSite();
    const controllable: PageRequest = async (url, addresses, signal) => {
      fetchCount += 1;
      entered?.();
      entered = null;
      if (hangOnSignal) {
        await new Promise<never>((_, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
      }
      if (failNext) {
        throw new Error("network down");
      }
      if (gate) await gate;
      return baseSite(url, addresses, signal);
    };

    const app = await started("own", controllable);

    // First do a normal list so page-list.json exists with a known list id and content.
    const initial = await app.here("POST", "/api/pages/list", { key: app.key, body: { url: "https://marlo.example/" } });
    expect(initial.status).toBe(200);
    const listFilePath = path.join(app.home, PAGE_LIST_FILE);
    const beforeFile = fs.readFileSync(listFilePath, "utf8");
    const listId = initial.json.list as string;

    // 1. Pause a /api/pages/list in flight; concurrent list AND take both get 409 busy, start no fetch, and leave page-list.json untouched.
    gate = new Promise<void>((resolve) => { release = resolve; });
    const enteredList = new Promise<void>((resolve) => { entered = resolve; });
    const inFlightList = app.here("POST", "/api/pages/list", { key: app.key, body: { url: "https://marlo.example/" } });
    await enteredList;
    const countWhileBusy = fetchCount;

    const busyList = await app.here("POST", "/api/pages/list", { key: app.key, body: { url: "https://marlo.example/" } });
    expect(busyList.status).toBe(409);
    expect(busyList.json.error.code).toBe("busy");
    expect(busyList.json.error.message).toMatch(/\S/);

    const busyTake = await app.here("POST", "/api/pages/take", { key: app.key, body: { list: listId, urls: ["https://marlo.example/about"] } });
    expect(busyTake.status).toBe(409);
    expect(busyTake.json.error.code).toBe("busy");

    expect(fetchCount).toBe(countWhileBusy);
    expect(fs.readFileSync(listFilePath, "utf8")).toBe(beforeFile);

    // Release -> freed after success.
    gate = null;
    release!();
    const finishedList = await inFlightList;
    expect(finishedList.status).toBe(200);
    const freshListId = finishedList.json.list as string;

    // 2. Pause a /api/pages/take in flight; concurrent list AND take both get 409 busy without fetching.
    gate = new Promise<void>((resolve) => { release = resolve; });
    const enteredTake = new Promise<void>((resolve) => { entered = resolve; });
    const inFlightTake = app.here("POST", "/api/pages/take", { key: app.key, body: { list: freshListId, urls: ["https://marlo.example/about"] } });
    await enteredTake;
    const countDuringTake = fetchCount;

    expect((await app.here("POST", "/api/pages/list", { key: app.key, body: { url: "https://marlo.example/" } })).status).toBe(409);
    expect((await app.here("POST", "/api/pages/take", { key: app.key, body: { list: freshListId, urls: ["https://marlo.example/"] } })).status).toBe(409);
    expect(fetchCount).toBe(countDuringTake);

    gate = null;
    release!();
    expect((await inFlightTake).status).toBe(200);

    // 3. Freed after failure.
    failNext = true;
    const failedList = await app.here("POST", "/api/pages/list", { key: app.key, body: { url: "https://marlo.example/" } });
    expect(failedList.status).toBe(400);
    failNext = false;
    const afterFail = await app.here("POST", "/api/pages/list", { key: app.key, body: { url: "https://marlo.example/" } });
    expect(afterFail.status).toBe(200);

    // 4. Freed after a client disconnects mid-request.
    const savedBeforeDisconnect = fs.readFileSync(listFilePath, "utf8");
    hangOnSignal = true;
    const enteredHang = new Promise<void>((resolve) => { entered = resolve; });
    const payload = JSON.stringify({ url: "https://marlo.example/" });
    const port = server!.port;
    const clientReq = http.request({
      host: "127.0.0.1",
      port,
      method: "POST",
      path: "/api/pages/list",
      headers: {
        host: `127.0.0.1:${port}`,
        origin: `http://127.0.0.1:${port}`,
        authorization: `Bearer ${app.key}`,
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(payload)),
      },
      agent: false,
    });
    clientReq.on("error", () => {});
    clientReq.write(payload);
    clientReq.end();

    await enteredHang;
    clientReq.destroy();
    hangOnSignal = false;

    // Wait briefly for close/abort to propagate, confirm page-list.json was not changed by the dropped request, and verify the slot is free.
    let recovered: Reply | null = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      expect(fs.readFileSync(listFilePath, "utf8")).toBe(savedBeforeDisconnect);
      const reply = await app.here("POST", "/api/pages/list", { key: app.key, body: { url: "https://marlo.example/" } });
      if (reply.status === 200) {
        recovered = reply;
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(recovered?.status).toBe(200);
  });
});
