// What ships beside the app (rt-89): fetch, checksum, unpack, stage and
// licence. No test downloads anything: every download here is a made-up one.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkVendorTree, foreignLibraries, forbiddenPath } from "../../scripts/package-check.ts";
import { checkVendorLicences } from "../../scripts/public-check.ts";
import { fetchVendor, noticesOf, readVendor, stageVendor, unpackTarGz, vendorCache, vendorPlatform, type BuildJob, type VendorManifest } from "../../scripts/vendor.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LICENCES = path.join(ROOT, "scripts/check-licences");

type Entry = { name: string; type?: "file" | "dir" | "symlink" | "hardlink" | "fifo"; body?: string; link?: string; mode?: number };

/** A .tar.gz in the ustar layout, long names as GNU 'L' entries. */
function tarGz(entries: Entry[]): Buffer {
  const blocks: Buffer[] = [];
  const header = (name: string, size: number, type: string, link = "", mode = 0o644) => {
    const h = Buffer.alloc(512);
    h.write(name.slice(0, 100), 0);
    h.write(mode.toString(8).padStart(7, "0"), 100);
    h.write("0000000", 108);
    h.write("0000000", 116);
    h.write(size.toString(8).padStart(11, "0"), 124);
    h.write("00000000000", 136);
    h.write("        ", 148);
    h.write(type, 156);
    h.write(link, 157);
    h.write("ustar\u000000", 257);
    let sum = 0;
    for (const byte of h) sum += byte;
    h.write(sum.toString(8).padStart(6, "0") + "\u0000 ", 148);
    return h;
  };
  const pad = (data: Buffer) => Buffer.concat([data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
  for (const entry of entries) {
    if (entry.name.length > 100) {
      const long = Buffer.from(entry.name + "\u0000");
      blocks.push(header("././@LongLink", long.length, "L"), pad(long));
    }
    const type = { file: "0", dir: "5", symlink: "2", hardlink: "1", fifo: "6" }[entry.type ?? "file"];
    const body = Buffer.from(entry.body ?? "");
    blocks.push(header(entry.name, type === "0" ? body.length : 0, type, entry.link, entry.mode));
    if (type === "0") blocks.push(pad(body));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-vendor-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const SOURCE_TGZ = tarGz([
  { name: "llama-kiln/", type: "dir" },
  { name: "llama-kiln/LICENSE", body: "MIT License\nCopyright (c) Kiln Works\n" },
  { name: "llama-kiln/server.cpp", body: "// not ours\n// Copyright (c) Fernwick Ovens, MIT\nint main() {}\n" },
  { name: "llama-kiln/vendor/glaze/LICENSE", body: "MIT License\nCopyright (c) Glaze Makers\n" },
  { name: "llama-kiln/vendor/soot/soot.h", body: "// never built in" },
]);
const CMAKE_TGZ = tarGz([{ name: "cmake/bin/cmake", body: "#!/bin/sh\n", mode: 0o755 }]);

/** Stands in for CMake: makes what the made-up source would give. */
function fakeBuild(job: BuildJob): void {
  const bin = path.join(job.out, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "llama-server"), "#!/bin/sh\necho kiln\n", { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "libkiln.so.1.2"), "made-up library");
  fs.symlinkSync("libkiln.so.1.2", path.join(bin, "libkiln.so.1"));
  fs.writeFileSync(path.join(bin, "libkiln-net.so"), "left out");
}
const MODEL = Buffer.from("GGUF made-up weights");
const MODEL_LICENCE = Buffer.from("MIT License\nCopyright (c) Kiln Works\n");

/** A repo with two manifests, and a download that answers from memory and counts its calls. */
function repo(options: { licence?: string } = {}) {
  const root = path.join(dir, "repo");
  fs.mkdirSync(path.join(root, "vendor"), { recursive: true });
  const files: Record<string, Buffer> = {
    "https://example.com/kiln/llama-kiln.tar.gz": SOURCE_TGZ,
    "https://example.com/kiln/cmake.tar.gz": CMAKE_TGZ,
    "https://example.com/kiln/kiln-small.gguf": MODEL,
    "https://example.com/kiln/LICENSE": MODEL_LICENCE,
  };
  const server: VendorManifest = {
    name: "llama-server",
    version: "k1",
    licence: options.licence ?? "MIT",
    source: "https://example.com/kiln",
    main: "llama-server",
    licenceFile: "LICENSE",
    files: [
      { platform: "any", url: "https://example.com/kiln/llama-kiln.tar.gz", sha256: sha(SOURCE_TGZ), size: SOURCE_TGZ.length, archive: true },
      ...(["linux-x64", "darwin-arm64"] as const).map((platform) => ({ platform, url: "https://example.com/kiln/cmake.tar.gz", sha256: sha(CMAKE_TGZ), size: CMAKE_TGZ.length, archive: true })),
    ],
    build: {
      source: "llama-kiln",
      cmake: { "linux-x64": "cmake/bin/cmake", "darwin-arm64": "cmake/bin/cmake" },
      options: { any: ["-DKILN=ON"], "linux-x64": ["-DSHARED=ON"] },
      targets: { "linux-x64": ["llama-server"], "darwin-arm64": ["llama-server"] },
      keep: { "linux-x64": ["bin/llama-server", "bin/libkiln.so.*"], "darwin-arm64": ["bin/llama-server"] },
      thirdParty: "vendor",
      unused: ["vendor/soot"],
      notices: [
        { name: "Glaze", licence: "MIT", file: "vendor/glaze/LICENSE" },
        { name: "Fernwick Ovens", licence: "MIT", file: "server.cpp", lines: [2, 2] },
      ],
    },
  };
  const model: VendorManifest = {
    name: "kiln-small",
    version: "Q8_0",
    licence: "MIT",
    source: "https://example.com/kiln",
    main: "kiln-small.gguf",
    licenceFile: "LICENSE",
    files: [
      { platform: "any", url: "https://example.com/kiln/kiln-small.gguf", sha256: sha(MODEL), size: MODEL.length, archive: false },
      { platform: "any", url: "https://example.com/kiln/LICENSE", sha256: sha(MODEL_LICENCE), size: MODEL_LICENCE.length, archive: false },
    ],
  };
  fs.writeFileSync(path.join(root, "vendor", "llama-server.json"), JSON.stringify(server, null, 2));
  fs.writeFileSync(path.join(root, "vendor", "model.json"), JSON.stringify(model, null, 2));
  const calls: string[] = [];
  const download = async (url: string) => {
    calls.push(url);
    const bytes = files[url];
    if (!bytes) throw new Error("not found");
    return bytes;
  };
  return { root, server, model, download, calls, cache: path.join(dir, "cache") };
}

describe("the manifests in vendor/", () => {
  it("are valid, pinned and ship no NVIDIA library", () => {
    const vendored = readVendor(ROOT);
    expect(vendored.map((v) => v.id)).toEqual(["llama-server", "model"]);
    for (const { manifest } of vendored) {
      expect(manifest.licence).toBe("MIT");
      for (const file of manifest.files) {
        expect(file.platform).not.toMatch(/^win/);
        expect(file.url).not.toMatch(/cuda|nvidia/i);
      }
    }
    const server = vendored.find((v) => v.id === "llama-server")!.manifest;
    expect(server.files.map((f) => f.platform).sort()).toEqual(["any", "darwin-arm64", "linux-x64"]);
    for (const kept of Object.values(server.build!.keep).flat()) expect(forbiddenPath(kept)).toBeNull();
  });

  it("build llama-server without a library a plain system lacks, a page or a way to start programs", () => {
    const { options, keep } = readVendor(ROOT).find((v) => v.id === "llama-server")!.manifest.build!;
    for (const off of ["LLAMA_OPENSSL", "GGML_OPENMP", "LLAMA_SUBPROCESS", "LLAMA_BUILD_UI", "LLAMA_USE_PREBUILT_UI", "GGML_RPC"]) expect(options.any).toContain(`-D${off}=OFF`);
    expect([...options.any!, ...options["linux-x64"]!].join(" ")).not.toMatch(/(VULKAN|CUDA|HIP|SYCL|OPENCL)=ON/);
    expect(keep["linux-x64"]).toContain("bin/libggml-cpu-*.so");
    expect(keep["linux-x64"]!.join(" ")).not.toMatch(/vulkan|rpc|\*\.so\.\*/);
  });

  it("refuses a manifest that is not pinned", () => {
    const { root } = repo();
    const file = path.join(root, "vendor", "model.json");
    const model = JSON.parse(fs.readFileSync(file, "utf8"));
    model.files[0].sha256 = "abc";
    fs.writeFileSync(file, JSON.stringify(model));
    expect(() => readVendor(root)).toThrow(/vendor\/model\.json: files\[0\]: sha256/);
    model.files[0].sha256 = "0".repeat(64);
    model.files[0].url = "http://example.com/kiln/kiln-small.gguf";
    fs.writeFileSync(file, JSON.stringify(model));
    expect(() => readVendor(root)).toThrow(/https/);
  });

  it("names the platforms it packs for, and the cache", () => {
    expect(vendorPlatform("linux", "x64")).toBe("linux-x64");
    expect(vendorPlatform("darwin", "arm64")).toBe("darwin-arm64");
    expect(vendorPlatform("win32", "x64")).toBeNull();
    expect(vendorCache("/r", {})).toBe(path.join("/r", "desktop", "target", "vendor"));
    expect(vendorCache("/r", { SOSIA_VENDOR_CACHE: path.join(dir, "c") })).toBe(path.join(dir, "c"));
  });
});

describe("fetching", () => {
  it("downloads once, then uses the checked cache", async () => {
    const { model, download, calls, cache } = repo();
    const first = await fetchVendor(model, "linux-x64", cache, download);
    expect(first.map((f) => fs.readFileSync(f.path).toString())).toEqual([MODEL.toString(), MODEL_LICENCE.toString()]);
    await fetchVendor(model, "darwin-arm64", cache, download);
    expect(calls).toHaveLength(2);
  });

  it("fetches again when the cached bytes were changed", async () => {
    const { model, download, calls, cache } = repo();
    const [first] = await fetchVendor(model, "linux-x64", cache, download);
    fs.writeFileSync(first!.path, "GGUF tampered weights");
    const [again] = await fetchVendor(model, "linux-x64", cache, download);
    expect(fs.readFileSync(again!.path)).toEqual(MODEL);
    expect(calls).toHaveLength(3);
  });

  it("throws on wrong bytes, naming the file, and caches nothing", async () => {
    const { model, cache } = repo();
    const wrong = Buffer.from("GGUF other weights!!");
    expect(wrong.length).toBe(MODEL.length);
    await expect(fetchVendor(model, "linux-x64", cache, async () => wrong)).rejects.toThrow(/kiln-small kiln-small\.gguf .*has sha256 [0-9a-f]{64}, the manifest says/);
    await expect(fetchVendor(model, "linux-x64", cache, async () => Buffer.from("short"))).rejects.toThrow(/kiln-small\.gguf .*is 5 bytes, the manifest says 20/);
    expect(fs.existsSync(path.join(cache, sha(MODEL)))).toBe(false);
  });

  it("says which file could not be downloaded", async () => {
    const { model, cache } = repo();
    await expect(
      fetchVendor(model, "linux-x64", cache, async () => {
        throw new Error("offline");
      }),
    ).rejects.toThrow(/kiln-small\.gguf .*could not be downloaded: offline/);
  });
});

describe("unpacking", () => {
  const into = () => {
    const at = path.join(dir, "out");
    fs.mkdirSync(at);
    return at;
  };

  it("unpacks files, folders, long names and links inside the folder", () => {
    const at = into();
    const long = `kiln/${"deep-".repeat(25)}name.txt`;
    unpackTarGz(tarGz([{ name: "kiln/", type: "dir" }, { name: "kiln/run", body: "x", mode: 0o755 }, { name: "kiln/alias", type: "symlink", link: "run" }, { name: long, body: "long" }]), at);
    expect(fs.readFileSync(path.join(at, "kiln", "alias"), "utf8")).toBe("x");
    expect(fs.readlinkSync(path.join(at, "kiln", "alias"))).toBe("run");
    expect(fs.readFileSync(path.join(at, ...long.split("/")), "utf8")).toBe("long");
    if (process.platform !== "win32") expect(fs.statSync(path.join(at, "kiln", "run")).mode & 0o111).not.toBe(0);
  });

  it.each([
    ["a name with ..", [{ name: "kiln/../../escape.txt", body: "x" }], /leaves its folder/],
    ["an absolute name", [{ name: "/escape.txt", body: "x" }], /leaves its folder/],
    ["a link out of the folder", [{ name: "kiln/out", type: "symlink", link: "../../escape" } as Entry], /points out of its folder/],
    ["an absolute link", [{ name: "kiln/out", type: "symlink", link: "/etc/hosts" } as Entry], /points out of its folder/],
    ["a hard link out of the folder", [{ name: "kiln/out", type: "hardlink", link: "../escape" } as Entry], /points out of its folder/],
    [
      "a file written through a link",
      [{ name: "kiln/up", type: "symlink", link: "." } as Entry, { name: "kiln/up/x.txt", body: "x" }],
      /goes through a link/,
    ],
    ["a device or pipe", [{ name: "kiln/pipe", type: "fifo" } as Entry], /neither a file, a folder nor a link/],
  ])("refuses %s", (_what, entries, error) => {
    const at = into();
    expect(() => unpackTarGz(tarGz(entries as Entry[]), at)).toThrow(error);
    expect(fs.existsSync(path.join(dir, "escape.txt"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "escape"))).toBe(false);
  });

  it("only unpacks into an empty folder", () => {
    const at = into();
    fs.writeFileSync(path.join(at, "left.txt"), "x");
    expect(() => unpackTarGz(tarGz([{ name: "a.txt", body: "x" }]), at)).toThrow(/not empty/);
  });

  it("names the archive when fetchVendor refuses an entry", async () => {
    const bad = tarGz([{ name: "llama-kiln/../../escape", body: "x" }]);
    const { server, cache } = repo();
    const manifest = { ...server, files: server.files.map((f) => ({ ...f, sha256: sha(bad), size: bad.length })) };
    await expect(fetchVendor(manifest, "linux-x64", cache, async () => bad)).rejects.toThrow(/llama-server llama-kiln\.tar\.gz: the entry .* leaves its folder/);
  });
});

describe("staging", () => {
  it("builds llama-server and puts it and the model under <server>/vendor with licences, notices and manifests", async () => {
    const { root, download, cache } = repo();
    const serverDir = path.join(dir, "server");
    const jobs: BuildJob[] = [];
    const { staged } = await stageVendor(root, serverDir, "linux-x64", { cache, download, build: (job) => (jobs.push(job), fakeBuild(job)) });
    expect(jobs.map((job) => [job.options, job.targets])).toEqual([[["-DKILN=ON", "-DSHARED=ON"], ["llama-server"]]]);
    expect(path.basename(jobs[0]!.source)).toBe("llama-kiln");
    expect(staged.map((s) => s.id)).toEqual(["llama-server", "model"]);
    expect(fs.readdirSync(path.join(serverDir, "vendor")).sort()).toEqual(["llama-server", "llama-server.json", "model", "model.json"]);
    expect(fs.readdirSync(path.join(serverDir, "vendor", "llama-server")).sort()).toEqual(["LICENSE", "NOTICES", "libkiln.so.1", "libkiln.so.1.2", "llama-server"]);
    expect(fs.readdirSync(path.join(serverDir, "vendor", "model")).sort()).toEqual(["LICENSE", "kiln-small.gguf"]);
    const link = path.join(serverDir, "vendor", "llama-server", "libkiln.so.1");
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(link, "utf8")).toBe("made-up library");
    if (process.platform !== "win32") expect(fs.statSync(path.join(serverDir, "vendor", "llama-server", "llama-server")).mode & 0o111).not.toBe(0);
    const notices = fs.readFileSync(path.join(serverDir, "vendor", "llama-server", "NOTICES"), "utf8");
    expect(notices).toContain("Copyright (c) Glaze Makers");
    expect(notices).toContain("Copyright (c) Fernwick Ovens, MIT");
    expect(notices).not.toContain("int main");
    // Source, CMake and the build are gone; the checked archives stay.
    expect(fs.existsSync(jobs[0]!.source) || fs.existsSync(jobs[0]!.out)).toBe(false);
    expect(fs.existsSync(path.join(cache, sha(SOURCE_TGZ), "llama-kiln.tar.gz"))).toBe(true);
  });

  it("stages nothing when one file has wrong bytes", async () => {
    const { root, cache, download } = repo();
    const serverDir = path.join(dir, "server");
    const wrong = async (url: string) => (url.endsWith(".gguf") ? Buffer.from("GGUF other weights!!") : download(url));
    await expect(stageVendor(root, serverDir, "linux-x64", { cache, download: wrong, build: fakeBuild })).rejects.toThrow(/kiln-small\.gguf/);
    expect(fs.existsSync(path.join(serverDir, "vendor"))).toBe(false);
  });

  it("stages nothing when the build fails or makes less than is kept", async () => {
    const { root, cache, download } = repo();
    const serverDir = path.join(dir, "server");
    const broken = () => {
      throw new Error("CMake failed (1)");
    };
    await expect(stageVendor(root, serverDir, "linux-x64", { cache, download, build: broken })).rejects.toThrow(/llama-server: CMake failed/);
    await expect(stageVendor(root, serverDir, "linux-x64", { cache, download, build: () => {} })).rejects.toThrow(/the build made no bin\/llama-server/);
    expect(fs.existsSync(path.join(serverDir, "vendor"))).toBe(false);
  });

  it("refuses a source with code no notice speaks for, and a notice that is not there", async () => {
    const { server } = repo();
    const source = path.join(dir, "source");
    fs.mkdirSync(source);
    unpackTarGz(SOURCE_TGZ, source);
    const at = path.join(source, "llama-kiln");
    const build = server.build!;
    expect(noticesOf(build, at, dir)).toContain("Glaze (MIT)\n===========\n\nMIT License");
    expect(() => noticesOf({ ...build, unused: [] }, at, dir)).toThrow("no notice speaks for vendor/soot");
    expect(() => noticesOf({ ...build, notices: [build.notices[1]!] }, at, dir)).toThrow("no notice speaks for vendor/glaze");
    expect(() => noticesOf({ ...build, notices: [...build.notices, { name: "Ash", licence: "MIT", file: "vendor/ash/LICENSE" }] }, at, dir)).toThrow(/the notice of Ash is not in the source/);
    expect(() => noticesOf({ ...build, notices: [...build.notices, { name: "Ash", licence: "MIT", file: "server.cpp", lines: [90, 91] }] }, at, dir)).toThrow(/the notice of Ash is empty/);
    const kept = { ...build, notices: [...build.notices, { name: "Ash", licence: "MIT", file: "vendor/notices/ash.txt", here: true }] };
    expect(() => noticesOf(kept, at, dir)).toThrow(/the notice of Ash is not in this repo/);
    fs.mkdirSync(path.join(dir, "vendor", "notices"), { recursive: true });
    fs.writeFileSync(path.join(dir, "vendor", "notices", "ash.txt"), "Copyright (c) Ash Sweepers\n");
    expect(noticesOf(kept, at, dir)).toContain("Copyright (c) Ash Sweepers");
  });
});

describe("checking a package for what ships beside it", () => {
  const server = () => {
    const at = path.join(dir, "pkg", "resources", "server");
    fs.mkdirSync(path.join(at, "src"), { recursive: true });
    fs.writeFileSync(path.join(at, "src", "cli.ts"), "");
    fs.writeFileSync(path.join(at, "package.json"), "{}");
    return at;
  };

  it("says what is missing beside the packed server", () => {
    server();
    expect(checkVendorTree(path.join(dir, "pkg"))).toEqual([
      "resources/server/vendor/llama-server.json",
      "resources/server/vendor/model.json",
      "resources/server/vendor/llama-server/llama-server",
      "resources/server/vendor/llama-server/LICENSE",
      "resources/server/vendor/llama-server/NOTICES",
      "resources/server/vendor/model/LICENSE",
      "resources/server/vendor/model/*.gguf",
    ]);
  });

  it("passes a staged server", async () => {
    const { root, download, cache } = repo();
    const at = server();
    await stageVendor(root, at, "darwin-arm64", { cache, download, build: fakeBuild });
    expect(checkVendorTree(path.join(dir, "pkg"))).toEqual([]);
    fs.writeFileSync(path.join(at, "vendor", "llama-server", "NOTICES"), "Glaze (MIT)\n");
    expect(checkVendorTree(path.join(dir, "pkg"))).toEqual(["resources/server/vendor/llama-server/NOTICES: Fernwick Ovens"]);
  });

  it("names a library a plain system lacks", () => {
    const needed = ["libc.so.6", "libm.so.6", "libstdc++.so.6", "libgcc_s.so.1", "ld-linux-x86-64.so.2", "libkiln.so.1"];
    expect(foreignLibraries(needed, ["libkiln.so.1"], "linux")).toEqual([]);
    expect(foreignLibraries([...needed, "libgomp.so.1", "libssl.so.3", "libvulkan.so.1"], [], "linux")).toEqual(["libgomp.so.1", "libkiln.so.1", "libssl.so.3", "libvulkan.so.1"]);
    expect(foreignLibraries(["/usr/lib/libSystem.B.dylib", "/System/Library/Frameworks/Metal.framework/Versions/A/Metal", "/opt/homebrew/lib/libomp.dylib"], [], "darwin")).toEqual(["/opt/homebrew/lib/libomp.dylib"]);
  });

  it("forbids an NVIDIA library", () => {
    for (const name of ["libggml-cuda.so", "libcublas.so.12", "libcudart.so.12", "cudnn64_9.dll", "libnvidia-ml.so.1", "libcublasLt.so.12"])
      expect(forbiddenPath(`server/vendor/llama-server/${name}`)).toBe("an NVIDIA library");
    for (const name of ["libggml-vulkan.so", "libggml-metal.1.dylib", "llama-server", "cuda-notes.md"]) expect(forbiddenPath(`server/vendor/llama-server/${name}`)).toBeNull();
  });
});

describe("licences of what ships beside the app", () => {
  it("lets MIT ship and refuses GPL-3.0, naming the manifest", () => {
    expect(checkVendorLicences([{ file: "vendor/model.json", licence: "MIT" }])).toEqual([]);
    expect(checkVendorLicences([{ file: "vendor/llama-server.json", licence: "GPL-3.0" }, { file: "vendor/model.json" }])).toEqual([
      "vendor/llama-server.json: GPL-3.0 ships beside the app",
      "vendor/model.json: no licence ships beside the app",
    ]);
  });

  it("holds the code inside a built program to the same rule", () => {
    const file = "vendor/llama-server.json";
    const notices = [{ name: "Glaze", licence: "BSD-2-Clause", file: "a" }, { name: "Ash", licence: "MIT-0", file: "b" }, { name: "Clay", licence: "LicenseRef-Public-Domain", file: "c" }];
    expect(checkVendorLicences([{ file, licence: "MIT", build: { notices } }])).toEqual([]);
    expect(checkVendorLicences([{ file, licence: "MIT", build: { notices: [] } }])).toEqual([`${file}: a built program without notices of the code inside it`]);
    expect(checkVendorLicences([{ file, licence: "MIT", build: { notices: [{ name: "Soot", licence: "GPL-3.0", file: "d" }, { name: "Tar", licence: "MIT" }] } }])).toEqual([
      `${file}: Soot: GPL-3.0 ships beside the app`,
      `${file}: Tar: no notice`,
    ]);
  });

  it("makes scripts/check-licences fail on a GPL-3.0 vendor manifest", () => {
    const { root } = repo({ licence: "GPL-3.0" });
    fs.writeFileSync(path.join(root, "package-lock.json"), JSON.stringify({ packages: { "": {} } }));
    const run = spawnSync(process.execPath, [LICENCES], { cwd: root, encoding: "utf8" });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("check-licences: vendor/llama-server.json: GPL-3.0 ships beside the app");
  });

  it("passes the repo's own manifests", () => {
    const run = spawnSync(process.execPath, [LICENCES], { cwd: ROOT, encoding: "utf8" });
    expect(run.stdout + run.stderr).toContain("check-licences OK");
  });
});
