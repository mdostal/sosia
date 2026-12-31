import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { makeOwnTwin as createOwnTwin } from "../first-run.ts";
import { openTwin } from "../home.ts";
import { SEEN_FILE } from "../intake-constants.ts";
import { formatShareableReport, lookLoad, runLoad } from "../load.ts";
import { readGigradarFeed } from "../material/gigradar-profile.ts";
import { addFile } from "../record.ts";
import { writeForSosia } from "./fixtures/gigradar-writer.ts";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeOwnTwin(): { home: string } {
  const dir = makeTempDir("sosia-load-home-");
  const home = path.join(dir, "twin");
  createOwnTwin(home, "Maren Solberg");
  return { home };
}

/** Minimal valid PDF with no text (blank page), which pdfjs reads as empty text ("no text"). */
function blankPdfBytes(): Buffer {
  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >> endobj
xref
0 4
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
trailer << /Size 4 /Root 1 0 R >>
startxref
190
%%EOF
`;
  return Buffer.from(pdf, "utf8");
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("bulk load (rt-23)", () => {
  it("looks at a folder with many types and doubles without storing anything", async () => {
    const { home } = makeOwnTwin();
    const src = makeTempDir("sosia-load-look-");
    fs.writeFileSync(path.join(src, "bio.txt"), "Maren Solberg builds distributed systems at Kestrel Works.");
    fs.writeFileSync(path.join(src, "bio-copy.txt"), "Maren Solberg builds distributed systems at Kestrel Works.");
    fs.writeFileSync(path.join(src, "notes.md"), "Architecture notes on storage engines.");
    fs.writeFileSync(path.join(src, "message.eml"), "From: maren@example.test\nSubject: Hi\n\nHello");
    fs.writeFileSync(path.join(src, "call.vtt"), "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nMaren: Hello");
    fs.writeFileSync(path.join(src, "blood-test.txt"), "Lab results");
    fs.writeFileSync(path.join(src, ".hidden-note.txt"), "Hidden");
    fs.writeFileSync(path.join(src, "photo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const plan = await lookLoad(home, { folders: [src] });
    expect(plan.filesFound).toBe(8);
    expect(plan.wouldRead.total).toBe(2);
    expect(plan.wouldRead.byType.txt).toBe(1);
    expect(plan.wouldRead.byType.md).toBe(1);
    expect(plan.sameAs.length).toBe(1);
    expect(plan.leftOut.length).toBe(5);
    expect(plan.couldNotBeRead.length).toBe(0);
    expect(plan.wouldRead.total + plan.sameAs.length + plan.leftOut.length + plan.couldNotBeRead.length).toBe(plan.filesFound);

    // Nothing was stored.
    const db = openTwin(home);
    try {
      const count = (db.prepare("SELECT COUNT(*) AS n FROM documents").get() as { n: number }).n;
      expect(count).toBe(0);
    } finally {
      db.close();
    }
    expect(fs.existsSync(path.join(home, SEEN_FILE))).toBe(false);
  });

  it("resumes a stopped load without storing anything twice", async () => {
    const { home } = makeOwnTwin();
    const src = makeTempDir("sosia-load-resume-");
    fs.writeFileSync(path.join(src, "a.txt"), "First document about Maren Solberg.");
    fs.writeFileSync(path.join(src, "b.txt"), "Second document about Kestrel Works.");

    const controller = new AbortController();
    controller.abort();
    const stopped = await runLoad(home, { folders: [src], signal: controller.signal });
    expect(stopped.stopped).toBe(true);
    expect(stopped.cameIn.length).toBe(0);

    const first = await runLoad(home, { folders: [src] });
    expect(first.stopped).toBe(false);
    expect(first.cameIn.length).toBe(2);
    expect(first.sameAs.length).toBe(0);

    // Running again after completion sees both as already loaded, nothing added twice.
    const second = await runLoad(home, { folders: [src] });
    expect(second.cameIn.length).toBe(0);
    expect(second.sameAs.length).toBe(2);
    expect(second.cameIn.length + second.sameAs.length + second.leftOut.length + second.couldNotBeRead.length).toBe(second.filesFound);

    const db = openTwin(home);
    try {
      const count = (db.prepare("SELECT COUNT(*) AS n FROM documents").get() as { n: number }).n;
      expect(count).toBe(2);
    } finally {
      db.close();
    }
  });

  it("never opens files on the leave-out list and never lists refused folders", async () => {
    const { home } = makeOwnTwin();
    const src = makeTempDir("sosia-load-leaveout-");
    const privateDir = path.join(src, "private-box");
    fs.mkdirSync(privateDir);
    fs.writeFileSync(path.join(privateDir, "inside.txt"), "Should never be listed or read.");
    const keptOutFile = path.join(src, "do-not-open.txt");
    fs.writeFileSync(keptOutFile, "Secret content");
    fs.chmodSync(keptOutFile, 0o000);
    fs.writeFileSync(path.join(src, "ok.txt"), "Public work summary for Maren Solberg.");

    const leaveOutFile = path.join(makeTempDir("sosia-leaveout-list-"), "leave-out.txt");
    fs.writeFileSync(leaveOutFile, `# comment\ndo-not-open.txt\n${privateDir}\n`);

    try {
      const report = await runLoad(home, { folders: [src], leaveOutFile });
      expect(report.refusedFolders).toBe(1);
      expect(report.filesFound).toBe(2); // inside.txt was never listed
      expect(report.cameIn.map((x) => x.name)).toEqual(["ok.txt"]);
      expect(report.leftOut).toEqual([{ name: "do-not-open.txt", why: "on the leave-out list" }]);
      expect(report.couldNotBeRead).toEqual([]);
      expect(report.cameIn.length + report.sameAs.length + report.leftOut.length + report.couldNotBeRead.length).toBe(report.filesFound);
    } finally {
      fs.chmodSync(keptOutFile, 0o600);
    }
  });

  it("hands loose LinkedIn CSVs in one folder to the LinkedIn reader and leaves other CSVs out", async () => {
    const { home } = makeOwnTwin();
    const src = makeTempDir("sosia-load-linkedin-");
    fs.writeFileSync(path.join(src, "Skills.csv"), "Name\nDistributed Systems\nRust\n");
    fs.writeFileSync(path.join(src, "Positions.csv"), "Company Name,Title,Description,Started On,Finished On\nKestrel Works,Staff Engineer,Built storage,Jan 2021,Dec 2024\n");
    fs.writeFileSync(path.join(src, "Messages.csv"), "FROM,TO,CONTENT\nA,B,Hello\n");

    const report = await runLoad(home, { folders: [src] });
    expect(report.filesFound).toBe(3);
    expect(report.cameIn.length).toBe(2);
    expect(report.cameIn.every((x) => x.kind === "linkedin")).toBe(true);
    expect(report.leftOut).toEqual([{ name: "Messages.csv", why: "not a kind Sosia reads" }]);
    expect(report.waitingForOwner).toBeGreaterThan(0);
    expect(report.cameIn.length + report.sameAs.length + report.leftOut.length + report.couldNotBeRead.length).toBe(report.filesFound);

    // No new fact has the owner's yes.
    const db = openTwin(home);
    try {
      const confirmed = (db.prepare("SELECT COUNT(*) AS n FROM career_nodes WHERE confirmation_state = 'owner_confirmed'").get() as { n: number }).n;
      expect(confirmed).toBe(0);
    } finally {
      db.close();
    }
  });

  it("treats text copies in --copies with a matching original stem as 'the same as', and reads ones without an original", async () => {
    const { home } = makeOwnTwin();
    const originals = makeTempDir("sosia-load-orig-");
    const copies = makeTempDir("sosia-load-copies-");
    fs.writeFileSync(path.join(originals, "Resume.md"), "Maren Solberg — Staff Engineer");
    fs.writeFileSync(path.join(copies, "resume.txt"), "Maren Solberg — Staff Engineer (plain text copy)");
    fs.writeFileSync(path.join(copies, "standalone.txt"), "Standalone note with no original.");

    const report = await runLoad(home, { folders: [originals], copies: [copies] });
    expect(report.filesFound).toBe(3);
    expect(report.cameIn.map((x) => x.name).sort()).toEqual(["Resume.md", "standalone.txt"]);
    expect(report.sameAs).toEqual([{ name: "resume.txt", why: "text copy of an original in this load" }]);
    expect(report.cameIn.length + report.sameAs.length + report.leftOut.length + report.couldNotBeRead.length).toBe(report.filesFound);
  });

  it("detects doubles by content across folders and against files already in the twin or from sosia feed", async () => {
    const { home } = makeOwnTwin();
    const folderA = makeTempDir("sosia-load-dup-a-");
    const folderB = makeTempDir("sosia-load-dup-b-");
    const feedDir = makeTempDir("sosia-load-feed-");

    // 1. Put a document in via sosia feed first.
    const feedDocText = "Maren Solberg led the migration at Kestrel Works.";
    writeForSosia(feedDir, {
      roles: [],
      files: [{ name: "indexed.txt", kind: "original", text: feedDocText }],
    });
    await readGigradarFeed(home, feedDir);

    // 2. Also add a document directly via addFile.
    await addFile(home, { name: "existing.txt", bytes: Buffer.from("Existing twin document with   extra spaces.", "utf8") });

    // 3. Put matching files in folderA and folderB (same text with different whitespace).
    fs.writeFileSync(path.join(folderA, "from-feed.txt"), "Maren Solberg led the migration   at Kestrel Works.");
    fs.writeFileSync(path.join(folderA, "existing-norm.txt"), "Existing twin document with extra spaces.");
    fs.writeFileSync(path.join(folderA, "fresh.txt"), "Brand new document for Maren Solberg.");
    fs.writeFileSync(path.join(folderB, "fresh-dup.txt"), "Brand new document\nfor Maren Solberg.");

    const report = await runLoad(home, { folders: [folderA, folderB] });
    expect(report.filesFound).toBe(4);
    expect(report.cameIn.map((x) => x.name)).toEqual(["fresh.txt"]);
    expect(report.sameAs.map((x) => x.name).sort()).toEqual(["existing-norm.txt", "fresh-dup.txt", "from-feed.txt"]);
    expect(report.cameIn.length + report.sameAs.length + report.leftOut.length + report.couldNotBeRead.length).toBe(report.filesFound);
  });

  it("reports a scan without words as 'could not be read', never 'came in'", async () => {
    const { home } = makeOwnTwin();
    const src = makeTempDir("sosia-load-scan-");
    fs.writeFileSync(path.join(src, "scan.pdf"), blankPdfBytes());

    const report = await runLoad(home, { folders: [src] });
    expect(report.filesFound).toBe(1);
    expect(report.cameIn.length).toBe(0);
    expect(report.couldNotBeRead.length).toBe(1);
    expect(report.couldNotBeRead[0]!.name).toBe("scan.pdf");
    expect(report.couldNotBeRead[0]!.why).toMatch(/text|words|pictures/i);
    expect(report.cameIn.length + report.sameAs.length + report.leftOut.length + report.couldNotBeRead.length).toBe(report.filesFound);
  });

  it("counts hidden files and symlinks as left out, and shareable report holds counts only with no names", async () => {
    const { home } = makeOwnTwin();
    const src = makeTempDir("sosia-load-share-");
    const target = path.join(src, "Maren-Solberg-Resume.txt");
    fs.writeFileSync(target, "Maren Solberg resume content.");
    fs.writeFileSync(path.join(src, ".DS_Store"), "hidden");
    fs.symlinkSync(target, path.join(src, "resume-link.txt"));

    const report = await runLoad(home, { folders: [src] });
    expect(report.filesFound).toBe(3);
    expect(report.cameIn.length).toBe(1);
    expect(report.leftOut.length).toBe(2);
    expect(report.cameIn.length + report.sameAs.length + report.leftOut.length + report.couldNotBeRead.length).toBe(report.filesFound);

    const shared = formatShareableReport(report);
    expect(shared).toContain("Files found: 3");
    expect(shared).toContain("Came in: 1");
    expect(shared).toContain("Left out: 2");
    expect(shared).not.toContain("Maren");
    expect(shared).not.toContain("Solberg");
    expect(shared).not.toContain("Resume");
    expect(shared).not.toContain(".DS_Store");
    expect(shared).not.toContain(src);
  });

  it("works from the CLI with --look and --share", () => {
    const { home } = makeOwnTwin();
    const src = makeTempDir("sosia-load-cli-");
    fs.writeFileSync(path.join(src, "work.txt"), "Maren Solberg work history.");

    const lookOut = execFileSync(process.execPath, ["src/cli.ts", "load", src, "--look", "--home", home], {
      cwd: path.resolve(import.meta.dirname, "../.."),
      encoding: "utf8",
    });
    const plan = JSON.parse(lookOut) as { filesFound: number; wouldRead: { total: number } };
    expect(plan.filesFound).toBe(1);
    expect(plan.wouldRead.total).toBe(1);

    const shareOut = execFileSync(process.execPath, ["src/cli.ts", "load", src, "--share", "--home", home], {
      cwd: path.resolve(import.meta.dirname, "../.."),
      encoding: "utf8",
    });
    expect(shareOut).toContain("Files found: 1");
    expect(shareOut).toContain("Came in: 1");
    expect(shareOut).not.toContain("work.txt");
  });
});
