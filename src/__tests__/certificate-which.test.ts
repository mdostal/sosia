// A paper that could be one of several certificates on file: its card offers them, and the answer says which one.
// Every person, firm and certificate here is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

import { answerCard, careerCards, type CareerLine, type LineAnswer } from "../career-cards.ts";
import { addCareerEvidence, listCareerEvidence, listCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { holdPaper } from "../paper-hold.ts";
import { accept, addOwnFact, addText, suggest, takeBack, write } from "../record.ts";

const NAME = "Harbour Watch", GIVER = "Tidewell Institute";
let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-which-"));
  home = path.join(root, "twin");
  createTwin(twinDbPath(home), "own").close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const read = <T>(what: (db: ReturnType<typeof openTwin>) => T): T => {
  const db = openTwin(home);
  try { return what(db); } finally { db.close(); }
};
const own = (extra: { credentialId?: string; from?: string; to?: string } = {}): number =>
  Number(addOwnFact(home, { do: "fact", kind: "certification", name: NAME, issuer: GIVER, ...extra }, { another: true }).link.split("/")[1]);
let papers = 0;
const paper = (extra: { from?: string; to?: string } = {}): number => {
  const passage = `${NAME}, ${GIVER}${extra.from ? `, ${extra.from}` : ""}`;
  const doc = addText(home, { name: `watch-${++papers}.txt`, text: `${passage}\nsheet ${papers}` });
  suggest(home, { source: `${doc.link}#line=1`, passage, change: { do: "fact", kind: "certification", name: NAME, issuer: GIVER, ...extra } });
  return Number(doc.link.split("/")[1]);
};
const lineOf = (): CareerLine => read((db) => careerCards(db).cards.flatMap((card) => card.lines).find((line) => line.kind === "certification" && line.ids.length)!);
const answer = (rest: Omit<LineAnswer, "key" | "yes">) => answerCard(home, { lines: [{ key: lineOf().key, yes: true, ...rest }] }).lines[0]!;
const certs = () => read((db) => listCareerNodes({ kind: "certification" }, { db }).map((one) => ({ id: one.id, from: one.validFrom ?? null, to: one.validTo ?? null, evidence: listCareerEvidence({ nodeId: one.id }, { db }).length })));

it("offers both certificates with what tells them apart, and starts unticked", () => {
  const first = own({ credentialId: "HW-12" }), second = own({ from: "2019", to: "2021" });
  paper();
  const line = lineOf();
  expect(line).toMatchObject({ fact: null, ticked: false });
  expect(line.which).toEqual([
    { id: first, link: `sosia:fact/${first}`, name: NAME, issuer: GIVER, credentialId: "HW-12", from: null, to: null },
    { id: second, link: `sosia:fact/${second}`, name: NAME, issuer: GIVER, credentialId: null, from: "2019", to: "2021" },
  ]);
});

it("waits with plain words while nobody says which one, and stores nothing", () => {
  own(); own(); paper();
  const before = certs();
  expect(answer({})).toMatchObject({ state: "conflict", message: expect.stringContaining("Say which one it is") });
  expect(certs()).toEqual(before);
  expect(lineOf().which).toHaveLength(2);
});

it.each([["the first", 0], ["the second", 1], ["another one", "new"]] as const)("takes %s, and taking it back leaves the twin as it was", (_, pick) => {
  const ids = [own(), own()];
  paper({ from: "2024" });
  const before = certs(), target = pick === "new" ? "new" : ids[pick]!;
  const reply = answer({ target });
  expect(reply.state).toBe("saved");
  if (target === "new") {
    expect(ids).not.toContain(reply.fact);
    expect(certs()).toHaveLength(3);
  } else {
    expect(reply.fact).toBe(target);
    expect(certs()).toHaveLength(2);
    expect(certs().find((one) => one.id === target)!.evidence).toBeGreaterThan(before.find((one) => one.id === target)!.evidence);
    expect(certs().filter((one) => one.id !== target)).toEqual(before.filter((one) => one.id !== target));
  }
  for (const id of reply.takeBack!) takeBack(home, id);
  expect(certs()).toEqual(before);
  expect(lineOf().which).toHaveLength(2);
});

it("keeps the dates of the chosen certificate, and takes the ones the owner types", () => {
  const first = own({ from: "2019", to: "2021" });
  own({ from: "2022", to: "2024" });
  paper();
  const reply = answer({ target: first });
  expect(certs().find((one) => one.id === first)).toMatchObject({ from: "2019", to: "2021" });
  for (const id of reply.takeBack!) takeBack(home, id);
  answer({ target: first, to: "2020" });
  expect(certs().find((one) => one.id === first)).toMatchObject({ from: "2019", to: "2020" });
});

it("keeps the choice of a line when the line beside it is saved in the same yes", () => {
  const first = own();
  paper({ from: "2020" }); paper({ from: "2023" });
  const lines = read((db) => careerCards(db).cards.flatMap((card) => card.lines).filter((line) => line.kind === "certification" && line.ids.length));
  expect(lines).toHaveLength(2);
  const picked = lines.find((line) => line.which)!, beside = lines.find((line) => line !== picked)!;
  const { lines: replies } = answerCard(home, { lines: [{ key: beside.key, yes: true, ...(beside.which ? { target: first } : {}) }, { key: picked.key, yes: true, target: "new" }] });
  expect(replies.map((one) => one.state)).toEqual(["saved", "saved"]);
  expect(replies[0]!.fact).toBe(first);
  expect(replies[1]!.fact).not.toBe(first);
  expect(certs()).toHaveLength(2);
});

it("joins the only one that fits the dates the owner typed", () => {
  own({ from: "2019", to: "2021" });
  const second = own({ from: "2022", to: "2024" });
  paper();
  expect(answer({ from: "2022" })).toMatchObject({ state: "saved", fact: second });
});

it("never offers a denied or held certificate, and refuses one that was not offered", () => {
  const denied = own();
  const no = addText(home, { name: "never.txt", text: `Never earned ${NAME}.` });
  suggest(home, { source: `${no.link}#line=1`, passage: `Never earned ${NAME}.`, change: { do: "evidence", kind: "certification", name: NAME, stance: "denies" } });
  accept(home, [read((db) => Number((db.prepare("SELECT max(id) AS id FROM suggestions").get() as { id: number }).id))]);
  const kept = own(), other = own();
  const doc = addText(home, { name: "secret.txt", text: `${NAME}, kept back` });
  const held = write(home, (db) => {
    const node = upsertCareerNode({ kind: "certification", name: NAME, identityKey: "harbour-watch-held", confirmationState: "inferred" }, { db });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: NAME }, { db });
    return node.id;
  });
  holdPaper(home, doc.id);
  paper();
  expect(lineOf().which!.map((one) => one.id)).toEqual([kept, other]);
  for (const target of [denied, held, 99_999]) expect(answer({ target })).toMatchObject({ state: "conflict", message: expect.stringContaining("no longer matches") });
});

it("says nothing when no certificate on file could be it, or exactly one is clear", () => {
  paper();
  expect(lineOf().which).toBeUndefined();
  own();
  expect(lineOf()).toMatchObject({ fact: expect.anything() });
  expect(lineOf().which).toBeUndefined();
});
