// Tests for story rt-19: slides (.pptx, .odp) and the owner's own public web pages.
// Made-up people and made-up twins only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { themes } from "../connections.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { addFolder, syncIntake } from "../intake.ts";
import { isZipNotWord } from "../material/linkedin.ts";
import { addPage, fetchPage, isPrivateIp } from "../material/page.ts";
import { ReadError, readFile } from "../material/read.ts";
import { documentSourceIdentity } from "../material/text-identity.ts";
import { accept, addFile, listSuggestions, suggest } from "../record.ts";
import { open, readDocument } from "../twin.ts";
import { answers, makeOdp, makePptx, makeZip } from "./material/decks.ts";

const temps: string[] = [];
function makeHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-rt19-"));
  temps.push(dir);
  const db = createTwin(twinDbPath(dir), "own");
  setMeta(db, "owner_names", JSON.stringify(["Maren Solis"]));
  db.close();
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("slides (.pptx and .odp)", () => {
  it("reads words and speaker's notes from .pptx and .odp, and each line opens at its slide", async () => {
    const home = makeHome();
    const pptx = makePptx([
      { lines: ["Kiln Control Talk", "PID tuning for wood kilns"], notes: ["Mention the 2024 firing log"] },
      { lines: ["Lessons learned", "Keep thermocouples dry"], notes: ["Pause for questions here"] },
    ]);
    const odp = makeOdp([
      { lines: ["Glaze Chemistry", "Ash and feldspar ratios"], notes: ["Show the test tiles"] },
      { lines: ["Reduction firing", "Cone 10 schedule"], notes: ["Remind about damper timing"] },
    ]);

    expect(isZipNotWord("kiln-talk.pptx", pptx)).toBe(false);
    expect(isZipNotWord("glaze-talk.odp", odp)).toBe(false);

    const addedPptx = await addFile(home, { name: "kiln-talk.pptx", bytes: pptx });
    const addedOdp = await addFile(home, { name: "glaze-talk.odp", bytes: odp });
    expect(addedPptx.as).toBe("document");
    expect(addedOdp.as).toBe("document");

    const db = openTwin(home);
    try {
      const docPptx = readDocument(db, addedPptx.id)!;
      expect(docPptx.lines.map((l) => l.text)).toEqual([
        "Slide 1",
        "Kiln Control Talk",
        "PID tuning for wood kilns",
        "Speaker notes:",
        "Mention the 2024 firing log",
        "",
        "Slide 2",
        "Lessons learned",
        "Keep thermocouples dry",
        "Speaker notes:",
        "Pause for questions here",
      ]);
      const noteLine = docPptx.lines.find((l) => l.text === "Pause for questions here")!;
      expect(noteLine.link).toBe(`sosia:document/${addedPptx.id}#slide=2`);
      const openedSlide2 = open(db, noteLine.link) as { slide: number; lines: Array<{ text: string; link: string }> };
      expect(openedSlide2.slide).toBe(2);
      expect(openedSlide2.lines.map((l) => l.text)).toContain("Lessons learned");
      expect(openedSlide2.lines.map((l) => l.text)).toContain("Pause for questions here");

      const docOdp = readDocument(db, addedOdp.id)!;
      expect(docOdp.lines.map((l) => l.text)).toContain("Glaze Chemistry");
      expect(docOdp.lines.map((l) => l.text)).toContain("Remind about damper timing");
      const odpNote = docOdp.lines.find((l) => l.text === "Show the test tiles")!;
      expect(odpNote.link).toBe(`sosia:document/${addedOdp.id}#slide=1`);
      const openedSlide1 = open(db, odpNote.link) as { slide: number; lines: Array<{ text: string }> };
      expect(openedSlide1.slide).toBe(1);
      expect(openedSlide1.lines.map((l) => l.text)).toContain("Glaze Chemistry");
    } finally {
      db.close();
    }
  });

  it("takes .pptx and .odp from an intake folder", async () => {
    const home = makeHome();
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-rt19-intake-"));
    temps.push(folder);
    fs.writeFileSync(path.join(folder, "talk.pptx"), makePptx([{ lines: ["Intake slide"] }]));
    fs.writeFileSync(path.join(folder, "deck.odp"), makeOdp([{ lines: ["Intake ODP slide"] }]));
    addFolder(home, folder, "documents");
    const report = await syncIntake(home);
    expect(report.added.map((a) => a.name).sort()).toEqual(["deck.odp", "talk.pptx"]);
    expect(report.failed).toEqual([]);
  });

  it("refuses macros, ignores linked files without fetching, and refuses zip bombs", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const pptxMacro = makePptx([{ lines: ["Hello"] }], [{ name: "ppt/vbaProject.bin", data: Buffer.from("macro") }]);
    await expect(readFile("macro.pptx", pptxMacro)).rejects.toThrow(ReadError);
    await expect(readFile("macro.pptx", pptxMacro)).rejects.toThrow(/macro/i);

    const odpMacro = makeOdp([{ lines: ["Hello"] }], [{ name: "Basic/Standard/Module1.xml", data: "<script/>" }]);
    await expect(readFile("macro.odp", odpMacro)).rejects.toThrow(/macro/i);

    const pptxLinked = makePptx([{ lines: ["Safe slide"], externalRel: "https://evil.example/payload" }]);
    const readLinkedPptx = await readFile("linked.pptx", pptxLinked);
    expect(readLinkedPptx.text).toContain("Safe slide");

    const odpLinked = makeOdp([{ lines: ["Safe ODP"], externalHref: "https://evil.example/image.png" }]);
    const readLinkedOdp = await readFile("linked.odp", odpLinked);
    expect(readLinkedOdp.text).toContain("Safe ODP");
    expect(fetchSpy).not.toHaveBeenCalled();

    const bombData = Buffer.alloc(9 * 1024 * 1024, 65);
    const zipBomb = makePptx([{ lines: ["Ok"] }], []);
    const bombPptx = makeZip([
      { name: "ppt/slides/slide1.xml", data: bombData, deflate: true },
    ]);
    expect(zipBomb.length).toBeGreaterThan(0);
    await expect(readFile("bomb.pptx", bombPptx)).rejects.toThrow(ReadError);
  });
});

describe("owner's own public web pages", () => {
  const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];

  it("fetches one typed https address, keeps text with address and date, and asks no other address", async () => {
    const home = makeHome();
    const asked: string[] = [];
    const fakeFetch = answers(async (input) => {
      asked.push(String(input));
      return new Response(
        `<html><head><link rel="stylesheet" href="https://example.com/style.css"><script src="https://example.com/app.js"></script></head>
         <body><h1>Maren Solis</h1><p>Ceramicist and kiln builder.</p><a href="https://example.com/other">Other page</a><img src="https://example.com/pic.png"/></body></html>`,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    });

    const added = await addPage(home, "https://example.com/about", {
      request: fakeFetch,
      lookup: publicLookup,
      now: "2026-12-31T10:00:00.000Z",
    });

    expect(asked).toEqual(["https://example.com/about"]);
    expect(added.added).toBe(true);
    expect(added.url).toBe("https://example.com/about");
    expect(added.fetchedAt).toBe("2026-12-31T10:00:00.000Z");
    expect(added.text).toContain("Maren Solis");
    expect(added.text).toContain("Ceramicist and kiln builder.");

    const db = openTwin(home);
    try {
      const opened = open(db, added.link) as { url?: string; date: string; lines: Array<{ text: string }> };
      expect(opened.url).toBe("https://example.com/about");
      expect(opened.date).toBe("2026-12-31T10:00:00.000Z");
      expect(opened.lines.map((l) => l.text)).toContain("Maren Solis");
    } finally {
      db.close();
    }
  });

  it("refuses private/local addresses, non-https, redirects to private/local, and oversized responses", async () => {
    expect(isPrivateIp("127.0.0.1")).toBe(true);
    expect(isPrivateIp([10, 0, 0, 5].join("."))).toBe(true);
    expect(isPrivateIp([192, 168, 1, 1].join("."))).toBe(true);
    expect(isPrivateIp([169, 254, 169, 254].join("."))).toBe(true);
    expect(isPrivateIp("::1")).toBe(true);
    expect(isPrivateIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIp("93.184.216.34")).toBe(false);

    const neverFetch = answers(async () => {
      throw new Error("Should not have fetched");
    });

    await expect(fetchPage("http://example.com/about", { request: neverFetch, lookup: publicLookup })).rejects.toThrow(/https/i);
    await expect(fetchPage("https://localhost/secret", { request: neverFetch, lookup: publicLookup })).rejects.toThrow(/local or private/i);
    await expect(fetchPage("https://127.0.0.1/secret", { request: neverFetch, lookup: publicLookup })).rejects.toThrow(/local or private/i);
    await expect(fetchPage("https://internal.example/", { request: neverFetch, lookup: async () => [{ address: [10, 0, 0, 8].join("."), family: 4 }] })).rejects.toThrow(/local or private/i);

    const redirectToLocal = answers(async () =>
      new Response(null, { status: 302, headers: { location: "https://127.0.0.1/admin" } }));
    await expect(fetchPage("https://example.com/jump", { request: redirectToLocal, lookup: publicLookup })).rejects.toThrow(/local or private/i);

    const tooBig = answers(async () =>
      new Response("x".repeat(2048), { status: 200, headers: { "content-type": "text/plain" } }));
    await expect(fetchPage("https://example.com/huge", { request: tooBig, lookup: publicLookup, maxBytes: 1024 })).rejects.toThrow(/too large/i);
  });

  it("keeps both versions when a page changes and counts them as one source", async () => {
    const home = makeHome();
    let body = "<html><body><p>I build wood kilns in Vermont.</p></body></html>";
    const fakeFetch = answers(async () =>
      new Response(body, { status: 200, headers: { "content-type": "text/html" } }));

    const v1 = await addPage(home, "https://example.com/bio", {
      request: fakeFetch,
      lookup: publicLookup,
      now: "2026-01-10T10:00:00.000Z",
    });
    expect(v1.added).toBe(true);

    const same = await addPage(home, "https://example.com/bio", {
      request: fakeFetch,
      lookup: publicLookup,
      now: "2026-01-11T10:00:00.000Z",
    });
    expect(same.added).toBe(false);
    expect(same.id).toBe(v1.id);

    body = "<html><body><p>I build wood kilns and salt kilns in Vermont.</p></body></html>";
    const v2 = await addPage(home, "https://example.com/bio", {
      request: fakeFetch,
      lookup: publicLookup,
      now: "2026-02-15T10:00:00.000Z",
    });
    expect(v2.added).toBe(true);
    expect(v2.id).not.toBe(v1.id);

    // Suggest and accept a skill from both versions: both versions must count as ONE source.
    suggest(home, {
      source: `${v1.link}#line=1`,
      change: { do: "fact", kind: "skill", name: "Kiln Building" },
      passage: "I build wood kilns in Vermont.",
    });
    suggest(home, {
      source: `${v2.link}#line=1`,
      change: { do: "evidence", kind: "skill", name: "Kiln Building", stance: "affirms" },
      passage: "I build wood kilns and salt kilns in Vermont.",
    });
    const dbForIds = openTwin(home);
    const waitingIds = listSuggestions(dbForIds, "waiting").map((s) => s.id);
    dbForIds.close();
    accept(home, waitingIds);

    const db = openTwin(home);
    try {
      const d1 = readDocument(db, v1.id)!;
      const d2 = readDocument(db, v2.id)!;
      expect(d1.lines[0]!.text).toBe("I build wood kilns in Vermont.");
      expect(d2.lines[0]!.text).toBe("I build wood kilns and salt kilns in Vermont.");

      const rows = db.prepare("SELECT hash, text FROM documents WHERE id IN (?, ?)").all(v1.id, v2.id) as Array<{ hash: string; text: string }>;
      expect(documentSourceIdentity(db, rows[0]!.hash, rows[0]!.text)).toBe("page:https://example.com/bio");
      expect(documentSourceIdentity(db, rows[1]!.hash, rows[1]!.text)).toBe("page:https://example.com/bio");

      const allThemes = themes(db);
      const kiln = allThemes.find((t) => t.name === "Kiln Building")!;
      expect(kiln.sources).toBe(1);
    } finally {
      db.close();
    }
  });
});
