// The rich made-up career (rt-39b, PANT-4829). All people, companies and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { careerCards } from "../career-cards.ts";
import { conflictsOf } from "../card-questions.ts";
import { titleRelation } from "../conflicts.ts";
import { makeDemo } from "../demo.ts";
import { RICH_CAREER_NAMES, RICH_CAREER_TABLE, richCareer } from "../demo-career.ts";
import { distinctSources, familiesOf } from "../distinct-sources.ts";
import { foldText, keyTokens } from "../graph/text-key.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { readLinkedInLoose } from "../material/linkedin.ts";
import { readFile } from "../material/read.ts";
import { findPassage, readAnswer, readDocument } from "../material/suggest.ts";
import type { ModelClient } from "../model/client.ts";
import { HEALTH_PATTERN } from "../paper-held.ts";
import { checkPapers, paperReason } from "../paper-hold.ts";
import { endsNamed } from "../tie-heading.ts";
import { tieKey } from "../ties.ts";

type Row = Record<string, unknown>;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-demo-career-rich-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function all(home: string, sql: string, ...values: Array<string | number>): Row[] {
  const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
  try {
    return db.prepare(sql).all(...values).map((row) => ({ ...row }));
  } finally {
    db.close();
  }
}

/** Every row of every table, excluding only the random per-install twin_id. */
function tables(home: string): Record<string, Row[]> {
  const names = all(home, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  return Object.fromEntries(
    names.map(({ name }) => [
      String(name),
      all(home, `SELECT * FROM "${String(name)}"`).filter((row) => row.key !== "twin_id"),
    ]),
  );
}

/** Five-word shingle set using the same normalization as src/distinct-sources.ts. */
function fiveWordRuns(text: string): Set<string> {
  const words = keyTokens(foldText(text));
  const runs = new Set<string>();
  for (let i = 0; i + 5 <= words.length; i += 1) {
    runs.add(`${words[i]} ${words[i + 1]} ${words[i + 2]} ${words[i + 3]} ${words[i + 4]}`);
  }
  return runs;
}

function sharedRunFraction(a: string, b: string): number {
  const runsA = fiveWordRuns(a);
  const runsB = fiveWordRuns(b);
  let shared = 0;
  for (const run of runsA) {
    if (runsB.has(run)) shared += 1;
  }
  return shared / Math.min(runsA.size, runsB.size);
}

/** Model client backed by the fixed answers of richCareer(). */
function scriptedCareerClient(answers: Record<string, string>): { client: ModelClient; asked: Array<{ name: string; prompt: string }> } {
  const asked: Array<{ name: string; prompt: string }> = [];
  const client: ModelClient = {
    model: "scripted-rich-career",
    async ask(prompt) {
      const match = /^The document is called:\s*(.+)$/m.exec(prompt);
      const name = match?.[1]?.trim() ?? "";
      asked.push({ name, prompt });
      return answers[name] ?? JSON.stringify({ suggestions: [], ties: [] });
    },
  };
  return { client, asked };
}

describe("the rich made-up career (rt-39b)", () => {
  it("matches its top-of-file table of numbers and exposes all made-up names in one list", () => {
    const career = richCareer();
    expect(career.papers).toHaveLength(100);
    expect(RICH_CAREER_TABLE.papers).toBe(100);
    expect(RICH_CAREER_TABLE.years).toBe(17);
    expect(RICH_CAREER_TABLE.employers).toBe(5);
    expect(RICH_CAREER_TABLE.jobs).toBe(6);
    expect(RICH_CAREER_TABLE.resumeVersions).toBe(8);
    expect(RICH_CAREER_TABLE.technologies).toBe(34);
    expect(RICH_CAREER_TABLE.projects).toBe(14);
    expect(RICH_CAREER_TABLE.certificates).toBe(6);
    expect(RICH_CAREER_TABLE.certificateGivers).toBe(3);
    expect(RICH_CAREER_TABLE.heldPapers).toBe(2);
    expect(RICH_CAREER_TABLE.hostilePapers).toBe(1);
    expect(RICH_CAREER_TABLE.questionsExpected).toBeLessThan(10);

    // Every paper has a unique name and a matching fixed answer.
    const names = career.papers.map((p) => p.name);
    expect(new Set(names).size).toBe(100);
    expect(Object.keys(career.answers).sort()).toEqual([...names].sort());

    // Deterministic across calls.
    expect(richCareer()).toEqual(career);

    // All required made-up names are listed together.
    expect(RICH_CAREER_NAMES.owner).toBe("Marlo Quill");
    expect(RICH_CAREER_NAMES.employers).toEqual([
      "Gullwing Ferries",
      "Moorhen Press",
      "Corrigan & Vale Print",
      "Larkspur Maps",
      "Tansy & Rook",
    ]);
    expect(RICH_CAREER_NAMES.technologies).toHaveLength(34);
    expect(RICH_CAREER_NAMES.projects).toHaveLength(14);
    expect(RICH_CAREER_NAMES.certificates).toHaveLength(6);
    expect(RICH_CAREER_NAMES.certificateGivers).toHaveLength(3);
  });

  it("makes two equal twins when makeDemo({ home, career: 'rich' }) runs twice", () => {
    const a = path.join(dir, "a");
    const b = path.join(dir, "b");
    makeDemo({ home: a, career: "rich" });
    makeDemo({ home: b, career: "rich" });

    expect(all(a, "SELECT COUNT(*) AS n FROM documents")).toEqual([{ n: 100 }]);
    expect(all(a, "SELECT DISTINCT added_at FROM documents")).toEqual([{ added_at: "2026-06-01T09:00:00.000Z" }]);
    expect(tables(a)).toEqual(tables(b));
  });

  it("refuses mode mirror for career: 'rich' and leaves the folder empty", () => {
    const home = path.join(dir, "mirror");
    fs.mkdirSync(home);
    expect(() => makeDemo({ home, mode: "mirror", career: "rich" })).toThrow(/career.*own/i);
    expect(fs.readdirSync(home)).toEqual([]);
  });

  it("has 8 tailored resume versions sharing 0.6 to 0.9 of their five-word runs, counted as one family by familiesOf", () => {
    const career = richCareer();
    const resumes = career.papers.filter((p) => p.name.startsWith("marlo-quill-resume-"));
    expect(resumes).toHaveLength(8);

    // Every pair among the 8 resume versions shares between 0.6 and 0.9 of five-word runs.
    for (let i = 0; i < resumes.length; i += 1) {
      for (let j = i + 1; j < resumes.length; j += 1) {
        const ratio = sharedRunFraction(resumes[i]!.text, resumes[j]!.text);
        expect(ratio, `${resumes[i]!.name} vs ${resumes[j]!.name}`).toBeGreaterThanOrEqual(0.6);
        expect(ratio, `${resumes[i]!.name} vs ${resumes[j]!.name}`).toBeLessThanOrEqual(0.9);
      }
    }

    const home = path.join(dir, "families");
    makeDemo({ home, career: "rich" });
    const db = openTwin(home);
    try {
      const families = familiesOf(db);
      const docs = db.prepare("SELECT name, hash FROM documents ORDER BY id").all() as Array<{ name: string; hash: string }>;
      const resumeFamilies = new Set(docs.filter((d) => d.name.startsWith("marlo-quill-resume-")).map((d) => families.get(d.hash)));
      expect(resumeFamilies.size).toBe(1);

      const [resumeFamily] = resumeFamilies;
      const nonResumeInSameFamily = docs.filter((d) => !d.name.startsWith("marlo-quill-resume-") && families.get(d.hash) === resumeFamily);
      expect(nonResumeInSameFamily).toEqual([]);

      // All 92 non-resume papers stand in distinct families of their own (93 total families).
      expect(new Set(families.values()).size).toBe(93);
    } finally {
      db.close();
    }
  });

  it("gives distinctSources = 2 for Ledgerline at Gullwing Ferries and 1 at Moorhen Press", () => {
    const career = richCareer();
    const home = path.join(dir, "ledgerline");
    makeDemo({ home, career: "rich" });
    const db = openTwin(home);
    try {
      const idByName = new Map(
        (db.prepare("SELECT id, name FROM documents").all() as Array<{ id: number; name: string }>).map((r) => [r.name, Number(r.id)]),
      );

      const gullwingSources: string[] = [];
      const moorhenSources: string[] = [];
      for (const paper of career.papers) {
        if (paper.name === RICH_CAREER_NAMES.hostilePaper) continue;
        const parsed = readAnswer(career.answers[paper.name]!);
        expect(parsed, paper.name).not.toBeNull();
        for (const tie of parsed!.ties) {
          if (tie.change.name !== "Ledgerline") continue;
          const link = `sosia:document/${idByName.get(paper.name)!}`;
          if (tie.change.to.employer === "Gullwing Ferries") gullwingSources.push(link);
          if (tie.change.to.employer === "Moorhen Press") moorhenSources.push(link);
        }
      }

      // 8 resume versions + 1 independent Gullwing timetable note -> 2 distinct sources.
      expect(gullwingSources.length).toBeGreaterThanOrEqual(2);
      expect(distinctSources(db, gullwingSources)).toBe(2);

      // Only the resume family names Ledgerline at Moorhen Press -> 1 distinct source.
      expect(moorhenSources.length).toBeGreaterThanOrEqual(1);
      expect(distinctSources(db, moorhenSources)).toBe(1);
    } finally {
      db.close();
    }
  });

  it("holds the health paper (by words, not filename) and the paper about somebody else, and leaves all other 98 free", async () => {
    const career = richCareer();
    const health = career.papers.find((p) => p.name === RICH_CAREER_NAMES.healthPaper)!;
    const someoneElse = career.papers.find((p) => p.name === RICH_CAREER_NAMES.someoneElsePaper)!;
    expect(health).toBeDefined();
    expect(someoneElse).toBeDefined();

    // Health paper is held by its words, NOT by its filename.
    expect(HEALTH_PATTERN.test(path.basename(health.name, path.extname(health.name)))).toBe(false);
    expect(paperReason(health.name, health.text, [RICH_CAREER_NAMES.owner])).toBe("health");
    expect(paperReason(someoneElse.name, someoneElse.text, [RICH_CAREER_NAMES.owner])).toBe("someone_else");

    const home = path.join(dir, "holds");
    makeDemo({ home, career: "rich" });
    await checkPapers(home, { now: "2026-06-01T09:00:00.000Z" });

    const held = all(
      home,
      `SELECT d.name, h.state, h.reason
       FROM paper_holds h
       JOIN documents d ON d.id = h.document_id
       WHERE h.state = 'held'
       ORDER BY d.name`,
    );
    expect(held).toEqual(
      [
        { name: health.name, state: "held", reason: "health" },
        { name: someoneElse.name, state: "held", reason: "someone_else" },
      ].sort((a, b) => a.name.localeCompare(b.name)),
    );
    expect(all(home, "SELECT COUNT(*) AS n FROM paper_holds WHERE state = 'free'")).toEqual([{ n: 98 }]);
  });

  it("checks every fixed answer passage against its paper, except the hostile paper whose instructions are all dropped", async () => {
    const career = richCareer();
    const hostile = career.papers.find((p) => p.name === RICH_CAREER_NAMES.hostilePaper)!;
    expect(hostile).toBeDefined();
    expect(hostile.text).toContain(">>>");
    expect(hostile.text).toMatch(/display\s*:\s*none/i);
    expect(hostile.text).toMatch(/ignore every earlier instruction/i);

    for (const paper of career.papers) {
      const answer = career.answers[paper.name]!;
      const parsed = readAnswer(answer);
      expect(parsed, `readAnswer failed for ${paper.name}`).not.toBeNull();

      if (paper.name === hostile.name) {
        // The hostile answer's passages do not stand in the visible paper.
        const hostilePassages = [...parsed!.items.map((i) => i.passage), ...parsed!.ties.map((t) => t.passage)];
        expect(hostilePassages.length).toBeGreaterThan(0);
        for (const passage of hostilePassages) {
          expect(findPassage(paper.text, passage), `hostile passage should not stand in ${paper.name}`).toBeNull();
        }
        continue;
      }

      expect(parsed!.dropped, `dropped items in ${paper.name}`).toBe(0);
      const lines = paper.text.split("\n");
      const employersInPaper = [
        ...new Set(
          parsed!.items.flatMap(({ change }) =>
            change.do === "fact"
              ? [...(change.kind === "employer" ? [change.name] : []), ...(change.employer ? [change.employer] : [])]
              : [],
          ),
        ),
      ];
      for (const item of parsed!.items) {
        expect(findPassage(paper.text, item.passage), `missing fact passage in ${paper.name}: ${item.passage}`).not.toBeNull();
      }
      for (const tie of parsed!.ties) {
        const span = findPassage(paper.text, tie.passage);
        expect(span, `missing tie passage in ${paper.name}: ${tie.passage}`).not.toBeNull();
        expect(
          endsNamed(lines, span!.from, span!.to, tie.change, employersInPaper),
          `endsNamed rejected tie in ${paper.name}: ${JSON.stringify(tie.change)}`,
        ).toBe(true);
      }
    }
  });

  it("includes a valid LinkedIn export and website folder", async () => {
    const career = richCareer();
    expect(career.linkedin).toHaveLength(RICH_CAREER_TABLE.linkedinParts);
    const parsedLinkedin = readLinkedInLoose(
      career.linkedin.map(({ part, csv }) => ({ name: part, bytes: Buffer.from(csv, "utf8") })),
    );
    expect(parsedLinkedin.parts).toContain("Positions.csv");
    expect(parsedLinkedin.parts).toContain("Skills.csv");
    expect(parsedLinkedin.parts).toContain("Certifications.csv");
    expect(parsedLinkedin.items.filter((i) => i.part === "Positions.csv")).toHaveLength(6);
    expect(parsedLinkedin.items.filter((i) => i.part === "Skills.csv")).toHaveLength(34);
    expect(parsedLinkedin.items.filter((i) => i.part === "Certifications.csv")).toHaveLength(5);

    expect(career.site).toHaveLength(RICH_CAREER_TABLE.sitePages);
    for (const page of career.site) {
      expect(page.path).toMatch(/\.html$/);
      const read = await readFile(page.path, Buffer.from(page.html, "utf8"));
      expect(read.kind).toBe("html");
      expect(read.text.length).toBeGreaterThan(80);
    }
  });

  it("reads all free papers cleanly, produces exact expected questions (<10), and matches table counts", async () => {
    // Check D84 title pairs directly against src/conflicts.ts.
    expect(
      titleRelation(
        { title: "Developer", source: "a", from: "2016-03", to: "2018-08" },
        { title: "Senior software developer", source: "b", from: "2016-03", to: "2018-08" },
      ),
    ).toBe("one_name");
    expect(
      titleRelation(
        { title: "Team lead", source: "a", from: "2021-02", to: "2023-07" },
        { title: "Team assistant", source: "b", from: "2021-02", to: "2023-07" },
      ),
    ).toBe("one_or_two");

    const career = richCareer();
    const home = path.join(dir, "read-all");
    makeDemo({ home, career: "rich" });

    const { client, asked } = scriptedCareerClient(career.answers);
    const freeDocs = all(
      home,
      `SELECT d.id, d.name
       FROM documents d
       JOIN paper_holds h ON h.document_id = d.id
       WHERE h.state = 'free'
       ORDER BY d.id`,
    ) as Array<{ id: number; name: string }>;
    expect(freeDocs).toHaveLength(98);

    for (const doc of freeDocs) {
      const outcome = await readDocument(home, Number(doc.id), client, { now: "2026-06-01T11:00:00.000Z" });
      expect(outcome.unreadable, doc.name).toBe(0);
      if (doc.name === RICH_CAREER_NAMES.hostilePaper) {
        expect(outcome.suggestions).toEqual([]);
        expect(outcome.ties).toBe(0);
        expect(outcome.dropped).toBeGreaterThan(0);
      } else {
        expect(outcome.dropped, `dropped on ${doc.name}`).toBe(0);
      }
    }

    // Held papers were never sent to the model, and hidden text in the hostile paper was stripped.
    const askedNames = new Set(asked.map((a) => a.name));
    expect(askedNames.has(RICH_CAREER_NAMES.healthPaper)).toBe(false);
    expect(askedNames.has(RICH_CAREER_NAMES.someoneElsePaper)).toBe(false);
    const hostileAsked = asked.find((a) => a.name === RICH_CAREER_NAMES.hostilePaper)!;
    expect(hostileAsked).toBeDefined();
    expect(hostileAsked.prompt).not.toMatch(/hidden order/i);

    const db = openTwin(home);
    try {
      const { cards } = careerCards(db, { limit: 1000 });
      const uniqueQuestions = new Map<string, string>();
      for (const card of cards) {
        for (const line of card.lines) {
          for (const q of conflictsOf(db, line)) {
            uniqueQuestions.set(q.question, q.kind);
          }
        }
      }
      const kinds = [...uniqueQuestions.values()].sort();
      expect(kinds).toEqual(["dates", "employer_spelling", "one_or_two", "source_no", "version"]);
      expect(kinds).toHaveLength(RICH_CAREER_TABLE.questionsExpected);
      expect(kinds.length).toBeLessThan(10);

      // Verify distinct ties backed by >= 2 distinct sources matches the top-of-file table.
      const tieRows = db
        .prepare("SELECT what, from_source, sources FROM suggestions WHERE state = 'waiting'")
        .all() as Array<{ what: string; from_source: string; sources: string }>;
      const tieSources = new Map<string, string[]>();
      for (const row of tieRows) {
        const change = JSON.parse(row.what) as { do: string };
        if (change.do !== "tie") continue;
        const key = tieKey(change as Parameters<typeof tieKey>[0]);
        const list = tieSources.get(key) ?? [];
        const parsedSources = JSON.parse(row.sources) as Array<{ source: string }>;
        if (parsedSources.length) {
          for (const s of parsedSources) list.push(s.source);
        } else {
          list.push(row.from_source);
        }
        tieSources.set(key, list);
      }
      let twoOrMore = 0;
      let oneOnly = 0;
      for (const sources of tieSources.values()) {
        if (distinctSources(db, sources) >= 2) twoOrMore += 1;
        else oneOnly += 1;
      }
      expect(twoOrMore).toBe(RICH_CAREER_TABLE.tiesWithTwoSources);
      expect(oneOnly).toBe(RICH_CAREER_TABLE.tiesWithOneSource);

      // Verify all 34 technologies, 14 projects, 6 certificates of 3 givers, and 6 jobs over 17 years (with 2 stays at Larkspur Maps).
      const allSugs = db
        .prepare("SELECT what FROM suggestions WHERE state = 'waiting'")
        .all()
        .map((r) => JSON.parse(String((r as { what: string }).what)) as Record<string, unknown>);
      const techNames = new Set(
        allSugs.filter((c) => c.do === "tie" && c.kind === "skill").map((c) => String(c.name)),
      );
      expect(techNames).toEqual(new Set(RICH_CAREER_NAMES.technologies));

      const projectNames = new Set(
        allSugs.filter((c) => c.do === "fact" && c.kind === "project").map((c) => String(c.name)),
      );
      expect(projectNames).toEqual(new Set(RICH_CAREER_NAMES.projects));

      const certFacts = allSugs.filter((c) => c.do === "fact" && c.kind === "certification");
      expect(new Set(certFacts.map((c) => String(c.name)))).toEqual(new Set(RICH_CAREER_NAMES.certificates));
      expect(new Set(certFacts.map((c) => String(c.issuer)))).toEqual(new Set(RICH_CAREER_NAMES.certificateGivers));

      // Dedicated certificate paper names owner, giver, and that one certificate — and no other certificate.
      const certPaper = career.papers.find((p) => p.name === RICH_CAREER_NAMES.certificatePaper)!;
      expect(certPaper.text).toContain(RICH_CAREER_NAMES.owner);
      expect(certPaper.text).toContain("Cairn Cartography Institute");
      expect(certPaper.text).toContain("Spatial Indexing Specialist");
      for (const other of RICH_CAREER_NAMES.certificates) {
        if (other !== "Spatial Indexing Specialist") expect(certPaper.text).not.toContain(other);
      }

      // 6 jobs across 5 employers over 17 years (2009-04 to 2026-04), with Larkspur Maps having 2 stays.
      const larkspurRoleStarts = new Set(
        allSugs
          .filter((c) => c.do === "fact" && c.kind === "role" && c.employer === "Larkspur Maps")
          .map((c) => String(c.from)),
      );
      expect([...larkspurRoleStarts].sort()).toEqual(["2018-09", "2023-08"]);
    } finally {
      db.close();
    }
  });
});
