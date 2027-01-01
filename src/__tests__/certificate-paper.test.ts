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
  certificateSkills,
  isPaperOf,
  paperOf,
  sameCertificate,
  versionIn,
  versionsApart,
  type CertificateIdentity,
} from "../certificates.ts";
import { makeDemo } from "../demo.ts";
import { forget } from "../forget.ts";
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

  it("saves waiting v4 + v5 + tie -> v5 cleanly when owner picks v4 (bundled and across reload)", () => {
    const setupTwin = (targetHome: string) => {
      const doc1 = addText(targetHome, { name: "tie-c1-a.txt", text: "Harbour safety 4 from Tidewell Institute" });
      const doc2 = addText(targetHome, { name: "tie-c1-b.txt", text: "Harbour safety 5 from Tidewell Institute; Knot tying" });
      suggestFromLines(targetHome, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER } });
      suggestFromLines(targetHome, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });
      suggestFromLines(targetHome, {
        document: doc2.id,
        from: 1,
        change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 5", issuer: GIVER } },
      });
    };

    const openCards = (targetHome: string) => {
      const db = openTwin(targetHome);
      try {
        return careerCards(db, { limit: 50 }).cards;
      } finally {
        db.close();
      }
    };

    // Part A: bundled save in one answerCard call.
    setupTwin(home);
    const before = openCards(home).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certBefore = before.lines.find((l) => l.kind === "certification")!;
    const q = read((db) => conflictsOf(db, certBefore)).find((one) => one.kind === "version")!;
    const four = q.choices.find((c) => c.label === "Harbour safety 4")!;
    answerQuestion(home, { print: certBefore.key, question: q.question, choice: four.choice }, { now: NOW });

    const afterQ = openCards(home).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certLine = afterQ.lines.find((l) => l.kind === "certification")!;
    const tieLine = afterQ.lines.find((l) => l.kind === "tie")!;
    expect(certLine.name).toBe("Harbour safety 4");
    expect(tieLine.under).toBe(certLine.key);
    expect(tieLine.needs).toEqual([certLine.key]);

    const res = answerCard(home, {
      lines: [
        { key: certLine.key, yes: true },
        { key: tieLine.key, yes: true },
      ],
    }, { now: NOW });
    expect(res.lines.map((l) => l.state)).toEqual(["saved", "saved"]);

    const certs = read((db) => listCareerNodes({ kind: "certification" }, { db }));
    expect(certs).toHaveLength(1);
    expect(certs[0]!.name).toBe("Harbour safety 4");
    expect(read((db) => certificateSkills(db, certs[0]!.id))).toEqual(["Knot tying"]);
    expect(openCards(home).filter((c) => c.of === "giver")).toEqual([]);
    expect(read((db) => listSuggestions(db, "waiting"))).toEqual([]);

    // Part B: save cert first, reload card, then save waiting tie -> v5 onto confirmed v4 without synthesizing duplicate.
    const home2 = fs.mkdtempSync(path.join(os.tmpdir(), "cert-paper-c1b-"));
    try {
      makeDemo({ home: home2, mode: "own" });
      write(home2, (db) => setMeta(db, "owner_names", JSON.stringify([OWNER])));
      setupTwin(home2);
      const c2Before = openCards(home2).find((c) => c.of === "giver" && c.employer === GIVER)!;
      const cert2Before = c2Before.lines.find((l) => l.kind === "certification")!;
      const db2 = openTwin(home2);
      const q2 = (() => { try { return conflictsOf(db2, cert2Before).find((one) => one.kind === "version")!; } finally { db2.close(); } })();
      answerQuestion(home2, { print: cert2Before.key, question: q2.question, choice: q2.choices.find((c) => c.label === "Harbour safety 4")!.choice }, { now: NOW });

      const c2AfterQ = openCards(home2).find((c) => c.of === "giver" && c.employer === GIVER)!;
      const cert2 = c2AfterQ.lines.find((l) => l.kind === "certification")!;
      expect(answerCard(home2, { lines: [{ key: cert2.key, yes: true }] }, { now: NOW }).lines[0]!.state).toBe("saved");

      const c2Reload = openCards(home2).find((c) => c.of === "giver" && c.employer === GIVER)!;
      const cert2Reload = c2Reload.lines.filter((l) => l.kind === "certification");
      const tie2Reload = c2Reload.lines.filter((l) => l.kind === "tie");
      expect(cert2Reload).toHaveLength(1);
      expect(cert2Reload[0]!.fact?.confirmed).toBe(true);
      expect(cert2Reload[0]!.name).toBe("Harbour safety 4");
      expect(tie2Reload).toHaveLength(1);
      expect(tie2Reload[0]!.under).toBe(cert2Reload[0]!.key);
      expect(tie2Reload[0]!.needs).toBeUndefined();

      expect(answerCard(home2, { lines: [{ key: tie2Reload[0]!.key, yes: true }] }, { now: NOW }).lines[0]!.state).toBe("saved");
      expect(openCards(home2).filter((c) => c.of === "giver")).toEqual([]);
      const db2End = openTwin(home2);
      try {
        expect(listSuggestions(db2End, "waiting")).toEqual([]);
        const certs2 = listCareerNodes({ kind: "certification" }, { db: db2End });
        expect(certs2).toHaveLength(1);
        expect(certs2[0]!.name).toBe("Harbour safety 4");
        expect(certificateSkills(db2End, certs2[0]!.id)).toEqual(["Knot tying"]);
      } finally {
        db2End.close();
      }
    } finally {
      fs.rmSync(home2, { recursive: true, force: true });
    }
  });

  it("saves waiting v4 + v5 + ties to both v4 and v5 for the same skill under either version choice", () => {
    for (const pickLabel of ["Harbour safety 4", "Harbour safety 5"] as const) {
      const twinHome = fs.mkdtempSync(path.join(os.tmpdir(), "cert-paper-c2-"));
      try {
        makeDemo({ home: twinHome, mode: "own" });
        write(twinHome, (db) => setMeta(db, "owner_names", JSON.stringify([OWNER])));
        const doc1 = addText(twinHome, { name: "both-a.txt", text: "Harbour safety 4 from Tidewell Institute; Knot tying" });
        const doc2 = addText(twinHome, { name: "both-b.txt", text: "Harbour safety 5 from Tidewell Institute; Knot tying" });
        suggestFromLines(twinHome, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER } });
        suggestFromLines(twinHome, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });
        suggestFromLines(twinHome, {
          document: doc1.id,
          from: 1,
          change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 4", issuer: GIVER } },
        });
        suggestFromLines(twinHome, {
          document: doc2.id,
          from: 1,
          change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 5", issuer: GIVER } },
        });

        const readTwin = <T>(fn: (db: DatabaseSync) => T): T => {
          const db = openTwin(twinHome);
          try {
            return fn(db);
          } finally {
            db.close();
          }
        };

        const beforeCard = readTwin((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
        const certBefore = beforeCard.lines.find((l) => l.kind === "certification")!;
        const q = readTwin((db) => conflictsOf(db, certBefore)).find((one) => one.kind === "version")!;
        const picked = q.choices.find((c) => c.label === pickLabel)!;
        answerQuestion(twinHome, { print: certBefore.key, question: q.question, choice: picked.choice }, { now: NOW });

        const afterQ = readTwin((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
        const certLine = afterQ.lines.find((l) => l.kind === "certification")!;
        const tieLines = afterQ.lines.filter((l) => l.kind === "tie");
        expect(certLine.name).toBe(pickLabel);
        expect(tieLines).toHaveLength(1);
        expect(tieLines[0]!.under).toBe(certLine.key);

        const res = answerCard(twinHome, {
          lines: [
            { key: certLine.key, yes: true },
            { key: tieLines[0]!.key, yes: true },
          ],
        }, { now: NOW });
        expect(res.lines.map((l) => l.state)).toEqual(["saved", "saved"]);
        expect(readTwin((db) => careerCards(db, { limit: 50 }).cards).filter((c) => c.of === "giver")).toEqual([]);
        expect(readTwin((db) => listSuggestions(db, "waiting"))).toEqual([]);

        const certs = readTwin((db) => listCareerNodes({ kind: "certification" }, { db }));
        expect(certs).toHaveLength(1);
        expect(certs[0]!.name).toBe(pickLabel);
        expect(readTwin((db) => certificateSkills(db, certs[0]!.id))).toEqual(["Knot tying"]);
      } finally {
        fs.rmSync(twinHome, { recursive: true, force: true });
      }
    }
  });

  it("saves confirmed v4 + waiting v5 + tie -> v5 cleanly when owner keeps v4 (one call and across reload)", () => {
    const setupCase3 = (targetHome: string) => {
      const doc1 = addText(targetHome, { name: "c3-v4.txt", text: "Harbour safety 4 from Tidewell Institute" });
      const doc2 = addText(targetHome, { name: "c3-v5.txt", text: "Harbour safety 5 from Tidewell Institute; Knot tying" });
      suggestFromLines(targetHome, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER } });
      const dbInit = openTwin(targetHome);
      const s4 = (() => { try { return listSuggestions(dbInit, "waiting")[0]!.id; } finally { dbInit.close(); } })();
      accept(targetHome, [s4]);
      suggestFromLines(targetHome, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });
      suggestFromLines(targetHome, {
        document: doc2.id,
        from: 1,
        change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 5", issuer: GIVER } },
      });
    };

    // Part A: single answerCard call saving both cert line and tie line.
    setupCase3(home);
    const beforeCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certBefore = beforeCard.lines.find((l) => l.kind === "certification")!;
    const q = read((db) => conflictsOf(db, certBefore)).find((one) => one.kind === "version")!;
    const four = q.choices.find((c) => c.label === "Harbour safety 4")!;
    answerQuestion(home, { print: certBefore.key, question: q.question, choice: four.choice }, { now: NOW });

    const afterQ = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certLine = afterQ.lines.find((l) => l.kind === "certification")!;
    const tieLine = afterQ.lines.find((l) => l.kind === "tie")!;
    expect(certLine.name).toBe("Harbour safety 4");
    expect(tieLine.under).toBe(certLine.key);

    const res = answerCard(home, {
      lines: [
        { key: certLine.key, yes: true },
        { key: tieLine.key, yes: true },
      ],
    }, { now: NOW });
    expect(res.lines.map((l) => l.state)).toEqual(["saved", "saved"]);
    expect(read((db) => careerCards(db, { limit: 50 }).cards).filter((c) => c.of === "giver")).toEqual([]);
    expect(read((db) => listSuggestions(db, "waiting"))).toEqual([]);

    const certs = read((db) => listCareerNodes({ kind: "certification" }, { db }));
    expect(certs).toHaveLength(1);
    expect(certs[0]!.name).toBe("Harbour safety 4");
    expect(read((db) => certificateSkills(db, certs[0]!.id))).toEqual(["Knot tying"]);

    // Part B: save cert line first, reload card -> tie stays attached to confirmed v4 (no synthesized v5 duplicate).
    const home2 = fs.mkdtempSync(path.join(os.tmpdir(), "cert-paper-c3b-"));
    try {
      makeDemo({ home: home2, mode: "own" });
      write(home2, (db) => setMeta(db, "owner_names", JSON.stringify([OWNER])));
      setupCase3(home2);
      const read2 = <T>(fn: (db: DatabaseSync) => T): T => {
        const db = openTwin(home2);
        try {
          return fn(db);
        } finally {
          db.close();
        }
      };
      const c2Before = read2((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
      const cert2Before = c2Before.lines.find((l) => l.kind === "certification")!;
      const q2 = read2((db) => conflictsOf(db, cert2Before)).find((one) => one.kind === "version")!;
      answerQuestion(home2, { print: cert2Before.key, question: q2.question, choice: q2.choices.find((c) => c.label === "Harbour safety 4")!.choice }, { now: NOW });

      const c2AfterQ = read2((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
      const cert2 = c2AfterQ.lines.find((l) => l.kind === "certification")!;
      expect(answerCard(home2, { lines: [{ key: cert2.key, yes: true }] }, { now: NOW }).lines[0]!.state).toBe("saved");

      const c2Reload = read2((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
      const certsShown = c2Reload.lines.filter((l) => l.kind === "certification");
      const tiesShown = c2Reload.lines.filter((l) => l.kind === "tie");
      expect(certsShown).toHaveLength(1);
      expect(certsShown[0]!.fact?.confirmed).toBe(true);
      expect(certsShown[0]!.name).toBe("Harbour safety 4");
      expect(tiesShown).toHaveLength(1);
      expect(tiesShown[0]!.under).toBe(certsShown[0]!.key);
      expect(tiesShown[0]!.needs).toBeUndefined();

      expect(answerCard(home2, { lines: [{ key: tiesShown[0]!.key, yes: true }] }, { now: NOW }).lines[0]!.state).toBe("saved");
      expect(read2((db) => careerCards(db, { limit: 50 }).cards).filter((c) => c.of === "giver")).toEqual([]);
      expect(read2((db) => listSuggestions(db, "waiting"))).toEqual([]);
      const certs2 = read2((db) => listCareerNodes({ kind: "certification" }, { db }));
      expect(certs2).toHaveLength(1);
      expect(certs2[0]!.name).toBe("Harbour safety 4");
      expect(read2((db) => certificateSkills(db, certs2[0]!.id))).toEqual(["Knot tying"]);
    } finally {
      fs.rmSync(home2, { recursive: true, force: true });
    }
  });

  it("keeps tie -> v4 attached to confirmed v5 node after rename (and restores cleanly on undo)", () => {
    const doc1 = addText(home, { name: "c4-v4.txt", text: "Harbour safety 4 from Tidewell Institute; Knot tying" });
    const doc2 = addText(home, { name: "c4-v5.txt", text: "Harbour safety 5 from Tidewell Institute" });
    suggestFromLines(home, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER } });
    const s4 = read((db) => listSuggestions(db, "waiting"))[0]!.id;
    accept(home, [s4]);
    suggestFromLines(home, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });
    suggestFromLines(home, {
      document: doc1.id,
      from: 1,
      change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 4", issuer: GIVER } },
    });

    const beforeCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certBefore = beforeCard.lines.find((l) => l.kind === "certification")!;
    const q = read((db) => conflictsOf(db, certBefore)).find((one) => one.kind === "version")!;
    const five = q.choices.find((c) => c.label === "Harbour safety 5")!;

    // Answer version -> v5 (renames confirmed node to "Harbour safety 5").
    const answered = answerQuestion(home, { print: certBefore.key, question: q.question, choice: five.choice }, { now: NOW });
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))[0]!.name).toBe("Harbour safety 5");

    // On reload, tie -> v4 stays attached to the confirmed v5 node with NO phantom v4 end!
    const afterRename = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certsAfterRename = afterRename.lines.filter((l) => l.kind === "certification");
    const tiesAfterRename = afterRename.lines.filter((l) => l.kind === "tie");
    expect(certsAfterRename).toHaveLength(1);
    expect(certsAfterRename[0]!.name).toBe("Harbour safety 5");
    expect(tiesAfterRename).toHaveLength(1);
    expect(tiesAfterRename[0]!.under).toBe(certsAfterRename[0]!.key);
    expect(tiesAfterRename[0]!.needs).toBeUndefined();

    // Undo of version question restores "Harbour safety 4", reopens the question, and keeps the tie attached.
    takeBackAnswer(home, answered.print, q.question, { now: NOW });
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))[0]!.name).toBe("Harbour safety 4");
    const afterUndo = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certAfterUndo = afterUndo.lines.find((l) => l.kind === "certification")!;
    const tieAfterUndo = afterUndo.lines.find((l) => l.kind === "tie")!;
    expect(certAfterUndo.name).toBe("Harbour safety 4");
    expect(read((db) => conflictsOf(db, certAfterUndo)).some((one) => one.kind === "version")).toBe(true);
    expect(tieAfterUndo.under).toBe(certAfterUndo.key);

    // Re-answer v5 and save both lines cleanly.
    const qAgain = read((db) => conflictsOf(db, certAfterUndo)).find((one) => one.kind === "version")!;
    answerQuestion(home, { print: certAfterUndo.key, question: qAgain.question, choice: qAgain.choices.find((c) => c.label === "Harbour safety 5")!.choice }, { now: NOW });

    const readyCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const readyCert = readyCard.lines.find((l) => l.kind === "certification")!;
    const readyTie = readyCard.lines.find((l) => l.kind === "tie")!;
    const res = answerCard(home, {
      lines: [
        { key: readyCert.key, yes: true },
        { key: readyTie.key, yes: true },
      ],
    }, { now: NOW });
    expect(res.lines.map((l) => l.state)).toEqual(["saved", "saved"]);
    expect(read((db) => careerCards(db, { limit: 50 }).cards).filter((c) => c.of === "giver")).toEqual([]);
    expect(read((db) => listSuggestions(db, "waiting"))).toEqual([]);

    const certs = read((db) => listCareerNodes({ kind: "certification" }, { db }));
    expect(certs).toHaveLength(1);
    expect(certs[0]!.name).toBe("Harbour safety 5");
    expect(read((db) => certificateSkills(db, certs[0]!.id))).toEqual(["Knot tying"]);
  });

  it("keeps tie -> v4 attached after renaming a directly filed v4 node to v5 (no prior v4 suggestion)", () => {
    const doc1 = addText(home, { name: "c4d-v4.txt", text: "Harbour safety 4 from Tidewell Institute; Knot tying" });
    const doc2 = addText(home, { name: "c4d-v5.txt", text: "Harbour safety 5 from Tidewell Institute" });
    addCertNode(
      { name: "Harbour safety 4", issuer: GIVER },
      { confirmed: true, evidence: [{ source: `sosia:document/${doc1.id}#line=1`, passage: "Harbour safety 4 from Tidewell Institute; Knot tying" }] },
    );
    suggestFromLines(home, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });
    suggestFromLines(home, {
      document: doc1.id,
      from: 1,
      change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 4", issuer: GIVER } },
    });

    const beforeCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certBefore = beforeCard.lines.find((l) => l.kind === "certification")!;
    const q = read((db) => conflictsOf(db, certBefore)).find((one) => one.kind === "version")!;
    answerQuestion(home, { print: certBefore.key, question: q.question, choice: q.choices.find((c) => c.label === "Harbour safety 5")!.choice }, { now: NOW });

    const afterRename = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certsShown = afterRename.lines.filter((l) => l.kind === "certification");
    const tiesShown = afterRename.lines.filter((l) => l.kind === "tie");
    expect(certsShown).toHaveLength(1);
    expect(certsShown[0]!.name).toBe("Harbour safety 5");
    expect(tiesShown).toHaveLength(1);
    expect(tiesShown[0]!.under).toBe(certsShown[0]!.key);
    expect(tiesShown[0]!.needs).toBeUndefined();

    const res = answerCard(home, {
      lines: [
        { key: certsShown[0]!.key, yes: true },
        { key: tiesShown[0]!.key, yes: true },
      ],
    }, { now: NOW });
    expect(res.lines.map((l) => l.state)).toEqual(["saved", "saved"]);
    const certs = read((db) => listCareerNodes({ kind: "certification" }, { db }));
    expect(certs).toHaveLength(1);
    expect(certs[0]!.name).toBe("Harbour safety 5");
    expect(read((db) => certificateSkills(db, certs[0]!.id))).toEqual(["Knot tying"]);
  });

  it("does not silently attach a lone tie -> v5 to a confirmed v4 certificate when no version merge occurred", () => {
    const doc1 = addText(home, { name: "lone-v4.txt", text: "Harbour safety 4 from Tidewell Institute" });
    const doc2 = addText(home, { name: "lone-v5.txt", text: "Harbour safety 5 from Tidewell Institute; Knot tying" });
    addCertNode(
      { name: "Harbour safety 4", issuer: GIVER },
      { confirmed: true, evidence: [{ source: `sosia:document/${doc1.id}#line=1`, passage: "Harbour safety 4 from Tidewell Institute" }] },
    );
    suggestFromLines(home, {
      document: doc2.id,
      from: 1,
      change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 5", issuer: GIVER } },
    });

    const giverCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const synthEnd = giverCard.lines.find((l) => l.kind === "certification" && l.name === "Harbour safety 5")!;
    const tieLine = giverCard.lines.find((l) => l.kind === "tie")!;
    expect(synthEnd).toBeDefined();
    expect(synthEnd.fact).toBeNull();
    expect(tieLine.under).toBe(synthEnd.key);
    expect(tieLine.needs).toEqual([synthEnd.key]);
  });

  it("keeps an undated v5 separate when a 2014 slot merged v4 + v5 and a 2019 slot holds v5, regardless of arrival order", () => {
    for (const v4First of [true, false]) {
      const twinHome = fs.mkdtempSync(path.join(os.tmpdir(), "cert-paper-slot-order-"));
      try {
        makeDemo({ home: twinHome, mode: "own" });
        write(twinHome, (db) => setMeta(db, "owner_names", JSON.stringify([OWNER])));
        const dA = addText(twinHome, { name: "slot-a.txt", text: "Harbour safety 4 (2014) at Tidewell Institute" });
        const dB = addText(twinHome, { name: "slot-b.txt", text: "Harbour safety 5 (2014) at Tidewell Institute" });
        const dC = addText(twinHome, { name: "slot-c.txt", text: "Harbour safety 5 (2019) at Tidewell Institute" });
        const dD = addText(twinHome, { name: "slot-d.txt", text: "Harbour safety 5 at Tidewell Institute" });

        if (v4First) {
          suggestFromLines(twinHome, { document: dA.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER, from: "2014" } });
          suggestFromLines(twinHome, { document: dB.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER, from: "2014" } });
        } else {
          suggestFromLines(twinHome, { document: dB.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER, from: "2014" } });
          suggestFromLines(twinHome, { document: dA.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER, from: "2014" } });
        }
        suggestFromLines(twinHome, { document: dC.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER, from: "2019" } });
        suggestFromLines(twinHome, { document: dD.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });

        const db = openTwin(twinHome);
        try {
          const lines = careerCards(db, { limit: 50 }).cards.flatMap((c) => c.lines.filter((l) => l.kind === "certification"));
          expect(lines).toHaveLength(3);
        } finally {
          db.close();
        }
      } finally {
        fs.rmSync(twinHome, { recursive: true, force: true });
      }
    }
  });

  it("does not leak a held waiting v5 via versionPrint when a free lone tie targets v5", () => {
    const doc1 = addText(home, { name: "priv-1-v4.txt", text: "Harbour safety 4 from Tidewell Institute" });
    const doc2 = addText(home, { name: "priv-1-v5.txt", text: "Harbour safety 5 from Tidewell Institute" });
    const doc3 = addText(home, { name: "priv-1-tie.txt", text: "Knot tying for Harbour safety 5 from Tidewell Institute" });
    suggestFromLines(home, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER } });
    const s4 = read((db) => listSuggestions(db, "waiting"))[0]!.id;
    accept(home, [s4]);
    suggestFromLines(home, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });

    const beforeCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certBefore = beforeCard.lines.find((l) => l.kind === "certification")!;
    const q = read((db) => conflictsOf(db, certBefore)).find((one) => one.kind === "version")!;
    answerQuestion(home, { print: certBefore.key, question: q.question, choice: q.choices.find((c) => c.label === "Harbour safety 4")!.choice }, { now: NOW });

    holdPaper(home, doc2.id);
    suggestFromLines(home, {
      document: doc3.id,
      from: 1,
      change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 5", issuer: GIVER } },
    });

    const giverCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const synthEnd = giverCard.lines.find((l) => l.kind === "certification" && l.name === "Harbour safety 5")!;
    const tieLine = giverCard.lines.find((l) => l.kind === "tie")!;
    expect(synthEnd).toBeDefined();
    expect(synthEnd.fact).toBeNull();
    expect(tieLine.under).toBe(synthEnd.key);
    expect(tieLine.needs).toEqual([synthEnd.key]);
  });

  it("does not leak a held accepted v5 via versionPrint when a free lone tie targets v5", () => {
    const doc1 = addText(home, { name: "priv-2-v4.txt", text: "Harbour safety 4 from Tidewell Institute" });
    const doc2 = addText(home, { name: "priv-2-v5.txt", text: "Harbour safety 5 from Tidewell Institute" });
    const doc3 = addText(home, { name: "priv-2-tie.txt", text: "Knot tying for Harbour safety 5 from Tidewell Institute" });
    suggestFromLines(home, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER } });
    suggestFromLines(home, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });

    const beforeCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certBefore = beforeCard.lines.find((l) => l.kind === "certification")!;
    const q = read((db) => conflictsOf(db, certBefore)).find((one) => one.kind === "version")!;
    answerQuestion(home, { print: certBefore.key, question: q.question, choice: q.choices.find((c) => c.label === "Harbour safety 4")!.choice }, { now: NOW });

    const afterQ = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certLine = afterQ.lines.find((l) => l.kind === "certification")!;
    expect(answerCard(home, { lines: [{ key: certLine.key, yes: true }] }, { now: NOW }).lines[0]!.state).toBe("saved");

    holdPaper(home, doc2.id);
    suggestFromLines(home, {
      document: doc3.id,
      from: 1,
      change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 5", issuer: GIVER } },
    });

    const giverCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const synthEnd = giverCard.lines.find((l) => l.kind === "certification" && l.name === "Harbour safety 5")!;
    const tieLine = giverCard.lines.find((l) => l.kind === "tie")!;
    expect(synthEnd).toBeDefined();
    expect(synthEnd.fact).toBeNull();
    expect(tieLine.under).toBe(synthEnd.key);
    expect(tieLine.needs).toEqual([synthEnd.key]);
  });

  it("does not leak a forgotten v5 via versionPrint when a free lone tie targets v5", () => {
    const doc1 = addText(home, { name: "priv-3-v4.txt", text: "Harbour safety 4 from Tidewell Institute" });
    const doc2 = addText(home, { name: "priv-3-v5.txt", text: "Harbour safety 5 from Tidewell Institute" });
    const doc3 = addText(home, { name: "priv-3-tie.txt", text: "Knot tying for Harbour safety 5 from Tidewell Institute" });
    suggestFromLines(home, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER } });
    suggestFromLines(home, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });

    const beforeCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certBefore = beforeCard.lines.find((l) => l.kind === "certification")!;
    const q = read((db) => conflictsOf(db, certBefore)).find((one) => one.kind === "version")!;
    answerQuestion(home, { print: certBefore.key, question: q.question, choice: q.choices.find((c) => c.label === "Harbour safety 4")!.choice }, { now: NOW });

    const afterQ = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certLine = afterQ.lines.find((l) => l.kind === "certification")!;
    expect(answerCard(home, { lines: [{ key: certLine.key, yes: true }] }, { now: NOW }).lines[0]!.state).toBe("saved");

    forget(home, doc2.link, { now: NOW });
    suggestFromLines(home, {
      document: doc3.id,
      from: 1,
      change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 5", issuer: GIVER } },
    });

    const giverCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const synthEnd = giverCard.lines.find((l) => l.kind === "certification" && l.name === "Harbour safety 5")!;
    const tieLine = giverCard.lines.find((l) => l.kind === "tie")!;
    expect(synthEnd).toBeDefined();
    expect(synthEnd.fact).toBeNull();
    expect(tieLine.under).toBe(synthEnd.key);
    expect(tieLine.needs).toEqual([synthEnd.key]);
  });

  it("does not attach a free lone tie to v4 when the v5 suggestion was refused", () => {
    const doc1 = addText(home, { name: "priv-ref-v4.txt", text: "Harbour safety 4 from Tidewell Institute" });
    const doc2 = addText(home, { name: "priv-ref-v5.txt", text: "Harbour safety 5 from Tidewell Institute" });
    const doc3 = addText(home, { name: "priv-ref-tie.txt", text: "Knot tying for Harbour safety 5 from Tidewell Institute" });
    suggestFromLines(home, { document: doc1.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: GIVER } });
    const s4 = read((db) => listSuggestions(db, "waiting"))[0]!.id;
    accept(home, [s4]);
    suggestFromLines(home, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });
    suggestFromLines(home, {
      document: doc3.id,
      from: 1,
      change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 5", issuer: GIVER } },
    });

    const beforeCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certBefore = beforeCard.lines.find((l) => l.kind === "certification")!;
    const q = read((db) => conflictsOf(db, certBefore)).find((one) => one.kind === "version")!;
    answerQuestion(home, { print: certBefore.key, question: q.question, choice: q.choices.find((c) => c.label === "Harbour safety 4")!.choice }, { now: NOW });

    const afterQ = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certLine = afterQ.lines.find((l) => l.kind === "certification")!;
    expect(answerCard(home, { lines: [{ key: certLine.key, yes: false }] }, { now: NOW }).lines[0]!.state).toBe("saved");

    const giverCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const synthEnd = giverCard.lines.find((l) => l.kind === "certification" && l.name === "Harbour safety 5")!;
    const tieLine = giverCard.lines.find((l) => l.kind === "tie")!;
    expect(synthEnd).toBeDefined();
    expect(synthEnd.fact).toBeNull();
    expect(tieLine.under).toBe(synthEnd.key);
    expect(tieLine.needs).toEqual([synthEnd.key]);
  });

  it("gates directly-filed rename versionPrint fallback to unheld v5 and unheld node evidence", () => {
    const doc1 = addText(home, { name: "priv-4-v4.txt", text: "Harbour safety 4 from Tidewell Institute" });
    const doc2 = addText(home, { name: "priv-4-v5.txt", text: "Harbour safety 5 from Tidewell Institute" });
    const doc3 = addText(home, { name: "priv-4-tie.txt", text: "Knot tying for Harbour safety 4 from Tidewell Institute" });
    addCertNode(
      { name: "Harbour safety 4", issuer: GIVER },
      { confirmed: true, evidence: [{ source: `sosia:document/${doc1.id}#line=1`, passage: "Harbour safety 4 from Tidewell Institute" }] },
    );
    suggestFromLines(home, { document: doc2.id, from: 1, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER } });
    suggestFromLines(home, {
      document: doc3.id,
      from: 1,
      change: { do: "tie", kind: "skill", name: "Knot tying", to: { kind: "certification", name: "Harbour safety 4", issuer: GIVER } },
    });

    const beforeCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certBefore = beforeCard.lines.find((l) => l.kind === "certification")!;
    const q = read((db) => conflictsOf(db, certBefore)).find((one) => one.kind === "version")!;
    answerQuestion(home, { print: certBefore.key, question: q.question, choice: q.choices.find((c) => c.label === "Harbour safety 5")!.choice }, { now: NOW });

    // While v5 and original node evidence are unheld, tie -> v4 attaches to renamed confirmed v5 node.
    const unheldCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const unheldCerts = unheldCard.lines.filter((l) => l.kind === "certification");
    const unheldTie = unheldCard.lines.find((l) => l.kind === "tie")!;
    expect(unheldCerts).toHaveLength(1);
    expect(unheldCerts[0]!.name).toBe("Harbour safety 5");
    expect(unheldTie.under).toBe(unheldCerts[0]!.key);
    expect(unheldTie.needs).toBeUndefined();

    // Holding v5 disables the versionPrint fallback: tie -> v4 synthesizes a missing v4 end.
    holdPaper(home, doc2.id);
    const heldV5Card = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const synthAfterHoldV5 = heldV5Card.lines.find((l) => l.kind === "certification" && l.name === "Harbour safety 4")!;
    const tieAfterHoldV5 = heldV5Card.lines.find((l) => l.kind === "tie")!;
    expect(synthAfterHoldV5).toBeDefined();
    expect(synthAfterHoldV5.fact).toBeNull();
    expect(tieAfterHoldV5.under).toBe(synthAfterHoldV5.key);
    expect(tieAfterHoldV5.needs).toEqual([synthAfterHoldV5.key]);

    // Releasing v5 restores coverage, and accepting v5 onto the node keeps the node live when doc1 is later held or forgotten.
    releasePaper(home, doc2.id);
    const releasedCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const certToSave = releasedCard.lines.find((l) => l.kind === "certification" && l.name === "Harbour safety 5")!;
    expect(answerCard(home, { lines: [{ key: certToSave.key, yes: true }] }, { now: NOW }).lines[0]!.state).toBe("saved");

    // Holding the original pre-rename paper (doc1) disables the versionPrint fallback too.
    holdPaper(home, doc1.id);
    const heldOrigCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const synthAfterHoldOrig = heldOrigCard.lines.find((l) => l.kind === "certification" && l.name === "Harbour safety 4")!;
    const tieAfterHoldOrig = heldOrigCard.lines.find((l) => l.kind === "tie")!;
    expect(synthAfterHoldOrig).toBeDefined();
    expect(synthAfterHoldOrig.fact).toBeNull();
    expect(tieAfterHoldOrig.under).toBe(synthAfterHoldOrig.key);
    expect(tieAfterHoldOrig.needs).toEqual([synthAfterHoldOrig.key]);

    // Forgetting the original pre-rename paper (doc1) clears undo and disables the fallback permanently.
    releasePaper(home, doc1.id);
    forget(home, doc1.link, { now: NOW });
    const forgottenOrigCard = read((db) => careerCards(db, { limit: 50 }).cards).find((c) => c.of === "giver" && c.employer === GIVER)!;
    const synthAfterForgetOrig = forgottenOrigCard.lines.find((l) => l.kind === "certification" && l.name === "Harbour safety 4")!;
    const tieAfterForgetOrig = forgottenOrigCard.lines.find((l) => l.kind === "tie")!;
    expect(synthAfterForgetOrig).toBeDefined();
    expect(synthAfterForgetOrig.fact).toBeNull();
    expect(tieAfterForgetOrig.under).toBe(synthAfterForgetOrig.key);
    expect(tieAfterForgetOrig.needs).toEqual([synthAfterForgetOrig.key]);
  });
});
