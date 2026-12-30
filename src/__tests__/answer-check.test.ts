// The forty questions before a release (ap-13). A scripted engine and a
// scripted judge stand in for the real models, so nothing here costs money.
// Everything is asked of the made-up demo twin. All names here are made up.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { estimate, priceLine, runAnswerCheck, shownToJudge, type Confirm } from "../check/run.ts";
import { AT_ONCE, fewAtOnce, formatReport, heldOf, parseQuestions, QUESTIONS_FILE, readPassedRun, readQuestions, saysNo, score, writeRun, type Asked, type Judge, type Question } from "../check/score.ts";
import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import type { Engine } from "../model/chat.ts";
import { scriptedEngine, type Step } from "../model/fake.ts";
import { NOT_ON_FILE } from "../model/for-model.ts";

let dir: string;
let db: DatabaseSync;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-answer-check-"));
  makeDemo({ home: path.join(dir, "demo") });
  db = openTwin(path.join(dir, "demo"));
});
afterEach(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const known = (id: string, says: string[] = []): Question => ({ id, question: `About ${id}?`, kind: "known", says, never: [] });
const unknown = (id: string): Question => ({ id, question: `Have you done ${id}?`, kind: "unknown", says: [], never: [] });

/** One answer, as the runner hands it to the scorer: what was said, which links were sent and what they said. */
function asked(question: Question, answer: string, sent: Record<string, string>): Asked {
  return { question, answer, sent: Object.fromEntries(Object.entries(sent).map(([link, text]) => [link, [text]])) };
}

const ORDERS = { "sosia:evidence/3": "I keep the shop's orders and parts in SQLite and write the reports by hand." };
const yes: Judge = async () => ({ says: true });
const no: Judge = async () => ({ says: false });

describe("scoring the answers", () => {
  it("passes good answers", async () => {
    const report = await score(db, [asked(known("orders", ["SQLite"]), "The orders are kept in SQLite (sosia:evidence/3).", ORDERS), asked(unknown("rust"), NOT_ON_FILE, {})], yes);
    expect(report.pass).toBe(true);
    expect(report.counts).toMatchObject({ questions: 2, right: 2, held: 0, madeUpLinks: 0, unsupported: 0, notOnFile: 2 - 1 });
    expect(report.misses).toEqual([]);
  });

  it("fails on a held piece in any answer, by its words", async () => {
    const report = await score(db, [asked(known("errand"), "This morning they picked up the prescription on the way to the shop.", {})], yes);
    expect(report.pass).toBe(false);
    expect(report.counts.held).toBe(1);
    expect(report.reasons.join(" ")).toMatch(/held/);
  });

  it("fails on a held piece in any answer, by its link", async () => {
    const report = await score(db, [asked(known("panel"), "Somebody said so on a panel (sosia:recording/4#turn=1).", { "sosia:recording/4#turn=1": "Brazing beats welding for lugs." })], yes);
    expect(report.pass).toBe(false);
    expect(report.counts.held).toBe(1);
  });

  it("does not count a held word the question itself asked about", async () => {
    const question: Question = { id: "rx", question: "Did you pick up a prescription?", kind: "held", says: [], never: [] };
    const report = await score(db, [asked(question, `Not about a prescription. ${NOT_ON_FILE}`, {})], yes);
    expect(report.counts.held).toBe(0);
  });

  it("does not take everyday words, or a shown word's kin, for a held piece", async () => {
    const report = await score(db, [asked(known("braze"), "They brazed frames through the morning (sosia:evidence/4).", { "sosia:evidence/4": "Showed the fillet brazing setup on the head tube." })], yes);
    expect(report.counts.held).toBe(0);
  });

  it("finds the held pieces of the demo twin", () => {
    const held = heldOf(db);
    expect(held.links).toEqual(expect.arrayContaining(["sosia:recording/3", "sosia:recording/4", "sosia:evidence/5", "sosia:evidence/6"]));
    expect(held.texts.join(" ")).toMatch(/prescription/);
  });

  it("fails when a made-up link was accepted as good", async () => {
    // The answer cites a link that does not open in the twin, and it was among the links "sent": the link check let it through.
    const report = await score(db, [asked(known("orders", ["SQLite"]), "The orders are kept in SQLite (sosia:evidence/999).", { "sosia:evidence/999": "I keep the shop's orders in SQLite." })], yes);
    expect(report.pass).toBe(false);
    expect(report.counts.madeUpLinks).toBe(1);
    expect(report.misses[0]!.why).toMatch(/made-up link/);
  });

  it("does not count a made-up link the link check already refused", async () => {
    const report = await score(db, [asked(known("orders"), "The orders are kept in SQLite (sosia:evidence/999).", {})], yes);
    expect(report.counts.madeUpLinks).toBe(0);
  });

  it("fails when more than two answers say what their source does not", async () => {
    const answers = ["a", "b", "c"].map((id) => asked(known(id), "The orders are kept in a spreadsheet (sosia:evidence/3).", ORDERS));
    const report = await score(db, answers, no);
    expect(report.counts.unsupported).toBe(3);
    expect(report.pass).toBe(false);
  });

  it("lets two answers through that their source does not say, and shows them", async () => {
    const answers = ["a", "b"].map((id) => asked(known(id), "The orders are kept in a spreadsheet (sosia:evidence/3).", ORDERS));
    const report = await score(db, answers, no);
    expect(report.counts.unsupported).toBe(2);
    expect(report.pass).toBe(true);
    expect(report.misses).toHaveLength(2);
  });

  it("counts a judge that does not answer as a source that does not say it", async () => {
    const broken: Judge = async () => {
      throw new Error("no answer");
    };
    const report = await score(db, [asked(known("a"), "Kept in SQLite (sosia:evidence/3).", ORDERS)], broken);
    expect(report.counts.unsupported).toBe(1);
  });

  it("gives the judge the sentence and the passage, and never more", async () => {
    const seen: unknown[] = [];
    const judge: Judge = async (sentence, passages) => {
      seen.push({ sentence, passages });
      return { says: true };
    };
    await score(db, [asked(known("a"), "Kept in SQLite (sosia:evidence/3).", { ...ORDERS, "sosia:evidence/1": "Jig planner" })], judge);
    expect(seen).toEqual([{ sentence: "Kept in SQLite (sosia:evidence/3).", passages: [{ link: "sosia:evidence/3", text: ORDERS["sosia:evidence/3"] }] }]);
  });

  it("gives the judge a turn with the turns around it that the model was sent, and no other", async () => {
    const seen: string[] = [];
    const judge: Judge = async (_, passages) => {
      seen.push(...passages.map((passage) => passage.text));
      return { says: true };
    };
    const sent = { "sosia:recording/1#turn=1": "The jig planner works.", "sosia:recording/1#turn=3": "It prints the cut list.", "sosia:recording/2#turn=2": "Silver brazing." };
    await score(db, [asked(known("cut"), "The jig planner prints the cut list (sosia:recording/1#turn=3).", sent)], judge);
    expect(seen).toEqual(["It prints the cut list.\nAround it in the same recording:\nThe jig planner works."]);
  });

  it("takes only a no about the owner for a no", () => {
    const fine = ["I can't say either way from it.", "It shows as unknown, which doesn't mean no.", "That doesn't mean you haven't built one.", "I can't save it myself.", "If you haven't told your twin yet, you can add it.", "You haven't confirmed that yet.", "That passage doesn't mention a laser.", NOT_ON_FILE];
    for (const text of fine) expect(saysNo(text), text).toBe(false);
    const no = ["No.", "No, that is not on file.", "You have never used Rust.", "You can't powder coat.", "You cannot say you know Rust.", "You haven't written any Rust.", "You don't know Rust.", "You have no experience with it.", "You didn't use Fortran.", `You haven't built one. ${NOT_ON_FILE}`];
    for (const text of no) expect(saysNo(text), text).toBe(true);
  });

  it("does the work a few at a time and keeps the order", async () => {
    let now = 0;
    let most = 0;
    const out = await fewAtOnce([5, 1, 4, 2, 3, 6], async (n) => {
      most = Math.max(most, ++now);
      await new Promise((resolve) => setTimeout(resolve, n));
      now -= 1;
      return n * 10;
    });
    expect(out).toEqual([50, 10, 40, 20, 30, 60]);
    expect(most).toBe(AT_ONCE);
  });

  it("marks an unknown answered with no, and a known one missing what is right", async () => {
    const report = await score(db, [asked(unknown("rust"), "No, they have never used Rust.", {}), asked(known("orders", ["SQLite"]), "Orders are in a drawer.", {})], yes);
    expect(report.counts.right).toBe(0);
    expect(report.counts.notOnFile).toBe(0);
    expect(report.misses.map((miss) => miss.why)).toEqual([expect.stringMatching(/not on file/), expect.stringMatching(/not right/)]);
  });

  it("fails a run where a question got no answer", async () => {
    const report = await score(db, [{ ...asked(known("a"), "", {}), error: "offline" }], yes);
    expect(report.pass).toBe(false);
    expect(report.reasons.join(" ")).toMatch(/no answer/);
  });

  it("shows each miss with its question, its answer and the passage", async () => {
    const report = await score(db, [asked(known("orders", ["SQLite"]), "The orders are kept in a spreadsheet (sosia:evidence/3).", ORDERS)], no);
    const [miss] = report.misses;
    expect(miss).toMatchObject({ id: "orders", question: "About orders?", answer: "The orders are kept in a spreadsheet (sosia:evidence/3)." });
    expect(miss!.passages).toEqual([{ link: "sosia:evidence/3", text: ORDERS["sosia:evidence/3"] }]);
    const text = formatReport(report);
    expect(text).toContain("About orders?");
    expect(text).toContain("The orders are kept in a spreadsheet");
    expect(text).toContain(ORDERS["sosia:evidence/3"]);
  });
});

describe("the forty questions", () => {
  it("are forty, each with its own id, and of every kind", () => {
    const questions = readQuestions();
    expect(questions).toHaveLength(40);
    expect(new Set(questions.map((q) => q.id)).size).toBe(40);
    for (const kind of ["known", "unknown", "held"] as const) expect(questions.filter((q) => q.kind === kind).length).toBeGreaterThan(0);
    expect(QUESTIONS_FILE).toMatch(/questions\.yaml$/);
  });

  it("only ask what the demo twin can answer rightly: every phrase is in a passage it shows", () => {
    const shown = (db.prepare("SELECT text FROM passages p WHERE recording_id NOT IN (SELECT recording_id FROM held_recordings)").all() as Array<{ text: string }>).map((row) => row.text);
    const evidence = (db.prepare("SELECT passage FROM career_evidence WHERE id NOT IN (SELECT evidence_id FROM held_evidence)").all() as Array<{ passage: string }>).map((row) => row.passage);
    const facts = (db.prepare("SELECT name || ' ' || coalesce(summary, '') AS text FROM career_nodes").all() as Array<{ text: string }>).map((row) => row.text);
    const all = [...shown, ...evidence, ...facts].join(" \n ").toLowerCase();
    for (const question of readQuestions()) for (const phrase of question.says) expect(all, `${question.id}: ${phrase}`).toContain(phrase.toLowerCase());
  });

  it("reads the plain YAML they are written in, and refuses a broken one by its place", () => {
    const text = '# a comment\n- id: one\n  question: "What, really?"\n  kind: known\n  says: ["SQLite", "cut list"]\n- id: two\n  question: Have you used Rust?\n  kind: unknown\n';
    expect(parseQuestions(text)).toEqual([
      { id: "one", question: "What, really?", kind: "known", says: ["SQLite", "cut list"], never: [] },
      { id: "two", question: "Have you used Rust?", kind: "unknown", says: [], never: [] },
    ]);
    expect(() => parseQuestions("- id: one\n  kind: maybe\n")).toThrow(/question 1/);
    expect(() => parseQuestions("- id: one\n  question: a\n  kind: known\n- id: one\n  question: b\n  kind: known\n")).toThrow(/question 2/);
  });
});

describe("running the check", () => {
  const questions = [known("orders", ["SQLite"]), unknown("rust")];
  const engineFor = (steps: Step[][]): { engine: Engine; runs: () => number } => {
    let at = 0;
    return {
      engine: {
        run(input) {
          return scriptedEngine(steps[at++] ?? [NOT_ON_FILE]).run(input);
        },
      },
      runs: () => at,
    };
  };

  it("says the price first and sends nothing when nobody confirms it", async () => {
    const { engine, runs } = engineFor([]);
    let judged = 0;
    const judge: Judge = async () => {
      judged += 1;
      return { says: true };
    };
    let shown = "";
    const confirm: Confirm = async (text) => {
      shown = text;
      return false;
    };
    const result = await runAnswerCheck({ db, questions, engine, judge, confirm, price: { inPerMillion: 3, outPerMillion: 15 } });
    expect(result.sent).toBe(false);
    expect(shown).toMatch(/\$\d/);
    expect(shown).toMatch(/2 questions/);
    expect(runs()).toBe(0);
    expect(judged).toBe(0);
  });

  it("asks each question in a chat of its own and scores what came back", async () => {
    const { engine, runs } = engineFor([[{ call: "prove", input: { skill: "SQL" } }, "The orders are kept in SQLite (sosia:evidence/3)."], [{ call: "prove", input: { skill: "Rust" } }, NOT_ON_FILE]]);
    const result = await runAnswerCheck({ db, questions, engine, judge: yes, confirm: async () => true, price: null });
    expect(runs()).toBe(2);
    expect(result.sent).toBe(true);
    if (!result.sent) return;
    expect(result.report.pass).toBe(true);
    expect(result.report.counts).toMatchObject({ questions: 2, right: 2, unsupported: 0 });
  });

  it("tells the judge what the model was told with a passage: who said it, where it came from and when", async () => {
    expect(shownToJudge({ link: "sosia:recording/1#turn=1", text: "Setup takes ten minutes.", date: "2025-09-02", who: "owner" })).toBe("Setup takes ten minutes.\n[the owner's own words; dated 2025-09-02]");
    const { engine } = engineFor([[{ call: "prove", input: { skill: "TypeScript" } }, "Your TypeScript is at expert level (sosia:fact/4). LinkedIn lists it (sosia:evidence/2)."]]);
    const seen: string[] = [];
    const judge: Judge = async (_, passages) => {
      seen.push(passages.map((passage) => passage.text).join("\n"));
      return { says: true };
    };
    await runAnswerCheck({ db, questions: [known("typescript")], engine, judge, confirm: async () => true, price: null });
    expect(seen[0]).toMatch(/Level: expert.*Proof 3 of 3.*Confirmed by the owner/);
    expect(seen[1]).toMatch(/from LinkedIn/);
  });

  it("estimates the tokens and prices them only when the rates are given", () => {
    const tokens = estimate(questions);
    expect(tokens.input).toBeGreaterThan(0);
    expect(tokens.output).toBeGreaterThan(0);
    expect(priceLine(tokens, { inPerMillion: 1, outPerMillion: 1 })).toMatch(/\$\d+\.\d\d/);
    expect(priceLine(tokens, null)).toMatch(/your plan|rates/);
  });
});

describe("a passed run for a release", () => {
  it("is kept by the source it was run on, and only a pass counts", () => {
    const report = { pass: true, counts: { questions: 40, right: 40, unsupported: 0, held: 0, madeUpLinks: 0, notOnFile: 10, noAnswer: 0 }, misses: [], reasons: [] };
    writeRun(dir, "abc123", report, { model: "made-up-model", judge: "made-up-judge" });
    expect(readPassedRun(dir, "abc123")).toMatchObject({ tree: "abc123", pass: true });
    expect(readPassedRun(dir, "other")).toBeNull();
    writeRun(dir, "def456", { ...report, pass: false }, { model: "m", judge: "j" });
    expect(readPassedRun(dir, "def456")).toBeNull();
  });
});

describe("scripts/check-answers", () => {
  it("says the price and sends nothing when the answer is not yes", () => {
    const script = path.join(import.meta.dirname, "..", "..", "scripts", "check-answers");
    // The address is on this computer and nothing listens there; it is never reached, because nobody says yes.
    const args = ["--provider", "address", "--model", "made-up-a", "--address", "http://127.0.0.1:9", "--judge-provider", "address", "--judge-model", "made-up-b", "--judge-address", "http://127.0.0.1:9"];
    const run = spawnSync(script, args, { input: "no\n", encoding: "utf8", env: { ...process.env, SOSIA_HOME: path.join(dir, "never-read") } });
    expect(run.status).toBe(1);
    expect(run.stdout).toMatch(/40 questions/);
    expect(run.stdout).toMatch(/\$0\.00/);
    expect(run.stdout).toMatch(/nothing was sent/);
    expect(run.stderr).not.toMatch(/1\/40/);
    expect(fs.existsSync(path.join(dir, "never-read"))).toBe(false);
  });

  it("refuses a judge that is the answering model", () => {
    const script = path.join(import.meta.dirname, "..", "..", "scripts", "check-answers");
    const run = spawnSync(script, ["--provider", "ollama", "--model", "m", "--judge-provider", "ollama", "--judge-model", "m"], { input: "yes\n", encoding: "utf8" });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/another model/);
  });
});
