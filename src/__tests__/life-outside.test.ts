import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { NOT_SAID, ownWord } from "../graph/life.ts";
import { listFacts } from "../owner.ts";
import { saySince, setLifeMark } from "../record.ts";
import { OUTSIDE_QUESTIONS } from "../interview/next.ts";
import { nextTalk } from "../review.ts";
import { startInterview, viewInterview } from "../interview/session.ts";
import { addSide, openChoices, setSideAsks } from "../choices.ts";
import { forOthers } from "../for-others.ts";
import { sideLimit } from "../sides.ts";
import { prove, resumeFacts } from "../twin.ts";
import { addNeighbour, changeNeighbour, openNeighbours } from "../neighbours.ts";
import { skillsFor } from "../skills.ts";

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});
function twin(): { home: string; db: DatabaseSync } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-life-"));
  homes.push(home);
  const db = createTwin(twinDbPath(home), "own");
  return { home, db };
}

describe("rt-21 life outside work", () => {
  it("years and last use come from the owner's own word, not a job title", () => {
    const { home, db } = twin();
    const skill = upsertCareerNode({ kind: "skill", name: "Wheel truing", confirmationState: "owner_confirmed" }, { db });
    const role = upsertCareerNode({ kind: "role", name: "Frame builder", validFrom: "2010-01", validTo: "2020-01", attributes: { title: "Frame builder" } }, { db });
    linkCareerNodes({ fromId: role.id, toId: skill.id, relation: "uses_skill" }, { db });
    db.close();
    expect(openTwin(home).prepare("SELECT 1").get()).toBeTruthy();
    const before = listFacts(openTwin(home), { kind: "skill" }).items[0]!;
    expect(before.years).toBeNull();
    expect(before.lifeWords).toBe(NOT_SAID);
    expect(before.life).toBeNull();
    saySince(home, skill.id, "since 2009");
    const after = listFacts(openTwin(home), { kind: "skill" }).items[0]!;
    expect(after.years).toBeNull();
    expect(after.lastPracticedAt).toBeNull();
    expect(after.practiceWords).toBe(ownWord("2009"));
  });

  it("Talk's outside topic asks from code about doing, not employers", () => {
    const { home, db } = twin();
    const talk = nextTalk(db, { topic: "outside" })!;
    expect(talk.question.split(/(?<=\?) /)).toEqual([...OUTSIDE_QUESTIONS]);
    expect(talk.question).not.toMatch(/employ|hiring|company|job title/i);
    db.close();
    startInterview(home, { topic: "outside" });
    const shown = viewInterview(openTwin(home), 1)!;
    expect(shown.question?.text).toBe(OUTSIDE_QUESTIONS[0]);
    expect(shown.question?.text).not.toMatch(/employ/);
  });

  it("a work side leaves out an outside mark and keeps both", () => {
    const { home, db } = twin();
    const outside = upsertCareerNode({ kind: "skill", name: "Drone flying", confirmationState: "owner_confirmed" }, { db });
    const both = upsertCareerNode({ kind: "skill", name: "Soldering", confirmationState: "owner_confirmed" }, { db });
    db.close();
    setLifeMark(home, outside.id, "outside");
    setLifeMark(home, both.id, "both");
    const choices = openChoices(home);
    const work = addSide(choices, { name: "Shop", tone: "" });
    setSideAsks(choices, work.id, "work");
    const again = openTwin(home);
    const limit = sideLimit(again, choices, work.id);
    expect(limit(`sosia:fact/${outside.id}`)).not.toBe("here");
    expect(limit(`sosia:fact/${both.id}`)).toBe("here");
    expect(forOthers(again, choices, { tool: "prove", result: prove(again, "Drone flying") }, limit).answer).toMatchObject({ answer: "unknown" });
    expect(forOthers(again, choices, { tool: "prove", result: prove(again, "Soldering") }, limit).answer).toMatchObject({ skill: "Soldering" });
    expect(resumeFacts(again, "Wanted: drone flying and soldering.").requirements.map((row) => row.skill)).toEqual(["Soldering"]);
    const neighbours = openNeighbours(home);
    const made = addNeighbour(neighbours, { name: "Shop learner", reads: ["skills"] });
    changeNeighbour(neighbours, made.neighbour.id, { side: work.id });
    neighbours.close();
    const page = skillsFor(home, { ...made.neighbour, side: work.id }, {});
    expect("skills" in page && page.skills.every((row) => row.state !== "present" || row.name !== "Drone flying")).toBe(true);
    expect("skills" in page && page.skills.some((row) => row.state === "present" && row.name === "Soldering")).toBe(true);
    choices.close();
    again.close();
  });
});
