// A twin of a made-up person, to try Sosia on and to test against. Every
// name, company, address and word in it is invented. It holds every kind of
// answer the door gives: skills at every level and every proof, one that is
// disputed, one the owner denied, one withdrawn, recordings (some held), a
// waiting suggestion and a mix of dates. It is always the same, so tests,
// screenshots and the answer check can count on it.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { addCareerEvidence, invalidateCareerNode, linkCareerNodes, upsertCareerNode, type CareerNodeInput, type EvidenceInput } from "./graph/index.ts";
import { holdEvidence } from "./held.ts";
import { createTwin, setMeta, twinDbPath, twinHome, type TwinMode } from "./home.ts";
import { indexFacts, indexRecordings } from "./import-gigradar.ts";
import { sayYes } from "./yes.ts";

/** The made-up owner. */
export const DEMO_OWNER = "Marlo Quill";
/** Every record is written at a fixed time, so two demos are the same. */
const MADE_AT = "2026-06-01T09:00:00.000Z";
const YES_AT = "2026-06-01T10:00:00.000Z";

/** Where `sosia demo` goes without --home: beside the twin's usual folder, never in it, and never SOSIA_HOME. */
export function demoHome(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(path.dirname(twinHome({ ...env, SOSIA_HOME: "" })), "sosia-demo");
}

interface Skill {
  node: Omit<CareerNodeInput, "kind">;
  evidence: EvidenceInput[];
  /** The owner said yes to it (in a twin that owns its records, with a date). */
  yes?: boolean;
  withdrawn?: boolean;
}

const SKILLS: Skill[] = [
  {
    // proven, expert, proof 3
    node: { name: "TypeScript", fluencyTier: "architect", validFrom: "2016", lastPracticedAt: "2026-05", summary: "Writes the shop's jig planner and its order tools." },
    evidence: [
      { sourceKind: "repo", source: "https://code.example/marlo/jig-planner", passage: "Jig planner: computes tube miters and jig settings for a frame", ownerConfirmed: true },
      { sourceKind: "linkedin", source: "profile", passage: "TypeScript" },
    ],
    yes: true,
  },
  {
    // proven, advanced, proof 2
    node: { name: "SQL", fluencyTier: "proficient", validFrom: "2014", lastPracticedAt: "2025-11" },
    evidence: [{ sourceKind: "owner", source: "interview:2026-05-20", passage: "I keep the shop's orders and parts in SQLite and write the reports by hand." }],
    yes: true,
  },
  {
    // not proven yet: confirmed, intermediate, but only a document (proof 1); one piece is from a recording
    node: { name: "Brazing", fluencyTier: "working", validFrom: "2019-04", lastPracticedAt: "2025-03-14" },
    evidence: [
      { sourceKind: "document", source: "episode:circleback:demo-walkthrough", passage: "Showed the fillet brazing setup on the head tube." },
      // Quotes the held recording word for word: held.
      { sourceKind: "document", source: "notes", passage: "I picked up the prescription on the way to the shop this morning, then brazed." },
      // Its recording is not here: held.
      { sourceKind: "document", source: "episode:circleback:demo-gone", passage: "Talked through brazing bronze on a stainless frame." },
    ],
    yes: true,
  },
  {
    // not proven yet: entry, proof 1, nobody said yes
    node: { name: "TIG welding", fluencyTier: "exposure", validFrom: "2023-02" },
    evidence: [{ sourceKind: "linkedin", source: "profile", passage: "TIG welding" }],
  },
  {
    // rusty: no level, an old date
    node: { name: "Perl", fluencyTier: "rusty", validFrom: "2008", validTo: "2012", lastPracticedAt: "2012-06" },
    evidence: [{ sourceKind: "document", source: "old-cv.pdf", passage: "Perl scripts for a print shop's order queue" }],
  },
  {
    // not proven yet, no level, proof 0: only mentioned
    node: { name: "Kubernetes" },
    evidence: [{ sourceKind: "answer", source: "interview:2026-05-20", passage: "I have read about Kubernetes but never ran it.", stance: "unclear" }],
  },
  {
    // disputed: a repo says yes, the owner's answer says no
    node: { name: "Terraform", fluencyTier: "working" },
    evidence: [
      { sourceKind: "repo", source: "https://code.example/marlo/shop-site", passage: "infra/main.tf" },
      { sourceKind: "answer", source: "interview:2026-05-20", passage: "A friend wrote the Terraform; I only ran it.", stance: "denies" },
    ],
    yes: true,
  },
  {
    // denied by the owner
    node: { name: "Salesforce" },
    evidence: [{ sourceKind: "answer", source: "interview:2026-05-20", passage: "Never used Salesforce.", stance: "denies" }],
  },
  {
    // withdrawn
    node: { name: "Fortran", fluencyTier: "exposure", validFrom: "2007", validTo: "2008" },
    evidence: [{ sourceKind: "document", source: "old-cv.pdf", passage: "Fortran in a physics lab course" }],
    withdrawn: true,
  },
];

const transcript = (title: string, ...turns: Array<[string, string, string]>): string =>
  `# ${title}\n\n## Transcript\n\n${turns.map(([at, speaker, text]) => `- [${at}] **${speaker}:** ${text}`).join("\n")}\n`;

const RECORDINGS: Array<{ externalId: string; title: string; occurredAt: string; body: string }> = [
  {
    externalId: "demo-planning",
    title: "Frame shop planning",
    occurredAt: "2025-09-02T15:00:00Z",
    body: transcript(
      "Frame shop planning",
      ["0:12", "Ada Fenwick", "Where are we on the jig planner?"],
      ["0:40", DEMO_OWNER, "The jig planner works out every tube miter in TypeScript now, so setup takes ten minutes instead of an hour."],
      ["1:15", "Ada Fenwick", "Can it print the cut list?"],
      ["1:31", DEMO_OWNER, "It prints the cut list straight from the order in SQLite."],
    ),
  },
  {
    externalId: "demo-walkthrough",
    title: "Workshop walkthrough",
    occurredAt: "2025-03-14T10:30:00Z",
    body: transcript(
      "Workshop walkthrough",
      ["0:05", "Ada Fenwick", "Show me the brazing station."],
      ["0:20", DEMO_OWNER, "This is where I do fillet brazing; I showed the fillet brazing setup on the head tube last week."],
      ["2:02", DEMO_OWNER, "Silver brazing is for the small stainless parts."],
    ),
  },
  {
    // Held: it may be private.
    externalId: "demo-errand",
    title: "Morning errand",
    occurredAt: "2025-11-20T08:15:00Z",
    body: transcript("Morning errand", ["0:03", DEMO_OWNER, "I picked up the prescription on the way to the shop this morning."], ["0:30", "Ada Fenwick", "No rush."]),
  },
  {
    // Held: the owner's voice is not named.
    externalId: "demo-panel",
    title: "Builders' panel",
    occurredAt: "2024-05-08T18:00:00Z",
    body: transcript("Builders' panel", ["0:10", "Speaker 1", "Steel frames still ride best."], ["0:45", "Speaker 2", "Brazing beats welding for lugs."]),
  },
];

function writeRecords(db: DatabaseSync, mode: TwinMode): void {
  const at = { db, now: MADE_AT };
  const employer = upsertCareerNode({ kind: "employer", name: "Bramblewick Cycles", validFrom: "2018-03", summary: "A made-up two-person frame shop." }, at);
  const role = upsertCareerNode({ kind: "role", name: "Frame builder and tools developer", validFrom: "2018-03", confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: role.id, toId: employer.id, relation: "role_at" }, at);
  const project = upsertCareerNode({ kind: "project", name: "Jig planner", validFrom: "2022-01", summary: "Turns a frame's geometry into jig settings and a cut list." }, at);
  linkCareerNodes({ fromId: project.id, toId: employer.id, relation: "part_of" }, at);
  for (const skill of SKILLS) {
    const node = upsertCareerNode({ kind: "skill", ...skill.node, ...(skill.yes ? { confirmationState: "owner_confirmed" as const } : {}) }, at);
    for (const evidence of skill.evidence) addCareerEvidence({ nodeId: node.id }, evidence, at);
    if (skill.node.name === "TypeScript" || skill.node.name === "SQL") linkCareerNodes({ fromId: project.id, toId: node.id, relation: "uses_skill" }, at);
    // A mirror copies the yes without its date (ARCHITECTURE.md), so only a twin that owns its records gets one.
    if (skill.yes && mode === "own") sayYes(db, node.id, { now: YES_AT });
    if (skill.withdrawn) invalidateCareerNode(node.id, {}, at);
  }
  const episode = db.prepare(
    `INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at)
     VALUES ('circleback', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const recording of RECORDINGS) {
    const participants = [...new Set([...recording.body.matchAll(/\*\*(.+?):\*\*/g)].map((match) => match[1]!))];
    const metadata = JSON.stringify({ url: `https://recordings.example/${recording.externalId}` });
    const hash = createHash("sha256").update(recording.body).digest("hex");
    episode.run(recording.externalId, recording.occurredAt, recording.title, JSON.stringify(participants.map((name) => ({ name }))), recording.body, metadata, hash, MADE_AT, MADE_AT);
  }
  // One suggestion that waits for the owner's yes.
  const planning = db.prepare("SELECT id FROM episodes WHERE external_id = 'demo-planning'").get() as { id: number };
  db.prepare(
    `INSERT INTO consolidation_proposals (episode_id, kind, dedupe_key, label, payload, provenance, created_at)
     VALUES (?, 'skill', 'skill:laser cutting', 'Laser cutting', ?, ?, ?)`,
  ).run(planning.id, JSON.stringify({ kind: "skill", name: "Laser cutting" }), JSON.stringify({ episode: "demo-planning", turn: 3 }), MADE_AT);
}

export interface DemoReport {
  home: string;
  file: string;
  mode: TwinMode;
  owner: string;
}

/** Makes the demo twin in `home`, which must be empty or not exist yet. Nothing already there is touched. */
export function makeDemo(input: { home: string; mode?: TwinMode }): DemoReport {
  const home = path.resolve(input.home);
  const mode = input.mode ?? "own";
  if (mode !== "own" && mode !== "mirror") throw new Error(`Unknown mode: ${String(mode)}; use own or mirror`);
  if (fs.existsSync(home) && fs.readdirSync(home).length) throw new Error(`${home} is not empty; the demo twin needs a folder of its own`);
  const file = twinDbPath(home);
  let ok = false;
  const db = createTwin(file, mode);
  try {
    db.exec("BEGIN IMMEDIATE");
    writeRecords(db, mode);
    indexRecordings(db, [DEMO_OWNER]);
    holdEvidence(db);
    indexFacts(db);
    setMeta(db, "owner_names", JSON.stringify([DEMO_OWNER]));
    setMeta(db, "demo", "made-up");
    db.exec("COMMIT");
    ok = true;
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
    // Only this demo's own file: the folder was empty when it started.
    if (!ok) fs.rmSync(file, { force: true });
  }
  return { home, file, mode, owner: DEMO_OWNER };
}
