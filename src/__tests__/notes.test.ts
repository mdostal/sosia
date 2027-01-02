// Notes other programs keep about the owner (story rt-20): one dev:ino walker,
// opaque IDs, zero trace of refused folders, O_NOFOLLOW, atomic batches,
// hardened Markdown parsing, suggestion-identity corrections, and origin
// tracking. Made-up people and folders only.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { careerCards } from "../career-cards.ts";
import { makeDemo } from "../demo.ts";
import { forget } from "../forget.ts";
import { openTwin } from "../home.ts";
import { refuseFolder } from "../intake.ts";
import { listNotesFolder, parseNote, readTickedNotes } from "../material/notes.ts";
import { listWaiting } from "../owner.ts";
import { accept, listSuggestions, MirrorError, refuse, suggest } from "../record.ts";
import { statesFor } from "../state.ts";
import { open } from "../twin.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-notes-"));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const NOW = "2026-07-01T10:00:00.000Z";

function twin(mode: "own" | "mirror" = "own"): string {
  const home = path.join(root, `twin-${mode}`);
  makeDemo({ home, mode });
  return home;
}

function read<T>(home: string, work: (db: ReturnType<typeof openTwin>) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function put(file: string, text: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
  return file;
}

function call(
  port: number,
  opts: { method?: string; path: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; text: string; json: any }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path, headers: opts.headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json: any = null;
          try {
            json = JSON.parse(text);
          } catch {
            // non-JSON
          }
          resolve({ status: res.statusCode ?? 0, text, json });
        });
      },
    );
    req.on("error", reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

describe("notes adapter (rt-20)", () => {
  it("lists only opaque IDs, titles and dates, and stores nothing until ticked (AC 1)", () => {
    const home = twin();
    const folder = path.join(root, "mnemosyne");
    put(
      path.join(folder, "2025-kiln-role.md"),
      [
        "---",
        "title: Cedar Kilns role",
        "date: 2025-04-12",
        "---",
        "# Cedar Kilns role",
        "",
        "Role: Lead Potter at Cedar Kilns (2023-2025)",
        "Skill: Glaze chemistry",
      ].join("\n"),
    );
    put(path.join(folder, "workshop-training.md"), ["# Raku Firing Workshop", "", "Training: High-temp Raku firing (2024)"].join("\n"));

    const docsBefore = read(home, (db) => db.prepare("SELECT count(*) AS n FROM documents").get() as { n: number }).n;
    const suggestionsBefore = read(home, (db) => listSuggestions(db).length);

    const listed = listNotesFolder(home, folder);
    expect(Object.keys(listed)).toEqual(["notes"]);
    expect(listed.notes).toHaveLength(2);
    for (const note of listed.notes) {
      expect(Object.keys(note).sort()).toEqual(["date", "id", "title"]);
      expect(note.id).toMatch(/^[0-9a-f]{24}$/);
      expect(note.title).toBeTruthy();
      expect(note.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }

    const docsAfter = read(home, (db) => db.prepare("SELECT count(*) AS n FROM documents").get() as { n: number }).n;
    const suggestionsAfter = read(home, (db) => listSuggestions(db).length);
    expect(docsAfter).toBe(docsBefore);
    expect(suggestionsAfter).toBe(suggestionsBefore);
    expect(fs.readdirSync(folder).sort()).toEqual(["2025-kiln-role.md", "workshop-training.md"]);
  });

  it("keeps a ticked note as a document, gives waiting suggestions with origin, and opens at the line (AC 3)", () => {
    const home = twin();
    const folder = path.join(root, "mnemosyne");
    put(
      path.join(folder, "cedar.md"),
      [
        "---",
        "title: Cedar Kilns notes",
        "date: 2025-06-10",
        "---",
        "# Cedar Kilns notes",
        "",
        "Role: Lead Potter at Cedar Kilns (2023-2025)",
        "Skill: Glaze chemistry",
        "Decision: Switched studio to electric kilns (2024)",
      ].join("\n"),
    );

    const listed = listNotesFolder(home, folder);
    const outcome = readTickedNotes(home, { folder, notes: [listed.notes[0]!.id], program: "atelier-notes" }, { now: NOW });
    expect(outcome.read).toHaveLength(1);
    expect(outcome.read[0]!.added).toBe(true);
    expect(outcome.suggested).toBe(3);
    expect(outcome.seen).toBe(0);

    const docLink = outcome.read[0]!.link;
    const allWaiting = read(home, (db) => listSuggestions(db, "waiting").filter((row) => row.source.startsWith(docLink)));
    expect(allWaiting).toHaveLength(3);
    // rt-63: role stands on careerCards; skill and milestone stay in listWaiting.
    expect(read(home, (db) => listWaiting(db).items.filter((row) => row.from?.startsWith(docLink)))).toHaveLength(2);
    expect(read(home, (db) => careerCards(db).cards.find((c) => c.employer === "Cedar Kilns")?.lines.some((l) => l.kind === "role" && l.name === "Lead Potter"))).toBe(true);

    for (const row of allWaiting) {
      expect(row.source).toMatch(new RegExp(`^${docLink}#line=\\d+$`));
      const opened = read(home, (db) => open(db, row.source));
      expect(opened && "lines" in opened ? opened.lines.find((line) => line.here)?.text : null).toBe(row.passage);
      const origin = read(home, (db) => db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(`sosia:suggestion/${row.id}`) as { program: string } | undefined);
      expect(origin).toEqual({ program: "atelier-notes" });
    }
    const docOrigin = read(home, (db) => db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(docLink) as { program: string } | undefined);
    expect(docOrigin).toEqual({ program: "atelier-notes" });
  });

  it("shows corrections beside the piece for skills, roles with employers, and untyped non-skills without taking either away (AC 4, Finding 5)", () => {
    const home = twin();
    const folder = path.join(root, "mnemosyne");
    put(
      path.join(folder, "earlier.md"),
      [
        "# Studio history",
        "",
        "Role: Lead Potter at Cedar Kilns (2023-2025)",
        "Decision: Switched studio to electric kilns (2024)",
        "Skill: Terraform",
      ].join("\n"),
    );
    put(
      path.join(folder, "correction.md"),
      [
        "# Studio corrections",
        "",
        "Corrects: Role: Lead Potter at Cedar Kilns — actually Senior Potter",
        "Corrects: Switched studio to electric kilns — kept one gas kiln",
        "Corrects: Skill: Terraform — never used Terraform",
        "Corrects: Completely Unknown Thing — should not fall back to skill",
      ].join("\n"),
    );

    const listed = listNotesFolder(home, folder);
    const outcome = readTickedNotes(home, { folder, notes: listed.notes.map((n) => n.id) }, { now: NOW });
    expect(outcome.read).toHaveLength(2);
    expect(outcome.suggested).toBe(6);
    expect(outcome.skipped.some((s) => s.reason.includes("Could not tell which piece"))).toBe(true);

    const waiting = read(home, (db) => listWaiting(db).items);
    for (const name of ["Switched studio to electric kilns", "Terraform"]) {
      const pair = waiting.filter((row) => row.change?.name === name);
      expect(pair, name).toHaveLength(2);
      const original = pair.find((row) => row.change?.do === "fact")!;
      const correction = pair.find((row) => row.change?.do === "evidence" && row.change.stance === "denies")!;
      expect(correction.against).toContainEqual(expect.objectContaining({ link: original.link, suggestion: original.id, stance: "affirms" }));
      expect(original.against).toContainEqual(expect.objectContaining({ link: correction.link, suggestion: correction.id, stance: "denies" }));
    }
    // rt-63: Lead Potter (role) stands on careerCards with against: true while its denial stays in listWaiting pointing back to it.
    const roleOrig = read(home, (db) => listSuggestions(db, "waiting").find((row) => row.change.do === "fact" && row.change.name === "Lead Potter"))!;
    const roleCorr = waiting.find((row) => row.change?.do === "evidence" && row.change.stance === "denies" && row.change.name === "Lead Potter")!;
    expect(roleCorr.against).toContainEqual(expect.objectContaining({ link: `sosia:suggestion/${roleOrig.id}`, suggestion: roleOrig.id, stance: "affirms" }));
    expect(read(home, (db) => careerCards(db).cards.find((c) => c.employer === "Cedar Kilns")?.lines.find((l) => l.name === "Lead Potter"))).toMatchObject({ against: true, ticked: false });
    // Unknown untyped correction never fell back to skill.
    expect(waiting.some((row) => row.change?.name === "Completely Unknown Thing")).toBe(false);
  });

  it("suggests only what is new when the same note is read twice or changed and read again (AC 5)", () => {
    const home = twin();
    const folder = path.join(root, "mnemosyne");
    const file = put(path.join(folder, "skills.md"), ["# Ceramic skills", "", "Skill: Glaze chemistry", "Skill: Wheel throwing"].join("\n"));

    const id1 = listNotesFolder(home, folder).notes[0]!.id;
    const first = readTickedNotes(home, { folder, notes: [id1] }, { now: NOW });
    expect(first.suggested).toBe(2);

    const second = readTickedNotes(home, { folder, notes: [id1] }, { now: NOW });
    expect(second.suggested).toBe(0);
    expect(second.seen).toBe(2);

    const waiting = read(home, (db) => listWaiting(db).items.filter((row) => row.change?.name === "Glaze chemistry" || row.change?.name === "Wheel throwing"));
    accept(home, [waiting.find((w) => w.change?.name === "Glaze chemistry")!.id], { now: NOW });
    refuse(home, [waiting.find((w) => w.change?.name === "Wheel throwing")!.id], { now: NOW });

    put(file, ["# Ceramic skills", "", "Skill: Glaze chemistry", "Skill: Wheel throwing", "Skill: Kiln repair"].join("\n"));
    const id2 = listNotesFolder(home, folder).notes[0]!.id;
    const third = readTickedNotes(home, { folder, notes: [id2] }, { now: NOW });
    expect(third.suggested).toBe(1);
    expect(third.seen).toBe(2);
  });

  it("leaves ZERO trace of a never-read folder across all routes/calls, including ..-prefixed names, links, and moved notes (Findings 1, 2, 3)", async () => {
    const home = twin();
    const UNIQUE = "ZIRCONIUMQUARTZ99";
    const folder = path.join(root, "notes");
    put(path.join(folder, "work.md"), "# Studio work\n\nSkill: Wheel throwing\n");
    const movable = put(path.join(folder, "movable.md"), "# Movable note\n\nSkill: Slip casting\n");

    const baselineList = listNotesFolder(home, folder);
    expect(baselineList.notes).toHaveLength(2);

    // Create never-read folder with unique word in name, titles, text, and ..-prefixed entries.
    const family = path.join(folder, `family-${UNIQUE}`);
    put(path.join(family, "private.md"), `# ${UNIQUE} Checkup\n\nSkill: ${UNIQUE}Secret\n`);
    put(path.join(family, "..medical.md"), `# ${UNIQUE} DotDot\n\nSkill: ${UNIQUE}DotDot\n`);
    put(path.join(family, "..records", "visit.md"), `# ${UNIQUE} Nested\n\nSkill: ${UNIQUE}Nested\n`);
    refuseFolder(home, family);

    // Symlink to the refused folder, symlinked escape outside notes, hidden file, and file in SOSIA_HOME.
    const outside = path.join(root, "outside");
    put(path.join(outside, "escape.md"), `# ${UNIQUE} Escape\n\nSkill: ${UNIQUE}Escape\n`);
    fs.symlinkSync(outside, path.join(folder, "escape-link"));
    fs.symlinkSync(family, path.join(folder, "family-link"));
    put(path.join(folder, ".hidden.md"), `# ${UNIQUE} Hidden\n\nSkill: ${UNIQUE}Hidden\n`);
    put(path.join(home, "in-home.md"), `# ${UNIQUE} Home\n\nSkill: ${UNIQUE}Home\n`);

    // 1. Listing parent must be IDENTICAL to baseline (no count change, no unique word).
    const afterList = listNotesFolder(home, folder);
    expect(afterList).toEqual(baselineList);
    expect(JSON.stringify(afterList)).not.toContain(UNIQUE);

    // 2. Listing refused folder directly, its ..records child, symlink to it, and SOSIA_HOME all return empty `{ notes: [] }`.
    for (const target of [family, path.join(family, "..records"), path.join(folder, "family-link"), home]) {
      const res = listNotesFolder(home, target);
      expect(res).toEqual({ notes: [] });
      expect(JSON.stringify(res)).not.toContain(UNIQUE);
    }

    // 3. Move `movable.md` into the refused folder between listing and reading: reading its previously listed ID stores nothing and leaves no trace.
    const movableId = afterList.notes.find((n) => n.title === "Movable note")!.id;
    fs.renameSync(movable, path.join(family, "movable.md"));
    const readMoved = readTickedNotes(home, { folder, notes: [movableId] }, { now: NOW });
    expect(readMoved).toEqual({ program: "mnemosyne", read: [], skipped: [], suggested: 0, seen: 0 });
    expect(JSON.stringify(readMoved)).not.toContain(UNIQUE);
  });

  it("handles frontmatter corrects: line, code blocks, YAML ... end, multiline title, invalid dates, and empty notes cleanly (Findings 6, 7)", () => {
    const home = twin();
    const folder = path.join(root, "notes");

    // Frontmatter corrects: anchors to the corrects: line itself (line 4).
    const fmNote = [
      "---",
      "title: Correction note",
      "date: 2025-07-01",
      "corrects: Skill: Terraform",
      "---",
      "",
      "# Correction note",
      "",
      "Never used Terraform.",
    ].join("\n");
    const parsedFm = parseNote(fmNote);
    expect(parsedFm.items).toHaveLength(1);
    expect(parsedFm.items[0]).toMatchObject({ line: 4, to: 4, passage: "corrects: Skill: Terraform" });

    // Code blocks give no title and no suggestion; YAML `...` closes frontmatter; `title: >` is ignored.
    put(
      path.join(folder, "code-and-fm.md"),
      [
        "---",
        "# secret yaml comment",
        "title: >",
        "date: 2025-01-01",
        "...",
        "```yaml",
        "# Fake title in code",
        "role: admin",
        "skill: FakeFromCodeBlock",
        "```",
        "# Real Title",
        "Role: Lead Potter at Cedar Kilns (2025-13-45)",
        "Skill: RealSkill",
      ].join("\n"),
    );
    put(path.join(folder, "empty.md"), "   \n\n  ");

    const listed = listNotesFolder(home, folder);
    const codeNote = listed.notes.find((n) => n.title === "Real Title");
    expect(codeNote).toBeDefined();
    expect(listed.notes.some((n) => n.title.includes("secret yaml") || n.title === ">" || n.title.includes("Fake title"))).toBe(false);

    const outcome = readTickedNotes(home, { folder, notes: listed.notes.map((n) => n.id) }, { now: NOW });
    expect(outcome.skipped.some((s) => s.reason === "This note is empty.")).toBe(true);
    expect(outcome.suggested).toBe(1);
    const waiting = read(home, (db) => listWaiting(db).items);
    expect(waiting.some((w) => w.change?.name === "RealSkill")).toBe(true);
    expect(waiting.some((w) => w.change?.name === "FakeFromCodeBlock")).toBe(false);
  });

  it("keeps piece_origin on certificates from notes and rejects mirrors upfront (Findings 8, 9)", () => {
    const home = twin("own");
    const folder = path.join(root, "certs");
    put(path.join(folder, "cert.md"), "# Safety\n\nCertificate: Kiln Safety Certified (2024)\n");
    const id = listNotesFolder(home, folder).notes[0]!.id;
    const outcome = readTickedNotes(home, { folder, notes: [id], program: "mnemosyne" }, { now: NOW });
    expect(outcome.suggested).toBe(1);
    const waiting = read(home, (db) => listSuggestions(db, "waiting").find((w) => w.change.kind === "certification")!);
    const origin = read(home, (db) => db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(`sosia:suggestion/${waiting.id}`) as { program: string } | undefined);
    expect(origin).toEqual({ program: "mnemosyne" });

    // Mirror refuses upfront even with empty notes list.
    const mirrorHome = twin("mirror");
    expect(() => readTickedNotes(mirrorHome, { folder, notes: [] })).toThrow(MirrorError);
  });

  it("sanitizes HTTP errors, returns 409 forgotten, and keeps batches all-or-nothing (Finding 4)", async () => {
    const home = twin();
    const folder = path.join(root, "http-notes");
    put(path.join(folder, "good.md"), "# Good\n\nSkill: Glaze chemistry\n");
    put(path.join(folder, "to-forget.md"), "# Forget me\n\nSkill: Old skill\n");
    const noAccess = path.join(folder, "no-access");
    fs.mkdirSync(noAccess, { recursive: true });
    fs.chmodSync(noAccess, 0o000);

    const session = new Session();
    const server = await startServer({ home, session });
    try {
      const origin = `http://127.0.0.1:${server.port}`;
      const traded = await call(server.port, {
        method: "POST",
        path: "/api/start",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ code: session.pageCode }),
      });
      const key = traded.json.key as string;
      const post = (route: string, body: unknown) =>
        call(server.port, {
          method: "POST",
          path: route,
          headers: { origin, authorization: `Bearer ${key}`, "content-type": "application/json" },
          body: JSON.stringify(body),
        });

      // Unreadable subfolder is silently skipped — no EACCES or path leak.
      const listed = await post("/api/notes/list", { folder });
      expect(listed.status).toBe(200);
      expect(listed.text).not.toContain(noAccess);
      expect(listed.json.notes).toHaveLength(2);

      // Read & forget `to-forget.md`.
      const forgetId = (listed.json.notes as Array<{ id: string; title: string }>).find((n) => n.title === "Forget me")!.id;
      const goodId = (listed.json.notes as Array<{ id: string; title: string }>).find((n) => n.title === "Good")!.id;
      const first = await post("/api/notes/read", { folder, notes: [forgetId] });
      expect(first.status).toBe(200);
      forget(home, first.json.read[0].link, { now: NOW });

      const docsBefore = read(home, (db) => db.prepare("SELECT count(*) AS n FROM documents").get() as { n: number }).n;

      // Batch with [good.md, to-forget.md] returns 409 forgotten and persists NOTHING.
      const batch = await post("/api/notes/read", { folder, notes: [goodId, forgetId] });
      expect(batch.status).toBe(409);
      expect(batch.json.error.code).toBe("forgotten");
      const docsAfter = read(home, (db) => db.prepare("SELECT count(*) AS n FROM documents").get() as { n: number }).n;
      expect(docsAfter).toBe(docsBefore);
    } finally {
      fs.chmodSync(noAccess, 0o755);
      await server.close();
    }
  });

  it("refuses listNotesFolder and POST /api/notes/list on a mirror upfront with 409 mirror (Round 2 Finding 1)", async () => {
    const mirrorHome = twin("mirror");
    const folder = path.join(root, "mirror-notes");
    put(path.join(folder, "a.md"), "# Secret Note\n\nSkill: Pottery\n");

    expect(() => listNotesFolder(mirrorHome, folder)).toThrow(MirrorError);

    const session = new Session();
    const server = await startServer({ home: mirrorHome, session });
    try {
      const origin = `http://127.0.0.1:${server.port}`;
      const traded = await call(server.port, {
        method: "POST",
        path: "/api/start",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ code: session.pageCode }),
      });
      const key = traded.json.key as string;
      const listed = await call(server.port, {
        method: "POST",
        path: "/api/notes/list",
        headers: { origin, authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ folder }),
      });
      expect(listed.status).toBe(409);
      expect(listed.json.error.code).toBe("mirror");
    } finally {
      await server.close();
    }
  });

  it("keeps waiting certificate corrections and matches accents/punctuation via suggestion-identity (Round 2 Finding 2)", () => {
    const home = twin();
    const folder = path.join(root, "r2-f2");
    put(path.join(folder, "cert.md"), "# Cert\n\nCertificate: Kiln Safety Certified (2024)\n");
    put(path.join(folder, "cert-corr.md"), "# Cert Correction\n\nCorrects: Certificate: Kiln Safety Certified — expired\n");
    put(path.join(folder, "orig.md"), "# Skills\n\nSkill: Café latte art\nSkill: Glaze, high-fire\n");
    put(path.join(folder, "corr.md"), "# Skill Corrections\n\nCorrects: Cafe latte art — never learned it\nCorrects: Glaze high fire — only read about it\n");

    const listed = listNotesFolder(home, folder);
    const outcome = readTickedNotes(home, { folder, notes: listed.notes.map((n) => n.id) }, { now: NOW });
    expect(outcome.suggested).toBe(6);

    const waiting = read(home, (db) => listWaiting(db).items);
    const certFact = read(home, (db) => listSuggestions(db, "waiting").find((w) => w.change.kind === "certification" && w.change.do === "fact"))!;
    const certDeny = waiting.find((w) => w.change?.kind === "certification" && w.change.do === "evidence" && w.change.stance === "denies")!;
    expect(certFact).toBeDefined();
    expect(certDeny).toBeDefined();
    expect(certDeny.against).toContainEqual(expect.objectContaining({ link: `sosia:suggestion/${certFact.id}`, suggestion: certFact.id, stance: "affirms" }));
    expect(read(home, (db) => careerCards(db).cards.flatMap((c) => c.lines).find((l) => l.kind === "certification"))).toMatchObject({ against: true, ticked: false });

    for (const [origName, corrName] of [["Café latte art", "Cafe latte art"], ["Glaze, high-fire", "Glaze high fire"]]) {
      const orig = waiting.find((w) => w.change?.do === "fact" && w.change.name === origName)!;
      const corr = waiting.find((w) => w.change?.do === "evidence" && w.change.name === corrName)!;
      expect(orig, origName).toBeDefined();
      expect(corr, corrName).toBeDefined();
      expect(corr.against).toContainEqual(expect.objectContaining({ link: orig.link, suggestion: orig.id, stance: "affirms" }));
    }
  });

  it("finds the role a correction without a kind is about, by its employer when given", () => {
    const home = twin();
    const folder = path.join(root, "r3-roles");
    put(path.join(folder, "roles.md"), "# Roles\n\nRole: Senior Kiln Tech at Cedar Kilns (2023-2025)\nRole: Head Glazer at Pine Studio (2021-2023)\nRole: Studio Hand\n");
    put(path.join(folder, "corr.md"), "# Role corrections\n\nCorrects: Senior Kiln Tech at Cedar Kilns — wrong title\nCorrects: Head Glazer — actually Assistant Glazer\nCorrects: Studio Hand at Oak Yard — never\nCorrects: Head Glazer at Cedar Kilns — another place\n");
    const read1 = readTickedNotes(home, { folder, notes: listNotesFolder(home, folder).notes.map((n) => n.id) }, { now: NOW });
    expect(read1.suggested).toBe(6);
    // Another employer than the one on the note: Sosia does not guess.
    expect(read1.skipped.map((s) => s.reason)).toEqual(["Could not tell which piece a correction refers to."]);
    const rows = () => read(home, (db) => listWaiting(db).items);
    const allWaiting = () => read(home, (db) => listSuggestions(db, "waiting"));
    for (const name of ["Senior Kiln Tech", "Head Glazer", "Studio Hand"]) {
      const fact = allWaiting().find((w) => w.change.do === "fact" && w.change.name === name)!;
      const deny = rows().find((w) => w.change?.do === "evidence" && w.change.name === name)!;
      expect(deny.against, name).toContainEqual(expect.objectContaining({ suggestion: fact.id }));
    }
    // The same once the roles are on file.
    accept(home, allWaiting().filter((w) => w.change.do === "fact").map((w) => w.id));
    put(path.join(folder, "later.md"), "# Later\n\nCorrects: Senior Kiln Tech at Cedar Kilns — still wrong\nCorrects: Head Glazer at Cedar Kilns — still another place\n");
    const later = listNotesFolder(home, folder).notes.find((n) => n.title === "Later")!;
    const read2 = readTickedNotes(home, { folder, notes: [later.id] }, { now: NOW });
    expect([read2.suggested, read2.skipped.length]).toEqual([1, 1]);
  });

  for (const no of [true, false]) {
    it(`lets the owner say yes to a certificate's correction, the certificate ${no ? "refused" : "still waiting"}`, () => {
      const home = twin();
      const folder = path.join(root, `r3-cert-${no}`);
      put(path.join(folder, "c1.md"), "# Cert\n\nCertificate: Kiln Safety Certified (2024)\n");
      put(path.join(folder, "c2.md"), "# Corr\n\nCorrects: Certificate: Kiln Safety Certified — expired\n");
      readTickedNotes(home, { folder, notes: listNotesFolder(home, folder).notes.map((n) => n.id) }, { now: NOW });
      const waiting = read(home, (db) => listWaiting(db).items);
      const fact = read(home, (db) => listSuggestions(db, "waiting").find((w) => w.change.do === "fact"))!;
      const deny = waiting.find((w) => w.change?.do === "evidence")!;
      if (no) refuse(home, [fact.id]);
      accept(home, [deny.id]);
      expect(read(home, (db) => db.prepare("SELECT stance FROM career_evidence e JOIN career_nodes n ON e.target = 'node:' || n.id WHERE n.kind = 'certification' AND e.source LIKE 'sosia:document/%'").all())).toEqual([{ stance: "denies" }]);
      expect(read(home, (db) => listSuggestions(db, "waiting").map((w) => w.id))).toEqual(no ? [] : [fact.id]);
    });
  }

  it("keeps a certificate's own details when the owner says yes to it after its correction", () => {
    const home = twin();
    const cert = (from: string, extra = {}) => ({ do: "fact" as const, kind: "certification" as const, name: "Kiln Safety Certified", from, ...extra });
    const no = { do: "evidence" as const, kind: "certification" as const, name: "Kiln Safety Certified", stance: "denies" as const };
    const say = (change: Parameters<typeof suggest>[1]["change"], source: string) => suggest(home, { source, passage: "made up", change });
    const waiting = (match: (change: { do: string; from?: string }) => boolean) => read(home, (db) => listSuggestions(db, "waiting").filter((s) => match(s.change as never)).map((s) => s.id));
    const onFile = () => read(home, (db) => db.prepare("SELECT id, valid_from, valid_to, attributes ->> 'issuer' AS issuer, attributes ->> 'credentialId' AS number FROM career_nodes WHERE kind = 'certification' AND name = 'Kiln Safety Certified' ORDER BY valid_from").all().map(({ id, ...row }) => ({ ...row, denied: statesFor(db)({ nodeId: Number(id) }).state === "denied" })));
    say(cert("2022", { to: "2024", issuer: "Clay Guild", credentialId: "CG-42" }), "https://example.org/1");
    say(cert("2025", { issuer: "Clay Guild", credentialId: "CG-77" }), "https://example.org/2");
    expect(say(no, "https://example.org/3")).toBe("added");
    accept(home, waiting((c) => c.do === "evidence"));
    const first = waiting((c) => c.from === "2022");
    accept(home, first);
    accept(home, waiting((c) => c.from === "2025"));
    // The correction stays denied, with no detail of either; each yes makes a certificate of its own beside it.
    const denied = { valid_from: null, valid_to: null, issuer: null, number: null, denied: true };
    const both = [{ valid_from: "2022", valid_to: "2024", issuer: "Clay Guild", number: "CG-42", denied: false }, { valid_from: "2025", valid_to: null, issuer: "Clay Guild", number: "CG-77", denied: false }];
    expect(onFile()).toEqual([denied, ...both]);
    // Two on file have that name: a no that does not say which one is not taken, whatever else waits.
    say(cert("2026", { issuer: "Clay Guild", credentialId: "CG-90" }), "https://example.org/4");
    expect(say(no, "https://example.org/5")).toBe("refused");
  });

  it("takes no second correction of a certificate that is gone", () => {
    const home = twin();
    const say = (change: Parameters<typeof suggest>[1]["change"], source: string) => suggest(home, { source, passage: "made up", change });
    say({ do: "fact", kind: "certification", name: "Kiln Safety Certified", from: "2024" }, "https://example.org/1");
    const no = { do: "evidence" as const, kind: "certification" as const, name: "Kiln Safety Certified", stance: "denies" as const };
    expect(say(no, "https://example.org/2")).toBe("added");
    refuse(home, read(home, (db) => listSuggestions(db, "waiting").filter((s) => s.change.do === "fact").map((s) => s.id)));
    expect(say(no, "https://example.org/3")).toBe("refused");
  });

  it("surfaces skipped line reasons in readTickedNotes (Round 2 Finding 3)", () => {
    const home = twin();
    const folder = path.join(root, "r2-f3");
    put(
      path.join(folder, "bad-lines.md"),
      ["# Bad lines", "", "Role: Lead Potter at Cedar Kilns (2025-13-45)", `Skill: ${"X".repeat(205)}`, "Skill: GoodSkill"].join("\n"),
    );
    const listed = listNotesFolder(home, folder);
    const outcome = readTickedNotes(home, { folder, notes: [listed.notes[0]!.id] }, { now: NOW });
    expect(outcome.suggested).toBe(1);
    expect(outcome.skipped).toHaveLength(2);
    expect(outcome.skipped.map((s) => s.reason)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/date/i),
        expect.stringMatching(/too long/i),
      ]),
    );
  });

  it("handles nested 4-backtick code fences, frontmatter+body corrections, unchanged origin, and invalid UTF-8 (Round 2 Findings 4, 5, 6, 7)", () => {
    const home = twin();
    const folder = path.join(root, "r2-f4567");

    // Finding 4: 4-backtick fence containing 3-backtick fence.
    const nested = parseNote("# Real Heading\n\n````markdown\n```yaml\nSkill: FakeInside4Tick\n```\n````\nSkill: RealAfter4Tick");
    expect(nested.items.map((i) => i.change.name)).toEqual(["RealAfter4Tick"]);

    // Finding 5: frontmatter corrects kept beside a different body correction.
    const both = parseNote("---\ntitle: Two corrections\ncorrects: Skill: FrontmatterTarget\n---\n# Two corrections\nCorrects: Skill: BodyTarget — different one");
    expect(both.items.map((i) => i.change.name)).toEqual(["BodyTarget", "FrontmatterTarget"]);

    // Finding 6: re-reading unchanged note with different program does not overwrite document piece_origin.
    put(path.join(folder, "a.md"), "# Note A\n\nSkill: Glaze chemistry\n");
    const idA = listNotesFolder(home, folder).notes[0]!.id;
    const first = readTickedNotes(home, { folder, notes: [idA], program: "mnemosyne" }, { now: NOW });
    const docLink = first.read[0]!.link;
    readTickedNotes(home, { folder, notes: [idA], program: "other-app" }, { now: NOW });
    const origin = read(home, (db) => db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(docLink) as { program: string } | undefined);
    expect(origin).toEqual({ program: "mnemosyne" });

    // Finding 7: invalid UTF-8 .md file is skipped, not decoded as \uFFFD.
    fs.writeFileSync(path.join(folder, "bad-utf8.md"), Buffer.from([0x23, 0x20, 0xff, 0xfe, 0x0a]));
    const listed = listNotesFolder(home, folder);
    expect(listed.notes.some((n) => n.title.includes("\uFFFD"))).toBe(false);
    expect(listed.notes).toHaveLength(1);
  });
});
