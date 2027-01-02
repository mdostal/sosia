import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeOwnTwin } from "../first-run.ts";
import { forget } from "../forget.ts";
import { openTwin } from "../home.ts";
import { refuseFolder } from "../intake.ts";
import { CORRECTIONS_ORIGIN, loadFolders, type LoadReport } from "../load.ts";
import { addFile } from "../record.ts";

const temps: string[] = [];
const tempDir = (prefix: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
};
const shut: string[] = [];
const close = (file: string): void => { shut.push(file); fs.chmodSync(file, 0o000); };
afterEach(() => {
  vi.restoreAllMocks();
  for (const file of shut.splice(0)) fs.chmodSync(file, 0o700);
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function twin(): string {
  const home = tempDir("sosia-rules-home-");
  makeOwnTwin(home, "Alex Rivera");
  return home;
}
function tree(files: Record<string, string>): string {
  const root = tempDir("sosia-rules-");
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}
const names = (list: LoadReport["cameIn"]): string[] => list.map((one) => one.name).sort();
const documents = (home: string): Array<{ id: number; name: string }> => {
  const db = openTwin(home);
  try { return db.prepare("SELECT id, name FROM documents ORDER BY id").all() as Array<{ id: number; name: string }>; } finally { db.close(); }
};
const addsUp = (report: LoadReport): void => {
  const { cameIn, sameAs, leftOut, couldNotRead, notReached, filesFound } = report.counts;
  expect(cameIn + sameAs + leftOut + couldNotRead + notReached).toBe(filesFound);
};

describe("what the leave-out list covers", () => {
  it("takes accents written either way, folder names, paths with folders, and folders above", async () => {
    const root = tree({
      ["re\u0301sume\u0301-old.txt"]: "One.",
      // Do not match macOS's /private ancestor of the temporary directory.
      "Excluded-diary/diary.txt": "Two.",
      "sub/secret.txt": "Three.",
      "deep/box/inner/far.txt": "Four.",
      "secret.txt": "Five, which is not the one in sub.",
    });
    const report = await loadFolders(twin(), { folders: [root], leaveOut: ["r\u00e9sum\u00e9-OLD.txt", "excluded-diary/", "sub/secret.txt", "box"] });
    expect(names(report.cameIn)).toEqual(["secret.txt"]);
    expect(report.counts.refusedFolders).toBe(2);
    expect(JSON.stringify(report)).not.toMatch(/diary|far\.txt/);
    addsUp(report);
  });

  it("leaves out a named folder that lies under a name on the list", async () => {
    const root = tree({ "box/inner/far.txt": "Four." });
    const report = await loadFolders(twin(), { folders: [path.join(root, "box", "inner")], leaveOut: ["box"] });
    expect(report.counts).toMatchObject({ filesFound: 0, refusedFolders: 1 });
  });

  it("refuses an entry that goes up", async () => {
    await expect(loadFolders(twin(), { folders: [tree({ "a.txt": "A." })], leaveOut: ["../a.txt"] })).rejects.toThrow("..");
  });
});

describe("text copies", () => {
  it("stay out when the original is in a refused folder, forgotten, or shut", async () => {
    const home = twin();
    const root = tree({
      "src/box/plan.md": "The plan.",
      "src/gone.md": "To be forgotten.",
      "src/shut.md": "Shut.",
      "text/box/plan.txt": "The plan, as text.",
      "text/gone.txt": "To be forgotten, as text.",
      "text/shut.txt": "Shut, as text.",
    });
    await loadFolders(home, { folders: [path.join(root, "src")], leaveOut: [path.join(root, "src/box"), "shut.md"] });
    forget(home, `sosia:document/${documents(home)[0]!.id}`);
    fs.rmSync(path.join(home, "intake-seen.json"), { force: true });
    close(path.join(root, "src/shut.md"));
    const opts = { folders: [path.join(root, "src")], copies: [path.join(root, "text")], leaveOut: [path.join(root, "src/box")] };
    const looked = await loadFolders(home, { ...opts, look: true });
    const report = await loadFolders(home, opts);
    expect(report.cameIn).toEqual([]);
    expect(names(report.leftOut)).toEqual(["gone.txt", "plan.txt", "shut.txt"]);
    expect(names(report.couldNotRead)).toEqual(["gone.md", "shut.md"]);
    // A look says beforehand what the load will do, also about forgotten papers.
    expect(looked.counts).toEqual(report.counts);
    expect(documents(home)).toEqual([]);
    addsUp(report);
  });

  it("belong to the file in the same place, not to one that is only called alike", async () => {
    const root = tree({
      "src/notes.txt": "Notes at the top.",
      "src/report.2024.pdf.md": "Report of the year.",
      "text/alpha/notes.md": "Notes about alpha.",
      "text/notes.txt": "Notes at the top, as text.",
      "text/report.2024.txt": "Another report, with a year in its name.",
    });
    const report = await loadFolders(twin(), { folders: [path.join(root, "src")], copies: [path.join(root, "text")] });
    expect(names(report.sameAs)).toEqual(["notes.txt"]);
    expect(names(report.cameIn)).toEqual(["notes.md", "notes.txt", "report.2024.pdf.md", "report.2024.txt"]);
    addsUp(report);
  });

  it("are read when one of two originals has no words", async () => {
    const root = tree({ "src/scan.txt": "  ", "src/scan.md": "Something else.", "text/scan.txt": "What the scan says." });
    const report = await loadFolders(twin(), { folders: [path.join(root, "src")], copies: [path.join(root, "text")] });
    expect(names(report.cameIn)).toEqual(["scan.md", "scan.txt"]);
    expect(names(report.couldNotRead)).toEqual(["scan.txt"]);
  });

  it("find their original from a folder of copies inside another one", async () => {
    const root = tree({ "src/a.md": "A.", "src/more/b.md": "B.", "src/text/a.txt": "A, as text.", "src/text/extra/more/b.txt": "B, as text." });
    const report = await loadFolders(twin(), { folders: [path.join(root, "src")], copies: [path.join(root, "src/text"), path.join(root, "src/text/extra")] });
    expect(names(report.cameIn)).toEqual(["a.md", "b.md"]);
    expect(names(report.sameAs)).toEqual(["a.txt", "b.txt"]);
    addsUp(report);
  });
});

describe("text copies of what is closed", () => {
  it("stay out when a named folder is refused, wherever the copies stand", async () => {
    const vault = tree({ "private/tax.txt": "Tax.", "work/plan.md": "Plan." });
    const exports = tree({ "copies/tax.txt": "Tax, as text.", "copies/plan.txt": "Plan, as text." });
    const opts = { folders: [path.join(vault, "work"), path.join(vault, "private")], copies: [path.join(exports, "copies")] };
    const listed = await loadFolders(twin(), { ...opts, leaveOut: [path.join(vault, "private")] });
    expect(names(listed.cameIn)).toEqual(["plan.md"]);
    expect(names(listed.sameAs)).toEqual(["plan.txt"]);
    expect(listed.leftOut).toMatchObject([{ name: "tax.txt", why: "text copy that may belong to a closed folder" }]);
    const home = twin();
    refuseFolder(home, path.join(vault, "private"));
    expect(names((await loadFolders(home, opts)).cameIn)).toEqual(["plan.md"]);
  });

  it("beside a closed folder: a copy with its original counts as the same, one without stays out", async () => {
    const root = tree({ "work/plan.md": "Plan.", "private/tax.txt": "Tax.", "text/plan.txt": "Plan, as text.", "text/work/plan.txt": "Plan, as text too.", "text/private/tax.txt": "Tax, as text.", "text/tax.txt": "Tax, as text." });
    const report = await loadFolders(twin(), { folders: [root], copies: [path.join(root, "text")], leaveOut: [path.join(root, "private")] });
    expect(names(report.cameIn)).toEqual(["plan.md"]);
    expect(names(report.sameAs)).toEqual(["plan.txt", "plan.txt"]);
    expect(names(report.leftOut)).toEqual(["tax.txt", "tax.txt"]);
    addsUp(report);
  });

  it.each([".private", "private"])("stay out for a named folder the computer keeps shut: %s", async (name) => {
    const vault = tree({ [`${name}/tax.md`]: "Tax." });
    const exports = tree({ "copies/tax.txt": "Tax, as text." });
    close(path.join(vault, name));
    const report = await loadFolders(twin(), { folders: [path.join(vault, name)], copies: [path.join(exports, "copies")] });
    expect(report.cameIn).toEqual([]);
    expect(names(report.leftOut)).toEqual(["tax.txt"]);
  });

  it("a hidden folder beside them puts no copy in doubt", async () => {
    const root = tree({ "work/plan.md": "Plan.", ".cache/x.txt": "X.", "text/loose.txt": "A loose page." });
    const report = await loadFolders(twin(), { folders: [root], copies: [path.join(root, "text")] });
    expect(names(report.cameIn)).toEqual(["loose.txt", "plan.md"]);
  });

  it("stay out for a forgotten paper without words", async () => {
    const root = tree({ "src/scan.html": "<img src='x.png'>", "text/scan.txt": "What the scan says." });
    const home = twin();
    const bytes = fs.readFileSync(path.join(root, "src/scan.html"));
    const added = await addFile(home, { name: "scan.html", bytes });
    forget(home, added.link);
    const report = await loadFolders(home, { folders: [path.join(root, "src")], copies: [path.join(root, "text")] });
    expect(report.cameIn).toEqual([]);
    expect(names(report.leftOut)).toEqual(["scan.txt"]);
    expect(documents(home)).toEqual([]);
  });

  it("look past a file without an ending", async () => {
    const root = tree({ "src/secret": "?", "src/secret.md": "Secret.", "src/report": "?", "src/report.html": "<p>Report.</p>", "text/secret.txt": "Secret, as text.", "text/report.txt": "Report, as text." });
    const report = await loadFolders(twin(), { folders: [path.join(root, "src")], copies: [path.join(root, "text")], leaveOut: ["secret.md"] });
    expect(names(report.cameIn)).toEqual(["report.html"]);
    expect(names(report.sameAs)).toEqual(["report.txt"]);
    expect(names(report.leftOut)).toEqual(["report", "secret", "secret.md", "secret.txt"]);
  });

  it("stay out for what lies behind a link", async () => {
    const outside = tree({ "tax.txt": "Tax." });
    const root = tree({ "src/a.md": "A.", "text/linked/tax.txt": "Tax, as text.", "text/a.txt": "A, as text." });
    fs.symlinkSync(outside, path.join(root, "src/linked"));
    const report = await loadFolders(twin(), { folders: [path.join(root, "src")], copies: [path.join(root, "text")] });
    expect(names(report.cameIn)).toEqual(["a.md"]);
    expect(names(report.leftOut)).toEqual(["linked", "tax.txt"]);
  });
});

describe("folders named more than once", () => {
  it("count each file once, in the part of the deepest folder", async () => {
    const home = twin();
    const root = tree({ "a.md": "A.", "text/a.txt": "A, as text.", "fixes/one.md": "Corrects: skill: Kubernetes\nIt was one week.\n", "same.md": "Corrects: skill: Kubernetes\nIt was one week.\n" });
    const report = await loadFolders(home, { folders: [root, root, path.join(root, "fixes"), path.join(root, "text")], copies: [path.join(root, "text")], corrections: [path.join(root, "fixes")] });
    expect(report.counts.filesFound).toBe(4);
    expect(report.cameIn.find((one) => one.name === "one.md")?.kind).toBe("correction");
    expect(names(report.sameAs)).toEqual(["a.txt", "same.md"]);
    const db = openTwin(home);
    try { expect(db.prepare("SELECT program FROM piece_origin").all()).toEqual([{ program: CORRECTIONS_ORIGIN }]); } finally { db.close(); }
    addsUp(report);
  });
});

describe("stopping and starting again", () => {
  it("stops in the middle and takes the rest the next time, each once", async () => {
    const home = twin();
    const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${String(i).padStart(2, "0")}.txt`, `Paper number ${i}.`]));
    const root = tree(files);
    const ac = new AbortController();
    // A timer, as a signal comes: it only gets a turn when the load lets go in between.
    const waitForOne = (): void => { if (documents(home).length) ac.abort(); else setImmediate(waitForOne); };
    setImmediate(waitForOne);
    const first = await loadFolders(home, { folders: [root], signal: ac.signal });
    expect(first.stopped).toBe(true);
    expect(first.counts.cameIn).toBeGreaterThan(0);
    expect(first.counts.notReached).toBeGreaterThan(0);
    addsUp(first);
    const second = await loadFolders(home, { folders: [root] });
    expect(second.counts.cameIn).toBe(first.counts.notReached);
    expect(documents(home)).toHaveLength(12);
  });

  it("ends by itself on ctrl-C in the terminal", async () => {
    const home = twin();
    const root = tree(Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`${i}.txt`, `Paper number ${i}.`])));
    const child = spawn(process.execPath, [path.resolve("src/cli.ts"), "load", root, "--home", home, "--share"], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", (chunk) => { out += String(chunk); });
    const ended = new Promise<number | null>((resolve) => child.on("close", resolve));
    while (!documents(home).length && child.exitCode === null) await new Promise((resolve) => setTimeout(resolve, 20));
    child.kill("SIGINT");
    expect(await ended).toBe(130);
    expect(out).toContain("Files found: 1500");
    expect(documents(home).length).toBeLessThan(1500);
  });

  it("still makes the suggestions of a LinkedIn export whose document was in already", async () => {
    const root = tree({ "Skills.csv": "Name\nTypeScript\nSQLite\n" });
    const home = twin();
    const whole = await loadFolders(home, { folders: [root] });
    expect(whole.counts.waiting).toBe(2);
    // Once more from the start: nothing twice.
    fs.rmSync(path.join(home, "intake-seen.json"));
    const again = await loadFolders(home, { folders: [root] });
    expect(again.counts).toMatchObject({ waiting: 0, sameAs: 1, cameIn: 0 });
  });
});

describe("LinkedIn files", () => {
  it("one that cannot be looked at does not drop the others", async () => {
    const root = tree({ "Skills.csv": "Name\nTypeScript\n", "Positions.csv": "Company Name,Title,Description,Location,Started On,Finished On\nNorthwind Labs,Lead,Built,Remote,Jan 2021,Dec 2023\n" });
    const real = fs.lstatSync;
    vi.spyOn(fs, "lstatSync").mockImplementation(((file: fs.PathLike, ...rest: []) => {
      if (String(file).endsWith("Skills.csv")) throw Object.assign(new Error("gone"), { code: "ENOENT" });
      return real(file, ...rest);
    }) as typeof fs.lstatSync);
    const report = await loadFolders(twin(), { folders: [root] });
    expect(names(report.cameIn)).toEqual(["Positions.csv"]);
    expect(names(report.couldNotRead)).toEqual(["Skills.csv"]);
    addsUp(report);
  });

  it("the same export with other spaces is one document, in a look and in the load", async () => {
    const root = tree({ "one/Skills.csv": "Name\nTypeScript\n", "two/Skills.csv": "Name\n  TypeScript\n", "three/Skills.csv": "Name\n  TypeScript\n" });
    const home = twin();
    const looked = await loadFolders(home, { folders: [root], look: true });
    const report = await loadFolders(home, { folders: [root] });
    expect(report.counts).toMatchObject({ cameIn: 1, sameAs: 2, waiting: 1 });
    expect(looked.counts).toMatchObject({ cameIn: 1, sameAs: 2 });
    const more = tree({ "four/Skills.csv": "Name\n   TypeScript\n", "five/Skills.csv": "Name\n   TypeScript\n" });
    expect((await loadFolders(home, { folders: [more] })).counts).toMatchObject({ cameIn: 0, sameAs: 2, waiting: 0 });
    expect(documents(home)).toHaveLength(1);
  });

  it("two that differ only in case are both read", async () => {
    const root = tree({ "Skills.csv": "Name\nTypeScript\n", "skills.csv": "Name\nPottery\n" });
    if (fs.readdirSync(root).length < 2) return; // a disk that does not tell case apart
    const home = twin();
    const report = await loadFolders(home, { folders: [root] });
    expect(report.counts).toMatchObject({ cameIn: 2, waiting: 2 });
    expect(documents(home)).toHaveLength(2);
  });
});

it("the command takes only corrections", async () => {
  const home = twin();
  const root = tree({ "fix.md": "Corrects: skill: Kubernetes\nIt was one week.\n" });
  const child = spawn(process.execPath, [path.resolve("src/cli.ts"), "load", "--corrections", root, "--home", home, "--share"], { stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  child.stdout.on("data", (chunk) => { out += String(chunk); });
  expect(await new Promise((resolve) => child.on("close", resolve))).toBe(0);
  expect(out).toContain("Came in: 1");
});
