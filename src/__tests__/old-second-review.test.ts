// Second PR 169 review: synthetic inputs only; expensive regressions run in killed-on-timeout children.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { readFile } from "../material/read.ts";
import { readTranscript } from "../recordings.ts";
import { makeZip } from "./material/make.ts";
import { makeOdt } from "./material/old-make.ts";

const rtf = async (body: string) => (await readFile("synthetic.rtf", Buffer.from(body))).text;
const html = async (body: string | Buffer) => (await readFile("synthetic.html", typeof body === "string" ? Buffer.from(body) : body)).text;
const run = promisify(execFile);
const reader = new URL("../material/read.ts", import.meta.url).href;
const fixtures = new URL("./material/make.ts", import.meta.url).href;
async function bounded(script: string) {
  const { stdout } = await run(process.execPath, ["--input-type=module", "-e", `import {readFile} from ${JSON.stringify(reader)}; import {makeZip} from ${JSON.stringify(fixtures)}; ${script}`], { timeout: 2000, maxBuffer: 4096 });
  return stdout.trim();
}
it("HTML scans 150 KB of unclosed CSS comments within a bounded child", async () => {
  expect(await bounded('console.log((await readFile("x.html", Buffer.from(`<div style="${"/*a".repeat(50000)}">x</div>`))).text)')).toBe("x");
});
it("text cleanup handles a long nontrailing whitespace run promptly", async () => {
  expect(await bounded('console.log((await readFile("x.txt", Buffer.from("a" + " ".repeat(150000) + "b"))).text.length)')).toBe("150002");
});
it.each(["<w:p >", "<w:t >"])("DOCX handles repeated unclosed %s promptly", async (tag) => {
  // Repeated in the child: Linux refuses a single argument over 128 KiB.
  const many = `${JSON.stringify(tag)}.repeat(30000)`;
  const xml = tag === "<w:p >" ? many : `"<w:p>" + ${many} + "</w:p>"`;
  expect(await bounded(`try { await readFile("x.docx", makeZip({"word/document.xml": ${xml}})); } catch {} console.log("finished");`)).toBe("finished");
});
it.each([
  ['<!-- <meta charset="windows-1252"> --><meta charset="utf-8">', "Café — 陶芸"],
  ['<meta name="description" content="notes about charset=windows-1252"><meta charset="utf-8">', "Café"],
  ['<meta name="description" content="charset=bogus"><meta charset="utf-8">', "Café"],
  ['<meta charset="windows-1252">', "Café — 陶芸"],
  ['<meta charset="utf-16">', "Hello world!"],
])("HTML interprets charset declarations correctly: %s", async (meta, text) => {
  expect(await html(`<html><head>${meta}</head><body><p>${text}</p></body></html>`)).toBe(text);
});
it("HTML finds content-type charset after long saved-page comments", async () => {
  const prefix = `<html><head><!--${"x".repeat(1100)}--><meta http-equiv="Content-Type" content="text/html; charset=windows-1250"></head><body><p>Dvo`;
  expect(await html(Buffer.concat([Buffer.from(prefix), Buffer.from([0xf8, 0xe1]), Buffer.from("k</p></body></html>")]))).toBe("Dvořák");
});
it.each([
  '<div style="display: none ! important">HIDDEN</div>',
  '<span aria-hidden=" true ">HIDDEN</span>',
  '<datalist><option>HIDDEN</option></datalist>',
])("HTML excludes hidden corner case %s", async (hidden) => {
  expect(await html(`${hidden}<p>Visible</p>`)).toBe("Visible");
});
it("HTML preserves the undeclared Windows-1251 western fallback", async () => {
  expect(await html(Buffer.concat([Buffer.from("<p>"), Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]), Buffer.from("</p>")]))).toBe("Ïðèâåò");
});
async function odtStyles(styles: string) {
  const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  return (await readFile("synthetic.odt", makeZip({
    mimetype: "application/vnd.oasis.opendocument.text",
    "content.xml": `<office:document-content ${ns}><office:body><office:text><text:p>Body line</text:p></office:text></office:body></office:document-content>`,
    "styles.xml": `<office:document-styles ${ns}><office:master-styles>${styles}</office:master-styles></office:document-styles>`,
  }))).text.split("\n").filter(Boolean);
}
it("ODT omits disabled header and footer variants", async () => {
  expect(await odtStyles('<style:master-page style:name="Standard"><style:header><text:p>Contact</text:p></style:header><style:header-left style:display="false"><text:p>DISABLED HEADER</text:p></style:header-left><style:footer style:display="false"><text:p>DISABLED FOOTER</text:p></style:footer></style:master-page>')).toEqual(["Body line", "Contact"]);
});
it("ODT emits each distinct header/footer text once across master pages", async () => {
  const pages = ["Standard", "MP1"].map(name => `<style:master-page style:name="${name}"><style:header><text:p>Contact</text:p></style:header><style:footer><text:p>Address</text:p></style:footer></style:master-page>`).join("");
  expect(await odtStyles(pages)).toEqual(["Body line", "Contact", "Address"]);
});
it("ODT excludes hidden-text while preserving explicitly visible text", async () => {
  expect((await readFile("synthetic.odt", makeOdt('<text:p>Visible <text:hidden-text text:is-hidden="true">SECRET</text:hidden-text><text:hidden-text text:is-hidden="false">kept</text:hidden-text> end</text:p>'))).text).toBe("Visible kept end");
});
it("RTF emits each distinct header/footer once across variants and sections", async () => {
  expect((await rtf('{\\rtf1\\ansi{\\header Contact}{\\headerl Contact}{\\headerr Contact}{\\footer Address}{\\footerf Address}Body\\sect{\\header Contact}{\\footer Address}Next}')).split("\n").filter(Boolean)).toEqual(["Contact", "Address", "Body", "Next"]);
});
it.each([
  ['{\\rtf1\\ansi {\\v HIDDEN}Visible\\par \\v ALSO_HIDDEN\\v0 Kept}', 'Visible\nKept'],
  ['{\\rtf1\\ansi \\v1 HIDDEN\\plain Kept}', 'Kept'],
  ['{\\rtf1\\ansi {\\v HIDDEN{\\v0 Visible}HIDDEN} Kept}', 'Visible Kept'],
  ['{\\rtf1\\ansi {\\revtbl {Unknown;}{Dana Example;}}Kept {\\deleted DELETED}line}', 'Kept line'],
  ['{\\rtf1\\ansi \\deleted HIDDEN\\deleted0 Kept}', 'Kept'],
  ['{\\rtf1\\ansi Caf\\u233\\f0 ?\\par Next}', 'Café\nNext'],
  ['{\\rtf1\\ansi Caf\\u233\\loch\\insrsid123 ?\\par Next}', 'Café\nNext'],
  ['{\\rtf1\\ansi Caf\\u233\\par Next}', 'Café\nNext'],
  ['{\\rtf1\\ansi Caf\\u233\\cell Next}', 'Café\tNext'],
  ['{\\rtf1\\ansi\\ansicpg0 Caf\\\'e9}', 'Café'],
])("RTF excludes hidden content and preserves Unicode control state: %j", async (input, expected) => {
  expect(await rtf(input!)).toBe(expected);
});
it("extensionless RTF without a version number is recognized", async () => {
  expect(await readFile("synthetic", Buffer.from('{\\rtf\\ansi Hello world}'))).toMatchObject({ kind: "rtf", text: "Hello world" });
});
it.each(["v", "deleted"])("RTF consumes Unicode replacement characters while %s hides their text", async (control) => {
  expect(await rtf(`{\\rtf1\\ansi Caf\\u233\\${control} ?\\${control}0 Kept}`)).toBe("CaféKept");
});
it.each(["~", "{", "\\"])("RTF consumes escaped Unicode fallback %s inside hidden text", async (symbol) => {
  expect(await rtf(`{\\rtf1\\ansi Caf\\u233\\v \\${symbol}\\v0 Kept}`)).toBe("CaféKept");
});
it.each([
  [String.raw`{\rtf1\ansi \pard\plain Kept \deleted\revauthdel1 removed \plain kept2}`, "Kept kept2"],
  [String.raw`{\rtf1\ansi \deleted old words\plain new words}`, "new words"],
])("RTF: \\plain ends a tracked deletion: %s", async (body, text) => {
  expect(await rtf(body)).toBe(text);
});
it.each(["Latency < 10ms", "if x < y"])("a caption keeps the words after a lone <: %s", (words) => {
  expect(readTranscript(`WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Dana>${words}</v>`)).toEqual([{ atSeconds: 1, speaker: "Dana", text: words }]);
});
