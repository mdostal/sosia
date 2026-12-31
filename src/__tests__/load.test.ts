import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { makeOwnTwin as createOwnTwin } from "../first-run.ts";
import { openTwin } from "../home.ts";
import { SEEN_FILE } from "../intake.ts";
import { CORRECTIONS_ORIGIN, formatShareableReport, loadFolders } from "../load.ts";
import { readGigradarFeed } from "../material/gigradar-profile.ts";
import { createHash } from "node:crypto";

const temps: string[] = [];
function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of temps.splice(0)) {
    try {
      // Restore permissions if a test made a file unreadable
      const walk = (d: string) => {
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, entry.name);
          if (entry.isDirectory() && !entry.isSymbolicLink()) {
            try { fs.chmodSync(full, 0o700); } catch {}
            walk(full);
          } else if (!entry.isSymbolicLink()) {
            try { fs.chmodSync(full, 0o600); } catch {}
          }
        }
      };
      walk(dir);
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeOwnTwin(name = "Alex Rivera"): string {
  const home = tempDir("sosia-load-home-");
  createOwnTwin(home, name);
  return home;
}

function docCount(home: string): number {
  const db = openTwin(home);
  try {
    return (db.prepare("SELECT COUNT(*) AS n FROM documents").get() as { n: number }).n;
  } finally {
    db.close();
  }
}

function confirmedFactCount(home: string): number {
  const db = openTwin(home);
  try {
    return (db.prepare("SELECT COUNT(*) AS n FROM career_nodes WHERE confirmation_state = 'owner_confirmed'").get() as { n: number }).n;
  } finally {
    db.close();
  }
}

describe("rt-23 bulk load", () => {
  it("looks at a mixed folder with doubles and stores nothing", async () => {
    const home = makeOwnTwin();
    const folder = tempDir("sosia-load-src-");

    fs.writeFileSync(path.join(folder, "resume.txt"), "Alex Rivera built distributed systems in TypeScript.\n");
    fs.writeFileSync(path.join(folder, "resume-copy.txt"), "Alex Rivera   built   distributed systems in TypeScript.\n");
    fs.writeFileSync(path.join(folder, "notes.md"), "# Project Notes\nMigrated the billing pipeline.\n");
    fs.writeFileSync(path.join(folder, "mail-thread.eml"), "From: Alex Rivera <alex@example.com>\nSubject: Hi\n\nHello.\n");
    fs.writeFileSync(path.join(folder, "call.vtt"), "WEBVTT\n\n00:00.000 --> 00:02.000\nAlex: Hello\n");
    fs.writeFileSync(path.join(folder, "family-health-summary.txt"), "Annual checkup notes.\n");
    fs.writeFileSync(path.join(folder, ".hidden-note.txt"), "Secret.\n");
    fs.symlinkSync(path.join(folder, "resume.txt"), path.join(folder, "link-to-resume.txt"));
    fs.writeFileSync(path.join(folder, "photo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    fs.writeFileSync(path.join(folder, "blank.txt"), "   \n\t  ");

    const report = await loadFolders(home, { folders: [folder], look: true });

    expect(report.mode).toBe("look");
    expect(report.counts.filesFound).toBe(10);
    expect(report.counts.cameIn).toBe(2); // resume.txt, notes.md
    expect(report.counts.sameAs).toBe(1); // resume-copy.txt (same normalized text)
    expect(report.counts.leftOut).toBe(6); // mail, vtt, health, hidden, symlink, png
    expect(report.counts.couldNotRead).toBe(1); // blank.txt (no text)
    expect(
      report.counts.cameIn + report.counts.sameAs + report.counts.leftOut + report.counts.couldNotRead,
    ).toBe(report.counts.filesFound);

    // Nothing stored anywhere
    expect(docCount(home)).toBe(0);
    expect(fs.existsSync(path.join(home, SEEN_FILE))).toBe(false);
  });

  it("loads loose LinkedIn CSVs as one export, leaves other CSVs out, and never confirms facts", async () => {
    const home = makeOwnTwin();
    const folder = tempDir("sosia-load-li-");

    fs.writeFileSync(
      path.join(folder, "Positions.csv"),
      "Company Name,Title,Description,Location,Started On,Finished On\nNorthwind Labs,Lead Engineer,Built APIs,Remote,Jan 2021,Dec 2023\n",
    );
    fs.writeFileSync(path.join(folder, "Skills.csv"), "Name\nTypeScript\nSQLite\n");
    fs.writeFileSync(path.join(folder, "budget.csv"), "Month,Amount\nJan,100\n");

    const confirmedBefore = confirmedFactCount(home);
    const report = await loadFolders(home, { folders: [folder] });

    expect(report.counts.filesFound).toBe(3);
    expect(report.counts.cameIn).toBe(2); // Positions.csv + Skills.csv
    expect(report.counts.leftOut).toBe(1); // budget.csv
    expect(report.leftOut[0]?.why).toBe("not a kind Sosia reads");
    expect(report.counts.waiting).toBeGreaterThan(0);
    expect(confirmedFactCount(home)).toBe(confirmedBefore);
    expect(docCount(home)).toBe(1); // one combined LinkedIn export document
  });

  it("never opens files on the leave-out list and counts refused folders without listing them", async () => {
    const home = makeOwnTwin();
    const folder = tempDir("sosia-load-leaveout-");
    const privateDir = path.join(folder, "private-box");
    fs.mkdirSync(privateDir);
    fs.writeFileSync(path.join(privateDir, "secret.txt"), "Must not be listed.\n");

    const blockedFile = path.join(folder, "do-not-open.txt");
    fs.writeFileSync(blockedFile, "Should never be opened.\n");
    fs.chmodSync(blockedFile, 0o000);

    const leaveOutFile = path.join(tempDir("sosia-load-list-"), "leave-out.txt");
    fs.writeFileSync(leaveOutFile, "# comment\ndo-not-open.txt\n");

    fs.writeFileSync(path.join(folder, "ok.txt"), "Alex Rivera wrote a compiler.\n");

    const report = await loadFolders(home, {
      folders: [folder],
      leaveOut: [privateDir],
      leaveOutFile,
    });

    expect(report.counts.refusedFolders).toBe(1);
    expect(report.counts.cameIn).toBe(1);
    expect(report.counts.leftOut).toBe(1);
    expect(report.leftOut[0]?.name).toBe("do-not-open.txt");
    expect(report.leftOut[0]?.why).toBe("on the leave-out list");
    expect(report.counts.couldNotRead).toBe(0);
    // secret.txt inside private-box was never listed
    expect(report.counts.filesFound).toBe(2);
    expect(JSON.stringify(report)).not.toContain("secret.txt");
  });

  it("handles --copies so copies of originals are sameAs and orphan copies are read", async () => {
    const home = makeOwnTwin();
    const originals = tempDir("sosia-load-orig-");
    const copies = tempDir("sosia-load-copies-");

    fs.writeFileSync(path.join(originals, "architecture.html"), "<html><body><p>System design notes by Alex Rivera.</p></body></html>");
    fs.writeFileSync(path.join(copies, "architecture.txt"), "System design notes by Alex Rivera (plain text copy).");
    fs.writeFileSync(path.join(copies, "orphan-note.txt"), "Standalone note with no original.");

    const report = await loadFolders(home, { folders: [originals], copies: [copies] });

    expect(report.counts.filesFound).toBe(3);
    expect(report.counts.cameIn).toBe(2); // architecture.html + orphan-note.txt
    expect(report.counts.sameAs).toBe(1); // architecture.txt
    expect(report.sameAs[0]?.name).toBe("architecture.txt");
    expect(docCount(home)).toBe(2);
  });

  it("matches a copy to its original by folder and name, and lets the original decide", async () => {
    const home = makeOwnTwin();
    const root = tempDir("sosia-load-tree-");
    const put = (file: string, text: string | Buffer) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
    put("sources/shop/about.md", "The kiln shop, as written.");
    put("sources/shop/family-health.md", "Not for the twin.");
    put("sources/shop/Languages.csv", "Name\nEsperanto\n");
    put("sources/shop/scan.txt", "   ");
    put("text/shop/about.txt", "The kiln shop, taken out of the file.");
    put("text/site/about.txt", "Another page that is also called about.");
    put("text/shop/family-health.md.txt", "Not for the twin either.");
    put("text/shop/Languages.csv.txt", "Speaks Esperanto.");
    put("text/shop/scan.txt", "What the scan said.");
    const report = await loadFolders(home, { folders: [root], copies: [path.join(root, "text")] });
    expect(report.cameIn.map((one) => one.name).sort()).toEqual(["Languages.csv.txt", "about.md", "about.txt", "scan.txt"]);
    expect(report.sameAs).toMatchObject([{ name: "about.txt" }]);
    expect(report.leftOut.map((one) => one.name).sort()).toEqual(["Languages.csv", "family-health.md", "family-health.md.txt"]);
    expect(report.couldNotRead).toMatchObject([{ name: "scan.txt" }]);
    expect(report.counts.filesFound).toBe(9);
  });

  it("keeps a wrongly named file in on the owner's word, but never against the leave-out list", async () => {
    const home = makeOwnTwin();
    const folder = tempDir("sosia-load-keep-");
    fs.writeFileSync(path.join(folder, "resume-health-software.txt"), "Built software for clinics.");
    fs.writeFileSync(path.join(folder, "family-health.txt"), "Private.");
    const keep = ["resume-health-software.txt", "family-health.txt"];
    const report = await loadFolders(home, { folders: [folder], keep, leaveOut: ["family-health.txt"] });
    expect(report.cameIn.map((one) => one.name)).toEqual(["resume-health-software.txt"]);
    expect(report.leftOut).toMatchObject([{ name: "family-health.txt", why: "on the leave-out list" }]);
  });

  it("loads --corrections with origin 'notes of your corrections', date, denies suggestions, and correctionsToLookAt", async () => {
    const home = makeOwnTwin();
    const corrections = tempDir("sosia-load-corr-");

    fs.writeFileSync(
      path.join(corrections, "fix-k8s.md"),
      "---\ndate: 2024-05-12\n---\n# Correction note\nCorrects: skill: Kubernetes\nOlder resume overstated Kubernetes depth.\n",
    );
    fs.writeFileSync(
      path.join(corrections, "fix-k8s-dup.md"),
      "---\ndate: 2024-05-12\n---\n# Correction note\nCorrects: skill: Kubernetes\nOlder resume overstated Kubernetes depth.\n",
    );
    fs.writeFileSync(
      path.join(corrections, "general-note.md"),
      "# Unstructured note\nRemember to double-check the 2021 dates.\n",
    );

    const confirmedBefore = confirmedFactCount(home);
    const report = await loadFolders(home, { folders: [], corrections: [corrections] });

    expect(report.counts.filesFound).toBe(3);
    expect(report.counts.cameIn).toBe(2); // fix-k8s.md + general-note.md
    expect(report.counts.sameAs).toBe(1); // fix-k8s-dup.md
    expect(report.counts.correctionsToLookAt).toBe(1); // general-note.md
    expect(report.counts.waiting).toBeGreaterThan(0);
    expect(confirmedFactCount(home)).toBe(confirmedBefore);
    expect(report.cameIn.find((e) => e.name.startsWith("fix-k8s"))?.date).toBe("2024-05-12");

    // Origin is "notes of your corrections", and never written to writing.db
    const db = openTwin(home);
    try {
      const origins = db.prepare("SELECT program FROM piece_origin").all() as Array<{ program: string }>;
      expect(origins.length).toBe(2);
      expect(origins.every((o) => o.program === CORRECTIONS_ORIGIN)).toBe(true);
    } finally {
      db.close();
    }
    expect(fs.existsSync(path.join(home, "writing.db"))).toBe(false);

    const shareable = formatShareableReport(report);
    expect(shareable).toContain("Corrections to look at: 1");
    expect(shareable).not.toContain("fix-k8s");
    expect(shareable).not.toContain("general-note");
  });

  it("resumes after being stopped and stores nothing twice", async () => {
    const home = makeOwnTwin();
    const folder = tempDir("sosia-load-resume-");

    fs.writeFileSync(path.join(folder, "a.txt"), "First document about caching.\n");
    fs.writeFileSync(path.join(folder, "b.txt"), "Second document about queues.\n");

    const ac = new AbortController();
    ac.abort();
    const stoppedReport = await loadFolders(home, { folders: [folder], signal: ac.signal });
    expect(stoppedReport.stopped).toBe(true);
    expect(stoppedReport.counts).toMatchObject({ filesFound: 2, notReached: 2, cameIn: 0 });
    expect(docCount(home)).toBe(0);

    const first = await loadFolders(home, { folders: [folder] });
    expect(first.stopped).toBe(false);
    expect(first.counts.cameIn).toBe(2);
    expect(docCount(home)).toBe(2);

    // Add a third file and run again: first two are sameAs, third comes in
    fs.writeFileSync(path.join(folder, "c.txt"), "Third document about indexing.\n");
    const resumed = await loadFolders(home, { folders: [folder] });
    expect(resumed.counts.cameIn).toBe(1);
    expect(resumed.counts.sameAs).toBe(2);
    expect(docCount(home)).toBe(3);
  });

  it("deduplicates files already in through sosia feed in either order", async () => {
    const content = "Alex Rivera led the data platform migration in 2023.\n";
    const hash = createHash("sha256").update(content).digest("hex");

    // Order A: feed first, then load
    const homeA = makeOwnTwin();
    const feedDirA = tempDir("sosia-feed-a-");
    fs.chmodSync(feedDirA, 0o700);
    fs.mkdirSync(path.join(feedDirA, "files"), { mode: 0o700 });
    fs.writeFileSync(path.join(feedDirA, "files", hash), content, { mode: 0o600 });
    fs.writeFileSync(
      path.join(feedDirA, "manifest.json"),
      JSON.stringify({ format: 1, writtenAt: "2026-01-01T00:00:00Z", files: [{ hash, name: "platform.txt", kind: "original" }], recordings: [] }),
      { mode: 0o600 },
    );
    fs.writeFileSync(path.join(feedDirA, "profile.json"), JSON.stringify({ roles: [], items: [] }), { mode: 0o600 });

    await readGigradarFeed(homeA, feedDirA);
    expect(docCount(homeA)).toBe(1);

    const folderA = tempDir("sosia-load-after-feed-");
    fs.writeFileSync(path.join(folderA, "platform-from-disk.txt"), content);
    const reportA = await loadFolders(homeA, { folders: [folderA] });
    expect(reportA.counts.cameIn).toBe(0);
    expect(reportA.counts.sameAs).toBe(1);
    expect(docCount(homeA)).toBe(1);

    // Order B: load first, then feed, then load again
    const homeB = makeOwnTwin();
    const folderB = tempDir("sosia-load-before-feed-");
    fs.writeFileSync(path.join(folderB, "platform-from-disk.txt"), content);
    const reportB1 = await loadFolders(homeB, { folders: [folderB] });
    expect(reportB1.counts.cameIn).toBe(1);
    expect(docCount(homeB)).toBe(1);

    const feedDirB = tempDir("sosia-feed-b-");
    fs.chmodSync(feedDirB, 0o700);
    fs.mkdirSync(path.join(feedDirB, "files"), { mode: 0o700 });
    fs.writeFileSync(path.join(feedDirB, "files", hash), content, { mode: 0o600 });
    fs.writeFileSync(
      path.join(feedDirB, "manifest.json"),
      JSON.stringify({ format: 1, writtenAt: "2026-01-01T00:00:00Z", files: [{ hash, name: "platform.txt", kind: "original" }], recordings: [] }),
      { mode: 0o600 },
    );
    fs.writeFileSync(path.join(feedDirB, "profile.json"), JSON.stringify({ roles: [], items: [] }), { mode: 0o600 });

    await readGigradarFeed(homeB, feedDirB);
    expect(docCount(homeB)).toBe(1);
  });

  it("formats shareable report with counts only and no file, folder, or owner names", async () => {
    const home = makeOwnTwin("Jordan Vance");
    const folder = tempDir("sosia-load-share-");
    fs.writeFileSync(path.join(folder, "secret-project-alpha.txt"), "Jordan Vance built Alpha.\n");
    fs.writeFileSync(path.join(folder, "family-health-record.txt"), "Checkup.\n");

    const report = await loadFolders(home, { folders: [folder], look: true });
    const text = formatShareableReport(report);

    expect(text).toContain("Files found: 2");
    expect(text).toContain("Came in: 1");
    expect(text).toContain("Left out: 1");
    expect(text).not.toContain("secret-project-alpha");
    expect(text).not.toContain("family-health-record");
    expect(text).not.toContain("Jordan Vance");
    expect(text).not.toContain(folder);
  });

  it("runs via sosia load CLI with --look and --share", () => {
    const home = makeOwnTwin("Casey Morgan");
    const folder = tempDir("sosia-load-cli-");
    fs.writeFileSync(path.join(folder, "work-log.txt"), "Casey Morgan shipped v2.\n");

    const out = execFileSync(
      process.execPath,
      [path.resolve("src/cli.ts"), "load", folder, "--home", home, "--look", "--share"],
      { encoding: "utf8" },
    );
    expect(out).toContain("Files found: 1");
    expect(out).toContain("Came in: 1");
    expect(out).not.toContain("work-log");
    expect(out).not.toContain("Casey Morgan");
    expect(docCount(home)).toBe(0);
  });
});
