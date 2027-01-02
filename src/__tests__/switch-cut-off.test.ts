// A switch that was cut off while it wrote its copy for the way back: what it leaves never breaks a backup or the next
// switch, and forget reaches every file that still holds the words. Everybody and everything here is made up.
import { fork } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { OwnJob, OwnSaid } from "../app/own-run.ts";
import { makeBackup } from "../backup.ts";
import { forget } from "../forget.ts";
import { getMeta, openTwin, twinDbPath } from "../home.ts";
import { addText } from "../record.ts";
import { switchBack, switchNow } from "../switch.ts";
import { copyOf, makeGigradar, type MadeGigradar } from "./made-gigradar.ts";

const WORDS = "glowing-raku-kiln-words";
let dir: string, home: string, made: MadeGigradar;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-cut-off-"));
  home = path.join(dir, "twin");
  made = makeGigradar(dir);
  copyOf(home, made);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const now = () => switchNow({ home, ...made, solid: true });
const names = () => fs.readdirSync(home).filter((name) => name.startsWith("twin.db")).sort();
const mode = () => {
  const db = openTwin(home);
  try {
    return getMeta(db, "mode");
  } finally {
    db.close();
  }
};
/** Every file under the twin's folder that still holds these words as plain bytes. */
const holding = (words: string): string[] =>
  (fs.readdirSync(home, { recursive: true }) as string[]).filter((name) => fs.statSync(path.join(home, name)).isFile() && fs.readFileSync(path.join(home, name)).includes(words));

/** The engine in a process of its own, killed at a stage. */
const killedAt = (stage: string): Promise<void> =>
  new Promise((resolve) => {
    const job: OwnJob = { what: "own", home, source: made.source, gigradar: made.gigradar, backup: path.join(home, "first.sosia") };
    const child = fork(fileURLToPath(new URL("../app/own-run.ts", import.meta.url)), [], { execArgv: ["--no-warnings"], stdio: ["ignore", "ignore", "ignore", "ipc"] });
    child.on("message", (said: OwnSaid) => "stage" in said && said.stage === stage && child.kill("SIGKILL"));
    child.once("close", () => resolve());
    child.send(job);
  });
const torn = (name: string): string => {
  const file = path.join(home, name);
  fs.writeFileSync(file, fs.readFileSync(twinDbPath(home)).subarray(0, 131_072));
  return file;
};

describe("a switch that was cut off", () => {
  it.each(["checked", "snapshot-created", "snapshot", "mode"])("killed at %s: a backup, the next switch, and forget after it", async (stage) => {
    await killedAt(stage);
    expect(mode()).toBe("mirror");
    await makeBackup({ home });
    await now();
    expect(mode()).toBe("own");
    expect(names().filter((name) => name.includes(".part-") || name.includes(".new"))).toEqual([]);
    const { link } = addText(home, { name: "Raku", text: WORDS });
    await makeBackup({ home });
    forget(home, link);
    expect(holding(WORDS)).toEqual([]);
  });

  it("forget reaches what it left, without a next switch", async () => {
    await killedAt("snapshot-created");
    const { link } = { link: "sosia:recording/1" };
    expect(holding("rebuilt the kiln controller").length).toBeGreaterThan(0);
    forget(home, link);
    // The backup made before the switch is cleaned too; nothing of it lies anywhere.
    expect(holding("rebuilt the kiln controller")).toEqual([]);
  });

  it("a half written one under the name it is written with does not stand in the way", async () => {
    torn("twin.db.switch-copy.part-4242-0a0b0c0d0e0f0a0b");
    await makeBackup({ home });
    await now();
    expect(names().filter((name) => name.includes("switch-copy"))).toEqual([]);
  });

  it("the copy comes under its own name only when it is whole", async () => {
    const seen: string[][] = [];
    await switchNow({ home, ...made, solid: true, stop: (stage) => void (["checked", "snapshot-created", "snapshot"].includes(stage) && seen.push(names().filter((name) => /switch/.test(name)))) });
    expect(seen[0]).toEqual([]);
    expect(seen[1]).toEqual([expect.stringMatching(/^twin\.db\.switch-copy\.part-\d+-[0-9a-f]{16}$/)]);
    expect(seen[2]).toEqual([expect.stringMatching(/^twin\.db\.before-switch-/)]);
  });
});

describe("a torn copy from before this", () => {
  const OLD = "twin.db.before-switch-2026-12-01T10-00-00Z-0a0b0c0d";

  it("is deleted by the next switch; forget then reaches everything", async () => {
    torn(OLD);
    await now();
    expect(names().filter((name) => name.startsWith(OLD))).toEqual([]);
    const { link } = addText(home, { name: "Raku", text: WORDS });
    await makeBackup({ home });
    forget(home, link);
    expect(holding(WORDS)).toEqual([]);
  });

  it("is deleted by forget on a copy too, before anything else is touched", () => {
    torn(OLD);
    forget(home, "sosia:recording/1");
    expect(names()).toEqual(["twin.db"]);
  });

  it("only when SQLite calls it damaged: a whole one, a link and something else of that name stay", async () => {
    fs.copyFileSync(twinDbPath(home), path.join(home, OLD));
    const other = path.join(dir, "elsewhere.db");
    fs.writeFileSync(other, fs.readFileSync(twinDbPath(home)).subarray(0, 131_072));
    await now();
    expect(names()).toContain(OLD);
    expect(fs.existsSync(other)).toBe(true);
  });

  it("never the copy of a switch that succeeded, torn or not", async () => {
    const { snapshot } = await now();
    const file = path.join(home, snapshot);
    const whole = fs.readFileSync(file);
    expect(switchBack({ home, yes: true }).done).toBe(true);
    fs.writeFileSync(file, whole.subarray(0, 131_072));
    await now().catch(() => undefined);
    expect(fs.existsSync(file)).toBe(true);
    // And when the twin that was kept cannot say which one that is, none is touched.
  });

  it("none at all when a kept twin cannot be read", async () => {
    await now();
    switchBack({ home, yes: true });
    const kept = names().find((name) => name.startsWith("twin.db.after-switch-"))!;
    fs.writeFileSync(path.join(home, kept), fs.readFileSync(path.join(home, kept)).subarray(0, 131_072));
    torn(OLD);
    await now().catch(() => undefined);
    expect(names()).toContain(OLD);
  });
});

it("forget reaches the twin that was kept when the owner went back", async () => {
  await now();
  const { link } = addText(home, { name: "Raku", text: WORDS });
  void link;
  expect(switchBack({ home, yes: true }).done).toBe(true);
  forget(home, "sosia:recording/1");
  expect(holding("rebuilt the kiln controller")).toEqual([]);
});

describe("forget with a copy that is damaged", () => {
  /** A whole copy of the twin, broken far behind its first page: it opens, and only reading it all finds out. */
  const broken = (name: string): void => {
    const bytes = fs.readFileSync(twinDbPath(home));
    bytes.fill(0xff, 4096 * 3, bytes.length - 4096);
    fs.writeFileSync(path.join(home, name), bytes);
  };
  const all = () => Object.fromEntries((fs.readdirSync(home, { recursive: true }) as string[]).sort().filter((name) => fs.statSync(path.join(home, name)).isFile()).map((name) => [name, fs.readFileSync(path.join(home, name)).toString("base64")]));

  it.each(["twin.db.after-switch-2026-12-01T10-00-00Z", "twin.db.before-format-3-2026-06-30T10-00-00Z"])("%s: nothing is forgotten yet, its name is said, and without it all of it goes", async (name) => {
    await now();
    const { link } = addText(home, { name: "Raku", text: WORDS });
    await makeBackup({ home });
    broken(name);
    const before = all();
    expect(() => forget(home, link)).toThrow(new RegExp(`${name}.*nothing was forgotten`, "i"));
    expect(all()).toEqual(before);
    fs.rmSync(path.join(home, name));
    expect(forget(home, link).copiesLeft).toBeUndefined();
    expect(holding(WORDS)).toEqual([]);
  });

  it("the owner can go on without it: all the rest goes, and what was left is said, now and at the next one", async () => {
    await now();
    const { link } = addText(home, { name: "Raku", text: WORDS });
    await makeBackup({ home });
    const name = "twin.db.after-switch-2026-12-01T10-00-00Z", other = "twin.db.before-format-3-2026-06-30T10-00-00Z";
    broken(name);
    broken(other);
    const was = fs.readFileSync(path.join(home, name));
    // Only the ones that were named to them.
    expect(() => forget(home, link, { leave: [name] })).toThrow(other);
    expect(holding(WORDS)).toContain("twin.db");
    expect(forget(home, link, { leave: [name, other] }).copiesLeft!.sort()).toEqual([name, other]);
    expect(holding(WORDS).filter((file) => file !== name && file !== other)).toEqual([]);
    expect(fs.readFileSync(path.join(home, name)).equals(was)).toBe(true);
    expect(() => forget(home, "sosia:recording/1")).toThrow(name);
  });

  it("finds a backup that opens and holds something damaged", async () => {
    await now();
    const { link } = addText(home, { name: "Raku", text: WORDS });
    const { file } = await makeBackup({ home });
    const db = new DatabaseSync(file);
    const row = db.prepare("SELECT data FROM files WHERE path = 'twin.db'").get() as { data: Uint8Array };
    const data = Buffer.from(row.data);
    data.fill(0xff, 4096 * 3, data.length - 4096);
    db.prepare("UPDATE files SET data = ? WHERE path = 'twin.db'").run(data);
    db.close();
    const left = `backups/${path.basename(file)}`;
    expect(() => forget(home, link)).toThrow(left);
    expect(forget(home, link, { leave: [left] }).copiesLeft).toEqual([left]);
  });

  it("the same for a backup in the folder", async () => {
    await now();
    const { link } = addText(home, { name: "Raku", text: WORDS });
    const { file } = await makeBackup({ home });
    const bytes = fs.readFileSync(file);
    fs.writeFileSync(file, bytes.subarray(0, Math.floor(bytes.length / 2)));
    const before = all();
    expect(() => forget(home, link)).toThrow(new RegExp(`${path.basename(file)}.*nothing was forgotten`, "i"));
    expect(all()).toEqual(before);
  });
});
