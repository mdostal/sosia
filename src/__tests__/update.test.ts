// Every release here is made up, signed with a key made for the test.
import { execFileSync } from "node:child_process";
import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { createPrivateKey, createPublicKey } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { assertReleasePackages, checkFile, describeCommits, fileEntry, installRelease, look, newUpdateKey, packageFile, PRODUCT, SCHEMA, setUpdates, signManifest, updatesOn, UpdateError, type Get, type Manifest } from "../app/update.ts";

const keys = newUpdateKey();
const privateKey = createPrivateKey(keys.privatePem);
const key = createPublicKey(keys.publicPem);
const stranger = createPrivateKey(newUpdateKey().privatePem);
const ADDRESS = "https://releases.example/sosia/";
const PACKAGE = Buffer.from("the program, packed");

const manifest = (over: Partial<Manifest> = {}): Manifest => ({
  schema: SCHEMA,
  product: PRODUCT,
  version: "0.2.0",
  kind: "easy",
  commit: "0".repeat(40),
  summary: "Faster search.",
  changes: ["Search answers faster."],
  breaks: [],
  min_from: "0.1.0",
  data_reversible: true,
  checks: { gate: "passed", steps: ["verify"] },
  breaking_versions: [],
  files: [fileEntry("sosia-0.2.0.tgz", PACKAGE)],
  ...over,
});

/** A release page that records every request made to it. */
function page(files: Record<string, string | Buffer>) {
  const requests: unknown[][] = [];
  const get: Get = async (...args: unknown[]) => {
    requests.push(args);
    const body = files[String(args[0]).slice(ADDRESS.length)];
    return { ok: body !== undefined, status: body === undefined ? 404 : 200, arrayBuffer: async () => new Uint8Array(Buffer.from(body ?? "")).buffer };
  };
  return { get, requests };
}

const published = (m: Manifest, by = privateKey) => {
  const { bytes, signature } = signManifest(m, by);
  return { "release.json": bytes, "release.json.sig": signature };
};

const lookAt = (files: Record<string, string | Buffer>, installed = "0.1.0") => look({ installed, on: true, key, get: page(files).get, address: ADDRESS });

const refusal = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof UpdateError) return error.code;
    throw error;
  }
  return "accepted";
};

describe("looking for a release", () => {
  it("shows the version, easy or breaking, and what changes", async () => {
    expect(await lookAt(published(manifest()))).toMatchObject({ looked: true, upToDate: false, offer: { version: "0.2.0", kind: "easy", summary: "Faster search.", changes: ["Search answers faster."], breaks: [] } });
    const breaking = manifest({ kind: "breaking", breaks: [{ area: "behaviour", what: "feat!: new twin format", plain: "Older versions cannot open the twin afterwards." }], breaking_versions: ["0.2.0"] });
    expect(await lookAt(published(breaking))).toMatchObject({ offer: { kind: "breaking", breaks: [{ plain: "Older versions cannot open the twin afterwards." }] } });
  });

  it("calls an update breaking when a breaking release in between is skipped", async () => {
    const easyNow = manifest({ version: "0.4.0", breaking_versions: ["0.3.0"] });
    expect(await lookAt(published(easyNow), "0.2.0")).toMatchObject({ offer: { kind: "breaking" } });
    expect(await lookAt(published(easyNow), "0.3.0")).toMatchObject({ offer: { kind: "easy" } });
  });

  it("says when this is the newest", async () => {
    expect(await lookAt(published(manifest()), "0.2.0")).toEqual({ looked: true, upToDate: true, version: "0.2.0" });
  });

  it("refuses a manifest changed after signing", async () => {
    const files = published(manifest());
    const changed = Buffer.from(files["release.json"].toString().replace("Faster search.", "Free upgrade."));
    expect(await refusal(lookAt({ ...files, "release.json": changed }))).toBe("bad_signature");
  });

  it("refuses a release signed with somebody else's key, or not signed at all", async () => {
    expect(await refusal(lookAt(published(manifest(), stranger)))).toBe("bad_signature");
    expect(await refusal(lookAt({ ...published(manifest()), "release.json.sig": "" }))).toBe("bad_signature");
  });

  it("refuses an older release offered as new", async () => {
    expect(await refusal(lookAt(published(manifest({ version: "0.1.4" })), "0.2.0"))).toBe("older");
  });

  it("refuses a release for another program, one that failed its checks, or one with no kind", async () => {
    expect(await refusal(lookAt(published(manifest({ product: "someone/else" as typeof PRODUCT }))))).toBe("other_product");
    expect(await refusal(lookAt(published(manifest({ checks: { gate: "failed" as "passed", steps: [] } }))))).toBe("not_checked");
    expect(await refusal(lookAt(published(manifest({ kind: "maybe" as "easy" }))))).toBe("bad_manifest");
    expect(await refusal(lookAt(published(manifest({ kind: "breaking", breaks: [] }))))).toBe("bad_manifest");
  });

  it("sends an install that is too old to the release in between", async () => {
    expect(await refusal(lookAt(published(manifest({ version: "0.9.0", min_from: "0.5.0" })), "0.2.0"))).toBe("too_old");
  });

  it("says so when the page cannot be reached", async () => {
    expect(await refusal(lookAt({}))).toBe("unreachable");
  });

  it("asks for nothing but the address of the release", async () => {
    const { get, requests } = page(published(manifest()));
    await look({ installed: "0.1.0", on: true, key, get, address: ADDRESS });
    expect(requests).toEqual([[`${ADDRESS}release.json`], [`${ADDRESS}release.json.sig`]]);
  });

  it("does not look when the owner turned updates off, or before there is an update key", async () => {
    const { get, requests } = page(published(manifest()));
    expect(await look({ installed: "0.1.0", on: false, key, get, address: ADDRESS })).toEqual({ looked: false, why: "off" });
    expect(await look({ installed: "0.1.0", on: true, key: null, get, address: ADDRESS })).toEqual({ looked: false, why: "no_update_key" });
    expect(requests).toEqual([]);
  });
});

describe("the file offered", () => {
  it("is taken when it is the one signed, and refused when changed", () => {
    const m = manifest();
    expect(() => checkFile(m, "sosia-0.2.0.tgz", PACKAGE)).not.toThrow();
    for (const [name, bytes] of [
      ["sosia-0.2.0.tgz", Buffer.from("the program, packed!")],
      ["sosia-0.2.0.tgz", Buffer.from("the program, pucked")],
      ["other.tgz", PACKAGE],
    ] as const) {
      expect(() => checkFile(m, name, bytes)).toThrow(expect.objectContaining({ code: "tampered" }));
    }
  });
});

describe("the owner's switch", () => {
  let home: string;
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-update-"));
  });
  afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

  it("is on until turned off, and keeps other settings", () => {
    expect(updatesOn(home)).toBe(true);
    fs.writeFileSync(path.join(home, "settings.json"), JSON.stringify({ other: 1 }));
    setUpdates(home, false);
    expect(updatesOn(home)).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(home, "settings.json"), "utf8"))).toEqual({ other: 1, updates: false });
    setUpdates(home, true);
    expect(updatesOn(home)).toBe(true);
  });
});

describe("installing a release", () => {
  let dir: string;
  const app = () => path.join(dir, "Sosia.AppImage");
  const data = () => path.join(dir, "data");
  const image = Buffer.from("the good build\n");

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-install-"));
    fs.writeFileSync(app(), "old build\n");
    fs.mkdirSync(data());
    fs.writeFileSync(path.join(data(), "note.txt"), "kept");
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const offerOf = async (files: Record<string, string | Buffer>, installed = "0.1.0") => {
    const found = await look({ installed, on: true, key, get: page(files).get, address: ADDRESS });
    if (!found.looked || found.upToDate) throw new Error("expected an offer");
    return found.offer;
  };

  const withPackages = (over: Partial<Manifest> = {}, bytes = image) => {
    const files = [fileEntry("Sosia-0.2.0.AppImage", bytes), fileEntry("sosia_0.2.0_amd64.deb", Buffer.from("deb")), fileEntry("Sosia-0.2.0.app.tar", Buffer.from("app"))];
    return published(manifest({ version: "0.2.0", files, ...over }));
  };

  it("installs an easy release without being asked, and says so", async () => {
    const files = { ...withPackages(), "Sosia-0.2.0.AppImage": image };
    const outcome = await installRelease({ offer: await offerOf(files), agreed: false, kind: "appimage", current: app(), dataDir: data(), get: page(files).get, address: ADDRESS, start: async () => true });
    expect(outcome).toMatchObject({ installed: true, say: "Sosia 0.2.0 is installed." });
    expect(fs.readFileSync(app(), "utf8")).toBe("the good build\n");
    expect(fs.readFileSync(path.join(data(), "note.txt"), "utf8")).toBe("kept");
  });

  it("puts the previous version and data back when the new one does not start", async () => {
    const files = { ...withPackages(), "Sosia-0.2.0.AppImage": image };
    const outcome = await installRelease({
      offer: await offerOf(files),
      agreed: false,
      kind: "appimage",
      current: app(),
      dataDir: data(),
      get: page(files).get,
      address: ADDRESS,
      start: async (file) => {
        fs.writeFileSync(path.join(data(), "note.txt"), "wiped");
        return fs.readFileSync(file, "utf8").includes("SOSIA_DESKTOP_READY");
      },
    });
    expect(outcome).toMatchObject({ installed: false, returned: true });
    expect(fs.readFileSync(app(), "utf8")).toBe("old build\n");
    expect(fs.readFileSync(path.join(data(), "note.txt"), "utf8")).toBe("kept");
  });

  it("installs nothing breaking until the owner agrees", async () => {
    const breaking = manifest({ kind: "breaking", breaks: [{ area: "behaviour", what: "feat!: format", plain: "Older versions cannot open the twin afterwards." }], files: [fileEntry("Sosia-0.2.0.AppImage", image), fileEntry("sosia_0.2.0_amd64.deb", Buffer.from("deb")), fileEntry("Sosia-0.2.0.app.tar", Buffer.from("app"))] });
    const files = { ...published(breaking), "Sosia-0.2.0.AppImage": image };
    const { get, requests } = page(files);
    const waiting = await installRelease({ offer: await offerOf(files), agreed: false, kind: "appimage", current: app(), get, address: ADDRESS, start: async () => true });
    expect(waiting.waiting).toBe(true);
    expect(fs.readFileSync(app(), "utf8")).toBe("old build\n");
    expect(requests.filter((r) => String(r[0]).endsWith(".AppImage"))).toEqual([]);
    const agreed = await installRelease({ offer: await offerOf(files), agreed: true, kind: "appimage", current: app(), get, address: ADDRESS, start: async () => true });
    expect(agreed.installed).toBe(true);
  });

  it("refuses a file that is not the one signed, and leaves the old one", async () => {
    const files = { ...withPackages(), "Sosia-0.2.0.AppImage": Buffer.from("tampered build\n") };
    await expect(installRelease({ offer: await offerOf(withPackages()), agreed: false, kind: "appimage", current: app(), get: page(files).get, address: ADDRESS, start: async () => true })).rejects.toMatchObject({ code: "tampered" });
    expect(fs.readFileSync(app(), "utf8")).toBe("old build\n");
  });

  it("shows a .deb and how to install it, and does not replace it", async () => {
    const files = { ...withPackages(), "Sosia-0.2.0.AppImage": image };
    const outcome = await installRelease({ offer: await offerOf(files), agreed: true, kind: "deb", current: app(), get: page(files).get, address: ADDRESS, start: async () => true });
    expect(outcome.installed).toBe(false);
    expect(outcome.how).toMatch(/sudo apt install/);
    expect(fs.readFileSync(app(), "utf8")).toBe("old build\n");
  });

  it("names the AppImage, the .deb and the .app", () => {
    expect(() => assertReleasePackages(["sosia.tgz"])).toThrow(UpdateError);
    expect(() => assertReleasePackages(["Sosia.AppImage", "sosia.deb", "Sosia.app.tar"])).not.toThrow();
    expect(packageFile(manifest({ files: [fileEntry("Sosia.AppImage", image), fileEntry("sosia.deb", image), fileEntry("Sosia.app.tar", image)] }), "appimage").name).toBe("Sosia.AppImage");
  });
});

describe("making a release", () => {
  it("reads easy or breaking and what changes from the commit subjects", () => {
    expect(describeCommits(["feat: search by date", "fix(cli): a typo in the help", "chore: bump vitest", "docs: how to release"])).toEqual({ kind: "easy", changes: ["search by date", "a typo in the help"], breaks: [] });
    expect(describeCommits(["feat!: twin format 2", "fix: a crash"])).toEqual({
      kind: "breaking",
      changes: ["twin format 2", "a crash"],
      breaks: [{ area: "behaviour", what: "feat!: twin format 2", plain: "twin format 2" }],
    });
  });
});

describe("installed desktop updates", () => {
  const ready = '#!/bin/sh\ntest "$1" = --no-window || exit 1\necho changed > "$SOSIA_HOME/note"\necho "SOSIA_DESKTOP_URL http://127.0.0.1:3456/#test"\n';
  let root: string;
  let home: string;
  let current: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-package-"));
    home = path.join(root, "data");
    fs.mkdirSync(home);
    fs.writeFileSync(path.join(home, "note"), "original");
    current = path.join(root, "Sosia.AppImage");
    fs.writeFileSync(current, "old");
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each(["easy", "breaking", "deb", "offline", "off"])("handles %s through the guarded route", async (scenario) => {
    const session = new Session();
    const name = scenario === "deb" ? "Sosia.deb" : "Sosia.AppImage";
    const release = manifest({ version: "9.0.0", files: [fileEntry(name, Buffer.from(ready))],
      summary: "Demo check.", changes: ["Demo check.", "Demo search is faster."],
      kind: scenario === "breaking" ? "breaking" : "easy", breaks: [{ area: "data", what: "format", plain: "New format" }] });
    const { get, requests } = page(scenario === "offline" ? {} : { ...published(release), [name]: ready });
    if (scenario === "off") setUpdates(home, false);
    const server = await startServer({ home, session, updates: { current: scenario === "deb" ? "Sosia.deb" : current, key, get, address: ADDRESS } });
    const call = async (version?: string) => (await fetch(server.url + "api/update", {
      headers: { Authorization: "Bearer " + session.key, Origin: new URL(server.url).origin, "Content-Type": "application/json" },
      method: version ? "POST" : "GET", body: version ? JSON.stringify({ agree: true, version }) : undefined,
    })).json();
    try {
      if (scenario === "easy") {
        // The desktop starts the check even when Settings has never opened.
        expect(requests.length).toBeGreaterThan(0);
        expect(await call()).toMatchObject({ installed: true, say: "Restart to use 9.0.0" });
      } else if (scenario === "breaking") {
        expect(await call()).toMatchObject({ waiting: true, offer: {
          version: "9.0.0", kind: "breaking", summary: "Demo check.",
          changes: ["Demo check.", "Demo search is faster."], breaks: [{ plain: "New format" }],
        } });
        expect(await call("8.0.0")).toMatchObject({ waiting: true });
        expect(fs.readFileSync(current, "utf8")).toBe("old");
        expect(await call("9.0.0")).toMatchObject({ installed: true });
      } else if (scenario === "deb") {
        expect(await call()).toMatchObject({ how: expect.stringContaining("sudo apt install ./Sosia.deb") });
      } else if (scenario === "offline") {
        expect(await call()).toMatchObject({ say: "Can't reach releases." });
      } else {
        expect(await call()).toMatchObject({ on: false });
        expect(requests).toHaveLength(0);
      }
      expect(fs.readFileSync(path.join(home, "note"), "utf8")).toBe("original");
    } finally {
      await server.close();
    }
  });

  it("keeps an installed release, protects owner presence, and retries a rejected quiet restart", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const session = new Session();
    const name = "Sosia.AppImage";
    const release = manifest({ version: "9.0.0", files: [fileEntry(name, Buffer.from(ready))] });
    const { get, requests } = page({ ...published(release), [name]: ready });
    let visible = true;
    const restart = vi.fn(async () => false);
    const server = await startServer({ home, session, updates: { current, key, get, address: ADDRESS }, onUpdateRestart: restart, updateWindowVisible: () => visible });
    const call = async (body?: object) => (await fetch(server.url + "api/update", {
      headers: { Authorization: "Bearer " + session.key, Origin: new URL(server.url).origin, "Content-Type": "application/json" },
      method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
    })).json();
    try {
      expect(await call()).toMatchObject({ installed: true, restartAvailable: true });
      const fetched = requests.length;
      await call({ look: true });
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
      expect(requests).toHaveLength(fetched);
      expect(restart).not.toHaveBeenCalled();
      await call({ present: true });
      visible = false;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(restart).not.toHaveBeenCalled();
      fs.writeFileSync(path.join(home, "sosia.lock"), JSON.stringify({ pid: process.pid, what: "record", since: new Date().toISOString() }));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(restart).not.toHaveBeenCalled();
      fs.unlinkSync(path.join(home, "sosia.lock"));
      // A write whose body has not arrived still holds the server busy.
      const slow = http.request(server.url + "api/update", { method: "PUT", headers: {
        Authorization: "Bearer " + session.key, Origin: new URL(server.url).origin, "Content-Type": "application/json", "Content-Length": "11",
      } });
      slow.on("error", () => {});
      slow.write("{");
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(await call({ restart: true })).toMatchObject({ error: { code: "busy" } });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(restart).not.toHaveBeenCalled();
      slow.end('"on":true}');
      await new Promise(resolve => setTimeout(resolve, 20));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(restart).toHaveBeenLastCalledWith(true);
      // A quiet no (the window was open after all) is nobody's business; the owner's own press gets a reason.
      const quiet = (await call()) as { how?: string };
      expect(quiet).toMatchObject({ installed: true });
      expect(quiet.how).toBeUndefined();
      await call({ restart: true });
      expect(restart).toHaveBeenLastCalledWith(false);
      await expect.poll(async () => ((await call()) as { how?: string }).how).toMatch(/its file is not where it was/);
      restart.mockResolvedValueOnce(true);
      await call({ restart: true });
      expect(await call()).toMatchObject({ error: { code: "busy" } });
      await server.close();
      const attempts = restart.mock.calls.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(restart).toHaveBeenCalledTimes(attempts);
    } finally {
      await server.close();
      vi.useRealTimers();
    }
  });

  it("tells the window about a release while it is fetched and when it is ready", async () => {
    const session = new Session();
    const name = "Sosia.AppImage";
    const { get } = page({ ...published(manifest({ version: "9.0.0", files: [fileEntry(name, Buffer.from(ready))] })), [name]: ready });
    let send!: () => void;
    const held = new Promise<void>((resolve) => { send = resolve; });
    const slow: typeof get = async (url) => { if (url.endsWith(name)) await held; return get(url); };
    const server = await startServer({ home, session, updates: { current, key, get: slow, address: ADDRESS }, onUpdateRestart: async () => true, updateWindowVisible: () => true });
    const here = async () => (await (await fetch(server.url + "api/update", {
      headers: { Authorization: "Bearer " + session.key, Origin: new URL(server.url).origin, "Content-Type": "application/json" }, method: "POST", body: JSON.stringify({ present: true }),
    })).json() as { update?: unknown }).update;
    try {
      await expect.poll(here).toEqual({ state: "getting", version: "9.0.0" });
      send();
      await expect.poll(here).toEqual({ state: "ready", version: "9.0.0" });
    } finally { await server.close(); }
  });

  it("looks every five minutes, and does not fetch a release that would not start again by itself", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const session = new Session();
    const name = "Sosia.AppImage";
    const broken = "#!/bin/sh\nexit 1\n";
    const { get, requests } = page({ ...published(manifest({ version: "9.0.0", files: [fileEntry(name, Buffer.from(broken))] })), [name]: broken });
    let offline = false;
    const line: typeof get = async (url) => { if (offline) throw new Error("offline"); return get(url); };
    const server = await startServer({ home, session, updates: { current, key, get: line, address: ADDRESS } });
    const call = async (body?: object) => (await fetch(server.url + "api/update", {
      headers: { Authorization: "Bearer " + session.key, Origin: new URL(server.url).origin, "Content-Type": "application/json" },
      method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
    })).json() as Promise<Record<string, unknown>>;
    const fetched = () => requests.filter(([url]) => String(url).endsWith(name)).length;
    try {
      expect(await call()).toMatchObject({ installed: false, returned: true });
      expect(fetched()).toBe(1);
      const looked = requests.length;
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(await call()).toMatchObject({ say: expect.stringContaining("did not start") });
      expect(requests.length).toBeGreaterThan(looked);
      expect(fetched()).toBe(1);
      expect((await call({ present: true })).update).toBeUndefined();
      // Offline for one look: the reason is said again when the page is back, not "can't reach" for a day.
      offline = true;
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(await call()).toMatchObject({ say: "Can't reach releases." });
      offline = false;
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(await call()).toMatchObject({ say: expect.stringContaining("did not start") });
      expect(fetched()).toBe(1);
      await call({ look: true });
      expect(fetched()).toBe(2);
      expect(fs.readFileSync(current, "utf8")).toBe("old");
    } finally {
      await server.close();
      vi.useRealTimers();
    }
  });

  it("fetches nothing large while the twin's folder is in use", async () => {
    const session = new Session();
    const name = "Sosia.AppImage";
    const { get, requests } = page({ ...published(manifest({ version: "9.0.0", files: [fileEntry(name, Buffer.from(ready))] })), [name]: ready });
    const lock = path.join(home, "sosia.lock");
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, what: "import", since: new Date().toISOString() }));
    const server = await startServer({ home, session, updates: { current, key, get, address: ADDRESS } });
    const call = async (body?: object) => (await fetch(server.url + "api/update", {
      headers: { Authorization: "Bearer " + session.key, Origin: new URL(server.url).origin, "Content-Type": "application/json" },
      method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
    })).json() as Promise<Record<string, unknown>>;
    try {
      expect(await call()).toMatchObject({ say: expect.stringContaining("9.0.0 is out") });
      expect(requests.some(([url]) => String(url).endsWith(name))).toBe(false);
      fs.unlinkSync(lock);
      expect(await call({ look: true })).toMatchObject({ installed: true });
    } finally { await server.close(); }
  });

  it("forgets the notice and an unused yes when updates are turned off", async () => {
    const session = new Session();
    const name = "Sosia.AppImage";
    const release = manifest({ version: "9.0.0", kind: "breaking", breaks: [{ area: "data", what: "format", plain: "New format" }], files: [fileEntry(name, Buffer.from(ready))] });
    const { get, requests } = page({ ...published(release), [name]: ready });
    const server = await startServer({ home, session, updates: { current, key, get, address: ADDRESS } });
    const call = async (method: string, body?: object) => (await fetch(server.url + "api/update", {
      headers: { Authorization: "Bearer " + session.key, Origin: new URL(server.url).origin, "Content-Type": "application/json" },
      method, body: body ? JSON.stringify(body) : undefined,
    })).json() as Promise<Record<string, unknown>>;
    try {
      expect(await call("GET")).toMatchObject({ waiting: true });
      expect((await call("POST", { present: true })).update).toEqual({ state: "asks", version: "9.0.0" });
      // `sosia update off` in a terminal, then the owner's yes from a page that has not heard of it.
      setUpdates(home, false);
      expect((await call("POST", { present: true })).update).toBeUndefined();
      await call("POST", { agree: true, version: "9.0.0" });
      await call("PUT", { on: true });
      await call("POST", { look: true });
      expect(await call("GET")).toMatchObject({ waiting: true });
      expect(requests.some(([url]) => String(url).endsWith(name))).toBe(false);
      expect(fs.readFileSync(current, "utf8")).toBe("old");
    } finally { await server.close(); }
  });

  it("looks again only on explicit request and preserves the restart port", async () => {
    const session = new Session();
    const { get, requests } = page({});
    const options = { home, session, updates: { current, key, get, address: ADDRESS } };
    const server = await startServer(options);
    const call = async (body?: object) => fetch(server.url + "api/update", {
      headers: { Authorization: "Bearer " + session.key, Origin: new URL(server.url).origin, "Content-Type": "application/json" },
      method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
    });
    try {
      await call();
      const attempted = requests.length;
      await call();
      expect(requests).toHaveLength(attempted);
      await call({ look: true });
      expect(requests.length).toBeGreaterThan(attempted);
    } finally { await server.close(); }
    const next = await startServer({ ...options, port: server.port });
    expect(next.port).toBe(server.port);
    await next.close();
  });

  it.skipIf(process.platform === "win32")("does not pass the running restart port into a trial start", async () => {
    const probe = '#!/bin/sh\ntest -z "$SOSIA_RESTART_PORT" || exit 1\necho "SOSIA_DESKTOP_URL http://127.0.0.1:3456/#test"\n';
    const name = "Sosia.AppImage";
    const files = { ...published(manifest({ files: [fileEntry(name, Buffer.from(probe))] })), [name]: probe };
    const found = await lookAt(files);
    if (!found.looked || found.upToDate) throw new Error("expected release");
    const occupied = http.createServer();
    await new Promise<void>(resolve => occupied.listen(0, "127.0.0.1", resolve));
    const previous = process.env.SOSIA_RESTART_PORT;
    process.env.SOSIA_RESTART_PORT = String((occupied.address() as { port: number }).port);
    try {
      const result = await installRelease({ offer: found.offer, agreed: false, kind: "appimage", current, dataDir: home, get: page(files).get, address: ADDRESS });
      expect(result.installed).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.SOSIA_RESTART_PORT;
      else process.env.SOSIA_RESTART_PORT = previous;
      await new Promise<void>(resolve => occupied.close(() => resolve()));
    }
  });

  // An AppImage without FUSE unpacks itself and runs the app as a second process, which keeps the output open.
  it.skipIf(process.platform === "win32")("ends the trial start whole, with every process it started", async () => {
    const forks = '#!/bin/sh\n(echo $$ > "$PROBED"; echo "SOSIA_DESKTOP_URL http://127.0.0.1:3456/#test"; exec sleep 60) &\nwait\n';
    const probed = path.join(root, "probed");
    const files = { ...published(manifest({ files: [fileEntry("Sosia.AppImage", Buffer.from(forks))] })), "Sosia.AppImage": forks };
    const found = await lookAt(files);
    if (!found.looked || found.upToDate) throw new Error("expected release");
    process.env.PROBED = probed;
    try {
      const outcome = await installRelease({ offer: found.offer, agreed: false, kind: "appimage", current, dataDir: home, get: page(files).get, address: ADDRESS });
      expect(outcome.installed).toBe(true);
      const group = Number(fs.readFileSync(probed, "utf8"));
      expect(group).toBeGreaterThan(0);
      // The parent close event can precede macOS reaping the last group member.
      await vi.waitFor(() => expect(() => process.kill(-group, 0)).toThrow(/ESRCH/), { timeout: 1000 });
    } finally {
      delete process.env.PROBED;
    }
  });

  it.each([true, false])("unpacks and probes the bundle before swapping (starts=%s)", async (starts) => {
    const binary = "Sosia.app/Contents/MacOS/sosia-desktop";
    fs.mkdirSync(path.dirname(path.join(root, binary)), { recursive: true });
    const script = starts ? ready : '#!/bin/sh\necho changed > "$SOSIA_HOME/note"\nexit 1\n';
    fs.writeFileSync(path.join(root, binary), script, { mode: 0o755 });
    const bytes = execFileSync("tar", ["-cf", "-", "-C", root, "Sosia.app"]);
    fs.writeFileSync(path.join(root, binary), "old");
    const name = "Sosia.app.tar";
    const files = { ...published(manifest({ files: [fileEntry(name, bytes)] })), [name]: bytes };
    const result = await lookAt(files);
    if (!result.looked || result.upToDate) throw new Error("expected release");
    const outcome = await installRelease({ offer: result.offer, agreed: false, kind: "app", current: path.join(root, "Sosia.app"), dataDir: home, get: page(files).get, address: ADDRESS });
    expect(outcome.installed).toBe(starts);
    expect(fs.readFileSync(path.join(root, binary), "utf8")).toBe(starts ? script : "old");
    expect(fs.readFileSync(path.join(home, "note"), "utf8")).toBe("original");
  });
});
