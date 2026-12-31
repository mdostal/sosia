// Tests for story rt-19: slides (.pptx, .odp) and the owner's own public web pages.
// Made-up people and made-up twins only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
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

/** Builds a minimal valid ZIP archive in memory (stored or deflated). */
function makeZip(entries: Array<{ name: string; data: Buffer | string; deflate?: boolean; fakeSize?: number }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, "utf8");
    const method = entry.deflate ? 8 : 0;
    const packed = entry.deflate ? zlib.deflateRawSync(raw) : raw;
    const size = entry.fakeSize ?? raw.length;

    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    locals.push(local, packed);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);

    offset += local.length + packed.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

function makePptx(slides: Array<{ lines: string[]; notes?: string[]; externalRel?: string }>, extra: Array<{ name: string; data: Buffer | string; deflate?: boolean }> = []): Buffer {
  const entries: Array<{ name: string; data: Buffer | string; deflate?: boolean }> = [
    {
      name: "ppt/presentation.xml",
      data: `<?xml version="1.0" encoding="UTF-8"?>
        <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join("")}</p:sldIdLst>
        </p:presentation>`,
    },
    {
      name: "ppt/_rels/presentation.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          ${slides.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join("")}
        </Relationships>`,
    },
  ];
  slides.forEach((slide, i) => {
    const n = i + 1;
    entries.push({
      name: `ppt/slides/slide${n}.xml`,
      data: `<?xml version="1.0" encoding="UTF-8"?>
        <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
          <p:cSld><p:spTree><p:sp><p:txBody>${slide.lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp></p:spTree></p:cSld>
        </p:sld>`,
    });
    const rels: string[] = [];
    if (slide.notes?.length) {
      rels.push(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${n}.xml"/>`);
      entries.push({
        name: `ppt/notesSlides/notesSlide${n}.xml`,
        data: `<?xml version="1.0" encoding="UTF-8"?>
          <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
            <p:cSld><p:spTree><p:sp><p:txBody>${slide.notes.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp></p:spTree></p:cSld>
          </p:notes>`,
      });
    }
    if (slide.externalRel) {
      rels.push(`<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${slide.externalRel}" TargetMode="External"/>`);
    }
    if (rels.length) {
      entries.push({
        name: `ppt/slides/_rels/slide${n}.xml.rels`,
        data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`,
      });
    }
  });
  return makeZip([...entries, ...extra]);
}

function makeOdp(slides: Array<{ lines: string[]; notes?: string[]; externalHref?: string }>, extra: Array<{ name: string; data: Buffer | string; deflate?: boolean }> = []): Buffer {
  const pages = slides
    .map((slide, i) => {
      const body = slide.lines.map((l) => `<text:p>${l}</text:p>`).join("");
      const ext = slide.externalHref ? `<draw:image xlink:href="${slide.externalHref}"/>` : "";
      const notes = slide.notes?.length ? `<presentation:notes><draw:frame><draw:text-box>${slide.notes.map((l) => `<text:p>${l}</text:p>`).join("")}</draw:text-box></draw:frame></presentation:notes>` : "";
      return `<draw:page draw:name="page${i + 1}"><draw:frame><draw:text-box>${body}</draw:text-box></draw:frame>${ext}${notes}</draw:page>`;
    })
    .join("");
  const content = `<?xml version="1.0" encoding="UTF-8"?>
    <office:document-content
      xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
      xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"
      xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0"
      xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
      xmlns:xlink="http://www.w3.org/1999/xlink">
      <office:body><office:presentation>${pages}</office:presentation></office:body>
    </office:document-content>`;
  return makeZip([{ name: "content.xml", data: content }, ...extra]);
}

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
    const fakeFetch: typeof globalThis.fetch = async (input) => {
      asked.push(String(input));
      return new Response(
        `<html><head><link rel="stylesheet" href="https://example.com/style.css"><script src="https://example.com/app.js"></script></head>
         <body><h1>Maren Solis</h1><p>Ceramicist and kiln builder.</p><a href="https://example.com/other">Other page</a><img src="https://example.com/pic.png"/></body></html>`,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    };

    const added = await addPage(home, "https://example.com/about", {
      fetch: fakeFetch,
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

    const neverFetch: typeof globalThis.fetch = async () => {
      throw new Error("Should not have fetched");
    };

    await expect(fetchPage("http://example.com/about", { fetch: neverFetch, lookup: publicLookup })).rejects.toThrow(/https/i);
    await expect(fetchPage("https://localhost/secret", { fetch: neverFetch, lookup: publicLookup })).rejects.toThrow(/local or private/i);
    await expect(fetchPage("https://127.0.0.1/secret", { fetch: neverFetch, lookup: publicLookup })).rejects.toThrow(/local or private/i);
    await expect(fetchPage("https://internal.example/", { fetch: neverFetch, lookup: async () => [{ address: [10, 0, 0, 8].join("."), family: 4 }] })).rejects.toThrow(/local or private/i);

    const redirectToLocal: typeof globalThis.fetch = async () =>
      new Response(null, { status: 302, headers: { location: "https://127.0.0.1/admin" } });
    await expect(fetchPage("https://example.com/jump", { fetch: redirectToLocal, lookup: publicLookup })).rejects.toThrow(/local or private/i);

    const tooBig: typeof globalThis.fetch = async () =>
      new Response("x".repeat(2048), { status: 200, headers: { "content-type": "text/plain" } });
    await expect(fetchPage("https://example.com/huge", { fetch: tooBig, lookup: publicLookup, maxBytes: 1024 })).rejects.toThrow(/too large/i);
  });

  it("keeps both versions when a page changes and counts them as one source", async () => {
    const home = makeHome();
    let body = "<html><body><p>I build wood kilns in Vermont.</p></body></html>";
    const fakeFetch: typeof globalThis.fetch = async () =>
      new Response(body, { status: 200, headers: { "content-type": "text/html" } });

    const v1 = await addPage(home, "https://example.com/bio", {
      fetch: fakeFetch,
      lookup: publicLookup,
      now: "2026-01-10T10:00:00.000Z",
    });
    expect(v1.added).toBe(true);

    const same = await addPage(home, "https://example.com/bio", {
      fetch: fakeFetch,
      lookup: publicLookup,
      now: "2026-01-11T10:00:00.000Z",
    });
    expect(same.added).toBe(false);
    expect(same.id).toBe(v1.id);

    body = "<html><body><p>I build wood kilns and salt kilns in Vermont.</p></body></html>";
    const v2 = await addPage(home, "https://example.com/bio", {
      fetch: fakeFetch,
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
