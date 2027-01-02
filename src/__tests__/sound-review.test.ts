import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { clearHalfMade } from "../first-run.ts";
import { createHash } from "node:crypto";
import { Session } from "../app/launch.ts";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { makeDemo } from "../demo.ts";
import { twinDbPath } from "../home.ts";
import { addFolder, syncIntake, refuseFolder, resumeSound } from "../intake.ts";
import { nameSpeaker } from "../record.ts";
import { open } from "../twin.ts";
import { startServer } from "../app/server.ts";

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


it("cleans dead-process scratch at startup (review 1)", () => {
  const scratch = path.join(home, ".decode-2147483647-dead");
  fs.mkdirSync(scratch); fs.writeFileSync(path.join(scratch, "words.json"), "private made-up words");
  clearHalfMade(home);
  expect(fs.existsSync(scratch)).toBe(false);
});

it("does not merge unrelated words at the same time and length (review 2)", async () => {
  db.exec(`UPDATE episodes SET occurred_at='2026-06-01T11:00:00Z', metadata='{"durationSeconds":65}' WHERE id=1`);
  expect((await syncIntake(home)).added).toMatchObject([{ added: true }]);
});

it("queues concurrent readers without duplicate decoding or false failures (review 3)", async () => {
  tool("ffmpeg", `echo run >> "${root}/runs"; sleep 0.1; for out do :; done; printf "%064d" 0 > "$out"`);
  const reports = await Promise.all([syncIntake(home), syncIntake(home)]);
  expect(reports.flatMap(r => r.failed)).toEqual([]);
  expect(reports.flatMap(r => r.added)).toHaveLength(1);
  expect(fs.readFileSync(path.join(root, "runs"), "utf8").trim().split("\n")).toHaveLength(1);
});

it("close waits for cancellation and removes active scratch (review 4)", async () => {
  tool("whisper-cli", `echo $$ > "${root}/child"; exec sleep 20`);
  const server = await startServer({ home, session: new Session(), demoHome: path.join(root, "demo") });
  // A pending startup job, as if the app had been interrupted.
  fs.unlinkSync(path.join(home, "speech.bin"));
  await syncIntake(home);
  fs.writeFileSync(path.join(home, "speech.bin"), "local");
  await server.close();
  const restarted = await startServer({ home, session: new Session(), demoHome: path.join(root, "demo") });
  try {
    await vi.waitFor(() => expect(fs.existsSync(path.join(root, "child"))).toBe(true));
    const pid = Number(fs.readFileSync(path.join(root, "child"), "utf8"));
    const before = Date.now();
    await restarted.close();
    expect(Date.now() - before).toBeLessThan(5000);
    expect(() => process.kill(pid, 0)).toThrow();
    expect(fs.readdirSync(home).filter(n => n.startsWith(".decode-"))).toEqual([]);
  } finally { await restarted.close(); }
});

it("rejects same-size same-time edits and deletes contaminated progress (review 5)", async () => {
  const file = path.join(folder, "call.mov");
  const stat = fs.statSync(file);
  // Whole-second time survives restoration exactly.
  fs.utimesSync(file, stat.atime, 1780000000);
  fs.writeFileSync(path.join(root, "reference"), "reference");
  fs.utimesSync(path.join(root, "reference"), stat.atime, 1780000000);
  tool("whisper-cli", `printf 'changed' > "${file}"
touch -r "${root}/reference" "${file}"
while [ "$1" != "-of" ]; do shift; done
echo '{"transcription":[{"offsets":{"from":0},"text":"Made up words"}]}' > "$2.json"`);
  const report = await syncIntake(home);
  expect(report.added).toEqual([]);
  expect(report.failed[0]?.why).toMatch(/changed/i);
  expect(fs.readdirSync(home).filter(n => n.startsWith(".speech-"))).toEqual([]);
});

it("lists every missing prerequisite in one plain checklist (review 6)", async () => {
  // Hide tools in every lookup directory, including Homebrew outside PATH.
  const access = fs.accessSync;
  vi.spyOn(fs, "accessSync").mockImplementation((file, mode) => {
    if (mode === fs.constants.X_OK && /^(ffprobe|ffmpeg|whisper-cli)(\.exe)?$/.test(path.basename(String(file)))) {
      throw Object.assign(new Error("Unavailable test tool"), { code: "ENOENT" });
    }
    return access(file, mode);
  });
  for (const name of ["ffprobe", "ffmpeg", "whisper-cli"]) fs.unlinkSync(path.join(root, name));
  vi.stubEnv("PATH", root);
  fs.unlinkSync(path.join(home, "speech.bin"));
  const report = await syncIntake(home);
  expect(report.failed[0]?.why).toContain("FFmpeg");
  expect(report.failed[0]?.why).toContain("whisper");
  expect(report.failed[0]?.why).toContain(path.join(home, "speech.bin"));
});

it("drops pending progress when a folder is refused (review 1)", async () => {
  fs.unlinkSync(path.join(home, "speech.bin"));
  await syncIntake(home);
  const hash = createHash("sha256").update("made up").digest("hex");
  fs.writeFileSync(path.join(home, ".speech-" + hash + ".json"), '{"next":300,"turns":[]}');
  refuseFolder(home, folder);
  expect(fs.readdirSync(home).filter(n => /^\.(speech|pending-sound)-/.test(n))).toEqual([]);
  await resumeSound(home);
  expect(fs.readdirSync(home).filter(n => /^\.(speech|pending-sound)-/.test(n))).toEqual([]);
});

it("does not retry a video without a sound track on restart (small 1 and 2)", async () => {
  tool("ffprobe", `echo probe >> "${root}/probes"; echo '{"streams":[],"format":{"duration":"65"}}'`);
  expect((await syncIntake(home)).failed[0]?.why).toContain("no sound track");
  await resumeSound(home);
  await syncIntake(home);
  expect(fs.readFileSync(path.join(root, "probes"), "utf8").trim()).toBe("probe");
});

it("matches only agreeing opening words and never attaches two different sound files", async () => {
  const opening = "The made up pottery club is testing twelve different clay bowls today";
  db.prepare("UPDATE episodes SET occurred_at=?, metadata=?, body=? WHERE id=1").run(
    "2026-06-01T11:00:00Z", '{"durationSeconds":65}', "## Transcript\n- [00:00] **Made Up Guest:** " + opening);
  tool("whisper-cli", `while [ "$1" != "-of" ]; do shift; done
echo '{"transcription":[{"offsets":{"from":0},"text":"${opening}"}]}' > "$2.json"`);
  expect((await syncIntake(home)).added).toMatchObject([{ id: 1, added: false }]);
  fs.writeFileSync(path.join(folder, "another.wav"), "another made up file");
  expect((await syncIntake(home)).added).toMatchObject([{ added: true }]);
});

it("finds private tools without PATH and accepts the exact chunk boundary", async () => {
  const tools = path.join(home, "tools"); fs.mkdirSync(tools);
  tool("whisper-cli", `while [ "$1" != "-of" ]; do shift; done
echo '{"transcription":[{"offsets":{"from":300000},"text":"Words at the boundary"}]}' > "$2.json"`);
  for (const name of ["ffprobe", "ffmpeg", "whisper-cli"]) fs.renameSync(path.join(root, name), path.join(tools, name));
  vi.stubEnv("PATH", "");
  expect((await syncIntake(home)).added).toHaveLength(1);
});

it("skips header-only audio chunks without starting whisper", async () => {
  tool("ffmpeg", 'for out do :; done; printf "%044d" 0 > "$out"');
  tool("whisper-cli", `echo wrong > "${root}/should-not-run"; exit 1`);
  expect((await syncIntake(home)).failed[0]?.why).toContain("No speech");
  expect(fs.existsSync(path.join(root, "should-not-run"))).toBe(false);
  await resumeSound(home);
  expect(fs.readdirSync(home).filter(n => /^\.(speech|pending-sound)-/.test(n))).toEqual([]);
});

it("removes obsolete progress when the pending file is gone", async () => {
  fs.unlinkSync(path.join(home, "speech.bin"));
  await syncIntake(home);
  const hash = createHash("sha256").update("made up").digest("hex");
  fs.writeFileSync(path.join(home, ".speech-" + hash + ".json"), '{"next":300,"turns":[]}');
  fs.unlinkSync(path.join(folder, "call.mov"));
  await resumeSound(home);
  expect(fs.readdirSync(home).filter(n => /^\.(speech|pending-sound)-/.test(n))).toEqual([]);
});

function readerProcess() {
  const child = spawn(process.execPath, ["src/cli.ts", "intake", "sync", "--home", home],
    { env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "", errors = "";
  child.stdout.on("data", b => { output += b; });
  child.stderr.on("data", b => { errors += b; });
  const done = new Promise<{ code: number | null; signal: string | null; output: string; errors: string }>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal, output, errors }));
  });
  return { child, done };
}

it("queues separate processes and takes over a dead process's sound lock", async () => {
  fs.writeFileSync(path.join(home, ".sound.lock"), JSON.stringify({ pid: 2147483647, token: "dead" }));
  tool("ffmpeg", `echo run >> "${root}/runs"; sleep 0.2; for out do :; done; printf "%064d" 0 > "$out"`);
  const first = readerProcess(), second = readerProcess();
  const results = await Promise.all([first.done, second.done]);
  expect(results.map(r => [r.code, r.errors.replace(/\(node:.*?\).*?\n/g, "")])).toEqual([[0, ""], [0, ""]]);
  const reports = results.map(r => JSON.parse(r.output));
  expect(reports.flatMap(r => r.failed)).toEqual([]);
  expect(reports.flatMap(r => r.added)).toHaveLength(1);
  expect(fs.readFileSync(path.join(root, "runs"), "utf8").trim()).toBe("run");
  expect(fs.existsSync(path.join(home, ".sound.lock"))).toBe(false);
});

it("SIGTERM joins a child that ignores TERM before exiting and removes scratch", async () => {
  // Node stand-in, no grandchildren: TERM is deliberately ignored.
  const script = path.join(root, "slow.cjs");
  fs.writeFileSync(script, `require("node:fs").writeFileSync(${JSON.stringify(path.join(root, "child"))}, String(process.pid)); process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);`);
  tool("whisper-cli", `exec "${process.execPath}" "${script}"`);
  const reader = readerProcess();
  try {
    await vi.waitFor(() => expect(fs.existsSync(path.join(root, "child"))).toBe(true), { timeout: 5000 });
    const pid = Number(fs.readFileSync(path.join(root, "child"), "utf8"));
    reader.child.kill("SIGTERM");
    expect((await reader.done).code).toBe(143);
    expect(() => process.kill(pid, 0)).toThrow();
    expect(fs.readdirSync(home).filter(n => n.startsWith(".decode-"))).toEqual([]);
  } finally { reader.child.kill("SIGKILL"); await reader.done; }
});

it("desktop close gives a stubborn speech child time to stop", async () => {
  fs.unlinkSync(path.join(home, "speech.bin"));
  await syncIntake(home);
  fs.writeFileSync(path.join(home, "speech.bin"), "local");
  const script = path.join(root, "desktop-speech.cjs");
  fs.writeFileSync(script, `require("node:fs").writeFileSync(${JSON.stringify(path.join(root, "child"))}, String(process.pid)); process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);`);
  tool("whisper-cli", `exec "${process.execPath}" "${script}"`);
  const launch = pathToFileURL(path.resolve("src/app/launch.ts")).href;
  const app = spawn(process.execPath, ["--input-type=module", "-e",
    `import { launch } from ${JSON.stringify(launch)}; await launch({ home: ${JSON.stringify(home)}, env: ${JSON.stringify({ SOSIA_DESKTOP: "1", LOCAL_NAMES_DIR: path.join(root, "names"), XDG_DATA_HOME: path.join(root, "data") })} });`],
    { env: { ...process.env }, stdio: ["pipe", "ignore", "pipe"] });
  const done = new Promise<void>(resolve => app.once("close", () => resolve()));
  let pid: number | undefined;
  try {
    await vi.waitFor(() => expect(fs.existsSync(path.join(root, "child"))).toBe(true), { timeout: 5000 });
    pid = Number(fs.readFileSync(path.join(root, "child"), "utf8"));
    app.kill("SIGTERM");
    await vi.waitFor(() => expect(app.exitCode !== null || app.signalCode !== null).toBe(true), { timeout: 4000 });
    expect(() => process.kill(pid!, 0)).toThrow();
    expect(fs.readdirSync(home).filter(n => n.startsWith(".decode-"))).toEqual([]);
  } finally {
    app.kill("SIGKILL");
    if (pid) { try { process.kill(pid, "SIGKILL"); } catch {} }
    await done;
  }
});

it("archives privately without holding the twin's write lock", async () => {
  const { lockHolder } = await import("../lock.ts");
  addFolder(home, folder, "archive");
  const original = fs.createWriteStream;
  const spy = vi.spyOn(fs, "createWriteStream").mockImplementation((file, opts) => {
    if (String(file).endsWith("/archive")) {
      expect(lockHolder(home)).toBeNull();
      expect(opts).toMatchObject({ flags: "wx", mode: 0o600 });
    }
    return original(file, opts);
  });
  try {
    const [one] = (await syncIntake(home)).added;
    expect(one).toBeDefined();
    const kept = db.prepare("SELECT file_path FROM episodes WHERE id=?").get(one!.id!)!;
    const file = path.join(home, "files", String(kept.file_path));
    expect(fs.readFileSync(file, "utf8")).toBe("made up");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  } finally { spy.mockRestore(); }
});

it("forget removes pending work and rejects the original even without an archive", async () => {
  const { forget } = await import("../forget.ts");
  const [one] = (await syncIntake(home)).added;
  const hash = createHash("sha256").update("made up").digest("hex");
  const marker = path.join(home, ".pending-sound-" + createHash("sha256").update(path.join(folder, "call.mov")).digest("hex"));
  fs.writeFileSync(marker, JSON.stringify({ hash }));
  fs.writeFileSync(path.join(home, ".speech-" + hash + ".json"), '{"next":300,"turns":[]}');
  await forget(home, one!.link!);
  expect(fs.readdirSync(home).filter(n => /^\.(speech|pending-sound)-/.test(n))).toEqual([]);
  fs.utimesSync(path.join(folder, "call.mov"), new Date(), new Date());
  expect((await syncIntake(home)).added).toEqual([]);
  expect(fs.readdirSync(home).filter(n => /^\.(speech|pending-sound)-/.test(n))).toEqual([]);
});

it("Read now answers while decoding and device mutations remain available", async () => {
  tool("whisper-cli", `echo $$ > "${root}/child"; exec sleep 20`);
  const session = new Session();
  const server = await startServer({ home, session, demoHome: path.join(root, "demo") });
  const origin = server.url.replace(/\/$/, "");
  const trade = await fetch(origin + "/api/start", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
  const { key } = await trade.json() as { key: string };
  const headers = { origin, authorization: "Bearer " + key };
  try {
    const started = Date.now();
    const response = await fetch(origin + "/api/intake/sync", { method: "POST", headers });
    expect(response.status).toBe(202);
    expect(Date.now() - started).toBeLessThan(2000);
    await vi.waitFor(() => expect(fs.existsSync(path.join(root, "child"))).toBe(true));
    const status = await fetch(origin + "/api/intake/status", { headers }).then(r => r.json());
    expect(status).toMatchObject({ running: true, file: "call.mov", at: 0 });
    const device = await fetch(origin + "/api/devices/code", { method: "POST", headers, signal: AbortSignal.timeout(2000) });
    expect(device.status).toBe(409); // Device setup is absent; the mutation was not queued behind speech.
  } finally { await server.close(); }
});
