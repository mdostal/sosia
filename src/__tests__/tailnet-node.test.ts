import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { TailnetNode } from "../app/tailnet-node.ts";
import { isLeftOut } from "../backup.ts";
import { inspectTailscale, type TailscaleRunner } from "../app/tailscale.ts";
const dirs: string[] = [];
const nodes: TailnetNode[] = [];
afterEach(async () => { for (const node of nodes.splice(0)) await node.stop(); for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-node-test-")); dirs.push(directory);
  const commands: string[][] = []; let signedIn = false; let alive = false; let starts = 0;
  const runner: TailscaleRunner = async (args) => {
    commands.push(args);
    return { ok: true, stderr: "", stdout: JSON.stringify(args[1] === "status" ? signedIn ? { BackendState: "Running", Self: { DNSName: "sosia-2.tail.test." } } : { BackendState: "NeedsLogin", AuthURL: "https://login.tailscale.com/a/test" } : {}) };
  };
  const node = new TailnetNode({ directory, name: "sosia", runner, spawn: async (args) => { commands.push(args); starts++; alive = true; return { alive: () => alive, stop: async () => { alive = false; } }; } }); nodes.push(node);
  return { node, commands, login: () => { signedIn = true; }, starts: () => starts };
}
it("requires explicit start, isolates all commands, coalesces starts and keeps state on stop", async () => {
  const f = fixture();
  expect((await f.node.status()).state).toBe("stopped");
  expect((await f.node.runner(["status", "--json"])).ok).toBe(false);
  expect(f.commands).toHaveLength(0);
  await Promise.all([f.node.start(true), f.node.start(true)]);
  expect(f.starts()).toBe(1);
  expect(f.commands[0]).toContain("--tun=userspace-networking");
  expect(f.commands[0]).toContain(`--state=${path.join(f.node.directory, "tailscaled.state")}`);
  expect(f.commands.slice(1).every((args) => args[0] === `--socket=${f.node.socket}`)).toBe(true);
  expect((await f.node.status()).authUrl).toMatch(/^https:\/\/login.tailscale.com/);
  f.login();
  expect(await f.node.status()).toMatchObject({ state: "ready", hostname: "sosia-2.tail.test", renamed: true });
  const runtime = path.dirname(f.node.socket);
  fs.writeFileSync(path.join(f.node.directory, "tailscaled.state"), "private enrollment", { mode: 0o600 });
  await f.node.stop();
  expect(fs.existsSync(runtime)).toBe(false);
  expect(fs.readFileSync(path.join(f.node.directory, "tailscaled.state"), "utf8")).toBe("private enrollment");
  expect(isLeftOut("tailnet-node/tailscaled.state")).toBe(true);
  expect(isLeftOut("tailnet-node/cert/key.pem")).toBe(true);
});
it("restart without consent never initiates login and a missing binary is actionable", async () => {
  const f = fixture(); await f.node.start(false);
  expect(f.commands.some((args) => args.includes("up"))).toBe(false);
  await f.node.stop();
  const missing = new TailnetNode({ directory: f.node.directory, name: "sosia", spawn: async () => { throw Object.assign(new Error(), { code: "ENOENT" }); } }); nodes.push(missing);
  expect((await missing.start(true)).state).toBe("missing");
  expect(fs.existsSync(path.join(f.node.directory, "owner.lock"))).toBe(false);
});
it("refuses unreadable Serve state instead of overwriting it", async () => {
  const runner: TailscaleRunner = async (args) => ({ ok: true, stderr: "", stdout: args[0] === "status" ? JSON.stringify({ BackendState: "Running", Self: { DNSName: "sosia.tail.test" } }) : "not-json" });
  expect((await inspectTailscale(3456, { enabled: true, port: 3456, servePort: 443 }, runner)).state).toBe("stuck");
});
it("stops at once while it is still starting, and leaves no folder or lock behind", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-node-test-")); dirs.push(directory);
  let alive = false;
  const node = new TailnetNode({ directory, name: "sosia", runner: async () => ({ ok: false, stdout: "", stderr: "not yet" }), spawn: async () => { alive = true; return { alive: () => alive, stop: async () => { alive = false; } }; } }); nodes.push(node);
  const before = process.listenerCount("exit");
  const starting = node.start(false);
  await expect.poll(() => node.socket).not.toBe("");
  const runtime = path.dirname(node.socket);
  expect(process.listenerCount("exit")).toBe(before + 1);
  const from = Date.now();
  await node.stop();
  expect(Date.now() - from).toBeLessThan(400);
  await starting;
  expect(alive).toBe(false);
  expect(fs.existsSync(runtime)).toBe(false);
  expect(fs.existsSync(path.join(directory, "owner.lock"))).toBe(false);
  expect(process.listenerCount("exit")).toBe(before);
  expect((await node.status()).state).toBe("stopped");
});
it("a start during a stop waits for it, then starts once and keeps its lock", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-node-test-")); dirs.push(directory);
  let starts = 0; let letGo = (): void => {};
  const node = new TailnetNode({ directory, name: "sosia", runner: async () => ({ ok: true, stderr: "", stdout: JSON.stringify({ BackendState: "Running", Self: { DNSName: "sosia.tail.test." } }) }), spawn: async () => {
    starts++; let alive = true; const first = starts === 1;
    return { alive: () => alive, stop: async () => { if (first) await new Promise<void>((resolve) => { letGo = resolve; }); alive = false; } };
  } }); nodes.push(node);
  await node.start(false);
  const stopping = node.stop();
  const again = [node.start(false), node.start(false)];
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(starts).toBe(1);
  letGo();
  await stopping;
  for (const one of again) expect((await one).state).toBe("ready");
  expect(starts).toBe(2);
  expect(node.running).toBe(true);
  expect(fs.readFileSync(path.join(directory, "owner.lock"), "utf8")).toBe(String(process.pid));
  expect(fs.existsSync(path.dirname(node.socket))).toBe(true);
});
it("never asks for a sign-in once it is being stopped", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-node-test-")); dirs.push(directory);
  const asked: string[] = []; let alive = false; let stopping: Promise<void> | undefined;
  const node: TailnetNode = new TailnetNode({ directory, name: "sosia", runner: async (args) => {
    asked.push(args[1]!);
    // The stop comes while the last look before the sign-in is under way.
    if (asked.length === 2) stopping = node.stop();
    return { ok: true, stderr: "", stdout: JSON.stringify({ BackendState: "NeedsLogin" }) };
  }, spawn: async () => { alive = true; return { alive: () => alive, stop: async () => { alive = false; } }; } }); nodes.push(node);
  await node.start(true);
  await stopping;
  expect(asked).not.toContain("up");
  expect((await node.status()).state).toBe("stopped");
});
it("a look that answers after the stop does not call the stopped node ready", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-node-test-")); dirs.push(directory);
  let alive = false; let slow: Promise<void> | null = null;
  const ready = { ok: true, stderr: "", stdout: JSON.stringify({ BackendState: "Running", Self: { DNSName: "sosia.made-up.example.test." } }) };
  const node = new TailnetNode({ directory, name: "sosia", runner: async () => { await slow; return ready; }, spawn: async () => { alive = true; return { alive: () => alive, stop: async () => { alive = false; } }; } }); nodes.push(node);
  expect((await node.start(false)).state).toBe("ready");
  let answer!: () => void; slow = new Promise((resolve) => { answer = resolve; });
  const look = node.status();
  // The stop asks the node nothing, or asks and waits: either way the look answers last.
  const stopping = node.stop();
  await new Promise((resolve) => setTimeout(resolve, 20));
  answer();
  await Promise.all([look, stopping]);
  expect((await node.status()).state).toBe("stopped");
});
