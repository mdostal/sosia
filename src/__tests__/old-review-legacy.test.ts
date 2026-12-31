// PR 169 review regressions; all content and binary fixtures are synthetic.
import { expect, it } from "vitest";
import { readFile, ReadError } from "../material/read.ts";
import { makeDoc } from "./material/old-make.ts";

const rtf = async (body: string) => (await readFile("made-up.rtf", Buffer.from(body))).text;
const html = async (body: string | Buffer) => (await readFile("made-up.html", typeof body === "string" ? Buffer.from(body) : body)).text;

it.each(["cell", "row", "nestcell", "nestrow", "page", "emspace", "enspace"])("RTF %s separates adjacent words", async (control) => {
  expect((await rtf(`{\\rtf1\\ansi First\\${control} Second}`)).replace(/\s+/g, " ")).toBe("First Second");
});
it.each(["\n", "\r\n"])("RTF escaped line ending %j separates paragraphs", async (lineEnd) => {
  expect(await rtf(`{\\rtf1\\ansi First\\${lineEnd}Second}`)).toBe("First\nSecond");
});
it("RTF keeps bullet and curly quotation marks", async () => {
  expect(await rtf("{\\rtf1\\ansi \\bullet Item\\par \\lquote Single\\rquote  \\ldblquote Double\\rdblquote}" )).toBe("• Item\n‘Single’ “Double”");
});
it.each([
  ["{\\rtf1\\ansi\\ansicpg65001 Caf\\'c3\\'a9}", "Café"],
  ["{\\rtf1\\ansi\\ansicpg1250 Dvo\\'f8\\'e1k}", "Dvořák"],
  ["{\\rtf1\\ansi\\ansicpg1251 \\'cf\\'f0\\'e8\\'e2\\'e5\\'f2}", "Привет"],
  ["{\\rtf1\\mac Caf\\'8e}", "Café"],
  ["{\\rtf1\\ansi Hello}\0", "Hello"],
  ["{\\rtf\\ansi Hello}", "Hello"],
  ["{\\rtf1\\ansi{\\*\\fldinst \\u233}Senior Engineer}", "Senior Engineer"],
  ["{\\rtf1\\ansi{\\u233}Senior Engineer}", "éSenior Engineer"],
])("RTF decodes %j without corruption", async (input, expected) => {
  expect(await rtf(input!)).toBe(expected);
});
it("RTF refuses an unknown code page without silently corrupting text", async () => {
  await expect(rtf("{\\rtf1\\ansi\\ansicpg99999 Caf\\'e9}")).rejects.toBeInstanceOf(ReadError);
});
it("HTML excludes hidden CSS and non-body controls", async () => {
  expect(await html('<div style="display:none">HIDDEN</div><span style="visibility: hidden">SECRET</span><title>TITLE</title><textarea>INPUT</textarea><p>Visible line</p>')).toBe("Visible line");
});
it.each(["", '<meta charset="windows-1252">', '<meta charset="iso-8859-1">'])("HTML reads legacy bytes with charset %j", async (meta) => {
  expect(await html(Buffer.concat([Buffer.from(meta + "<p>Caf"), Buffer.from([0xe9, 0x20, 0x97]), Buffer.from(" Senior</p>")]))).toBe("Café — Senior");
});
it.each(["dl", "dt", "dd", "main", "aside", "nav", "details", "summary", "figure", "figcaption", "caption", "address"])("HTML %s preserves block boundaries", async (tag) => {
  expect((await html(`<${tag}>First</${tag}><${tag}>Second</${tag}>`)).replace(/\s+/g, " ")).toBe("First Second");
});
it("HTML hr separates words and pre preserves rows and tabs", async () => {
  expect(await html("<p>First<hr>Second</p><pre>Engineer\t2020\nMaker\t2024</pre>")).toBe("First\nSecond\nEngineer\t2020\nMaker\t2024");
});
it("Word v3 ignores uninitialized high stream-size bytes", async () => {
  const bytes = makeDoc(["Main body line"]);
  bytes.writeUInt32LE(0x12345678, 1024 + 2 * 128 + 124);
  expect((await readFile("size.doc", bytes)).text).toBe("Main body line");
});
it("Word includes headers and both textbox stories, excluding annotation and footnote stories", async () => {
  const stories = ["Main body line\r", "FOOTNOTE\r", "Header: Dana Example\rFooter line\r", "ANNOTATION\r", "ENDNOTE\r", "Textbox line\r", "Header textbox line\r"];
  const bytes = makeDoc([stories.join("").slice(0, -1)]);
  for (const [i, offset] of [76, 80, 84, 92, 96, 100, 104].entries()) bytes.writeUInt32LE(stories[i]!.length, 1536 + offset);
  expect((await readFile("stories.doc", bytes)).text).toBe("Main body line\nHeader: Dana Example\nFooter line\nTextbox line\nHeader textbox line");
});
it("Word preserves section and column boundaries and nonbreaking hyphens", async () => {
  expect((await readFile("breaks.doc", makeDoc(["First\x0cSecond\x0eFull\x1etime"])) ).text).toBe("First\nSecond\nFull‑time");
});
it("RTF includes every header and footer variant once with boundaries", async () => {
  const variants = ["header", "headerl", "headerr", "headerf", "footer", "footerl", "footerr", "footerf"];
  const text = await rtf(`{\\rtf1\\ansi ${variants.map((v, i) => `{\\${v} Story ${i}}`).join("")}Body text}`);
  expect(text.split("\n").filter(Boolean)).toEqual([...variants.map((_, i) => `Story ${i}`), "Body text"]);
});
it("RTF reads raw UTF-8 bytes under the declared code page", async () => {
  expect(await rtf("{\\rtf1\\ansi\\ansicpg65001 Café 陶芸}")).toBe("Café 陶芸");
});
it("HTML pre preserves indentation and blank lines", async () => {
  expect(await html("<pre>  First\n\n    Second</pre>")).toBe("  First\n\n    Second");
});
