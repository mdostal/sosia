// Made-up presentations and made-up answers from web pages, for the tests.
import zlib from "node:zlib";

import type { PageRequest } from "../../material/page.ts";

/** A page request answered here: nothing goes over the network. */
export function answers(make: (url: string) => Promise<Response>): PageRequest {
  return async (url) => {
    const response = await make(url.href);
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: (response.body ?? []) as AsyncIterable<Uint8Array>,
      close: () => void response.body?.cancel().catch(() => {}),
    };
  };
}

export interface PptxSlide { lines: string[]; notes?: string[]; externalRel?: string; hidden?: boolean; shapes?: string; noteShapes?: string; chart?: string; /** What stands on the slide for the chart; a plain visible frame when left out. */ chartFrame?: string }
/** The frame that shows a slide's chart. */
export const chartFrame = (mark = ""): string => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="7" name="chart"${mark}/></p:nvGraphicFramePr><a:graphic><a:graphicData><c:chart r:id="rId5"/></a:graphicData></a:graphic></p:graphicFrame>`;
export interface OdpSlide { lines: string[]; notes?: string[]; externalHref?: string; mark?: string; xml?: string }

/** Builds a minimal valid ZIP archive in memory (stored or deflated). */
export function makeZip(entries: Array<{ name: string; data: Buffer | string; deflate?: boolean; fakeSize?: number }>): Buffer {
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

export function makePptx(slides: PptxSlide[], extra: Array<{ name: string; data: Buffer | string; deflate?: boolean }> = []): Buffer {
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
        <p:sld${slide.hidden ? ` show="0"` : ""} xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
          <p:cSld><p:spTree><p:sp><p:txBody>${slide.lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp>${slide.shapes ?? ""}${slide.chart ? (slide.chartFrame ?? chartFrame()) : ""}</p:spTree></p:cSld>
        </p:sld>`,
    });
    const rels: string[] = [];
    if (slide.notes?.length) {
      rels.push(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${n}.xml"/>`);
      entries.push({
        name: `ppt/notesSlides/notesSlide${n}.xml`,
        data: `<?xml version="1.0" encoding="UTF-8"?>
          <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
            <p:cSld><p:spTree><p:sp><p:txBody>${slide.notes.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp>${slide.noteShapes ?? ""}</p:spTree></p:cSld>
          </p:notes>`,
      });
    }
    if (slide.externalRel) {
      rels.push(`<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${slide.externalRel}" TargetMode="External"/>`);
    }
    if (slide.chart) {
      rels.push(`<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${n}.xml"/>`);
      entries.push({ name: `ppt/charts/chart${n}.xml`, data: slide.chart });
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

export function makeOdp(slides: OdpSlide[], extra: Array<{ name: string; data: Buffer | string; deflate?: boolean }> = [], automaticStyles = ""): Buffer {
  const pages = slides
    .map((slide, i) => {
      const body = slide.lines.map((l) => `<text:p>${l}</text:p>`).join("");
      const ext = slide.externalHref ? `<draw:image xlink:href="${slide.externalHref}"/>` : "";
      const notes = slide.notes?.length ? `<presentation:notes><draw:frame><draw:text-box>${slide.notes.map((l) => `<text:p>${l}</text:p>`).join("")}</draw:text-box></draw:frame></presentation:notes>` : "";
      return `<draw:page draw:name="page${i + 1}"${slide.mark ? ` ${slide.mark}` : ""}><draw:frame><draw:text-box>${body}</draw:text-box></draw:frame>${ext}${slide.xml ?? ""}${notes}</draw:page>`;
    })
    .join("");
  const content = `<?xml version="1.0" encoding="UTF-8"?>
    <office:document-content
      xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
      xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"
      xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0"
      xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
      xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
      xmlns:script="urn:oasis:names:tc:opendocument:xmlns:script:1.0"
      xmlns:xlink="http://www.w3.org/1999/xlink">
      <office:automatic-styles>${automaticStyles}</office:automatic-styles>
      <office:body><office:presentation>${pages}</office:presentation></office:body>
    </office:document-content>`;
  return makeZip([{ name: "content.xml", data: content }, ...extra]);
}
