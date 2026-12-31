// Synthetic review fixtures only; no real twin or SOSIA_HOME.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { afterEach, beforeEach, expect, it } from "vitest";
import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { frequentWords, readHardlyShown } from "../hardly-shown.ts";
import { readFile } from "../material/read.ts";
import { addFile, addDocument } from "../record.ts";
import { open, readDocument } from "../twin.ts";
import { makeDocx, makeZip, makePdf } from "./material/make.ts";
import { makeDoc, makeOdt } from "./material/old-make.ts";

let home: string;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-review-count-")); makeDemo({ home, mode: "own" }); });
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));
function read<T>(f: (db: ReturnType<typeof openTwin>) => T): T { const db = openTwin(home); try { return f(db); } finally { db.close(); } }

function largeScan() {
  // Real 25M-pixel grayscale raster compressed to ~25KB. No rendering necessary.
  const pixels = deflateSync(Buffer.alloc(5000 * 5000, 255));
  const draw = "q 200 0 0 200 0 0 cm /Scan Do Q";
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /Scan 5 0 R >> >> /Contents 4 0 R >>"),
    Buffer.from(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`),
    Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 5000 /Height 5000 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${pixels.length} >>\nstream\n`), pixels, Buffer.from("\nendstream")]),
  ];
  const chunks = [Buffer.from("%PDF-1.4\n")]; const offsets: number[] = [];
  for (const [i, obj] of objects.entries()) { offsets.push(Buffer.concat(chunks).length); chunks.push(Buffer.from(`${i + 1} 0 obj\n`), obj, Buffer.from("\nendobj\n")); }
  const start = Buffer.concat(chunks).length;
  chunks.push(Buffer.from(`xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`));
  return Buffer.concat(chunks);
}
it("5000x5000 scan stays pictures-only through read, add and both open APIs", async () => {
  const bytes = largeScan();
  expect(await readFile("scan.pdf", bytes)).toMatchObject({ text: "", pages: 1, note: expect.stringMatching(/pictures|scan/i) });
  const added = await addFile(home, { name: "scan.pdf", bytes });
  expect(added).toMatchObject({ lines: 0, note: expect.stringMatching(/pictures|scan/i) });
  expect(read((db) => open(db, added.link))).toMatchObject({ note: expect.stringMatching(/pictures|scan/i) });
  expect(read((db) => readDocument(db, added.id))).toMatchObject({ note: expect.stringMatching(/pictures|scan/i) });
});
it("blank PDF stays no-text even with an image-looking comment", async () => {
  const bytes = Buffer.concat([makePdf([[]]), Buffer.from("\n% /Subtype /Image /Width 5000 /Height 5000\n")]);
  expect(await readFile("blank.pdf", bytes)).toEqual({ kind: "pdf", text: "", pages: 1 });
});
it("ODT reads styles headers and footers once, ignoring ordinary style metadata", async () => {
  const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const bytes = makeZip({ mimetype: "application/vnd.oasis.opendocument.text", "content.xml": `<office:document-content ${ns}><office:body><office:text><text:p>Body line</text:p></office:text></office:body></office:document-content>`, "styles.xml": `<office:document-styles ${ns}><office:styles><style:style style:name="IGNORED_STYLE"/></office:styles><office:master-styles><style:master-page style:name="Standard"><style:header><text:p>Dana Example - Resume Header</text:p></style:header><style:footer><text:p>Footer line</text:p></style:footer></style:master-page></office:master-styles></office:document-styles>` });
  expect((await readFile("header.odt", bytes)).text.split("\n").filter(Boolean).sort()).toEqual(["Body line", "Dana Example - Resume Header", "Footer line"].sort());
});
it("five format copies count as one source, then four distinct texts reach exactly five", async () => {
  const text = "Architected celadon stoneware firing schedules.";
  const files = [ { name: "a.doc", bytes: makeDoc([text]) }, { name: "a.docx", bytes: makeDocx([text]) }, { name: "a.odt", bytes: makeOdt(`<text:p>${text}</text:p>`) }, { name: "a.rtf", bytes: Buffer.from(`{\\rtf1\\ansi ${text}}`) }, { name: "a.html", bytes: Buffer.from(`<p>${text}</p>`) } ];
  for (const file of files) await addFile(home, file);
  expect(read((db) => frequentWords(db, readHardlyShown(home))).filter((w) => w.word.toLowerCase() === "celadon")).toEqual([]);
  for (let i = 1; i <= 4; i++) addDocument(home, { name: `distinct-${i}.txt`, text: `Celadon experiments in kiln number ${i}.` });
  expect(read((db) => frequentWords(db, readHardlyShown(home))).find((w) => w.word.toLowerCase() === "celadon")?.sources).toBe(5);
});
it("side-filtered document copies neither count nor become the representative", async () => {
  const text = "Celadon stoneware firing schedules.";
  const hidden = await addFile(home, { name: "hidden.doc", bytes: makeDoc([text]) });
  const visible = await addFile(home, { name: "visible.rtf", bytes: Buffer.from(`{\\rtf1\\ansi ${text}}`) });
  for (let i = 1; i <= 3; i++) addDocument(home, { name: `distinct-${i}.txt`, text: `Celadon experiments in kiln number ${i}.` });
  const side = (link: string) => link.startsWith(`${hidden.link}#`) || link === hidden.link ? "elsewhere" as const : "here" as const;
  expect(read((db) => frequentWords(db, readHardlyShown(home), { side })).filter((w) => w.word.toLowerCase() === "celadon")).toEqual([]);
  addDocument(home, { name: "distinct-4.txt", text: "Celadon experiments in kiln number 4." });
  expect(read((db) => frequentWords(db, readHardlyShown(home), { side })).find((w) => w.word.toLowerCase() === "celadon")).toMatchObject({ sources: 5, from: { link: `${visible.link}#line=1` } });
});
