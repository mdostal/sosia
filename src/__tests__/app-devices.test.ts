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
import { inspectTailscale, runTailscaleServe, type TailscaleRunner } from "../app/tailscale.ts";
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

function fakeTailscale(opts: {
  state?: "ready" | "missing" | "signed_out";
  hostname?: string;
  serveJson?: object;
  commands?: string[][];
} = {}): TailscaleRunner {
  const state = opts.state ?? "ready";
  const hostname = opts.hostname ?? `${HOST}.`;
  return async (args) => {
    opts.commands?.push(args);
    if (args[0] === "status") {
      if (state === "missing") return { ok: false, stdout: "", stderr: "not found", code: "ENOENT" };
      if (state === "signed_out") return { ok: true, stdout: JSON.stringify({ BackendState: "NeedsLogin" }), stderr: "", code: 0 };
      return { ok: true, stdout: JSON.stringify({ BackendState: "Running", Self: { DNSName: hostname } }), stderr: "", code: 0 };
    }
    if (args[0] === "serve" && args[1] === "status") {
      return { ok: true, stdout: JSON.stringify(opts.serveJson ?? {}), stderr: "", code: 0 };
    }
    if (args[0] === "serve") {
      return { ok: true, stdout: "", stderr: "", code: 0 };
    }
    return { ok: false, stdout: "", stderr: "unexpected", code: 1 };
  };
}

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
        agent: false, // Each request survives an intentional server restart on the same port.
        host: "127.0.0.1",
        port,
        method,
        path: pathname,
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

  it("reports missing or signed-out Tailscale in plain words, warns on Funnel, and picks a free port", async () => {
    const missing = await inspectTailscale(41234, null, fakeTailscale({ state: "missing" }));
    expect(missing.state).toBe("missing");

    const signedOut = await inspectTailscale(41234, null, fakeTailscale({ state: "signed_out" }));
    expect(signedOut.state).toBe("signed_out");

    // Port 443 taken by another program -> picks 8443; Funnel on 8443 triggers warning.
    const busyServe = await inspectTailscale(
      41234,
      null,
      fakeTailscale({
        serveJson: {
          Web: {
            [`${HOST}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:9999" } } },
          },
          AllowFunnel: {
            [`${HOST}:8443`]: true,
          },
        },
      }),
    );
    expect(busyServe.state).toBe("ready");
    if (busyServe.state === "ready") {
      expect(busyServe.servePort).toBe(8443);
      expect(busyServe.funnelOnPort).toBe(true);
    }
  });

  it("keeps the same loopback port, address, and paired devices after a restart", async () => {
    const home = tmpDir();
    const demo = tmpDir();
    makeOwnTwin(home, "Alex Example");
    const session1 = new Session();
    const server1 = await startServer({ home, demoHome: demo, session: session1, tailscale: fakeTailscale() });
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
    const server2 = await startServer({ home, demoHome: demo, session: session2, tailscale: fakeTailscale() });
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
    const { TailnetNode } = await import("../app/tailnet-node.ts");
    const { addDevice } = await import("../app/devices.ts");
    const home = tmpDir(); const demo = tmpDir(); makeOwnTwin(home, "Alex Example");
    const session = new Session(); const commands: string[][] = []; let authenticated = false; let starts = 0; let stops = 0;
    const nodeFor = () => {
      let alive = false;
      return new TailnetNode({ directory: path.join(home, "tailnet-node"), name: "sosia", spawn: async () => { starts++; alive = true; return { alive: () => alive, stop: async () => { alive = false; stops++; } }; }, runner: async (args) => {
        commands.push(args);
        const stdout = args[1] === "status" ? JSON.stringify(authenticated ? { BackendState: "Running", Self: { DNSName: "sosia-2.tail.test." } } : { BackendState: "NeedsLogin", AuthURL: "https://login.tailscale.com/a/test" }) : "{}";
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
    expect((await rawRequest(server.port, "POST", "/api/devices/node/start", key, { consent: true })).status).toBe(401);
    authenticated = false;
    const remoteView = await rawRequest(server.port, "GET", "/api/devices", key);
    expect((remoteView.json as { node: { authUrl?: string } }).node.authUrl).toBeUndefined();
    authenticated = true;
    await server.close(); servers.pop();
    server = await startServer({ home, demoHome: demo, session, tailscale: fakeTailscale(), tailnetNode: nodeFor() }); servers.push(server);
    expect(readDevices(home)).toMatchObject({ enabled: true, mode: "node", hostname: "sosia-2.tail.test", port: server.port });
    expect(commands.filter((args) => args.includes("up"))).toHaveLength(1);
    expect((await call("POST", "/api/devices/disable")).json).toMatchObject({ enabled: false, node: { state: "stopped" } });
    expect(stops).toBe(2);
    expect((await call("POST", "/api/devices/enable")).json).toMatchObject({ enabled: true, mode: "host" });
  });
});
