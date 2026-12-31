// "On my other devices" (PANT-4501): tailnet guard, Funnel refusal,
// device pairing, revocation, backup exclusion, stable port, and concurrent edits.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { DEVICES_FILE, PairingManager, PAIR_MAX_WRONG, PAIR_TTL_MS, readDevices } from "../app/devices.ts";
import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { TailnetNode } from "../app/tailnet-node.ts";
import { inspectTailscale, parseServeStatus, pickServePort, runTailscaleServe, type TailscaleRunner } from "../app/tailscale.ts";
import { makeBackup, readBackupList } from "../backup.ts";
import { makeOwnTwin } from "../first-run.ts";

const HOST = "example-box.example.test";

const tempDirs: string[] = [];
const servers: AppServer[] = [];

function tmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-devices-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (servers.length) await servers.pop()!.close();
  while (tempDirs.length) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

/** A made-up tailscale that keeps what `serve` was told, as the real one does. */
function fakeTailscale(opts: {
  state?: "ready" | "missing" | "signed_out";
  hostname?: string;
  /** What is served; the test may read and change it. */
  serve?: { Web?: Record<string, unknown>; TCP?: Record<string, unknown>; AllowFunnel?: Record<string, boolean>; Foreground?: Record<string, unknown> };
  /** What `serve status` prints instead. */
  statusSays?: { ok: boolean; stdout: string };
  offFails?: boolean;
  commands?: string[][];
} = {}): TailscaleRunner {
  const state = opts.state ?? "ready";
  const serve = opts.serve ?? {};
  const ok = (stdout = "") => ({ ok: true, stdout, stderr: "", code: 0 });
  const failed = { ok: false, stdout: "", stderr: "failed", code: 1 };
  return async (args) => {
    opts.commands?.push(args);
    if (args[0] === "status") {
      if (state === "missing") return { ...failed, code: "ENOENT" };
      if (state === "signed_out") return ok(JSON.stringify({ BackendState: "NeedsLogin" }));
      return ok(JSON.stringify({ BackendState: "Running", Self: { DNSName: opts.hostname ?? `${HOST}.` } }));
    }
    if (args[0] !== "serve") return failed;
    if (args[1] === "status") return opts.statusSays ? { ...opts.statusSays, stderr: "", code: opts.statusSays.ok ? 0 : 1 } : ok(JSON.stringify(serve));
    const port = /--https=(\d+)/.exec(args.join(" "))![1]!;
    if (args.at(-1) === "off") {
      if (opts.offFails) return failed;
      delete serve.Web?.[`${HOST}:${port}`];
      delete serve.TCP?.[port];
      return ok();
    }
    (serve.Web ??= {})[`${HOST}:${port}`] = { Handlers: { "/": { Proxy: args.at(-1) } } };
    (serve.TCP ??= {})[port] = { HTTPS: true };
    return ok();
  };
}

const OTHERS = { Handlers: { "/": { Proxy: "http://127.0.0.1:9999" } } };
const NONE = { enabled: false, port: null, servePort: null };

function rawRequest(
  port: number,
  method: string,
  pathname: string,
  headers: Record<string, string>,
  body?: unknown,
): Promise<{ status: number; json: unknown; text: string }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path: pathname,
        // No kept connection: a server started again on the same port knows nothing of the old one.
        agent: false,
        headers: {
          ...headers,
          ...(payload === undefined ? {} : { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(payload)) }),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json: unknown = null;
          try {
            json = JSON.parse(text);
          } catch {
            // not json
          }
          resolve({ status: res.statusCode ?? 0, json, text });
        });
      },
    );
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

/** Sosia on a made-up twin, asked from this computer (`here`) and through the tailnet (`there`). */
async function started(opts: { tailscale: TailscaleRunner; home?: string; tailnetNode?: TailnetNode }) {
  const home = opts.home ?? tmpDir();
  if (!opts.home) makeOwnTwin(home, "Alex Example");
  const session = new Session();
  const server = await startServer({ home, demoHome: tmpDir(), session, tailscale: opts.tailscale, ...(opts.tailnetNode ? { tailnetNode: opts.tailnetNode } : {}) });
  servers.push(server);
  const asker = (host: string, scheme: string, ownKey?: string) => (method: string, route: string, more: { key?: string; body?: unknown } = {}) => {
    const key = more.key ?? ownKey;
    return rawRequest(server.port, method, route, { Host: host, Origin: `${scheme}://${host}`, ...(key ? { Authorization: `Bearer ${key}` } : {}) }, more.body);
  };
  return { home, session, server, here: asker(`127.0.0.1:${server.port}`, "http", session.key), there: asker(HOST, "https") };
}

describe("PANT-4501: tailnet access and device pairing", () => {
  it("refuses tailnet hosts when off, and allows them when on", async () => {
    const home = tmpDir();
    const demo = tmpDir();
    makeOwnTwin(home, "Alex Example");
    const session = new Session();
    const commands: string[][] = [];
    const server = await startServer({ home, demoHome: demo, session, tailscale: fakeTailscale({ commands }) });
    servers.push(server);

    // Off by default: tailnet Host is refused.
    const offRes = await rawRequest(server.port, "GET", "/api/status", {
      Host: HOST,
      Authorization: `Bearer ${session.key}`,
    });
    expect(offRes.status).toBe(403);

    // Enable from local computer.
    const enableRes = await rawRequest(server.port, "POST", "/api/devices/enable", {
      Host: `127.0.0.1:${server.port}`,
      Origin: `http://127.0.0.1:${server.port}`,
      Authorization: `Bearer ${session.key}`,
    });
    expect(enableRes.status).toBe(200);
    expect((enableRes.json as { enabled: boolean; address: string }).enabled).toBe(true);
    expect((enableRes.json as { address: string }).address).toBe(`https://${HOST}`);
    expect(commands.some((c) => c[0] === "serve" && c.includes("--bg") && c.includes("--https=443"))).toBe(true);

    // Unpaired device on tailnet can load the window (GET /) but nothing of the twin.
    const pageRes = await rawRequest(server.port, "GET", "/", { Host: HOST });
    expect(pageRes.status).toBe(200);
    const apiRes = await rawRequest(server.port, "GET", "/api/status", { Host: HOST });
    expect(apiRes.status).toBe(401);

    // Wrong Host (rebound DNS) and wrong Origin (http instead of https) are refused.
    const rebound = await rawRequest(server.port, "GET", "/api/status", {
      Host: "evil.example.com",
      Authorization: `Bearer ${session.key}`,
    });
    expect(rebound.status).toBe(403);
    const httpOrigin = await rawRequest(server.port, "POST", "/api/devices/pair", {
      Host: HOST,
      Origin: `http://${HOST}`,
    }, { code: "AAAA-BBBB" });
    expect(httpOrigin.status).toBe(403);
  });

  it("always refuses Tailscale Funnel requests, whatever the settings say", async () => {
    const home = tmpDir();
    const demo = tmpDir();
    makeOwnTwin(home, "Alex Example");
    const session = new Session();
    const server = await startServer({ home, demoHome: demo, session, tailscale: fakeTailscale() });
    servers.push(server);

    await rawRequest(server.port, "POST", "/api/devices/enable", {
      Host: `127.0.0.1:${server.port}`,
      Origin: `http://127.0.0.1:${server.port}`,
      Authorization: `Bearer ${session.key}`,
    });

    const funnelGet = await rawRequest(server.port, "GET", "/api/status", {
      Host: HOST,
      "Tailscale-Funnel-Request": "?1",
      Authorization: `Bearer ${session.key}`,
    });
    expect(funnelGet.status).toBe(403);

    const funnelRoot = await rawRequest(server.port, "GET", "/", {
      Host: HOST,
      "Tailscale-Funnel-Request": "?1",
    });
    expect(funnelRoot.status).toBe(403);

    // runTailscaleServe never allows funnel commands.
    const blocked = await runTailscaleServe(["funnel", "443"], fakeTailscale());
    expect(blocked.ok).toBe(false);
  });

  it("pairs a device with a short code, stores only a hash, renames and revokes it at once, and excludes keys from backups", async () => {
    const home = tmpDir();
    const demo = tmpDir();
    makeOwnTwin(home, "Alex Example");
    const session = new Session();
    const server = await startServer({ home, demoHome: demo, session, tailscale: fakeTailscale() });
    servers.push(server);

    await rawRequest(server.port, "POST", "/api/devices/enable", {
      Host: `127.0.0.1:${server.port}`,
      Origin: `http://127.0.0.1:${server.port}`,
      Authorization: `Bearer ${session.key}`,
    });

    // Issue pairing code from local computer.
    const codeRes = await rawRequest(server.port, "POST", "/api/devices/code", {
      Host: `127.0.0.1:${server.port}`,
      Origin: `http://127.0.0.1:${server.port}`,
      Authorization: `Bearer ${session.key}`,
    });
    expect(codeRes.status).toBe(200);
    const { code } = codeRes.json as { code: string };

    // Pair from tailnet device over HTTPS Origin.
    const pairRes = await rawRequest(
      server.port,
      "POST",
      "/api/devices/pair",
      { Host: HOST, Origin: `https://${HOST}` },
      { code, name: "Phone" },
    );
    expect(pairRes.status).toBe(201);
    const { key: deviceKey, device } = pairRes.json as { key: string; device: { id: string; name: string } };
    expect(device.name).toBe("Phone");

    // Key is stored only as a hash in devices.json, never plaintext.
    const rawFile = fs.readFileSync(path.join(home, DEVICES_FILE), "utf8");
    expect(rawFile).not.toContain(deviceKey);

    // Paired device can read /api/status.
    const statusRes = await rawRequest(server.port, "GET", "/api/status", {
      Host: HOST,
      Authorization: `Bearer ${deviceKey}`,
    });
    expect(statusRes.status).toBe(200);

    // Backup excludes pairing keys and the entire private node credential tree.
    fs.mkdirSync(path.join(home, "tailnet-node", "certs"), { recursive: true });
    fs.writeFileSync(path.join(home, "tailnet-node", "tailscaled.state"), "secret enrollment");
    fs.writeFileSync(path.join(home, "tailnet-node", "certs", "key.pem"), "secret TLS key");
    const backupFile = path.join(tmpDir(), "test.sosia");
    await makeBackup({ home, to: backupFile });
    const files = readBackupList(backupFile);
    expect(files).not.toContain(DEVICES_FILE);
    expect(files.some((file) => file.startsWith("tailnet-node/"))).toBe(false);

    // Rename device.
    const renameRes = await rawRequest(
      server.port,
      "PUT",
      `/api/devices/${device.id}`,
      { Host: `127.0.0.1:${server.port}`, Origin: `http://127.0.0.1:${server.port}`, Authorization: `Bearer ${session.key}` },
      { name: "My Phone" },
    );
    expect(renameRes.status).toBe(200);
    expect((renameRes.json as { device: { name: string } }).device.name).toBe("My Phone");

    // Remove device -> access ends at once.
    const delRes = await rawRequest(server.port, "DELETE", `/api/devices/${device.id}`, {
      Host: `127.0.0.1:${server.port}`,
      Origin: `http://127.0.0.1:${server.port}`,
      Authorization: `Bearer ${session.key}`,
    });
    expect(delRes.status).toBe(200);

    const afterRemove = await rawRequest(server.port, "GET", "/api/status", {
      Host: HOST,
      Authorization: `Bearer ${deviceKey}`,
    });
    expect(afterRemove.status).toBe(401);
  });

  it("expires pairing codes after TTL and after too many wrong tries", () => {
    let now = 1_000_000;
    const pm = new PairingManager({ now: () => now });
    const { code } = pm.issue();

    // Wrong tries up to limit void the code.
    for (let i = 0; i < PAIR_MAX_WRONG; i++) {
      expect(pm.redeem("0000-0000")).toBe(false);
    }
    expect(pm.redeem(code)).toBe(false);

    // Expiry voids the code.
    const second = pm.issue();
    now += PAIR_TTL_MS + 1;
    expect(pm.redeem(second.code)).toBe(false);
  });

  it("reports missing or signed-out Tailscale in plain words, and picks a port nobody uses", async () => {
    const missing = await inspectTailscale(41234, NONE, fakeTailscale({ state: "missing" }));
    expect(missing.state).toBe("missing");

    const signedOut = await inspectTailscale(41234, NONE, fakeTailscale({ state: "signed_out" }));
    expect(signedOut.state).toBe("signed_out");

    // Port 443 is another program's and Funnel is on for 8443: neither is ever picked.
    const busy = await inspectTailscale(41234, NONE, fakeTailscale({ serve: { Web: { [`${HOST}:443`]: OTHERS }, AllowFunnel: { [`${HOST}:8443`]: true } } }));
    expect(busy).toMatchObject({ state: "ready", servePort: 8444, funnelOnPort: false, entry: "none", commandOff: null });
  });

  it("sees what another program serves in every place Tailscale lists it", () => {
    const found = parseServeStatus(JSON.stringify({ TCP: { 443: { HTTPS: true }, 8443: { TCPForward: "127.0.0.1:22" } }, Foreground: { abc: { Web: { [`${HOST}:8444`]: OTHERS } } }, Web: { [`${HOST}:443`]: { Handlers: { "/": { Path: "/srv" } } } } }))!;
    expect(pickServePort(found, null)).toBe(8445);
    expect(parseServeStatus("not json")).toBeNull();
    expect(pickServePort(parseServeStatus("{}")!, null)).toBe(443);
  });

  it("changes nothing when Tailscale does not say what it serves, or no address is left", async () => {
    for (const statusSays of [{ ok: false, stdout: "" }, { ok: true, stdout: "a surprise" }]) {
      const commands: string[][] = [];
      const app = await started({ tailscale: fakeTailscale({ statusSays, commands }) });
      const on = await app.here("POST", "/api/devices/enable");
      expect(on.status).toBe(400);
      expect(on.text).toMatch(/changes nothing/);
      expect(commands.some((c) => c.includes("--bg"))).toBe(false);
      expect(readDevices(app.home).enabled).toBe(false);
    }
    const Web = Object.fromEntries([443, ...Array.from({ length: 57 }, (_, i) => 8443 + i)].map((port) => [`${HOST}:${port}`, OTHERS]));
    expect(await inspectTailscale(41234, NONE, fakeTailscale({ serve: { Web } }))).toMatchObject({ state: "stuck" });
  });

  it("turning off takes away its own address only, and says when Tailscale kept it", async () => {
    // Another program took the address over since.
    const serve: { Web: Record<string, unknown> } = { Web: {} };
    const commands: string[][] = [];
    const app = await started({ tailscale: fakeTailscale({ serve, commands }) });
    expect((await app.here("POST", "/api/devices/enable")).status).toBe(200);
    serve.Web[`${HOST}:443`] = OTHERS;
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ enabled: true, address: null, problem: expect.stringMatching(/no longer leads/), commandOff: null });
    expect((await app.here("POST", "/api/devices/disable")).status).toBe(200);
    expect(serve.Web[`${HOST}:443`]).toBe(OTHERS);
    expect(commands.some((c) => c.at(-1) === "off")).toBe(false);

    const kept = await started({ tailscale: fakeTailscale({ offFails: true }) });
    await kept.here("POST", "/api/devices/enable");
    const off = await kept.here("POST", "/api/devices/disable");
    expect(off.status).toBe(502);
    expect(off.text).toMatch(/no longer answers your other devices/);
    expect(readDevices(kept.home).enabled).toBe(false);
    expect((await kept.there("GET", "/")).status).toBe(403);
  });

  it("moves away from an address somebody opened with Funnel, and takes the old one with it", async () => {
    const serve: { Web: Record<string, unknown>; AllowFunnel: Record<string, boolean> } = { Web: {}, AllowFunnel: {} };
    const app = await started({ tailscale: fakeTailscale({ serve }) });
    await app.here("POST", "/api/devices/enable");
    serve.AllowFunnel[`${HOST}:443`] = true;
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ address: null, problem: expect.stringMatching(/Funnel/) });
    expect((await app.here("POST", "/api/devices/enable")).json).toMatchObject({ address: `https://${HOST}:8443`, problem: null });
    expect(Object.keys(serve.Web)).toEqual([`${HOST}:8443`]);
  });

  it("says so and can be set up again when another program has its place on this computer", async () => {
    const serve: { Web: Record<string, unknown> } = { Web: {} };
    const tailscale = fakeTailscale({ serve });
    const first = await started({ tailscale });
    await first.here("POST", "/api/devices/enable");
    await first.server.close();
    servers.splice(servers.indexOf(first.server), 1);
    const squatter = http.createServer().listen(first.server.port, "127.0.0.1");
    await new Promise((resolve) => squatter.once("listening", resolve));
    try {
      const again = await started({ tailscale, home: first.home });
      expect(again.server.port).not.toBe(first.server.port);
      expect((await again.here("GET", "/api/devices")).json).toMatchObject({ enabled: true, address: null, problem: expect.stringMatching(/Another program had/) });
      expect((await again.here("POST", "/api/devices/enable")).json).toMatchObject({ address: `https://${HOST}`, problem: null });
      expect(serve.Web[`${HOST}:443`]).toEqual({ Handlers: { "/": { Proxy: `http://127.0.0.1:${again.server.port}` } } });
    } finally {
      await new Promise((resolve) => squatter.close(resolve));
    }
  });

  it("lets a paired device use the twin, and only this computer manage devices", async () => {
    const app = await started({ tailscale: fakeTailscale() });
    await app.here("POST", "/api/devices/enable");
    const { code } = (await app.here("POST", "/api/devices/code")).json as { code: string };
    const { key, device } = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json as { key: string; device: { id: string } };
    expect((await app.there("GET", "/api/status", { key })).status).toBe(200);
    for (const [method, route] of [["GET", "/api/devices"], ["POST", "/api/devices/code"], ["POST", "/api/devices/enable"], ["POST", "/api/devices/disable"], ["PUT", `/api/devices/${device.id}`], ["DELETE", `/api/devices/${device.id}`]] as const) {
      expect((await app.there(method, route, { key })).status, `${method} ${route}`).toBe(403);
      // Naming this computer in Host does not help: a device's key counts on the tailnet address only.
      expect((await app.here(method, route, { key })).status, `${method} ${route} posing`).toBe(401);
    }
    // The start code and this start's own key stay on this computer.
    expect((await app.there("POST", "/api/start", { body: { code: app.session.pageCode } })).status).toBe(403);
    expect((await app.there("GET", "/api/status", { key: app.session.key })).status).toBe(401);
    // The list says when the device was here last.
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ devices: [{ name: "Phone", lastSeenAt: expect.stringMatching(/^\d{4}-/) }] });
  });

  it("refuses a Funnel request whatever its header says", async () => {
    const app = await started({ tailscale: fakeTailscale() });
    await app.here("POST", "/api/devices/enable");
    for (const value of ["", "0", "false", "?1"]) expect((await rawRequest(app.server.port, "GET", "/", { Host: HOST, "Tailscale-Funnel-Request": value })).status).toBe(403);
  });

  it("keeps the same loopback port, address, and paired devices after a restart", async () => {
    const home = tmpDir();
    const demo = tmpDir();
    makeOwnTwin(home, "Alex Example");
    const session1 = new Session();
    const tailscale = fakeTailscale();
    const server1 = await startServer({ home, demoHome: demo, session: session1, tailscale });
    const firstPort = server1.port;

    await rawRequest(firstPort, "POST", "/api/devices/enable", {
      Host: `127.0.0.1:${firstPort}`,
      Origin: `http://127.0.0.1:${firstPort}`,
      Authorization: `Bearer ${session1.key}`,
    });
    const codeRes = await rawRequest(firstPort, "POST", "/api/devices/code", {
      Host: `127.0.0.1:${firstPort}`,
      Origin: `http://127.0.0.1:${firstPort}`,
      Authorization: `Bearer ${session1.key}`,
    });
    const { code } = codeRes.json as { code: string };
    const pairRes = await rawRequest(
      firstPort,
      "POST",
      "/api/devices/pair",
      { Host: HOST, Origin: `https://${HOST}` },
      { code, name: "Tablet" },
    );
    const { key: deviceKey } = pairRes.json as { key: string };
    await server1.close();

    // Restart server on the same home.
    const session2 = new Session();
    const server2 = await startServer({ home, demoHome: demo, session: session2, tailscale });
    servers.push(server2);
    expect(server2.port).toBe(firstPort);
    expect(server2.tailnetUrl).toBe(`https://${HOST}`);
    expect(readDevices(home).devices.length).toBe(1);

    const statusRes = await rawRequest(server2.port, "GET", "/api/status", {
      Host: HOST,
      Authorization: `Bearer ${deviceKey}`,
    });
    expect(statusRes.status).toBe(200);
  });
});

describe("PANT-4544 private app node API", () => {
  it("requires consent, signs in once, exposes actual DNS and restarts the saved private node", async () => {
    const { addDevice } = await import("../app/devices.ts");
    const home = tmpDir(); const demo = tmpDir(); makeOwnTwin(home, "Alex Example");
    const session = new Session(); const commands: string[][] = []; let authenticated = false; let starts = 0; let stops = 0; let serve = {};
    const nodeFor = () => {
      let alive = false;
      return new TailnetNode({ directory: path.join(home, "tailnet-node"), name: "sosia", spawn: async () => { starts++; alive = true; return { alive: () => alive, stop: async () => { alive = false; stops++; } }; }, runner: async (args) => {
        commands.push(args);
        if (args.includes("--bg")) serve = { Web: { "sosia-2.tail.test:443": { Handlers: { "/": { Proxy: args.at(-1) } } } } };
        if (args.at(-1) === "off") serve = {};
        const stdout = args[1] === "status" ? JSON.stringify(authenticated ? { BackendState: "Running", Self: { DNSName: "sosia-2.tail.test." } } : { BackendState: "NeedsLogin", AuthURL: "https://login.tailscale.com/a/test" }) : JSON.stringify(serve);
        return { ok: true, stdout, stderr: "" };
      } });
    };
    let server = await startServer({ home, demoHome: demo, session, tailscale: fakeTailscale(), tailnetNode: nodeFor() }); servers.push(server);
    const call = (method: string, route: string, body?: unknown) => rawRequest(server.port, method, route, { Host: `127.0.0.1:${server.port}`, Origin: `http://127.0.0.1:${server.port}`, Authorization: `Bearer ${session.key}`, Connection: "close" }, body);
    await call("GET", "/api/devices"); expect(starts).toBe(0);
    expect((await call("POST", "/api/devices/node/start", {})).status).toBe(400); expect(starts).toBe(0);
    const pending = await call("POST", "/api/devices/node/start", { consent: true });
    expect(pending.status).toBe(200); expect(pending.json).toMatchObject({ node: { state: "signed_out", authUrl: "https://login.tailscale.com/a/test" } });
    expect((await call("POST", "/api/devices/node/enable")).status).toBe(409);
    authenticated = true;
    expect((await call("POST", "/api/devices/node/enable")).json).toMatchObject({ enabled: true, mode: "node", address: "https://sosia-2.tail.test", node: { renamed: true } });
    expect((await call("POST", "/api/devices/enable")).status).toBe(409);
    const device = addDevice(home, "Phone");
    const key = { Host: "sosia-2.tail.test", Origin: "https://sosia-2.tail.test", Authorization: `Bearer ${device.key}`, Connection: "close" };
    expect((await rawRequest(server.port, "GET", "/api/status", key)).status).toBe(200);
    expect((await rawRequest(server.port, "GET", "/api/status", { ...key, Origin: "http://sosia-2.tail.test" })).status).toBe(403);
    expect((await rawRequest(server.port, "GET", "/api/status", { ...key, "Tailscale-Funnel-Request": "1" })).status).toBe(403);
    expect((await rawRequest(server.port, "POST", "/api/devices/node/start", key, { consent: true })).status).toBe(403);
    // A paired device never sees the sign-in link: it gets nothing of this page.
    expect((await rawRequest(server.port, "GET", "/api/devices", key)).status).toBe(403);
    await server.close(); servers.pop();
    server = await startServer({ home, demoHome: demo, session, tailscale: fakeTailscale(), tailnetNode: nodeFor() }); servers.push(server);
    expect(readDevices(home)).toMatchObject({ enabled: true, mode: "node", hostname: "sosia-2.tail.test", port: server.port });
    expect(commands.filter((args) => args.includes("up"))).toHaveLength(1);
    expect((await call("POST", "/api/devices/disable")).json).toMatchObject({ enabled: false, node: { state: "stopped" } });
    expect(stops).toBe(2);
    expect((await call("POST", "/api/devices/enable")).json).toMatchObject({ enabled: true, mode: "host" });
  });

  it("stays on while Tailscale is slow at a start, says so, and is back without anybody doing anything", async () => {
    const { setTailnetConfig } = await import("../app/devices.ts");
    const home = tmpDir(); makeOwnTwin(home, "Alex Example");
    setTailnetConfig(home, { enabled: true, mode: "node", port: null, servePort: 443, hostname: "sosia.tail.test" });
    let backend = "Starting"; let alive = false; let starts = 0; const commands: string[][] = []; const serve: { Web?: unknown } = {};
    const tailnetNode = () => new TailnetNode({ directory: path.join(home, "tailnet-node"), name: "sosia", spawn: async () => { starts++; alive = true; return { alive: () => alive, stop: async () => { alive = false; } }; }, runner: async (args) => {
      commands.push(args);
      if (args.includes("--bg")) serve.Web = { "sosia.tail.test:443": { Handlers: { "/": { Proxy: args.at(-1) } } } };
      const stdout = args[1] === "status" ? JSON.stringify({ BackendState: backend, Self: { DNSName: "sosia.tail.test." } }) : JSON.stringify(serve);
      return { ok: true, stdout, stderr: "" };
    } });
    const app = await started({ home, tailscale: fakeTailscale(), tailnetNode: tailnetNode() });
    await expect.poll(() => alive).toBe(true);
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ enabled: true, address: null, node: { state: "starting" }, problem: expect.stringMatching(/not up/) });
    backend = "Running";
    await expect.poll(async () => (await app.here("GET", "/api/devices")).json, { timeout: 5000 }).toMatchObject({ enabled: true, address: "https://sosia.tail.test", problem: null });
    expect(commands.some((args) => args.includes("up"))).toBe(false);
    await app.server.close();
    servers.splice(servers.indexOf(app.server), 1);

    // The trial start of an update must not push the running node off.
    const before = starts;
    process.env.SOSIA_UPDATE_PROBE = "1";
    try {
      await started({ home, tailscale: fakeTailscale(), tailnetNode: tailnetNode() });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(starts).toBe(before);
    } finally {
      delete process.env.SOSIA_UPDATE_PROBE;
    }
  });

  it("takes its own node's address back after another port had it, but never one that Funnel opened", async () => {
    for (const funnel of [false, true]) {
      const home = tmpDir(); makeOwnTwin(home, "Alex Example");
      let alive = false; const commands: string[][] = [];
      const old = { Web: { "sosia.tail.test:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:1" } } } } };
      let serve: object = funnel ? { ...old, AllowFunnel: { "sosia.tail.test:443": true } } : old;
      const tailnetNode = new TailnetNode({ directory: path.join(home, "tailnet-node"), name: "sosia", spawn: async () => { alive = true; return { alive: () => alive, stop: async () => { alive = false; } }; }, runner: async (args) => {
        commands.push(args);
        if (args.includes("--bg")) serve = { Web: { "sosia.tail.test:443": { Handlers: { "/": { Proxy: args.at(-1) } } } } };
        if (args.at(-1) === "off") serve = {};
        return { ok: true, stderr: "", stdout: args[1] === "status" ? JSON.stringify({ BackendState: "Running", Self: { DNSName: "sosia.tail.test." } }) : JSON.stringify(serve) };
      } });
      const app = await started({ home, tailscale: fakeTailscale(), tailnetNode });
      await app.here("POST", "/api/devices/node/start", { body: { consent: true } });
      const answer = await app.here("POST", "/api/devices/node/enable");
      expect(answer.status).toBe(funnel ? 502 : 200);
      expect(commands.some((args) => args.at(-1) === "off")).toBe(!funnel);
      if (!funnel) expect(answer.json).toMatchObject({ enabled: true, address: "https://sosia.tail.test" });
    }
  });

  it("does not keep asking a node whose sign-in ran out, and still closes at once", async () => {
    const { setTailnetConfig } = await import("../app/devices.ts");
    const home = tmpDir(); makeOwnTwin(home, "Alex Example");
    setTailnetConfig(home, { enabled: true, mode: "node", port: null, servePort: 443, hostname: "sosia.tail.test" });
    let alive = false; let asked = 0;
    const tailnetNode = new TailnetNode({ directory: path.join(home, "tailnet-node"), name: "sosia", spawn: async () => { alive = true; return { alive: () => alive, stop: async () => { alive = false; } }; }, runner: async () => { asked++; return { ok: true, stderr: "", stdout: JSON.stringify({ BackendState: "NeedsLogin" }) }; } });
    const app = await started({ home, tailscale: fakeTailscale(), tailnetNode });
    await expect.poll(() => asked).toBeGreaterThan(1);
    const seen = asked;
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(asked - seen).toBeLessThanOrEqual(1);
    const from = Date.now();
    await app.server.close();
    servers.splice(servers.indexOf(app.server), 1);
    expect(Date.now() - from).toBeLessThan(400);
  });
});
