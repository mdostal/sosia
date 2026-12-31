// What a presentation can hide, fake or blow up (late review of rt-19). Made-up people and made-up twins only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { frequentWords, readHardlyShown, suggestWord } from "../hardly-shown.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { ReadError, readFile } from "../material/read.ts";
import { HIDDEN_SLIDE } from "../material/slides.ts";
import { readDocument as readByModel } from "../material/suggest.ts";
import { listWaiting } from "../owner.ts";
import { addFile, addText, listSuggestions, suggest, suggestFromLines } from "../record.ts";
import { pieceOf } from "../sides.ts";
import { open, readDocument } from "../twin.ts";
import { chartFrame, makeOdp, makePptx, makeZip } from "./material/decks.ts";

const temps: string[] = [];
function makeHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-slides-"));
  temps.push(dir);
  createTwin(twinDbPath(dir), "own").close();
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const texts = (opened: unknown) => (opened as { lines: Array<{ text: string }> }).lines.map((line) => line.text.trim()).filter(Boolean);
const skill = (name: string) => ({ do: "fact" as const, kind: "skill" as const, name });

describe("where a slide begins", () => {
  for (const [ext, make] of [["pptx", makePptx], ["odp", makeOdp]] as const) {
    it(`words that read "Slide 2" inside a slide do not start one (.${ext})`, async () => {
      const home = makeHome();
      const bytes = make([
        { lines: ["Intro on first slide", "Slide 2", "Still on slide one!"], notes: ["Slide 2", "A note on slide one"] },
        { lines: ["Real second slide"], notes: ["Slide 1"] },
      ]);
      const added = await addFile(home, { name: `talk.${ext}`, bytes });
      const db = openTwin(home);
      try {
        expect(texts(open(db, `${added.link}#slide=1`))).toEqual(["Slide 1", "Intro on first slide", "Slide 2", "Still on slide one!", "Speaker notes:", "Slide 2", "A note on slide one"]);
        expect(texts(open(db, `${added.link}#slide=2`))).toEqual(["Slide 2", "Real second slide", "Speaker notes:", "Slide 1"]);
        expect(open(db, `${added.link}#slide=3`)).toBeNull();
      } finally {
        db.close();
      }
    });
  }
});

describe("a link to a slide", () => {
  it("comes from marked lines and from the model, belongs to its document, and is refused where it would not open", async () => {
    const home = makeHome();
    const added = await addFile(home, { name: "talk.pptx", bytes: makePptx([{ lines: ["Kiln talk"] }, { lines: ["Glaze mixing by weight", "Cone ten firing"], notes: ["Raku in the yard"] }]) });
    const note = addText(home, { name: "notes.txt", text: "Glaze mixing by weight\nSecond line" });

    let db = openTwin(home);
    const lines = readDocument(db, added.id)!.lines;
    db.close();
    const at = (text: string) => lines.find((line) => line.text === text)!.line;
    expect(suggestFromLines(home, { document: added.id, from: at("Glaze mixing by weight"), to: at("Cone ten firing"), change: skill("Glaze mixing") })).toBe("added");

    const said = JSON.stringify({ suggestions: [{ do: "fact", kind: "skill", name: "Raku firing", passage: "Raku in the yard" }] });
    const read = await readByModel(home, added.id, { ask: async () => said } as never);
    expect(read.suggestions.map((s) => [s.source, s.place])).toEqual([[`${added.link}#slide=2`, "slide 2"]]);

    db = openTwin(home);
    try {
      expect(listSuggestions(db, "waiting").map((s) => s.source)).toEqual([`${added.link}#slide=2`, `${added.link}#slide=2`]);
      expect(listWaiting(db).items.map((item) => "fromName" in item && item.fromName)).toEqual(["talk.pptx, slide 2", "talk.pptx, slide 2"]);
    } finally {
      db.close();
    }
    expect(pieceOf(`${added.link}#slide=2`)).toBe(added.link);
    const passage = "Glaze mixing by weight";
    expect(suggest(home, { source: `${added.link}#slide=3`, change: skill("A"), passage })).toBe("refused");
    expect(suggest(home, { source: `${added.link}#slide=0`, change: skill("A"), passage })).toBe("refused");
    expect(suggest(home, { source: `${note.link}#slide=1`, change: skill("A"), passage })).toBe("refused");
    expect(suggest(home, { source: `${added.link}#slide=2`, change: skill("Weighing"), passage })).toBe("added");
  });

  it("does not offer Sosia's own marks as frequent words", async () => {
    const home = makeHome();
    for (let i = 0; i < 6; i += 1) await addFile(home, { name: `talk-${i}.pptx`, bytes: makePptx([{ lines: [`Feldspar ${"x".repeat(i + 4)}`], notes: [`Damper ${"y".repeat(i + 4)}`] }]) });
    const db = openTwin(home);
    try {
      const words = frequentWords(db, readHardlyShown(home), {}).map((w) => w.word.toLowerCase());
      expect(words.sort()).toEqual(["damper", "feldspar"]);
      // The word is on its slide, and says so.
      const damper = frequentWords(db, readHardlyShown(home), {}).find((w) => w.word.toLowerCase() === "damper")!;
      expect(damper.from.link).toMatch(/#slide=1$/);
      expect(suggestWord(home, db, "damper")).toBe("added");
      expect(listSuggestions(db, "waiting").map((s) => [s.source, s.place])).toEqual([[damper.from.link, "slide 1"]]);
    } finally {
      db.close();
    }
  });
});

describe("what a presentation hides", () => {
  it("leaves out hidden slides and shapes, says so, and keeps the numbers", async () => {
    const hiddenShape = `<p:sp><p:nvSpPr><p:cNvPr id="9" name="x" hidden="1"/></p:nvSpPr><p:txBody><a:p><a:r><a:t>SECRET SHAPE</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="10" name="y"/></p:nvSpPr><p:txBody><a:p><a:r><a:t>Shown shape</a:t></a:r></a:p></p:txBody></p:sp>`;
    const pptx = await readFile("a.pptx", makePptx([{ lines: ["One"], shapes: hiddenShape }, { lines: ["SECRET SLIDE"], notes: ["SECRET NOTE"], hidden: true }, { lines: ["Three"] }]));
    expect(pptx.text).toBe(`Slide 1\nOne\nShown shape\n\nSlide 2\n${HIDDEN_SLIDE}\n\nSlide 3\nThree`);
    expect(pptx.pages).toBe(3);

    const styles = `<style:style style:name="dp1" style:family="drawing-page"><style:drawing-page-properties presentation:visibility="hidden"/></style:style><style:style style:name="dp2" style:family="drawing-page" style:parent-style-name="dp1"/>`;
    const odp = await readFile("a.odp", makeOdp([
      { lines: ["One"], xml: `<office:annotation><text:p>SECRET REMARK</text:p></office:annotation>` },
      { lines: ["SECRET"], mark: `presentation:visibility="hidden"` },
      { lines: ["SECRET"], notes: ["SECRET"], mark: `draw:style-name="dp1"` },
      { lines: ["SECRET"], mark: `draw:style-name="dp2"` },
      { lines: ["Five"], xml: `<draw:frame><draw:text-box><text:tracked-changes><text:deletion><text:p>SECRET</text:p></text:deletion></text:tracked-changes></draw:text-box></draw:frame>` },
    ], [], styles));
    expect(odp.text).not.toContain("SECRET");
    expect(odp.text.split("\n").filter((line) => line === HIDDEN_SLIDE)).toHaveLength(3);
    expect(odp.text.endsWith("Slide 5\nFive")).toBe(true);
  });

  it("keeps a style's word to its own family, and lets the usual page style hide", async () => {
    const page = (visibility: string) => `<style:drawing-page-properties presentation:visibility="${visibility}"/>`;
    const usual = `<style:default-style style:family="drawing-page">${page("hidden")}</style:default-style>`;
    // The usual style comes after a named one, and must not change it.
    const named = `<style:style style:name="shown" style:family="drawing-page">${page("visible")}</style:style><style:style style:name="plain" style:family="drawing-page"/>`;
    const slides = [{ lines: ["Shown"], mark: `draw:style-name="shown"` }, { lines: ["SECRET"], mark: `draw:style-name="plain"` }, { lines: ["SECRET"] }, { lines: ["Own mark"], mark: `presentation:visibility="visible"` }];
    const styles = `<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0"><office:styles>${usual}</office:styles></office:document-styles>`;
    const want = `Slide 1\nShown\n\nSlide 2\n${HIDDEN_SLIDE}\n\nSlide 3\n${HIDDEN_SLIDE}\n\nSlide 4\nOwn mark`;
    expect((await readFile("a.odp", makeOdp(slides, [], named + usual))).text).toBe(want);
    expect((await readFile("a.odp", makeOdp(slides, [{ name: "styles.xml", data: styles }], named))).text).toBe(want);
    // The usual style of another family says nothing of pages.
    const other = `<style:style style:name="plain" style:family="drawing-page"/><style:default-style style:family="graphic">${page("hidden")}</style:default-style>`;
    expect((await readFile("a.odp", makeOdp([{ lines: ["Seen"], mark: `draw:style-name="plain"` }], [], other))).text).toBe("Slide 1\nSeen");
  });

  it("leaves out hidden layers and hidden shapes of an .odp", async () => {
    const styles = `<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"><office:master-styles><draw:layer-set><draw:layer draw:name="off" draw:display="none"/><draw:layer draw:name="paper" draw:display="printer"/><draw:layer draw:name="on" draw:display="always"/><draw:layer draw:name="plain"/></draw:layer-set></office:master-styles></office:document-styles>`;
    const frame = (mark: string, words: string) => `<draw:frame ${mark}><draw:text-box><text:p>${words}</text:p></draw:text-box></draw:frame>`;
    const own = `xmlns:drawooo="http://openoffice.org/2010/draw" drawooo:display`;
    const xml = [frame(`draw:layer="off"`, "SECRET"), frame(`draw:layer="paper"`, "SECRET"), frame(`draw:layer="on"`, "On"), frame(`draw:layer="plain"`, "Plain"), frame(`${own}="none"`, "SECRET"), frame(`${own}="printer"`, "SECRET"), frame(`${own}="screen"`, "Screen"), `<draw:g draw:layer="off">${frame("", "SECRET")}</draw:g>`].join("");
    expect((await readFile("a.odp", makeOdp([{ lines: ["One"], xml }], [{ name: "styles.xml", data: styles }]))).text).toBe("Slide 1\nOne\nOn\nPlain\nScreen");
  });

  it("leaves out a chart or diagram that only a hidden shape, a second telling or nothing shows", async () => {
    const chart = `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:cat><c:strLit><c:pt idx="0"><c:v>Wood kiln</c:v></c:pt></c:strLit></c:cat></c:chartSpace>`;
    const read = async (frame: string) => (await readFile("c.pptx", makePptx([{ lines: ["Kilns"], chart, chartFrame: frame }]))).text;
    const inside = (first: string, second: string) => `<mc:AlternateContent><mc:Choice Requires="p14">${first}</mc:Choice><mc:Fallback>${second}</mc:Fallback></mc:AlternateContent>`;
    expect(await read(chartFrame())).toBe("Slide 1\nKilns\nWood kiln");
    expect(await read(inside(chartFrame(), chartFrame()))).toBe("Slide 1\nKilns\nWood kiln");
    expect(await read(chartFrame(` hidden="1"`))).toBe("Slide 1\nKilns");
    expect(await read(`<p:grpSp><p:nvGrpSpPr><p:cNvPr id="3" name="g" hidden="1"/></p:nvGrpSpPr>${chartFrame()}</p:grpSp>`)).toBe("Slide 1\nKilns");
    expect(await read(inside("<p:pic/>", chartFrame()))).toBe("Slide 1\nKilns");
    expect(await read("")).toBe("Slide 1\nKilns");

    const diagram = (mark: string) => makePptx([{ lines: ["Kilns"], shapes: `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="8" name="d"${mark}/></p:nvGraphicFramePr><a:graphic><a:graphicData><dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" r:dm="rId3"/></a:graphicData></a:graphic></p:graphicFrame>` }], [
      { name: "ppt/slides/_rels/slide1.xml.rels", data: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData" Target="../diagrams/data1.xml"/></Relationships>` },
      { name: "ppt/diagrams/data1.xml", data: `<x xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>Dry, fire, glaze</a:t></a:r></a:p></x>` },
    ]);
    expect((await readFile("d.pptx", diagram(""))).text).toBe("Slide 1\nKilns\nDry, fire, glaze");
    expect((await readFile("d.pptx", diagram(` hidden="1"`))).text).toBe("Slide 1\nKilns");
  });

  it("refuses macros wherever they are, but not a click that turns the page", async () => {
    const styles = (inside: string) => `<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:script="urn:oasis:names:tc:opendocument:xmlns:script:1.0">${inside}</office:document-styles>`;
    const event = (action: string) => `<office:event-listeners><presentation:event-listener script:event-name="dom:click" presentation:action="${action}"/></office:event-listeners>`;
    const bad = [
      makeOdp([{ lines: ["Hi"] }], [{ name: "./Basic/Standard/mod.xml", data: "<x/>" }]),
      makeOdp([{ lines: ["Hi"] }], [{ name: "styles.xml", data: styles("<script:event-listener/>") }]),
      makeOdp([{ lines: ["Hi"], xml: event("verb") }]),
      makeOdp([{ lines: ["Hi"], xml: event("execute"), mark: `presentation:visibility="hidden"` }]),
      makeOdp([{ lines: ["Hi"], xml: "<script:event-listener/>" }]),
      makeOdp([{ lines: ["Hi"], xml: `<office:annotation>${event("execute")}</office:annotation>` }]),
      makeOdp([{ lines: ["Hi"], xml: `<draw:frame draw:display="none"><script:event-listener/></draw:frame>` }]),
      makeOdp([{ lines: ["Hi"] }], [{ name: "Object 1/Basic/Standard/mod.xml", data: "<x/>" }]),
      makeOdp([{ lines: ["Hi"] }], [{ name: "Object 1/Scripts/python/mod.py", data: "x" }]),
    ];
    for (const bytes of bad) await expect(readFile("m.odp", bytes)).rejects.toThrow(/macros/);
    expect((await readFile("ok.odp", makeOdp([{ lines: ["Hi"], xml: event("next-page") }]))).text).toContain("Hi");
  });
});

describe("how big a presentation can be", () => {
  it("counts blanks before they are trimmed", async () => {
    const blanks = `<draw:frame><draw:text-box><text:p>${`<text:s text:c="10000"/>`.repeat(2000)}</text:p></draw:text-box></draw:frame>`;
    await expect(readFile("spaces.odp", makeOdp([{ lines: ["Hi"], xml: blanks }]))).rejects.toThrow(ReadError);
  });

  it("reads a long deck whose XML is mostly layout, and refuses one that unpacks without end", async () => {
    const layout = `<!--${"x".repeat(80_000)}-->`;
    const deck = makePptx(Array.from({ length: 120 }, (_, i) => ({ lines: [`Firing ${i + 1}`], shapes: layout })));
    const read = await readFile("long.pptx", deck);
    expect(read.pages).toBe(120);
    expect(read.text).toContain("Slide 120\nFiring 120");
    const huge = `<!--${"x".repeat(7 * 1024 * 1024)}-->`;
    const sld = `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">${huge}</p:sld>`;
    const bomb = makeZip(Array.from({ length: 12 }, (_, i) => ({ name: `ppt/slides/slide${i + 1}.xml`, data: sld, deflate: true })));
    await expect(readFile("bomb.pptx", bomb)).rejects.toThrow(/reading limit/);
  });
});

describe("the words of a slide", () => {
  it("has a chart's title and labels, tells nothing twice, and leaves out page numbers", async () => {
    const say = (text: string) => `<p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
    const both = `<mc:AlternateContent><mc:Choice Requires="p14">${say("Told once")}</mc:Choice><mc:Fallback>${say("Told twice")}</mc:Fallback></mc:AlternateContent>${say("After it")}`;
    const chart = `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Firings a year</a:t></a:r></a:p></c:rich></c:tx></c:title><c:ser><c:cat><c:strRef><c:strCache><c:pt idx="0"><c:v>Wood kiln</c:v></c:pt></c:strCache></c:strRef></c:cat><c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>17</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:chart></c:chartSpace>`;
    const number = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="n"/><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>41</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:txBody><a:p><a:fld id="{0}" type="slidenum"><a:t>42</a:t></a:fld></a:p></p:txBody></p:sp>`;
    const read = await readFile("c.pptx", makePptx([{ lines: ["Kilns"], shapes: both, chart, notes: ["Say it slowly"], noteShapes: number }]));
    expect(read.text).toBe("Slide 1\nKilns\nTold once\nAfter it\nFirings a year\nWood kiln\nSpeaker notes:\nSay it slowly");
  });
});
