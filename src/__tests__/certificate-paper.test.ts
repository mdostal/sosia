// Every person, firm and certificate here is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { answerQuestion, conflictsOf, takeBackAnswer } from "../card-questions.ts";
import { answerCard, careerCards } from "../career-cards.ts";
import {
  certificateKey,
  isPaperOf,
  paperOf,
  sameCertificate,
  versionIn,
  versionsApart,
  type CertificateIdentity,
} from "../certificates.ts";
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, listCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { openTwin, setMeta } from "../home.ts";
import { checkPapers, holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addText, listSuggestions, suggest, suggestFromLines, write, type Change } from "../record.ts";

const OWNER = "Marlo Quill";
const OTHER = "Wren Sable";
const GIVER = "Tidewell Institute";
const NOW = "2026-07-01T10:00:00.000Z";

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "cert-paper-"));
  makeDemo({ home, mode: "own" });
  write(home, (db) => {
    setMeta(db, "owner_names", JSON.stringify([OWNER]));
  });
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function read<T>(fn: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function addCertNode(
  cert: CertificateIdentity,
  opts: { confirmed?: boolean; evidence?: Array<{ source: string; sourceKind?: "document" | "linkedin" | "owner"; passage?: string }> } = {},
): number {
  return write(home, (db) => {
    const node = upsertCareerNode(
      {
        kind: "certification",
        name: cert.name,
        identityKey: certificateKey(cert),
        ...(cert.from ? { validFrom: cert.from } : {}),
        ...(cert.to ? { validTo: cert.to } : {}),
        attributes: {
          ...(cert.issuer ? { issuer: cert.issuer } : {}),
          ...(cert.credentialId ? { credentialId: cert.credentialId } : {}),
        },
        ...(opts.confirmed ? { confirmationState: "owner_confirmed" } : {}),
      },
      { db, now: NOW },
    );
    for (const ev of opts.evidence ?? []) {
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: ev.sourceKind ?? "document", source: ev.source, passage: ev.passage ?? cert.name },
        { db, now: NOW },
      );
    }
    return node.id;
  });
}

// ---------------------------------------------------------------------------
// Table 1: which document is the paper
// ---------------------------------------------------------------------------

describe("which document is the paper (isPaperOf)", () => {
  const harbour: CertificateIdentity = { name: "Harbour safety", issuer: GIVER };

  const cases: Array<{
    label: string;
    doc: { text: string; readAsCertificate: boolean };
    cert: CertificateIdentity;
    owners: readonly string[];
    expected: boolean;
  }> = [
    {
      label: "uploaded certificate naming owner, giver and this certificate",
      doc: {
        text: "Tidewell Institute\nCertificate of Completion\nAwarded to Marlo Quill\nHarbour safety\nIssued 2024",
        readAsCertificate: false,
      },
      cert: harbour,
      owners: [OWNER],
      expected: true,
    },
    {
      label: "document marked readAsCertificate by certificate reader (even sparse text)",
      doc: { text: "", readAsCertificate: true },
      cert: harbour,
      owners: [OWNER],
      expected: true,
    },
    {
      label: "document marked readAsCertificate naming owner",
      doc: { text: "Awarded to Marlo Quill\nHarbour safety\nTidewell Institute", readAsCertificate: true },
      cert: harbour,
      owners: [OWNER],
      expected: true,
    },
    {
      label: "document marked readAsCertificate but explicitly awarded to another person",
      doc: { text: "Certificate of Completion\nAwarded to Wren Sable\nHarbour safety\nTidewell Institute", readAsCertificate: true },
      cert: harbour,
      owners: [OWNER],
      expected: false,
    },
    {
      label: "owner name with diacritics and different case folds as recordings.ts does",
      doc: {
        text: "TIDEWELL INSTITUTE\nThis certifies that Márlo QUILL completed Harbour-Safety.",
        readAsCertificate: false,
      },
      cert: harbour,
      owners: [OWNER],
      expected: true,
    },
    {
      label: "single certificate with bullet list of course modules covered",
      doc: {
        text: "Tidewell Institute\nCertificate of Completion\nAwarded to Marlo Quill\nHarbour safety\nModules covered:\n- Mooring lines\n- Radio procedure",
        readAsCertificate: false,
      },
      cert: harbour,
      owners: [OWNER],
      expected: true,
    },
    {
      label: "resume listing Harbour safety, Tidewell Institute and First aid under Certifications",
      doc: {
        text: "Marlo Quill\nResume\nCertifications\n- Harbour safety, Tidewell Institute\n- First aid",
        readAsCertificate: false,
      },
      cert: harbour,
      owners: [OWNER],
      expected: false,
    },
    {
      label: "resume with Experience and Education sections mentioning Harbour safety and First aid",
      doc: {
        text: "Marlo Quill\nExperience\nDeckhand, North Pier (2019-2023)\nEducation\nMaritime College\nHarbour safety, Tidewell Institute\nFirst aid",
        readAsCertificate: false,
      },
      cert: harbour,
      owners: [OWNER],
      expected: false,
    },
    {
      label: "bulleted list of two certificates without headings",
      doc: {
        text: "Marlo Quill\n- Harbour safety, Tidewell Institute\n- First aid, Red Beacon",
        readAsCertificate: false,
      },
      cert: harbour,
      owners: [OWNER],
      expected: false,
    },
    {
      label: "document explicitly naming a second certificate",
      doc: {
        text: "Marlo Quill\nTidewell Institute\nHarbour safety Certificate\nFirst aid Certificate",
        readAsCertificate: false,
      },
      cert: harbour,
      owners: [OWNER],
      expected: false,
    },
    {
      label: "LinkedIn export mentioning Harbour safety",
      doc: {
        text: "LinkedIn export: Certifications\nMarlo Quill\nHarbour safety — Tidewell Institute",
        readAsCertificate: false,
      },
      cert: harbour,
      owners: [OWNER],
      expected: false,
    },
    {
      label: "certificate made out to another made-up person",
      doc: {
        text: "Tidewell Institute\nCertificate of Completion\nAwarded to Wren Sable\nHarbour safety",
        readAsCertificate: false,
      },
      cert: harbour,
      owners: [OWNER],
      expected: false,
    },
    {
      label: "certificate awarded to another person even if owner signed it",
      doc: {
        text: "Tidewell Institute\nAwarded to Wren Sable\nHarbour safety\nSigned by Marlo Quill",
        readAsCertificate: false,
      },
      cert: harbour,
      owners: [OWNER],
      expected: false,
    },
    {
      label: "missing giver in document text",
      doc: { text: "Awarded to Marlo Quill\nHarbour safety", readAsCertificate: false },
      cert: harbour,
      owners: [OWNER],
      expected: false,
    },
    {
      label: "missing issuer on certificate identity",
      doc: { text: "Awarded to Marlo Quill\nHarbour safety\nTidewell Institute", readAsCertificate: false },
      cert: { name: "Harbour safety" },
      owners: [OWNER],
      expected: false,
    },
    {
      label: "no owners configured",
      doc: { text: "Awarded to Marlo Quill\nHarbour safety\nTidewell Institute", readAsCertificate: false },
      cert: harbour,
      owners: [],
      expected: false,
    },
    {
      label: "document naming a different certificate",
      doc: { text: "Awarded to Marlo Quill\nFirst aid\nTidewell Institute", readAsCertificate: false },
      cert: harbour,
      owners: [OWNER],
      expected: false,
    },
  ];

  it.each(cases)("$label -> $expected", ({ doc, cert, owners, expected }) => {
    expect(isPaperOf(doc, cert, owners)).toBe(expected);
  });
});

describe("paperOf in a twin", () => {
  it("returns the document link for an uploaded harbour-safety.pdf naming owner, giver and certificate", () => {
    const doc = addText(home, {
      name: "harbour-safety.pdf",
      text: "Tidewell Institute\nCertificate of Completion\nAwarded to Marlo Quill\nHarbour safety\nCredential ID: TI-204",
    });
    const factId = addCertNode(
      { name: "Harbour safety", issuer: GIVER, credentialId: "TI-204" },
      { confirmed: true, evidence: [{ source: `sosia:document/${doc.id}#line=4`, passage: "Harbour safety" }] },
    );

    expect(read((db) => paperOf(db, factId))).toBe(`sosia:document/${doc.id}`);
  });

  it("returns null for a resume that lists Harbour safety, Tidewell Institute and First aid", () => {
    const doc = addText(home, {
      name: "marlo-resume.pdf",
      text: "Marlo Quill\nHarbour safety, Tidewell Institute\nFirst aid",
    });
    const harbourId = addCertNode(
      { name: "Harbour safety", issuer: GIVER },
      { confirmed: true, evidence: [{ source: `sosia:document/${doc.id}#line=2`, passage: "Harbour safety, Tidewell Institute" }] },
    );
    addCertNode(
      { name: "First aid" },
      { confirmed: true, evidence: [{ source: `sosia:document/${doc.id}#line=3`, passage: "First aid" }] },
    );

    expect(read((db) => paperOf(db, harbourId))).toBeNull();
  });

  it("returns null for a certificate made out to another made-up person", () => {
    const doc = addText(home, {
      name: "wren-harbour-safety.pdf",
      text: `Tidewell Institute\nAwarded to ${OTHER}\nHarbour safety`,
    });
    const factId = addCertNode(
      { name: "Harbour safety", issuer: GIVER },
      { confirmed: true, evidence: [{ source: `sosia:document/${doc.id}`, passage: "Harbour safety" }] },
    );

    expect(read((db) => paperOf(db, factId))).toBeNull();
  });

  it("returns 'held' when the paper is held by the owner, without leaking name or link, and returns the link when released", () => {
    const doc = addText(home, {
      name: "harbour-safety.pdf",
      text: "Tidewell Institute\nAwarded to Marlo Quill\nHarbour safety",
    });
    const factId = addCertNode(
      { name: "Harbour safety", issuer: GIVER },
      { confirmed: true, evidence: [{ source: `sosia:document/${doc.id}`, passage: "Harbour safety" }] },
    );

    holdPaper(home, doc.id);
    const heldResult = read((db) => paperOf(db, factId));
    expect(heldResult).toBe("held");
    expect(heldResult).not.toContain("harbour-safety.pdf");
    expect(heldResult).not.toContain(`sosia:document/${doc.id}`);

    releasePaper(home, doc.id);
    expect(read((db) => paperOf(db, factId))).toBe(`sosia:document/${doc.id}`);
  });

  it("returns 'held' when the paper is held by words, and null when only a held resume backs the certificate", () => {
    const certDoc = addText(home, {
      name: "harbour-safety-private.pdf",
      text: "Tidewell Institute\nAwarded to Marlo Quill\nHarbour safety\nStrictly confidential",
    });
    const resumeDoc = addText(home, {
      name: "resume-private.pdf",
      text: "Marlo Quill\nResume\nHarbour safety, Tidewell Institute\nFirst aid\nStrictly confidential",
    });
    checkPapers(home, { now: NOW });

    const withHeldPaper = addCertNode(
      { name: "Harbour safety", issuer: GIVER, credentialId: "TI-1" },
      {
        confirmed: true,
        evidence: [
          { source: `sosia:document/${resumeDoc.id}`, passage: "Harbour safety, Tidewell Institute" },
          { source: `sosia:document/${certDoc.id}`, passage: "Harbour safety" },
        ],
      },
    );
    const onlyHeldResume = addCertNode(
      { name: "Harbour safety", issuer: GIVER, credentialId: "TI-2" },
      { confirmed: true, evidence: [{ source: `sosia:document/${resumeDoc.id}`, passage: "Harbour safety, Tidewell Institute" }] },
    );

    expect(read((db) => paperOf(db, withHeldPaper))).toBe("held");
    expect(read((db) => paperOf(db, onlyHeldResume))).toBeNull();
  });

  it("returns the free paper link when both a free paper and a held paper back the same certificate", () => {
    const freeDoc = addText(home, {
      name: "harbour-safety-free.pdf",
      text: "Tidewell Institute\nAwarded to Marlo Quill\nHarbour safety",
    });
    const heldDoc = addText(home, {
      name: "harbour-safety-copy.pdf",
      text: "Tidewell Institute\nAwarded to Marlo Quill\nHarbour safety\nIssued 2024",
    });
    holdPaper(home, heldDoc.id);
    const factId = addCertNode(
      { name: "Harbour safety", issuer: GIVER, credentialId: "TI-FREE" },
      {
        confirmed: true,
        evidence: [
          { source: `sosia:document/${heldDoc.id}`, passage: "Harbour safety" },
          { source: `sosia:document/${freeDoc.id}`, passage: "Harbour safety" },
        ],
      },
    );

    expect(read((db) => paperOf(db, factId))).toBe(`sosia:document/${freeDoc.id}`);
  });

  it("returns null for owner-typed, non-certification, missing, or withdrawn facts", () => {
    const typedId = addCertNode(
      { name: "Harbour safety", issuer: GIVER },
      { confirmed: true, evidence: [{ source: "owner", sourceKind: "owner", passage: "Typed by owner" }] },
    );
    const roleId = write(home, (db) => upsertCareerNode({ kind: "role", name: "Deckhand", confirmationState: "owner_confirmed" }, { db, now: NOW }).id);
    const withdrawnId = addCertNode({ name: "Harbour safety", issuer: GIVER, credentialId: "TI-9" });
    write(home, (db) => {
      db.prepare("UPDATE career_nodes SET invalidated_at = ? WHERE id = ?").run(NOW, withdrawnId);
    });

    expect(read((db) => paperOf(db, typedId))).toBeNull();
    expect(read((db) => paperOf(db, roleId))).toBeNull();
    expect(read((db) => paperOf(db, withdrawnId))).toBeNull();
    expect(read((db) => paperOf(db, 999999))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Table 2: versionIn, versionsApart, and one, two or a question
// ---------------------------------------------------------------------------

describe("versionIn", () => {
  it.each<[string, string | null]>([
    ["Harbour safety 5", "5"],
    ["Harbour safety 4", "4"],
    ["Harbour safety v5", "5"],
    ["Harbour safety v.5", "5"],
    ["Harbour safety ver 4.2", "4.2"],
    ["Harbour safety version 3", "3"],
    ["Harbour safety (v5)", "5"],
    ["Harbour safety - v5", "5"],
    ["Harbour safety 4.1", "4.1"],
    ["Kiln Safety Certificate v2", "2"],
    ["Harbour safety 5 Certificate", "5"],
    ["Harbour safety", null],
    ["Rigging Level 2", null],
    ["Rigging lvl 3", null],
    ["Safety course 2014", null],
    ["Harbour safety 1999", null],
    ["Harbour safety 2019", null],
    ["Harbour safety 2025", null],
    ["Rigging I", null],
    ["Rigging II", null],
    ["Rigging III", null],
    ["Rigging IV", null],
    ["Rigging V", null],
    ["Rigging VI", null],
    ["Rigging X", null],
    ["AZ-104", null],
    ["AZ-900", null],
    ["DP-90", null],
    ["SAA-C03", null],
    ["CS101", null],
    ["CS 101", null],
    ["CS 10", null],
    ["ISO 9001", null],
    ["ISO/IEC 27001", null],
    ["OSHA 10", null],
    ["OSHA 30", null],
    ["SOC 2", null],
    ["Kiln Safety Certificate exam 42", null],
    ["German B2", null],
    ["Harbour safety 05", null],
    ["Harbour safety part 2", null],
    ["Harbour safety module 3", null],
    ["Harbour safety tier 2", null],
    ["Harbour safety grade 4", null],
    ["Harbour safety class 1", null],
    ["Harbour safety stage 3", null],
    ["Harbour safety #5", null],
    ["Harbour safety: 5", null],
    ["Harbour safety - 5", null],
    ["Harbour safety Certificate 4", null],
    ["5", null],
    ["v5", null],
  ])("versionIn(%j) -> %j", (name, expected) => {
    expect(versionIn(name)).toBe(expected);
  });
});

describe("versionsApart", () => {
  it.each<[string, string, boolean]>([
    ["Harbour safety 4", "Harbour safety 5", true],
    ["Harbour-Safety 4", "HARBOUR SAFETY 5", true],
    ["Harbour safety v4", "Harbour safety v5", true],
    ["Harbour safety v4", "Harbour safety 5", true],
    ["Harbour safety version 4.1", "Harbour safety version 4.2", true],
    ["Kiln Safety Certificate v1", "Kiln Safety Certificate v2", true],
    ["Harbour safety 4", "Harbour safety 4", false],
    ["Harbour safety v4", "Harbour safety 4", false],
    ["Harbour safety", "Harbour safety 5", false],
    ["Rigging Level 2", "Rigging Level 3", false],
    ["Safety course 2014", "Safety course 2019", false],
    ["Rigging II", "Rigging III", false],
    ["AZ-104", "AZ-204", false],
    ["OSHA 10", "OSHA 30", false],
    ["SOC 1", "SOC 2", false],
    ["Kiln Safety Certificate exam 42", "Kiln Safety Certificate exam 43", false],
    ["Kiln Safety Certificate", "Kiln Safety Certificate v2", false],
    ["Harbour safety 4", "Dock safety 5", false],
  ])("versionsApart(%j, %j) -> %j", (a, b, expected) => {
    expect(versionsApart(a, b)).toBe(expected);
    expect(versionsApart(b, a)).toBe(expected);
  });
});

describe("one, two, or a question on cards", () => {
  const suggestCert = (source: string, cert: CertificateIdentity) =>
    suggest(home, {
      source,
      passage: `${cert.name} (${cert.issuer ?? ""})`,
      change: { do: "fact", kind: "certification", ...cert } as Change,
    });

  const certLines = () =>
    read((db) =>
      careerCards(db, { limit: 50 }).cards.flatMap((card) =>
        card.lines.filter((line) => line.kind === "certification").map((line) => ({ card, line })),
      ),
    );

  const tableCases: Array<{
    label: string;
    first: CertificateIdentity;
    second: CertificateIdentity;
    expectedLines: number;
    expectedVersionQuestion: boolean;
  }> = [
    {
      label: "same number TI-204 with different case and sign -> one certificate, no question",
      first: { name: "Harbour-Safety", issuer: GIVER, credentialId: "TI-204" },
      second: { name: "HARBOUR SAFETY", issuer: GIVER, credentialId: "TI-204" },
      expectedLines: 1,
      expectedVersionQuestion: false,
    },
    {
      label: "different numbers TI-204 and TI-377 -> two certificates, no question",
      first: { name: "Harbour safety", issuer: GIVER, credentialId: "TI-204" },
      second: { name: "Harbour safety", issuer: GIVER, credentialId: "TI-377" },
      expectedLines: 2,
      expectedVersionQuestion: false,
    },
    {
      label: "different dates 2014 and 2019 with no number -> two certificates, no question",
      first: { name: "Harbour safety", issuer: GIVER, from: "2014" },
      second: { name: "Harbour safety", issuer: GIVER, from: "2019" },
      expectedLines: 2,
      expectedVersionQuestion: false,
    },
    {
      label: "Harbour safety 4 and Harbour safety 5 with no number and no date -> one line with version question",
      first: { name: "Harbour safety 4", issuer: GIVER },
      second: { name: "Harbour safety 5", issuer: GIVER },
      expectedLines: 1,
      expectedVersionQuestion: true,
    },
    {
      label: "Harbour safety 4 and Harbour safety 5 with differing numbers -> two lines, no question",
      first: { name: "Harbour safety 4", issuer: GIVER, credentialId: "TI-204" },
      second: { name: "Harbour safety 5", issuer: GIVER, credentialId: "TI-377" },
      expectedLines: 2,
      expectedVersionQuestion: false,
    },
    {
      label: "Harbour safety 4 and Harbour safety 5 with differing dates -> two lines, no question",
      first: { name: "Harbour safety 4", issuer: GIVER, from: "2014" },
      second: { name: "Harbour safety 5", issuer: GIVER, from: "2019" },
      expectedLines: 2,
      expectedVersionQuestion: false,
    },
    {
      label: "Rigging Level 2 and Rigging Level 3 -> two certificates, no question",
      first: { name: "Rigging Level 2", issuer: GIVER },
      second: { name: "Rigging Level 3", issuer: GIVER },
      expectedLines: 2,
      expectedVersionQuestion: false,
    },
    {
      label: "Safety course 2014 and Safety course 2019 -> two certificates, no question",
      first: { name: "Safety course 2014", issuer: GIVER },
      second: { name: "Safety course 2019", issuer: GIVER },
      expectedLines: 2,
      expectedVersionQuestion: false,
    },
    {
      label: "Rigging II and Rigging III -> two certificates, no question",
      first: { name: "Rigging II", issuer: GIVER },
      second: { name: "Rigging III", issuer: GIVER },
      expectedLines: 2,
      expectedVersionQuestion: false,
    },
    {
      label: "AZ-104 and AZ-204 -> two certificates, no question",
      first: { name: "AZ-104", issuer: GIVER },
      second: { name: "AZ-204", issuer: GIVER },
      expectedLines: 2,
      expectedVersionQuestion: false,
    },
  ];

  it.each(tableCases)("$label", ({ first, second, expectedLines, expectedVersionQuestion }) => {
    const doc1 = addText(home, { name: "source-1.txt", text: `${first.name} at ${GIVER}` });
    const doc2 = addText(home, { name: "source-2.txt", text: `${second.name} at ${GIVER}` });
    suggestFromLines(home, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", ...first } as Change });
    suggestFromLines(home, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", ...second } as Change });

    const lines = certLines();
    expect(lines).toHaveLength(expectedLines);
    const versionQs = lines.flatMap(({ line }) => read((db) => conflictsOf(db, line)).filter((q) => q.kind === "version"));
    if (expectedVersionQuestion) {
      expect(versionQs).toHaveLength(1);
      expect(lines[0]!.line.ticked).toBe(false);
    } else {
      expect(versionQs).toHaveLength(0);
    }
  });

  it("choosing 5 on a waiting Harbour safety 4 / 5 line names the certificate 'Harbour safety 5'", () => {
    const doc1 = addText(home, { name: "paper-a.txt", text: "Harbour safety 4 from Tidewell Institute" });
    const doc2 = addText(home, { name: "paper-b.txt", text: "Harbour safety 5 from Tidewell Institute" });
    suggestFromLines(home, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER } });
    suggestFromLines(home, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });

    // Waiting suggestions themselves remain separate (sameCertificate only joins versions on a card).
    expect(read((db) => listSuggestions(db, "waiting"))).toHaveLength(2);
    expect(sameCertificate({ name: "Harbour safety 4", issuer: GIVER }, { name: "Harbour safety 5", issuer: GIVER })).toBe(false);
    expect(sameCertificate({ name: "Harbour safety 4", issuer: GIVER }, { name: "Harbour safety 5", issuer: GIVER }, { versions: true })).toBe(true);

    const before = certLines();
    expect(before).toHaveLength(1);
    const q = read((db) => conflictsOf(db, before[0]!.line)).find((one) => one.kind === "version")!;
    expect(q).toBeDefined();
    const five = q.choices.find((c) => c.label === "Harbour safety 5")!;
    expect(five).toBeDefined();

    answerQuestion(home, { print: before[0]!.line.key, question: q.question, choice: five.choice }, { now: NOW });

    const afterQ = certLines();
    expect(afterQ).toHaveLength(1);
    expect(afterQ[0]!.line.name).toBe("Harbour safety 5");
    expect(afterQ[0]!.line.question).toBeUndefined();
    expect(afterQ[0]!.line.ticked).toBe(true);

    const res = answerCard(home, { lines: [{ key: afterQ[0]!.line.key, yes: true }] }, { now: NOW });
    expect(res.lines[0]?.state).toBe("saved");

    const certs = read((db) => listCareerNodes({ kind: "certification" }, { db }));
    expect(certs).toHaveLength(1);
    expect(certs[0]?.name).toBe("Harbour safety 5");
  });

  it("never renames a confirmed certificate on file until the owner answers the version question, and renames it on choosing 5", () => {
    const doc1 = addText(home, { name: "older.txt", text: "Harbour safety 4 from Tidewell Institute" });
    const doc2 = addText(home, { name: "newer.txt", text: "Harbour safety 5 from Tidewell Institute" });
    suggestFromLines(home, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER } });
    const s4 = read((db) => listSuggestions(db, "waiting"))[0]!.id;
    accept(home, [s4]);

    suggestFromLines(home, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });

    // Confirmed fact on file stays "Harbour safety 4" before any answer.
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))[0]?.name).toBe("Harbour safety 4");

    const lines = certLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]!.line.fact?.name).toBe("Harbour safety 4");
    const q = read((db) => conflictsOf(db, lines[0]!.line)).find((one) => one.kind === "version")!;
    expect(q).toBeDefined();
    const five = q.choices.find((c) => c.label === "Harbour safety 5")!;

    const answered = answerQuestion(home, { print: lines[0]!.line.key, question: q.question, choice: five.choice }, { now: NOW });
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))[0]?.name).toBe("Harbour safety 5");

    takeBackAnswer(home, answered.print, q.question, { now: NOW });
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))[0]?.name).toBe("Harbour safety 4");
  });

  it("keeps an undated version separate when two dated slots of another version make a join ambiguous", () => {
    const d1 = addText(home, { name: "amb-1.txt", text: "Harbour safety 4 (2014) at Tidewell Institute" });
    const d2 = addText(home, { name: "amb-2.txt", text: "Harbour safety 4 (2019) at Tidewell Institute" });
    const d3 = addText(home, { name: "amb-3.txt", text: "Harbour safety 5 at Tidewell Institute" });
    suggestFromLines(home, { document: d3.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });
    suggestFromLines(home, { document: d1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER, from: "2014" } });
    suggestFromLines(home, { document: d2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER, from: "2019" } });

    const lines = certLines();
    expect(lines).toHaveLength(3);
    const versionQs = lines.flatMap(({ line }) => read((db) => conflictsOf(db, line)).filter((q) => q.kind === "version"));
    expect(versionQs).toHaveLength(0);
  });

  it("places a waiting tie to Harbour safety 5 under the merged Harbour safety 4 / 5 line without synthesizing a duplicate", () => {
    const doc1 = addText(home, { name: "tie-a.txt", text: "Harbour safety 4 from Tidewell Institute" });
    const doc2 = addText(home, { name: "tie-b.txt", text: "Harbour safety 5 from Tidewell Institute; Knot tying" });
    suggestFromLines(home, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER } });
    suggestFromLines(home, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });
    suggestFromLines(home, {
      document: doc2.id,
      from: 1,
      change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 5", issuer: GIVER } },
    });

    const cards = read((db) => careerCards(db, { limit: 50 }).cards);
    const giverCard = cards.find((c) => c.of === "giver" && c.employer === GIVER)!;
    expect(giverCard).toBeDefined();
    const certOnly = giverCard.lines.filter((l) => l.kind === "certification");
    const tieOnly = giverCard.lines.filter((l) => l.kind === "tie");
    expect(certOnly).toHaveLength(1);
    expect(tieOnly).toHaveLength(1);
    expect(tieOnly[0]!.under).toBe(certOnly[0]!.key);
  });

  it("keeps waiting suggestions separate when suggest() receives two versions", () => {
    suggestCert("https://example.invalid/v4", { name: "Harbour safety 4", issuer: GIVER });
    suggestCert("https://example.invalid/v5", { name: "Harbour safety 5", issuer: GIVER });
    expect(read((db) => listSuggestions(db, "waiting"))).toHaveLength(2);
  });
});
