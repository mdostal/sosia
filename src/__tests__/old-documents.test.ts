// rt-15: only synthetic files and isolated demo twins. No outside programs.
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { themes } from "../connections.ts";
import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { addFolder, syncIntake } from "../intake.ts";
import { MAX_FILE_BYTES, readFile, ReadError } from "../material/read.ts";
import { accept, addFile, listSuggestions, suggestFromLines } from "../record.ts";
import { open, readDocument } from "../twin.ts";
import { makeDocx, makeZip } from "./material/make.ts";
import { makeDoc, makeImagePdf, makeOdt, OLD_DOCUMENTS, OLD_LINES } from "./material/old-make.ts";

let root: string;
let home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-old-documents-"));
  home = path.join(root, "twin");
  makeDemo({ home, mode: "own" });
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});
function read<T>(work: (db: ReturnType<typeof openTwin>) => T): T {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
}
function originals() {
  return read((db) => db.prepare("SELECT id, file, text FROM documents ORDER BY id").all() as Array<{ id: number; file: string; text: string }>);
}

describe("old documents added locally", () => {
  for (const document of OLD_DOCUMENTS) {
    it(`keeps ${document.name}, reads its words and opens every line link`, async () => {
      const added = await addFile(home, document);
      expect(added).toMatchObject({ as: "document", lines: 2, added: true });
      const row = originals().find((row) => row.id === added.id)!;
      expect(row.text).toBe(OLD_LINES.join("\n"));
      expect(fs.readFileSync(path.join(home, "files", row.file))).toEqual(document.bytes);
      for (const [i, text] of OLD_LINES.entries()) {
        const opened = read((db) => open(db, `${added.link}#line=${i + 1}`));
        expect(opened).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ line: i + 1, text, here: true })]) });
      }
    });
  }

  it("keeps words in separate HTML table cells separated", async () => {
    const result = await readFile("table.html", Buffer.from("<table><tr><th>Glaze</th><th>mixing</th></tr><tr><td>Kiln</td><td>firing</td></tr></table>"));
    expect(result.text.replace(/\s+/g, " ").trim()).toBe("Glaze mixing Kiln firing");
  });

  it("reads current ODT body text without deleted tracked changes or annotations", async () => {
    const bytes = makeOdt('<text:tracked-changes><text:changed-region text:id="deleted"><text:deletion><text:p>DELETED_HISTORY</text:p></text:deletion></text:changed-region></text:tracked-changes><text:p>I maintained a kiln.<office:annotation><text:p>PRIVATE_COMMENT</text:p></office:annotation></text:p><text:p>I mixed glazes.</text:p>');
    const result = await readFile("tracked.odt", bytes);
    expect(result.text).toBe("I maintained a kiln.\nI mixed glazes.");
  });

  it("reads Unicode text from an old Word piece without losing accents or non-Latin words", async () => {
    const lines = ["Céladon and café glazes.", "陶芸の記録"];
    const added = await addFile(home, { name: "unicode.doc", bytes: makeDoc(lines) });
    expect(originals()[0]!.text).toBe(lines.join("\n"));
    expect(read((db) => open(db, `${added.link}#line=2`))).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ text: lines[1], here: true })]) });
  });

  it("intakes all four old formats from the owner's chosen folder", async () => {
    const folder = path.join(root, "papers");
    fs.mkdirSync(folder);
    for (const document of OLD_DOCUMENTS) fs.writeFileSync(path.join(folder, document.name), document.bytes);
    addFolder(home, folder);
    const result = await syncIntake(home);
    expect(result.failed).toEqual([]);
    expect(result.added.map((entry) => entry.name).sort()).toEqual(OLD_DOCUMENTS.map((entry) => entry.name).sort());
    expect(originals().map((row) => row.text)).toEqual(OLD_DOCUMENTS.map(() => OLD_LINES.join("\n")));
  });

  it("keeps identical doc and docx originals but counts their accepted evidence as one source", async () => {
    const inputs = [OLD_DOCUMENTS[0]!, { name: "copy.docx", bytes: makeDocx(OLD_LINES) }];
    const added = [];
    for (const input of inputs) added.push(await addFile(home, input));
    expect(new Set(added.map((entry) => entry.id)).size).toBe(2);
    expect(originals()).toHaveLength(2);
    for (const [i, row] of originals().entries()) expect(fs.readFileSync(path.join(home, "files", row.file))).toEqual(inputs[i]!.bytes);
    for (const document of added) {
      suggestFromLines(home, { document: document.id, from: 1, change: { do: "fact", kind: "skill", name: "Porcelain kiln maintenance" } });
      const waiting = read((db) => listSuggestions(db, "waiting")).filter((s) => s.change.name === "Porcelain kiln maintenance");
      accept(home, waiting.map((s) => s.id));
    }
    const skill = read((db) => themes(db)).find((entry) => entry.name === "Porcelain kiln maintenance");
    expect(skill?.sources).toBe(1);
    // The first retained original may be hidden in this view. Group only after
    // filtering, so the visible copy remains a usable, non-leaking source.
    const visibleLink = added[1]!.link;
    const visibleEvidence = read((db) => db.prepare("SELECT id FROM career_evidence WHERE source = ?").all(`${visibleLink}#line=1`) as Array<{ id: number }>);
    expect(visibleEvidence).toHaveLength(1);
    const visibleLinks = new Set(visibleEvidence.map((row) => `sosia:evidence/${row.id}`));
    const visibleSkill = read((db) => themes(db, { visible: (link) => visibleLinks.has(link) })).find((entry) => entry.name === "Porcelain kiln maintenance");
    expect(visibleSkill?.sources).toBe(1);
    expect(visibleSkill?.moments).toHaveLength(1);
    expect(visibleSkill?.moments[0]).toMatchObject({ source: visibleLink });
    for (const document of added) expect(read((db) => open(db, `${document.link}#line=1`))).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ text: OLD_LINES[0], here: true })]) });
  });

  it("keeps a raster-only PDF and explicitly says it holds pictures", async () => {
    const bytes = makeImagePdf();
    const added = await addFile(home, { name: "scanned-award.pdf", bytes });
    expect(added).toMatchObject({ lines: 0, pages: 1, note: expect.stringMatching(/pictures|scan/i) });
    expect(read((db) => open(db, added.link))).toMatchObject({ lines: [], note: expect.stringMatching(/pictures|scan/i) });
    expect(read((db) => readDocument(db, added.id))).toMatchObject({ note: expect.stringMatching(/pictures|scan/i) });
    expect(fs.readFileSync(path.join(home, "files", originals()[0]!.file))).toEqual(bytes);
  });
});

describe("untrusted old documents", () => {
  for (const document of [
    { name: "cut.doc", bytes: makeDoc(OLD_LINES).subarray(0, 100) },
    { name: "cut.odt", bytes: Buffer.from("PK\u0003\u0004cut-off-archive") },
    { name: "cut.rtf", bytes: Buffer.from("{\\rtf1\\ansi unclosed group") },
    { name: "deep.rtf", bytes: Buffer.from(`{\\rtf1 ${"{".repeat(2048)}words${"}".repeat(2048)}}`) },
    { name: "deep.odt", bytes: makeOdt(`${"<text:span>".repeat(2048)}words${"</text:span>".repeat(2048)}`) },
    { name: "deep.html", bytes: Buffer.from(`${"<div>".repeat(2048)}words${"</div>".repeat(2048)}`) },
  ]) {
    it(`refuses ${document.name} with a readable error and keeps nothing`, async () => {
      await expect(addFile(home, document)).rejects.toBeInstanceOf(ReadError);
      expect(originals()).toEqual([]);
      expect(fs.existsSync(path.join(home, "files"))).toBe(false);
    });
  }

  it("refuses a cycle in a Word stream's sector chain without keeping it", async () => {
    const bytes = makeDoc(OLD_LINES);
    // WordDocument starts at sector 2: point 2 -> 3 -> 2 in the FAT.
    bytes.writeUInt32LE(2, 512 + 3 * 4);
    await expect(addFile(home, { name: "cyclic.doc", bytes })).rejects.toBeInstanceOf(ReadError);
    expect(originals()).toEqual([]);
  });

  it("refuses an oversized legacy file before retaining it", async () => {
    await expect(addFile(home, { name: "huge.rtf", bytes: Buffer.alloc(MAX_FILE_BYTES + 1, 32) })).rejects.toBeInstanceOf(ReadError);
    expect(originals()).toEqual([]);
  });

  it("refuses an archive claiming an excessive expanded size", async () => {
    const bytes = makeZip({ "content.xml": "<document>words</document>" });
    bytes.writeUInt32LE(0x7fffffff, 22);
    const central = bytes.indexOf(Buffer.from("504b0102", "hex"));
    bytes.writeUInt32LE(0x7fffffff, central + 24);
    await expect(addFile(home, { name: "bomb.odt", bytes })).rejects.toBeInstanceOf(ReadError);
    expect(originals()).toEqual([]);
  });

  it("reads an HTML page's visible words without loading external resources or scripts", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network forbidden"));
    const request = vi.spyOn(http, "request").mockImplementation(() => { throw new Error("network forbidden"); });
    const secureRequest = vi.spyOn(https, "request").mockImplementation(() => { throw new Error("network forbidden"); });
    const bytes = Buffer.from('<!doctype html><html><head><link rel="stylesheet" href="https://example.invalid/style"><script src="https://example.invalid/script">SECRET_SCRIPT</script><style>SECRET_STYLE</style></head><body><p>I maintained a kiln.</p><img src="https://example.invalid/pixel"><iframe src="https://example.invalid/frame"></iframe><p><a href="https://example.invalid/page">Read the report</a></p></body></html>');
    const added = await addFile(home, { name: "saved.html", bytes });
    expect(originals()[0]!.text).toBe("I maintained a kiln.\nRead the report");
    expect(added).toMatchObject({ as: "document", lines: 2 });
    expect(fetch).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(secureRequest).not.toHaveBeenCalled();
  });
});
