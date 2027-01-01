// "On my other devices" (PANT-4501, PANT-4811): Sosia reached through the tailnet name
// Vulcan's front door runs for it, the front door's proof, Funnel refusal, device pairing,
// revocation, backup exclusion, and the note for whoever used Sosia's own node before.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEVICES_FILE, OLD_NODE_DIR, PairingManager, PAIR_MAX_WRONG, PAIR_TTL_MS, readDevices } from "../app/devices.ts";
import { Session } from "../app/launch.ts";
import { readEntry, signProof } from "../app/local-names.ts";
import { startServer, TAILNET_COMMAND, type AppServer } from "../app/server.ts";
import { makeBackup, readBackupList } from "../backup.ts";
import { makeOwnTwin } from "../first-run.ts";
import { frontDoorStandIn, TAILNET_HOST as HOST, type FrontDoorStandIn } from "./front-door-stand-in.ts";

const tempDirs: string[] = [];
const servers: AppServer[] = [];
const doors: FrontDoorStandIn[] = [];

function tmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-devices-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (servers.length) await servers.pop()!.close();
  while (doors.length) await doors.pop()!.close();
  while (tempDirs.length) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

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

/**
 * Sosia on a made-up twin with a made-up front door, asked from this computer (`here`),
 * through the front door from the tailnet (`there`), and by anything else that reaches
 * its port with a tailnet name but no proof (`stranger`).
 */
async function started(opts: { home?: string; door?: FrontDoorStandIn } = {}) {
  const home = opts.home ?? tmpDir();
  if (!opts.home) makeOwnTwin(home, "Alex Example");
  const door = opts.door ?? frontDoorStandIn(path.join(tmpDir(), "names"));
  if (!opts.door) doors.push(door);
  const session = new Session();
  const server = await startServer({ home, demoHome: tmpDir(), session, ...door.options });
  servers.push(server);
  type Ask = (method: string, route: string, more?: { key?: string; body?: unknown; headers?: Record<string, string> }) => ReturnType<typeof rawRequest>;
  const asker = (host: string, scheme: string, proof: () => Record<string, string>, ownKey?: string): Ask => (method, route, more = {}) => {
    const key = more.key ?? ownKey;
    return rawRequest(server.port, method, route, { Host: host, Origin: `${scheme}://${host}`, ...proof(), ...(key ? { Authorization: `Bearer ${key}` } : {}), ...more.headers }, more.body);
  };
  return {
    home,
    door,
    session,
    server,
    here: asker(`127.0.0.1:${server.port}`, "http", () => ({}), session.key),
    there: asker(HOST, "https", () => door.vouch()),
    stranger: asker(HOST, "https", () => ({})),
  };
}

describe("PANT-4811: Sosia's tailnet name comes from Vulcan's front door", () => {
  it("is on the list as own-sign-in, and starts no tailnet connection of its own", async () => {
    const app = await started();
    expect(readEntry("sosia", { dir: app.door.dir })).toMatchObject({ name: "sosia", tailnet: "own-sign-in", url: `http://127.0.0.1:${app.server.port}` });
    expect(fs.existsSync(path.join(app.home, OLD_NODE_DIR))).toBe(false);
    expect(Object.keys(app.server)).not.toContain("tailnetUrl");
  });

  it("refuses a tailnet person the front door let in while they have no paired key", async () => {
    const app = await started();
    await app.here("POST", "/api/devices/enable");
    for (const [method, route] of [["GET", "/api/status"], ["GET", "/api/reading"], ["POST", "/api/devices/code"]] as const) {
      expect((await app.there(method, route)).status, `${method} ${route}`).toBe(401);
      // Not even with this start's own key, which belongs to the computer.
      expect((await app.there(method, route, { key: app.session.key })).status, `${method} ${route} start key`).toBe(401);
    }
  });

  it("answers a tailnet name only with a good proof for its own entry", async () => {
    const app = await started();
    await app.here("POST", "/api/devices/enable");
    const { code } = (await app.here("POST", "/api/devices/code")).json as { code: string };
    const { key } = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json as { key: string };
    expect((await app.there("GET", "/api/status", { key })).status).toBe(200);

    const id = readEntry("sosia", { dir: app.door.dir })!.id;
    const login = "owner@example.test";
    const sent = (proof: string, more: Record<string, string> = {}) =>
      app.stranger("GET", "/api/status", { key, headers: { "Tailscale-User-Login": login, "Tailscale-User-Name": "", "X-Local-Names-Proof": proof, ...more } });
    const now = Math.floor(Date.now() / 1000);
    // No proof, a made-up key, a stale one, one for another app's entry, one naming somebody else.
    expect((await app.stranger("GET", "/api/status", { key, headers: { "Tailscale-User-Login": login } })).status).toBe(403);
    expect((await sent(signProof("cd".repeat(32), { id, login }))).status).toBe(403);
    expect((await sent(signProof(app.door.key, { id, login }, now - 120))).status).toBe(403);
    expect((await sent(signProof(app.door.key, { id: "another-entry", login }))).status).toBe(403);
    expect((await sent(signProof(app.door.key, { id, login: "someone@example.test" }))).status).toBe(403);
    // A key file others may read is no key at all.
    fs.chmodSync(path.join(app.door.dir, ".tailnet-proof"), 0o644);
    expect((await app.there("GET", "/api/status", { key })).status).toBe(403);
  });

  it("does not let an unsigned identity header pose as this computer", async () => {
    const app = await started();
    // Sosia's own address with a Tailscale header and no proof is still this computer, and the header is gone.
    const reply = await app.here("GET", "/api/status", { headers: { "Tailscale-User-Login": "someone@example.test", Tailscale_User_Name: "Someone" } });
    expect(reply.status).toBe(200);
    // With the front door's proof, this computer's own address is not this computer any more.
    expect((await app.here("POST", "/api/devices/enable", { headers: app.door.vouch() })).status).toBe(403);
  });

  it("refuses the tailnet until the owner says yes, and again at once after they say no", async () => {
    const app = await started();
    expect((await app.there("POST", "/api/devices/pair", { body: { code: "0000-0000", name: "Phone" } })).status).toBe(403);
    await app.here("POST", "/api/devices/enable");
    const { code } = (await app.here("POST", "/api/devices/code")).json as { code: string };
    const { key } = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json as { key: string };
    expect((await app.there("GET", "/api/status", { key })).status).toBe(200);
    await app.here("POST", "/api/devices/disable");
    expect((await app.there("GET", "/api/status", { key })).status).toBe(403);
  });

  it("shows the front door's state, the command that turns the name on, and the address once it is ready", async () => {
    const app = await started();
    await app.here("POST", "/api/devices/enable");
    // No front door runs: nothing to show but the command.
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ enabled: true, address: null, tailnet: null, name: "sosia", command: TAILNET_COMMAND, old: null });
    await app.door.answer([{ name: "sosia", on: true, state: "ready", host: HOST }]);
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ address: `https://${HOST}`, tailnet: { state: "ready" } });
    expect((await app.here("GET", "/api/neighbours/mcp")).json).toMatchObject({ tailnet: `https://${HOST}/mcp` });
    await app.here("POST", "/api/devices/disable");
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ enabled: false, address: null });
  });

  it("tells whoever used Sosia's own node how to take it down, forgets it only when asked, and asks for a new yes", async () => {
    const home = tmpDir();
    makeOwnTwin(home, "Alex Example");
    fs.writeFileSync(path.join(home, DEVICES_FILE), JSON.stringify({ enabled: true, mode: "node", hostname: "sosia.example-tailnet.example.test", servePort: 443, devices: [] }));
    fs.mkdirSync(path.join(home, OLD_NODE_DIR, "certs"), { recursive: true });
    fs.writeFileSync(path.join(home, OLD_NODE_DIR, "tailscaled.state"), "made-up node identity");
    // Something the owner keeps elsewhere, linked in: forgetting the node never reaches it.
    const elsewhere = tmpDir();
    fs.writeFileSync(path.join(elsewhere, "keep.txt"), "kept");
    const app = await started({ home });
    // A yes given to the old node is not a yes to Vulcan's tailnet name.
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ enabled: false, old: { mode: "node", commandOff: null } });
    expect(fs.existsSync(path.join(home, OLD_NODE_DIR, "tailscaled.state"))).toBe(true);
    expect((await app.there("DELETE", "/api/devices/old")).status).toBe(403);
    expect((await app.here("DELETE", "/api/devices/old")).json).toMatchObject({ enabled: false, old: null });
    expect(fs.existsSync(path.join(home, OLD_NODE_DIR))).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(home, DEVICES_FILE), "utf8"))).not.toHaveProperty("mode");
    expect((await app.here("POST", "/api/devices/enable")).json).toMatchObject({ enabled: true });
    expect(readDevices(home).enabled).toBe(true);

    fs.symlinkSync(elsewhere, path.join(home, OLD_NODE_DIR));
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ old: { mode: "node" } });
    await app.here("DELETE", "/api/devices/old");
    expect(fs.existsSync(path.join(home, OLD_NODE_DIR))).toBe(false);
    expect(fs.readFileSync(path.join(elsewhere, "keep.txt"), "utf8")).toBe("kept");
  });

  it("gives whoever served Sosia with `tailscale serve` the command that takes it out", async () => {
    const home = tmpDir();
    makeOwnTwin(home, "Alex Example");
    fs.writeFileSync(path.join(home, DEVICES_FILE), JSON.stringify({ enabled: false, hostname: "example-box.example-tailnet.example.test", servePort: 8443, devices: [] }));
    const app = await started({ home });
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ old: { mode: "host", commandOff: "tailscale serve --https=8443 off" } });
    expect(readDevices(home).old).toMatchObject({ mode: "host", servePort: 8443 });
  });

  it("starts as before and says nothing about Tailscale when neither it nor a front door is there", async () => {
    const said: string[] = [];
    for (const method of ["log", "info", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation((...args) => void said.push(args.join(" ")));
    const app = await started();
    expect((await app.here("GET", "/api/status")).status).toBe(200);
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ tailnet: null, address: null });
    expect(said.filter((line) => /tailscale|tailnet/i.test(line))).toEqual([]);
  });
});

describe("PANT-4501: device pairing", () => {
  it("always refuses Tailscale Funnel requests, whatever the settings or the header say", async () => {
    const app = await started();
    await app.here("POST", "/api/devices/enable");
    for (const value of ["", "0", "false", "?1"]) {
      expect((await app.there("GET", "/", { headers: { "Tailscale-Funnel-Request": value } })).status).toBe(403);
      expect((await app.there("GET", "/api/status", { key: app.session.key, headers: { Tailscale_Funnel_Request: value } })).status).toBe(403);
      expect((await app.here("GET", "/api/status", { headers: { "Tailscale-Funnel-Request": value } })).status).toBe(403);
    }
  });

  it("pairs a device with a short code, stores only a hash, renames and revokes it at once, and excludes keys from backups", async () => {
    const app = await started();
    await app.here("POST", "/api/devices/enable");
    const codeRes = await app.here("POST", "/api/devices/code");
    expect(codeRes.status).toBe(200);
    const { code } = codeRes.json as { code: string };

    const pairRes = await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } });
    expect(pairRes.status).toBe(201);
    const { key: deviceKey, device } = pairRes.json as { key: string; device: { id: string; name: string } };
    expect(device.name).toBe("Phone");
    expect(fs.readFileSync(path.join(app.home, DEVICES_FILE), "utf8")).not.toContain(deviceKey);
    expect((await app.there("GET", "/api/status", { key: deviceKey })).status).toBe(200);

    // Backups leave out pairing keys and whatever an earlier Sosia's own node left.
    fs.mkdirSync(path.join(app.home, OLD_NODE_DIR, "certs"), { recursive: true });
    fs.writeFileSync(path.join(app.home, OLD_NODE_DIR, "tailscaled.state"), "made-up enrollment");
    const backupFile = path.join(tmpDir(), "test.sosia");
    await makeBackup({ home: app.home, to: backupFile });
    const files = readBackupList(backupFile);
    expect(files).not.toContain(DEVICES_FILE);
    expect(files.some((file) => file.startsWith(`${OLD_NODE_DIR}/`))).toBe(false);

    const renameRes = await app.here("PUT", `/api/devices/${device.id}`, { body: { name: "My Phone" } });
    expect((renameRes.json as { device: { name: string } }).device.name).toBe("My Phone");
    expect((await app.here("DELETE", `/api/devices/${device.id}`)).status).toBe(200);
    expect((await app.there("GET", "/api/status", { key: deviceKey })).status).toBe(401);
  });

  it("expires pairing codes after TTL and after too many wrong tries", () => {
    let now = 1_000_000;
    const pm = new PairingManager({ now: () => now });
    const { code } = pm.issue();
    for (let i = 0; i < PAIR_MAX_WRONG; i++) expect(pm.redeem("0000-0000")).toBe(false);
    expect(pm.redeem(code)).toBe(false);
    const second = pm.issue();
    now += PAIR_TTL_MS + 1;
    expect(pm.redeem(second.code)).toBe(false);
  });

  it("lets a paired device use the twin, and only this computer manage devices", async () => {
    const app = await started();
    await app.here("POST", "/api/devices/enable");
    const { code } = (await app.here("POST", "/api/devices/code")).json as { code: string };
    const { key, device } = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json as { key: string; device: { id: string } };
    expect((await app.there("GET", "/api/status", { key })).status).toBe(200);
    for (const [method, route] of [["GET", "/api/devices"], ["POST", "/api/devices/code"], ["POST", "/api/devices/enable"], ["POST", "/api/devices/disable"], ["DELETE", "/api/devices/old"], ["PUT", `/api/devices/${device.id}`], ["DELETE", `/api/devices/${device.id}`]] as const) {
      expect((await app.there(method, route, { key })).status, `${method} ${route}`).toBe(403);
      // Naming this computer in Host does not help: a device's key counts through the front door only.
      expect((await app.here(method, route, { key })).status, `${method} ${route} posing`).toBe(401);
    }
    expect((await app.there("POST", "/api/start", { body: { code: app.session.pageCode } })).status).toBe(403);
    expect((await app.there("GET", "/api/status", { key: app.session.key })).status).toBe(401);
    expect((await app.here("GET", "/api/devices")).json).toMatchObject({ devices: [{ name: "Phone", lastSeenAt: expect.stringMatching(/^\d{4}-/) }] });
  });

  it("keeps paired devices after a restart, on whatever port the new start has", async () => {
    const app = await started();
    await app.here("POST", "/api/devices/enable");
    const { code } = (await app.here("POST", "/api/devices/code")).json as { code: string };
    const { key } = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Tablet" } })).json as { key: string };
    await servers.pop()!.close();

    const again = await started({ home: app.home, door: app.door });
    expect(readDevices(app.home).devices.length).toBe(1);
    expect(readEntry("sosia", { dir: app.door.dir })!.url).toBe(`http://127.0.0.1:${again.server.port}`);
    expect((await again.there("GET", "/api/status", { key })).status).toBe(200);
  });
});
