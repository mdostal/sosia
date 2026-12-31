import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

import { makeBackup } from "../backup.ts";
import { makeOwnTwin } from "../first-run.ts";
import { addSound } from "../material/sound.ts";
import { speechTools } from "../material/sound-worker.ts";
import {
  cleanSpeechSetupScratch,
  DEFAULT_SPEECH_MANIFEST,
  speechSetupStatus,
  startSpeechSetup,
  stopSpeechSetup,
  waitForSpeechSetup,
  type SpeechManifest,
} from "../material/speech-setup.ts";

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

const tmpDirs: string[] = [];
const servers: http.Server[] = [];

function makeTempHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-speech-setup-"));
  tmpDirs.push(dir);
  makeOwnTwin(dir, "Morgan Ellis");
  return dir;
}

function startStaticServer(routes: Record<string, Buffer | ((req: http.IncomingMessage, res: http.ServerResponse) => void)>): Promise<{ url: string; hits: string[] }> {
  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    const pathname = req.url ?? "/";
    hits.push(pathname);
    const handler = routes[pathname];
    if (!handler) {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    if (typeof handler === "function") {
      handler(req, res);
      return;
    }
    res.statusCode = 200;
    res.setHeader("content-length", String(handler.length));
    res.end(handler);
  });
  servers.push(server);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      resolve({ url: `http://127.0.0.1:${addr.port}`, hits });
    });
  });
}

afterEach(async () => {
  for (const s of servers.splice(0)) {
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("speech-setup (PANT-4741)", () => {
  it("default manifest has pinned SHA-256 checksums and no NVIDIA or CUDA packages", () => {
    for (const [key, entries] of Object.entries(DEFAULT_SPEECH_MANIFEST.platforms)) {
      for (const entry of entries) {
        expect(entry.sha256, `${key}/${entry.id}`).toMatch(/^[a-f0-9]{64}$/);
        expect(entry.name.toLowerCase()).not.toContain("cuda");
        expect(entry.name.toLowerCase()).not.toContain("nvidia");
        expect(entry.url.toLowerCase()).not.toContain("cuda");
        expect(entry.url.toLowerCase()).not.toContain("nvidia");
        expect(entry.licence.length).toBeGreaterThan(0);
        expect(entry.sizeBytes).toBeGreaterThan(0);
      }
    }
  });

  it("keeps the licence of what Sosia builds, and says where its source is", () => {
    const kept = DEFAULT_SPEECH_MANIFEST.platforms["darwin-arm64"]!.flatMap((entry) => (entry.extract ?? []).map((rule) => rule.target));
    expect(kept).toEqual(expect.arrayContaining(["LICENSE-whisper.cpp", "COPYING.LGPLv2.1", "SOURCE-ffmpeg.txt"]));
  });

  it("Apple silicon has pinned tools and no Homebrew step; Windows says it was not tried", () => {
    const home = makeTempHome();
    const mac = speechSetupStatus(home, { otherDirs: [], platform: "darwin", arch: "arm64" });
    expect(mac.manualSteps).toEqual([]);
    expect(mac.notTried).toBeNull();
    expect(mac.items.map((item) => item.id)).toEqual(["whisper", "model", "ffmpeg"]);
    expect(mac.items.every((item) => item.licence.length > 0 && item.sha256.length === 64)).toBe(true);
    expect(mac.items.find((item) => item.id === "ffmpeg")?.licence).toBe("LGPL-2.1+");
    expect(mac.totalBytes).toBe(mac.items.reduce((sum, item) => sum + item.sizeBytes, 0));

    const intel = speechSetupStatus(home, { otherDirs: [], platform: "darwin", arch: "x64" });
    expect(intel.manualSteps.join(" ")).toMatch(/brew install ffmpeg whisper-cpp/);

    const windows = speechSetupStatus(home, { otherDirs: [], platform: "win32", arch: "x64" });
    expect(windows.notTried).toBe("This Windows path has not been tried on a real Windows computer.");
    expect(windows.items.map((item) => item.id)).toEqual(["whisper", "model", "ffmpeg"]);
  });

  it("downloads nothing until the owner clicks, then installs into tools/ and transcribes a made-up recording", async () => {
    const home = makeTempHome();
    const fakeFfprobe = Buffer.from(
      `#!/usr/bin/env node\nconsole.log(JSON.stringify({ streams: [{ codec_type: "audio" }], format: { duration: "5.0" } }));\n`,
    );
    const fakeFfmpeg = Buffer.from(
      `#!/usr/bin/env node\nconst fs = require("node:fs");\nconst out = process.argv[process.argv.length - 1];\nfs.writeFileSync(out, Buffer.alloc(64, 1));\n`,
    );
    const fakeWhisper = Buffer.from(
      `#!/usr/bin/env node\nconst fs = require("node:fs");\nconst ofIdx = process.argv.indexOf("-of");\nconst out = process.argv[ofIdx + 1] + ".json";\nfs.writeFileSync(out, JSON.stringify({ transcription: [{ offsets: { from: 0 }, text: "Made up recording about pottery and woodworking." }] }));\n`,
    );
    const fakeModel = Buffer.from("GGML-FAKE-MODEL-BYTES");

    const { url, hits } = await startStaticServer({
      "/whisper-cli": fakeWhisper,
      "/speech.bin": fakeModel,
      "/ffmpeg": fakeFfmpeg,
      "/ffprobe": fakeFfprobe,
    });

    const key = `${process.platform}-${process.arch}`;
    const manifest: SpeechManifest = {
      platforms: {
        [key]: [
          {
            id: "whisper",
            name: "whisper.cpp (test)",
            url: `${url}/whisper-cli`,
            source: "127.0.0.1",
            sizeBytes: fakeWhisper.length,
            licence: "MIT",
            sha256: sha256(fakeWhisper),
            format: "file",
            target: "whisper-cli",
            executable: true,
          },
          {
            id: "model",
            name: "Whisper tiny model (test)",
            url: `${url}/speech.bin`,
            source: "127.0.0.1",
            sizeBytes: fakeModel.length,
            licence: "MIT",
            sha256: sha256(fakeModel),
            format: "file",
            target: "speech.bin",
            executable: false,
          },
          {
            id: "ffmpeg",
            name: "FFmpeg (test)",
            url: `${url}/ffmpeg`,
            source: "127.0.0.1",
            sizeBytes: fakeFfmpeg.length,
            licence: "LGPL-2.1+",
            sha256: sha256(fakeFfmpeg),
            format: "file",
            target: "ffmpeg",
            executable: true,
          },
        ],
      },
    };

    // Reading status never downloads anything.
    const before = speechSetupStatus(home, { otherDirs: [], manifest });
    expect(hits).toEqual([]);
    expect(fs.existsSync(path.join(home, "tools"))).toBe(false);
    expect(before.items.length).toBe(3);

    // Owner clicks once: downloads whisper-cli, speech.bin, ffmpeg (and we also place ffprobe for full transcription).
    startSpeechSetup(home, { otherDirs: [], manifest });
    const after = await waitForSpeechSetup(home);
    expect(after.error).toBeNull();
    expect(fs.existsSync(path.join(home, "tools", "whisper-cli"))).toBe(true);
    expect(fs.existsSync(path.join(home, "tools", "speech.bin"))).toBe(true);

    // Ensure ffprobe is also in tools/ so addSound can run end-to-end without system PATH.
    fs.writeFileSync(path.join(home, "tools", "ffprobe"), fakeFfprobe, { mode: 0o755 });
    fs.writeFileSync(path.join(home, "tools", "ffmpeg"), fakeFfmpeg, { mode: 0o755 });

    const tools = speechTools(home);
    expect(tools.model).toBe(path.join(home, "tools", "speech.bin"));
    expect(tools.whisper).toBe(path.join(home, "tools", "whisper-cli"));

    // Transcribe a made-up recording without a terminal.
    const recording = path.join(home, "made-up.wav");
    fs.writeFileSync(recording, Buffer.alloc(128, 7));
    const stat = fs.statSync(recording);
    const added = await addSound(home, recording, stat, false, "2026-12-31T10:00:00Z");
    expect(added.added).toBe(true);
    expect(added.link).toMatch(/^sosia:recording\/\d+$/);

    // Backup leaves out tools/ completely.
    const backupFile = path.join(home, "test-backup.sosia");
    await makeBackup({ home, to: backupFile });
    const bdb = new DatabaseSync(backupFile, { readOnly: true });
    try {
      const paths = (bdb.prepare("SELECT path FROM files").all() as Array<{ path: string }>).map((r) => r.path);
      expect(paths.some((p) => p === "tools" || p.startsWith("tools/"))).toBe(false);
    } finally {
      bdb.close();
    }
  });

  it("leaves nothing half-made on a wrong checksum and says so plainly", async () => {
    const home = makeTempHome();
    const { url } = await startStaticServer({
      "/speech.bin": Buffer.from("CORRUPTED-BYTES"),
    });

    const key = `${process.platform}-${process.arch}`;
    const manifest: SpeechManifest = {
      platforms: {
        [key]: [
          {
            id: "model",
            name: "Whisper tiny model (test)",
            url: `${url}/speech.bin`,
            source: "127.0.0.1",
            sizeBytes: 15,
            licence: "MIT",
            sha256: "0".repeat(64),
            format: "file",
            target: "speech.bin",
            executable: false,
          },
        ],
      },
    };

    startSpeechSetup(home, { otherDirs: [], manifest });
    const result = await waitForSpeechSetup(home);
    expect(result.error).toMatch(/checksum/i);
    expect(result.error).toMatch(/nothing was kept/i);
    expect(fs.existsSync(path.join(home, "tools", "speech.bin"))).toBe(false);
    expect(fs.readdirSync(home).some((name) => name.startsWith("tools.making-"))).toBe(false);
  });

  it("leaves nothing half-made on a broken connection and says so plainly", async () => {
    const home = makeTempHome();
    const { url } = await startStaticServer({
      "/speech.bin": (_req, res) => {
        res.writeHead(200, { "content-length": "10000" });
        res.write("partial");
        res.socket?.destroy();
      },
    });

    const key = `${process.platform}-${process.arch}`;
    const manifest: SpeechManifest = {
      platforms: {
        [key]: [
          {
            id: "model",
            name: "Whisper tiny model (test)",
            url: `${url}/speech.bin`,
            source: "127.0.0.1",
            sizeBytes: 10000,
            licence: "MIT",
            sha256: "1".repeat(64),
            format: "file",
            target: "speech.bin",
            executable: false,
          },
        ],
      },
    };

    startSpeechSetup(home, { otherDirs: [], manifest });
    const result = await waitForSpeechSetup(home);
    expect(result.error).toMatch(/connection|download|reach/i);
    expect(result.error).toMatch(/nothing was kept/i);
    expect(fs.existsSync(path.join(home, "tools", "speech.bin"))).toBe(false);
    expect(fs.readdirSync(home).some((name) => name.startsWith("tools.making-"))).toBe(false);
  });

  it("refuses to install when a smoke check fails in staging", async () => {
    const home = makeTempHome();
    const brokenBin = Buffer.from("#!/usr/bin/env node\nprocess.exit(1);\n");
    const { url } = await startStaticServer({ "/whisper-cli": brokenBin });

    const key = `${process.platform}-${process.arch}`;
    const manifest: SpeechManifest = {
      platforms: {
        [key]: [
          {
            id: "whisper",
            name: "whisper.cpp (broken)",
            url: `${url}/whisper-cli`,
            source: "127.0.0.1",
            sizeBytes: brokenBin.length,
            licence: "MIT",
            sha256: sha256(brokenBin),
            format: "file",
            target: "whisper-cli",
            executable: true,
            smoke: [{ bin: "whisper-cli", args: ["--help"] }],
          },
        ],
      },
    };

    startSpeechSetup(home, { otherDirs: [], manifest });
    const result = await waitForSpeechSetup(home);
    expect(result.error).toMatch(/did not start/i);
    expect(result.error).toMatch(/nothing was kept/i);
    expect(fs.existsSync(path.join(home, "tools", "whisper-cli"))).toBe(false);
  });

  it("aborts downloads that exceed the pinned size or stall", async () => {
    const home = makeTempHome();
    const { url } = await startStaticServer({
      "/too-big": Buffer.alloc(200, 1),
      "/stall": (_req, res) => {
        res.writeHead(200, { "content-length": "100" });
        res.write("a");
        // Never ends
      },
    });
    const key = `${process.platform}-${process.arch}`;

    const bigManifest: SpeechManifest = {
      platforms: {
        [key]: [
          {
            id: "model",
            name: "Oversized model",
            url: `${url}/too-big`,
            source: "127.0.0.1",
            sizeBytes: 50,
            licence: "MIT",
            sha256: "2".repeat(64),
            format: "file",
            target: "speech.bin",
          },
        ],
      },
    };
    startSpeechSetup(home, { otherDirs: [], manifest: bigManifest });
    const bigResult = await waitForSpeechSetup(home);
    expect(bigResult.error).toMatch(/larger than expected/i);
    expect(fs.existsSync(path.join(home, "tools", "speech.bin"))).toBe(false);

    const stallManifest: SpeechManifest = {
      platforms: {
        [key]: [
          {
            id: "model",
            name: "Stalling model",
            url: `${url}/stall`,
            source: "127.0.0.1",
            sizeBytes: 100,
            licence: "MIT",
            sha256: "3".repeat(64),
            format: "file",
            target: "speech.bin",
          },
        ],
      },
    };
    startSpeechSetup(home, { otherDirs: [], manifest: stallManifest, stallTimeoutMs: 120 });
    const stallResult = await waitForSpeechSetup(home);
    expect(stallResult.error).toMatch(/stalled/i);
    expect(fs.existsSync(path.join(home, "tools", "speech.bin"))).toBe(false);
  });

  it("stops and joins an in-flight setup and cleans dead-pid staging folders", async () => {
    const home = makeTempHome();
    const deadStaging = path.join(home, "tools.making-99999999-abcd");
    fs.mkdirSync(deadStaging, { recursive: true });
    expect(cleanSpeechSetupScratch(home)).toContain("tools.making-99999999-abcd");
    expect(fs.existsSync(deadStaging)).toBe(false);

    const { url } = await startStaticServer({
      "/hang": (_req, res) => {
        res.writeHead(200, { "content-length": "100" });
        res.write("x");
      },
    });
    const key = `${process.platform}-${process.arch}`;
    const manifest: SpeechManifest = {
      platforms: {
        [key]: [
          {
            id: "model",
            name: "Hanging model",
            url: `${url}/hang`,
            source: "127.0.0.1",
            sizeBytes: 100,
            licence: "MIT",
            sha256: "4".repeat(64),
            format: "file",
            target: "speech.bin",
          },
        ],
      },
    };
    startSpeechSetup(home, { otherDirs: [], manifest });
    await stopSpeechSetup(home);
    expect(speechSetupStatus(home, { otherDirs: [], manifest }).running).toBe(false);
    expect(fs.readdirSync(home).some((name) => name.startsWith("tools.making-"))).toBe(false);
  });

  it("says how far a download is", async () => {
    const home = makeTempHome(), model = Buffer.alloc(1000, 1);
    let finish = () => {};
    const { url } = await startStaticServer({ "/speech.bin": (_req, res) => { res.setHeader("content-length", "1000"); res.write(model.subarray(0, 420)); finish = () => res.end(model.subarray(420)); } });
    const manifest: SpeechManifest = { platforms: { [`${process.platform}-${process.arch}`]: [{ id: "model", name: "A model", url: `${url}/speech.bin`, source: "here", sizeBytes: 1000, licence: "MIT", sha256: sha256(model), format: "file", target: "speech.bin" }] } };
    startSpeechSetup(home, { otherDirs: [], manifest });
    await expect.poll(() => speechSetupStatus(home, { otherDirs: [], manifest }).stage).toBe("Downloading A model: 42%");
    finish();
    expect((await waitForSpeechSetup(home)).error).toBeNull();
    expect(fs.readFileSync(path.join(home, "tools", "speech.bin")).equals(model)).toBe(true);
  });
});
