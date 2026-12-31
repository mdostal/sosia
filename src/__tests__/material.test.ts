// Text out of the files the owner adds (ap-09): ten made-up documents, one of
// them a paper in two columns, come out in reading order.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { kindOf, readFile, ReadError, tidy } from "../material/read.ts";
import { BROKEN, DOCUMENTS, makePdf } from "./material/make.ts";

const HERE = path.join(import.meta.dirname, "material");

describe("reading a file", () => {
  it("keeps ten made-up documents beside the code that makes them", () => {
    expect(DOCUMENTS).toHaveLength(10);
    for (const document of [...DOCUMENTS, BROKEN]) {
      expect(fs.readFileSync(path.join(HERE, document.name)).equals(document.bytes), document.name).toBe(true);
    }
  });

  for (const document of DOCUMENTS) {
    it(`reads ${document.name} in reading order`, async () => {
      const read = await readFile(document.name, fs.readFileSync(path.join(HERE, document.name)));
      expect(read.text).toBe(document.text);
    });
  }

  it("reads a paper in two columns one column after the other", async () => {
    const paper = DOCUMENTS.find((document) => document.name === "heat-flow-paper.pdf")!;
    const read = await readFile(paper.name, paper.bytes);
    const lines = read.text.split("\n");
    expect(read.pages).toBe(1);
    // The title spans both columns; then all of the left column, then the right.
    expect(lines).toHaveLength(9);
    expect(lines.slice(1, 5).every((line, i) => paper.text.split("\n")[i + 1] === line)).toBe(true);
  });

  it("says a PDF without text has none, rather than failing", async () => {
    const read = await readFile("scan.pdf", makePdf([[]]));
    expect(read).toEqual({ kind: "pdf", text: "", pages: 1 });
  });

  it("says why a broken PDF cannot be read", async () => {
    const error = await readFile(BROKEN.name, BROKEN.bytes).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ReadError);
    expect((error as Error).message).toMatch(/could not be read/);
  });

  it("refuses what it does not read, and says what it does", async () => {
    await expect(readFile("empty.txt", new Uint8Array())).rejects.toThrow(/empty/);
    await expect(readFile("photo.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0xff, 0xfe]))).rejects.toThrow(/PDF, Word/);
    await expect(readFile("old.doc", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]))).rejects.toThrow(/could not|broken|invalid|truncated|opened/i);
    await expect(readFile("cut.docx", Buffer.from("PK\u0003\u0004 not really"))).rejects.toThrow(/Word file could not be opened/);
  });

  it("knows a file by its first bytes before its name", () => {
    expect(kindOf("notes.txt", Buffer.from("%PDF-1.4\n"))).toBe("pdf");
    expect(kindOf("notes", Buffer.from("plain words"))).toBe("text");
  });

  it("tidies line ends and trailing space", () => {
    expect(tidy("\uFEFF\n\na  \r\nb\t\r\n\n")).toBe("a\nb");
  });
});
