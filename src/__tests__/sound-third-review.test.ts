import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { makeDemo } from "../demo.ts";
import { twinDbPath } from "../home.ts";
import { addFolder, syncIntake, refuseFolder, resumeSound } from "../intake.ts";

let root: string, home: string, folder: string, db: DatabaseSync;
function tool(name: string, code: string) {
  fs.writeFileSync(path.join(root, name), "#!/bin/sh\n" + code, { mode: 0o700 });
}
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sound-"));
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
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});


it("explicit desktop stdin EOF joins a real server process", async () => {
  fs.unlinkSync(path.join(home, "speech.bin")); await syncIntake(home);
  fs.writeFileSync(path.join(home, "speech.bin"), "local");
  const childFile = path.join(root, "speech-pid"), script = path.join(root, "slow.cjs");
  fs.writeFileSync(script, `require("node:fs").writeFileSync(${JSON.stringify(childFile)}, String(process.pid)); process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);`);
  tool("whisper-cli", `exec "${process.execPath}" "${script}"`);
  const launch = pathToFileURL(path.resolve("src/app/launch.ts")).href;
  const returned = path.join(root, "returned");
  const app = spawn(process.execPath, ["--input-type=module", "-e",
    `import fs from "node:fs"; import { launch } from ${JSON.stringify(launch)}; await launch({ home: ${JSON.stringify(home)}, env: ${JSON.stringify({ SOSIA_DESKTOP: "1", SOSIA_CLOSE_ON_EOF: "1", LOCAL_NAMES_DIR: path.join(root, "names"), XDG_DATA_HOME: path.join(root, "data") })} }); fs.writeFileSync(${JSON.stringify(returned)}, "closed");`],
    { env: { ...process.env }, stdio: ["pipe", "pipe", "pipe"] });
  let output = ""; app.stdout.on("data", b => { output += b; }); app.stderr.resume();
  const done = new Promise<void>(resolve => app.once("close", () => resolve()));
  let speechPid: number | undefined;
  try {
    await vi.waitFor(() => expect(output).toContain("SOSIA_DESKTOP_READY"), { timeout: 5000 });
    await vi.waitFor(() => expect(fs.existsSync(childFile)).toBe(true), { timeout: 5000 });
    speechPid = Number(fs.readFileSync(childFile, "utf8"));
    app.stdin.end();
    await vi.waitFor(() => expect(fs.existsSync(returned)).toBe(true), { timeout: 5000 });
    expect(() => process.kill(speechPid!, 0)).toThrow();
    expect(fs.readdirSync(home).filter(n => n.startsWith(".decode-"))).toEqual([]);
    expect(fs.readdirSync(path.join(root, "names")).filter(n => n.endsWith(".json"))).toEqual([]);
  } finally { app.kill("SIGKILL"); if (speechPid) { try { process.kill(speechPid, "SIGKILL"); } catch {} } await done; }
});

it("public source check passes", async () => {
  const { execFileSync } = await import("node:child_process");
  expect(() => execFileSync(process.execPath, ["scripts/check-public"], { stdio: "pipe" })).not.toThrow();
});

it.each([false, true])("unreadable folders report once and retain unknown sources (nested=%s)", async nested => {
  const denied = nested ? path.join(folder, "sub") : folder;
  if (nested) { fs.mkdirSync(denied); fs.renameSync(path.join(folder, "call.mov"), path.join(denied, "call.mov")); }
  fs.unlinkSync(path.join(home, "speech.bin")); await syncIntake(home);
  const hash = createHash("sha256").update("made up").digest("hex");
  const progress = path.join(home, ".speech-" + hash + ".json");
  fs.writeFileSync(progress, '{"next":300,"turns":[]}');
  const other = path.join(root, "other"); fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, "other.wav"), "other"); addFolder(home, other, "recordings");
  fs.writeFileSync(path.join(home, "speech.bin"), "local");
  fs.chmodSync(denied, 0);
  try {
    const report = await syncIntake(home);
    expect(report.failed).toHaveLength(1);
    expect(report.added).toHaveLength(1);
    expect(fs.existsSync(progress)).toBe(false);
    expect((await resumeSound(home))?.failed).toEqual([]);
  } finally { fs.chmodSync(denied, 0o700); }
  expect((await resumeSound(home))?.added).toHaveLength(1);
});

it("forget refuses a live external sound holder before changing anything", async () => {
  const { forget } = await import("../forget.ts");
  const { BusyError } = await import("../lock.ts");
  const [one] = (await syncIntake(home)).added;
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  const done = new Promise<void>(resolve => child.once("close", () => resolve()));
  const scratch = path.join(home, `.decode-${child.pid}-active`);
  fs.mkdirSync(scratch); fs.writeFileSync(path.join(scratch, "words.json"), "made-up words");
  fs.writeFileSync(path.join(home, ".sound.lock"), JSON.stringify({ pid: child.pid }));
  try {
    await expect(Promise.resolve().then(() => forget(home, one!.link!))).rejects.toBeInstanceOf(BusyError);
    expect(db.prepare("SELECT id FROM episodes WHERE id=?").get(one!.id!)).toBeDefined();
    expect(fs.readFileSync(path.join(scratch, "words.json"), "utf8")).toBe("made-up words");
  } finally { child.kill("SIGKILL"); await done; }
});

it("rolled-back publication removes only the archive it just created", async () => {
  addFolder(home, folder, "archive");
  db.exec("CREATE TRIGGER reject_sound BEFORE INSERT ON passages BEGIN SELECT RAISE(FAIL, 'database or disk is full'); END");
  const report = await syncIntake(home);
  expect(report.failed).toHaveLength(1);
  expect(fs.readdirSync(path.join(home, "files"))).toEqual([]);
  expect(db.prepare("SELECT id FROM episodes WHERE source='transcript'").all()).toEqual([]);
});

it("backup contention preserves progress with a retry message", async () => {
  const record = await import("../record.ts");
  const { BusyError } = await import("../lock.ts");
  vi.spyOn(record, "write").mockImplementation(() => { throw new BusyError({ what: "backup", pid: process.pid, since: new Date().toISOString() }); });
  const report = await syncIntake(home);
  expect(report.failed[0]?.why).toMatch(/busy.*try again soon/i);
  expect(fs.readdirSync(home).filter(n => n.startsWith(".speech-"))).toHaveLength(1);
  expect(fs.readdirSync(home).filter(n => n.startsWith(".pending-sound-"))).toHaveLength(1);
});

it("restore keeps the machine's speech model and tools in place", async () => {
  const { makeBackup, restoreBackup } = await import("../backup.ts");
  const backup = path.join(root, "copy.sosia");
  await makeBackup({ home, to: backup });
  const tools = path.join(home, "tools"); fs.mkdirSync(tools);
  fs.writeFileSync(path.join(tools, "reader"), "machine tool");
  db.close();
  try { await restoreBackup({ home, file: backup, replace: true }); }
  finally { db = new DatabaseSync(twinDbPath(home)); }
  expect(fs.readFileSync(path.join(home, "speech.bin"), "utf8")).toBe("local");
  expect(fs.readFileSync(path.join(tools, "reader"), "utf8")).toBe("machine tool");
});

it.each([0, -1, 1.5, NaN, Infinity, "1", null, undefined])("invalid pid %s is not alive", async pid => {
  const { alive } = await import("../material/sound-worker.ts");
  expect(alive(pid as number)).toBe(false);
});

it("forget cancellation keeps a queued Read now without a refusal error", async () => {
  const { startIntakeRead, finishIntakeRead, intakeStatus } = await import("../intake.ts");
  const { forget, prepareSoundForget } = await import("../forget.ts");
  const worker = await import("../material/sound-worker.ts");
  const [one] = (await syncIntake(home)).added;
  tool("whisper-cli", `while [ "$1" != "-of" ]; do shift; done; echo '{"transcription":[{"offsets":{"from":0},"text":"Different words for the new recording"}]}' > "$2.json"`);
  const file = path.join(fs.realpathSync(folder), "call.mov");
  worker.trackSound(home, file, fs.statSync(file), true, createHash("sha256").update("made up").digest("hex"));
  addFolder(home, folder, "archive");
  // Pause the archive copy, with a real job/controller, after the source is known.
  const original = worker.stageSoundArchive;
  let entered!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; });
  vi.spyOn(worker, "stageSoundArchive").mockImplementationOnce(async (source, work) => {
    entered();
    const { local: runLocal } = worker;
    await runLocal(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
    return original(source, work);
  });
  startIntakeRead(home, { resume: true }); await ready;
  fs.writeFileSync(path.join(folder, "new.wav"), "new made-up file");
  startIntakeRead(home);
  await prepareSoundForget(home, one!.link!);
  forget(home, one!.link!);
  await finishIntakeRead(home);
  expect(intakeStatus(home).error).toBeNull();
  expect(intakeStatus(home).report?.added).toMatchObject([{ name: "new.wav" }]);
});

it.each([{ SOSIA_DESKTOP: "1" }, { SOSIA_CLOSE_ON_EOF: "1" }, {}])("stdin EOF without explicit desktop opt-in leaves server running: %j", async flags => {
  const launch = pathToFileURL(path.resolve("src/app/launch.ts")).href;
  const app = spawn(process.execPath, ["--input-type=module", "-e",
    `import { launch } from ${JSON.stringify(launch)}; await launch({ home: ${JSON.stringify(home)}, background: true, env: ${JSON.stringify({ ...flags, LOCAL_NAMES_DIR: path.join(root, "names"), XDG_DATA_HOME: path.join(root, "data") })} });`],
    { env: { ...process.env }, stdio: ["pipe", "pipe", "pipe"] });
  let output = ""; app.stdout.on("data", b => { output += b; }); app.stderr.resume();
  const done = new Promise<void>(resolve => app.once("close", () => resolve()));
  try {
    await vi.waitFor(() => expect(output).toMatch(/READY|running in the background/), { timeout: 5000 });
    app.stdin.end();
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(app.exitCode).toBeNull(); expect(app.signalCode).toBeNull();
  } finally { app.kill("SIGTERM"); await done; }
});

it("publication waits for the automatic backup before taking the write lock", async () => {
  const backup = await import("../automatic-backup.ts");
  const { takeLock } = await import("../lock.ts");
  let waiting!: () => void, finish!: () => void;
  const reached = new Promise<void>(resolve => { waiting = resolve; });
  const held = new Promise<void>(resolve => { finish = resolve; });
  let release: (() => void) | undefined;
  vi.spyOn(backup, "backupLetsGo").mockImplementation(async () => {
    release = takeLock(home, "backup"); waiting(); await held;
  });
  const reading = syncIntake(home);
  try {
    await reached;
    expect(db.prepare("SELECT id FROM episodes WHERE source='transcript'").all()).toEqual([]);
    release!(); release = undefined; finish();
    expect((await reading).added).toHaveLength(1);
  } finally { release?.(); finish(); await reading; }
});
