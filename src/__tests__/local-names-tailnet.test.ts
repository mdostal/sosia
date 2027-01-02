// The app's half of Vulcan's tailnet names (PANT-4811; Vulcan's docs/local-names.md,
// section 9): the front door's proof, the headers nobody else may set, and what the
// front door says over its private socket. All people and names here are made up.
import fs from "node:fs";
import type http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { fromTailnet, proofKey, proofOk, register, signProof, tailnetView } from "../app/local-names.ts";

const KEY = "ab".repeat(32);
const WHO = { id: "made-up-entry", login: "owner@example.test", name: "Made-up Ówner" };
const AT = 1767225600;

let dir: string;
const sockets: net.Server[] = [];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-tn-"));
});
afterEach(async () => {
  for (const s of sockets.splice(0)) await new Promise((resolve) => s.close(resolve));
  fs.rmSync(dir, { recursive: true, force: true });
});

const writeKey = (mode = 0o600) => fs.writeFileSync(path.join(dir, ".tailnet-proof"), `${KEY}\n`, { mode });

/** A request as Node hands it to a handler, with the same headers in both shapes. */
function request(headers: Record<string, string>): http.IncomingMessage {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { headers: lower, rawHeaders: Object.entries(headers).flat() } as unknown as http.IncomingMessage;
}

describe("the front door's proof", () => {
  it("is signed exactly as Vulcan signs it", () => {
    // Made with Vulcan's own signProof (lib/local-names/tailnet-settings.mjs) from the same made-up inputs.
    expect(signProof(KEY, WHO, AT)).toBe("v1.1767225600.d69c6a2aee5255cdd8e5fabf477de90e528b7ee2f62a70327abb014da412cc05");
  });

  it("holds for 60 seconds either way, for this entry, person and key only", () => {
    const proof = signProof(KEY, WHO, AT);
    expect(proofOk(KEY, proof, WHO, AT * 1000)).toBe(true);
    expect(proofOk(KEY, proof, WHO, (AT + 60) * 1000)).toBe(true);
    expect(proofOk(KEY, proof, WHO, (AT + 61) * 1000)).toBe(false);
    expect(proofOk(KEY, proof, WHO, (AT - 61) * 1000)).toBe(false);
    expect(proofOk(KEY, proof, { ...WHO, id: "another-entry" }, AT * 1000)).toBe(false);
    expect(proofOk(KEY, proof, { ...WHO, login: "someone@example.test" }, AT * 1000)).toBe(false);
    expect(proofOk(KEY, proof, { ...WHO, name: "Someone" }, AT * 1000)).toBe(false);
    expect(proofOk("cd".repeat(32), proof, WHO, AT * 1000)).toBe(false);
    expect(proofOk(null, proof, WHO, AT * 1000)).toBe(false);
    for (const bad of ["", "v1.x.y", `v2.${AT}.${"0".repeat(64)}`, `${proof}0`, proof.toUpperCase()]) expect(proofOk(KEY, bad, WHO, AT * 1000)).toBe(false);
  });

  it("trusts a key file only when it is this user's own plain file, closed to others", () => {
    expect(proofKey(dir)).toBeNull();
    writeKey(0o644);
    expect(proofKey(dir)).toBeNull();
    fs.chmodSync(path.join(dir, ".tailnet-proof"), 0o600);
    expect(proofKey(dir)).toBe(KEY);
    const elsewhere = path.join(dir, "elsewhere");
    fs.renameSync(path.join(dir, ".tailnet-proof"), elsewhere);
    fs.symlinkSync(elsewhere, path.join(dir, ".tailnet-proof"));
    expect(proofKey(dir)).toBeNull();
    fs.rmSync(path.join(dir, ".tailnet-proof"));
    fs.writeFileSync(path.join(dir, ".tailnet-proof"), "not a key\n", { mode: 0o600 });
    expect(proofKey(dir)).toBeNull();
  });
});

describe("a request from the tailnet", () => {
  const opts = () => ({ dir, tailnet: "own-sign-in" as const, id: WHO.id });
  const signed = (more: Record<string, string> = {}) => ({
    "Tailscale-User-Login": WHO.login,
    "Tailscale-User-Name": WHO.name,
    "X-Local-Names-Proof": signProof(KEY, WHO),
    ...more,
  });

  it("is the person the front door vouched for, and the proof is gone afterwards", () => {
    writeKey();
    const req = request(signed({ "Tailscale-Funnel-Request": "?1", "X-Local-Names-Other": "x" }));
    expect(fromTailnet(req, opts())).toEqual({ login: WHO.login, name: WHO.name });
    expect(Object.keys(req.headers).sort()).toEqual(["tailscale-user-login", "tailscale-user-name"]);
    expect(req.rawHeaders).toEqual(["Tailscale-User-Login", WHO.login, "Tailscale-User-Name", WHO.name]);
  });

  it("is nobody, with every identity header gone, when the proof does not hold or Sosia did not opt in", () => {
    writeKey();
    const cases: Array<[Record<string, string>, ReturnType<typeof opts> | { dir: string; tailnet: null; id: string }]> = [
      [{ "Tailscale-User-Login": WHO.login, Tailscale_User_Name: WHO.name, x_local_names_proof: "v1.0.0" }, opts()],
      [signed({ "X-Local-Names-Proof": signProof(KEY, WHO, Math.floor(Date.now() / 1000) - 120) }), opts()],
      [signed(), { dir, tailnet: null, id: WHO.id }],
      [signed(), { ...opts(), id: "another-entry" }],
    ];
    for (const [headers, o] of cases) {
      const req = request({ host: "sosia.example-tailnet.example.test", ...headers });
      expect(fromTailnet(req, o)).toBeNull();
      expect(Object.keys(req.headers)).toEqual(["host"]);
      expect(req.rawHeaders).toEqual(["host", "sosia.example-tailnet.example.test"]);
    }
  });

  it("is nobody when the front door's key is gone", () => {
    const req = request(signed());
    expect(fromTailnet(req, opts())).toBeNull();
  });
});

describe("what the front door says about the tailnet name", () => {
  async function frontDoor(reply: string) {
    const server = net.createServer((c) => c.once("data", (asked) => c.end(String(asked) === "tailnet" ? reply : "")));
    sockets.push(server);
    await new Promise<void>((resolve) => server.listen(path.join(dir, ".fd"), () => resolve()));
  }

  it("is the app's own state and host", async () => {
    await frontDoor(JSON.stringify({ tailnet: { apps: [{ name: "other", state: "ready", host: "other.example.test" }, { name: "sosia", state: "ready", host: "Sosia.Example-Tailnet.Example.Test." }] } }));
    expect(await tailnetView("sosia", { dir })).toEqual({ state: "ready", host: "sosia.example-tailnet.example.test", message: null });
  });

  it("drops a host that is not a host name", async () => {
    await frontDoor(JSON.stringify({ tailnet: { apps: [{ name: "sosia", state: "ready", host: "evil.example.test/#x" }] } }));
    expect(await tailnetView("sosia", { dir })).toMatchObject({ host: null });
  });

  it("is nothing when no front door runs, it is too old, or it says something else", async () => {
    expect(await tailnetView("sosia", { dir })).toBeNull();
    await frontDoor(JSON.stringify({ pid: 1 }));
    expect(await tailnetView("sosia", { dir })).toBeNull();
    expect(await tailnetView("missing", { dir })).toBeNull();
  });

  it("is nothing when the answer is not JSON", async () => {
    await frontDoor("not json");
    expect(await tailnetView("sosia", { dir })).toBeNull();
  });
});

it("writes only a tailnet mode Vulcan knows", async () => {
  await expect(register("sosia", { url: "http://127.0.0.1:1", tailnet: "everyone" as never }, { dir })).rejects.toThrow("tailnet must be one of");
  expect(fs.existsSync(path.join(dir, "sosia.json"))).toBe(false);
  expect(await register("sosia", { url: "http://127.0.0.1:1", tailnet: "own-sign-in" }, { dir })).toMatchObject({ tailnet: "own-sign-in" });
});
