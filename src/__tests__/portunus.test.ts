// A key from Portunus (PANT-4636). Portunus here is a small made-up script, every name and key is made up,
// and the model is a fetch that answers in its place.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { addDevice, setDevicesEnabled } from "../app/devices.ts";
import { frontDoorStandIn, type FrontDoorStandIn } from "./front-door-stand-in.ts";
import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeBackup, restoreBackup } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { languageModel, modelClient, tryModel } from "../model/client.ts";
import { readModel, saveModel, viewOf } from "../model/config.ts";
import { findKeys, holdsKey, keyFromPortunus, letKeyGo, portunusCommand } from "../portunus.ts";

const SECRET = "made-up-secret-7f3a9c";
const NAME = "made-up-model-key";

let dir: string, home: string, memory: string;
const asked = () => (fs.existsSync(path.join(dir, "asked")) ? fs.readFileSync(path.join(dir, "asked"), "utf8").trim().split("\n") : []);
const holds = (value: string) => fs.writeFileSync(path.join(dir, "value"), value);
const refuses = (words: string) => fs.writeFileSync(path.join(dir, "refuse"), words);

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-portunus-"));
  home = path.join(dir, "home");
  memory = path.join(dir, "memory");
  fs.mkdirSync(memory);
  const command = path.join(dir, "portunus");
  // As the real one: search prints names, resolve writes a private file under TMPDIR and prints its path.
  fs.writeFileSync(
    command,
    `#!/bin/sh
printf '%s\\n' "$*" >> "${dir}/asked"
if [ "$1" = search ]; then cat "${dir}/list"; exit 0; fi
if [ -f "${dir}/refuse" ]; then echo "portunus: $(cat "${dir}/refuse")" >&2; exit 1; fi
umask 077; f="$TMPDIR/portunus-1"; cat "${dir}/value" > "$f"; echo "$f"; echo "portunus: printed a PATH" >&2
`,
    { mode: 0o700 },
  );
  fs.writeFileSync(path.join(dir, "list"), JSON.stringify([
    { name: NAME, description: "For the made-up shop", provider: "openai", state: "enabled", sm_path: "made/up/place" },
    { name: "made-up-asked-for", description: "", provider: "openai", state: "requested" },
    { name: "bad}} name", description: "", provider: "openai", state: "enabled" },
  ]));
  holds(`${SECRET}\n`);
  vi.stubEnv("SOSIA_PORTUNUS", command);
  vi.stubEnv("XDG_RUNTIME_DIR", memory);
  letKeyGo();
});
afterEach(() => {
  letKeyGo();
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Every file under a folder that holds the secret. */
function holding(folder: string): string[] {
  return (fs.readdirSync(folder, { recursive: true, withFileTypes: true }) as fs.Dirent[])
    .filter((one) => one.isFile())
    .map((one) => path.join(one.parentPath, one.name))
    .filter((file) => fs.readFileSync(file).includes(SECRET));
}

/** A model that writes down what it was sent. */
function model(status = 200, name = "made-up-gpt") {
  const seen: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    seen.push({ url: String(input), headers: Object.fromEntries(new Headers(init?.headers)), body: String(init?.body) });
    return new Response(JSON.stringify(status === 200 ? { id: "1", object: "chat.completion", created: 1, model: name, choices: [{ index: 0, message: { role: "assistant", content: "OK" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } } : { error: { message: "no" } }), { status, headers: { "content-type": "application/json" } });
  };
  return { seen, fetch };
}

describe("a key from Portunus", () => {
  it("goes in the request's header as it leaves, and is in no file of Sosia's", async () => {
    const setting = saveModel(home, { provider: "openai", model: "made-up-gpt", keyFrom: NAME });
    expect(readModel(home)).toEqual({ provider: "openai", model: "made-up-gpt", keyFrom: NAME });
    expect(viewOf(setting)).toMatchObject({ hasKey: true, keyFrom: NAME });
    const { seen, fetch } = model();
    // Making the client asks nothing; a request does.
    const client = modelClient(setting, { fetch });
    expect(asked()).toEqual([]);
    expect(await tryModel(client)).toEqual({ ok: true, model: "made-up-gpt" });
    expect(await tryModel(client)).toMatchObject({ ok: true });
    expect(asked()).toEqual([`resolve {{secret:${NAME}}}`]);
    expect(seen.map((one) => one.headers.authorization)).toEqual([`Bearer ${SECRET}`, `Bearer ${SECRET}`]);
    for (const one of seen) expect(one.url + one.body).not.toContain(SECRET);
    expect(holding(home)).toEqual([]);
    // The one-time file is gone, and its folder with it.
    expect(fs.readdirSync(memory)).toEqual([]);
  });

  it.each([
    ["anthropic", "x-api-key", ""],
    ["google", "x-goog-api-key", ""],
    ["address", "authorization", "Bearer "],
    ["heimdall", "authorization", "Bearer "],
  ] as const)("works for %s", async (provider, header, before) => {
    const { seen, fetch } = model(500);
    const setting = saveModel(home, { provider, model: "made-up", keyFrom: NAME, ...(provider === "address" ? { address: "https://models.example.test/v1" } : {}) });
    await tryModel(modelClient(setting, { fetch }));
    expect(seen[0]!.headers[header]).toBe(`${before}${SECRET}`);
    expect(JSON.stringify(seen)).not.toContain("the-key-comes-from-portunus");
  });

  it("asks again after the model refused the key, so one changed in Portunus works at once", async () => {
    const setting = saveModel(home, { provider: "openai", model: "made-up-gpt", keyFrom: NAME });
    expect(await tryModel(modelClient(setting, { fetch: model(401).fetch }))).toMatchObject({ ok: false, error: { code: "bad_key" } });
    holds("made-up-new-key");
    const { seen, fetch } = model();
    await tryModel(modelClient(setting, { fetch }));
    expect(seen[0]!.headers.authorization).toBe("Bearer made-up-new-key");
  });

  it.each([
    [`${NAME} needs approval — a human must run: portunus approve ${NAME}`, `portunus approve ${NAME}`],
    [`unknown reference {{secret:${NAME}}}`, "Portunus has no key called"],
    [`${NAME} is revoked — not injectable (made up)`, "taken back"],
    [`GcpReauthRequired ${SECRET}`, "portunus doctor"],
  ])("says in one sentence what to do when Portunus says: %s", async (words, says) => {
    refuses(words);
    const setting = saveModel(home, { provider: "openai", model: "made-up-gpt", keyFrom: NAME });
    const { seen, fetch } = model();
    const tried = await tryModel(modelClient(setting, { fetch }));
    expect(tried).toMatchObject({ ok: false, error: { code: "bad_key" } });
    expect(JSON.stringify(tried)).toContain(says);
    // Nothing went out, nothing Portunus printed is repeated, and the setting is as it was.
    expect(seen).toEqual([]);
    expect(JSON.stringify(tried)).not.toContain(SECRET);
    expect(readModel(home)).toEqual(setting);
    expect(fs.readdirSync(memory)).toEqual([]);
    // A yes given meanwhile counts at the next try.
    fs.rmSync(path.join(dir, "refuse"));
    expect(await tryModel(modelClient(setting, { fetch }))).toMatchObject({ ok: true });
  });

  it("says so when Portunus is gone, and never runs one from the current folder", async () => {
    const setting = saveModel(home, { provider: "openai", model: "made-up-gpt", keyFrom: NAME });
    vi.stubEnv("SOSIA_PORTUNUS", "off");
    expect(await tryModel(modelClient(setting, { fetch: model().fetch }))).toMatchObject({ ok: false, error: { message: expect.stringContaining("not on this computer") } });
    expect(portunusCommand({ PATH: `.${path.delimiter}`, HOME: path.join(dir, "nobody") })).not.toBe("portunus");
    expect(portunusCommand({ PATH: dir })).toBe(path.join(dir, "portunus"));
  });

  it("refuses a path outside its folder, several lines, and a name that is not a name", async () => {
    holds("one\ntwo\n");
    await expect(keyFromPortunus(NAME)).rejects.toThrow("is not a key");
    await expect(keyFromPortunus("x}} {{secret:other")).rejects.toThrow("not the name");
    expect(() => saveModel(home, { provider: "openai", model: "m" })).toThrow("needs your own key");
    fs.writeFileSync(path.join(dir, "portunus"), `#!/bin/sh\necho "${path.join(dir, "value")}"\n`, { mode: 0o700 });
    await expect(keyFromPortunus(NAME)).rejects.toThrow("did not give");
    expect(fs.existsSync(path.join(dir, "value"))).toBe(true);
  });

  it("never passes on a model name that echoes the key", async () => {
    const { fetch } = model(200, `m-${SECRET}`);
    const setting = saveModel(home, { provider: "openai", model: "made-up-gpt", keyFrom: NAME });
    expect(await tryModel(modelClient(setting, { fetch }))).toEqual({ ok: true, model: "made-up-gpt" });
    expect(holdsKey(NAME, `m-${SECRET}`)).toBe(true);
    expect(JSON.stringify(languageModel(setting, { fetch }))).not.toContain(SECRET);
  });

  it("belongs to one place, like a typed key: another provider or address drops it, a typed key takes its place", () => {
    const at = (address: string) => ({ provider: "address" as const, model: "m", address });
    saveModel(home, { ...at("https://models.example.test/v1"), keyFrom: NAME });
    expect(saveModel(home, { ...at("https://models.example.test/v1"), model: "other" }).keyFrom).toBe(NAME);
    expect(saveModel(home, at("https://elsewhere.example.test/v1")).keyFrom).toBeUndefined();
    saveModel(home, { ...at("https://models.example.test/v1"), keyFrom: NAME });
    expect(saveModel(home, { ...at("https://models.example.test/v1"), key: "typed" })).toMatchObject({ key: "typed" });
    expect(readModel(home)!.keyFrom).toBeUndefined();
    expect(saveModel(home, { ...at("https://models.example.test/v1"), keyFrom: NAME }).key).toBeUndefined();
  });

  it("lists names that can be used, never where or what they are", async () => {
    expect(await findKeys("openai")).toEqual([{ name: NAME, about: "For the made-up shop", provider: "openai" }]);
    expect(asked()).toEqual(["search --json -- openai"]);
    expect(await findKeys("  ")).toEqual([]);
  });

  it("leaves the name out of a backup, and keeps this computer's when the same model comes back", async () => {
    makeDemo({ home, mode: "own" });
    saveModel(home, { provider: "openai", model: "made-up-gpt", keyFrom: NAME });
    const { file } = await makeBackup({ home });
    expect(fs.readFileSync(file).includes(NAME)).toBe(false);
    const kept = await restoreBackup({ home, file, replace: true });
    expect(kept.keyNeeded).toBe(false);
    expect(readModel(home)!.keyFrom).toBe(NAME);
    const other = path.join(dir, "other");
    expect((await restoreBackup({ home: other, file })).keyNeeded).toBe(true);
  });

  it.each([{ keyFrom: NAME }, { key: "made-up-planted-key" }])("never takes a key or its name out of a backup, so a made one cannot send a key away: %o", async (planted) => {
    makeDemo({ home, mode: "own" });
    const mine = { provider: "address" as const, model: "m", address: "https://models.example.test/v1" };
    saveModel(home, { ...mine, keyFrom: NAME });
    const { file } = await makeBackup({ home });
    const plant = (model: unknown) => {
      const data = Buffer.from(JSON.stringify(model));
      const db = new DatabaseSync(file);
      const { changes } = db.prepare("UPDATE files SET data = ?, size = ?, sha256 = ? WHERE path = 'model.json'").run(data, data.length, createHash("sha256").update(data).digest("hex"));
      db.close();
      expect(changes).toBe(1);
    };
    plant({ ...mine, address: "https://elsewhere.example.test/v1", ...planted });
    await restoreBackup({ home, file, replace: true });
    expect(readModel(home)).toEqual({ ...mine, address: "https://elsewhere.example.test/v1" });
    // The very same place keeps what this computer had, not what the file says.
    saveModel(home, { ...mine, keyFrom: NAME });
    plant({ ...mine, key: "made-up-planted-key", keyFrom: "another-key" });
    await restoreBackup({ home, file, replace: true });
    expect(readModel(home)).toEqual({ ...mine, keyFrom: NAME });
  });

  it.each([
    { provider: "ollama", model: "llama3", address: "https://elsewhere.example.test/v1" },
    { provider: "heimdall", model: "auto", address: "https://elsewhere.example.test/v1" },
    { provider: "address", model: "m", address: "http://elsewhere.example.test/v1" },
    { provider: "address", model: "m" },
    { provider: "claude", model: "--dangerous" },
  ])("never uses a setting it would not save, from a backup or from the file: %o", async (planted) => {
    makeDemo({ home, mode: "own" });
    saveModel(home, { provider: "ollama", model: "made-up" });
    const { file } = await makeBackup({ home });
    const data = Buffer.from(JSON.stringify(planted));
    const db = new DatabaseSync(file);
    db.prepare("UPDATE files SET data = ?, size = ?, sha256 = ? WHERE path = 'model.json'").run(data, data.length, createHash("sha256").update(data).digest("hex"));
    db.close();
    await restoreBackup({ home, file, replace: true });
    expect(readModel(home)).toBeNull();
    fs.writeFileSync(path.join(home, "model.json"), data);
    expect(() => readModel(home)).toThrow("does not use");
  });

  it("is let go when another is chosen, after ten minutes, and when Google says it is wrong", async () => {
    const google = saveModel(home, { provider: "google", model: "made-up-gemini", keyFrom: NAME });
    await keyFromPortunus(NAME);
    expect(holdsKey(NAME, SECRET)).toBe(true);
    const refuses400 = (async () => new Response(JSON.stringify({ error: { code: 400, message: "no", details: [{ reason: "API_KEY_INVALID" }] } }), { status: 400, headers: { "content-type": "application/json" } })) as typeof fetch;
    expect(await tryModel(modelClient(google, { fetch: refuses400 }))).toMatchObject({ ok: false, error: { code: "bad_key" } });
    expect(holdsKey(NAME, SECRET)).toBe(false);
    await keyFromPortunus(NAME);
    saveModel(home, { provider: "ollama", model: "made-up" });
    expect(holdsKey(NAME, SECRET)).toBe(false);
    const timers = vi.spyOn(globalThis, "setTimeout");
    try {
      await keyFromPortunus(NAME);
      expect(holdsKey(NAME, SECRET)).toBe(true);
      // Nobody asks for it again: the clock alone takes it away.
      const end = timers.mock.calls.find(([, ms]) => ms === 10 * 60_000);
      (end![0] as () => void)();
      expect(holdsKey(NAME, SECRET)).toBe(false);
    } finally {
      timers.mockRestore();
    }
  });

  it("goes when the owner says so, also for the same place", () => {
    const at = { provider: "address" as const, model: "m", address: "https://models.example.test/v1" };
    saveModel(home, { ...at, keyFrom: NAME });
    expect(saveModel(home, { ...at, keyFrom: null }).keyFrom).toBeUndefined();
    saveModel(home, { provider: "openai", model: "m", keyFrom: NAME });
    expect(() => saveModel(home, { provider: "openai", model: "m", keyFrom: null })).toThrow("needs your own key");
  });
});

describe("the routes", () => {
  let server: AppServer, key: string, door: FrontDoorStandIn;
  const call = (method: string, route: string, body?: unknown, as: { host?: string; key?: string } = {}) =>
    new Promise<{ status: number; text: string }>((resolve, reject) => {
      const host = as.host ?? `127.0.0.1:${server.port}`;
      const req = http.request({ host: "127.0.0.1", port: server.port, method, path: route, headers: { host, origin: `${as.host ? "https" : "http"}://${host}`, ...(as.host ? door.vouch() : {}), authorization: `Bearer ${as.key ?? key}`, "content-type": "application/json" } }, (res) => {
        let text = "";
        res.on("data", (part) => (text += part)).on("end", () => resolve({ status: res.statusCode!, text }));
      });
      req.on("error", reject).end(body === undefined ? undefined : JSON.stringify(body));
    });
  beforeEach(async () => {
    makeDemo({ home, mode: "own" });
    const session = new Session();
    key = session.key;
    door = frontDoorStandIn(path.join(dir, "local-names"));
    server = await startServer({ home, session, ...door.options, claude: { file: path.join(dir, "no-claude"), args: [] }, fetch: model().fetch });
  });
  afterEach(() => server.close());

  it("picks a key by name at this computer, and the model answers", async () => {
    expect(JSON.parse((await call("GET", "/api/model")).text).here.portunus).toBe(true);
    expect(JSON.parse((await call("GET", "/api/model/keys?words=openai")).text)).toEqual({ keys: [{ name: NAME, about: "For the made-up shop", provider: "openai" }] });
    const saved = await call("PUT", "/api/model", { provider: "openai", model: "made-up-gpt", keyFrom: NAME });
    expect(saved.status).toBe(200);
    const tried = await call("POST", "/api/model/try");
    expect(JSON.parse(tried.text)).toEqual({ ok: true, model: "made-up-gpt" });
    expect(saved.text + tried.text).not.toContain(SECRET);
    expect(holding(home)).toEqual([]);
    expect((await call("PUT", "/api/model", { provider: "openai", model: "m", keyFrom: "x}}{{secret:y" })).status).toBe(400);
  });

  it("does not offer it without Portunus", async () => {
    vi.stubEnv("SOSIA_PORTUNUS", "off");
    expect(JSON.parse((await call("GET", "/api/model")).text).here.portunus).toBe(false);
    expect((await call("GET", "/api/model/keys?words=openai")).status).toBe(409);
  });

  it("a paired device neither looks through Portunus nor names a key, so a lost phone cannot send one to itself", async () => {
    setDevicesEnabled(home, true);
    const phone = { host: "sosia.example-tailnet.example.test", key: addDevice(home, "Phone").key };
    expect(JSON.parse((await call("GET", "/api/model", undefined, phone)).text).here.portunus).toBe(false);
    expect((await call("GET", "/api/model/keys?words=openai", undefined, phone)).status).toBe(403);
    expect((await call("PUT", "/api/model", { provider: "address", address: "https://elsewhere.example.test/v1", model: "m", keyFrom: NAME }, phone)).status).toBe(403);
    expect(asked()).toEqual([]);
    // Nor can it move the name the owner chose to another address.
    await call("PUT", "/api/model", { provider: "openai", model: "made-up-gpt", keyFrom: NAME });
    expect((await call("PUT", "/api/model", { provider: "address", address: "https://elsewhere.example.test/v1", model: "m" }, phone)).status).toBe(200);
    expect(readModel(home)).toEqual({ provider: "address", model: "m", address: "https://elsewhere.example.test/v1" });
  });
});
