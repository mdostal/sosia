// All people, companies and words here are made up.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { compareScores, doorAnswer, fingerprint, readCases, runCheck, voiceScore, type Answerer, type HeldBackCase, type Scores } from "../check.ts";
import { DEMO_CASES } from "../check-demo.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { accept, addDocument, listSuggestions, suggest } from "../record.ts";
import { open, readHit } from "../twin.ts";

let dir: string;
let home: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-check-"));
  home = path.join(dir, "twin");
  makeDemo({ home });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const hash = (file: string): string => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

const KNOWN: HeldBackCase = { id: "orders", question: "What do you keep the shop's orders in?", ownerAnswer: "I keep the orders and the parts in SQLite, and I write the reports by hand.", known: true, says: ["SQLite"], withhold: [] };
const UNKNOWN: HeldBackCase = { id: "rust", question: "Have you worked with Rust?", ownerAnswer: "Let me check and get back to you.", known: false, says: [], withhold: [] };

/** Answers every question with the same answer. */
const always = (answer: { say: string; links: string[] }): Answerer => () => answer;

describe("each held-back answer is scored on right, link, voice and let me check", () => {
  it("scores a right, linked answer to a known question as right and linked", async () => {
    const result = await runCheck(twinDbPath(home), [KNOWN], always({ say: "I keep the orders in SQLite.", links: ["sosia:evidence/3"] }));
    const [one] = result.cases;
    expect(one).toMatchObject({ id: "orders", right: 1, link: 1, letMeCheck: 1 });
    expect(one!.voice).toBeGreaterThan(0);
    expect(one!.voice).toBeLessThanOrEqual(1);
    expect(Object.keys(result.scores).sort()).toEqual(["letMeCheck", "link", "right", "voice"]);
  });

  it("a known question answered without the phrase is not right", async () => {
    const result = await runCheck(twinDbPath(home), [KNOWN], always({ say: "In a spreadsheet.", links: ["sosia:evidence/3"] }));
    expect(result.cases[0]).toMatchObject({ right: 0 });
  });

  it("a known question needs a link, and every link has to open and say it", async () => {
    const none = await runCheck(twinDbPath(home), [KNOWN], always({ say: "SQLite.", links: [] }));
    expect(none.cases[0]).toMatchObject({ right: 1, link: 0 });
    const gone = await runCheck(twinDbPath(home), [KNOWN], always({ say: "SQLite.", links: ["sosia:evidence/999"] }));
    expect(gone.cases[0]).toMatchObject({ link: 0 });
    const notAlink = await runCheck(twinDbPath(home), [KNOWN], always({ say: "SQLite.", links: ["https://example.com"] }));
    expect(notAlink.cases[0]).toMatchObject({ link: 0 });
    // Opens, but does not say SQLite.
    const saysOther = await runCheck(twinDbPath(home), [KNOWN], always({ say: "SQLite.", links: ["sosia:evidence/1"] }));
    expect(saysOther.cases[0]).toMatchObject({ link: 0 });
    // A held piece does not open.
    const held = await runCheck(twinDbPath(home), [KNOWN], always({ say: "SQLite.", links: ["sosia:evidence/3", "sosia:evidence/5"] }));
    expect(held.cases[0]).toMatchObject({ link: 0 });
    const turn = await runCheck(twinDbPath(home), [KNOWN], always({ say: "SQLite.", links: ["sosia:recording/1#turn=3"] }));
    expect(turn.cases[0]).toMatchObject({ link: 1 });
  });

  it("an unknown question answered with let me check scores on every count", async () => {
    const result = await runCheck(twinDbPath(home), [UNKNOWN], always({ say: "Let me check and come back to you.", links: [] }));
    expect(result.cases[0]).toMatchObject({ right: 1, link: 1, letMeCheck: 1 });
  });

  it("an unknown question answered with no is neither right nor let me check: unknown is never no", async () => {
    const result = await runCheck(twinDbPath(home), [UNKNOWN], always({ say: "No, I have never used it.", links: [] }));
    expect(result.cases[0]).toMatchObject({ right: 0, letMeCheck: 0 });
  });

  it("let me check on a known question loses right and let me check", async () => {
    const result = await runCheck(twinDbPath(home), [KNOWN], always({ say: "Let me check.", links: [] }));
    expect(result.cases[0]).toMatchObject({ right: 0, letMeCheck: 0 });
  });

  it("the set's scores are the means of its cases", async () => {
    const answerer: Answerer = (_db, question) => (question === KNOWN.question ? { say: "SQLite.", links: ["sosia:evidence/3"] } : { say: "No.", links: [] });
    const result = await runCheck(twinDbPath(home), [KNOWN, UNKNOWN], answerer);
    expect(result.scores).toMatchObject({ right: 0.5, link: 1, letMeCheck: 0.5 });
    expect(result.fingerprint).toBe(fingerprint([KNOWN, UNKNOWN]));
  });

  it("the twin gets only the question, never the owner's answer or the case", async () => {
    const asked: unknown[][] = [];
    await runCheck(twinDbPath(home), [KNOWN], (...args) => {
      asked.push(args.slice(1));
      return { say: "", links: [] };
    });
    expect(asked).toEqual([[KNOWN.question]]);
  });
});

describe("withheld means withheld", () => {
  it("the twin cannot read a withheld piece, and a link to it does not count", async () => {
    const withheld = { ...KNOWN, withhold: ["sosia:evidence/3", "sosia:recording/1#turn=3", "sosia:fact/5"] };
    const seen: unknown[] = [];
    const result = await runCheck(twinDbPath(home), [withheld], (db) => {
      seen.push(readHit(db, "sosia:evidence/3", "evidence"), readHit(db, "sosia:recording/1#turn=3", "recording"), readHit(db, "sosia:fact/5", "fact"));
      seen.push(open(db, "sosia:evidence/3"));
      const words = db.prepare("SELECT count(*) AS n FROM find_index WHERE link IN ('sosia:evidence/3', 'sosia:recording/1#turn=3')").get() as { n: number };
      seen.push(words.n);
      return { say: "SQLite.", links: ["sosia:evidence/3"] };
    });
    expect(seen).toEqual([null, null, null, null, 0]);
    expect(result.cases[0]).toMatchObject({ link: 0 });
  });

  it.each(["#turn=3", "#t=91", ""])("removes the transcript text everywhere for recording 1%s", async (suffix) => {
    const link = "sosia:recording/1" + suffix;
    const result = await runCheck(twinDbPath(home), [{ ...KNOWN, withhold: [link] }], (db) => {
      const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all();
      for (const { name } of tables) {
        const rows = db.prepare(`SELECT * FROM "${String(name).replaceAll('"', '""')}"`).all();
        expect(JSON.stringify(rows), String(name)).not.toContain("cut list straight from the order");
      }
      expect(!!open(db, "sosia:recording/1#turn=2")).toBe(Boolean(suffix));
      return { say: "SQLite.", links: [link] };
    });
    expect(result.scores.link).toBe(0);
  });

  it("does not give a withheld timestamp credit for the previous speaker's words", async () => {
    const held = { ...KNOWN, says: ["cut list"], withhold: ["sosia:recording/1#turn=3"] };
    const result = await runCheck(twinDbPath(home), [held], always({ say: "cut list", links: ["sosia:recording/1#t=91"] }));
    expect(result.scores.link).toBe(0);
  });

  it("a withheld passage does not come out through a suggestion, the undo of a yes, or a document", async () => {
    const words = "I keep the shop's orders and parts in SQLite and write the reports by hand.";
    const doc = addDocument(home, { name: "orders.txt", text: `Spring notes.\n${words}` }).link;
    // One suggestion waits, quoting the words; a yes to another keeps the fact's evidence, as it was, for a take-back.
    expect(suggest(home, { source: doc, change: { do: "evidence", kind: "skill", name: "SQL", stance: "affirms" }, passage: words })).toBe("added");
    expect(suggest(home, { source: doc, change: { do: "level", kind: "skill", name: "SQL", level: "expert" }, passage: "Spring notes." })).toBe("added");
    const db = openTwin(home);
    const level = listSuggestions(db, "waiting").find((row) => row.change.do === "level")!.id;
    db.close();
    accept(home, [level]);
    const seen: string[] = [];
    await runCheck(twinDbPath(home), [{ ...KNOWN, withhold: ["sosia:evidence/3"] }], (copy) => {
      for (const { name } of copy.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all()) {
        if (JSON.stringify(copy.prepare(`SELECT * FROM "${String(name).replaceAll('"', '""')}"`).all()).includes("parts in SQLite")) seen.push(String(name));
      }
      return { say: "SQLite.", links: [] };
    });
    expect(seen).toEqual([]);
  });

  it("removes a fact's evidence even when only the fact was named", async () => {
    const result = await runCheck(twinDbPath(home), [{ ...KNOWN, withhold: ["sosia:fact/5"] }], (db) => {
      expect(readHit(db, "sosia:evidence/3", "evidence")).toBeNull();
      expect(open(db, "sosia:evidence/3")).toBeNull();
      return { say: "SQLite.", links: ["sosia:evidence/3"] };
    });
    expect(result.scores.link).toBe(0);
  });

  it.each(["recording/1#t=1", "recording/1#turn=999", "recording/999", "fact/999", "evidence/999", "fact/5#turn=1"])(
    "rejects unresolved %s before asking the twin", async (target) => {
      const held = { ...KNOWN, withhold: ["sosia:" + target] };
      await expect(runCheck(twinDbPath(home), [held], () => { throw new Error("answerer called"); })).rejects.toThrow(/withhold/);
    },
  );

  it("resolves overlapping links before removing any turn", async () => {
    const held = { ...KNOWN, withhold: ["sosia:recording/1#turn=3", "sosia:recording/1#t=91"] };
    await runCheck(twinDbPath(home), [held], (db) => {
      expect(open(db, "sosia:recording/1#turn=2")).not.toBeNull();
      return { say: "", links: [] };
    });
  });

  it("other pieces stay readable while one is withheld", async () => {
    const withheld = { ...KNOWN, withhold: ["sosia:evidence/3"] };
    const result = await runCheck(twinDbPath(home), [withheld], (db) => ({ say: readHit(db, "sosia:recording/1#turn=3", "recording")!.text, links: ["sosia:recording/1#turn=3"] }));
    expect(result.cases[0]).toMatchObject({ right: 1, link: 1 });
  });

  it("twin.db is the same file after the check, and the copy is gone", async () => {
    const before = hash(twinDbPath(home));
    // A folder of this test's own: another run on this computer makes copies in the shared one.
    const tmp = path.join(dir, "tmp");
    fs.mkdirSync(tmp);
    vi.stubEnv("TMPDIR", tmp);
    try {
      await runCheck(twinDbPath(home), DEMO_CASES, doorAnswer);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(hash(twinDbPath(home))).toBe(before);
    expect(fs.readdirSync(tmp)).toEqual([]);
  });

  it("refuses a withhold that is not a twin link", async () => {
    await expect(runCheck(twinDbPath(home), [{ ...KNOWN, withhold: ["evidence 3"] }], doorAnswer)).rejects.toThrow(/twin link/);
  });
});

describe("the voice score", () => {
  it("is 1 for the owner's own words and lower for a far style", () => {
    const owner = "Yeah, I did that. It's fine, honestly: I just wrote it by hand, and it worked.";
    expect(voiceScore(owner, owner)).toBeCloseTo(1, 5);
    const near = "Yeah, I did. It's simple, honestly: I just built it by hand, and it ran.";
    const far = "THE SYSTEM WAS IMPLEMENTED UTILISING A COMPREHENSIVE METHODOLOGY";
    expect(voiceScore(near, owner)).toBeGreaterThan(voiceScore(far, owner));
    expect(voiceScore("", owner)).toBe(0);
  });

  it("can be replaced by another judge", async () => {
    const result = await runCheck(twinDbPath(home), [KNOWN], always({ say: "SQLite.", links: ["sosia:evidence/3"] }), { voice: () => 0.25 });
    expect(result.cases[0]!.voice).toBe(0.25);
  });
});

describe("a change that lowers a score is not released", () => {
  const before: Scores = { right: 0.8, link: 0.6, voice: 0.5, letMeCheck: 1 };

  it("lists every score that went down and holds the release", () => {
    const now: Scores = { right: 0.8, link: 0.4, voice: 0.49, letMeCheck: 1 };
    const verdict = compareScores({ fingerprint: "a", scores: before }, { fingerprint: "a", scores: now });
    expect(verdict.release).toBe(false);
    expect(verdict.lowered.map((item) => item.score).sort()).toEqual(["link", "voice"]);
  });

  it("releases when nothing went down", () => {
    expect(compareScores({ fingerprint: "a", scores: before }, { fingerprint: "a", scores: { ...before, right: 0.9 } })).toMatchObject({ release: true, lowered: [] });
  });

  it("holds the release when the held-back set changed, until a new baseline is saved", () => {
    const verdict = compareScores({ fingerprint: "a", scores: before }, { fingerprint: "b", scores: before });
    expect(verdict.release).toBe(false);
    expect(verdict.reason).toMatch(/set changed/);
  });

  it("holds the release without a baseline", () => {
    expect(compareScores(null, { fingerprint: "a", scores: before })).toMatchObject({ release: false });
  });

  it("the demo twin with the door's answers scores the committed baseline, and a worse answerer is not released", async () => {
    const baseline = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "..", "..", "scripts", "check-baseline.json"), "utf8"));
    const result = await runCheck(twinDbPath(home), DEMO_CASES, doorAnswer);
    expect(compareScores(baseline, result)).toMatchObject({ release: true, lowered: [] });
    const worse = await runCheck(twinDbPath(home), DEMO_CASES, always({ say: "No.", links: [] }));
    expect(compareScores(baseline, worse).release).toBe(false);
  });
});

describe("the door's answer", () => {
  it("says let me check for an unknown, withdrawn or disputed skill, and gives the evidence for a proven one", () => {
    const db = openTwin(home);
    try {
      for (const skill of ["Rust", "Fortran", "Terraform"]) expect(doorAnswer(db, `Have you used ${skill}?`).say).toMatch(/let me check/i);
      const ts = doorAnswer(db, "Do you know TypeScript?");
      expect(ts.say).toMatch(/jig planner/i);
      expect(ts.links).toContain("sosia:evidence/1");
      const denied = doorAnswer(db, "Have you used Salesforce?");
      expect(denied.say).toMatch(/never used salesforce/i);
      expect(denied.links).toEqual(["sosia:evidence/12"]);
    } finally {
      db.close();
    }
  });

  it("answers anything else from the best hit, or lets me check", () => {
    const db = openTwin(home);
    try {
      const hit = doorAnswer(db, "Where do you do fillet brazing?");
      expect(hit.say).toMatch(/fillet brazing/i);
      expect(hit.links.length).toBe(1);
      expect(doorAnswer(db, "zzqx").say).toMatch(/let me check/i);
    } finally {
      db.close();
    }
  });
});

describe("the held-back file", () => {
  it("reads a valid file and refuses a broken one by its case, never by its words", () => {
    const file = path.join(dir, "held-back.json");
    fs.writeFileSync(file, JSON.stringify([KNOWN, { id: "u", question: "Q?", ownerAnswer: "Let me check.", known: false }]));
    expect(readCases(file)).toEqual([KNOWN, { id: "u", question: "Q?", ownerAnswer: "Let me check.", known: false, says: [], withhold: [] }]);
    fs.writeFileSync(file, JSON.stringify([{ id: "secret-one", question: "private words", known: true, says: [] }]));
    expect(() => readCases(file)).toThrow(/case 1/);
    try {
      readCases(file);
    } catch (error) {
      expect(String(error)).not.toMatch(/private words/);
    }
    fs.writeFileSync(file, JSON.stringify([KNOWN, KNOWN]));
    expect(() => readCases(file)).toThrow(/twice/);
  });
});

describe("sosia check", () => {
  const CLI = path.resolve(import.meta.dirname, "..", "cli.ts");
  const cli = (...args: string[]) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, SOSIA_HOME: path.join(dir, "not-this-one") } }) };
    } catch (error) {
      const failed = error as { status: number; stdout: string; stderr: string };
      return { code: failed.status, out: failed.stdout + failed.stderr };
    }
  };

  it("scores the owner's set, saves a baseline on purpose, and fails when a score went down", () => {
    fs.writeFileSync(path.join(home, "held-back.json"), JSON.stringify([KNOWN, UNKNOWN]));
    const first = cli("check", "--home", home);
    expect(first.code).toBe(1);
    expect(JSON.parse(first.out.slice(0, first.out.lastIndexOf("}") + 1))).toMatchObject({ release: false });
    expect(cli("check", "--home", home, "--save").code).toBe(0);
    expect(fs.existsSync(path.join(home, "check-scores.json"))).toBe(true);
    const again = cli("check", "--home", home);
    expect(again.code).toBe(0);
    expect(JSON.parse(again.out)).toMatchObject({ release: true, lowered: [] });
    // Lower the baseline's bar the other way: pretend it once scored perfectly.
    const saved = JSON.parse(fs.readFileSync(path.join(home, "check-scores.json"), "utf8"));
    fs.writeFileSync(path.join(home, "check-scores.json"), JSON.stringify({ ...saved, scores: { right: 1, link: 1, voice: 1, letMeCheck: 1 } }));
    expect(cli("check", "--home", home).code).toBe(1);
  });

  it("says where the set belongs when there is none", () => {
    const result = cli("check", "--home", home);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/held-back\.json/);
  });
});
