// The claims check on a draft (ap-12): names, numbers and claims about the
// owner need a link that the twin holds in this side; jokes and stories do
// not. "I mean it" never switches this off. All people and words are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addSide, openChoices } from "../../choices.ts";
import { makeDemo } from "../../demo.ts";
import { checkDraftClaims, lookInTwin, needsLink, type LinkLook } from "../../draft/claims.ts";
import { addCareerEvidence, upsertCareerNode } from "../../graph/index.ts";
import { twinDbPath } from "../../home.ts";
import { chooseSide, sideLimit } from "../../sides.ts";

describe("what needs a link", () => {
  it("numbers, names and claims about the owner do; jokes and stories do not", () => {
    expect(needsLink("The build is 40% faster.")).toContain("number");
    expect(needsLink("I worked with Dana Whitlock on the import.")).toContain("name");
    expect(needsLink("I led the move to the new queue.")).toContain("claim");
    expect(needsLink("This sprint we hunted the goblin of flaky tests through the caves of the build.")).toEqual([]);
    expect(needsLink("Why did the queue cross the road? To drain on the other side.")).toEqual([]);
    expect(needsLink("On Monday the team met in March.")).toEqual([]);
  });
});

describe("checking a draft's claims", () => {
  const holds = (texts: Record<string, string>) => (link: string): LinkLook => (texts[link] !== undefined ? { state: "here", texts: [texts[link]!] } : { state: "unknown" });

  it("leaves stories alone and marks a number without a link", () => {
    const claims = checkDraftClaims("We hunted the goblin through the caves. The build got 40% faster.", holds({}));
    expect(claims).toEqual([{ text: "The build got 40% faster.", links: [], good: false, why: expect.stringMatching(/link/), needs: ["number"] }]);
  });

  it("a linked number counts only when the linked passage holds it", () => {
    const look = holds({ "sosia:evidence/7": "The build got 40% faster after the cache change." });
    expect(checkDraftClaims("The build got 40% faster (sosia:evidence/7).", look)[0]).toMatchObject({ good: true });
    const wrong = checkDraftClaims("The build got 70% faster (sosia:evidence/7).", look)[0]!;
    expect(wrong).toMatchObject({ good: false, numbers: ["70"] });
    expect(wrong.why).toMatch(/70/);
  });

  it("marks a link the twin does not hold, and a piece from another side", () => {
    expect(checkDraftClaims("I led the queue work (sosia:evidence/99).", holds({}))[0]).toMatchObject({ good: false, why: expect.stringMatching(/does not hold/) });
    const elsewhere = checkDraftClaims("A nice story about bowls (sosia:evidence/5).", () => ({ state: "elsewhere" }));
    expect(elsewhere[0]).toMatchObject({ good: false, why: expect.stringMatching(/another side/) });
  });
});

describe("in a made-up twin", () => {
  let dir: string;
  let db: DatabaseSync;
  let choices: DatabaseSync;
  let work: number;
  let hobby: number;
  let held: string;
  let other: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-claims-"));
    const home = path.join(dir, "demo");
    makeDemo({ home, mode: "own" });
    db = new DatabaseSync(twinDbPath(home));
    const at = { db, now: "2026-12-01T00:00:00.000Z" };
    const node = upsertCareerNode({ kind: "project", name: "Queue rewrite" }, at);
    held = `sosia:evidence/${addCareerEvidence({ nodeId: node.id }, { sourceKind: "owner", source: "owner:queue", passage: "The rewrite cut queue time by 35 percent in the first month." }, at).id}`;
    other = `sosia:evidence/${addCareerEvidence({ nodeId: node.id }, { sourceKind: "owner", source: "owner:bowls", passage: "MARKER-BOWLS: I sold 12 bowls at the fair." }, at).id}`;
    choices = openChoices(home);
    work = addSide(choices, { name: "Work", tone: "" }).id;
    hobby = addSide(choices, { name: "Hobby", tone: "" }).id;
    chooseSide(db, choices, held, work);
    chooseSide(db, choices, other, hobby);
  });
  afterEach(() => {
    db.close();
    choices.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const goblins = (number: string, link: string) => `This sprint we hunted the goblin of the slow queue through the caves of the build. In the end it ran ${number} percent faster (${link}). The goblin sulks in its cave.`;

  it("a goblin report with a number the twin holds is good", () => {
    const claims = checkDraftClaims(goblins("35", held), lookInTwin(db, sideLimit(db, choices, work)));
    expect(claims).toEqual([expect.objectContaining({ good: true, links: [held] })]);
  });

  it("the same report with a number the twin does not hold has the number marked, I mean it or not (AC 4)", () => {
    const claims = checkDraftClaims(goblins("90", held), lookInTwin(db, sideLimit(db, choices, work)));
    expect(claims).toEqual([expect.objectContaining({ good: false, numbers: ["90"] })]);
  });

  it("a piece from another side without a yes is marked, and its words are not looked at", () => {
    const claims = checkDraftClaims(`I sold bowls at the fair (${other}).`, lookInTwin(db, sideLimit(db, choices, work)));
    expect(claims[0]).toMatchObject({ good: false, why: expect.stringMatching(/another side/) });
    expect(JSON.stringify(claims)).not.toContain("MARKER-BOWLS");
  });
});
