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


it("desktop shutdown cannot write to a full control pipe before kill", () => {
  const rust = fs.readFileSync("desktop/src/lib.rs", "utf8");
  const stop = rust.slice(rust.indexOf("fn stop_server("), rust.indexOf("fn start(", rust.indexOf("fn stop_server(")));
  expect(stop).toContain("drop(child.stdin.take())");
  expect(stop).not.toContain(".write_all(");
  expect(stop).not.toContain(".flush(");
  expect(rust).toContain(".stdin(if cfg!(windows) || (handle.is_some() && restart_package().is_some())");
});

it("worker leaves signal ownership to its caller", async () => {
  const { soundQueue } = await import("../material/sound-worker.ts");
  const before = [process.listeners("SIGINT"), process.listeners("SIGTERM")];
  await soundQueue(home, async () => {
    expect([process.listeners("SIGINT"), process.listeners("SIGTERM")]).toEqual(before);
  });
});

it("unreadable source discards old words before hash and reports only once", async () => {
  fs.unlinkSync(path.join(home, "speech.bin"));
  await syncIntake(home);
  const hash = createHash("sha256").update("made up").digest("hex");
  fs.writeFileSync(path.join(home, ".speech-" + hash + ".json"), '{"next":300,"turns":[]}');
  const file = path.join(folder, "call.mov");
  fs.chmodSync(file, 0);
  try {
    expect((await syncIntake(home)).failed).toHaveLength(1);
    expect(fs.readdirSync(home).filter(n => /^\.(speech|pending-sound)-/.test(n))).toEqual([]);
    expect((await syncIntake(home)).failed).toEqual([]);
  } finally { fs.chmodSync(file, 0o600); }
  fs.writeFileSync(path.join(home, "speech.bin"), "local");
  expect((await syncIntake(home)).added).toHaveLength(1);
});

it("checks forgotten prints inside the publication lock", async () => {
  const record = await import("../record.ts");
  const { addForgotten, openChoices } = await import("../choices.ts");
  const hash = createHash("sha256").update("made up").digest("hex");
  const original = record.write;
  vi.spyOn(record, "write").mockImplementation((where, work) => {
    // Another process forgot after the last pre-lock check.
    const choices = openChoices(where);
    try { addForgotten(choices, "recording", [hash]); } finally { choices.close(); }
    return original(where, work);
  });
  addFolder(home, folder, "archive");
  expect((await syncIntake(home)).added).toEqual([]);
  expect(db.prepare("SELECT id FROM episodes WHERE external_id=?").get(hash)).toBeUndefined();
  expect(fs.existsSync(path.join(home, "files", hash + ".mov"))).toBe(false);
});

it("forgets only after the matching worker has finished cleanup", async () => {
  const { forget, prepareSoundForget } = await import("../forget.ts");
  const worker = await import("../material/sound-worker.ts");
  const [one] = (await syncIntake(home)).added;
  const file = path.join(folder, "call.mov"), hash = createHash("sha256").update("made up").digest("hex");
  let started!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  let cleaned = false;
  const running = worker.soundQueue(home, async () => {
    worker.soundPosition(file, 0);
    worker.trackSound(home, file, fs.statSync(file), false, hash);
    started();
    const { local: runLocal } = worker;
    try { await runLocal(process.execPath, ["-e", "setInterval(() => {}, 1000)"]); }
    finally {
      await new Promise(resolve => setTimeout(resolve, 50));
      worker.privateJson(worker.speechPath(home, hash), { next: 300, turns: [] });
      cleaned = true;
    }
  }).catch(() => {});
  await ready;
  try {
    await prepareSoundForget(home, one!.link!);
    forget(home, one!.link!);
    expect(cleaned).toBe(true);
    expect(fs.readdirSync(home).filter(n => /^\.(speech|pending-sound)-/.test(n))).toEqual([]);
  } finally { await worker.stopSound(home); await running; }
});

it.each(["", "{", '{"pid":null}', '{"pid":-1}'])("recovers an old invalid lock %j", async raw => {
  const { soundQueue } = await import("../material/sound-worker.ts");
  const file = path.join(home, ".sound.lock");
  fs.writeFileSync(file, raw); fs.utimesSync(file, 1, 1);
  expect(await soundQueue(home, async () => "acquired", AbortSignal.timeout(1500))).toBe("acquired");
});

it("recovers an invalid stale reaper without stealing a fresh or live lock", async () => {
  const { soundQueue } = await import("../material/sound-worker.ts");
  const file = path.join(home, ".sound.lock"), reap = file + ".reap-2147483647";
  fs.writeFileSync(file, JSON.stringify({ pid: 2147483647 }));
  fs.writeFileSync(reap, "{"); fs.utimesSync(reap, 1, 1);
  await soundQueue(home, async () => {}, AbortSignal.timeout(1500));
  for (const raw of ["", JSON.stringify({ pid: process.pid })]) {
    fs.writeFileSync(file, raw);
    await expect(soundQueue(home, async () => {}, AbortSignal.timeout(150))).rejects.toThrow();
    expect(fs.readFileSync(file, "utf8")).toBe(raw);
  }
});

it("limits automatic tries to three and Read now starts a fresh budget", async () => {
  tool("whisper-cli", `echo run >> "${root}/runs"; exit 1`);
  await syncIntake(home);
  for (let n = 0; n < 6; n++) await resumeSound(home);
  expect(fs.readFileSync(path.join(root, "runs"), "utf8").trim().split("\n")).toHaveLength(4);
  const { startIntakeRead, finishIntakeRead } = await import("../intake.ts");
  startIntakeRead(home); await finishIntakeRead(home);
  expect(fs.readFileSync(path.join(root, "runs"), "utf8").trim().split("\n")).toHaveLength(5);
});

it.each(["{", "null", '{"transcription":{}}', '{"transcription":[null]}'])("invalid speech output stops retries: %s", async raw => {
  tool("whisper-cli", `echo run >> "${root}/runs"; while [ "$1" != "-of" ]; do shift; done; printf '%s' '${raw}' > "$2.json"`);
  expect((await syncIntake(home)).failed).toHaveLength(1);
  expect((await resumeSound(home))?.failed).toEqual([]);
  expect(fs.readFileSync(path.join(root, "runs"), "utf8").trim()).toBe("run");
  expect(fs.readdirSync(home).filter(n => /^\.(speech|pending-sound)-/.test(n))).toEqual([]);
});

it("corrupt pending state cannot fail intake or folder choices", async () => {
  const { pendingSound } = await import("../material/sound-worker.ts");
  const marker = pendingSound(home, path.join(folder, "call.mov"));
  fs.writeFileSync(marker, "{");
  expect((await syncIntake(home)).added).toHaveLength(1);
  fs.writeFileSync(marker, "{");
  expect(() => refuseFolder(home, folder)).not.toThrow();
  expect(fs.existsSync(marker)).toBe(false);
});

it("external refusal leaves no failed stamp and allow reads an unchanged file", async () => {
  const { allowFolder, INTAKE_FILE } = await import("../intake.ts");
  tool("whisper-cli", `echo $$ > "${root}/child"; sleep 0.3; while [ "$1" != "-of" ]; do shift; done; echo '{"transcription":[{"offsets":{"from":0},"text":"Made up words"}]}' > "$2.json"`);
  const reading = syncIntake(home);
  await vi.waitFor(() => expect(fs.existsSync(path.join(root, "child"))).toBe(true));
  // A different process changed the list; it cannot abort our controller.
  fs.writeFileSync(path.join(home, INTAKE_FILE), JSON.stringify({ folders: [{ path: folder, as: "recordings" }], refuse: [folder] }));
  expect((await reading).failed).toEqual([]);
  allowFolder(home, folder);
  expect((await syncIntake(home)).added).toHaveLength(1);
});

it("a file disappearing after directory listing fails alone", async () => {
  const original = fs.lstatSync;
  const file = path.join(fs.realpathSync(folder), "call.mov");
  fs.writeFileSync(path.join(folder, "other.wav"), "another file");
  vi.spyOn(fs, "lstatSync").mockImplementation(((name: fs.PathLike, opts?: unknown) => {
    if (String(name) === file) throw Object.assign(new Error("gone"), { code: "ENOENT" });
    return original(name, opts as never);
  }) as typeof fs.lstatSync);
  const report = await syncIntake(home);
  expect(report.failed).toHaveLength(1);
  expect(report.added).toHaveLength(1);
});

it("Read now queues a full scan behind resume and aliases share status", async () => {
  const { startIntakeRead, finishIntakeRead, intakeStatus } = await import("../intake.ts");
  fs.unlinkSync(path.join(home, "speech.bin")); await syncIntake(home);
  fs.writeFileSync(path.join(home, "speech.bin"), "local");
  tool("whisper-cli", `echo $$ > "${root}/child"; sleep 0.2; while [ "$1" != "-of" ]; do shift; done; echo '{"transcription":[{"offsets":{"from":0},"text":"Made up words"}]}' > "$2.json"`);
  startIntakeRead(home, { resume: true });
  await vi.waitFor(() => expect(fs.existsSync(path.join(root, "child"))).toBe(true));
  fs.writeFileSync(path.join(folder, "new.wav"), "new file");
  const alias = path.relative(process.cwd(), home);
  startIntakeRead(alias);
  await finishIntakeRead(alias);
  expect(intakeStatus(alias)).toEqual(intakeStatus(home));
  expect(intakeStatus(home).report?.added).toMatchObject([{ name: "new.wav" }]);
});

it("does not prescribe a model download when the model is present", async () => {
  fs.unlinkSync(path.join(root, "whisper-cli"));
  vi.stubEnv("PATH", root);
  expect((await syncIntake(home)).failed[0]?.why).not.toContain("Get a GGML");
});

it("SIGTERM after a later Read now completes launch cleanup and unregisters", async () => {
  const script = path.join(root, "speech.cjs");
  fs.writeFileSync(script, `require("node:fs").writeFileSync(${JSON.stringify(path.join(root, "child"))}, String(process.pid)); process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);`);
  tool("whisper-cli", `exec "${process.execPath}" "${script}"`);
  const launch = pathToFileURL(path.resolve("src/app/launch.ts")).href;
  const names = path.join(root, "names"), returned = path.join(root, "returned");
  const app = spawn(process.execPath, ["--input-type=module", "-e",
    `import fs from "node:fs"; import { launch } from ${JSON.stringify(launch)}; await launch({ home: ${JSON.stringify(home)}, env: ${JSON.stringify({ SOSIA_DESKTOP: "1", LOCAL_NAMES_DIR: names, XDG_DATA_HOME: path.join(root, "data") })} }); fs.writeFileSync(${JSON.stringify(returned)}, "closed");`],
    { env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  app.stdout.on("data", bytes => { output += bytes; });
  app.stderr.resume();
  const done = new Promise<void>(resolve => app.once("close", () => resolve()));
  let pid: number | undefined;
  try {
    await vi.waitFor(() => expect(output).toContain("SOSIA_DESKTOP_READY "), { timeout: 5000 });
    const address = new URL(output.match(/SOSIA_DESKTOP_READY (\S+)/)![1]!);
    const origin = address.origin;
    const response = await fetch(origin + "/api/start", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: address.hash.slice(1) }) });
    const { key } = await response.json() as { key: string };
    expect(response.status).toBe(200);
    expect((await fetch(origin + "/api/intake/sync", { method: "POST", headers: { origin, authorization: "Bearer " + key } })).status).toBe(202);
    await vi.waitFor(() => expect(fs.existsSync(path.join(root, "child"))).toBe(true), { timeout: 5000 });
    pid = Number(fs.readFileSync(path.join(root, "child"), "utf8"));
    app.kill("SIGTERM");
    await vi.waitFor(() => expect(app.exitCode !== null || app.signalCode !== null).toBe(true), { timeout: 5000 });
    expect(app.exitCode).toBe(0);
    expect(fs.existsSync(returned)).toBe(true);
    expect(fs.readdirSync(names).filter(n => n.endsWith(".json"))).toEqual([]);
    expect(() => process.kill(pid!, 0)).toThrow();
    expect(fs.readdirSync(home).filter(n => n.startsWith(".decode-"))).toEqual([]);
  } finally {
    app.kill("SIGKILL");
    if (pid) { try { process.kill(pid, "SIGKILL"); } catch {} }
    await done;
  }
});

it("direct sound reads discard old progress when hashing is denied", async () => {
  const { addSound } = await import("../material/sound.ts");
  const { trackSound, speechPath } = await import("../material/sound-worker.ts");
  const file = path.join(folder, "call.mov"), hash = createHash("sha256").update("made up").digest("hex");
  const marker = trackSound(home, file, fs.statSync(file), false, hash);
  fs.writeFileSync(speechPath(home, hash), '{"next":300,"turns":[]}');
  fs.chmodSync(file, 0);
  try { await expect(addSound(home, file, fs.statSync(file), false, new Date().toISOString())).rejects.toMatchObject({ code: "EACCES" }); }
  finally { fs.chmodSync(file, 0o600); }
  expect(fs.existsSync(marker)).toBe(false);
  expect(fs.existsSync(speechPath(home, hash))).toBe(false);
});

it.each(["{", "null", '{"streams":[null]}', '{"streams":{}}'])("invalid probe output is not retried: %s", async raw => {
  tool("ffprobe", `echo run >> "${root}/runs"; printf '%s' '${raw}'`);
  expect((await syncIntake(home)).failed).toHaveLength(1);
  expect((await resumeSound(home))?.failed).toEqual([]);
  expect(fs.readFileSync(path.join(root, "runs"), "utf8").trim()).toBe("run");
});
