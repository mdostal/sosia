// PANT-4679 fourth review: made-up twins and tool stand-ins only.
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { makeDemo } from "../demo.ts";
import { twinDbPath } from "../home.ts";
import { addFolder, finishIntakeRead, intakeStatus, startIntakeRead, syncIntake } from "../intake.ts";
import { makeBackup, restoreBackup } from "../backup.ts";
import { forget, prepareSoundForget } from "../forget.ts";
import { startServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { BusyError } from "../lock.ts";
import { trackSound } from "../material/sound-worker.ts";

let release = () => {};
let root: string, home: string, folder: string, db: DatabaseSync;
function tool(name: string, code: string) {
  fs.writeFileSync(path.join(root, name), "#!/bin/sh\n" + code, { mode: 0o700 });
}
beforeEach(() => {
  // Intake walks canonical paths; manually seeded resume markers must use them too.
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sound-")));
  home = path.join(root, "twin");
  makeDemo({ home });
  db = new DatabaseSync(twinDbPath(home));
  folder = path.join(root, "calls");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "call.mov"), "made up");
  addFolder(home, folder, "recordings");
  vi.stubEnv("PATH", root + path.delimiter + process.env.PATH);
  fs.writeFileSync(path.join(home, "speech.bin"), "local");
  tool("ffprobe", `echo '{"streams":[{"codec_type":"audio"}],"format":{"duration":"65","tags":{"creation_time":"2026-06-01T11:00:00Z"}}}'`);
  tool("ffmpeg", 'for out do :; done; printf "%064d" 0 > "$out"');
  tool("whisper-cli", `while [ "$1" != "-of" ]; do [ "$#" -gt 0 ] || exit 1; shift; done
echo '{"transcription":[{"offsets":{"from":7200},"text":"Glass kiln"},{"offsets":{"from":12000},"text":"New clay"}]}' > "$2.json"`);
});
afterEach(async () => {
  release();
  fs.writeFileSync(path.join(root, "go"), "");
  await finishIntakeRead(home);
  vi.restoreAllMocks();
  db.close();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});


/** The speech reader waits until `go` exists, so the recording is being read meanwhile. */
async function reading() {
  const go = path.join(root, "go"), started = path.join(root, "started");
  const quick = fs.readFileSync(path.join(root, "whisper-cli"), "utf8").replace("#!/bin/sh\n", "");
  tool("whisper-cli", `touch "${started}"; while [ ! -e "${go}" ]; do sleep 0.05; done\n${quick}`);
  startIntakeRead(home);
  await vi.waitFor(() => expect(fs.existsSync(started)).toBe(true), { timeout: 5000 });
  return async () => { fs.writeFileSync(go, ""); await finishIntakeRead(home); };
}
const recordings = () => {
  const now = new DatabaseSync(twinDbPath(home), { readOnly: true });
  try { return Number(now.prepare("SELECT count(*) AS n FROM episodes WHERE json_extract(metadata, '$.localMedia')").get()!.n); }
  finally { now.close(); }
};
const asides = () => fs.readdirSync(root).filter(name => name.includes(".before-restore-"));

it("a restore over the twin is refused while a recording is read, and nothing moves", async () => {
  const { file } = await makeBackup({ home, to: path.join(root, "copy.sosia") });
  const finish = await reading();
  await expect(restoreBackup({ home, file, replace: true })).rejects.toBeInstanceOf(BusyError);
  expect(asides()).toEqual([]);
  await finish();
  expect(recordings()).toBe(1);
});
it("the app stops its own reading before it restores, and the old recording does not follow", async () => {
  const { file } = await makeBackup({ home, to: path.join(root, "copy.sosia") });
  const session = new Session();
  const app = await startServer({ home, session, port: 0 });
  const base = new URL(app.url).origin, headers = { Origin: base, "Content-Type": "application/json" };
  try {
    const { key } = await fetch(base + "/api/start", { method: "POST", headers, body: JSON.stringify({ code: session.pageCode }) }).then(r => r.json()) as { key: string };
    const finish = await reading();
    const answer = await fetch(base + "/api/restore?replace=1", { method: "POST", headers: { Origin: base, "Content-Type": "application/octet-stream", Authorization: `Bearer ${key}` }, body: fs.readFileSync(file) });
    expect(answer.status, await answer.text()).toBe(200);
    await finish();
    expect(recordings()).toBe(0);
    const aside = path.join(root, asides()[0]!);
    expect(fs.readdirSync(aside).filter(name => /^\.decode-|^\.sound\.lock/.test(name))).toEqual([]);
  } finally { await app.close(); }
});
it("preparing to forget never upgrades or writes an older twin", async () => {
  db.exec("PRAGMA user_version = 7");
  const before = fs.readdirSync(home).sort();
  await prepareSoundForget(home, "sosia:recording/1");
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 7 });
  expect(fs.readdirSync(home).sort()).toEqual(before);
});
it("something else can be forgotten while this app reads a recording; the one being read cannot", async () => {
  const other = Number(db.prepare(`INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at)
    VALUES ('transcript', 'other', '2026-05-01', 'Other call', '[]', 'Kiln shelf', '{}', 'c0ffee', '2026-05-01', '2026-05-01')`).run().lastInsertRowid);
  const finish = await reading();
  forget(home, `sosia:recording/${other}`);
  expect(intakeStatus(home).running).toBe(true);
  await finish();
  expect(recordings()).toBe(1);
  const held = new DatabaseSync(twinDbPath(home), { readOnly: true });
  const own = Number(held.prepare("SELECT id FROM episodes WHERE json_extract(metadata, '$.localMedia')").get()!.id); held.close();
  // Read again from a copy with the same sound, while its first reading is on file.
  fs.rmSync(path.join(root, "go")); fs.rmSync(path.join(root, "started"));
  tool("ffprobe", `touch "${path.join(root, "started")}"; while [ ! -e "${path.join(root, "go")}" ]; do sleep 0.05; done
echo '{"streams":[{"codec_type":"audio"}],"format":{"duration":"65"}}'`);
  fs.copyFileSync(path.join(folder, "call.mov"), path.join(folder, "again.mov"));
  startIntakeRead(home);
  await vi.waitFor(() => expect(fs.existsSync(path.join(root, "started"))).toBe(true), { timeout: 5000 });
  expect(() => forget(home, `sosia:recording/${own}`)).toThrow(BusyError);
  await prepareSoundForget(home, `sosia:recording/${own}`);
  forget(home, `sosia:recording/${own}`);
  fs.writeFileSync(path.join(root, "go"), ""); await finishIntakeRead(home);
  await syncIntake(home, { retryFailures: true });
  expect(recordings()).toBe(0);
});
it("a queued Read now does not follow a restore", async () => {
  const { file } = await makeBackup({ home, to: path.join(root, "copy.sosia") });
  const session = new Session();
  const app = await startServer({ home, session, port: 0 });
  const base = new URL(app.url).origin, headers = { Origin: base, "Content-Type": "application/json" };
  try {
    const { key } = await fetch(base + "/api/start", { method: "POST", headers, body: JSON.stringify({ code: session.pageCode }) }).then(r => r.json()) as { key: string };
    const go = path.join(root, "go"), started = path.join(root, "started");
    tool("ffprobe", `touch "${started}"; while [ ! -e "${go}" ]; do sleep 0.05; done
echo '{"streams":[{"codec_type":"audio"}],"format":{"duration":"65","tags":{"creation_time":"2026-06-01T11:00:00Z"}}}'`);
    // One left half read, so the start of the app goes on with it; then the owner asks for a whole reading.
    const call = path.join(folder, "call.mov");
    trackSound(home, call, fs.statSync(call), false, createHash("sha256").update("made up").digest("hex"));
    startIntakeRead(home, { resume: true });
    await vi.waitFor(() => expect(fs.existsSync(started)).toBe(true), { timeout: 5000 });
    startIntakeRead(home);
    const asked = fetch(base + "/api/restore?replace=1", { method: "POST", headers: { Origin: base, "Content-Type": "application/octet-stream", Authorization: `Bearer ${key}` }, body: fs.readFileSync(file) });
    const answer = await asked;
    expect(answer.status, await answer.text()).toBe(200);
    fs.writeFileSync(go, "");
    await finishIntakeRead(home);
    expect(recordings()).toBe(0);
    expect(intakeStatus(home)).toMatchObject({ running: false, error: null });
  } finally { await app.close(); }
});
/** One recording on file, then a large copy of it whose bytes are still being read. */
async function copyBeingHashed(from = home) {
  const call = path.join(folder, "call.mov");
  fs.writeFileSync(call, Buffer.alloc(4 * 1024 * 1024, "made up"));
  await syncIntake(home, { retryFailures: true });
  const held = new DatabaseSync(twinDbPath(home), { readOnly: true });
  const own = Number(held.prepare("SELECT id FROM episodes WHERE json_extract(metadata, '$.localMedia')").get()!.id); held.close();
  fs.copyFileSync(call, path.join(folder, "again.mov"));
  const real = fs.createReadStream;
  let letGo!: () => void;
  const wait = new Promise<void>(resolve => { letGo = release = resolve; });
  let hashing = false;
  vi.spyOn(fs, "createReadStream").mockImplementation(((file: fs.PathLike, opts?: never) => {
    const stream = real(file, opts);
    if (!String(file).endsWith("again.mov") || hashing) return stream;
    hashing = true;
    return (async function* () { await wait; yield* stream; })() as never;
  }) as never);
  startIntakeRead(from);
  await vi.waitFor(() => expect(hashing).toBe(true), { timeout: 5000 });
  return { own, letGo };
}
it.each(["the twin itself", "a link to the twin"])("a copy whose bytes are not known yet cannot outlive forgetting, read through %s", async (which) => {
  let from = home;
  if (which !== "the twin itself") { from = path.join(root, "link"); fs.symlinkSync(home, from); }
  const { own, letGo } = await copyBeingHashed(from);
  expect(() => forget(home, `sosia:recording/${own}`)).toThrow(BusyError);
  const ready = prepareSoundForget(home, `sosia:recording/${own}`);
  letGo();
  await ready;
  forget(home, `sosia:recording/${own}`);
  await finishIntakeRead(home);
  expect(fs.readdirSync(home).filter(name => /^\.pending-sound-|^\.speech-/.test(name))).toEqual([]);
  await syncIntake(home, { retryFailures: true });
  expect(recordings()).toBe(0);
});
it("a desktop start that fails ends by itself while its pipe stays open", async () => {
  const launch = pathToFileURL(path.resolve("src/app/launch.ts")).href;
  const app = spawn(process.execPath, ["--input-type=module", "-e",
    `import { launch } from ${JSON.stringify(launch)}; import http from "node:http";
     const taken = http.createServer().listen(0, "127.0.0.1", async () => {
       const env = ${JSON.stringify({ SOSIA_DESKTOP: "1", SOSIA_CLOSE_ON_EOF: "1", LOCAL_NAMES_DIR: path.join(root, "names"), XDG_DATA_HOME: path.join(root, "data") })};
       env.SOSIA_RESTART_PORT = String(taken.address().port);
       try { await launch({ home: ${JSON.stringify(home)}, env }); } catch { process.exitCode = 1; }
       taken.close();
     });`], { env: { ...process.env }, stdio: ["pipe", "ignore", "ignore"] });
  const code = await Promise.race([new Promise(resolve => app.once("exit", resolve)), new Promise(resolve => setTimeout(() => resolve("still running"), 8000))]);
  app.kill("SIGKILL");
  expect(code).toBe(1);
}, 15000);
it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("Read now says again that a folder still cannot be read", async () => {
  fs.chmodSync(folder, 0);
  try {
    expect((await syncIntake(home)).failed).toHaveLength(1);
    expect((await syncIntake(home)).failed).toHaveLength(0);
    expect((await syncIntake(home, { retryFailures: true })).failed).toHaveLength(1);
  } finally { fs.chmodSync(folder, 0o700); }
});
it("a leftover marker on a mirror is no error for the owner at the start", async () => {
  db.prepare("UPDATE twin_meta SET value = 'mirror' WHERE key = 'mode'").run();
  startIntakeRead(home, { resume: true });
  await finishIntakeRead(home);
  expect(intakeStatus(home).error).toBeNull();
});
