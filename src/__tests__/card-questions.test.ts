// Card questions and their answers (story rt-64b, PANT-4858).
// Every person, firm, certificate and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { answerCard, careerCards, type CareerCard, type CareerLine } from "../career-cards.ts";
import { answerQuestion, answersShown, CardQuestionError, conflictsOf, openQuestions, takeBackAnswer, type Question } from "../card-questions.ts";
import { makeDemo } from "../demo.ts";
import { forget } from "../forget.ts";
import { careerNodeKey } from "../graph/index.ts";
import { addCareerEvidence, getCareerNode, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { openTwin } from "../home.ts";
import { opened } from "../opened.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { addDocument, addOwnFact, suggest, takeBack, write, type Change } from "../record.ts";
import { joinFacts } from "../join.ts";
import { freeKey } from "../suggestion-identity.ts";
import { putTie } from "./tie-rows.ts";

const NOW = "2026-07-01T10:00:00.000Z";
const AT = { now: NOW };

let root: string;
let home: string;
let seq = 0;

const fresh = (): string => {
  const dir = path.join(root, `twin-${++seq}`);
  makeDemo({ home: dir });
  write(dir, (db) => {
    db.exec("DELETE FROM suggestions; DELETE FROM career_evidence; DELETE FROM career_edges; DELETE FROM career_nodes; DELETE FROM find_index;");
  });
  return dir;
};

const read = <T>(work: (db: DatabaseSync) => T): T => {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
};

const paper = (text?: string, name?: string): { id: number; link: string } => {
  const n = ++seq;
  return addDocument(home, { name: name ?? `paper-${n}.txt`, text: text ?? `Unique paper ${n} about made-up work.` }, AT);
};

const say = (source: string, change: Extract<Change, { do: "fact" }>, passage?: string): number => {
  const docId = Number(/document\/(\d+)/.exec(source)?.[1] ?? 0);
  const docText = docId
    ? read((db) => (db.prepare("SELECT text FROM documents WHERE id = ?").get(docId) as { text: string } | undefined)?.text)
    : undefined;
  const text = passage && (!docText || docText.includes(passage)) ? passage : docText ?? passage ?? `${change.name} (${change.from ?? ""}..${change.to ?? ""})`;
  const res = suggest(home, { source, change, passage: text }, AT);
  if (res === "refused") throw new Error(`suggest refused for ${change.name} from ${source}`);
  return read((db) => (db.prepare("SELECT MAX(id) AS id FROM suggestions").get() as { id: number }).id);
};

const role = (source: string, name: string, employer: string, from?: string, to?: string, passage?: string): number =>
  say(source, { do: "fact", kind: "role", name, employer, ...(from ? { from } : {}), ...(to ? { to } : {}) }, passage);

const cards = (): CareerCard[] => read((db) => careerCards(db, { limit: 100 }).cards);
const card = (employer: string): CareerCard => {
  const found = cards().find((c) => c.employer === employer);
  if (!found) throw new Error(`No card for ${employer}; got ${cards().map((c) => c.employer).join(", ")}`);
  return found;
};
const roleLines = (employer: string): CareerLine[] => card(employer).lines.filter((l) => l.kind === "role");
const line = (employer: string, name: string): CareerLine => {
  const found = card(employer).lines.find((l) => l.name === name);
  if (!found) throw new Error(`No line ${name} on ${employer}`);
  return found;
};
const questionsFor = (l: CareerLine): Question[] => read((db) => conflictsOf(db, l));
/** The choice with that label, as the owner picks it. */
const pick = (q: Question, label: string): string => q.choices.find((c) => c.label === label)!.choice;

interface AnswerRow {
  question: string;
  kind: string;
  about: string | null;
  answer: string | null;
  suggestion_ids: string;
  undo: string | null;
  state: string;
  answered_at: string;
}
const allAnswerRows = (): AnswerRow[] =>
  read((db) => db.prepare("SELECT * FROM question_answers ORDER BY question").all() as unknown as AnswerRow[]);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-card-questions-"));
  home = fresh();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("dates: conflict table and answering", () => {
  it("asks nothing for 2019 and March 2019 and shows 2019-03", () => {
    role(paper().link, "Systems developer", "Gullwing Ferries", "2019", "2021");
    role(paper().link, "Systems developer", "Gullwing Ferries", "2019-03", "2021");
    const l = line("Gullwing Ferries", "Systems developer");
    expect(l.from).toEqual([{ at: "2019-03", sources: 2 }]);
    expect(l.question).toBeUndefined();
    expect(l.ticked).toBe(true);
    expect(questionsFor(l)).toEqual([]);
  });

  it("asks nothing for March 2019 and May 2019 and shows 2019", () => {
    role(paper().link, "Systems developer", "Gullwing Ferries", "2019-03", "2021");
    role(paper().link, "Systems developer", "Gullwing Ferries", "2019-05", "2021");
    const l = line("Gullwing Ferries", "Systems developer");
    expect(l.from).toEqual([{ at: "2019", sources: 2 }]);
    expect(l.question).toBeUndefined();
    expect(l.ticked).toBe(true);
    expect(questionsFor(l)).toEqual([]);
  });

  it("asks one dates question for 2008 vs 2009 with two choices, places, no tick, and saves s<id> with zero paper words", () => {
    const p1 = paper("First ledger says Systems developer at Gullwing Ferries from 2008.", "ledger-one.txt");
    const p2 = paper("Second dossier says Systems developer at Gullwing Ferries from 2009.", "dossier-two.txt");
    const s1 = role(`${p1.link}#line=1`, "Systems developer", "Gullwing Ferries", "2008", "2011", "Started in 2008 at Gullwing");
    const s2 = role(`${p2.link}#line=1`, "Systems developer", "Gullwing Ferries", "2009", "2011", "Started in 2009 at Gullwing");

    const before = line("Gullwing Ferries", "Systems developer");
    expect(before.ticked).toBe(false);
    expect(before.question).toEqual(expect.any(String));

    const qs = questionsFor(before);
    expect(qs).toHaveLength(1);
    const q = qs[0]!;
    expect(q.kind).toBe("dates");
    expect(q.print).toBe(before.key);
    expect(q.question).toBe(before.question);
    expect(q.choices).toHaveLength(2);
    const c1 = q.choices.find((c) => c.label === "2008")!;
    const c2 = q.choices.find((c) => c.label === "2009")!;
    expect(c1).toBeDefined();
    expect(c2).toBeDefined();
    expect(c1.label).toContain("2008");
    expect(c2.label).toContain("2009");
    expect(c1.sources.map((p) => p.link)).toEqual([`${p1.link}#line=1`]);
    expect(c2.sources.map((p) => p.link)).toEqual([`${p2.link}#line=1`]);

    // Answer with the 2009 suggestion (s2).
    const res = answerQuestion(home, { print: q.print, question: q.question, choice: c2.choice }, AT);
    expect(res.state).toBe("answered");

    const after = line("Gullwing Ferries", "Systems developer");
    expect(after.from[0]?.at).toBe("2009");
    expect(after.from).toHaveLength(1);
    expect(after.question).toBeUndefined();
    expect(after.ticked).toBe(true);
    expect(questionsFor(after)).toEqual([]);

    // question_answers.answer is s<id> and NO column holds a word of either paper.
    const rows = allAnswerRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.answer).toBe(c2.choice);
    expect(rows[0]!.state).toBe("answered");
    const raw = JSON.stringify(rows);
    for (const word of ["Gullwing", "Ferries", "Systems", "developer", "ledger", "dossier", "Started"]) {
      expect(raw).not.toContain(word);
    }

    // Taking back puts the question and conflicting years back.
    takeBackAnswer(home, res.print, q.question);
    const restored = line("Gullwing Ferries", "Systems developer");
    expect(restored.ticked).toBe(false);
    expect(restored.question).toBe(q.question);
    expect(questionsFor(restored)).toHaveLength(1);
    expect(allAnswerRows()).toEqual([]);
  });

  it("keeps one question for a stay when both start and end years disagree", () => {
    role(paper().link, "Systems developer", "Gullwing Ferries", "2008", "2011");
    role(paper().link, "Systems developer", "Gullwing Ferries", "2009", "2012");
    const l = line("Gullwing Ferries", "Systems developer");
    const qs = questionsFor(l);
    expect(qs).toHaveLength(1);
    expect(qs[0]!.kind).toBe("dates");
  });
});

describe("titles: conflict table and D84 containment", () => {
  it("asks nothing for two titles in one source (a promotion)", () => {
    const p = paper("Promoted at Gullwing Ferries.");
    role(`${p.link}#line=1`, "Workshop manager", "Gullwing Ferries", "2018", "2021");
    role(`${p.link}#line=1`, "Evening class teacher", "Gullwing Ferries", "2018", "2021");
    const roles = roleLines("Gullwing Ferries");
    expect(roles).toHaveLength(2);
    for (const r of roles) {
      expect(r.question).toBeUndefined();
      expect(r.ticked).toBe(true);
      expect(questionsFor(r)).toEqual([]);
    }
  });

  it("joins Developer and Senior software developer into one line with no question, offering the longer title and keeping all places", () => {
    const p1 = paper("Developer 2018-2021 at Gullwing Ferries", "cv-short.txt");
    const p2 = paper("Senior software developer 2018-2021 at Gullwing Ferries", "cv-long.txt");
    role(`${p1.link}#line=1`, "Developer", "Gullwing Ferries", "2018", "2021", "Developer 2018-2021");
    role(`${p2.link}#line=1`, "Senior software developer", "Gullwing Ferries", "2018", "2021", "Senior software developer 2018-2021");

    const roles = roleLines("Gullwing Ferries");
    expect(roles).toHaveLength(1);
    expect(roles[0]!.name).toBe("Senior software developer");
    expect(roles[0]!.sources).toBe(2);
    expect(roles[0]!.question).toBeUndefined();
    expect(roles[0]!.ticked).toBe(true);
    expect(roles[0]!.places.map((p) => p.passage)).toEqual(
      expect.arrayContaining(["Developer 2018-2021", "Senior software developer 2018-2021"]),
    );
    expect(questionsFor(roles[0]!)).toEqual([]);
  });

  it("offers the title most distinct sources name when joining one_name titles", () => {
    role(paper().link, "Developer", "Gullwing Ferries", "2018", "2021");
    role(paper().link, "Developer", "Gullwing Ferries", "2018", "2021");
    role(paper().link, "Senior software developer", "Gullwing Ferries", "2018", "2021");

    const roles = roleLines("Gullwing Ferries");
    expect(roles).toHaveLength(1);
    expect(roles[0]!.name).toBe("Developer");
    expect(roles[0]!.sources).toBe(3);
    expect(roles[0]!.question).toBeUndefined();
  });

  it("asks one_or_two for Workshop manager vs Evening class teacher, splits on two, and merges back on undo", () => {
    role(paper().link, "Workshop manager", "Gullwing Ferries", "2018", "2021", "Workshop manager");
    role(paper().link, "Evening class teacher", "Gullwing Ferries", "2018", "2021", "Evening class teacher");

    const before = roleLines("Gullwing Ferries");
    expect(before).toHaveLength(1);
    expect(before[0]!.ticked).toBe(false);
    const qs = questionsFor(before[0]!);
    expect(qs).toHaveLength(1);
    expect(qs[0]!.kind).toBe("one_or_two");
    expect(qs[0]!.choices.map((c) => c.choice)).toEqual(["one", "two"]);

    const res = answerQuestion(home, { print: qs[0]!.print, question: qs[0]!.question, choice: "two" }, AT);
    expect(res.state).toBe("answered");

    const split = roleLines("Gullwing Ferries");
    expect(split).toHaveLength(2);
    expect(split.map((l) => l.name).sort()).toEqual(["Evening class teacher", "Workshop manager"]);
    expect(split.every((l) => l.ticked && !l.question)).toBe(true);

    // Take back merges them back into one disputed line.
    takeBackAnswer(home, res.print, qs[0]!.question);
    const merged = roleLines("Gullwing Ferries");
    expect(merged).toHaveLength(1);
    expect(merged[0]!.ticked).toBe(false);
    expect(questionsFor(merged[0]!)).toHaveLength(1);
  });

  it("asks one_or_two for Software/Mechanical engineer, Team lead/assistant, Junior/Senior developer; and still asks once when Engineer joins the first pair", () => {
    const pairs: Array<[string, string]> = [
      ["Software engineer", "Mechanical engineer"],
      ["Team lead", "Team assistant"],
      ["Junior developer", "Senior developer"],
    ];
    for (const [a, b] of pairs) {
      home = fresh();
      role(paper().link, a, "Gullwing Ferries", "2018", "2021");
      role(paper().link, b, "Gullwing Ferries", "2018", "2021");
      const roles = roleLines("Gullwing Ferries");
      expect(roles, `${a} vs ${b}`).toHaveLength(1);
      expect(roles[0]!.ticked, `${a} vs ${b}`).toBe(false);
      const qs = questionsFor(roles[0]!);
      expect(qs, `${a} vs ${b}`).toHaveLength(1);
      expect(qs[0]!.kind, `${a} vs ${b}`).toBe("one_or_two");
    }

    // Adding "Engineer" from a third source beside Software engineer + Mechanical engineer still asks once.
    home = fresh();
    role(paper().link, "Software engineer", "Gullwing Ferries", "2018", "2021");
    role(paper().link, "Mechanical engineer", "Gullwing Ferries", "2018", "2021");
    role(paper().link, "Engineer", "Gullwing Ferries", "2018", "2021");
    const roles = roleLines("Gullwing Ferries");
    expect(roles).toHaveLength(1);
    const qs = questionsFor(roles[0]!);
    expect(qs).toHaveLength(1);
    expect(qs[0]!.kind).toBe("one_or_two");
  });

  it("keeps two separate lines with no question when Developer ends in 2011 and Senior developer starts in 2012", () => {
    role(paper().link, "Developer", "Gullwing Ferries", "2009", "2011");
    role(paper().link, "Senior developer", "Gullwing Ferries", "2012", "2015");
    const roles = roleLines("Gullwing Ferries");
    expect(roles).toHaveLength(2);
    for (const r of roles) {
      expect(r.question).toBeUndefined();
      expect(r.ticked).toBe(true);
      expect(questionsFor(r)).toEqual([]);
    }
  });
});

describe("employer spelling, source_no, certificate version, and which_stay", () => {
  it("asks employer_spelling before every other question of the card for Gullwing Ferries vs Gullwing Ferry Co", () => {
    // Also add a dates conflict on Gullwing Ferries so we verify employer_spelling comes FIRST.
    role(paper().link, "Systems developer", "Gullwing Ferries", "2008", "2011");
    role(paper().link, "Systems developer", "Gullwing Ferries", "2009", "2011");
    role(paper().link, "Systems developer", "Gullwing Ferry Co", "2008", "2011");

    const ferries = card("Gullwing Ferries");
    const devLine = ferries.lines.find((l) => l.name === "Systems developer")!;
    const qs = questionsFor(devLine);
    expect(qs.length).toBeGreaterThanOrEqual(2);
    expect(qs[0]!.kind).toBe("employer_spelling");
    expect(qs[1]!.kind).toBe("dates");
    expect(devLine.question).toBe(qs[0]!.question);
    expect(devLine.ticked).toBe(false);

    // Answering "same" merges them into one card, then dates is asked next.
    const res = answerQuestion(home, { print: qs[0]!.print, question: qs[0]!.question, choice: "same" }, AT);
    expect(res.state).toBe("answered");
    expect(cards().filter((c) => c.of === "employer")).toHaveLength(1);
    const mergedLine = line("Gullwing Ferries", "Systems developer");
    const afterQs = questionsFor(mergedLine);
    expect(afterQs).toHaveLength(1);
    expect(afterQs[0]!.kind).toBe("dates");

    // Take back restores both cards and asks employer_spelling first again.
    takeBackAnswer(home, res.print, qs[0]!.question);
    expect(cards().filter((c) => c.of === "employer")).toHaveLength(2);
    expect(questionsFor(line("Gullwing Ferries", "Systems developer"))[0]!.kind).toBe("employer_spelling");
  });

  it("asks source_no when a source denies a line, supports stays/goes, and undoes cleanly", () => {
    role(paper().link, "Systems developer", "Gullwing Ferries", "2018", "2021");
    suggest(
      home,
      {
        source: paper("I was never a Systems developer.").link,
        change: { do: "evidence", kind: "role", name: "Systems developer", stance: "denies" },
        passage: "I was never a Systems developer",
      },
      AT,
    );

    const l = line("Gullwing Ferries", "Systems developer");
    expect(l.against).toBe(true);
    expect(l.ticked).toBe(false);
    const qs = questionsFor(l);
    expect(qs).toHaveLength(1);
    expect(qs[0]!.kind).toBe("source_no");
    expect(qs[0]!.choices.map((c) => c.choice)).toEqual(["stays", "goes"]);

    const res = answerQuestion(home, { print: qs[0]!.print, question: qs[0]!.question, choice: "stays" }, AT);
    expect(res.state).toBe("answered");
    const kept = line("Gullwing Ferries", "Systems developer");
    expect(kept.against).toBe(false);
    expect(kept.ticked).toBe(true);
    expect(questionsFor(kept)).toEqual([]);

    // Undo brings back the denial and source_no question.
    takeBackAnswer(home, res.print, qs[0]!.question);
    const back = line("Gullwing Ferries", "Systems developer");
    expect(back.against).toBe(true);
    expect(questionsFor(back)[0]!.kind).toBe("source_no");
  });

  it("asks version for Harbour safety 4 vs Harbour safety 5, renames the certificate, stores no name in undo, and asks again on undo", () => {
    const p1 = paper("Certificate Harbour safety 4 issued by Tidewell Institute.");
    const p2 = paper("Certificate Harbour safety 5 issued by Tidewell Institute.");
    const certId = write(home, (db) => {
      const node = upsertCareerNode(
        { kind: "certification", name: "Harbour safety 4", attributes: { issuer: "Tidewell Institute" }, confirmationState: "proposed" },
        { db, now: NOW },
      );
      addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${p1.link}#line=1`, passage: "Harbour safety 4" }, { db, now: NOW });
      return node.id;
    });
    const s4 = say(`${p1.link}#line=1`, { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: "Tidewell Institute" }, "Harbour safety 4");
    const s5 = say(`${p2.link}#line=1`, { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: "Tidewell Institute" }, "Harbour safety 5");

    // rt-71a groups two versions into one card line automatically; here we build that line directly.
    const certLine: CareerLine = {
      key: "cert-version-line-key-0000000001",
      kind: "certification",
      name: "Harbour safety 4",
      ids: [s4, s5],
      fact: { id: certId, link: `sosia:fact/${certId}`, name: "Harbour safety 4", confirmed: false, from: null, to: null },
      sources: 2,
      ticked: false,
      against: false,
      unplaced: false,
      from: [],
      to: [],
      places: [
        { link: `${p1.link}#line=1`, name: "paper-1.txt, line 1", passage: "Harbour safety 4" },
        { link: `${p2.link}#line=1`, name: "paper-2.txt, line 1", passage: "Harbour safety 5" },
      ],
    };

    const qs = questionsFor(certLine);
    expect(qs).toHaveLength(1);
    const q = qs[0]!;
    expect(q.kind).toBe("version");
    expect(q.choices.map((c) => c.choice)).toEqual([`s${s4}`, `s${s5}`]);
    expect(q.choices.map((c) => c.label)).toEqual(["Harbour safety 4", "Harbour safety 5"]);

    const res = answerQuestion(home, { print: q.print, question: q.question, choice: `s${s5}` }, { ...AT, line: certLine });
    expect(res.state).toBe("answered");

    // Certificate node on file is renamed to "Harbour safety 5" (D71).
    expect(read((db) => getCareerNode(certId, { db })?.name)).toBe("Harbour safety 5");
    // No column in question_answers (including undo!) holds the certificate name (rt-40b).
    const rows = allAnswerRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.answer).toBe(`s${s5}`);
    expect(JSON.stringify(rows)).not.toContain("Harbour");
    expect(JSON.stringify(rows)).not.toContain("Tidewell");

    // Take back restores "Harbour safety 4" and the line asks again.
    takeBackAnswer(home, res.print, q.question);
    expect(read((db) => getCareerNode(certId, { db })?.name)).toBe("Harbour safety 4");
    expect(questionsFor(certLine)).toHaveLength(1);
    expect(questionsFor(certLine)[0]!.kind).toBe("version");
  });

  it.each(["denied", "typed"] as const)("compares a renamed certificate only with live ones, on the way there and back (%s)", (other) => {
    const p1 = paper("Certificate Harbour safety 4 issued by Tidewell Institute.");
    const p2 = paper("Certificate Harbour safety 5 issued by Tidewell Institute.");
    const put = (name: string, denied: boolean): number => write(home, (db) => {
      const node = upsertCareerNode({ kind: "certification", name, identityKey: freeKey({ do: "fact", kind: "certification", name, issuer: "Tidewell Institute" }, db), attributes: { issuer: "Tidewell Institute" }, confirmationState: denied ? "owner_confirmed" : "proposed" }, { db, now: NOW });
      if (!denied) addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${p1.link}#line=1`, passage: "Harbour safety" }, { db, now: NOW });
      else addCareerEvidence({ nodeId: node.id }, { sourceKind: "owner", source: "sosia:suggestion/901", passage: "The owner said not so.", stance: "denies" }, { db, now: NOW });
      return node.id;
    });
    if (other === "denied") for (const name of ["Harbour safety 4", "Harbour safety 5"]) put(name, true);
    const certId = put("Harbour safety 4", false);
    const s4 = say(`${p1.link}#line=1`, { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: "Tidewell Institute" }, "Harbour safety 4");
    const s5 = say(`${p2.link}#line=1`, { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: "Tidewell Institute" }, "Harbour safety 5");
    const certLine: CareerLine = {
      key: "cert-version-line-key-0000000002", kind: "certification", name: "Harbour safety 4", ids: [s4, s5],
      fact: { id: certId, link: `sosia:fact/${certId}`, name: "Harbour safety 4", confirmed: false, from: null, to: null },
      sources: 2, ticked: false, against: false, unplaced: false, from: [], to: [],
      places: [{ link: `${p1.link}#line=1`, name: "paper-1.txt, line 1", passage: "Harbour safety 4" }, { link: `${p2.link}#line=1`, name: "paper-2.txt, line 1", passage: "Harbour safety 5" }],
    };
    const q = questionsFor(certLine).find((one) => one.kind === "version")!;
    const res = answerQuestion(home, { print: q.print, question: q.question, choice: `s${s5}` }, { ...AT, line: certLine });
    const name = (): string | undefined => read((db) => getCareerNode(certId, { db })?.name);
    expect(name()).toBe("Harbour safety 5");
    if (other === "typed") {
      const typed = addOwnFact(home, { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: "Tidewell Institute" }, AT);
      expect(typed.link).not.toBe(`sosia:fact/${certId}`);
      expect(() => takeBackAnswer(home, res.print, q.question)).toThrow("A later change rests on this line; take that one back first.");
      expect(name()).toBe("Harbour safety 5");
      takeBack(home, typed.id);
    }
    takeBackAnswer(home, res.print, q.question);
    expect(name()).toBe("Harbour safety 4");
  });

  it("asks which_stay for a tie that fits two stays at one employer, places the tie on the chosen stay, and undoes cleanly", () => {
    const p1 = paper("First stay 2010-2012");
    const p2 = paper("Second stay 2016-2018");
    const p3 = paper("Used Glazing as Developer at Gullwing Ferries");
    const { stay1, stay2, skillId } = write(home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, on);
      const r1 = upsertCareerNode({ kind: "role", name: "Developer", identityKey: "dev-1", validFrom: "2010", validTo: "2012", confirmationState: "owner_confirmed" }, on);
      const r2 = upsertCareerNode({ kind: "role", name: "Developer", identityKey: "dev-2", validFrom: "2016", validTo: "2018", confirmationState: "owner_confirmed" }, on);
      const sk = upsertCareerNode({ kind: "skill", name: "Glazing", confirmationState: "owner_confirmed" }, on);
      linkCareerNodes({ fromId: r1.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);
      linkCareerNodes({ fromId: r2.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);
      addCareerEvidence({ nodeId: r1.id }, { sourceKind: "document", source: `${p1.link}#line=1`, passage: "2010-2012" }, on);
      addCareerEvidence({ nodeId: r2.id }, { sourceKind: "document", source: `${p2.link}#line=1`, passage: "2016-2018" }, on);
      putTie(db, `${p3.link}#line=1`, { kind: "skill", name: "Glazing", to: { kind: "role", name: "Developer", employer: "Gullwing Ferries" } });
      return { stay1: r1.id, stay2: r2.id, skillId: sk.id };
    });

    const tieLine = card("Gullwing Ferries").lines.find((l) => l.kind === "tie")!;
    expect(tieLine.unplaced).toBe(true);
    expect(tieLine.ticked).toBe(false);
    const qs = questionsFor(tieLine);
    expect(qs).toHaveLength(1);
    const q = qs[0]!;
    expect(q.kind).toBe("which_stay");
    expect(q.choices.map((c) => c.choice)).toEqual([`node:${stay1}`, `node:${stay2}`]);

    // Choose stay2.
    const res = answerQuestion(home, { print: q.print, question: q.question, choice: `node:${stay2}` }, AT);
    expect(res.state).toBe("answered");

    // Edge now connects stay2 -> skillId (and NOT stay1).
    const edges = read((db) =>
      db
        .prepare("SELECT from_id, to_id, relation FROM career_edges WHERE relation = 'uses_skill' AND invalidated_at IS NULL")
        .all() as Array<{ from_id: number; to_id: number; relation: string }>,
    );
    expect(edges).toEqual([{ from_id: stay2, to_id: skillId, relation: "uses_skill" }]);
    expect(allAnswerRows()[0]!.answer).toBe(`node:${stay2}`);
    expect(allAnswerRows()[0]!.about).toMatch(/^edge:\d+$/);

    // Take back removes the tie edge and asks which_stay again.
    takeBackAnswer(home, res.print, q.question);
    const afterEdges = read((db) =>
      db.prepare("SELECT id FROM career_edges WHERE relation = 'uses_skill' AND invalidated_at IS NULL").all(),
    );
    expect(afterEdges).toEqual([]);
    const restoredTie = card("Gullwing Ferries").lines.find((l) => l.kind === "tie")!;
    expect(questionsFor(restoredTie)[0]!.kind).toBe("which_stay");
  });
});

describe("later, unknown, print stability, held and forgotten sources", () => {
  it("keeps later without counting as answered and asks again on the next read", () => {
    role(paper().link, "Systems developer", "Gullwing Ferries", "2008", "2011");
    role(paper().link, "Systems developer", "Gullwing Ferries", "2009", "2011");
    const l = line("Gullwing Ferries", "Systems developer");
    const [q] = questionsFor(l);

    const res = answerQuestion(home, { print: q!.print, question: q!.question, choice: "later" }, AT);
    expect(res.state).toBe("later");

    // Row is stored with state 'later' and question is STILL open.
    const rows = allAnswerRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ question: q!.question, answer: "later", state: "later" });

    const next = line("Gullwing Ferries", "Systems developer");
    expect(next.ticked).toBe(false);
    expect(next.question).toBe(q!.question);
    expect(questionsFor(next)).toHaveLength(1);
  });

  it("keeps unknown ('I don't know'): what sources share stands, not asked again until a new year arrives", () => {
    role(paper().link, "Systems developer", "Gullwing Ferries", "2008", "2011");
    role(paper().link, "Systems developer", "Gullwing Ferries", "2009", "2011");
    const [q] = questionsFor(line("Gullwing Ferries", "Systems developer"));

    answerQuestion(home, { print: q!.print, question: q!.question, choice: "unknown" }, AT);
    const after = line("Gullwing Ferries", "Systems developer");
    expect(after.from).toEqual([]);
    expect(after.to).toEqual([{ at: "2011", sources: 2 }]);
    expect(after.question).toBeUndefined();
    expect(questionsFor(after)).toEqual([]);

    // Another paper repeats 2009 -> still not asked.
    role(paper().link, "Systems developer", "Gullwing Ferries", "2009", "2011");
    expect(questionsFor(line("Gullwing Ferries", "Systems developer"))).toEqual([]);

    // A paper brings a third year 2007 -> asked again!
    role(paper().link, "Systems developer", "Gullwing Ferries", "2007", "2011");
    const reopened = questionsFor(line("Gullwing Ferries", "Systems developer"));
    expect(reopened).toHaveLength(1);
    expect(reopened[0]!.kind).toBe("dates");
    expect(reopened[0]!.question).not.toBe(q!.question);
  });

  it("keeps question print stable when a third paper repeats one of the two, and changes it when a third year arrives", () => {
    const s1 = role(paper().link, "Systems developer", "Gullwing Ferries", "2008", "2011");
    const s2 = role(paper().link, "Systems developer", "Gullwing Ferries", "2009", "2011");
    const [q] = questionsFor(line("Gullwing Ferries", "Systems developer"));

    answerQuestion(home, { print: q!.print, question: q!.question, choice: pick(q!, "2009") }, AT);

    // Third paper says 2008 again -> NOT asked again.
    role(paper().link, "Systems developer", "Gullwing Ferries", "2008", "2011");
    const afterRepeat = line("Gullwing Ferries", "Systems developer");
    expect(afterRepeat.question).toBeUndefined();
    expect(questionsFor(afterRepeat)).toEqual([]);

    // Fourth paper brings a third year (2010) -> asked again!
    role(paper().link, "Systems developer", "Gullwing Ferries", "2010", "2011");
    const afterNew = line("Gullwing Ferries", "Systems developer");
    expect(afterNew.ticked).toBe(false);
    const qs = questionsFor(afterNew);
    expect(qs).toHaveLength(1);
    expect(qs[0]!.question).not.toBe(q!.question);
    expect(qs[0]!.choices).toHaveLength(3);
    expect(s1).toBeGreaterThan(0);
  });

  it("hides a question when both sources are held, drops a forgotten suggestion from its answer, and deletes the row when none is left", () => {
    const p1 = paper("Held secret alpha 2008");
    const p2 = paper("Held secret beta 2009");
    const s1 = role(`${p1.link}#line=1`, "Systems developer", "Gullwing Ferries", "2008", "2011", "Secret alpha 2008");
    const s2 = role(`${p2.link}#line=1`, "Systems developer", "Gullwing Ferries", "2009", "2011", "Secret beta 2009");

    // Hold both sources -> question is not shown and neither paper's words appear.
    holdPaper(home, p1.id);
    holdPaper(home, p2.id);
    expect(cards()).toEqual([]);

    // Release both, answer with s2 (so forgetting p1 doesn't delete via answer=s1).
    releasePaper(home, p1.id);
    releasePaper(home, p2.id);
    const [q] = questionsFor(line("Gullwing Ferries", "Systems developer"));
    answerQuestion(home, { print: q!.print, question: q!.question, choice: pick(q!, "2009") }, AT);

    expect(JSON.parse(allAnswerRows()[0]!.suggestion_ids)).toEqual([s1, s2]);

    // Forget p1 -> answer loses s1 and undo is nulled, row stays with [s2].
    forget(home, p1.link, AT);
    const afterOne = allAnswerRows();
    expect(afterOne).toHaveLength(1);
    expect(JSON.parse(afterOne[0]!.suggestion_ids)).toEqual([s2]);
    // Only what they picked stays, as a print, and who still says it: no word of the forgotten paper, and nothing to take back with.
    const { sides, was, ...left } = JSON.parse(afterOne[0]!.undo!) as { sides: unknown[][]; was: string };
    expect([new Set(sides.flat()), was.startsWith("answer.")]).toEqual([new Set([p2.link.slice("sosia:".length)]), true]);
    expect(left).toEqual({ kind: "dates", ends: ["from"], asked: ["from"], seen: { s: [s2], n: [] }, seqBefore: 0, picked: { from: expect.stringMatching(/^[0-9a-f]+$/) }, said: { s: [s2], n: [] } });

    // Forget p2 -> no suggestions left -> row is deleted completely.
    forget(home, p2.link, AT);
    expect(allAnswerRows()).toEqual([]);
  });
});

describe("review edge cases and S2 performance", () => {
  it("refuses answering twice, answering an old print, choosing a foreign suggestion, and taking back after a later yes", () => {
    const s1 = role(paper().link, "Systems developer", "Gullwing Ferries", "2008", "2011");
    const s2 = role(paper().link, "Systems developer", "Gullwing Ferries", "2009", "2011");
    const sOther1 = role(paper().link, "Harbour pilot", "Moorhen Press", "2014", "2017");
    const sOther2 = role(paper().link, "Harbour pilot", "Moorhen Press", "2015", "2017");

    const l = line("Gullwing Ferries", "Systems developer");
    const [q] = questionsFor(l);

    // 1. Choosing a suggestion belonging to another question is refused.
    expect(() => answerQuestion(home, { print: q!.print, question: q!.question, choice: pick(questionsFor(line("Moorhen Press", "Harbour pilot"))[0]!, "2014") }, AT)).toThrow(CardQuestionError);
    expect(allAnswerRows()).toEqual([]);

    // 2. Answering an old/stale print is refused.
    expect(() => answerQuestion(home, { print: "stale-print-00000000000000000000", question: q!.question, choice: pick(q!, "2009") }, AT)).toThrow(CardQuestionError);
    expect(allAnswerRows()).toEqual([]);

    // 3. Answer cleanly, then answering twice is refused.
    const res = answerQuestion(home, { print: q!.print, question: q!.question, choice: pick(q!, "2009") }, AT);
    expect(() => answerQuestion(home, { print: q!.print, question: q!.question, choice: pick(q!, "2008") }, AT)).toThrow(CardQuestionError);
    expect(() => answerQuestion(home, { print: res.print, question: q!.question, choice: pick(q!, "2008") }, AT)).toThrow(CardQuestionError);

    // 4. After a later yes to the same line, taking back the question answer is refused cleanly.
    const settled = line("Gullwing Ferries", "Systems developer");
    const saved = answerCard(home, { lines: [{ key: settled.key, yes: true }] }, AT);
    expect(saved.lines[0]!.state).toBe("saved");
    expect(() => takeBackAnswer(home, res.print, q!.question)).toThrow(CardQuestionError);
    expect(sOther2).toBeGreaterThan(0);
  });

  it("finds questions for one job with 1,000 overlapping date ranges in under 1 s (S2)", () => {
    const day = (year: number, add: number): string => new Date(Date.UTC(year, 0, 1 + add)).toISOString().slice(0, 10);
    write(home, (db) => {
      const add = db.prepare(
        "INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, 'Systems developer at Gullwing Ferries', ?, ?)",
      );
      for (let i = 0; i < 1000; i += 1) {
        const from = day(2010, i);
        const to = day(2016, i);
        add.run(
          `letter-${i}`,
          JSON.stringify({ do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from, to }),
          `range-${i}`,
          NOW,
        );
      }
    });

    const l = line("Gullwing Ferries", "Systems developer");
    const start = performance.now();
    const qs = questionsFor(l);
    const elapsed = performance.now() - start;

    expect(qs).toHaveLength(1);
    expect(qs[0]!.kind).toBe("dates");
    expect(elapsed).toBeLessThan(1000);
  }, 15_000);

  it("handles 500 Developer + 500 Senior software developer from 1,000 overlapping distinct sources in under 1 s (S2)", () => {
    write(home, (db) => {
      const add = db.prepare(
        "INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, 'Role at Gullwing Ferries', ?, ?)",
      );
      for (let i = 0; i < 500; i += 1) {
        add.run(
          `letter-dev-${i}`,
          JSON.stringify({ do: "fact", kind: "role", name: "Developer", employer: "Gullwing Ferries", from: "2018", to: "2021" }),
          `dev-${i}`,
          NOW,
        );
        add.run(
          `letter-sr-${i}`,
          JSON.stringify({ do: "fact", kind: "role", name: "Senior software developer", employer: "Gullwing Ferries", from: "2018", to: "2021" }),
          `sr-${i}`,
          NOW,
        );
      }
    });

    const startCards = performance.now();
    const roles = roleLines("Gullwing Ferries");
    const cardsMs = performance.now() - startCards;

    expect(roles).toHaveLength(1);
    expect(roles[0]!.sources).toBe(1000);
    expect(roles[0]!.question).toBeUndefined();
    expect(roles[0]!.ticked).toBe(true);

    const startConflicts = performance.now();
    const qs = questionsFor(roles[0]!);
    const conflictsMs = performance.now() - startConflicts;

    expect(qs).toEqual([]);
    expect(cardsMs).toBeLessThan(1000);
    expect(conflictsMs).toBeLessThan(1000);
  }, 15_000);

  it("still detects a shared-source promotion among many distinct sources", () => {
    write(home, (db) => {
      const add = db.prepare(
        "INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, 'Role at Gullwing Ferries', ?, ?)",
      );
      for (let i = 0; i < 20; i += 1) {
        add.run(
          `letter-dev-${i}`,
          JSON.stringify({ do: "fact", kind: "role", name: "Developer", employer: "Gullwing Ferries", from: "2018", to: "2021" }),
          `p-dev-${i}`,
          NOW,
        );
        add.run(
          i === 19 ? "letter-dev-19" : `letter-sr-${i}`,
          JSON.stringify({ do: "fact", kind: "role", name: "Senior software developer", employer: "Gullwing Ferries", from: "2018", to: "2021" }),
          `p-sr-${i}`,
          NOW,
        );
      }
    });

    const roles = roleLines("Gullwing Ferries");
    expect(roles).toHaveLength(2);
    expect(roles.every((r) => r.ticked && !r.question)).toBe(true);
  });
});

describe("PR #265 review blocker regressions", () => {
  it("resolves canonical employer scope key identically after employer_spelling='same' on an existing node (dates + one_or_two)", () => {
    const pNode = paper("Worked at Gullwing Ferries.");
    write(home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, on);
      addCareerEvidence({ nodeId: emp.id }, { sourceKind: "document", source: `${pNode.link}#line=1`, passage: "Gullwing Ferries" }, on);
    });
    // Suggestions use the alternate spelling "Gullwing Ferry Co" with a dates conflict and a one_or_two conflict.
    const s2008 = role(paper().link, "Systems developer", "Gullwing Ferry Co", "2008", "2011");
    const s2009 = role(paper().link, "Systems developer", "Gullwing Ferry Co", "2009", "2011");
    role(paper().link, "Workshop manager", "Gullwing Ferry Co", "2018", "2021");
    role(paper().link, "Evening class teacher", "Gullwing Ferry Co", "2018", "2021");

    const ferryCard = card("Gullwing Ferry Co");
    const firstLine = ferryCard.lines.find((l) => l.name === "Systems developer")!;
    const spellQ = questionsFor(firstLine).find((q) => q.kind === "employer_spelling")!;
    expect(spellQ).toBeDefined();

    // Answer employer_spelling = "same" -> aliases "Gullwing Ferry Co" onto the existing "Gullwing Ferries" node.
    answerQuestion(home, { print: spellQ.print, question: spellQ.question, choice: "same" }, AT);

    // 1. Answer dates on the aliased employer node and verify answerCard succeeds cleanly.
    const devBefore = line("Gullwing Ferries", "Systems developer");
    const datesQ = questionsFor(devBefore).find((q) => q.kind === "dates")!;
    expect(datesQ).toBeDefined();
    answerQuestion(home, { print: datesQ.print, question: datesQ.question, choice: pick(datesQ, "2009") }, AT);

    const devAfter = line("Gullwing Ferries", "Systems developer");
    expect(devAfter.from).toEqual([{ at: "2009", sources: 1 }]);
    expect(devAfter.question).toBeUndefined();
    expect(devAfter.ticked).toBe(true);
    const saved = answerCard(home, { lines: [{ key: devAfter.key, yes: true }] }, AT);
    expect(saved.lines[0]!.state).toBe("saved");
    expect(s2008).toBeGreaterThan(0);

    // 2. Answer one_or_two = "two" on the aliased employer node and verify it splits cleanly into two role lines.
    const stayBefore = roleLines("Gullwing Ferries").find((l) => l.name === "Workshop manager" || l.name === "Evening class teacher")!;
    const stayQ = questionsFor(stayBefore).find((q) => q.kind === "one_or_two")!;
    expect(stayQ).toBeDefined();
    answerQuestion(home, { print: stayQ.print, question: stayQ.question, choice: "two" }, AT);

    const afterSplit = roleLines("Gullwing Ferries").map((l) => l.name);
    expect(afterSplit).toEqual(expect.arrayContaining(["Workshop manager", "Evening class teacher"]));
  });

  it("resolves canonical employer scope key identically after employer_spelling='same' with no node when higher-ID spelling is more common", () => {
    // Lower-ID spelling appears once; higher-ID spelling appears more often (so commonest() picks the higher-ID spelling).
    role(paper().link, "Systems developer", "Gullwing Ferry Co", "2008", "2011");
    const s2009 = role(paper().link, "Systems developer", "Gullwing Ferries", "2009", "2011");
    role(paper().link, "Workshop manager", "Gullwing Ferries", "2018", "2021");
    role(paper().link, "Evening class teacher", "Gullwing Ferries", "2018", "2021");

    const initialLine = line("Gullwing Ferry Co", "Systems developer");
    const spellQ = questionsFor(initialLine).find((q) => q.kind === "employer_spelling")!;
    expect(spellQ).toBeDefined();
    answerQuestion(home, { print: spellQ.print, question: spellQ.question, choice: "same" }, AT);

    // Card shows the commonest spelling ("Gullwing Ferries"), and dates + one_or_two prints match identically.
    const devBefore = line("Gullwing Ferries", "Systems developer");
    const datesQ = questionsFor(devBefore).find((q) => q.kind === "dates")!;
    expect(datesQ).toBeDefined();
    answerQuestion(home, { print: datesQ.print, question: datesQ.question, choice: pick(datesQ, "2009") }, AT);

    const devAfter = line("Gullwing Ferries", "Systems developer");
    expect(devAfter.from).toEqual([{ at: "2009", sources: 1 }]);
    expect(devAfter.question).toBeUndefined();
    expect(devAfter.ticked).toBe(true);
    const saved = answerCard(home, { lines: [{ key: devAfter.key, yes: true }] }, AT);
    expect(saved.lines[0]!.state).toBe("saved");

    const stayBefore = roleLines("Gullwing Ferries").find((l) => l.name === "Workshop manager" || l.name === "Evening class teacher")!;
    const stayQ = questionsFor(stayBefore).find((q) => q.kind === "one_or_two")!;
    expect(stayQ).toBeDefined();
    answerQuestion(home, { print: stayQ.print, question: stayQ.question, choice: "two" }, AT);

    const afterSplit = roleLines("Gullwing Ferries").map((l) => l.name);
    expect(afterSplit).toEqual(expect.arrayContaining(["Workshop manager", "Evening class teacher"]));
  });

  it("renames an employer node with no waiting suggestions cleanly, updates key and find_index, avoids duplicate aliases, and restores everything on undo with zero paper words in question_answers", () => {
    const pNode = paper("Worked at Gullwing Ferries.");
    const empId = write(home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, on);
      addCareerEvidence({ nodeId: emp.id }, { sourceKind: "document", source: `${pNode.link}#line=1`, passage: "Gullwing Ferries" }, on);
      db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, 'fact')").run("Gullwing Ferries ", `sosia:fact/${emp.id}`);
      return emp.id;
    });
    const altSugId = role(paper().link, "Systems developer", "Gullwing Ferry Co", "2018", "2021");

    const altLine = line("Gullwing Ferry Co", "Systems developer");
    const spellQ = questionsFor(altLine).find((q) => q.kind === "employer_spelling")!;
    expect(spellQ).toBeDefined();
    const altChoice = spellQ.choices.find((c) => c.choice === `s${altSugId}`)!;
    expect(altChoice).toBeDefined();

    const res = answerQuestion(home, { print: spellQ.print, question: spellQ.question, choice: altChoice.choice }, AT);
    expect(res.state).toBe("answered");

    // Verify name, key, aliases (no duplicate of nextName!), find_index, and zero paper words in question_answers.
    const afterNode = read((db) => getCareerNode(empId, { db }))!;
    expect(afterNode.name).toBe("Gullwing Ferry Co");
    expect(afterNode.key).toBe(careerNodeKey("employer", "Gullwing Ferry Co"));
    expect(afterNode.attributes.aliases).toEqual(["Gullwing Ferries"]);
    const afterIndex = read(
      (db) => (db.prepare("SELECT text FROM find_index WHERE link = ?").get(`sosia:fact/${empId}`) as { text: string } | undefined)?.text ?? "",
    );
    expect(afterIndex).toContain("Gullwing Ferry Co");
    expect(afterIndex).not.toContain("Gullwing Ferries");

    const storedRows = JSON.stringify(allAnswerRows());
    for (const word of ["Gullwing", "Ferries", "Ferry"]) {
      expect(storedRows).not.toContain(word);
    }

    // Take back restores name, key, aliases, and find_index completely.
    takeBackAnswer(home, res.print, spellQ.question);
    const restoredNode = read((db) => getCareerNode(empId, { db }))!;
    expect(restoredNode.name).toBe("Gullwing Ferries");
    expect(restoredNode.key).toBe(careerNodeKey("employer", "Gullwing Ferries"));
    expect(restoredNode.attributes.aliases ?? []).toEqual([]);
    const restoredIndex = read(
      (db) => (db.prepare("SELECT text FROM find_index WHERE link = ?").get(`sosia:fact/${empId}`) as { text: string } | undefined)?.text ?? "",
    );
    expect(restoredIndex).toContain("Gullwing Ferries");
    expect(restoredIndex).not.toContain("Gullwing Ferry Co");
    expect(allAnswerRows()).toEqual([]);
  });

  it("re-asks source_no when a new denial arrives after 'stays', and blocks 'stays' undo after a later yes on a proposed on-file node", () => {
    // Part A: re-asks source_no on a new denial after answering "stays".
    role(paper().link, "Systems developer", "Gullwing Ferries", "2018", "2021");
    suggest(
      home,
      {
        source: paper("First paper denies Systems developer.").link,
        change: { do: "evidence", kind: "role", name: "Systems developer", stance: "denies" },
        passage: "First paper denies Systems developer",
      },
      AT,
    );
    const firstLine = line("Gullwing Ferries", "Systems developer");
    const firstQ = questionsFor(firstLine)[0]!;
    expect(firstQ.kind).toBe("source_no");
    answerQuestion(home, { print: firstQ.print, question: firstQ.question, choice: "stays" }, AT);
    expect(line("Gullwing Ferries", "Systems developer").ticked).toBe(true);

    // Second denial arrives later -> must re-ask source_no with a new question print (not stuck with against: true, question: undefined).
    suggest(
      home,
      {
        source: paper("Second paper also denies Systems developer.").link,
        change: { do: "evidence", kind: "role", name: "Systems developer", stance: "denies" },
        passage: "Second paper also denies Systems developer",
      },
      AT,
    );
    const secondLine = line("Gullwing Ferries", "Systems developer");
    expect(secondLine.against).toBe(true);
    expect(secondLine.ticked).toBe(false);
    expect(secondLine.question).toEqual(expect.any(String));
    const secondQs = questionsFor(secondLine);
    expect(secondQs).toHaveLength(1);
    expect(secondQs[0]!.kind).toBe("source_no");
    expect(secondQs[0]!.question).not.toBe(firstQ.question);

    // Part B: proposed on-file node with NO waiting affirming suggestions -> "stays" -> answerCard yes -> takeBackAnswer refused!
    home = fresh();
    const pAff = paper("Proposed Harbour pilot at Moorhen Press.");
    const nodeId = write(home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Moorhen Press", confirmationState: "owner_confirmed" }, on);
      const r = upsertCareerNode({ kind: "role", name: "Harbour pilot", validFrom: "2018", validTo: "2020", confirmationState: "proposed" }, on);
      linkCareerNodes({ fromId: r.id, toId: emp.id, relation: "role_at", confirmationState: "proposed" }, on);
      addCareerEvidence({ nodeId: r.id }, { sourceKind: "document", source: `${pAff.link}#line=1`, passage: "Harbour pilot" }, on);
      return r.id;
    });
    suggest(
      home,
      {
        source: paper("I was never a Harbour pilot.").link,
        change: { do: "evidence", kind: "role", name: "Harbour pilot", stance: "denies" },
        passage: "I was never a Harbour pilot",
      },
      AT,
    );

    const pilotBefore = line("Moorhen Press", "Harbour pilot");
    const pilotQ = questionsFor(pilotBefore)[0]!;
    expect(pilotQ.kind).toBe("source_no");
    const stayed = answerQuestion(home, { print: pilotQ.print, question: pilotQ.question, choice: "stays" }, AT);

    const pilotReady = line("Moorhen Press", "Harbour pilot");
    expect(pilotReady.ticked).toBe(true);
    const accepted = answerCard(home, { lines: [{ key: pilotReady.key, yes: true }] }, AT);
    expect(accepted.lines[0]!.state).toBe("saved");

    expect(() => takeBackAnswer(home, stayed.print, pilotQ.question)).toThrow(CardQuestionError);
    expect(read((db) => getCareerNode(nodeId, { db })?.confirmationState)).toBe("owner_confirmed");
  });

  it("refuses version undo cleanly without writing held text when oldNameFrom paper is held, and undoes cleanly when choosing existing node:<id>", () => {
    // Part A: holding the source paper after a version rename refuses takeBackAnswer cleanly without reverting name.
    const p4 = paper("Certificate Harbour safety 4 issued by Tidewell Institute.");
    const p5 = paper("Certificate Harbour safety 5 issued by Tidewell Institute.");
    const certId = write(home, (db) => {
      const node = upsertCareerNode(
        { kind: "certification", name: "Harbour safety 4", attributes: { issuer: "Tidewell Institute" }, confirmationState: "proposed" },
        { db, now: NOW },
      );
      addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${p4.link}#line=1`, passage: "Harbour safety 4" }, { db, now: NOW });
      return node.id;
    });
    const s4 = say(`${p4.link}#line=1`, { do: "fact", kind: "certification", name: "Harbour safety 4", issuer: "Tidewell Institute" }, "Harbour safety 4");
    const s5 = say(`${p5.link}#line=1`, { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: "Tidewell Institute" }, "Harbour safety 5");
    const certLine: CareerLine = {
      key: "cert-hold-undo-key-0000000000001",
      kind: "certification",
      name: "Harbour safety 4",
      ids: [s4, s5],
      fact: { id: certId, link: `sosia:fact/${certId}`, name: "Harbour safety 4", confirmed: false, from: null, to: null },
      sources: 2,
      ticked: false,
      against: false,
      unplaced: false,
      from: [],
      to: [],
      places: [
        { link: `${p4.link}#line=1`, name: "p4", passage: "Harbour safety 4" },
        { link: `${p5.link}#line=1`, name: "p5", passage: "Harbour safety 5" },
      ],
    };

    const [q] = questionsFor(certLine);
    expect(q!.kind).toBe("version");
    const res = answerQuestion(home, { print: q!.print, question: q!.question, choice: `s${s5}` }, { ...AT, line: certLine });
    expect(read((db) => getCareerNode(certId, { db })?.name)).toBe("Harbour safety 5");

    // Hold p4 (the source behind oldNameFrom = s4) -> undo MUST refuse without writing held name back!
    holdPaper(home, p4.id);
    expect(() => takeBackAnswer(home, res.print, q!.question)).toThrow(CardQuestionError);
    expect(read((db) => getCareerNode(certId, { db })?.name)).toBe("Harbour safety 5");

    // Part B: choosing existing node:<id> (no rename occurred, no waiting suggestion carries v4) undoes cleanly!
    home = fresh();
    const pExisting = paper("On-file Harbour safety 4 at Tidewell Institute.");
    const pNew = paper("Waiting Harbour safety 5 at Tidewell Institute.");
    const certId2 = write(home, (db) => {
      const node = upsertCareerNode(
        { kind: "certification", name: "Harbour safety 4", attributes: { issuer: "Tidewell Institute" }, confirmationState: "proposed" },
        { db, now: NOW },
      );
      addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${pExisting.link}#line=1`, passage: "Harbour safety 4" }, { db, now: NOW });
      return node.id;
    });
    const s5Only = say(`${pNew.link}#line=1`, { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: "Tidewell Institute" }, "Harbour safety 5");
    const certLine2: CareerLine = {
      key: "cert-node-choice-key-00000000001",
      kind: "certification",
      name: "Harbour safety 4",
      ids: [s5Only],
      fact: { id: certId2, link: `sosia:fact/${certId2}`, name: "Harbour safety 4", confirmed: false, from: null, to: null },
      sources: 2,
      ticked: false,
      against: false,
      unplaced: false,
      from: [],
      to: [],
      places: [
        { link: `${pExisting.link}#line=1`, name: "pExisting", passage: "Harbour safety 4" },
        { link: `${pNew.link}#line=1`, name: "pNew", passage: "Harbour safety 5" },
      ],
    };

    const [q2] = questionsFor(certLine2);
    expect(q2!.kind).toBe("version");
    expect(q2!.choices.map((c) => c.choice)).toContain(`node:${certId2}`);
    const kept = answerQuestion(home, { print: q2!.print, question: q2!.question, choice: `node:${certId2}` }, { ...AT, line: certLine2 });
    expect(kept.state).toBe("answered");

    // Undo succeeds cleanly without error because no rename occurred.
    takeBackAnswer(home, kept.print, q2!.question);
    expect(read((db) => getCareerNode(certId2, { db })?.name)).toBe("Harbour safety 4");
    expect(allAnswerRows()).toEqual([]);
  });

  describe("Undo of a \"which version\" answer when the old name was on file and came from no waiting line", () => {
    const made = (passage: string, more: Array<{ link: string; passage: string }> = []): { id: number; old: { id: number; link: string }; q: Question; undo: () => void } => {
      const old = paper(passage), other = paper("Harbour safety 5, earned later.");
      const id = write(home, (db) => {
        const node = upsertCareerNode({ kind: "certification", name: "Harbour safety 4", confirmationState: "owner_confirmed" }, { db, now: NOW });
        for (const one of [{ link: old.link, passage }, ...more]) addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: one.link, passage: one.passage }, { db, now: NOW });
        return node.id;
      });
      say(other.link, { do: "fact", kind: "certification", name: "Harbour safety 5" });
      const q = read((db) => openQuestions(db)).questions[0]!;
      expect(q.kind).toBe("version");
      const choice = q.choices.find((one) => one.label === "Harbour safety 5")!.choice;
      const done = answerQuestion(home, { print: q.print, question: q.question, choice }, AT);
      expect(nameOf(id)).toBe("Harbour safety 5");
      return { id, old, q, undo: () => takeBackAnswer(home, done.print, q.question, AT) };
    };
    const nameOf = (id: number): string => read((db) => getCareerNode(id, { db }))!.name;
    const kept = (): string => JSON.stringify(allAnswerRows());

    it("gives the name back that a paper on file says, and keeps none of its words", () => {
      const { id, q, undo } = made("Earned Harbour safety 4 in May.");
      expect(kept()).not.toContain("Harbour");
      undo();
      expect(nameOf(id)).toBe("Harbour safety 4");
      expect(allAnswerRows()).toEqual([]);
      expect(read((db) => openQuestions(db)).questions[0]).toEqual(q);
    });

    it("gives the name back that no paper says", () => {
      const { id, undo } = made("The fourth course on safety.");
      undo();
      expect(nameOf(id)).toBe("Harbour safety 4");
    });

    for (const passage of ["Earned Harbour safety 4 in May.", "The fourth course on safety."]) it(`does not, and says why, while the paper is held: ${passage}`, () => {
      const more = paper("A letter of thanks.");
      const { id, old, undo } = made(passage, [{ link: more.link, passage: "A letter of thanks." }]);
      holdPaper(home, old.id);
      expect(undo).toThrow("A source behind this answer is held; release it before taking this back.");
      expect(nameOf(id)).toBe("Harbour safety 5");
      releasePaper(home, old.id);
      undo();
      expect(nameOf(id)).toBe("Harbour safety 4");
    });

    for (const passage of ["Earned Harbour safety 4 in May.", "The fourth course on safety."]) it(`says that part was forgotten once it was, and none of the name is left: ${passage}`, () => {
      const more = paper("A letter of thanks.");
      const { id, old, undo } = made(passage, [{ link: more.link, passage: "A letter of thanks." }]);
      forget(home, old.link);
      expect(kept()).not.toContain("Harbour safety");
      expect(undo).toThrow("Part of this answer was forgotten; it cannot be taken back.");
      expect(nameOf(id)).toBe("Harbour safety 5");
    });

    it("an answer of an earlier version, which did not keep the name, never says that something was forgotten", () => {
      const { undo } = made("Earned Harbour safety 4 in May.");
      write(home, (db) => db.exec("UPDATE question_answers SET undo = json_remove(undo, '$.oldNameIn', '$.oldName')"));
      expect(undo).toThrow("The name it had before was not kept, so this answer cannot be taken back.");
    });
  });

  it("never offers an employer-less role from No employer named in which_stay for an employer-scoped tie", () => {
    const p1 = paper("First stay 2010-2012");
    const p2 = paper("Second stay 2016-2018");
    const pStray = paper("Stray Developer 2014");
    const pTie = paper("Used Glazing as Developer at Gullwing Ferries");
    const { stay1, stay2, strayId } = write(home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, on);
      const r1 = upsertCareerNode({ kind: "role", name: "Developer", identityKey: "dev-1", validFrom: "2010", validTo: "2012", confirmationState: "owner_confirmed" }, on);
      const r2 = upsertCareerNode({ kind: "role", name: "Developer", identityKey: "dev-2", validFrom: "2016", validTo: "2018", confirmationState: "owner_confirmed" }, on);
      const stray = upsertCareerNode({ kind: "role", name: "Developer", identityKey: "dev-stray", validFrom: "2014", validTo: "2015", confirmationState: "owner_confirmed" }, on);
      upsertCareerNode({ kind: "skill", name: "Glazing", confirmationState: "owner_confirmed" }, on);
      linkCareerNodes({ fromId: r1.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);
      linkCareerNodes({ fromId: r2.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);
      addCareerEvidence({ nodeId: r1.id }, { sourceKind: "document", source: `${p1.link}#line=1`, passage: "2010-2012" }, on);
      addCareerEvidence({ nodeId: r2.id }, { sourceKind: "document", source: `${p2.link}#line=1`, passage: "2016-2018" }, on);
      addCareerEvidence({ nodeId: stray.id }, { sourceKind: "document", source: `${pStray.link}#line=1`, passage: "2014" }, on);
      putTie(db, `${pTie.link}#line=1`, { kind: "skill", name: "Glazing", to: { kind: "role", name: "Developer", employer: "Gullwing Ferries" } });
      return { stay1: r1.id, stay2: r2.id, strayId: stray.id };
    });

    const tieLine = card("Gullwing Ferries").lines.find((l) => l.kind === "tie")!;
    const qs = questionsFor(tieLine);
    expect(qs).toHaveLength(1);
    expect(qs[0]!.kind).toBe("which_stay");
    const offered = qs[0]!.choices.map((c) => c.choice);
    expect(offered).toEqual([`node:${stay1}`, `node:${stay2}`]);
    expect(offered).not.toContain(`node:${strayId}`);
  });

  it("refuses out-of-order undo of an earlier employer_spelling rename until a later rename on the same employer is taken back first, then restores cleanly in LIFO order", () => {
    const pNode = paper("Worked at Gullwing Ferries.");
    const empId = write(home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, on);
      addCareerEvidence({ nodeId: emp.id }, { sourceKind: "document", source: `${pNode.link}#line=1`, passage: "Gullwing Ferries" }, on);
      db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, 'fact')").run("Gullwing Ferries ", `sosia:fact/${emp.id}`);
      return emp.id;
    });

    // Q1: rename Gullwing Ferries -> Gullwing Ferry Co
    const sCo = role(paper().link, "Systems developer", "Gullwing Ferry Co", "2018", "2020");
    const q1 = questionsFor(line("Gullwing Ferry Co", "Systems developer")).find((q) => q.kind === "employer_spelling")!;
    expect(q1).toBeDefined();
    const a1 = answerQuestion(home, { print: q1.print, question: q1.question, choice: `s${sCo}` }, AT);
    expect(read((db) => getCareerNode(empId, { db }))!.name).toBe("Gullwing Ferry Co");

    // Q2: rename Gullwing Ferry Co -> Gullwing Ferry Group
    const sGroup = role(paper().link, "Lead developer", "Gullwing Ferry Group", "2020", "2022");
    const q2 = questionsFor(line("Gullwing Ferry Group", "Lead developer")).find((q) => q.kind === "employer_spelling")!;
    expect(q2).toBeDefined();
    const a2 = answerQuestion(home, { print: q2.print, question: q2.question, choice: `s${sGroup}` }, AT);
    const afterQ2 = read((db) => getCareerNode(empId, { db }))!;
    expect(afterQ2.name).toBe("Gullwing Ferry Group");
    expect(afterQ2.attributes.aliases).toEqual(["Gullwing Ferries", "Gullwing Ferry Co"]);

    // Out-of-order takeBackAnswer(Q1) MUST be refused cleanly without touching name, aliases, or Q2.
    expect(() => takeBackAnswer(home, a1.print, q1.question)).toThrow(CardQuestionError);
    const stillQ2 = read((db) => getCareerNode(empId, { db }))!;
    expect(stillQ2.name).toBe("Gullwing Ferry Group");
    expect(stillQ2.attributes.aliases).toEqual(["Gullwing Ferries", "Gullwing Ferry Co"]);
    expect(allAnswerRows()).toHaveLength(2);

    // LIFO takeBackAnswer(Q2) then takeBackAnswer(Q1) restores everything cleanly.
    takeBackAnswer(home, a2.print, q2.question);
    const afterUndoQ2 = read((db) => getCareerNode(empId, { db }))!;
    expect(afterUndoQ2.name).toBe("Gullwing Ferry Co");
    expect(afterUndoQ2.key).toBe(careerNodeKey("employer", "Gullwing Ferry Co"));
    expect(afterUndoQ2.attributes.aliases).toEqual(["Gullwing Ferries"]);

    takeBackAnswer(home, a1.print, q1.question);
    const afterUndoQ1 = read((db) => getCareerNode(empId, { db }))!;
    expect(afterUndoQ1.name).toBe("Gullwing Ferries");
    expect(afterUndoQ1.key).toBe(careerNodeKey("employer", "Gullwing Ferries"));
    expect(afterUndoQ1.attributes.aliases).toBeUndefined();
    expect(allAnswerRows()).toEqual([]);
  });

  it("refreshes spellingClusters mid-batch when an existing unconfirmed employer node with ids: [] is confirmed in answerCard", () => {
    const pNode = paper("Gullwing Ferries is an unconfirmed employer on file.");
    const empId = write(home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "proposed" }, on);
      addCareerEvidence({ nodeId: emp.id }, { sourceKind: "document", source: `${pNode.link}#line=1`, passage: "Gullwing Ferries" }, on);
      return emp.id;
    });
    // A role on Gullwing Ferries plus a near-spelling employer so Gullwing Ferries participates in a spelling cluster.
    role(paper().link, "Systems developer", "Gullwing Ferries", "2018", "2021");
    role(paper().link, "Night dispatch lead", "Gullwing Ferry Co", "2019", "2020");

    // Answer the employer_spelling question as "other" (different firms) so Gullwing Ferries' employer line is tickable.
    const coRole = line("Gullwing Ferry Co", "Night dispatch lead");
    const spellQ = questionsFor(coRole).find((q) => q.kind === "employer_spelling")!;
    expect(spellQ).toBeDefined();
    answerQuestion(home, { print: spellQ.print, question: spellQ.question, choice: "other" }, AT);

    const gfCard = card("Gullwing Ferries");
    const empLine = gfCard.lines.find((l) => l.kind === "employer")!;
    const roleLine = gfCard.lines.find((l) => l.kind === "role" && l.name === "Systems developer")!;
    expect(empLine.ids).toEqual([]);
    expect(empLine.fact?.id).toBe(empId);
    expect(empLine.fact?.confirmed).toBe(false);

    // Confirm both the ids: [] employer line AND the role line in a single batch.
    const saved = answerCard(
      home,
      {
        lines: [
          { key: empLine.key, yes: true },
          { key: roleLine.key, yes: true },
        ],
      },
      AT,
    );
    expect(saved.lines.map((r) => r.state)).toEqual(["saved", "saved"]);
    expect(read((db) => getCareerNode(empId, { db })?.confirmationState)).toBe("owner_confirmed");
  });
});

describe("openQuestions: what Home asks (rt-83)", () => {
  type Listed = ReturnType<typeof openQuestions>;
  const list = (limit?: number): Listed => read((db) => openQuestions(db, limit ? { limit } : {}));
  const employer = (source: string, name: string, from?: string, to?: string): number =>
    say(source, { do: "fact", kind: "employer", name, ...(from ? { from } : {}), ...(to ? { to } : {}) });
  /** A job on file from one paper, with the dates that paper gives. */
  const onFile = (kind: "employer" | "role" | "certification", name: string, from: string, source: string, confirmed = true): number =>
    write(home, (db) => {
      const { id } = upsertCareerNode({ kind, name, validFrom: from, confirmationState: confirmed ? "owner_confirmed" : "inferred" }, { db, now: NOW });
      addCareerEvidence({ nodeId: id }, { source, sourceKind: "document", passage: `${name} since ${from}` }, { db, now: NOW });
      return id;
    });

  it("asks nothing when nothing disagrees", () => {
    role(paper().link, "Map maker", "Larkspur Maps", "2018", "2021");
    expect(list()).toEqual({ total: 0, questions: [] });
  });

  it("asks a start that two papers give differently, with both years, each with its source, on Home as on the page and in Waiting", () => {
    const resume = paper("Larkspur Maps since 2018"), profile = paper("Larkspur Maps since 2019");
    const id = onFile("employer", "Larkspur Maps", "2018", resume.link);
    employer(profile.link, "Larkspur Maps", "2019");
    const { total, questions } = list();
    expect(total).toBe(1);
    expect(questions[0]).toMatchObject({ kind: "dates", about: { link: `sosia:fact/${id}`, name: "Larkspur Maps" } });
    expect(questions[0]!.choices.map((c) => [c.label, c.sources.length])).toEqual([["2018", 1], ["2019", 1]]);
    expect(questions[0]!.ends).toBe("start");
    const { about: _about, ...asked } = questions[0]!;
    expect(read((db) => opened(db, id))!.fact.conflict).toEqual(asked);
    expect(line("Larkspur Maps", "Larkspur Maps").questions![0]).toEqual(asked);

    // Answered on Home: gone in all three. Undone: back in all three, and the year is what it was.
    answerQuestion(home, { print: asked.print, question: asked.question, choice: pick(asked, "2019") }, AT);
    expect(list().total).toBe(0);
    expect(read((db) => opened(db, id))!.fact.conflict).toBeUndefined();
    expect(line("Larkspur Maps", "Larkspur Maps").questions).toBeUndefined();
    expect(read((db) => getCareerNode(id, { db }))!.validFrom).toBe("2019");
    takeBackAnswer(home, asked.print, asked.question, AT);
    expect(list().questions[0]).toEqual(questions[0]);
    expect(read((db) => opened(db, id))!.fact.conflict).toEqual(asked);
    expect(read((db) => getCareerNode(id, { db }))!.validFrom).toBe("2018");
  });

  it("puts a job's dates first, then the same firm, one job or two, says no, and another thing's dates last; newest work first", () => {
    for (const [name, from] of [["Old Mill", "1999"], ["New Mill", "2020"]] as const) {
      role(paper().link, "Miller", name, from, String(Number(from) + 2));
      role(paper().link, "Miller", name, String(Number(from) + 1), String(Number(from) + 2));
    }
    say(paper().link, { do: "fact", kind: "project", name: "Kiln diary", employer: "Kiln House", from: "2022", to: "2024" });
    say(paper().link, { do: "fact", kind: "project", name: "Kiln diary", employer: "Kiln House", from: "2023", to: "2024" });
    role(paper().link, "Software engineer", "Twin Forge", "2010", "2012");
    role(paper().link, "Mechanical engineer", "Twin Forge", "2010", "2012");
    employer(paper().link, "Gullwing Ferries");
    employer(paper().link, "Gullwing Ferry Co");
    const all = list(10);
    expect(all.questions.map((q) => [q.kind, q.about.name, q.about.at ?? null])).toEqual([
      ["dates", "Miller", "New Mill"],
      ["dates", "Miller", "Old Mill"],
      ["employer_spelling", all.questions[2]!.about.name, null],
      ["one_or_two", all.questions[3]!.about.name, "Twin Forge"],
      ["dates", "Kiln diary", "Kiln House"],
    ]);
    // One question is asked once, however many lines carry it.
    expect(new Set(all.questions.map((q) => q.question)).size).toBe(all.total);
    expect(list().questions).toEqual(all.questions.slice(0, 3));
    expect(list().total).toBe(5);
  });

  it("puts a question answered with Later after all others, and never counts it as answered", () => {
    for (const name of ["Ash Press", "Birch Press"]) {
      role(paper().link, "Printer", name, "2010", "2014");
      role(paper().link, "Printer", name, "2011", "2014");
    }
    const first = list().questions[0]!;
    answerQuestion(home, { print: first.print, question: first.question, choice: "later" }, AT);
    expect(list().questions.at(-1)!.question).toBe(first.question);
    expect(list().total).toBe(2);
  });

  it("asks nothing while one of its papers is held, whoever gave the other year, and asks again when it is let go", () => {
    const resume = paper("Larkspur Maps since 2018"), profile = paper("Larkspur Maps since 2019");
    const id = onFile("employer", "Larkspur Maps", "2018", resume.link);
    // A second free paper names it too, so the job itself stays shown while the first is held.
    write(home, (db) => addCareerEvidence({ nodeId: id }, { source: profile.link, sourceKind: "document", passage: "Larkspur Maps" }, { db, now: NOW }));
    employer(profile.link, "Larkspur Maps", "2019");
    expect(list().total).toBe(1);
    for (const one of [resume, profile]) {
      holdPaper(home, one.id);
      const said = list();
      expect(said, "no question, no count").toEqual({ total: 0, questions: [] });
      expect(read((db) => opened(db, id))?.fact.conflict).toBeUndefined();
      releasePaper(home, one.id);
      expect(list().total).toBe(1);
    }
  });

  it("asks which version a certificate is, and not while a paper of it is held", () => {
    const own = paper("Harbour safety 4, earned 2018"), other = paper("Harbour safety 5");
    onFile("certification", "Harbour safety 4", "2018", own.link);
    say(other.link, { do: "fact", kind: "certification", name: "Harbour safety 5" });
    expect(list().questions.map((q) => [q.kind, q.about.name])).toEqual([["version", "Harbour safety 4"]]);
    holdPaper(home, own.id);
    expect(list()).toEqual({ total: 0, questions: [] });
    releasePaper(home, own.id);
    expect(list().total).toBe(1);
  });

  it("leads to Waiting where the line has no page yet", () => {
    const first = role(paper().link, "Printer", "Ash Press", "2010", "2014");
    role(paper().link, "Printer", "Ash Press", "2011", "2014");
    expect(list().questions[0]!.about).toEqual({ link: `sosia:suggestion/${first}`, name: "Printer", at: "Ash Press" });
  });

  it("every question that leads to a page stands at the top of that page, word for word", () => {
    const a = onFile("employer", "Larkspur Maps", "2018", paper().link, false);
    employer(paper().link, "Larkspur Maps", "2019");
    onFile("role", "Lead printer", "2001", paper().link);
    say(paper().link, { do: "fact", kind: "role", name: "Lead printer", from: "2003" });
    onFile("certification", "Harbour safety 4", "2018", paper().link);
    say(paper().link, { do: "fact", kind: "certification", name: "Harbour safety 5" });
    const onPages = list(10).questions.filter((q) => q.about.link.startsWith("sosia:fact/"));
    expect(onPages.map((q) => q.about.link)).toContain(`sosia:fact/${a}`);
    expect(onPages.length).toBeGreaterThanOrEqual(2);
    for (const q of onPages) {
      const there = read((db) => opened(db, Number(q.about.link.slice("sosia:fact/".length))))!.fact.conflict;
      expect({ question: there?.question, print: there?.print }, q.about.name).toEqual({ question: q.question, print: q.print });
    }
  });

  const counts = () =>
    read((db) => ({
      facts: db.prepare("SELECT id, kind, name, valid_from, valid_to, attributes, confirmation_state, updated_at FROM career_nodes ORDER BY id").all(),
      edges: db.prepare("SELECT * FROM career_edges ORDER BY id").all(),
      evidence: db.prepare("SELECT id, target, source FROM career_evidence ORDER BY id").all(),
      suggestions: db.prepare("SELECT id, state, what, undo FROM suggestions ORDER BY id").all(),
      answers: db.prepare("SELECT question, answer, undo, state FROM question_answers ORDER BY question").all(),
    }));
  const own = (q: Question, dates: { from?: string; to?: string | null }) => answerQuestion(home, { print: q.print, question: q.question, dates }, AT);

  describe("a year the owner types (review of #314)", () => {
    it("answers the question of a job that only waits and says yes to nothing; Undo is exact", () => {
      role(paper().link, "Lead printer", "Ash Press", "2010", "2014");
      role(paper().link, "Lead printer", "Ash Press", "2010", "2015");
      const before = counts(), q = list().questions[0]!;
      own(q, { to: "2013" });
      const { answers: _a, ...was } = before, { answers, ...now } = counts();
      expect(now, "no fact, no employer, no yes").toEqual(was);
      expect(answers).toHaveLength(1);
      expect(list().total).toBe(0);
      // It still waits, with their year and without a question.
      const waits = line("Ash Press", "Lead printer");
      expect(waits.questions).toBeUndefined();
      expect(waits.to.map((one) => one.at)).toEqual(["2013"]);
      takeBackAnswer(home, q.print, q.question, AT);
      expect(counts()).toEqual(before);
      expect(list().questions[0]).toEqual(q);
    });

    it("is the year the job gets when they say yes to it later", () => {
      role(paper().link, "Lead printer", "Ash Press", "2010", "2014");
      role(paper().link, "Lead printer", "Ash Press", "2010", "2015");
      own(list().questions[0]!, { to: "2013" });
      const waits = line("Ash Press", "Lead printer");
      answerCard(home, { lines: [{ key: waits.key, yes: true }] }, AT);
      expect(read((db) => db.prepare("SELECT valid_from, valid_to FROM career_nodes WHERE kind = 'role'").all())).toEqual([{ valid_from: "2010", valid_to: "2013" }]);
    });

    it("changes only the end that was asked of a job on file, leaves what waits, and is not asked again", () => {
      const id = onFile("employer", "Larkspur Maps", "2018", paper().link);
      employer(paper().link, "Larkspur Maps", "2019", "2022");
      const before = counts(), q = list().questions[0]!;
      own(q, { from: "2017" });
      expect(read((db) => getCareerNode(id, { db }))).toMatchObject({ validFrom: "2017", validTo: null });
      expect(counts().suggestions).toEqual(before.suggestions);
      expect(list().total).toBe(0);
      expect(read((db) => opened(db, id))!.fact.conflict).toBeUndefined();
      expect(line("Larkspur Maps", "Larkspur Maps").from.map((one) => one.at)).toEqual(["2017"]);
      // A paper with yet another year is a new question.
      const more = employer(paper().link, "Larkspur Maps", "2021", "2022");
      expect(more).toBeGreaterThan(0);
      expect(list().total).toBe(1);
      write(home, (db) => db.prepare("DELETE FROM suggestions WHERE id = ?").run(more));
      takeBackAnswer(home, q.print, q.question, AT);
      expect(counts()).toEqual(before);
    });

    it("is not asked again on a name that was joined", () => {
      const keep = onFile("employer", "Larkspur Maps", "2018", paper().link);
      const drop = onFile("employer", "Larkspur Mapmakers", "2019", paper().link);
      joinFacts(home, keep, drop, { now: new Date(NOW) });
      const q = list().questions[0]!;
      const before = counts();
      own(q, { from: "2017" });
      expect(list()).toEqual({ total: 0, questions: [] });
      expect(read((db) => opened(db, keep))!.fact.conflict).toBeUndefined();
      takeBackAnswer(home, q.print, q.question, AT);
      expect(counts()).toEqual(before);
      expect(list().questions[0]).toEqual(q);
    });

    it("stays the owner's when a paper that gave another year, or the same one, is held or forgotten", () => {
      const resume = paper("Larkspur Maps since 2018"), profile = paper("Larkspur Maps since 2019");
      const id = onFile("employer", "Larkspur Maps", "2018", resume.link);
      const s = employer(profile.link, "Larkspur Maps", "2019");
      const q = list().questions[0]!;
      own(q, { from: "2019" });
      expect(s).toBeGreaterThan(0);
      holdPaper(home, profile.id);
      expect(read((db) => getCareerNode(id, { db }))!.validFrom).toBe("2019");
      releasePaper(home, profile.id);
      forget(home, profile.link);
      expect(read((db) => getCareerNode(id, { db }))!.validFrom).toBe("2019");
    });

    it("can say that it goes on, and refuses what does not answer the question", () => {
      role(paper().link, "Lead printer", "Ash Press", "2010", "2014");
      role(paper().link, "Lead printer", "Ash Press", "2010", "2015");
      const q = list().questions[0]!, before = counts();
      for (const dates of [{}, { from: "2009" }, { from: "2009", to: "2013" }, { to: "2009" }, { to: "13" }, { to: "2013-02-30" }, { to: "s1" }] as Array<{ from?: string; to?: string }>) {
        expect(() => own(q, dates), JSON.stringify(dates)).toThrow(expect.objectContaining({ code: "bad_request" }));
      }
      expect(counts()).toEqual(before);
      own(q, { to: null });
      expect(line("Ash Press", "Lead printer").to).toEqual([]);
      expect(list().total).toBe(0);
    });

    it("belongs to a question about dates only", () => {
      employer(paper().link, "Gullwing Ferries");
      employer(paper().link, "Gullwing Ferry Co");
      const q = list().questions[0]!;
      expect(() => own(q, { from: "2013" })).toThrow(expect.objectContaining({ code: "bad_request" }));
    });
  });

  describe("no kind is asked while a paper on any side of it is held (review of #314)", () => {
    const fact = (kind: "employer" | "role" | "certification", name: string, sources: string[], from?: string, more: Record<string, unknown> = {}): number =>
      write(home, (db) => {
        const { id } = upsertCareerNode({ kind, name, ...(from ? { validFrom: from } : {}), confirmationState: "owner_confirmed", ...more }, { db, now: NOW });
        for (const source of sources) {
          const { text } = db.prepare("SELECT text FROM documents WHERE id = ?").get(Number(source.split("/").at(-1))) as { text: string };
          addCareerEvidence({ nodeId: id }, { source, sourceKind: "document", passage: text }, { db, now: NOW });
        }
        return id;
      });
    const sides: Record<string, () => { kind: string; papers: Array<{ id: number }>; beside?: Array<{ id: number; link: string }>; page?: number }> = {
      "dates, two papers that wait": () => {
        const a = paper(), b = paper();
        role(a.link, "Printer", "Ash Press", "2010", "2014");
        role(b.link, "Printer", "Ash Press", "2011", "2014");
        return { kind: "dates", papers: [a, b] };
      },
      "dates, on file and waiting": () => {
        const a = paper(), b = paper();
        const page = fact("employer", "Larkspur Maps", [a.link, paper().link], "2018");
        employer(b.link, "Larkspur Maps", "2019");
        return { kind: "dates", papers: [a, b], page };
      },
      "dates, a waiting line with two papers of one year": () => {
        const a = paper(), b = paper(), c = paper();
        const page = fact("employer", "Larkspur Maps", [paper().link], "2018");
        employer(a.link, "Larkspur Maps", "2019");
        employer(b.link, "Larkspur Maps", "2019");
        employer(c.link, "Larkspur Maps", "2020");
        return { kind: "dates", papers: [], beside: [a, b, c], page };
      },
      "dates, a joined name": () => {
        const a = paper(), b = paper();
        const page = fact("employer", "Larkspur Maps", [a.link], "2018"), drop = fact("employer", "Larkspur Mapmakers", [b.link], "2019");
        joinFacts(home, page, drop, { now: new Date(NOW) });
        return { kind: "dates", papers: [a, b], page };
      },
      "the same firm, both wait": () => {
        const a = paper(), b = paper();
        employer(a.link, "Gullwing Ferries");
        employer(b.link, "Gullwing Ferry Co");
        return { kind: "employer_spelling", papers: [a, b] };
      },
      "the same firm, on file and on a waiting line too": () => {
        const a = paper("Gullwing Ferry Co"), b = paper("GF Seaways"), c = paper(), d = paper();
        fact("employer", "Gullwing Ferry Co", [a.link, b.link], undefined, { attributes: { aliases: ["GF Seaways"] } });
        role(c.link, "Cook", "GF Seaways");
        role(d.link, "Deckhand", "Gullwing Ferries");
        expect(list().questions[0]!.choices.map((one) => one.label)).toContain("Gullwing Ferry Co");
        return { kind: "employer_spelling", papers: [a, b, d], beside: [c] };
      },
      "one job or two": () => {
        const a = paper(), b = paper();
        role(a.link, "Software engineer", "Twin Forge", "2010", "2012");
        role(b.link, "Mechanical engineer", "Twin Forge", "2010", "2012");
        return { kind: "one_or_two", papers: [a, b] };
      },
      "one says no": () => {
        const a = paper(), b = paper("Never a kiln master.");
        role(a.link, "Kiln master", "Kiln House", "2018", "2021");
        suggest(home, { source: b.link, change: { do: "evidence", kind: "role", name: "Kiln master", stance: "denies" }, passage: "Never a kiln master" }, AT);
        return { kind: "source_no", papers: [a, b] };
      },
      "which version": () => {
        const a = paper(), b = paper();
        const page = fact("certification", "Harbour safety 4", [a.link, paper().link], "2018");
        say(b.link, { do: "fact", kind: "certification", name: "Harbour safety 5" });
        return { kind: "version", papers: [a, b], page };
      },
    };
    for (const [name, make] of Object.entries(sides)) {
      it(name, () => {
        const { kind, papers, beside = [], page } = make();
        const there = (): Question | undefined => (page === undefined ? undefined : read((db) => opened(db, page))?.fact.conflict);
        expect(list(10).questions.map((q) => q.kind)).toContain(kind);
        if (page !== undefined) expect(there()?.kind).toBe(kind);
        for (const [n, one] of papers.entries()) {
          holdPaper(home, one.id);
          expect(list(10), `side ${n + 1}: no question, no count`).toEqual({ total: 0, questions: [] });
          expect(there(), `side ${n + 1}: nothing on the page`).toBeUndefined();
          releasePaper(home, one.id);
          expect(list(10).questions.map((q) => q.kind), `side ${n + 1}: back`).toContain(kind);
        }
        // What is still asked when a whole waiting line is held rests on free papers alone.
        for (const one of beside) {
          holdPaper(home, one.id);
          expect(list(10).total).toBe(1);
          expect(JSON.stringify([list(10), there()])).not.toContain(`"${one.link}"`);
          releasePaper(home, one.id);
        }
      });
    }

    it("which stay: the stays, the tie, and the firm whose name only a held paper gives", () => {
      const a = paper("Cook from 2010"), b = paper("Cook from 2015"), c = paper("Bread at Old Galley"), firm = paper("Old Galley");
      const at = fact("employer", "Old Galley", [firm.link]);
      for (const [one, from, to] of [[a, "2010", "2012"], [b, "2015", "2017"]] as const) {
        const id = fact("role", "Cook", [one.link], from, { validTo: to, identityKey: `cook-${from}` });
        write(home, (db) => linkCareerNodes({ fromId: id, toId: at, relation: "role_at", confirmationState: "owner_confirmed" }, { db, now: NOW }));
      }
      write(home, (db) => putTie(db, c.link, { kind: "skill", name: "Bread", to: { kind: "role", name: "Cook", employer: "Old Galley" } }));
      expect(list().questions.map((q) => q.kind)).toEqual(["which_stay"]);
      for (const one of [a, b, c]) {
        holdPaper(home, one.id);
        expect(list()).toEqual({ total: 0, questions: [] });
        releasePaper(home, one.id);
      }
      // The tie's own paper names the firm, so the firm's paper alone hides nothing.
      holdPaper(home, firm.id);
      expect(list().total).toBe(1);
    });

    it("the firm a job was at, when only a held paper gives its name", () => {
      const secret = paper("Gullwing Ferry Co"), free = paper("GF Seaways");
      fact("employer", "Gullwing Ferry Co", [secret.link, free.link], undefined, { attributes: { aliases: ["GF Seaways"] } });
      role(paper().link, "Cook", "GF Seaways", "2010", "2014");
      role(paper().link, "Cook", "GF Seaways", "2011", "2014");
      expect(list().total).toBe(1);
      holdPaper(home, secret.id);
      expect(list()).toEqual({ total: 0, questions: [] });
      releasePaper(home, secret.id);
      holdPaper(home, free.id);
      expect(list().total, "the name is in the other paper").toBe(1);
    });
  });

  describe("while a paper of it is held, a question is asked when the open papers alone give all of it", () => {
    /** Larkspur Maps on file since 2018, by an open paper; another open one says 2019; and a talk that says what is given here. */
    const twoYears = (talk: string): { id: number; talk: { id: number; link: string } } => {
      const id = onFile("employer", "Larkspur Maps", "2018", paper("Larkspur Maps since 2018").link), held = paper(talk);
      write(home, (db) => addCareerEvidence({ nodeId: id }, { source: held.link, sourceKind: "document", passage: talk }, { db, now: NOW }));
      employer(paper("Larkspur Maps since 2019").link, "Larkspur Maps", "2019");
      return { id, talk: held };
    };
    const there = (id: number) => read((db) => opened(db, id))?.fact.conflict;
    const same = (q: Question | undefined) => q && [q.kind, q.question, q.choices.map((one) => [one.choice, one.label])];

    it("asks the same question, without the held paper under it, on Home and on the page; its receipt stays, and its Undo works", () => {
      const { id, talk } = twoYears("Quibblewax talk of Larkspur Maps in 2018"), before = list();
      holdPaper(home, talk.id);
      const now = list();
      expect([now.total, same(now.questions[0]), same(there(id))]).toEqual([1, same(before.questions[0]), same(before.questions[0])]);
      expect(JSON.stringify([now, there(id)])).not.toMatch(/Quibblewax/);
      const q = now.questions[0]!;
      answerQuestion(home, { print: q.print, question: q.question, choice: pick(q, "2019") }, AT);
      expect(list().total).toBe(0);
      expect(read((db) => answersShown(db)), "it was asked while that was held").toEqual([q.question]);
      takeBackAnswer(home, q.print, q.question, AT);
      expect(list()).toEqual(now);
    });

    it("its receipt goes when another paper of it is held since", () => {
      const { talk } = twoYears("A talk of Larkspur Maps");
      holdPaper(home, talk.id);
      const q = list().questions[0]!, open = Number(/sosia:document\/(\d+)/.exec(q.choices[0]!.sources[0]!.link)![1]);
      answerQuestion(home, { print: q.print, question: q.question, choice: pick(q, "2019") }, AT);
      holdPaper(home, open);
      expect(read((db) => answersShown(db))).toEqual([]);
      releasePaper(home, open);
      expect(read((db) => answersShown(db))).toEqual([q.question]);
    });

    it("stays away when the year on file is not said whole by an open paper, or not at all", () => {
      for (const [said, file] of [["Larkspur Maps", "2018"], ["Larkspur Maps, 2018", "2018-04"]] as const) {
        home = fresh();
        const id = onFile("employer", "Larkspur Maps", file, paper(said).link, false), held = paper("Larkspur Maps since April 2018");
        write(home, (db) => { db.prepare("UPDATE career_evidence SET passage = ?").run(said); addCareerEvidence({ nodeId: id }, { source: held.link, sourceKind: "document", passage: "Larkspur Maps since April 2018" }, { db, now: NOW }); });
        // Two open papers differ between themselves as well: the third choice would be missing.
        for (const year of ["2019", "2021"]) employer(paper().link, "Larkspur Maps", year);
        expect(list().questions[0]!.choices, said).toHaveLength(3);
        holdPaper(home, held.id);
        expect([list(), there(id)], said).toEqual([{ total: 0, questions: [] }, undefined]);
        releasePaper(home, held.id);
        expect(list().total, said).toBe(1);
      }
    });

    it("stays away when only the held paper gives a name in it", () => {
      const { talk } = twoYears("Larkspur Maps"), all = (sql: string, ...args: string[]) => write(home, (db) => db.prepare(sql).run(...args));
      all("UPDATE career_evidence SET passage = 'There since 2018' WHERE source <> ?", talk.link);
      expect(list().total).toBe(1);
      holdPaper(home, talk.id);
      expect(list()).toEqual({ total: 0, questions: [] });
    });

    it("stays away when a name that was joined gives a year that is not shown", () => {
      const { id } = twoYears("A talk of Larkspur Maps"), other = paper("Larkspur Mapmakers since 2016"), drop = onFile("employer", "Larkspur Mapmakers", "2016", other.link, false);
      joinFacts(home, id, drop, { now: new Date(NOW) });
      expect(list().questions[0]!.choices.map((one) => one.label)).toEqual(["2016", "2018", "2019"]);
      holdPaper(home, other.id);
      expect([list(), there(id)]).toEqual([{ total: 0, questions: [] }, undefined]);
    });

    it("which stay: stays away when a stay is left out by a year that is not shown", () => {
      const at = onFile("employer", "Old Galley", "2000", paper("Old Galley").link), stay = (from: string, n: number, source: string, confirmed = true) => write(home, (db) => {
        const { id } = upsertCareerNode({ kind: "role", name: "Cook", validFrom: from, identityKey: `cook-${n}`, confirmationState: confirmed ? "owner_confirmed" : "inferred" }, { db, now: NOW });
        addCareerEvidence({ nodeId: id }, { source, sourceKind: "document", passage: `Cook from ${from}` }, { db, now: NOW });
        linkCareerNodes({ fromId: id, toId: at, relation: "role_at", confirmationState: "owner_confirmed" }, { db, now: NOW });
        return id;
      });
      stay("2010", 1, paper("Cook from 2010").link), stay("2010", 2, paper("Cook from 2010, the night shift").link);
      const held = paper("Cook from 1999"), third = stay("1999", 3, held.link, false);
      const open = paper("Cook"), bread = paper("Bread at Old Galley");
      write(home, (db) => { addCareerEvidence({ nodeId: third }, { source: open.link, sourceKind: "document", passage: "Cook" }, { db, now: NOW }); });
      write(home, (db) => putTie(db, bread.link, { kind: "skill", name: "Bread", to: { kind: "role", name: "Cook", employer: "Old Galley", from: "2010" } } as never));
      expect(list().questions[0]).toMatchObject({ kind: "which_stay", choices: [{}, {}] });
      holdPaper(home, held.id);
      expect(list()).toEqual({ total: 0, questions: [] });
    });
  });

  it("counts a paper for a year only when it gives that year", () => {
    const id = onFile("employer", "Larkspur Maps", "2018", paper("Larkspur Maps since 2018").link);
    const letter = paper("Kept the tools at Larkspur Maps");
    write(home, (db) => addCareerEvidence({ nodeId: id }, { source: letter.link, sourceKind: "document", passage: "Kept the tools at Larkspur Maps" }, { db, now: NOW }));
    employer(paper().link, "Larkspur Maps", "2019");
    expect(list().questions[0]!.choices.map((c) => [c.label, c.sources.map((one) => one.passage)[0], c.sources.length, c.unsaid])).toEqual([["2018", "Larkspur Maps since 2018", 1, undefined], ["2019", expect.any(String), 1, undefined]]);
  });

  it("says so when no paper names the year on file, and still shows them", () => {
    const id = onFile("employer", "Larkspur Maps", "2018", paper().link);
    write(home, (db) => db.prepare("UPDATE career_evidence SET passage = 'Larkspur Maps' WHERE target = ?").run(`node:${id}`));
    employer(paper().link, "Larkspur Maps", "2019");
    expect(list().questions[0]!.choices[0]).toMatchObject({ label: "2018", unsaid: true, sources: [{ passage: "Larkspur Maps" }] });
  });

  it("a page whose year the owner picked never says that its sources agree", () => {
    const id = onFile("employer", "Larkspur Maps", "2018", paper().link);
    employer(paper().link, "Larkspur Maps", "2019");
    const q = list().questions[0]!;
    expect(read((db) => opened(db, id))!.head.differed).toBeUndefined();
    answerQuestion(home, { print: q.print, question: q.question, choice: pick(q, "2019") }, AT);
    expect(read((db) => opened(db, id))!.head.differed).toBe(true);
    takeBackAnswer(home, q.print, q.question, AT);
    expect(read((db) => opened(db, id))!.head.differed).toBeUndefined();
  });

  it("an answer may be shown until a paper of its question is held, and not after it was taken back", () => {
    const a = paper("Larkspur Maps since 2018"), b = paper("Larkspur Maps since 2019");
    onFile("employer", "Larkspur Maps", "2018", a.link);
    employer(b.link, "Larkspur Maps", "2019");
    const q = list().questions[0]!, shown = () => read((db) => answersShown(db));
    for (const answer of ["later", "unknown", pick(q, "2018")]) {
      answerQuestion(home, { print: q.print, question: q.question, choice: answer }, AT);
      expect(shown()).toEqual([q.question]);
      for (const one of [a, b]) {
        holdPaper(home, one.id);
        expect(shown()).toEqual([]);
        releasePaper(home, one.id);
        expect(shown()).toEqual([q.question]);
      }
      takeBackAnswer(home, q.print, q.question, AT);
      expect(shown()).toEqual([]);
    }
  });

  it("the page of a role does not ask about its firm's name while a paper of that firm is held", () => {
    const secret = paper("Gullwing Ferry Co"), free = paper("GF Seaways");
    const firm = onFile("employer", "Gullwing Ferry Co", "2010", secret.link), cook = onFile("role", "Cook", "2010", free.link);
    write(home, (db) => {
      addCareerEvidence({ nodeId: firm }, { source: free.link, sourceKind: "document", passage: "GF Seaways" }, { db, now: NOW });
      linkCareerNodes({ fromId: cook, toId: firm, relation: "role_at", confirmationState: "owner_confirmed" }, { db, now: NOW });
    });
    role(paper().link, "Cook", "Gullwing Ferry Co", "2010");
    role(paper().link, "Deckhand", "Gullwing Ferries");
    const there = () => [firm, cook].map((id) => read((db) => opened(db, id))?.fact.conflict?.kind);
    expect(there()).toContain("employer_spelling");
    holdPaper(home, secret.id);
    expect(there()).toEqual([undefined, undefined]);
    expect(list().total).toBe(0);
  });

  it("has the next question within 1 s of an answer on a twin with 300 disputed lines", () => {
    write(home, (db) => {
      const add = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, 'Made-up words', ?, ?)");
      for (let i = 0; i < 300; i += 1)
        for (const from of ["2008", "2009"])
          add.run(`letter-${i}-${from}`, JSON.stringify({ do: "fact", kind: "role", name: `Printer ${i}`, employer: `Press number ${i % 60}`, from, to: "2012" }), `many-${i}-${from}`, NOW);
    });
    const first = list().questions[0]!;
    expect(list().total).toBe(300);
    const start = performance.now();
    answerQuestion(home, { print: first.print, question: first.question, choice: first.choices[0]!.choice }, AT);
    const next = list();
    const took = performance.now() - start;
    console.info(`rt-83: answer and next question with 300 disputed lines: ${Math.round(took)} ms`);
    expect(next.total).toBe(299);
    expect(took).toBeLessThan(1000);
  }, 30_000);
});
