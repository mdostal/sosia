// Synthetic legacy formats only. No files from a person or external converter.
import { makeZip } from "./make.ts";

export const OLD_LINES = ["I maintained the porcelain kiln.", "I taught glaze mixing for six years."];

/** Minimal Word 97 compound file: a Unicode piece, FIB and 1Table CLX.
 * Layout follows MS-DOC 2.4.1 (Retrieving Text) and MS-CFB v3.
 * https://learn.microsoft.com/en-us/openspecs/office_file_formats/ms-doc/01d5d8c4-cf9c-4ef9-80fd-439e763cfe01
 */
export function makeDoc(lines: string[]): Buffer {
  const text = `${lines.join("\r")}\r`;
  const word = Buffer.alloc(4096);
  word.writeUInt16LE(0xa5ec, 0);
  word.writeUInt16LE(0xc1, 2);
  word.writeUInt16LE(0x409, 6);
  word.writeUInt16LE(0x204, 10); // complex, 1Table
  word.writeUInt16LE(0xbf, 12);
  word.writeUInt32LE(1024, 24);
  word.writeUInt32LE(1024 + text.length * 2, 28);
  word.writeUInt16LE(14, 32);
  word.writeUInt16LE(22, 62);
  word.writeUInt32LE(4096, 64);
  word.writeUInt32LE(text.length, 76);
  word.writeUInt16LE(93, 152);
  word.writeUInt32LE(0, 418); // fcClx
  word.writeUInt32LE(21, 422); // lcbClx
  word.write(text, 1024, "utf16le");
  const table = Buffer.alloc(4096);
  table[0] = 2; // Pcdt
  table.writeUInt32LE(16, 1);
  table.writeUInt32LE(text.length, 9);
  table.writeUInt32LE(1024, 15); // Unicode FcCompressed
  const header = Buffer.alloc(512);
  Buffer.from("d0cf11e0a1b11ae1", "hex").copy(header);
  header.writeUInt16LE(0x3e, 24);
  header.writeUInt16LE(3, 26);
  header.writeUInt16LE(0xfffe, 28);
  header.writeUInt16LE(9, 30);
  header.writeUInt16LE(6, 32);
  header.writeUInt32LE(1, 44);
  header.writeUInt32LE(1, 48);
  header.writeUInt32LE(4096, 56);
  header.writeUInt32LE(0xfffffffe, 60);
  header.writeUInt32LE(0xfffffffe, 68);
  header.fill(0xff, 76);
  header.writeUInt32LE(0, 76);
  const fat = Buffer.alloc(512, 0xff);
  fat.writeUInt32LE(0xfffffffd, 0);
  fat.writeUInt32LE(0xfffffffe, 4);
  for (let sector = 2; sector < 18; sector++) fat.writeUInt32LE(sector === 9 || sector === 17 ? 0xfffffffe : sector + 1, sector * 4);
  const directory = Buffer.alloc(512);
  function entry(index: number, name: string, type: number, start: number, size: number, child = 0xffffffff, right = 0xffffffff) {
    const at = index * 128;
    directory.write(`${name}\0`, at, "utf16le");
    directory.writeUInt16LE((name.length + 1) * 2, at + 64);
    directory[at + 66] = type;
    directory[at + 67] = 1;
    directory.writeUInt32LE(0xffffffff, at + 68);
    directory.writeUInt32LE(right, at + 72);
    directory.writeUInt32LE(child, at + 76);
    directory.writeUInt32LE(start, at + 116);
    directory.writeUInt32LE(size, at + 120);
  }
  entry(0, "Root Entry", 5, 0xfffffffe, 0, 1);
  entry(1, "1Table", 2, 10, 4096, 0xffffffff, 2);
  entry(2, "WordDocument", 2, 2, 4096);
  return Buffer.concat([header, fat, directory, word, table]);
}

export function makeOdt(body: string): Buffer {
  return makeZip({
    mimetype: "application/vnd.oasis.opendocument.text",
    "content.xml": `<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text>${body}</office:text></office:body></office:document-content>`,
  });
}

/** A PDF containing a genuine raster image XObject and no text. */
export function makeImagePdf(): Buffer {
  const contents = "q 100 0 0 100 20 20 cm /Scan Do Q";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /Scan 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${contents.length} >>\nstream\n${contents}\nendstream`,
    "<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 7 >>\nstream\nffffff>\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

export const OLD_DOCUMENTS = [
  { name: "kiln-history.doc", bytes: makeDoc(OLD_LINES) },
  { name: "kiln-history.odt", bytes: makeOdt(OLD_LINES.map((line) => `<text:p>${line}</text:p>`).join("")) },
  { name: "kiln-history.rtf", bytes: Buffer.from(`{\\rtf1\\ansi ${OLD_LINES.join("\\par ")}}`) },
  { name: "kiln-history.html", bytes: Buffer.from(`<!doctype html><html><body>${OLD_LINES.map((line) => `<p>${line}</p>`).join("")}</body></html>`) },
];
