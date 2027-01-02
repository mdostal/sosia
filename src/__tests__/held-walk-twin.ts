// A made-up twin for the walk past every door (PANT-5088): for each kind of fact one that is known from an open paper
// and a held one, one with the owner's yes whose only paper is held, one that only a held paper gives, and two that were
// joined. The yeses had none of what the held papers say before them (a yes that did covers it: owner-saw.ts). Whatever only the held papers say carries one of the words, years or numbers below, and nothing else does.
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";

import { openChoices } from "../choices.ts";
import { chooseSourceSeen } from "../for-others.ts";
import { addCareerEvidence, CAREER_NODE_KINDS, linkCareerNodes, upsertCareerNode, upsertSkillVersion, type CareerNodeKind } from "../graph/index.ts";
import { indexFacts } from "../import-gigradar.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { JOINABLE_KINDS, joinFacts } from "../join.ts";
import { holdPaper } from "../paper-hold.ts";
import { addDocument, suggestIn, write, type Change } from "../record.ts";

export const WALK_NOW = "2026-07-01T10:00:00.000Z";
/** What only held papers say: a level too, where it is said of a fact and not in a question that names them all. */
export const SECRET = /zorvani|quibblewax|zz[- ]?4417|(?<![0-9a-z])(?:1951|1957|1958)(?![0-9a-z])|(?:level|tier)[^0-9a-z]{1,16}(?:expert|architect)/i;
/** Words to search for that only a held paper has. */
export const SECRET_WORDS = ["Zorvani", "quibblewax", "ZZ-4417", "1951", "1957"];

const TITLE: Record<CareerNodeKind, string> = {
  project: "Ferry ledger", employer: "Gullwing Ferries", role: "Deck planner", client: "Saltmoor Harbour", skill: "Ropework", domain: "Port logistics",
  deployment: "Quay server", outcome: "Fewer late boats", education: "Harbour school", coursework: "Tide tables", concept: "Ballast", methodology: "Watch keeping",
  certification: "Safe mooring", milestone: "First crossing",
};
const CASES = ["mixed", "mixedyes", "oldyes", "kept"] as const;
export type WalkCase = (typeof CASES)[number];
const SAY: Record<WalkCase, string> = { mixed: "north", mixedyes: "south", oldyes: "east", kept: "west" };
export const nameOf = (kind: CareerNodeKind, one: WalkCase): string => `${TITLE[kind]} ${SAY[one]}`;

export interface WalkTwin {
  facts: Array<{ id: number; kind: CareerNodeKind; case: WalkCase | "only" | "dropped"; name: string }>;
  open: number;
  held: number;
  suggestions: number[];
}

export function makeWalkTwin(home: string, opts: { hold?: boolean } = {}): WalkTwin {
  fs.mkdirSync(home, { recursive: true });
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
  const openText: string[] = [], heldText: string[] = [];
  for (const kind of CAREER_NODE_KINDS) {
    for (const one of CASES) {
      if (one !== "oldyes") openText.push(`Marlo Quill noted ${nameOf(kind, one)} here`);
      heldText.push(`${nameOf(kind, one)} by Zorvani Guild, from March 1951 to August 1957, number ZZ-4417, the quibblewax one`);
    }
    heldText.push(`${TITLE[kind]} Zorvani alone, 1951`);
  }
  const papers = { open: addDocument(home, { name: "open.txt", text: openText.join("\n") }, { now: WALK_NOW }), held: addDocument(home, { name: "closed.txt", text: heldText.join("\n") }, { now: WALK_NOW }) };
  const line = (which: "open" | "held", passage: string): string => `${papers[which].link}#line=${(which === "open" ? openText : heldText).indexOf(passage) + 1}`;
  const says = (which: "open" | "held", name: string): string => (which === "open" ? openText : heldText).find((text) => text.includes(name))!;

  const facts: WalkTwin["facts"] = [];
  /** As the owner's yes leaves it when nothing of these details was shown to them. */
  const unseen = (db: DatabaseSync, id: number) => void db.prepare("UPDATE career_nodes SET attributes = json_set(attributes, '$.ownerSaw', json('[]')) WHERE id = ?").run(id);
  const on = (db: DatabaseSync) => ({ db, now: WALK_NOW });
  write(home, (db) => {
    const rest = (id: number, which: "open" | "held", name: string) => addCareerEvidence({ nodeId: id }, { sourceKind: "document", source: line(which, says(which, name)), passage: says(which, name) }, on(db));
    for (const kind of CAREER_NODE_KINDS) {
      const details = { summary: "The quibblewax one", validFrom: "1951-03", validTo: "1957-08", lastPracticedAt: "1958-02", fluencyTier: "architect" as const, evidenceRefs: ["zorvani-register.pdf"], confidence: 0.1957, attributes: { issuer: "Zorvani Guild", credentialId: "ZZ-4417", start: "Mar 1951", end: "Aug 1957", url: "https://zorvani.example/", title: "Zorvani hand", metric: "ZZ-4417 boats", dateVariants: ["1951", "1957"], ...(kind === "employer" ? { aliases: [`Zorvani ${TITLE[kind]}`] } : {}) } };
      for (const one of CASES) {
        const name = nameOf(kind, one), yes = one === "mixedyes" || one === "oldyes";
        const made = upsertCareerNode({ kind, name, ...(one === "kept" ? {} : details), ...(yes ? { confirmationState: "owner_confirmed" as const } : {}) }, on(db));
        if (yes) unseen(db, made.id);
        if (yes) db.prepare("INSERT OR REPLACE INTO owner_yes (node_id, said_at, fluency_tier) VALUES (?, ?, 'architect')").run(made.id, WALK_NOW);
        if (one !== "oldyes") rest(made.id, "open", name);
        if (one !== "kept") rest(made.id, "held", name);
        facts.push({ id: made.id, kind, case: one, name });
      }
      const only = upsertCareerNode({ kind, name: `${TITLE[kind]} Zorvani alone`, ...details }, on(db));
      rest(only.id, "held", only.name);
      facts.push({ id: only.id, kind, case: "only", name: only.name });
      // Joined into "west" below: its paper, and what it says, come along.
      if (JOINABLE_KINDS.includes(kind)) {
        const drop = upsertCareerNode({ kind, name: `${TITLE[kind]} far west`, ...details, confirmationState: "owner_confirmed" }, on(db));
        unseen(db, drop.id);
        rest(drop.id, "held", nameOf(kind, "kept"));
        facts.push({ id: drop.id, kind, case: "dropped", name: drop.name });
      }
    }
    const of = (kind: CareerNodeKind, one: WalkCase) => facts.find((fact) => fact.kind === kind && fact.case === one)!.id;
    const skill = of("skill", "mixed"), version = upsertSkillVersion({ skillId: skill, version: "two", start: "1951", end: "1957" } as never, on(db));
    for (const which of ["open", "held"] as const) addCareerEvidence({ versionId: version.id }, { sourceKind: "document", source: line(which, says(which, nameOf("skill", "mixed"))), passage: says(which, nameOf("skill", "mixed")) }, on(db));
    // Ties: each shown by an open paper or the owner's yes, while a held one says the reason and the years.
    const tie = (fromId: number, toId: number, relation: Parameters<typeof linkCareerNodes>[0]["relation"], yes: boolean, which: readonly ("open" | "held")[]) => {
      const edge = linkCareerNodes({ fromId, toId, relation, rationale: "Both are quibblewax work", bridgeRef: "zorvani-bridge", evidenceRefs: ["zorvani-register.pdf"], confidence: 0.1957, validFrom: "1951", validTo: "1957", ...(yes ? { confirmationState: "owner_confirmed" as const } : {}) } as never, on(db));
      for (const one of which) addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${papers[one].link}#line=1`, passage: one === "open" ? openText[0]! : heldText[0]! }, on(db));
      // The line a yes to a card leaves. That card had none of this.
      if (yes) addCareerEvidence({ edgeId: edge.id }, { sourceKind: "owner", source: "sosia:suggestion/900000", passage: "The owner said it.", stance: "affirms" }, on(db));
    };
    for (const one of ["mixed", "mixedyes", "oldyes"] as const) {
      const yes = one !== "mixed", which = one === "oldyes" ? (["held"] as const) : (["open", "held"] as const);
      tie(of("role", one), of("employer", one), "role_at", yes, which);
      tie(of("project", one), of("role", one), "part_of", yes, which);
      tie(of("project", one), of("employer", one), "part_of", yes, which);
      tie(of("project", one), of("skill", one), "uses_skill", yes, which);
      tie(of("role", one), of("skill", one), "uses_skill", yes, which);
      tie(of("client", one), of("employer", one), "client_of", yes, which);
      tie(of("project", one), of("outcome", one), "achieved", yes, which);
      tie(of("project", one), of("deployment", one), "deployed_as", yes, which);
      tie(of("skill", one), of("certification", one), "evidenced_by", yes, which);
      tie(of("skill", one), of("education", one), "learned_in", yes, which);
      tie(of("coursework", one), of("education", one), "part_of", yes, which);
      tie(of("skill", one), of("domain", one), "transfers_to", yes, which);
      tie(of("concept", one), of("project", one), "practiced_in", yes, which);
    }
  });
  for (const kind of JOINABLE_KINDS) joinFacts(home, facts.find((f) => f.kind === kind && f.case === "kept")!.id, facts.find((f) => f.kind === kind && f.case === "dropped")!.id, { now: new Date(WALK_NOW) });

  // What waits: an open paper that names a fact on file, and a held one that says more of it.
  const suggestions: number[] = [];
  write(home, (db) => {
    for (const kind of CAREER_NODE_KINDS) for (const one of CASES) {
      const name = nameOf(kind, one), plain: Change = { do: "fact", kind, name };
      const open = openText.find((text) => text.includes(name)), held = says("held", name);
      if (open) suggestIn(db, { source: line("open", open), change: plain, passage: open }, { now: WALK_NOW });
      suggestIn(db, { source: line("held", held), change: { ...plain, summary: "The quibblewax one", from: "1951-03", to: "1957-08", ...(kind === "certification" ? { issuer: "Zorvani Guild", credentialId: "ZZ-4417" } : {}) } as Change, passage: held }, { now: WALK_NOW });
    }
    suggestions.push(...(db.prepare("SELECT id FROM suggestions ORDER BY id").all() as Array<{ id: number }>).map((row) => row.id));
    indexFacts(db);
  });
  if (opts.hold !== false) holdPaper(home, papers.held.id);
  const choices = openChoices(home);
  try { for (const source of ["facts", "recordings", "document"] as const) chooseSourceSeen(choices, source, "public"); } finally { choices.close(); }
  return { facts, open: papers.open.id, held: papers.held.id, suggestions };
}
