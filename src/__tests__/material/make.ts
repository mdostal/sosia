// Makes the made-up documents the reading tests use (ap-09), and says what
// text each should give. Made-up people and places only. The files beside this
// one are its output: `node src/__tests__/material/make.ts` writes them again.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

/** One line of text on a PDF page: where it starts and what it says. */
export interface PdfLine {
  x: number;
  y: number;
  text: string;
  size?: number;
}

const escapePdf = (text: string): string => text.replace(/[\\()]/g, (c) => `\\${c}`);

/**
 * A PDF whose pages hold these lines, written to the content stream in the
 * order given, which need not be the order they are read in. A page with no
 * lines gets a drawn box only: a scan, as far as text goes.
 */
export function makePdf(pages: PdfLine[][]): Buffer {
  const objects: string[] = [];
  const add = (body: string): number => objects.push(body);
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("PAGES");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const kids: number[] = [];
  for (const lines of pages) {
    const stream = lines.length
      ? lines.map((line) => `BT /F1 ${line.size ?? 10} Tf ${line.x} ${line.y} Td (${escapePdf(line.text)}) Tj ET`).join("\n")
      : "0.5 w 72 72 m 540 72 l 540 720 l 72 720 l h S";
    const content = add(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** A zip of these files, the way Word writes a .docx: deflated, with a central directory. */
export function makeZip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, "utf8");
    const packed = zlib.deflateRawSync(data);
    const crc = zlib.crc32(data);
    const nameBytes = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, packed);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += local.length + nameBytes.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const xml = (text: string): string => text.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);

/** A .docx of these paragraphs. A paragraph given as an array is split into runs, as Word does mid-sentence. */
export function makeDocx(paragraphs: Array<string | string[]>): Buffer {
  const body = paragraphs
    .map((p) => `<w:p>${(Array.isArray(p) ? p : [p]).map((run) => `<w:r><w:t xml:space="preserve">${xml(run)}</w:t></w:r>`).join("")}</w:p>`)
    .join("");
  return makeZip({
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`,
  });
}

/** Lines down a column from `top`, 14 points apart. */
const column = (x: number, top: number, lines: string[]): PdfLine[] => lines.map((text, i) => ({ x, y: top - i * 14, text }));

const LEFT = ["Heat flow in a small kiln", "We measured the wall at six", "points while the kiln rose to", "cone 6 over nine hours."];
const RIGHT = ["The door lost the most heat.", "A second layer of fibre board", "cut the loss by a third, and", "the firing took an hour less."];

/** Each made-up document: its file name, its bytes and the text it should give, line for line. */
export const DOCUMENTS: ReadonlyArray<{ name: string; bytes: Buffer; text: string }> = [
  {
    name: "studio-notes.txt",
    bytes: Buffer.from("Studio notes, autumn.\nI mix the glazes myself.\nCone 6 reduction most weeks.\n"),
    text: "Studio notes, autumn.\nI mix the glazes myself.\nCone 6 reduction most weeks.",
  },
  {
    name: "kiln-log.md",
    bytes: Buffer.from("# Kiln log\n\n- Rebuilt the burner ports.\n- Taught two evening classes on wheel throwing.\n"),
    text: "# Kiln log\n\n- Rebuilt the burner ports.\n- Taught two evening classes on wheel throwing.",
  },
  {
    name: "windows-notes.txt",
    bytes: Buffer.from("\uFEFFLine one from a Windows editor.\r\nLine two: slip casting.\r\n"),
    text: "Line one from a Windows editor.\nLine two: slip casting.",
  },
  {
    name: "glaze-names.txt",
    bytes: Buffer.from("Céladon, tenmoku and shino.\nNaïve but honest test tiles.\n"),
    text: "Céladon, tenmoku and shino.\nNaïve but honest test tiles.",
  },
  {
    // Two columns, written to the file row by row across both: read in that order, the lines would mix.
    name: "heat-flow-paper.pdf",
    bytes: makePdf([[{ x: 160, y: 740, text: "A Made-up Paper on Kiln Walls", size: 16 }, ...LEFT.flatMap((text, i) => [{ x: 72, y: 700 - i * 14, text }, { x: 330, y: 700 - i * 14, text: RIGHT[i]! }])]]),
    text: ["A Made-up Paper on Kiln Walls", ...LEFT, ...RIGHT].join("\n"),
  },
  {
    name: "glaze-chemistry.pdf",
    bytes: makePdf([column(72, 720, ["Glaze chemistry, part one.", "Silica forms the glass."]), column(72, 720, ["Part two.", "Alumina keeps it on the pot."])]),
    text: "Glaze chemistry, part one.\nSilica forms the glass.\n\nPart two.\nAlumina keeps it on the pot.",
  },
  {
    // Written bottom line first: the order on the page is what counts.
    name: "workshop-flyer.pdf",
    bytes: makePdf([[{ x: 72, y: 660, text: "Bring an apron." }, { x: 72, y: 700, text: "Saturday raku workshop" }, { x: 72, y: 680, text: "Ten places, all ages." }]]),
    text: "Saturday raku workshop\nTen places, all ages.\nBring an apron.",
  },
  {
    name: "teaching-letter.docx",
    bytes: makeDocx(["Dear committee,", ["I have taught ", "wheel throwing", " for six years."], "Kind regards"]),
    text: "Dear committee,\nI have taught wheel throwing for six years.\nKind regards",
  },
  {
    name: "repair-report.docx",
    bytes: makeDocx(["Repair report", "", "Replaced the thermocouple & the relay.", "Fired a test load to cone 04."]),
    text: "Repair report\n\nReplaced the thermocouple & the relay.\nFired a test load to cone 04.",
  },
  {
    // A scan: pages without any text. It is kept, and has nothing to read.
    name: "scanned-certificate.pdf",
    bytes: makePdf([[]]),
    text: "",
  },
];

/** Not a PDF inside: reading it fails, and says why. */
export const BROKEN = { name: "broken.pdf", bytes: Buffer.from("%PDF-1.4\nthis file was cut off half way") };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const doc of [...DOCUMENTS, BROKEN]) fs.writeFileSync(path.join(here, doc.name), doc.bytes);
}
