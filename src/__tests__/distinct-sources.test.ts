// Distinct sources, one function (rt-62, PANT-4855).
// All people, firms, addresses and papers here are made up; every test makes its own twin.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import v8 from "node:v8";
import vm from "node:vm";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { answerCard, careerCards } from "../career-cards.ts";
import { themes } from "../connections.ts";
import {
  distinctSources,
  distinctSourcesStats,
  familiesOf,
  MIN_RUNS_FOR_SIMILARITY,
  MIN_SHARED_RUNS,
  onOneSource,
  RUN_WORDS,
} from "../distinct-sources.ts";
import { forget } from "../forget.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { frequentWords, hardlyShown, markPublic, readHardlyShown, WORD_SOURCES_MIN } from "../hardly-shown.ts";
import { holdEvidence } from "../held.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { addPage, type PageAddress, type PageRequest } from "../material/page.ts";
import { releasePaper } from "../paper-hold.ts";
import { addDocument, addTranscript, listSuggestions, suggest, write, type Change } from "../record.ts";
import { spans } from "../spans.ts";
import { sayYes } from "../yes.ts";

const OWNER = "Marlo Quill";
const NOW = "2026-07-01T10:00:00.000Z";
const PUBLIC_IP: PageAddress[] = [{ address: "93.184.216.34", family: 4 }];

let root: string;
let twins = 0;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-distinct-"));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function freshHome(): string {
  const home = path.join(root, `twin-${++twins}`);
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify([OWNER]));
  db.close();
  return home;
}

function read<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

/** Deterministic unique words for synthetic papers with exact 5-word run counts. */
function makeWords(tag: string, count: number, offset = 0): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) out.push(`${tag}w${offset + i}`);
  return out;
}

/**
 * Builds two papers of `totalRuns` distinct 5-word runs each that share exactly `sharedRuns` 5-word runs.
 * Using distinct words per position guarantees zero accidental run collisions.
 */
function pairWithSharedRuns(
  tag: string,
  totalRuns: number,
  sharedRuns: number,
  prefix = "",
): { a: string; b: string } {
  const sharedWords = sharedRuns > 0 ? makeWords(`${tag}s`, sharedRuns + RUN_WORDS - 1) : [];
  const remainingRuns = totalRuns - sharedRuns;
  // Each disjoint block contributes `remainingRuns` runs separated by a fresh marker word when sharedWords is non-empty.
  // To get exact run count `totalRuns` in each paper: total words = totalRuns + RUN_WORDS - 1.
  // Keep `sharedWords` as a prefix of length (sharedRuns + RUN_WORDS - 1) and append `remainingRuns` unique tail words!
  // Boundary between sharedWords and tail creates `RUN_WORDS - 1` bridge runs that differ between A and B;
  // those `RUN_WORDS - 1` bridge runs are ALREADY part of the `remainingRuns` new runs (adding k words adds k runs).
  const tailA = makeWords(`${tag}a`, remainingRuns);
  const tailB = makeWords(`${tag}b`, remainingRuns);
  const wordsA = [...sharedWords, ...tailA];
  const wordsB = [...sharedWords, ...tailB];
  // When sharedRuns === 0, makeWords gives `totalRuns` words; pad by RUN_WORDS - 1 so total runs === totalRuns.
  if (sharedRuns === 0) {
    wordsA.push(...makeWords(`${tag}ap`, RUN_WORDS - 1));
    wordsB.push(...makeWords(`${tag}bp`, RUN_WORDS - 1));
  }
  const head = prefix ? `${prefix} ` : "";
  return { a: `${head}${wordsA.join(" ")}`.trim(), b: `${head}${wordsB.join(" ")}`.trim() };
}

function fakePageFetch(html: string): PageRequest {
  return async () => {
    const bytes = Buffer.from(html, "utf8");
    return {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      body: (async function* () {
        yield bytes;
      })(),
      close: () => {},
    };
  };
}

describe("near-identical text rules and thresholds", () => {
  it("exports the documented starting constants", () => {
    expect(RUN_WORDS).toBe(5);
    expect(MIN_SHARED_RUNS).toBe(0.5);
    expect(MIN_RUNS_FOR_SIMILARITY).toBe(40);
  });

  it("counts Marlo Quill's resume and Moorhen Press tailored version (0.73 shared runs) as 1 source", () => {
    const home = freshHome();
    const { a, b } = pairWithSharedRuns("mq", 100, 73);
    const resume = addDocument(home, { name: "marlo-resume.txt", text: a }, { now: NOW });
    const tailored = addDocument(home, { name: "marlo-moorhen-press.txt", text: b }, { now: NOW });

    read(home, (db) => {
      expect(distinctSources(db, [resume.link, tailored.link])).toBe(1);
      const hashes = db.prepare("SELECT id, hash FROM documents ORDER BY id").all() as Array<{ id: number; hash: string }>;
      const fams = familiesOf(db);
      expect(fams.get(hashes[0]!.hash)).toBeDefined();
      expect(fams.get(hashes[0]!.hash)).toBe(fams.get(hashes[1]!.hash));
    });
  });

  it("counts two fresh papers about Gullwing Ferries (0.20 shared runs) as 2 sources", () => {
    const home = freshHome();
    const { a, b } = pairWithSharedRuns("gf", 100, 20);
    const first = addDocument(home, { name: "gullwing-notes-1.txt", text: a }, { now: NOW });
    const second = addDocument(home, { name: "gullwing-notes-2.txt", text: b }, { now: NOW });

    read(home, (db) => {
      expect(distinctSources(db, [first.link, second.link])).toBe(2);
      const hashes = db.prepare("SELECT hash FROM documents ORDER BY id").all() as Array<{ hash: string }>;
      const fams = familiesOf(db);
      expect(fams.get(hashes[0]!.hash)).not.toBe(fams.get(hashes[1]!.hash));
    });
  });

  it("requires at least 40 runs for near-identical matching: two 39-run papers differing in 1 word are 2, equal are 1", () => {
    const home = freshHome();
    // 43 unique words = 39 five-word runs (< 40).
    const words = makeWords("short", 43);
    const textA = words.join(" ");
    const textB = [...words.slice(0, 42), "differentword"].join(" ");
    const textEqual = `${words.slice(0, 20).join(" ")}\n\n${words.slice(20).join("  ")}`;

    const docA = addDocument(home, { name: "short-a.txt", text: textA }, { now: NOW });
    const docB = addDocument(home, { name: "short-b.txt", text: textB }, { now: NOW });
    const docEqual = addDocument(home, { name: "short-a-copy.txt", text: textEqual }, { now: NOW });

    read(home, (db) => {
      expect(distinctSources(db, [docA.link, docB.link])).toBe(2);
      expect(distinctSources(db, [docA.link, docEqual.link])).toBe(1);
    });

    // At exactly 40 runs (44 unique words), differing in 1 final word shares 39/40 = 0.975 >= 0.5 => 1.
    const words40 = makeWords("edge", 44);
    const doc40A = addDocument(home, { name: "forty-a.txt", text: words40.join(" ") }, { now: NOW });
    const doc40B = addDocument(home, { name: "forty-b.txt", text: [...words40.slice(0, 43), "otherend"].join(" ") }, { now: NOW });
    read(home, (db) => {
      expect(distinctSources(db, [doc40A.link, doc40B.link])).toBe(1);
    });
  });

  it("groups connected components: a~b and b~c with a!~c makes all three 1 source", () => {
    const home = freshHome();
    // Block Y (64 words = 60 runs) shared by A and B; Block Z (64 words = 60 runs) shared by B and C.
    // A = X(20) + Y(64) => 80 runs; B = Y(64) + Z(64) => 124 runs; C = Z(64) + W(20) => 80 runs.
    // shared(A,B)/min(80,124) = 60/80 = 0.75 >= 0.5; shared(B,C)/min(124,80) = 60/80 = 0.75 >= 0.5; shared(A,C) = 0.
    const X = makeWords("cx", 20);
    const Y = makeWords("cy", 64);
    const Z = makeWords("cz", 64);
    const W = makeWords("cw", 20);

    const a = addDocument(home, { name: "chain-a.txt", text: [...X, ...Y].join(" ") }, { now: NOW });
    const b = addDocument(home, { name: "chain-b.txt", text: [...Y, ...Z].join(" ") }, { now: NOW });
    const c = addDocument(home, { name: "chain-c.txt", text: [...Z, ...W].join(" ") }, { now: NOW });

    read(home, (db) => {
      expect(distinctSources(db, [a.link, b.link, c.link])).toBe(1);
      expect(distinctSources(db, [a.link, c.link])).toBe(1);
    });
  });

  it("counts a paper contained inside a longer one as 1, two short cover letters as 2, and two empty papers as 2", () => {
    const home = freshHome();
    const inner = makeWords("inner", 54); // 50 runs
    const outer = [...makeWords("lead", 80), ...inner, ...makeWords("tail", 80)]; // 210 runs
    const shortDoc = addDocument(home, { name: "cv-page.txt", text: inner.join(" ") }, { now: NOW });
    const longDoc = addDocument(home, { name: "portfolio.txt", text: outer.join(" ") }, { now: NOW });

    const letterA = addDocument(home, { name: "cover-gullwing.txt", text: "Dear Gullwing Ferries hiring team, I am writing to apply for the systems developer role with strong timetable skills." }, { now: NOW });
    const letterB = addDocument(home, { name: "cover-moorhen.txt", text: "Dear Moorhen Press hiring team, I am writing to apply for the systems developer role with strong timetable skills." }, { now: NOW });

    let scanALink = "";
    let scanBLink = "";
    write(home, (db) => {
      const ins = db.prepare("INSERT INTO documents (name, hash, file, text, added_at, read_note) VALUES (?, ?, NULL, ?, ?, 'pictures only')");
      scanALink = `sosia:document/${Number(ins.run("scan-1.pdf", createHash("sha256").update("scan-1").digest("hex"), "", NOW).lastInsertRowid)}`;
      scanBLink = `sosia:document/${Number(ins.run("scan-2.pdf", createHash("sha256").update("scan-2").digest("hex"), "   \n  ", NOW).lastInsertRowid)}`;
    });

    read(home, (db) => {
      expect(distinctSources(db, [shortDoc.link, longDoc.link])).toBe(1);
      expect(distinctSources(db, [letterA.link, letterB.link])).toBe(2);
      expect(distinctSources(db, [scanALink, scanBLink])).toBe(2);
    });
  });

  it("collapses 25 tailored versions of the same resume (~80–95% shared) into 1 source", () => {
    const home = freshHome();
    const core = [
      `${OWNER} — Systems Developer`,
      "Experience at Gullwing Ferries building timetable dispatch services, harbour routing monitors, automated berth planners, and failover alert pipelines for coastal fleets.",
      "Designed resilient telemetry collectors for marine boilers, pressure gauges, and fuel consumption ledgers across twelve seasonal crossings.",
      "Maintained offline inspection checklists, dockside sync queues, and crew scheduling tables used daily by harbour masters and dispatch clerks.",
      "Collaborated with vessel engineers on diagnostic log parsers, replayable incident timelines, and low-bandwidth shore radio summaries.",
      "Education: BSc in Computer Systems, Harbour College. Open-source work on deterministic scheduling algorithms and compact binary log formats.",
    ];
    const links: string[] = [];
    for (let i = 0; i < 25; i += 1) {
      const tailored = [
        core[0]!,
        `Target role ${i + 1}: Tailored application for Meridian Foundry Group ${i + 1} (${2020 + (i % 6)}-${String((i % 12) + 1).padStart(2, "0")}).`,
        ...core.slice(1, 5),
        `Highlight ${i + 1}: Delivered custom dispatch module delta${i} for shipyard division ${i + 1}.`,
        core[5]!,
      ].join("\n");
      links.push(addDocument(home, { name: `resume-v${i + 1}.txt`, text: tailored }, { now: NOW }).link);
    }

    read(home, (db) => {
      expect(distinctSources(db, links)).toBe(1);
      const fams = new Set(familiesOf(db).values());
      expect(fams.size).toBe(1);
    });
  });

  it("groups equal-length chain A~B~C (70% and 60% overlap, A~C only 45%) without falsely merging split-overlap doc D", () => {
    const home = freshHome();
    // Build disjoint word blocks so 5-word runs are controlled cleanly:
    // S1 (49 words = 45 runs), S2 (29 words = 25 runs), S3 (34 words = 30 runs),
    // S4a (19 words = 15 runs), S4b (19 words = 15 runs), S5 (44 words = 40 runs), S6 (49 words = 45 runs).
    // Join blocks with fresh separator markers so blocks have zero cross-block shared runs.
    const block = (tag: string, runs: number) => makeWords(tag, runs + RUN_WORDS - 1);
    const joinBlocks = (tag: string, parts: string[][]): string => {
      const out: string[] = [];
      for (let i = 0; i < parts.length; i += 1) {
        if (i > 0) out.push(`${tag}sep${i}a`, `${tag}sep${i}b`, `${tag}sep${i}c`, `${tag}sep${i}d`);
        out.push(...parts[i]!);
      }
      return out.join(" ");
    };
    const S1 = block("s1", 45);
    const S2 = block("s2", 25);
    const S3 = block("s3", 30);
    const S4a = block("s4a", 15);
    const S4b = block("s4b", 15);
    const S5 = block("s5", 40);
    const S6 = block("s6", 45);

    // A: S1(45) + S2(25) + S3(30) => 100 block runs (+ 8 sep bridge runs each)
    // B: S1(45) + S2(25) + S4a(15) + S4b(15) => shares 70/108 = 0.65 with A
    // C: S1(45) + S4a(15) + S5(40) => shares 60/108 = 0.56 with B, only 45/108 = 0.42 with A
    // D: S3(30) + S4a(15) + S4b(15) + S6(45) => shares 30 with A (<50%) and 30 with B (<50%), even though 60 with A∪B!
    const a = addDocument(home, { name: "eq-a.txt", text: joinBlocks("a", [S1, S2, S3]) }, { now: NOW });
    const b = addDocument(home, { name: "eq-b.txt", text: joinBlocks("b", [S1, S2, S4a, S4b]) }, { now: NOW });
    const c = addDocument(home, { name: "eq-c.txt", text: joinBlocks("c", [S1, S4a, S5]) }, { now: NOW });
    const d = addDocument(home, { name: "eq-d.txt", text: joinBlocks("d", [S3, S4a, S4b, S6]) }, { now: NOW });

    read(home, (db) => {
      expect(distinctSources(db, [a.link, b.link, c.link])).toBe(1);
      expect(distinctSources(db, [a.link, b.link, c.link, d.link])).toBe(2);
    });
  });
});

describe("pages, downloads, LinkedIn, copies and recordings", () => {
  it("counts a page of ledgerline.example and the file saved from it as 1 source", async () => {
    const home = freshHome();
    const bodyText = `${OWNER} built the Ledgerline dispatch service for Gullwing Ferries.`;
    const page = await addPage(home, "https://ledgerline.example/about", {
      request: fakePageFetch(`<html><body><p>${bodyText}</p></body></html>`),
      lookup: async () => PUBLIC_IP,
      now: NOW,
    });
    const download = addDocument(home, { name: "ledgerline-about.html", text: bodyText }, { now: NOW });

    read(home, (db) => {
      expect(distinctSources(db, [page.link, download.link])).toBe(1);
      expect(distinctSources(db, ["https://ledgerline.example/about", page.link, download.link])).toBe(1);
    });

    // Also when the page and its saved download are long (>= 40 runs) and differ slightly in saved chrome.
    const { a, b } = pairWithSharedRuns("ll", 80, 64);
    const longPage = await addPage(home, "https://ledgerline.example/architecture", {
      request: fakePageFetch(`<html><body><p>${a}</p></body></html>`),
      lookup: async () => PUBLIC_IP,
      now: NOW,
    });
    const longDownload = addDocument(home, { name: "ledgerline-arch.pdf", text: b }, { now: NOW });
    read(home, (db) => {
      expect(distinctSources(db, [longPage.link, longDownload.link])).toBe(1);
      expect(distinctSources(db, ["https://ledgerline.example/architecture#notes", longDownload.link])).toBe(1);
      // Case-insensitive URL scheme and surrounding whitespace normalize identically.
      expect(
        distinctSources(db, [
          "HTTPS://Ledgerline.Example/architecture",
          " https://ledgerline.example/architecture ",
          "https://ledgerline.example/architecture",
          longPage.link,
        ]),
      ).toBe(1);
      expect(
        distinctSources(db, [
          "HTTPS://Example.com/post",
          " https://example.com/post ",
          "https://example.com/post",
        ]),
      ).toBe(1);
    });
  });

  it("counts a LinkedIn export of five parts and one resume as 2 sources", () => {
    const home = freshHome();
    const parts = [
      addDocument(home, { name: "Positions.csv", text: "LinkedIn export: Positions.csv\nCompany Name,Title\nGullwing Ferries,Systems developer" }, { now: NOW }),
      addDocument(home, { name: "Skills.csv", text: "LinkedIn export: Skills.csv\nName\nLedgerline" }, { now: NOW }),
      addDocument(home, { name: "Education.csv", text: "LinkedIn export: Education.csv\nSchool Name,Degree Name\nHarbour College,BSc" }, { now: NOW }),
      addDocument(home, { name: "Publications.csv", text: "LinkedIn export: Publications.csv\nName\nTimetable Queues" }, { now: NOW }),
      addDocument(home, { name: "Profile.csv", text: "LinkedIn export: Profile.csv\nHeadline\nSystems developer" }, { now: NOW }),
    ];
    const resume = addDocument(home, { name: "marlo-resume.txt", text: `${OWNER}\nSystems developer at Gullwing Ferries.\nBuilt dispatch software.` }, { now: NOW });

    read(home, (db) => {
      expect(distinctSources(db, [...parts.map((p) => p.link), resume.link])).toBe(2);
      expect(distinctSources(db, ["linkedin", ...parts.map((p) => p.link), resume.link])).toBe(2);
    });
  });

  it("counts a page written by somebody else as a source, never as the owner's own word", async () => {
    const home = freshHome();
    const pageLinks: string[] = [];
    for (let i = 1; i <= WORD_SOURCES_MIN; i += 1) {
      const page = await addPage(home, `https://press.example/story-${i}`, {
        request: fakePageFetch(
          `<html><body><h1>By Ada Fenwick</h1><p>Article ${i}: ${OWNER} worked on copperplate printing and kiln telemetry at Moorhen Press.</p></body></html>`,
        ),
        lookup: async () => PUBLIC_IP,
        now: NOW,
      });
      // Release if paper-hold flagged it so we verify it counts as a source yet never as the owner's own word.
      releasePaper(home, page.id);
      pageLinks.push(page.link);
    }

    read(home, (db) => {
      // Counts as 5 distinct sources.
      expect(distinctSources(db, pageLinks)).toBe(WORD_SOURCES_MIN);
      // Never counts as the owner's own word in "You talk about this often".
      const words = frequentWords(db, readHardlyShown(home)).map((w) => w.word.toLowerCase());
      expect(words).not.toContain("copperplate");
      expect(words).not.toContain("telemetry");
    });

    // By contrast, 5 distinct pages written and marked by the owner as their own site DO count once per family.
    const ownHome = freshHome();
    for (let i = 1; i <= WORD_SOURCES_MIN; i += 1) {
      const page = await addPage(ownHome, `https://marlo.example/post-${i}`, {
        request: fakePageFetch(`<html><body><p>Post ${i}: ${OWNER} built copperplate presses for Gullwing Ferries.</p></body></html>`),
        lookup: async () => PUBLIC_IP,
        now: NOW,
      });
      read(ownHome, (db) => markPublic(ownHome, db, page.link, "site"));
    }
    read(ownHome, (db) => {
      const words = frequentWords(db, readHardlyShown(ownHome)).map((w) => w.word.toLowerCase());
      expect(words).toContain("copperplate");
    });
  });

  it("folds gigradar-copy chains (even with absent original) and episode evidence with its recording", () => {
    const home = freshHome();
    const orig = addDocument(home, { name: "orig.txt", text: "Original resume text about Gullwing Ferries." }, { now: NOW });
    const copy1 = addDocument(home, { name: "copy-1.txt", text: "Tailored copy one for Moorhen Press." }, { now: NOW });
    const copy2 = addDocument(home, { name: "copy-2.txt", text: "Tailored copy two of copy one for Harbour Works." }, { now: NOW });
    const orphanA = addDocument(home, { name: "orphan-a.txt", text: "Orphan copy A of missing master." }, { now: NOW });
    const orphanB = addDocument(home, { name: "orphan-b.txt", text: "Orphan copy B of missing master." }, { now: NOW });

    const rec = addTranscript(home, {
      name: "Ferries sync",
      date: "2026-05-01",
      text: `- **${OWNER}:** We shipped the timetable queue.`,
    });

    let circlebackId = 0;
    write(home, (db) => {
      const hashOf = (id: number) => (db.prepare("SELECT hash FROM documents WHERE id = ?").get(id) as { hash: string }).hash;
      setMeta(db, `gigradar-copy:${hashOf(copy1.id)}`, hashOf(orig.id));
      setMeta(db, `gigradar-copy:${hashOf(copy2.id)}`, hashOf(copy1.id));
      const missingMaster = "f".repeat(64);
      setMeta(db, `gigradar-copy:${hashOf(orphanA.id)}`, missingMaster);
      setMeta(db, `gigradar-copy:${hashOf(orphanB.id)}`, missingMaster);
      const body = `# Sync\n\n## Transcript\n\n- **${OWNER}:** We shipped the timetable queue.\n`;
      circlebackId = Number(
        db
          .prepare(
            `INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at)
             VALUES ('circleback', 'cb-42', '2026-05-01', 'Sync', '[]', ?, '{}', ?, ?, ?)`,
          )
          .run(body, createHash("sha256").update(body).digest("hex"), NOW, NOW).lastInsertRowid,
      );
    });

    read(home, (db) => {
      expect(distinctSources(db, [orig.link, copy1.link, copy2.link])).toBe(1);
      expect(distinctSources(db, [orphanA.link, orphanB.link])).toBe(1);
      expect(distinctSources(db, [orig.link, orphanA.link])).toBe(2);

      expect(distinctSources(db, [`sosia:recording/${rec.id}#turn=1`, `sosia:recording/${rec.id}#turn=2`])).toBe(1);
      expect(distinctSources(db, [`sosia:recording/${circlebackId}#turn=1`, "episode:circleback:cb-42"])).toBe(1);
      expect(distinctSources(db, [`sosia:recording/${rec.id}#turn=1`, `sosia:recording/${circlebackId}#turn=1`, orig.link])).toBe(3);
    });
  });
});

describe("consistency across job card, map, hardly shown and spans", () => {
  it("reports the exact same source count across job card, map, hardly shown and spans", () => {
    const home = freshHome();
    // 4 documents forming 3 distinct families:
    // - Family 1: Marlo's resume + tailored Moorhen Press version (0.73 shared runs)
    // - Family 2: Fresh Gullwing Ferries notes
    // - Family 3: Fresh Moorhen Press architecture notes
    const { a: resA, b: resB } = pairWithSharedRuns("consist", 100, 73);
    const d1 = addDocument(home, { name: "marlo-resume.txt", text: `${OWNER}\nSystems developer at Gullwing Ferries using Ledgerline.\n${resA}` }, { now: NOW });
    const d2 = addDocument(home, { name: "marlo-moorhen.txt", text: `${OWNER}\nSystems developer at Gullwing Ferries using Ledgerline.\n${resB}` }, { now: NOW });
    const d3 = addDocument(home, { name: "gullwing-log.txt", text: `${OWNER}\nGullwing Ferries Systems developer Ledgerline timetable migration.\n${makeWords("gw", 70).join(" ")}` }, { now: NOW });
    const d4 = addDocument(home, { name: "moorhen-spec.txt", text: `${OWNER}\nSystems developer at Gullwing Ferries maintained Ledgerline parser.\n${makeWords("mp", 70).join(" ")}` }, { now: NOW });
    const allDocs = [d1.link, d2.link, d3.link, d4.link];

    // Public LinkedIn export that does NOT mention Ledgerline so Ledgerline appears in hardlyShown.skills.
    addDocument(home, { name: "linkedin.zip", text: "LinkedIn export: Skills.csv\nName\nBrazing" }, { now: NOW });

    // Create Ledgerline skill (proof >= 2 via owner + document evidence, confirmed, 4 docs = 3 distinct sources -> strong!)
    // and Systems developer role at Gullwing Ferries with evidence from the exact same 4 documents.
    write(home, (db) => {
      const at = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, at);
      const role = upsertCareerNode({ kind: "role", name: "Systems developer", validFrom: "2009-04", validTo: "2012-08", confirmationState: "proposed" }, at);
      linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at" }, at);
      const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", fluencyTier: "proficient", confirmationState: "owner_confirmed" }, at);
      const edge = linkCareerNodes({ fromId: role.id, toId: skill.id, relation: "uses_skill", confirmationState: "owner_confirmed" }, at);
      for (const link of allDocs) {
        addCareerEvidence({ nodeId: role.id }, { sourceKind: "document", source: `${link}#line=2`, passage: "Systems developer at Gullwing Ferries using Ledgerline." }, at);
        addCareerEvidence({ nodeId: skill.id }, { sourceKind: "document", source: `${link}#line=2`, passage: "Used Ledgerline in production.", ownerConfirmed: true }, at);
        addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${link}#line=2`, passage: "Systems developer used Ledgerline.", ownerConfirmed: true }, at);
      }
      // Make skill proof 2 via an owner confirmation on one of the same sources (not adding a 4th source).
      // Wait: repo/owner evidence with a different source would add a 4th source; instead use an existing source or a recording on all three!
      sayYes(db, skill.id, { now: NOW });
      db.prepare("UPDATE career_evidence SET source_kind = 'owner' WHERE target = ? AND source = ?").run(`node:${skill.id}`, `${d3.link}#line=2`);
      holdEvidence(db);
      indexFacts(db);
    });

    read(home, (db) => {
      const expected = distinctSources(db, allDocs);
      expect(expected).toBe(3);

      // Job card (career-cards): Systems developer role line has 3 sources (NOT 4).
      const card = careerCards(db, { limit: 10 }).cards.find((c) => c.employer === "Gullwing Ferries")!;
      const roleLine = card.lines.find((l) => l.kind === "role" && l.name === "Systems developer")!;
      expect(roleLine.sources).toBe(expected);

      // Map (connections): both the role and the skill report 3 sources (NOT 4).
      const allThemes = themes(db);
      const mapRole = allThemes.find((t) => t.name === "Systems developer")!;
      const mapSkill = allThemes.find((t) => t.name === "Ledgerline")!;
      expect(mapRole.sources).toBe(expected);
      expect(mapSkill.sources).toBe(expected);

      // Hardly shown: Ledgerline reports 3 sources (NOT 4).
      const hs = hardlyShown(db, readHardlyShown(home));
      const hsSkill = hs.skills.find((s) => s.name === "Ledgerline")!;
      expect(hsSkill.sources).toBe(expected);

      // Spans: Ledgerline at Systems developer reports 3 sources (NOT 4).
      const span = spans(db).spans.find((s) => s.viaName === "Systems developer")!;
      expect(span.sources).toBe(expected);

      // All counts equal!
      expect(new Set([expected, roleLine.sources, mapRole.sources, mapSkill.sources, hsSkill.sources, span.sources]).size).toBe(1);
    });
  });

  it("refuses an answer with the old key as 'changed' when a new paper changes a line's source count", () => {
    const home = freshHome();
    // Start with A and C (disjoint => 2 sources on the line).
    const X = makeWords("kx", 20);
    const Y = makeWords("ky", 64);
    const Z = makeWords("kz", 64);
    const W = makeWords("kw", 20);
    const docA = addDocument(home, { name: "a.txt", text: `Systems developer at Gullwing Ferries. ${[...X, ...Y].join(" ")}` }, { now: NOW });
    const docC = addDocument(home, { name: "c.txt", text: `Systems developer at Gullwing Ferries. ${[...Z, ...W].join(" ")}` }, { now: NOW });

    const roleChange: Change = { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009", to: "2012" };
    suggest(home, { source: docA.link, change: roleChange, passage: "Systems developer at Gullwing Ferries." }, { now: NOW });
    suggest(home, { source: docC.link, change: roleChange, passage: "Systems developer at Gullwing Ferries." }, { now: NOW });

    const before = read(home, (db) => careerCards(db).cards.find((c) => c.employer === "Gullwing Ferries")!.lines.find((l) => l.name === "Systems developer")!);
    expect(before.sources).toBe(2);
    expect(before.ticked).toBe(true);

    // A bridging paper B arrives (no new suggestion on the line!): A~B and B~C collapses A and C into 1 family!
    addDocument(home, { name: "b.txt", text: [...Y, ...Z].join(" ") }, { now: NOW });

    const after = read(home, (db) => careerCards(db).cards.find((c) => c.employer === "Gullwing Ferries")!.lines.find((l) => l.name === "Systems developer")!);
    expect(after.sources).toBe(1);
    // D64 (rt-63): one clean source is ticked, while the key still changes because sources dropped from 2 to 1.
    expect(after.ticked).toBe(true);
    expect(after.key).not.toBe(before.key);

    // Answering with the old key must be refused as "changed" and leave suggestions waiting.
    const waitingBefore = read(home, (db) => listSuggestions(db, "waiting").length);
    const [res] = answerCard(home, { lines: [{ key: before.key, yes: true }] }, { now: NOW }).lines;
    expect(res).toMatchObject({ key: before.key, state: "changed" });
    expect(read(home, (db) => listSuggestions(db, "waiting"))).toHaveLength(waitingBefore);
  });

  it("drops a skill from 'Strong' when two of its three papers turn out to be tailored copies", () => {
    const home = freshHome();
    const { a, b } = pairWithSharedRuns("strong", 100, 73);
    const d1 = addDocument(home, { name: "cv-1.txt", text: a }, { now: NOW });
    const d2 = addDocument(home, { name: "cv-2.txt", text: b }, { now: NOW });
    const d3 = addDocument(home, { name: "fresh.txt", text: makeWords("fr", 70).join(" ") }, { now: NOW });

    write(home, (db) => {
      const at = { db, now: NOW };
      const skill = upsertCareerNode({ kind: "skill", name: "Kilncraft", confirmationState: "owner_confirmed" }, at);
      addCareerEvidence({ nodeId: skill.id }, { sourceKind: "owner", source: d1.link, passage: "Kilncraft", ownerConfirmed: true }, at);
      addCareerEvidence({ nodeId: skill.id }, { sourceKind: "document", source: d2.link, passage: "Kilncraft", ownerConfirmed: true }, at);
      addCareerEvidence({ nodeId: skill.id }, { sourceKind: "document", source: d3.link, passage: "Kilncraft", ownerConfirmed: true }, at);
      sayYes(db, skill.id, { now: NOW });
      indexFacts(db);
    });

    read(home, (db) => {
      const skill = themes(db).find((t) => t.name === "Kilncraft")!;
      // 3 documents, but only 2 distinct families -> no longer Strong (needs >= 3 sources).
      expect(skill.sources).toBe(2);
      expect(skill.strong).toBe(false);
    });
  });
});

describe("forget hygiene, template safety and performance", () => {
  it("invalidates cache eagerly on forget and retains nothing of a forgotten paper's text or page URL in memory", async () => {
    const home = freshHome();
    const addForgotten = async (): Promise<{ link: string; hash: string }> => {
      const sentinel = ["quince", "blossom", "forget", "sentinel", "987654"].join("");
      const urlHost = ["quince", "blossom", "forgotten", "host"].join("-");
      const text = `${sentinel} ${makeWords("fg", 60).join(" ")}`;
      const page = await addPage(home, `https://${urlHost}.example/secret-path`, {
        request: fakePageFetch(`<html><body><p>${text}</p></body></html>`),
        lookup: async () => PUBLIC_IP,
        now: NOW,
      });
      const hash = read(home, (db) => (db.prepare("SELECT hash FROM documents WHERE id = ?").get(page.id) as { hash: string }).hash);
      return { link: page.link, hash };
    };
    const { link: forgottenLink, hash: forgottenHash } = await addForgotten();

    read(home, (db) => {
      expect(familiesOf(db).has(forgottenHash)).toBe(true);
      expect(distinctSources(db, [forgottenLink])).toBe(1);
    });

    // Forget clears the distinct-sources cache eagerly (no follow-up familiesOf call needed to evict pageUrlToFamily).
    forget(home, forgottenLink);

    // Force GC and take a heap snapshot BEFORE constructing the search needles so the needles aren't on the stack.
    v8.setFlagsFromString("--expose-gc");
    const gc = vm.runInNewContext("gc") as () => void;
    gc();
    gc();
    const snapshot = v8.getHeapSnapshot();
    const chunks: string[] = [];
    snapshot.setEncoding("utf8");
    for (let chunk = snapshot.read() as string | null; chunk !== null; chunk = snapshot.read() as string | null) {
      chunks.push(chunk);
    }
    const textNeedle = ["quince", "blossom", "forget", "sentinel", "987654"].join("");
    const urlNeedle = ["quince", "blossom", "forgotten", "host"].join("-");
    let foundText = false;
    let foundUrl = false;
    let tail = "";
    const keep = Math.max(textNeedle.length, urlNeedle.length);
    for (const chunk of chunks) {
      const window = tail + chunk;
      if (window.includes(textNeedle)) foundText = true;
      if (window.includes(urlNeedle)) foundUrl = true;
      if (foundText && foundUrl) break;
      tail = window.slice(-keep);
    }
    expect(foundText).toBe(false);
    expect(foundUrl).toBe(false);

    read(home, (db) => {
      expect(familiesOf(db).has(forgottenHash)).toBe(false);
    });
  });

  it("does not collapse 50 papers from one template into one giant family", () => {
    const home = freshHome();
    // Shared invoice header (25 words) + footer (25 words) = 42 boilerplate runs, plus 70 unique words per invoice
    // (boilerplate < 50% so invoices stay distinct and prune the template across >20 families).
    // Also add 2 shorter invoices and 2 invoices with a minor coincidental phrase whose raw overlap >= 50%
    // to verify boilerplate pruning prevents false merges once the template is pruned.
    const header = makeWords("invhdr", 25).join(" ");
    const footer = makeWords("invftr", 25).join(" ");
    const links: string[] = [];
    write(home, (db) => {
      const insert = db.prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, NULL, ?, ?)");
      for (let i = 0; i < 50; i += 1) {
        const text = `${header} ${makeWords(`inv${i}x`, 70).join(" ")} ${footer}`;
        const hash = createHash("sha256").update(text).digest("hex");
        const id = Number(insert.run(`invoice-${i}.txt`, hash, text, NOW).lastInsertRowid);
        links.push(`sosia:document/${id}`);
      }
      // 2 shorter invoices (raw overlap with boilerplate 42/76 = 55% >= 50%, but non-boilerplate < 40 runs).
      for (let i = 0; i < 2; i += 1) {
        const text = `${header} ${makeWords(`shortinv${i}`, 30).join(" ")} ${footer}`;
        const hash = createHash("sha256").update(text).digest("hex");
        links.push(`sosia:document/${Number(insert.run(`short-invoice-${i}.txt`, hash, text, NOW).lastInsertRowid)}`);
      }
      // 2 invoices sharing template (42 runs) + 14-word coincidental phrase (10 runs) + 46 unique words
      // (raw overlap 52/102 = 51% >= 50%, but non-boilerplate overlap is 10/60 = 17% < 50%).
      const phrase = makeWords("coinc", 14).join(" ");
      for (let i = 0; i < 2; i += 1) {
        const text = `${header} ${phrase} ${makeWords(`pairinv${i}`, 46).join(" ")} ${footer}`;
        const hash = createHash("sha256").update(text).digest("hex");
        links.push(`sosia:document/${Number(insert.run(`phrase-invoice-${i}.txt`, hash, text, NOW).lastInsertRowid)}`);
      }
    });

    read(home, (db) => {
      const fams = familiesOf(db);
      const counts = new Map<number, number>();
      for (const fam of fams.values()) counts.set(fam, (counts.get(fam) ?? 0) + 1);
      const largest = Math.max(...counts.values());
      expect(largest).toBe(1);
      expect(distinctSources(db, links)).toBe(54);
    });
  });

  it("does not collapse 600 papers from one template into a family of everything and finishes within 1 s", () => {
    const home = freshHome();
    const header = makeWords("allhdr", 25).join(" ");
    const footer = makeWords("allftr", 25).join(" ");
    const links: string[] = [];
    write(home, (db) => {
      const insert = db.prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, NULL, ?, ?)");
      for (let i = 0; i < 600; i += 1) {
        const text = `${header} ${makeWords(`one${i}z`, 70).join(" ")} ${footer}`;
        const hash = createHash("sha256").update(text).digest("hex");
        const id = Number(insert.run(`template-${i}.txt`, hash, text, NOW).lastInsertRowid);
        links.push(`sosia:document/${id}`);
      }
    });

    const t0 = performance.now();
    const count = read(home, (db) => {
      const fams = familiesOf(db);
      const sizes = new Map<number, number>();
      for (const fam of fams.values()) sizes.set(fam, (sizes.get(fam) ?? 0) + 1);
      expect(Math.max(...sizes.values())).toBe(1);
      return distinctSources(db, links);
    });
    expect(count).toBe(600);
    expect(performance.now() - t0).toBeLessThanOrEqual(1000);
  });

  it("counts 600 made-up papers (including 50 template papers) in at most 1 s, and a second call hits cache without recomputing", () => {
    const home = freshHome();
    const header = makeWords("tmpl600h", 25).join(" ");
    const footer = makeWords("tmpl600f", 25).join(" ");
    const { a: pairA, b: pairB } = pairWithSharedRuns("tailored600", 120, 90);
    const links: string[] = [];

    write(home, (db) => {
      const insert = db.prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, NULL, ?, ?)");
      // 50 template papers (shared header + footer + distinct body)
      for (let i = 0; i < 50; i += 1) {
        const text = `${header} ${makeWords(`t${i}q`, 70).join(" ")} ${footer}`;
        const hash = createHash("sha256").update(text).digest("hex");
        links.push(`sosia:document/${Number(insert.run(`tpl-${i}.txt`, hash, text, NOW).lastInsertRowid)}`);
      }
      // 1 tailored pair
      for (const [idx, text] of [pairA, pairB].entries()) {
        const hash = createHash("sha256").update(text).digest("hex");
        links.push(`sosia:document/${Number(insert.run(`res-${idx}.txt`, hash, text, NOW).lastInsertRowid)}`);
      }
      // 548 distinct papers (~200 words each)
      for (let i = 0; i < 548; i += 1) {
        const text = makeWords(`p${i}v`, 200).join(" ");
        const hash = createHash("sha256").update(text).digest("hex");
        links.push(`sosia:document/${Number(insert.run(`paper-${i}.txt`, hash, text, NOW).lastInsertRowid)}`);
      }
    });

    const statsBefore = distinctSourcesStats();
    const t0 = performance.now();
    const firstCount = read(home, (db) => distinctSources(db, links));
    const firstMs = performance.now() - t0;
    const statsAfterFirst = distinctSourcesStats();

    expect(firstCount).toBe(599); // 600 papers with 1 tailored pair = 599 families
    expect(firstMs).toBeLessThanOrEqual(1000);
    expect(statsAfterFirst.computes).toBe(statsBefore.computes + 1);

    // Second call (even on a brand-new DB connection, like a second card request) hits cache with zero recomputation.
    const t1 = performance.now();
    const secondCount = read(home, (db) => distinctSources(db, links));
    const secondMs = performance.now() - t1;
    const statsAfterSecond = distinctSourcesStats();

    expect(secondCount).toBe(599);
    expect(secondMs).toBeLessThan(100);
    expect(statsAfterSecond.computes).toBe(statsAfterFirst.computes);
    expect(statsAfterSecond.hits).toBeGreaterThan(statsAfterFirst.hits);
  });
});

describe("onOneSource", () => {
  it("lists active auto_accepts rows whose sources now belong to one family without mutating the database", () => {
    const home = freshHome();
    const { a: resA, b: resB } = pairWithSharedRuns("auto", 100, 73);
    const d1 = addDocument(home, { name: "cv-a.txt", text: resA }, { now: NOW });
    const d2 = addDocument(home, { name: "cv-b.txt", text: resB }, { now: NOW });
    const d3 = addDocument(home, { name: "fresh.txt", text: makeWords("autofr", 80).join(" ") }, { now: NOW });

    let acceptSameFamily = 0;
    let acceptTwoFamilies = 0;
    let acceptUndone = 0;

    write(home, (db) => {
      const at = { db, now: NOW };
      const passId = Number(
        db
          .prepare("INSERT INTO auto_passes (started_at, finished_at, level, rule_version, accepted_count, status, pid) VALUES (?, ?, 'careful', '1', 3, 'done', 1)")
          .run(NOW, NOW).lastInsertRowid,
      );
      const n1 = upsertCareerNode({ kind: "role", name: "Systems developer" }, at);
      const n2 = upsertCareerNode({ kind: "role", name: "Senior developer" }, at);
      const n3 = upsertCareerNode({ kind: "role", name: "Lead developer" }, at);

      const insSug = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, state, made_at, decided_at, sources, accepted_by) VALUES (?, ?, ?, ?, 'yes', ?, ?, ?, 'auto')");
      const s1 = Number(insSug.run(d1.link, JSON.stringify({ do: "fact", kind: "role", name: "Systems developer" }), "Systems developer", "fp-1", NOW, NOW, JSON.stringify([{ source: d1.link, passage: "p1" }, { source: d2.link, passage: "p2" }])).lastInsertRowid);
      const s2 = Number(insSug.run(d1.link, JSON.stringify({ do: "fact", kind: "role", name: "Senior developer" }), "Senior developer", "fp-2", NOW, NOW, JSON.stringify([{ source: d1.link, passage: "p1" }, { source: d3.link, passage: "p3" }])).lastInsertRowid);
      const s3 = Number(insSug.run(d1.link, JSON.stringify({ do: "fact", kind: "role", name: "Lead developer" }), "Lead developer", "fp-3", NOW, NOW, JSON.stringify([{ source: d1.link, passage: "p1" }, { source: d2.link, passage: "p2" }])).lastInsertRowid);

      const ev1 = addCareerEvidence({ nodeId: n1.id }, { sourceKind: "document", source: d1.link, passage: "p1" }, at);
      const ev2 = addCareerEvidence({ nodeId: n1.id }, { sourceKind: "document", source: d2.link, passage: "p2" }, at);
      const ev3 = addCareerEvidence({ nodeId: n2.id }, { sourceKind: "document", source: d1.link, passage: "p1" }, at);
      const ev4 = addCareerEvidence({ nodeId: n2.id }, { sourceKind: "document", source: d3.link, passage: "p3" }, at);

      const insAuto = db.prepare("INSERT INTO auto_accepts (pass_id, line_kind, target, made, added, open_dates, sources_count, accepted_at, state) VALUES (?, 'role', ?, 1, ?, '[]', 2, ?, ?)");
      const insLink = db.prepare("INSERT INTO auto_accept_suggestions (accept_id, suggestion_id) VALUES (?, ?)");

      acceptSameFamily = Number(insAuto.run(passId, `node:${n1.id}`, JSON.stringify([ev1.id, ev2.id]), NOW, "active").lastInsertRowid);
      insLink.run(acceptSameFamily, s1);

      acceptTwoFamilies = Number(insAuto.run(passId, `node:${n2.id}`, JSON.stringify([ev3.id, ev4.id]), NOW, "active").lastInsertRowid);
      insLink.run(acceptTwoFamilies, s2);

      acceptUndone = Number(insAuto.run(passId, `node:${n3.id}`, "[]", NOW, "undone").lastInsertRowid);
      insLink.run(acceptUndone, s3);
    });

    const bytesBefore = fs.readFileSync(twinDbPath(home));
    const found = read(home, (db) => onOneSource(db));
    const bytesAfter = fs.readFileSync(twinDbPath(home));

    expect(found).toEqual([acceptSameFamily]);
    expect(found).not.toContain(acceptTwoFamilies);
    expect(found).not.toContain(acceptUndone);
    expect(bytesAfter.equals(bytesBefore)).toBe(true);
  });
});
