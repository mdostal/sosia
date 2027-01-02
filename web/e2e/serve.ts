// Starts the real server on a made-up twin for one e2e scenario and prints
// where it is. Never a real twin: every home is a new temp folder.
// Run as: node web/e2e/serve.ts <scenario>
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { Session } from "../../src/app/launch.ts";
import { startServer } from "../../src/app/server.ts";
import { installed } from "../../src/app/installed.ts";
import { makeDemo } from "../../src/demo.ts";
import { RICH_CAREER_NAMES, RICH_CAREER_TABLE, richCareer } from "../../src/demo-career.ts";
import { markPublic } from "../../src/hardly-shown.ts";
import { loadFolders } from "../../src/load.ts";
import { addLinkedInLoose } from "../../src/material/linkedin.ts";
import { listNotesFolder, readTickedNotes } from "../../src/material/notes.ts";
import type { Engine } from "../../src/model/chat.ts";
import { saveModel } from "../../src/model/config.ts";
import { careerAnswer } from "../../src/model/fake.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../../src/graph/store.ts";
import { markOpeningSeen } from "../../src/first-run.ts";
import { createTwin, setMeta, twinDbPath } from "../../src/home.ts";
import { checkPapers, holdPaper, releasePaper } from "../../src/paper-hold.ts";
import { rateAuto, runAuto, setAuto, undoAuto } from "../../src/auto-accept.ts";
import { addPage, type PageLookup, type PageRequest } from "../../src/material/page.ts";
import { accept, addDocument, addOwnFact, listSuggestions, noteProgram, sayOfFact, sayYesToFact, suggest } from "../../src/record.ts";
import { tieKey, TieSchema } from "../../src/ties.ts";
import { sayYes } from "../../src/yes.ts";
import { upgradeTwin } from "../../src/upgrade.ts";
import { addDeck } from "../../src/voice/cards.ts";
import { openVoice } from "../../src/voice/store.ts";
import { madeUpSites } from "./made-up-sites.ts";
import { NOTES_NAME, READER_MODEL, READER_SUGGESTIONS } from "./journey-material.ts";
import { copyOf, makeGigradar } from "../../src/__tests__/made-gigradar.ts";
import { makePieces } from "./pieces.ts";
import { makePlaces } from "./places.ts";
import { makeQuestions } from "./questions.ts";
import { VOICE_DECK } from "./voice-deck.ts";
import { makeWalkTwin } from "../../src/__tests__/held-walk-twin.ts";
import { DISPUTED, SUGGESTED } from "./waits.ts";

// "first": a clean computer, the opening not seen yet. "none": no twin, the opening already seen.
// "journey": a clean computer like "first", with a stand-in reader at an address of its own (journey.spec.ts).
export const SCENARIOS = ["desktop", "demo", "mirror", "first", "none", "empty", "newer", "html", "models", "forty", "chat", "waiting", "waiting-mirror", "voice", "voice-none", "journey", "updated", "career", "career-full", "career-few", "career-empty-read", "career-disputed", "release-b", "release-d", "trays-empty", "trays-full", "job-cards", "job-cards-130", "which-certificate", "auto-none", "auto-few", "auto-full", "auto-many", "auto-mirror", "auto-switch", "auto-notice", "auto-judge", "auto-judge-copy", "auto-judge-more", "reading", "record-career", "record-60", "record-certificates", "record-certificates-mirror", "held-recordings", "held-recordings-mirror", "same-name", "drawn-timeline", "drawn-few", "drawn-edges", "website", "website-mirror", "pieces", "held-everywhere", "questions", "questions-many", "questions-copy", "questions-again", "own", "own-asked", "places", "places-many", "places-none", "places-copy", "one-paper"] as const;
export type Scenario = (typeof SCENARIOS)[number];
/** Made-up skills for the "forty" scenario: 44 of them, more than the map's 40. */
export const FORTY = [
  "Wheel truing", "Frame geometry", "Fillet brazing", "TIG welding", "Tube mitring", "Dropout alignment", "Jig building", "Paint prep",
  "Powder coating", "Thread chasing", "Headset facing", "Bottom bracket reaming", "Spoke tension", "Rim taping", "Hub servicing", "Cable routing",
  "Hydraulic bleeding", "Saddle fitting", "Customer fitting sessions", "Workshop bookkeeping", "Parts ordering", "Supplier calls", "Pricing quotes", "Teaching evening classes",
  "Photography", "Writing build notes", "Lathe work", "Milling", "CAD drawings", "Steel", "Titanium", "Carbon repair",
  "Shop safety", "Shipping crates", "Rust", "TypeScript", "SQL", "Mentoring apprentices", "Wheel building for tandem bicycles", "Go",
  "Bash", "Kanban boards", "Event stalls", "Brake tuning",
];
export const HTML_NAME = '<img src=x onerror="window.__pwned=1">Brazing';

const scenario = (process.argv[2] ?? "demo") as Scenario;
if (!SCENARIOS.includes(scenario)) throw new Error(`No such scenario: ${scenario}`);

const home = fs.mkdtempSync(path.join(os.tmpdir(), `sosia-e2e-${scenario}-`));
// The made-up twin to look at lives beside it, in a folder of its own, made when it is asked for.
const demoParent = fs.mkdtempSync(path.join(os.tmpdir(), `sosia-e2e-${scenario}-demo-`));
const demoHome = path.join(demoParent, "sosia-demo");
if (scenario === "demo" || scenario === "models" || scenario === "chat" || scenario === "voice" || scenario === "voice-none") makeDemo({ home, mode: "own" });
// The owner's own Portunus is never asked by a test: "models" has a made-up one, the rest have none (PANT-4636).
process.env.SOSIA_PORTUNUS = "off";
if (scenario === "models") {
  const command = path.join(demoParent, "portunus");
  const keys = [["made-up-anthropic", "For the made-up bicycle shop"], ["made-up-anthropic-with-a-very-long-name-for-the-second-workshop", ""]].map(([name, description]) => ({ name, description, provider: "anthropic", state: "enabled" }));
  fs.writeFileSync(command, `#!/bin/sh\ncat <<'KEYS'\n${JSON.stringify(keys)}\nKEYS\n`, { mode: 0o700 });
  process.env.SOSIA_PORTUNUS = command;
}
if (scenario === "mirror") makeDemo({ home, mode: "mirror" });
// Recordings another program wrote, one that may be private and one whose voice nobody named, and a held paper: each the only source of a fact.
if (scenario === "held-recordings" || scenario === "held-recordings-mirror") {
  makeDemo({ home, mode: scenario === "held-recordings" ? "own" : "mirror" });
  const now = "2026-07-01T10:00:00.000Z", db = new DatabaseSync(twinDbPath(home));
  const known = (name: string, source: string) => addCareerEvidence({ nodeId: upsertCareerNode({ kind: "skill", name }, { db, now }).id }, { sourceKind: "document", source, passage: `${name}, as it was said` }, { db, now });
  const talk = (key: string, more: string) => {
    db.prepare("INSERT INTO episodes (source, external_id, title, body, content_hash, occurred_at, ingested_at, updated_at, metadata) VALUES ('zoom', ?, 'Workshop call', ?, ?, '2026-06-01T09:00:00Z', ?, ?, '{}')").run(key, `# Call\n\n## Transcript\n\n- [0:05] **Speaker 1:** I did the lug filing on the tandem.\n- [0:12] **Marlow Fenwick:** ${more}\n`, key, now, now);
  };
  talk("private", "I was late, after the biopsy.");
  known("Lug filing", "episode:zoom:private");
  known("Tandem jigs", "episode:zoom:private");
  talk("unnamed", "And the fork came out straight.");
  known("Fork rakes", "episode:zoom:unnamed");
  db.close();
  if (scenario === "held-recordings") {
    const paper = addDocument(home, { name: "Old workshop notes.txt", text: "Rim drilling by hand" });
    const again = new DatabaseSync(twinDbPath(home));
    addCareerEvidence({ nodeId: upsertCareerNode({ kind: "skill", name: "Rim drilling" }, { db: again, now }).id }, { sourceKind: "document", source: `${paper.link}#line=1`, passage: "Rim drilling by hand" }, { db: again, now });
    again.close();
    holdPaper(home, paper.id);
  }
}
// One open and one held paper for each kind of fact (PANT-5088): the twin of the walk past every door.
const walked = scenario === "held-everywhere" ? makeWalkTwin(home) : undefined;
// "Are these one?": a skill that came back with its paper after a yes to the same name, and one the owner said no to first.
if (scenario === "same-name") {
  makeDemo({ home, mode: "own" });
  const now = "2026-07-01T10:00:00.000Z";
  const both = (name: string, held: Record<string, unknown>, yes: Record<string, unknown>, then?: (other: number) => void) => {
    const paper = addDocument(home, { name: `${name} then.txt`, text: `${name}, as it was` }), free = addDocument(home, { name: `${name} now.txt`, text: `${name}, as it is` });
    const db = new DatabaseSync(twinDbPath(home)), other = upsertCareerNode({ kind: "skill", name, confirmationState: "inferred", ...held }, { db, now }).id;
    addCareerEvidence({ nodeId: other }, { sourceKind: "document", source: `${paper.link}#line=1`, passage: `${name}, as it was` }, { db, now });
    db.close();
    holdPaper(home, paper.id);
    suggest(home, { source: `${free.link}#line=1`, change: { kind: "skill", name, ...yes } as never, passage: `${name}, as it is` });
    const asked = new DatabaseSync(twinDbPath(home), { readOnly: true }), last = listSuggestions(asked, "waiting").at(-1)!.id;
    asked.close();
    accept(home, [last]);
    const mine = new DatabaseSync(twinDbPath(home));
    mine.prepare("UPDATE career_nodes SET fluency_tier = 'proficient' WHERE kind = 'skill' AND name = ? AND id <> ? AND invalidated_at IS NULL").run(name, other);
    mine.close();
    releasePaper(home, paper.id);
    then?.(other);
  };
  both("Lug filing", { summary: "Lugs for touring frames", fluencyTier: "architect", lastPracticedAt: "2023-08" }, { do: "fact", summary: "Filing lugs by hand" });
  both("Rim drilling", {}, { do: "evidence", stance: "denies" }, (other) => sayYesToFact(home, other));
}
if (scenario === "empty" || scenario === "newer") {
  const db = createTwin(twinDbPath(home), "own");
  if (scenario === "newer") db.exec("PRAGMA user_version = 99");
  db.close();
}
if (scenario === "html") {
  // A twin of its own, so the made-up fact is the first one waiting.
  createTwin(twinDbPath(home), "own").close();
  const db = new DatabaseSync(twinDbPath(home));
  const node = upsertCareerNode({ kind: "skill", name: HTML_NAME, summary: "<script>window.__pwned=2</script>" }, { db });
  addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: "notes.txt", passage: "<b onclick=\"window.__pwned=3\">said</b> in a note" }, { db });
  db.close();
}

if (scenario === "forty") {
  // More made-up skills than the map shows at once, some with long names, each in a few made-up notes.
  createTwin(twinDbPath(home), "own").close();
  const db = new DatabaseSync(twinDbPath(home));
  FORTY.forEach((name, i) => {
    const node = upsertCareerNode({ kind: "skill", name, summary: null }, { db });
    const times = Math.max(1, Math.ceil((FORTY.length - i) / 5));
    for (let j = 0; j < times; j += 1) addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `notes-${(i + j) % 9}.txt`, passage: `${name} came up in note ${j}.` }, { db });
  });
  db.close();
}

if (scenario === "waiting" || scenario === "waiting-mirror") {
  // Ten made-up suggestions from a made-up note, and one skill two sources disagree about.
  createTwin(twinDbPath(home), "own").close();
  const db = new DatabaseSync(twinDbPath(home));
  const node = upsertCareerNode({ kind: "skill", name: DISPUTED.name, summary: null }, { db });
  addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: "club-notes.txt", passage: DISPUTED.onFile }, { db });
  db.close();
  const note = addDocument(home, { name: "workshop-notes.txt", text: SUGGESTED.map((name) => `Did ${name.toLowerCase()} this week.`).join("\n") });
  SUGGESTED.forEach((name, i) =>
    suggest(home, { source: `${note.link}#line=${i + 1}`, change: { do: "fact", kind: "skill", name }, passage: `Did ${name.toLowerCase()} this week.`, place: `line ${i + 1}` }),
  );
  suggest(home, { source: "https://letters.example/a-made-up-letter", change: { do: "evidence", kind: "skill", name: DISPUTED.name, stance: "denies" }, passage: DISPUTED.against });
  if (scenario === "waiting-mirror") {
    // The same twin, then made a mirror: what waits is shown, nothing can be decided.
    const mirror = new DatabaseSync(twinDbPath(home));
    setMeta(mirror, "mode", "mirror");
    mirror.close();
  }
}

// "updated": the demo twin, brought from an older format, and then a paper and a held paper more (rt-44).
if (scenario === "updated") {
  makeDemo({ home, mode: "own" });
  const change = (sql: string) => {
    const db = new DatabaseSync(twinDbPath(home));
    db.exec(sql);
    db.close();
  };
  change("DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version = 7;");
  upgradeTwin(home, { now: new Date("2027-01-04T12:00:00Z") });
  const added = addDocument(home, { name: "raku-notes.txt", text: "I fire raku in the pit." });
  change(`INSERT OR REPLACE INTO paper_holds (document_id, state, "by", looked_at) VALUES (${added.id}, 'held', 'owner', '2027-01-04T12:00:00Z');`);
}

// "release-b": the made-up own career twin upgraded from format 8 (so a format-8 snapshot exists for Settings -> way back),
// with marlo-resume.txt free and not yet read, a later 2025 talk mentioning Ledgerline, and a stand-in OpenAI server returning fixed career answers (rt-60).
if (scenario === "release-b") {
  makeDemo({ home, mode: "own", career: true });
  const db = new DatabaseSync(twinDbPath(home));
  const ledger = db.prepare("SELECT id FROM career_nodes WHERE kind = 'skill' AND name = 'Ledgerline'").get() as { id: number };
  const talkBody = "# Queue notes\n\n## Transcript\n\n- [0:15] **Marlo Quill:** We talked through how Ledgerline ran the old print queue.\n";
  db.prepare(
    `INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at)
     VALUES ('circleback', 'demo-ledger-talk', '2025-05-10T10:00:00Z', 'Queue notes', '[{"name":"Marlo Quill"}]', ?, '{}', 'ledger-talk-hash', '2026-06-01T09:00:00.000Z', '2026-06-01T09:00:00.000Z')`,
  ).run(talkBody);
  addCareerEvidence({ nodeId: ledger.id }, { sourceKind: "document", source: "episode:circleback:demo-ledger-talk", passage: "We talked through how Ledgerline ran the old print queue." }, { db });
  db.exec(`
    DROP INDEX IF EXISTS piece_copy_original;
    DROP INDEX IF EXISTS suggestions_waiting_not_tied;
    DROP INDEX IF EXISTS suggestions_yes_edge_from;
    DROP INDEX IF EXISTS suggestions_yes_edge_to;
    DROP INDEX IF EXISTS suggestions_yes_node;
    DROP INDEX IF EXISTS undone_press;
    DROP INDEX IF EXISTS undone_print;
    DROP TABLE IF EXISTS piece_copy;
    DROP TABLE IF EXISTS paper_holds;
    DROP TABLE IF EXISTS undone;
    DROP TABLE IF EXISTS question_answers;
    ALTER TABLE held_evidence DROP COLUMN source;
    DROP TABLE IF EXISTS auto_ratings;
    DROP TABLE IF EXISTS auto_accept_suggestions;
    DROP TABLE IF EXISTS auto_accepts;
    DROP TABLE IF EXISTS auto_passes;
    DROP INDEX IF EXISTS suggestions_yes;
    ALTER TABLE suggestions DROP COLUMN accepted_by;
    PRAGMA user_version = 8;
  `);
  db.close();
  upgradeTwin(home, { now: new Date("2027-01-04T12:00:00Z") });
  await checkPapers(home, { now: "2027-01-04T12:00:00Z" });
}

// "career": the made-up small career (rt-39a) with waiting ties of Ledgerline to both early jobs and a later talk.
if (scenario === "career") {
  makeDemo({ home, mode: "own", career: true });
  const db = new DatabaseSync(twinDbPath(home));
  const doc = db.prepare("SELECT id FROM documents WHERE name = 'marlo-resume.txt'").get() as { id: number };
  // Add a dated talk mentioning Ledgerline in 2025 so tests confirm no bar stands at the talk year.
  const ledger = db.prepare("SELECT id FROM career_nodes WHERE kind = 'skill' AND name = 'Ledgerline'").get() as { id: number };
  const talkBody = "# Queue notes\n\n## Transcript\n\n- [0:15] **Marlo Quill:** We talked through how Ledgerline ran the old print queue.\n";
  db.prepare(
    `INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at)
     VALUES ('circleback', 'demo-ledger-talk', '2025-05-10T10:00:00Z', 'Queue notes', '[{"name":"Marlo Quill"}]', ?, '{}', 'ledger-talk-hash', '2026-06-01T09:00:00.000Z', '2026-06-01T09:00:00.000Z')`,
  ).run(talkBody);
  addCareerEvidence({ nodeId: ledger.id }, { sourceKind: "document", source: "episode:circleback:demo-ledger-talk", passage: "We talked through how Ledgerline ran the old print queue." }, { db });
  const putTie = (source: string, passage: string, to: { kind: "role"; name: string; employer: string; from: string }) => {
    const change = TieSchema.parse({ do: "tie", kind: "skill", name: "Ledgerline", to });
    db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, '[]', ?, '2026-07-01T10:00:00.000Z')")
      .run(source, JSON.stringify(change), passage, `${source} ${tieKey(change)}`);
  };
  putTie(`sosia:document/${doc.id}#line=6`, "Built the timetable service on Ledgerline.", { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" });
  putTie(`sosia:document/${doc.id}#line=9`, "Moved the print queue to Ledgerline.", { kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2012-09" });
  db.close();
}

// "career-full": 34 made-up technologies across 5 dated jobs + 12 undrawn ties on an undated job.
if (scenario === "career-full") {
  const initDb = createTwin(twinDbPath(home), "own");
  setMeta(initDb, "owner_names", JSON.stringify(["Marlo Quill"]));
  initDb.close();
  const lines = [
    "Marlo Quill - Career Notes",
    "Job 1: Junior builder at Corrigan & Vale Print (2009-03 to 2012-08)",
    "Job 2: Systems developer at Larkspur Maps (2012-09 to 2016-02)",
    "Job 3: Lead developer at Gullwing Ferries (2016-03 to 2020-06)",
    "Job 4: Workshop engineer at Bramblewick Cycles (2020-07 to 2024-05)",
    "Job 5: Principal builder at Hollowbrook Tools (2024-06 to present)",
    "Undated work: Evening workshop tutor at Lantern Guild",
  ];
  const paper = addDocument(home, { name: "full-career-notes.txt", text: lines.join("\n") });
  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" };
  const jobs = [
    upsertCareerNode({ kind: "role", name: "Junior builder", validFrom: "2009-03", validTo: "2012-08", confirmationState: "owner_confirmed" }, at),
    upsertCareerNode({ kind: "role", name: "Systems developer", validFrom: "2012-09", validTo: "2016-02", confirmationState: "owner_confirmed" }, at),
    upsertCareerNode({ kind: "role", name: "Lead developer", validFrom: "2016-03", validTo: "2020-06", confirmationState: "owner_confirmed" }, at),
    upsertCareerNode({ kind: "role", name: "Workshop engineer", validFrom: "2020-07", validTo: "2024-05", confirmationState: "owner_confirmed" }, at),
    upsertCareerNode({ kind: "role", name: "Principal builder", validFrom: "2024-06", validTo: null, confirmationState: "owner_confirmed", attributes: { end: "Present" } }, at),
  ];
  const project = upsertCareerNode({ kind: "project", name: "Route planner", validFrom: "2014-01", validTo: "2015-10", confirmationState: "owner_confirmed" }, at);
  const undated = upsertCareerNode({ kind: "role", name: "Evening workshop tutor", validFrom: null, validTo: null }, at);
  for (const r of [...jobs, project]) sayYes(db, r.id, { now: "2026-06-01T10:00:00.000Z" });

  const FULL_TECHS = [
    "Orderbase", "Ledgerline", "TypeScript", "SQLite", "Perl", "Python", "Rust", "Go", "Bash", "PostgreSQL",
    "Redis", "Docker", "Linux", "Git", "GraphQL", "HTML", "CSS", "Node", "React", "Nginx",
    "RabbitMQ", "Kafka", "Ansible", "Make", "Lua", "C", "Awk", "Sed", "OpenSSL", "Prometheus",
    "Grafana", "SQL", "YAML", "TOML",
  ];
  FULL_TECHS.forEach((name, i) => {
    const skill = upsertCareerNode({ kind: "skill", name, confirmationState: i < 2 ? "owner_confirmed" : "inferred" }, at);
    if (i < 2) sayYes(db, skill.id, { now: "2026-06-01T10:00:00.000Z" });
    const primary = jobs[i % jobs.length]!;
    const e1 = linkCareerNodes({ fromId: primary.id, toId: skill.id, relation: "uses_skill" }, at);
    if (i < 2) {
      db.prepare("UPDATE career_edges SET confirmation_state = 'owner_confirmed' WHERE id = ?").run(e1.id);
      noteProgram(db, `sosia:edge/${e1.id}`, "owner");
    } else if (i % 3 === 0) {
      noteProgram(db, `sosia:edge/${e1.id}`, "gigradar");
    }
    addCareerEvidence({ edgeId: e1.id }, { sourceKind: "document", source: `${paper.link}#line=${(i % 5) + 2}`, passage: lines[(i % 5) + 1]! }, at);
    if (i === 0) {
      // Orderbase at two early jobs
      const e2 = linkCareerNodes({ fromId: jobs[1]!.id, toId: skill.id, relation: "uses_skill" }, at);
      addCareerEvidence({ edgeId: e2.id }, { sourceKind: "document", source: `${paper.link}#line=3`, passage: lines[2]! }, at);
    }
    if (i === 2) {
      // TypeScript also on a dated project (filled bar)
      const ep = linkCareerNodes({ fromId: project.id, toId: skill.id, relation: "uses_skill" }, at);
      addCareerEvidence({ edgeId: ep.id }, { sourceKind: "document", source: `${paper.link}#line=3`, passage: lines[2]! }, at);
    }
  });
  for (let u = 1; u <= 12; u++) {
    const skill = upsertCareerNode({ kind: "skill", name: `Craft tool ${u}` }, at);
    const eu = linkCareerNodes({ fromId: undated.id, toId: skill.id, relation: "uses_skill" }, at);
    addCareerEvidence({ edgeId: eu.id }, { sourceKind: "document", source: `${paper.link}#line=7`, passage: lines[6]! }, at);
  }
  db.close();
}

// "career-few": 3 made-up technologies across 2 dated jobs (no All button).
if (scenario === "career-few") {
  createTwin(twinDbPath(home), "own").close();
  const paper = addDocument(home, { name: "few-notes.txt", text: "Systems builder (2015 to 2019): used Ledgerline and SQLite.\nShop lead (2020 to 2024): used TypeScript." });
  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" };
  const r1 = upsertCareerNode({ kind: "role", name: "Systems builder", validFrom: "2015-01", validTo: "2019-12", confirmationState: "owner_confirmed" }, at);
  const r2 = upsertCareerNode({ kind: "role", name: "Shop lead", validFrom: "2020-01", validTo: "2024-06", confirmationState: "owner_confirmed" }, at);
  for (const [name, role, line] of [
    ["Ledgerline", r1, 1],
    ["SQLite", r1, 1],
    ["TypeScript", r2, 2],
  ] as const) {
    const s = upsertCareerNode({ kind: "skill", name }, at);
    const e = linkCareerNodes({ fromId: role.id, toId: s.id, relation: "uses_skill" }, at);
    addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: `${paper.link}#line=${line}`, passage: `Used ${name}.` }, at);
  }
  db.close();
}

// "career-empty-read": a paper was read and kept, but no technology was tied to a job.
if (scenario === "career-empty-read") {
  createTwin(twinDbPath(home), "own").close();
  addDocument(home, { name: "plain-memo.txt", text: "Opened the workshop early and swept the floor." });
}

// "career-disputed": two sources name different years for the job a technology was used in.
if (scenario === "career-disputed") {
  createTwin(twinDbPath(home), "own").close();
  const paper1 = addDocument(home, { name: "resume-a.txt", text: "Systems developer at Gullwing Ferries, 2009 to 2012. Built queue on Ledgerline." });
  const paper2 = addDocument(home, { name: "resume-b.txt", text: "Systems developer at Gullwing Ferries, 2010 to 2013. Built queue on Ledgerline." });
  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" };
  const role = upsertCareerNode({ kind: "role", name: "Systems developer", validFrom: "2009", validTo: "2012" }, at);
  const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline" }, at);
  const edge = linkCareerNodes({ fromId: role.id, toId: skill.id, relation: "uses_skill" }, at);
  addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${paper1.link}#line=1`, passage: "Built queue on Ledgerline." }, at);
  db.close();
  suggest(home, {
    source: `${paper2.link}#line=1`,
    change: { do: "fact", kind: "role", name: "Systems developer", from: "2010", to: "2013" },
    passage: "Systems developer at Gullwing Ferries, 2010 to 2013.",
    place: "line 1",
  });
}

// "trays-empty": dated role + tied skill only; zero items in any tray (rt-05).
if (scenario === "trays-empty") {
  createTwin(twinDbPath(home), "own").close();
  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" };
  const gullwing = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, at);
  const role = upsertCareerNode({ kind: "role", name: "Systems developer", validFrom: "2014-01", validTo: "2018-06", confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: role.id, toId: gullwing.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "owner_confirmed" }, at);
  const edge = linkCareerNodes({ fromId: role.id, toId: skill.id, relation: "uses_skill", confirmationState: "owner_confirmed" }, at);
  db.prepare(
    `INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at)
     VALUES ('circleback', 'trays-empty-talk', '2016-05-10T10:00:00Z', 'Timetable review', '[{"name":"Marlo Quill"}]', 'Built timetable service on Ledgerline.', '{}', 'trays-empty-hash', '2026-06-01T09:00:00.000Z', '2026-06-01T09:00:00.000Z')`,
  ).run();
  addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: "episode:circleback:trays-empty-talk", passage: "Built timetable service on Ledgerline." }, at);
  db.close();
}

// "trays-full": all 4 trays populated (11 undated work + undrawn ties, 1 repo-only project, undated moment, 20 untied with dated cert) (rt-05).
if (scenario === "trays-full") {
  const initDb = createTwin(twinDbPath(home), "own");
  setMeta(initDb, "owner_names", JSON.stringify(["Marlo Quill"]));
  initDb.close();
  const lines = [
    "Marlo Quill - Workshop Record",
    "Lead developer at Larkspur Maps (2016-01 to 2020-06): built mapping tool on Orderbase.",
    "Systems developer at Gullwing Ferries and Moorhen Press (2009 to 2012).",
    "Harbour workshop lead at Gullwing Ferries: used Ledgerline and eight harbour tools.",
    "Harbour safety certificate earned in 2014.",
    "Workshop craft notes: Brazing and copper work.",
  ];
  const paper = addDocument(home, { name: "marlo-workshop.txt", text: lines.join("\n") });
  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" };
  const larkspur = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", confirmationState: "owner_confirmed" }, at);
  const gullwing = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, at);
  const moorhen = upsertCareerNode({ kind: "employer", name: "Moorhen Press", confirmationState: "owner_confirmed" }, at);

  const drawnRole = upsertCareerNode({ kind: "role", name: "Lead developer", validFrom: "2016-01", validTo: "2020-06", confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: drawnRole.id, toId: larkspur.id, relation: "role_at" }, at);
  const orderbase = upsertCareerNode({ kind: "skill", name: "Orderbase", confirmationState: "owner_confirmed" }, at);
  const eOrder = linkCareerNodes({ fromId: drawnRole.id, toId: orderbase.id, relation: "uses_skill" }, at);
  addCareerEvidence({ edgeId: eOrder.id }, { sourceKind: "document", source: `${paper.link}#line=2`, passage: lines[1]! }, at);
  sayYes(db, drawnRole.id, { now: "2026-06-01T10:00:00.000Z" });
  sayYes(db, orderbase.id, { now: "2026-06-01T10:00:00.000Z" });

  const twoEmpRole = upsertCareerNode({ kind: "role", name: "Systems developer", attributes: { start: "Apr 2009", end: "Feb 2012" }, confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: twoEmpRole.id, toId: gullwing.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: twoEmpRole.id, toId: moorhen.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  addCareerEvidence({ nodeId: twoEmpRole.id }, { sourceKind: "document", source: `${paper.link}#line=3`, passage: lines[2]! }, at);

  const undatedRole = upsertCareerNode({ kind: "role", name: "Harbour workshop lead", validFrom: null, validTo: null }, at);
  linkCareerNodes({ fromId: undatedRole.id, toId: gullwing.id, relation: "role_at" }, at);
  addCareerEvidence({ nodeId: undatedRole.id }, { sourceKind: "document", source: `${paper.link}#line=4`, passage: lines[3]! }, at);
  const ledger = upsertCareerNode({ kind: "skill", name: "Ledgerline" }, at);
  const eLedger = linkCareerNodes({ fromId: gullwing.id, toId: ledger.id, relation: "uses_skill" }, at);
  addCareerEvidence({ edgeId: eLedger.id }, { sourceKind: "document", source: `${paper.link}#line=4`, passage: lines[3]! }, at);
  for (const tool of ["Valve gauge", "Hull sealer", "Dock tally", "Rope splice", "Bilge pump", "Keel brace", "Oar lock", "Rigging pin"]) {
    const s = upsertCareerNode({ kind: "skill", name: tool }, at);
    const e = linkCareerNodes({ fromId: undatedRole.id, toId: s.id, relation: "uses_skill" }, at);
    addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: `${paper.link}#line=4`, passage: lines[3]! }, at);
  }

  const repoProj = upsertCareerNode({ kind: "project", name: "Tide table", validFrom: "2021-01", validTo: "2022-06" }, at);
  addCareerEvidence({ nodeId: repoProj.id }, { sourceKind: "repo", source: "sosia:commit/abc1234", passage: "Commit log for Tide table." }, at);

  const cert = upsertCareerNode({ kind: "certification", name: "Harbour safety", validFrom: "2014", validTo: null }, at);
  addCareerEvidence({ nodeId: cert.id }, { sourceKind: "document", source: `${paper.link}#line=5`, passage: lines[4]! }, at);

  const UNTIED_SKILLS = [
    "Brazing", "Copper rivet", "Tin solder", "Oak steaming", "Caulking", "Pitch melting",
    "Canvas sewing", "Grommet press", "Block carving", "Spar planing", "Varnish coat", "Lead casting",
    "Brass turning", "Hemp whipping", "Sail lofting", "Compass swing", "Chart plotting", "Signal flags", "Anchor forge",
  ];
  for (const name of UNTIED_SKILLS) {
    const s = upsertCareerNode({ kind: "skill", name }, at);
    addCareerEvidence({ nodeId: s.id }, { sourceKind: "document", source: `${paper.link}#line=6`, passage: lines[5]! }, at);
  }

  upsertCareerNode({ kind: "skill", name: "Riveting" }, at);
  const waitingTie = TieSchema.parse({ do: "tie", kind: "skill", name: "Riveting", to: { kind: "role", name: "Lead developer", employer: "Larkspur Maps", from: "2016-01" } });
  db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, '[]', ?, '2026-07-01T10:00:00.000Z')")
    .run(`${paper.link}#line=2`, JSON.stringify(waitingTie), lines[1]!, `${paper.link}#line=2 ${tieKey(waitingTie)}`);
  db.close();
}

// "job-cards": rich made-up career cards for rt-18 E2E (full, one source, disputed, which stay, giver,
// No employer named, and a 4th/5th card outside the first three for deep-link testing).
if (scenario === "job-cards") {
  createTwin(twinDbPath(home), "own").close();
  const p1Lines = [
    "Gullwing Ferries — Systems developer (2009-04 to 2012-08): built Harbour timetable on Ledgerline for North Bay Council.",
    "Gullwing Ferries — Night dispatch lead (2011 to 2012): ran overnight berth scheduling.",
    "Gullwing Ferries — Cut boarding wait in half during winter sailings.",
    "Moorhen Press — Typesetter (2013 to 2015) and returned as Typesetter (2018 to 2021). Used Inkpress and ran Evening ledger.",
    "Harbour Guild — Harbour Safety Level 2 certificate covering Deck signalling and Tide reading.",
    "Larkspur Maps — Cartographer (2016 to 2018) using Orderbase.",
    "Open harbour almanac — coastal chart handbook.",
  ];
  const p2Lines = [
    "Gullwing Ferries — Systems developer (2009-04 to 2012-08): maintained Harbour timetable on Ledgerline for North Bay Council.",
    "Gullwing Ferries — Night dispatch lead (2012 to 2013): coordinated harbour radio.",
    "Moorhen Press — Evening ledger printing run and Inkpress maintenance.",
    "Harbour Guild — Harbour Safety Level 2 certificate (Deck signalling, Tide reading).",
  ];
  const p3Lines = [
    "Reference from Gullwing Ferries: Systems developer from 2009-04 to 2012-08, built Harbour timetable with Ledgerline.",
  ];
  const p1 = addDocument(home, { name: "harbour-cv.txt", text: p1Lines.join("\n") });
  const p2 = addDocument(home, { name: "harbour-notes.txt", text: p2Lines.join("\n") });
  const p3 = addDocument(home, { name: "harbour-ref.txt", text: p3Lines.join("\n") });

  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" };

  // Moorhen Press has two confirmed stays of Typesetter so an undated Inkpress tie asks which_stay.
  const moorhen = upsertCareerNode({ kind: "employer", name: "Moorhen Press", confirmationState: "owner_confirmed" }, at);
  const stay1 = upsertCareerNode({ kind: "role", name: "Typesetter", identityKey: "moorhen-stay-1", validFrom: "2013", validTo: "2015", confirmationState: "owner_confirmed" }, at);
  const stay2 = upsertCareerNode({ kind: "role", name: "Typesetter", identityKey: "moorhen-stay-2", validFrom: "2018", validTo: "2021", confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: stay1.id, toId: moorhen.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: stay2.id, toId: moorhen.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  addCareerEvidence({ nodeId: stay1.id }, { sourceKind: "document", source: `${p1.link}#line=4`, passage: "Typesetter (2013 to 2015)" }, at);
  addCareerEvidence({ nodeId: stay2.id }, { sourceKind: "document", source: `${p1.link}#line=4`, passage: "Typesetter (2018 to 2021)" }, at);
  db.close();

  // Card 1: Gullwing Ferries (3 sources -> stands #1): full + one source + disputed dates + tie.
  for (const [doc, line, passage] of [
    [p1, 1, p1Lines[0]!],
    [p2, 1, p2Lines[0]!],
    [p3, 1, p3Lines[0]!],
  ] as const) {
    suggest(home, { source: `${doc.link}#line=${line}`, change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08" }, passage, place: `line ${line}` });
    suggest(home, { source: `${doc.link}#line=${line}`, change: { do: "fact", kind: "project", name: "Harbour timetable", employer: "Gullwing Ferries", from: "2010", to: "2011" }, passage, place: `line ${line}` });
  }
  for (const [doc, passage] of [[p1, p1Lines[0]!], [p2, p2Lines[0]!]] as const) {
    suggest(home, { source: `${doc.link}#line=1`, change: { do: "fact", kind: "client", name: "North Bay Council", employer: "Gullwing Ferries" }, passage, place: "line 1" });
  }
  // One source only -> ticked by default (D64), says "one source so far".
  suggest(home, { source: `${p1.link}#line=3`, change: { do: "fact", kind: "outcome", name: "Cut boarding wait in half", employer: "Gullwing Ferries" }, passage: p1Lines[2]!, place: "line 3" });
  // Disputed dates -> no tick, inline dates question.
  suggest(home, { source: `${p1.link}#line=2`, change: { do: "fact", kind: "role", name: "Night dispatch lead", employer: "Gullwing Ferries", from: "2011", to: "2012" }, passage: p1Lines[1]!, place: "line 2" });
  suggest(home, { source: `${p2.link}#line=2`, change: { do: "fact", kind: "role", name: "Night dispatch lead", employer: "Gullwing Ferries", from: "2012", to: "2013" }, passage: p2Lines[1]!, place: "line 2" });

  // Card 2: Moorhen Press (2 sources -> stands #2): project + which_stay tie.
  suggest(home, { source: `${p1.link}#line=4`, change: { do: "fact", kind: "project", name: "Evening ledger", employer: "Moorhen Press", from: "2019", to: "2020" }, passage: p1Lines[3]!, place: "line 4" });
  suggest(home, { source: `${p2.link}#line=3`, change: { do: "fact", kind: "project", name: "Evening ledger", employer: "Moorhen Press", from: "2019", to: "2020" }, passage: p2Lines[2]!, place: "line 3" });

  // Card 3: Harbour Guild (2 sources -> giver card, stands #3).
  suggest(home, { source: `${p1.link}#line=5`, change: { do: "fact", kind: "certification", name: "Harbour Safety Level 2", issuer: "Harbour Guild", from: "2015", skills: ["Deck signalling", "Tide reading"] }, passage: p1Lines[4]!, place: "line 5" });
  suggest(home, { source: `${p2.link}#line=4`, change: { do: "fact", kind: "certification", name: "Harbour Safety Level 2", issuer: "Harbour Guild", from: "2015", skills: ["Deck signalling", "Tide reading"] }, passage: p2Lines[3]!, place: "line 4" });

  // Card 4: Larkspur Maps (1 source -> outside the first 3, for #/waiting?card=s<id>).
  suggest(home, { source: `${p1.link}#line=6`, change: { do: "fact", kind: "role", name: "Cartographer", employer: "Larkspur Maps", from: "2016", to: "2018" }, passage: p1Lines[5]!, place: "line 6" });

  // Card 5: No employer named (1 source -> of: "none").
  suggest(home, { source: `${p1.link}#line=7`, change: { do: "fact", kind: "project", name: "Open harbour almanac", from: "2022", to: "2023" }, passage: p1Lines[6]!, place: "line 7" });

  const dbTies = new DatabaseSync(twinDbPath(home));
  const putTieAgain = (source: string, passage: string, tie: { kind: "skill"; name: string; to: { kind: "role"; name: string; employer: string; from?: string } }) => {
    const change = TieSchema.parse({ do: "tie", ...tie });
    dbTies.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, '[]', ?, '2026-07-01T10:00:00.000Z')")
      .run(source, JSON.stringify(change), passage, `${source} ${tieKey(change)}`);
  };
  putTieAgain(`${p1.link}#line=1`, p1Lines[0]!, { kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } });
  putTieAgain(`${p2.link}#line=1`, p2Lines[0]!, { kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } });
  putTieAgain(`${p1.link}#line=4`, p1Lines[3]!, { kind: "skill", name: "Inkpress", to: { kind: "role", name: "Typesetter", employer: "Moorhen Press" } });
  putTieAgain(`${p2.link}#line=3`, p2Lines[2]!, { kind: "skill", name: "Inkpress", to: { kind: "role", name: "Typesetter", employer: "Moorhen Press" } });
  dbTies.close();
}

// "which-certificate": a paper that could be one of three certificates on file, two of which look the same.
if (scenario === "which-certificate") {
  createTwin(twinDbPath(home), "own").close();
  for (const extra of [{ credentialId: "HW-12", from: "2019", to: "2021" }, {}, {}]) addOwnFact(home, { do: "fact", kind: "certification", name: "Harbour Watch", issuer: "Tidewell Institute", ...extra }, { another: true });
  const words = "Harbour Watch, a certificate of the Tidewell Institute", paper = addDocument(home, { name: "watch.txt", text: words });
  suggest(home, { source: `${paper.link}#line=1`, change: { do: "fact", kind: "certification", name: "Harbour Watch", issuer: "Tidewell Institute" }, passage: words, place: "line 1" });
}

// "job-cards-130": one employer card with 130 tickable lines (80 projects + 50 ties) for >100 batching E2E.
if (scenario === "job-cards-130") {
  createTwin(twinDbPath(home), "own").close();
  const p1 = addDocument(home, { name: "workshop-log-a.txt", text: "Bramblewick Cycles workshop projects and tools." });
  const p2 = addDocument(home, { name: "workshop-log-b.txt", text: "Bramblewick Cycles build book and tool list." });
  const db = new DatabaseSync(twinDbPath(home));
  // Employer already confirmed so the card has exactly 130 waiting lines (80 projects + 50 ties).
  upsertCareerNode({ kind: "employer", name: "Bramblewick Cycles", confirmationState: "owner_confirmed" }, { db, now: "2026-06-01T09:00:00.000Z" });
  const insert = db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, '[]', ?, '2026-07-01T10:00:00.000Z')");
  for (let i = 1; i <= 80; i++) {
    const name = `Frame batch ${String(i).padStart(2, "0")}`;
    const change = JSON.stringify({ do: "fact", kind: "project", name, employer: "Bramblewick Cycles", from: "2020", to: "2021" });
    insert.run(`${p1.link}#line=1`, change, `${name} in log A.`, `b130-a-p-${i}`);
    insert.run(`${p2.link}#line=1`, change, `${name} in log B.`, `b130-b-p-${i}`);
  }
  for (let i = 1; i <= 50; i++) {
    const change = TieSchema.parse({
      do: "tie",
      kind: "skill",
      name: `Shop tool ${String(i).padStart(2, "0")}`,
      to: { kind: "project", name: "Frame batch 01", employer: "Bramblewick Cycles" },
    });
    const text = JSON.stringify(change);
    insert.run(`${p1.link}#line=1`, text, `Used Shop tool ${i} on Frame batch 01.`, `b130-a-t-${i}`);
    insert.run(`${p2.link}#line=1`, text, `Shop tool ${i} listed for Frame batch 01.`, `b130-b-t-${i}`);
  }
  db.close();
}

// "auto-*": made-up twins for the automatic acceptance log and undo in Waiting (rt-28a).
if (scenario === "auto-none") {
  createTwin(twinDbPath(home), "own").close();
}

if (scenario === "auto-few" || scenario === "auto-mirror") {
  createTwin(twinDbPath(home), "own").close();
  const d1 = addDocument(home, {
    name: "cv-2026.pdf",
    text: [
      "Curriculum Vitae — Rowan Halstead, wooden craft specialist and marine joiner.",
      "Kestrel Boats",
      "Lead boatbuilder at Kestrel Boats 2020-2023, overseeing cedar strip hulls and timber shop schedules.",
      "Spar lamination project at Kestrel Boats 2021-2022, building hollow Sitka spruce masts.",
      "Tidewater Yard",
      "Hull carpenter at Tidewater Yard 2017-2020, fairing clinker tenders and fitting oak ribs.",
      "Never used Steam bending in the shop.",
    ].join("\n"),
  });
  const d2 = addDocument(home, {
    name: "workshop-diary.txt",
    text: [
      "Personal logbook of commissions, refits, and yard notes across coastal slipways.",
      "Company record: Kestrel Boats (harbour basin slip 4).",
      "Position held: Lead boatbuilder (2020 to 2023) with Kestrel Boats.",
      "Commission completed: Spar lamination (2021 to 2022) for Kestrel Boats.",
      "Earlier yard: Tidewater Yard near the estuary lock.",
      "Position held: Hull carpenter (2017 to 2020) with Tidewater Yard.",
      "Steam bending used on oak ribs.",
    ].join("\n"),
  });
  suggest(home, { source: `${d1.link}#line=2`, change: { do: "fact", kind: "employer", name: "Kestrel Boats" }, passage: "Kestrel Boats", place: "line 2" });
  suggest(home, { source: `${d2.link}#line=2`, change: { do: "fact", kind: "employer", name: "Kestrel Boats" }, passage: "Company record: Kestrel Boats (harbour basin slip 4).", place: "line 2" });
  suggest(home, { source: `${d1.link}#line=3`, change: { do: "fact", kind: "role", name: "Lead boatbuilder", employer: "Kestrel Boats", from: "2020", to: "2023" }, passage: "Lead boatbuilder at Kestrel Boats 2020-2023, overseeing cedar strip hulls and timber shop schedules.", place: "line 3" });
  suggest(home, { source: `${d2.link}#line=3`, change: { do: "fact", kind: "role", name: "Lead boatbuilder", employer: "Kestrel Boats", from: "2020", to: "2023" }, passage: "Position held: Lead boatbuilder (2020 to 2023) with Kestrel Boats.", place: "line 3" });
  suggest(home, { source: `${d1.link}#line=4`, change: { do: "fact", kind: "project", name: "Spar lamination", employer: "Kestrel Boats", from: "2021", to: "2022" }, passage: "Spar lamination project at Kestrel Boats 2021-2022, building hollow Sitka spruce masts.", place: "line 4" });
  suggest(home, { source: `${d2.link}#line=4`, change: { do: "fact", kind: "project", name: "Spar lamination", employer: "Kestrel Boats", from: "2021", to: "2022" }, passage: "Commission completed: Spar lamination (2021 to 2022) for Kestrel Boats.", place: "line 4" });
  suggest(home, { source: `${d1.link}#line=5`, change: { do: "fact", kind: "employer", name: "Tidewater Yard" }, passage: "Tidewater Yard", place: "line 5" });
  suggest(home, { source: `${d2.link}#line=5`, change: { do: "fact", kind: "employer", name: "Tidewater Yard" }, passage: "Earlier yard: Tidewater Yard near the estuary lock.", place: "line 5" });
  suggest(home, { source: `${d1.link}#line=6`, change: { do: "fact", kind: "role", name: "Hull carpenter", employer: "Tidewater Yard", from: "2017", to: "2020" }, passage: "Hull carpenter at Tidewater Yard 2017-2020, fairing clinker tenders and fitting oak ribs.", place: "line 6" });
  suggest(home, { source: `${d2.link}#line=6`, change: { do: "fact", kind: "role", name: "Hull carpenter", employer: "Tidewater Yard", from: "2017", to: "2020" }, passage: "Position held: Hull carpenter (2017 to 2020) with Tidewater Yard.", place: "line 6" });
  await runAuto(home, { level: "careful", open: true });
  // Confirm one line so undoing Kestrel Boats shows the kept-yes receipt.
  const db = new DatabaseSync(twinDbPath(home));
  const lead = db.prepare("SELECT id FROM career_nodes WHERE kind = 'role' AND name = 'Lead boatbuilder'").get() as { id: number } | undefined;
  if (lead) sayYes(db, lead.id);
  db.close();
  // Add one disputed skill waiting in "For you" (one paper affirms it, another denies it).
  suggest(home, { source: `${d2.link}#line=7`, change: { do: "fact", kind: "skill", name: "Steam bending" }, passage: "Steam bending used on oak ribs.", place: "line 7" });
  suggest(home, { source: `${d1.link}#line=7`, change: { do: "evidence", kind: "skill", name: "Steam bending", stance: "denies" }, passage: "Never used Steam bending in the shop.", place: "line 7" });
  if (scenario === "auto-mirror") {
    const mdb = new DatabaseSync(twinDbPath(home));
    setMeta(mdb, "mode", "mirror");
    mdb.close();
  }
}

if (scenario === "auto-full") {
  createTwin(twinDbPath(home), "own").close();
  // Pass 1: Gullwing Ferries with 54 projects + 1 role (tests 50-line pagination), plus a held undone line.
  const linesA: string[] = [
    "Engineering Resume — maritime fleet maintenance dossier.",
    "Gullwing Ferries",
    "Senior marine engineer at Gullwing Ferries 2019-2024.",
  ];
  const linesB: string[] = [
    "Annual shipyard inspection ledger and drydock certificates for coastal passenger vessels.",
    "Employer listed: Gullwing Ferries Ltd.",
    "Title confirmed: Senior marine engineer (2019 to 2024) at Gullwing Ferries.",
  ];
  for (let i = 1; i <= 54; i++) {
    const pname = `Vessel refit ${String(i).padStart(2, "0")}`;
    linesA.push(`${pname} at Gullwing Ferries — propeller shaft alignment batch ${i}.`);
    linesB.push(`Drydock signoff #${i + 300}: ${pname} completed for Gullwing Ferries fleet.`);
  }
  const docA = addDocument(home, { name: "gullwing-cv.pdf", text: linesA.join("\n") });
  const docB = addDocument(home, { name: "gullwing-ledger.txt", text: linesB.join("\n") });
  const heldDoc = addDocument(home, { name: "held-bench-note.txt", text: "Bench notes from autumn rigging season.\nSecretClinicSkill practised during sea trials." });
  const heldDoc2 = addDocument(home, { name: "held-bench-letter.txt", text: "Harbour master summary from winter mooring review.\nNoted SecretClinicSkill during hull refit." });

  suggest(home, { source: `${docA.link}#line=2`, change: { do: "fact", kind: "employer", name: "Gullwing Ferries" }, passage: "Gullwing Ferries", place: "line 2" });
  suggest(home, { source: `${docB.link}#line=2`, change: { do: "fact", kind: "employer", name: "Gullwing Ferries" }, passage: "Employer listed: Gullwing Ferries Ltd.", place: "line 2" });
  suggest(home, { source: `${docA.link}#line=3`, change: { do: "fact", kind: "role", name: "Senior marine engineer", employer: "Gullwing Ferries", from: "2019", to: "2024" }, passage: "Senior marine engineer at Gullwing Ferries 2019-2024.", place: "line 3" });
  suggest(home, { source: `${docB.link}#line=3`, change: { do: "fact", kind: "role", name: "Senior marine engineer", employer: "Gullwing Ferries", from: "2019", to: "2024" }, passage: "Title confirmed: Senior marine engineer (2019 to 2024) at Gullwing Ferries.", place: "line 3" });
  for (let i = 1; i <= 54; i++) {
    const pname = `Vessel refit ${String(i).padStart(2, "0")}`;
    suggest(home, { source: `${docA.link}#line=${i + 3}`, change: { do: "fact", kind: "project", name: pname, employer: "Gullwing Ferries" }, passage: `${pname} at Gullwing Ferries — propeller shaft alignment batch ${i}.`, place: `line ${i + 3}` });
    suggest(home, { source: `${docB.link}#line=${i + 3}`, change: { do: "fact", kind: "project", name: pname, employer: "Gullwing Ferries" }, passage: `Drydock signoff #${i + 300}: ${pname} completed for Gullwing Ferries fleet.`, place: `line ${i + 3}` });
  }
  suggest(home, { source: `${heldDoc.link}#line=2`, change: { do: "fact", kind: "skill", name: "SecretClinicSkill" }, passage: "SecretClinicSkill practised during sea trials.", place: "line 2" });
  suggest(home, { source: `${heldDoc2.link}#line=2`, change: { do: "fact", kind: "skill", name: "SecretClinicSkill" }, passage: "Noted SecretClinicSkill during hull refit.", place: "line 2" });
  await runAuto(home, { level: "careful", open: true });

  // Undo SecretClinicSkill and hold both its papers so it appears as an undone held line without leaking its name.
  const dbFull = new DatabaseSync(twinDbPath(home));
  const secretAccept = dbFull
    .prepare("SELECT a.id FROM auto_accepts a JOIN career_nodes n ON a.target = ('sosia:fact/' || n.id) WHERE n.name = 'SecretClinicSkill'")
    .get() as { id: number } | undefined;
  dbFull.close();
  if (secretAccept) await undoAuto(home, { line: secretAccept.id });
  holdPaper(home, heldDoc.link);
  holdPaper(home, heldDoc2.link);

  // Pass 2: Bramblewick Cycles with 3 lines + one disputed line left for owner.
  const docC = addDocument(home, {
    name: "bramble-resume.pdf",
    text: [
      "Resume summary of bespoke steel bicycle building.",
      "Bramblewick Cycles",
      "Frame builder at Bramblewick Cycles 2015-2019.",
      "Tandem jig project at Bramblewick Cycles.",
      "Never used Carbon weave.",
    ].join("\n"),
  });
  const docD = addDocument(home, {
    name: "bramble-portfolio.txt",
    text: [
      "Trade exhibition booklet and workshop inventory for Midlands cycle makers.",
      "Workshop: Bramblewick Cycles, Coventry lane.",
      "Craftsman role: Frame builder (2015 to 2019) at Bramblewick Cycles.",
      "Custom fixture: Tandem jig built for Bramblewick Cycles.",
    ].join("\n"),
  });
  suggest(home, { source: `${docC.link}#line=2`, change: { do: "fact", kind: "employer", name: "Bramblewick Cycles" }, passage: "Bramblewick Cycles", place: "line 2" });
  suggest(home, { source: `${docD.link}#line=2`, change: { do: "fact", kind: "employer", name: "Bramblewick Cycles" }, passage: "Workshop: Bramblewick Cycles, Coventry lane.", place: "line 2" });
  suggest(home, { source: `${docC.link}#line=3`, change: { do: "fact", kind: "role", name: "Frame builder", employer: "Bramblewick Cycles", from: "2015", to: "2019" }, passage: "Frame builder at Bramblewick Cycles 2015-2019.", place: "line 3" });
  suggest(home, { source: `${docD.link}#line=3`, change: { do: "fact", kind: "role", name: "Frame builder", employer: "Bramblewick Cycles", from: "2015", to: "2019" }, passage: "Craftsman role: Frame builder (2015 to 2019) at Bramblewick Cycles.", place: "line 3" });
  suggest(home, { source: `${docC.link}#line=4`, change: { do: "fact", kind: "project", name: "Tandem jig", employer: "Bramblewick Cycles" }, passage: "Tandem jig project at Bramblewick Cycles.", place: "line 4" });
  suggest(home, { source: `${docD.link}#line=4`, change: { do: "fact", kind: "project", name: "Tandem jig", employer: "Bramblewick Cycles" }, passage: "Custom fixture: Tandem jig built for Bramblewick Cycles.", place: "line 4" });
  await runAuto(home, { level: "careful", open: true });
  const dbDisp = new DatabaseSync(twinDbPath(home));
  const cw = upsertCareerNode({ kind: "skill", name: "Carbon weave", summary: null }, { db: dbDisp });
  addCareerEvidence({ nodeId: cw.id }, { sourceKind: "document", source: "shop-notes.txt", passage: "Used Carbon weave on forks." }, { db: dbDisp });
  dbDisp.close();
  suggest(home, { source: `${docC.link}#line=5`, change: { do: "evidence", kind: "skill", name: "Carbon weave", stance: "denies" }, passage: "Never used Carbon weave.", place: "line 5" });
}

if (scenario === "auto-many") {
  createTwin(twinDbPath(home), "own").close();
  // 7 passes with 2 lines each (14 lines total) and turned off afterwards so offSince + Earlier passes both show.
  for (let p = 1; p <= 7; p++) {
    const firm = `Harbour Works ${p}`;
    const role = `Skipper ${p}`;
    const d1 = addDocument(home, {
      name: `harbour-${p}-cv.pdf`,
      text: `Maritime CV chapter ${p} detailing coastal voyages.\n${firm}\n${role} at ${firm} ${2010 + p}-${2011 + p}.`,
    });
    const d2 = addDocument(home, {
      name: `harbour-${p}-log.txt`,
      text: `Deck officer logbook entry #${p * 17} signed by port captain.\nEmployer: ${firm} dockyard.\nRank: ${role} (${2010 + p} to ${2011 + p}) for ${firm}.`,
    });
    suggest(home, { source: `${d1.link}#line=2`, change: { do: "fact", kind: "employer", name: firm }, passage: firm, place: "line 2" });
    suggest(home, { source: `${d2.link}#line=2`, change: { do: "fact", kind: "employer", name: firm }, passage: `Employer: ${firm} dockyard.`, place: "line 2" });
    suggest(home, { source: `${d1.link}#line=3`, change: { do: "fact", kind: "role", name: role, employer: firm, from: String(2010 + p), to: String(2011 + p) }, passage: `${role} at ${firm} ${2010 + p}-${2011 + p}.`, place: "line 3" });
    suggest(home, { source: `${d2.link}#line=3`, change: { do: "fact", kind: "role", name: role, employer: firm, from: String(2010 + p), to: String(2011 + p) }, passage: `Rank: ${role} (${2010 + p} to ${2011 + p}) for ${firm}.`, place: "line 3" });
    await runAuto(home, { level: "careful", open: true });
  }
  setAuto(home, { enabled: false }, { open: true });
}

if (scenario === "auto-switch") {
  createTwin(twinDbPath(home), "own").close();
  const d1 = addDocument(home, {
    name: "harbour-cv.pdf",
    text: [
      "Curriculum Vitae — Rowan Halstead, marine joiner.",
      "Lead boatbuilder at Kestrel Boats from 2020 to 2023.",
      "Spar lamination project at Kestrel Boats from 2021 to 2022.",
      "Hull carpenter at Tidewater Yard from 2017 to 2020.",
      "Marine joinery across wooden coastal vessels.",
      "Junior shipwright at North Pier Works from 2015 to 2017.",
      "Apprentice joiner at Old Quay Mill from 2013 to 2015.",
    ].join("\n"),
  });
  const d2 = addDocument(home, {
    name: "slipway-log.txt",
    text: [
      "Workshop reference letters and drydock commission register.",
      "Role confirmed: Lead boatbuilder at Kestrel Boats (2020-2023).",
      "Project record: Spar lamination at Kestrel Boats (2021-2022).",
      "Earlier yard role: Hull carpenter at Tidewater Yard (2017-2020).",
      "Craft skill: Marine joinery verified during refits.",
    ].join("\n"),
  });
  const h1 = addDocument(home, { name: "held-private-1.txt", text: "Private note mentioning SecretHarbourNote at Secret Dock." });
  const h2 = addDocument(home, { name: "held-private-2.txt", text: "Second private note repeating SecretHarbourNote at Secret Dock." });

  // 4 careful-eligible lines (2 sources agree).
  suggest(home, { source: `${d1.link}#line=2`, change: { do: "fact", kind: "role", name: "Lead boatbuilder", employer: "Kestrel Boats", from: "2020", to: "2023" }, passage: "Lead boatbuilder at Kestrel Boats from 2020 to 2023.", place: "line 2" });
  suggest(home, { source: `${d2.link}#line=2`, change: { do: "fact", kind: "role", name: "Lead boatbuilder", employer: "Kestrel Boats", from: "2020", to: "2023" }, passage: "Role confirmed: Lead boatbuilder at Kestrel Boats (2020-2023).", place: "line 2" });
  suggest(home, { source: `${d1.link}#line=3`, change: { do: "fact", kind: "project", name: "Spar lamination", employer: "Kestrel Boats", from: "2021", to: "2022" }, passage: "Spar lamination project at Kestrel Boats from 2021 to 2022.", place: "line 3" });
  suggest(home, { source: `${d2.link}#line=3`, change: { do: "fact", kind: "project", name: "Spar lamination", employer: "Kestrel Boats", from: "2021", to: "2022" }, passage: "Project record: Spar lamination at Kestrel Boats (2021-2022).", place: "line 3" });
  suggest(home, { source: `${d1.link}#line=4`, change: { do: "fact", kind: "role", name: "Hull carpenter", employer: "Tidewater Yard", from: "2017", to: "2020" }, passage: "Hull carpenter at Tidewater Yard from 2017 to 2020.", place: "line 4" });
  suggest(home, { source: `${d2.link}#line=4`, change: { do: "fact", kind: "role", name: "Hull carpenter", employer: "Tidewater Yard", from: "2017", to: "2020" }, passage: "Earlier yard role: Hull carpenter at Tidewater Yard (2017-2020).", place: "line 4" });
  suggest(home, { source: `${d1.link}#line=5`, change: { do: "fact", kind: "skill", name: "Marine joinery" }, passage: "Marine joinery across wooden coastal vessels.", place: "line 5" });
  suggest(home, { source: `${d2.link}#line=5`, change: { do: "fact", kind: "skill", name: "Marine joinery" }, passage: "Craft skill: Marine joinery verified during refits.", place: "line 5" });

  // 2 wide-only lines (1 source, naming employer, role, and years).
  suggest(home, { source: `${d1.link}#line=6`, change: { do: "fact", kind: "role", name: "Junior shipwright", employer: "North Pier Works", from: "2015", to: "2017" }, passage: "Junior shipwright at North Pier Works from 2015 to 2017.", place: "line 6" });
  suggest(home, { source: `${d1.link}#line=7`, change: { do: "fact", kind: "role", name: "Apprentice joiner", employer: "Old Quay Mill", from: "2013", to: "2015" }, passage: "Apprentice joiner at Old Quay Mill from 2013 to 2015.", place: "line 7" });

  // 1 held multi-source line that must NEVER show in examples or counts.
  suggest(home, { source: `${h1.link}#line=1`, change: { do: "fact", kind: "role", name: "SecretHarbourNote", employer: "Secret Dock", from: "2022", to: "2024" }, passage: "Private note mentioning SecretHarbourNote at Secret Dock.", place: "line 1" });
  suggest(home, { source: `${h2.link}#line=1`, change: { do: "fact", kind: "role", name: "SecretHarbourNote", employer: "Secret Dock", from: "2022", to: "2024" }, passage: "Second private note repeating SecretHarbourNote at Secret Dock.", place: "line 1" });
  holdPaper(home, h1.id);
  holdPaper(home, h2.id);
}

// Judging (rt-86): seven lines of five kinds. The owner changed the year of Print orders after the pass.
if (scenario === "auto-judge" || scenario === "auto-judge-copy" || scenario === "auto-judge-more") {
  createTwin(twinDbPath(home), "own").close();
  type Said = Parameters<typeof suggest>[1]["change"];
  const lines: Array<[Said, string, string]> = [
    [{ do: "fact", kind: "employer", name: "Bramblewick Cycles" }, "Workshop: Bramblewick Cycles.", "Bramblewick Cycles, Mill Lane."],
    [{ do: "fact", kind: "employer", name: "Hollowbrook Millwork" }, "Then: Hollowbrook Millwork.", "Hollowbrook Millwork, the old saw mill."],
    [{ do: "fact", kind: "role", name: "Frame builder", employer: "Bramblewick Cycles", from: "2018", to: "2021" }, "Frame builder at Bramblewick Cycles, 2018 to 2021.", "Built frames as Frame builder for Bramblewick Cycles (2018 to 2021)."],
    [{ do: "fact", kind: "project", name: "Print orders", employer: "Hollowbrook Millwork", from: "2022", to: "2024" }, "Print orders for Hollowbrook Millwork, 2022 to 2024.", "Hollowbrook Millwork: Print orders cut the wait from four days to two (2022 to 2024)."],
    [{ do: "fact", kind: "skill", name: "Brazing" }, "Brazing of lugs and forks.", "A steady hand at Brazing."],
    [{ do: "tie", kind: "skill", name: "Brazing", to: { kind: "role", name: "Frame builder", employer: "Bramblewick Cycles" } } as Said, "Brazing as Frame builder at Bramblewick Cycles.", "As Frame builder at Bramblewick Cycles: Brazing every day."],
    [{ do: "fact", kind: "certification", name: "Brazing level 2", issuer: "Guild of Small Forges" }, "Brazing level 2, Guild of Small Forges.", "Guild of Small Forges awards Brazing level 2."],
  ];
  for (const [file, which] of [["cv-2024.pdf", 1], ["letter-from-the-workshop-2025.txt", 2]] as const) {
    const doc = addDocument(home, { name: file, text: [`Papers of Rowan Halstead, ${file}.`, ...lines.map((line) => line[which])].join("\n") });
    lines.forEach((line, i) => suggest(home, { source: `${doc.link}#line=${i + 2}`, change: line[0], passage: line[which], place: `line ${i + 2}` }));
  }
  await runAuto(home, { level: "careful", open: true });
  const jdb = new DatabaseSync(twinDbPath(home));
  const orders = jdb.prepare("SELECT id FROM career_nodes WHERE name = 'Print orders'").get() as { id: number };
  if (scenario === "auto-judge-copy") setMeta(jdb, "mode", "mirror");
  jdb.close();
  if (scenario === "auto-judge") sayOfFact(home, orders.id, { since: "2021" });
  if (scenario === "auto-judge-more") {
    // Two passes at wide: one of 20 lines that are judged, and poorly, and one of 24 that are open.
    setAuto(home, { level: "wide" }, { open: true });
    const skills = async (names: readonly string[], tag: string): Promise<void> => {
      for (const which of ["ledger", "letters"]) {
        const doc = addDocument(home, { name: `${which}-${tag}.txt`, text: names.map((name) => `${which}: ${name}.`).join("\n") });
        names.forEach((name, i) => suggest(home, { source: `${doc.link}#line=${i + 1}`, change: { do: "fact", kind: "skill", name }, passage: `${which}: ${name}.`, place: `line ${i + 1}` }));
      }
      await runAuto(home, { level: "wide", open: true });
    };
    await skills(FORTY.slice(0, 20), "one");
    const judge = new DatabaseSync(twinDbPath(home));
    const first = judge.prepare("SELECT id FROM auto_accepts WHERE pass_id = 2 ORDER BY id").all() as Array<{ id: number }>;
    judge.close();
    for (const [i, { id }] of first.entries()) await rateAuto(home, { id, rating: i < 15 ? "right" : "wrong" }, { open: true });
    await skills(FORTY.slice(20, 44), "two");
    // A third paper on the job that waits for the owner's own yes. Off, so that no pass takes it in when the window opens.
    setAuto(home, { enabled: false }, { open: true });
    const third = "Frame builder at Bramblewick Cycles: built every tandem frame.";
    const { link } = addDocument(home, { name: "tandem-notes.txt", text: third });
    suggest(home, { source: link, change: { do: "fact", kind: "role", name: "Frame builder", employer: "Bramblewick Cycles", summary: "Built every tandem frame." }, passage: third });
  }
}

if (scenario === "auto-notice") {
  createTwin(twinDbPath(home), "own").close();
  const d1 = addDocument(home, {
    name: "cv-2026.pdf",
    text: [
      "Curriculum Vitae — Rowan Halstead, wooden craft specialist.",
      "Kestrel Boats",
      "Lead boatbuilder at Kestrel Boats 2020-2023.",
      "Spar lamination project at Kestrel Boats 2021-2022.",
      "Tidewater Yard",
      "Hull carpenter at Tidewater Yard 2017-2020.",
      "Marine joinery in coastal boatyards.",
    ].join("\n"),
  });
  const d2 = addDocument(home, {
    name: "workshop-diary.txt",
    text: [
      "Personal logbook of refits and yard notes.",
      "Company record: Kestrel Boats.",
      "Position held: Lead boatbuilder (2020 to 2023) with Kestrel Boats.",
      "Commission completed: Spar lamination (2021 to 2022) for Kestrel Boats.",
      "Earlier yard: Tidewater Yard.",
      "Position held: Hull carpenter (2017 to 2020) with Tidewater Yard.",
      "Verified craft: Marine joinery.",
    ].join("\n"),
  });
  suggest(home, { source: `${d1.link}#line=2`, change: { do: "fact", kind: "employer", name: "Kestrel Boats" }, passage: "Kestrel Boats", place: "line 2" });
  suggest(home, { source: `${d2.link}#line=2`, change: { do: "fact", kind: "employer", name: "Kestrel Boats" }, passage: "Company record: Kestrel Boats.", place: "line 2" });
  suggest(home, { source: `${d1.link}#line=3`, change: { do: "fact", kind: "role", name: "Lead boatbuilder", employer: "Kestrel Boats", from: "2020", to: "2023" }, passage: "Lead boatbuilder at Kestrel Boats 2020-2023.", place: "line 3" });
  suggest(home, { source: `${d2.link}#line=3`, change: { do: "fact", kind: "role", name: "Lead boatbuilder", employer: "Kestrel Boats", from: "2020", to: "2023" }, passage: "Position held: Lead boatbuilder (2020 to 2023) with Kestrel Boats.", place: "line 3" });
  suggest(home, { source: `${d1.link}#line=4`, change: { do: "fact", kind: "project", name: "Spar lamination", employer: "Kestrel Boats", from: "2021", to: "2022" }, passage: "Spar lamination project at Kestrel Boats 2021-2022.", place: "line 4" });
  suggest(home, { source: `${d2.link}#line=4`, change: { do: "fact", kind: "project", name: "Spar lamination", employer: "Kestrel Boats", from: "2021", to: "2022" }, passage: "Commission completed: Spar lamination (2021 to 2022) for Kestrel Boats.", place: "line 4" });
  suggest(home, { source: `${d1.link}#line=5`, change: { do: "fact", kind: "employer", name: "Tidewater Yard" }, passage: "Tidewater Yard", place: "line 5" });
  suggest(home, { source: `${d2.link}#line=5`, change: { do: "fact", kind: "employer", name: "Tidewater Yard" }, passage: "Earlier yard: Tidewater Yard.", place: "line 5" });
  suggest(home, { source: `${d1.link}#line=6`, change: { do: "fact", kind: "role", name: "Hull carpenter", employer: "Tidewater Yard", from: "2017", to: "2020" }, passage: "Hull carpenter at Tidewater Yard 2017-2020.", place: "line 6" });
  suggest(home, { source: `${d2.link}#line=6`, change: { do: "fact", kind: "role", name: "Hull carpenter", employer: "Tidewater Yard", from: "2017", to: "2020" }, passage: "Position held: Hull carpenter (2017 to 2020) with Tidewater Yard.", place: "line 6" });
  suggest(home, { source: `${d1.link}#line=7`, change: { do: "fact", kind: "skill", name: "Marine joinery" }, passage: "Marine joinery in coastal boatyards.", place: "line 7" });
  suggest(home, { source: `${d2.link}#line=7`, change: { do: "fact", kind: "skill", name: "Marine joinery" }, passage: "Verified craft: Marine joinery.", place: "line 7" });
  await runAuto(home, { level: "careful", open: true });
  // Owner confirms Lead boatbuilder so Undo all from Home notice shows 1 stayed + why.
  const db = new DatabaseSync(twinDbPath(home));
  const lead = db.prepare("SELECT id FROM career_nodes WHERE kind = 'role' AND name = 'Lead boatbuilder'").get() as { id: number } | undefined;
  if (lead) sayYes(db, lead.id);
  db.close();
}

// "voice": the demo twin with twelve made-up cards about how its owner sounds. "voice-none": no cards.
if (scenario === "voice") {
  const voice = openVoice(home);
  addDeck(voice, Buffer.from(JSON.stringify(VOICE_DECK)));
  voice.close();
}

// "chat": the demo twin with a model chosen, and a scripted model instead of a real one. It picks
// what to say from the owner's last question and links only what the twin's own tools gave it.
const OUTSIDE = { picture: "https://shop.example/frame.png", link: "https://shop.example/frames" };
const scripted: Engine = {
  async *run({ said, tools, signal }) {
    if (scenario === "one-paper") {
      const fact = tools.find({ query: "employer" }).passages.find((one) => one.link.startsWith("sosia:fact/"));
      yield `They worked at Loomworks (${fact?.link ?? "sosia:none"}).`;
      return;
    }
    const question = said.filter((turn) => turn.by === "owner").at(-1)?.text ?? "";
    const link = tools.find({ query: "TypeScript" }).passages[0]?.link ?? "sosia:none";
    if (/wait/i.test(question)) {
      yield "Part of the answer. ";
      await new Promise<void>((resolve) => (signal.aborted ? resolve() : signal.addEventListener("abort", () => resolve(), { once: true })));
      return;
    }
    if (/shop/i.test(question)) {
      yield `They write TypeScript every day (${link}). `;
      yield `Here is a picture ![a made-up frame](${OUTSIDE.picture}) from [the shop](${OUTSIDE.link}).`;
      return;
    }
    yield `They write TypeScript every day (${link}). `;
    yield "They are faster than most builders.";
  },
};
if (scenario === "chat" || scenario === "one-paper") saveModel(home, { provider: "ollama", model: "made-up-large:8b" });

// Where the window looks for Ollama. Never the real one on 11434: a port that
// was just closed (nothing there), or for "models" a stand-in with made-up models.
const listen = (server: http.Server) =>
  new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));
let standIn: http.Server | undefined;
let ollamaPort: number;
if (scenario === "models") {
  standIn = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url === "/api/tags") {
      res.end(JSON.stringify({ models: [{ name: "made-up-small:1b" }, { name: "made-up-large:8b" }] }));
      return;
    }
    if (req.method === "POST" && req.url === "/v1/chat/completions") {
      req.resume();
      req.on("end", () =>
        res.end(
          JSON.stringify({
            id: "made-up",
            object: "chat.completion",
            created: 0,
            model: "made-up-large:8b",
            choices: [{ index: 0, message: { role: "assistant", content: "OK" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
        ),
      );
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });
  ollamaPort = await listen(standIn);
} else {
  const closed = http.createServer();
  ollamaPort = await listen(closed);
  await new Promise((resolve) => closed.close(resolve));
}

// For "journey", a stand-in reader that speaks OpenAI's format at an address of its own, never a real model.
// Asked to read the made-up notes, it suggests what READER_SUGGESTIONS says, word for word from the notes;
// asked anything else (the owner's "Try it"), it answers OK.
let reader: http.Server | undefined;
let readerAddress: string | undefined;
if (scenario === "journey") {
  reader = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.statusCode = 404;
      res.end("{}");
      return;
    }
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => (body += chunk));
    req.on("end", () => {
      const asked = JSON.stringify((JSON.parse(body) as { messages?: unknown }).messages ?? "");
      const reading = asked.includes("You read a document");
      const content = reading ? JSON.stringify({ suggestions: asked.includes(NOTES_NAME) ? READER_SUGGESTIONS : [] }) : "OK";
      res.end(
        JSON.stringify({
          id: "made-up",
          object: "chat.completion",
          created: 0,
          model: READER_MODEL,
          choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      );
    });
  });
  readerAddress = `http://127.0.0.1:${await listen(reader)}/v1`;
}

// For "release-b", a stand-in OpenAI server powered by fake.ts's fixed career answers, already configured as the twin's model.
if (scenario === "release-b") {
  const extractPrompt = (messages: unknown): string => {
    if (!Array.isArray(messages)) return "";
    return messages
      .map((m) => {
        const content = (m as { content?: unknown })?.content;
        if (typeof content === "string") return content;
        if (Array.isArray(content)) return content.map((part) => (typeof (part as { text?: unknown })?.text === "string" ? (part as { text: string }).text : "")).join("\n");
        return "";
      })
      .join("\n");
  };
  reader = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.statusCode = 404;
      res.end("{}");
      return;
    }
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => (body += chunk));
    req.on("end", () => {
      const prompt = extractPrompt((JSON.parse(body) as { messages?: unknown }).messages);
      const content = prompt.includes("You read a document") ? careerAnswer(prompt) : "OK";
      res.end(
        JSON.stringify({
          id: "made-up",
          object: "chat.completion",
          created: 0,
          model: "made-up-career-reader",
          choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      );
    });
  });
  readerAddress = `http://127.0.0.1:${await listen(reader)}/v1`;
  saveModel(home, { provider: "address", model: "made-up-career-reader", address: readerAddress });
}

// For "release-d", the full rich made-up career (100 papers, LinkedIn export, website folder, made-up notes)
// wired to a stand-in OpenAI server returning the fixed answers of src/demo-career.ts (D44, rt-75).
let expectedRead: number | undefined;
if (scenario === "release-d") {
  const richNow = "2026-07-01T10:00:00.000Z";
  const career = richCareer();
  makeDemo({ home, mode: "own", career: "rich" });
  addLinkedInLoose(
    home,
    {
      name: "marlo-quill-linkedin",
      files: career.linkedin.map(({ part, csv }) => ({ name: part, bytes: Buffer.from(csv, "utf8") })),
    },
    { now: richNow },
  );

  const siteDir = path.join(demoParent, "rich-site");
  for (const page of career.site) {
    const dest = path.join(siteDir, page.path);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, page.html, "utf8");
  }
  const siteReport = await loadFolders(home, { folders: [siteDir], now: richNow });
  const siteDb = new DatabaseSync(twinDbPath(home));
  try {
    const siteNames = new Set(career.site.map((p) => path.basename(p.path)));
    const rows = siteDb.prepare("SELECT id, name FROM documents").all() as Array<{ id: number; name: string }>;
    for (const row of rows) {
      if (siteNames.has(row.name)) markPublic(home, siteDb, `sosia:document/${row.id}`, "site");
    }
  } finally {
    siteDb.close();
  }

  const notesDir = path.join(demoParent, "rich-notes");
  fs.mkdirSync(notesDir, { recursive: true });
  fs.writeFileSync(
    path.join(notesDir, "harbour-timetable-note.md"),
    [
      "---",
      "title: Harbour timetable note",
      "date: 2011-05-12",
      "---",
      "# Gullwing Ferries",
      "",
      "Used: PostgreSQL at Gullwing Ferries",
      "",
    ].join("\n"),
    "utf8",
  );
  const listedNotes = listNotesFolder(home, notesDir);
  const notesOutcome = readTickedNotes(home, { folder: notesDir, notes: listedNotes.notes.map((n) => n.id) }, { now: richNow });

  expectedRead =
    RICH_CAREER_TABLE.papers -
    RICH_CAREER_TABLE.heldPapers -
    (RICH_CAREER_TABLE.resumeVersions - 1) +
    siteReport.counts.cameIn +
    notesOutcome.read.length;

  const extractPrompt = (messages: unknown): string => {
    if (!Array.isArray(messages)) return "";
    return messages
      .map((m) => {
        const content = (m as { content?: unknown })?.content;
        if (typeof content === "string") return content;
        if (Array.isArray(content)) return content.map((part) => (typeof (part as { text?: unknown })?.text === "string" ? (part as { text: string }).text : "")).join("\n");
        return "";
      })
      .join("\n");
  };
  const emptyAnswer = JSON.stringify({ suggestions: [], ties: [] });
  reader = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.statusCode = 404;
      res.end("{}");
      return;
    }
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => (body += chunk));
    req.on("end", () => {
      const prompt = extractPrompt((JSON.parse(body) as { messages?: unknown }).messages);
      if (
        prompt.includes(RICH_CAREER_NAMES.healthPaper) ||
        prompt.includes(RICH_CAREER_NAMES.someoneElsePaper) ||
        prompt.includes(RICH_CAREER_NAMES.clinic) ||
        prompt.includes("Tamsin Pennoyer")
      ) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: "Held paper leaked to model" }));
        return;
      }
      const match = /^The document is called:\s*(.+)$/m.exec(prompt);
      const docName = match?.[1]?.trim() ?? "";
      const content = prompt.includes("You read a document") ? (career.answers[docName] ?? emptyAnswer) : "OK";
      res.end(
        JSON.stringify({
          id: "made-up-rich",
          object: "chat.completion",
          created: 0,
          model: "made-up-rich-career-reader",
          choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      );
    });
  });
  readerAddress = `http://127.0.0.1:${await listen(reader)}/v1`;
  saveModel(home, { provider: "address", model: "made-up-rich-career-reader", address: readerAddress });
}

// "reading": own twin for rt-74 E2E with made-up papers across kinds, a close version,
// a held personal paper, a cert without paper, a cert whose paper is held, and a stand-in
// reader that delays briefly so tests can observe running -> stop -> go on -> done.
if (scenario === "reading") {
  const initDb = createTwin(twinDbPath(home), "own");
  setMeta(initDb, "owner_names", JSON.stringify(["Nadia Okafor"]));
  initDb.close();

  const resumeBase = [
    "Nadia Okafor",
    "Work Experience",
    "Lead ceramicist at Cedar Kiln Studio from 2019-03 to 2024-06.",
    "Managed gas and wood kiln firings, formulated stoneware glazes, taught weekend glazing classes, ordered clay bodies from Harbour Clay Works, and kept weekly firing logs for every stoneware and porcelain batch across the studio workshop.",
  ].join("\n");
  const resumeLong = [
    resumeBase,
    "Press assistant at North Quay Press from 2016-01 to 2019-02.",
    "Set lead type, balanced ink rollers, and maintained the flatbed proof press for harbour timetables and coastal almanacs.",
  ].join("\n");

  const resumeDoc = addDocument(home, { name: "nadia-resume-2025.txt", text: resumeLong });
  addDocument(home, { name: "nadia-resume-short.txt", text: resumeBase });
  const siteDoc = addDocument(home, {
    name: "nadia-studio-page.txt",
    text: "Cedar Kiln Studio portfolio page showing stoneware bowls and glaze chemistry notes.",
  });
  addDocument(home, {
    name: "glaze-notes.txt",
    text: "Mixed iron slip and ash glaze for the winter kiln firing at Cedar Kiln Studio.",
  });
  addDocument(home, {
    name: "workshop-memo.txt",
    text: "Repaired the pugmill belt and logged stoneware shrinkage measurements.",
  });
  const heldPersonal = addDocument(home, {
    name: "nadia-private-diary.txt",
    text: "SECRET_HELD_WORD_42 private personal diary entry never sent to model.",
  });
  const heldCert = addDocument(home, {
    name: "kiln-inspection-cert.pdf",
    text: "Kiln Guild certifies Nadia Okafor in Kiln inspection. SECRET_CERT_WORD_99.",
  });

  // Mark siteDoc as a saved website page so "Your website" shows 1 in.
  fs.writeFileSync(
    path.join(home, "hardly-shown.json"),
    `${JSON.stringify({ public: { [siteDoc.link]: "site" }, skip: [] }, null, 2)}\n`,
  );

  // Two certificates: one without paper on file, one whose paper is held.
  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" };
  const harbour = upsertCareerNode({ kind: "certification", name: "Harbour safety", attributes: { issuer: "Harbour Guild" }, confirmationState: "owner_confirmed" }, at);
  addCareerEvidence({ nodeId: harbour.id }, { sourceKind: "document", source: resumeDoc.link, passage: "Harbour safety" }, at);
  const kiln = upsertCareerNode({ kind: "certification", name: "Kiln inspection", attributes: { issuer: "Kiln Guild" }, confirmationState: "owner_confirmed" }, at);
  addCareerEvidence({ nodeId: kiln.id }, { sourceKind: "document", source: resumeDoc.link, passage: "Kiln inspection" }, at);
  addCareerEvidence({ nodeId: kiln.id }, { sourceKind: "document", source: heldCert.link, passage: "Kiln Guild certifies Nadia Okafor in Kiln inspection." }, at);
  db.close();

  await checkPapers(home, { now: "2027-01-04T12:00:00Z" });
  const holdDb = new DatabaseSync(twinDbPath(home));
  const markHeld = holdDb.prepare(
    `INSERT OR REPLACE INTO paper_holds (document_id, state, "by", looked_at) VALUES (?, 'held', 'owner', '2027-01-04T12:00:00Z')`,
  );
  markHeld.run(heldPersonal.id);
  markHeld.run(heldCert.id);
  holdDb.close();

  const extractPrompt = (messages: unknown): string => {
    if (!Array.isArray(messages)) return "";
    return messages
      .map((m) => {
        const content = (m as { content?: unknown })?.content;
        if (typeof content === "string") return content;
        if (Array.isArray(content)) return content.map((part) => (typeof (part as { text?: unknown })?.text === "string" ? (part as { text: string }).text : "")).join("\n");
        return "";
      })
      .join("\n");
  };

  reader = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.statusCode = 404;
      res.end("{}");
      return;
    }
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => (body += chunk));
    req.on("end", () => {
      const prompt = extractPrompt((JSON.parse(body) as { messages?: unknown }).messages);
      if (prompt.includes("SECRET_HELD_WORD_42") || prompt.includes("SECRET_CERT_WORD_99")) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: "Held paper leaked to model" }));
        return;
      }
      const suggestions: Array<Record<string, unknown>> = [];
      if (prompt.includes("Lead ceramicist at Cedar Kiln Studio")) {
        suggestions.push(
          {
            kind: "role",
            name: "Lead ceramicist",
            employer: "Cedar Kiln Studio",
            from: "2019-03",
            to: "2024-06",
            passage: "Lead ceramicist at Cedar Kiln Studio from 2019-03 to 2024-06.",
          },
          {
            kind: "skill",
            name: "Stoneware glazes",
            passage: "Managed gas and wood kiln firings, formulated stoneware glazes",
          },
        );
      } else if (prompt.includes("glaze chemistry")) {
        suggestions.push({
          kind: "skill",
          name: "Glaze chemistry",
          passage: "Cedar Kiln Studio portfolio page showing stoneware bowls and glaze chemistry notes.",
        });
      } else if (prompt.includes("iron slip")) {
        suggestions.push({
          kind: "skill",
          name: "Ash glaze",
          passage: "Mixed iron slip and ash glaze for the winter kiln firing at Cedar Kiln Studio.",
        });
      } else if (prompt.includes("pugmill belt")) {
        suggestions.push({
          kind: "skill",
          name: "Kiln maintenance",
          passage: "Repaired the pugmill belt and logged stoneware shrinkage measurements.",
        });
      }
      const content = prompt.includes("You read a document") ? JSON.stringify({ suggestions, ties: [] }) : "OK";
      const timer = setTimeout(() => {
        if (res.writableEnded) return;
        res.end(
          JSON.stringify({
            id: "made-up-reading",
            object: "chat.completion",
            created: 0,
            model: "made-up-reader",
            choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
        );
      }, 900);
      res.on("close", () => {
        if (!res.writableEnded) clearTimeout(timer);
      });
    });
  });
  readerAddress = `http://127.0.0.1:${await listen(reader)}/v1`;
  saveModel(home, { provider: "address", model: "made-up-reader", address: readerAddress });
}

// "record-career": made-up career for rt-82 Record E2E:
// - Larkspur Maps (2 roles, 3 projects including Print orders for Larkspur Maps + Tansy & Rook, 9 technologies, 2 distinct sources, owner yes)
// - Thistledown Tools (2 close versions of one resume -> Sources = 1, waiting)
// - Moorhen Press, Gullwing Ferries, Corrigan & Vale Print (for SQLite used at 4 jobs -> "and 1 more" + 2 use spans without "since")
// - Orderbase taken in automatically via runAuto (Not yet + Taken in pill)
// - One held paper + held project + held employer (must speak nowhere, counts included)
if (scenario === "record-career") {
  const initDb = createTwin(twinDbPath(home), "own");
  setMeta(initDb, "owner_names", JSON.stringify(["Marlo Quill"]));
  initDb.close();

  const resumeBase = [
    "Marlo Quill — Career Resume",
    "Larkspur Maps — Senior software developer (2019-01 to 2023-06): led Print orders for Tansy & Rook, Route sheets, and Legend editor using Orderbase, TypeScript, SQLite, Python, Node.js, React, PostgreSQL, Redis, and Git.",
    "Larkspur Maps — Software developer (2017-01 to 2018-12): built early map layers.",
    "Thistledown Tools — Workshop manager (2015-01 to 2016-12): built Stock sheets.",
    "Moorhen Press — Systems developer (2012-01 to 2014-06): ran SQLite print ledger.",
    "Gullwing Ferries — Junior developer (2010-01 to 2011-12): kept SQLite timetable.",
    "Corrigan & Vale Print — Apprentice builder (2008-06 to 2009-12): maintained SQLite job log.",
  ].join("\n");
  const resumeA = addDocument(home, { name: "marlo-resume-2024.txt", text: resumeBase });
  const resumeB = addDocument(home, { name: "marlo-resume-2024-copy.txt", text: `${resumeBase}\nUpdated winter 2024.` });
  const refLetter = addDocument(home, {
    name: "reference-letter.txt",
    text: "Marlo Quill worked at Larkspur Maps on Print orders for Tansy & Rook and used Orderbase across the print queue.",
  });
  const heldPaper = addDocument(home, {
    name: "held-contract.txt",
    text: "SECRET_HELD_RECORD_99 confidential work on Secret project at Held client firm.",
  });

  await checkPapers(home, { now: "2027-01-04T12:00:00Z" });
  holdPaper(home, heldPaper.id);

  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" };

  const larkspur = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", validFrom: "2017-01", validTo: "2023-06", confirmationState: "owner_confirmed" }, at);
  const seniorRole = upsertCareerNode({ kind: "role", name: "Senior software developer", validFrom: "2019-01", validTo: "2023-06", confirmationState: "owner_confirmed" }, at);
  const devRole = upsertCareerNode({ kind: "role", name: "Software developer", validFrom: "2017-01", validTo: "2018-12", confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: seniorRole.id, toId: larkspur.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: devRole.id, toId: larkspur.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  sayYes(db, larkspur.id, { now: "2026-06-02T10:00:00.000Z" });
  sayYes(db, seniorRole.id, { now: "2026-06-02T10:00:00.000Z" });
  sayYes(db, devRole.id, { now: "2026-06-02T10:00:00.000Z" });
  addCareerEvidence({ nodeId: larkspur.id }, { sourceKind: "document", source: `${resumeA.link}#line=2`, passage: "Larkspur Maps — Senior software developer (2019-01 to 2023-06)" }, at);
  addCareerEvidence({ nodeId: larkspur.id }, { sourceKind: "document", source: `${refLetter.link}#line=1`, passage: "Marlo Quill worked at Larkspur Maps on Print orders for Tansy & Rook" }, at);
  addCareerEvidence({ nodeId: seniorRole.id }, { sourceKind: "document", source: `${resumeA.link}#line=2`, passage: "Larkspur Maps — Senior software developer (2019-01 to 2023-06)" }, at);
  addCareerEvidence({ nodeId: seniorRole.id }, { sourceKind: "document", source: `${refLetter.link}#line=1`, passage: "Marlo Quill worked at Larkspur Maps on Print orders for Tansy & Rook" }, at);
  addCareerEvidence({ nodeId: devRole.id }, { sourceKind: "document", source: `${resumeA.link}#line=3`, passage: "Larkspur Maps — Software developer (2017-01 to 2018-12)" }, at);

  const tansy = upsertCareerNode({ kind: "client", name: "Tansy & Rook", confirmationState: "owner_confirmed" }, at);
  const printOrders = upsertCareerNode({ kind: "project", name: "Print orders", validFrom: "2020-02", validTo: "2022-08", confirmationState: "owner_confirmed" }, at);
  const routeSheets = upsertCareerNode({ kind: "project", name: "Route sheets", validFrom: "2019-05", validTo: "2020-01", confirmationState: "owner_confirmed" }, at);
  const legendEditor = upsertCareerNode({ kind: "project", name: "Legend editor", validFrom: "2018-01", validTo: "2019-04" }, at);
  for (const proj of [printOrders, routeSheets, legendEditor]) {
    linkCareerNodes({ fromId: proj.id, toId: larkspur.id, relation: "part_of" }, at);
    linkCareerNodes({ fromId: proj.id, toId: seniorRole.id, relation: "part_of" }, at);
    addCareerEvidence({ nodeId: proj.id }, { sourceKind: "document", source: `${resumeA.link}#line=2`, passage: `led ${proj.name}` }, at);
  }
  linkCareerNodes({ fromId: printOrders.id, toId: tansy.id, relation: "client_of" }, at);
  addCareerEvidence({ nodeId: printOrders.id }, { sourceKind: "document", source: `${refLetter.link}#line=1`, passage: "worked at Larkspur Maps on Print orders for Tansy & Rook" }, at);
  sayYes(db, printOrders.id, { now: "2026-06-02T10:00:00.000Z" });
  sayYes(db, routeSheets.id, { now: "2026-06-02T10:00:00.000Z" });

  // 9 technologies on Larkspur Maps (Orderbase will be taken in automatically below).
  const larkTechNames = ["TypeScript", "SQLite", "Python", "Node.js", "React", "PostgreSQL", "Redis", "Git"];
  const techNodes = new Map<string, ReturnType<typeof upsertCareerNode>>();
  for (const tName of larkTechNames) {
    const node = upsertCareerNode({ kind: "skill", name: tName, fluencyTier: tName === "SQLite" ? "architect" : tName === "TypeScript" ? "proficient" : null, lastPracticedAt: tName === "SQLite" ? "2023-06" : null, confirmationState: "owner_confirmed" }, at);
    sayYes(db, node.id, { now: "2026-06-02T10:00:00.000Z" });
    techNodes.set(tName, node);
    const eRole = linkCareerNodes({ fromId: seniorRole.id, toId: node.id, relation: "uses_skill" }, at);
    addCareerEvidence({ edgeId: eRole.id }, { sourceKind: "document", source: `${resumeA.link}#line=2`, passage: `using ${tName}` }, at);
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${resumeA.link}#line=2`, passage: `using ${tName}` }, at);
  }
  const ePrintTs = linkCareerNodes({ fromId: printOrders.id, toId: techNodes.get("TypeScript")!.id, relation: "uses_skill" }, at);
  addCareerEvidence({ edgeId: ePrintTs.id }, { sourceKind: "document", source: `${resumeA.link}#line=2`, passage: "Print orders using TypeScript" }, at);
  const ePrintSql = linkCareerNodes({ fromId: printOrders.id, toId: techNodes.get("SQLite")!.id, relation: "uses_skill" }, at);
  addCareerEvidence({ edgeId: ePrintSql.id }, { sourceKind: "document", source: `${resumeA.link}#line=2`, passage: "Print orders using SQLite" }, at);

  // Thistledown Tools: cited by resumeA AND close copy resumeB -> must count as 1 distinct source!
  const thistle = upsertCareerNode({ kind: "employer", name: "Thistledown Tools", validFrom: "2015-01", validTo: "2016-12" }, at);
  const thistleRole = upsertCareerNode({ kind: "role", name: "Workshop manager", validFrom: "2015-01", validTo: "2016-12" }, at);
  linkCareerNodes({ fromId: thistleRole.id, toId: thistle.id, relation: "role_at" }, at);
  addCareerEvidence({ nodeId: thistleRole.id }, { sourceKind: "document", source: `${resumeA.link}#line=4`, passage: "Thistledown Tools — Workshop manager (2015-01 to 2016-12)" }, at);
  addCareerEvidence({ nodeId: thistleRole.id }, { sourceKind: "document", source: `${resumeB.link}#line=4`, passage: "Thistledown Tools — Workshop manager (2015-01 to 2016-12)" }, at);

  // 3 more jobs using SQLite so SQLite is at 4 jobs ("and 1 more") with 2 distinct date spans.
  const extraJobs = [
    ["Moorhen Press", "Systems developer", "2012-01", "2014-06", 5],
    ["Gullwing Ferries", "Junior developer", "2010-01", "2011-12", 6],
    ["Corrigan & Vale Print", "Apprentice builder", "2008-06", "2009-12", 7],
  ] as const;
  const sqlite = techNodes.get("SQLite")!;
  for (const [empName, roleName, from, to, line] of extraJobs) {
    const emp = upsertCareerNode({ kind: "employer", name: empName, validFrom: from, validTo: to, confirmationState: "owner_confirmed" }, at);
    const role = upsertCareerNode({ kind: "role", name: roleName, validFrom: from, validTo: to, confirmationState: "owner_confirmed" }, at);
    linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at" }, at);
    sayYes(db, emp.id, { now: "2026-06-02T10:00:00.000Z" });
    sayYes(db, role.id, { now: "2026-06-02T10:00:00.000Z" });
    addCareerEvidence({ nodeId: role.id }, { sourceKind: "document", source: `${resumeA.link}#line=${line}`, passage: `${empName} — ${roleName}` }, at);
    const es = linkCareerNodes({ fromId: role.id, toId: sqlite.id, relation: "uses_skill" }, at);
    addCareerEvidence({ edgeId: es.id }, { sourceKind: "document", source: `${resumeA.link}#line=${line}`, passage: "SQLite" }, at);
  }

  // Held employer & held project backed ONLY by heldPaper -> must never show or be counted!
  const heldEmp = upsertCareerNode({ kind: "employer", name: "Held client firm", validFrom: "2021-01", validTo: "2021-12" }, at);
  const heldProj = upsertCareerNode({ kind: "project", name: "Secret project", validFrom: "2021-01", validTo: "2021-12" }, at);
  linkCareerNodes({ fromId: heldProj.id, toId: larkspur.id, relation: "part_of" }, at);
  addCareerEvidence({ nodeId: heldEmp.id }, { sourceKind: "document", source: `${heldPaper.link}#line=1`, passage: "Held client firm" }, at);
  addCareerEvidence({ nodeId: heldProj.id }, { sourceKind: "document", source: `${heldPaper.link}#line=1`, passage: "Secret project" }, at);
  db.close();

  // Orderbase taken in automatically from 2 distinct free documents mentioning Marlo Quill.
  suggest(home, {
    source: `${resumeA.link}#line=2`,
    change: { do: "fact", kind: "skill", name: "Orderbase" },
    passage: "Larkspur Maps — Senior software developer (2019-01 to 2023-06): led Print orders for Tansy & Rook, Route sheets, and Legend editor using Orderbase, TypeScript, SQLite, Python, Node.js, React, PostgreSQL, Redis, and Git.",
    place: "line 2",
  });
  suggest(home, {
    source: `${refLetter.link}#line=1`,
    change: { do: "fact", kind: "skill", name: "Orderbase" },
    passage: "Marlo Quill worked at Larkspur Maps on Print orders for Tansy & Rook and used Orderbase across the print queue.",
    place: "line 1",
  });
  await runAuto(home, { level: "careful", open: true });

  // Tie Orderbase to Larkspur Maps & Print orders so Larkspur Maps has 9 technologies.
  const db2 = new DatabaseSync(twinDbPath(home));
  const ob = db2.prepare("SELECT id FROM career_nodes WHERE kind = 'skill' AND name = 'Orderbase'").get() as { id: number } | undefined;
  if (ob) {
    const eObRole = linkCareerNodes({ fromId: seniorRole.id, toId: ob.id, relation: "uses_skill" }, { db: db2, now: "2026-06-03T09:00:00.000Z" });
    addCareerEvidence({ edgeId: eObRole.id }, { sourceKind: "document", source: `${resumeA.link}#line=2`, passage: "using Orderbase" }, { db: db2, now: "2026-06-03T09:00:00.000Z" });
    const eObProj = linkCareerNodes({ fromId: printOrders.id, toId: ob.id, relation: "uses_skill" }, { db: db2, now: "2026-06-03T09:00:00.000Z" });
    addCareerEvidence({ edgeId: eObProj.id }, { sourceKind: "document", source: `${refLetter.link}#line=1`, passage: "used Orderbase across the print queue" }, { db: db2, now: "2026-06-03T09:00:00.000Z" });
  }
  db2.close();
}

// "record-60": 60 made-up jobs for AC 5 (50 rows + Show more -> 60 rows, focus moves to row 51).
if (scenario === "record-60") {
  createTwin(twinDbPath(home), "own").close();
  const doc = addDocument(home, { name: "sixty-jobs.txt", text: "Sixty made-up workshop contracts." });
  const db = new DatabaseSync(twinDbPath(home));
  // Some 500 small writes: waiting for the disk after each took over 20 s of the 30 a test has.
  db.exec("PRAGMA synchronous = OFF");
  const at = { db, now: "2026-06-01T09:00:00.000Z" };
  for (let i = 1; i <= 60; i++) {
    const num = String(i).padStart(2, "0");
    const year = 2026 - Math.floor((i - 1) / 3);
    const emp = upsertCareerNode({ kind: "employer", name: `Workshop ${num}`, validFrom: `${year}-01`, validTo: `${year}-12`, confirmationState: "owner_confirmed" }, at);
    const role = upsertCareerNode({ kind: "role", name: `Builder ${num}`, validFrom: `${year}-01`, validTo: `${year}-12`, confirmationState: "owner_confirmed" }, at);
    linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at" }, at);
    sayYes(db, emp.id, { now: "2026-06-02T09:00:00.000Z" });
    sayYes(db, role.id, { now: "2026-06-02T09:00:00.000Z" });
    addCareerEvidence({ nodeId: role.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: `Worked at Workshop ${num}.` }, at);
  }
  db.close();
}

// "one-paper": an employer, two roles and their years that only one paper gives, and nothing else.
let onePaper: Record<string, string> | undefined;
if (scenario === "one-paper") {
  createTwin(twinDbPath(home), "own").close();
  const text = ["Loomworks, 2010 to today", "Weaver at Loomworks, 2010 to 2012", "Lead weaver at Loomworks, since 2013", "Used Warping at Loomworks"];
  const paper = addDocument(home, { name: "old-cv.txt", text: text.join("\n") });
  const db = new DatabaseSync(twinDbPath(home)), at = { db, now: "2026-06-01T09:00:00.000Z" };
  const known = (kind: "employer" | "role" | "skill", name: string, n: number, dates: object) => {
    const made = upsertCareerNode({ kind, name, ...dates }, at);
    addCareerEvidence({ nodeId: made.id }, { sourceKind: "document", source: `${paper.link}#line=${n}`, passage: text[n - 1]! }, at);
    return made.id;
  };
  const firm = known("employer", "Loomworks", 1, { validFrom: "2010" });
  const roles = [known("role", "Weaver", 2, { validFrom: "2010", validTo: "2012" }), known("role", "Lead weaver", 3, { validFrom: "2013" })];
  for (const [i, role] of roles.entries()) {
    const edge = linkCareerNodes({ fromId: role, toId: firm, relation: "role_at" }, at);
    addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${paper.link}#line=${i + 2}`, passage: text[i + 1]! }, at);
  }
  known("skill", "Warping", 4, {});
  db.close();
  onePaper = { Loomworks: `sosia:fact/${firm}`, Weaver: `sosia:fact/${roles[0]}`, paper: paper.link };
}

// "drawn-timeline": rich made-up career twin for rt-80 E2E covering employer sort order,
// overlapping lanes, open-ended 44 px bar, ongoing bar, freelance non-employer row,
// 14 projects + 11 free sources + 1 held source in Larkspur Maps, waiting, taken in automatically,
// a source that says no, a conflict on top of a page, nothing under an opened job + owner's own word,
// and Orderbase tied to Corrigan & Vale Print for years-from.
if (scenario === "drawn-timeline") {
  const initDb = createTwin(twinDbPath(home), "own");
  setMeta(initDb, "owner_names", JSON.stringify(["Marlo Quill"]));
  initDb.close();

  const docs = Array.from({ length: 11 }, (_, i) =>
    addDocument(home, {
      name: `larkspur-note-${String(i + 1).padStart(2, "0")}.txt`,
      text: [
        `Marlo Quill — Larkspur Maps note ${i + 1}`,
        `Worked at Larkspur Maps on project batch ${i + 1} including Print orders and mapping tools.`,
        `Earlier worked at Corrigan & Vale Print from Mar 2009 to Aug 2012 using Orderbase.`,
      ].join("\n"),
    }),
  );
  const heldDoc = addDocument(home, {
    name: "larkspur-private-draft.txt",
    text: "SECRET_DRAWN_HELD_77 private draft note at Larkspur Maps that must never leak.",
  });
  const conflictDoc = addDocument(home, {
    name: "hollowbrook-letter.txt",
    text: "Hollowbrook confirmation: Lead builder started Jun 2020 and is still going.",
  });
  await checkPapers(home, { now: "2027-01-04T12:00:00Z" });

  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" };

  // Mark heldDoc as held so Larkspur Maps counts 1 held source without showing its title or words.
  db.prepare(`INSERT OR REPLACE INTO paper_holds (document_id, state, "by", looked_at) VALUES (?, 'held', 'owner', '2027-01-04T12:00:00Z')`).run(heldDoc.id);

  // Employers: Hollowbrook (ongoing), Larkspur Maps (2012-09..2018-02), Thistledown Tools (open-ended), Corrigan & Vale Print (2009-03..2012-08).
  const hollowbrook = upsertCareerNode({ kind: "employer", name: "Hollowbrook", confirmationState: "owner_confirmed" }, at);
  const larkspur = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", confirmationState: "owner_confirmed" }, at);
  const thistledown = upsertCareerNode({ kind: "employer", name: "Thistledown Tools", confirmationState: "owner_confirmed" }, at);
  const corrigan = upsertCareerNode({ kind: "employer", name: "Corrigan & Vale Print", confirmationState: "owner_confirmed" }, at);

  // 1. Hollowbrook (ongoing since Jan 2021) — kept inferred so the date conflict shows on top of its opened page.
  const rHollow = upsertCareerNode({ kind: "role", name: "Lead builder", validFrom: "2021-01", validTo: null, attributes: { end: "Present" }, confirmationState: "inferred" }, at);
  linkCareerNodes({ fromId: rHollow.id, toId: hollowbrook.id, relation: "role_at", confirmationState: "inferred" }, at);
  addCareerEvidence({ nodeId: rHollow.id }, { sourceKind: "document", source: `${docs[0]!.link}#line=1`, passage: "Lead builder at Hollowbrook since Jan 2021." }, at);
  sayYes(db, hollowbrook.id, { now: "2026-06-01T10:00:00.000Z" });

  // 2. Freelance (not counted as an employer).
  const freelance = upsertCareerNode({ kind: "employer", name: "Freelance", confirmationState: "owner_confirmed" }, at);
  const rFree = upsertCareerNode({ kind: "role", name: "Evening class teacher", validFrom: "2019-04", validTo: "2020-11", confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: rFree.id, toId: freelance.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  addCareerEvidence({ nodeId: rFree.id }, { sourceKind: "document", source: `${docs[0]!.link}#line=2`, passage: "Taught evening cartography classes freelance." }, at);
  sayYes(db, freelance.id, { now: "2026-06-01T10:00:00.000Z" });
  sayYes(db, rFree.id, { now: "2026-06-01T10:00:00.000Z" });

  // 3. Larkspur Maps: 3 roles (2 overlapping -> 2 lanes), 14 projects, 11 free sources, 1 held source, waiting, taken_in, saysno.
  const rLark1 = upsertCareerNode({ kind: "role", name: "Software developer", validFrom: "2012-09", validTo: "2014-05", confirmationState: "owner_confirmed" }, at);
  const rLark2 = upsertCareerNode({ kind: "role", name: "Senior software developer", validFrom: "2014-06", validTo: "2018-02", confirmationState: "owner_confirmed" }, at);
  const rLark3 = upsertCareerNode({ kind: "role", name: "Interim operations lead", validFrom: "2017-02", validTo: "2017-08", confirmationState: "inferred" }, at);
  for (const r of [rLark1, rLark2, rLark3]) {
    linkCareerNodes({ fromId: r.id, toId: larkspur.id, relation: "role_at", confirmationState: r === rLark3 ? "inferred" : "owner_confirmed" }, at);
  }
  sayYes(db, larkspur.id, { now: "2026-06-01T10:00:00.000Z" });
  sayYes(db, rLark1.id, { now: "2026-06-01T10:00:00.000Z" });
  sayYes(db, rLark2.id, { now: "2026-06-01T10:00:00.000Z" });
  addCareerEvidence({ nodeId: larkspur.id }, { sourceKind: "document", source: `${docs[0]!.link}#line=2`, passage: "Worked at Larkspur Maps." }, at);
  addCareerEvidence({ nodeId: rLark1.id }, { sourceKind: "document", source: `${docs[0]!.link}#line=2`, passage: "Software developer at Larkspur Maps." }, at);
  addCareerEvidence({ nodeId: rLark2.id }, { sourceKind: "document", source: `${docs[1]!.link}#line=2`, passage: "Senior software developer at Larkspur Maps." }, at);
  addCareerEvidence({ nodeId: rLark3.id }, { sourceKind: "document", source: `${docs[2]!.link}#line=2`, passage: "Interim operations lead at Larkspur Maps." }, at);

  // One held skill linked to Larkspur Maps whose only paper is heldDoc -> counts 1 held source, leaks nothing.
  const heldSkill = upsertCareerNode({ kind: "skill", name: "SECRET_DRAWN_HELD_77", confirmationState: "inferred" }, at);
  const heldEdge = linkCareerNodes({ fromId: larkspur.id, toId: heldSkill.id, relation: "uses_skill", confirmationState: "inferred" }, at);
  addCareerEvidence({ nodeId: heldSkill.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "SECRET_DRAWN_HELD_77 private draft note." }, at);
  addCareerEvidence({ edgeId: heldEdge.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "SECRET_DRAWN_HELD_77 private draft note." }, at);

  // Held facts of every kind the years can show, older than all else: a name, a year, a lane or a count of them would be seen.
  const shut = { sourceKind: "document" as const, source: `${heldDoc.link}#line=1`, passage: "SECRET_DRAWN_HELD_77 private draft note." };
  const heldFact = (kind: "employer" | "role" | "project" | "education" | "certification", what: string, from: string | null, to: string | null, at2?: number) => {
    const node = upsertCareerNode({ kind, name: `SECRET_DRAWN_HELD_77 ${what}`, validFrom: from, validTo: to, confirmationState: "inferred" }, at);
    addCareerEvidence({ nodeId: node.id }, shut, at);
    if (at2 !== undefined) {
      const tie = linkCareerNodes({ fromId: node.id, toId: at2, relation: kind === "role" ? "role_at" : "part_of", confirmationState: "inferred" }, at);
      addCareerEvidence({ edgeId: tie.id }, shut, at);
    }
    return node.id;
  };
  const heldFirm = heldFact("employer", "firm", "1998", "2001");
  heldFact("role", "job", "1998-02", "2001-03", heldFirm);
  heldFact("role", "night job", "2013-01", "2017-12", larkspur.id);
  heldFact("project", "project", "1999", "2000", heldFirm);
  heldFact("education", "diploma", "1997", null);
  heldFact("certification", "certificate", "1997-05", null);
  heldFact("role", "job without years", null, null);

  // Automatic pass record so "Print orders" is taken in automatically (mk-half).
  const passId = Number(
    db
      .prepare(
        `INSERT INTO auto_passes (started_at, finished_at, level, rule_version, accepted_count, status, pid)
         VALUES ('2026-06-01T10:00:00.000Z', '2026-06-01T10:00:02.000Z', 'careful', '1', 1, 'done', 1)`,
      )
      .run().lastInsertRowid,
  );

  const projectNames = [
    "Print orders",
    "Harbour map pack",
    "Route desk",
    "Coastal index",
    "Tide overlays",
    "Parcel labels",
    "Ferry booklet",
    "Kiln atlas",
    "Canal survey",
    "Contour sheets",
    "Station signs",
    "Quay directory",
    "Mooring guide",
    "Old town gazetteer",
  ];
  projectNames.forEach((name, idx) => {
    const isPrintOrders = idx === 0;
    const isSaysNo = idx === 1;
    const isWaiting = idx === 2;
    const fromYear = idx < 3 ? 2012 : 2013 + ((idx - 3) % 5);
    const fromMonth = idx < 3 ? String(10 + idx).padStart(2, "0") : String(1 + ((idx - 3) % 9)).padStart(2, "0");
    const proj = upsertCareerNode(
      {
        kind: "project",
        name,
        validFrom: `${fromYear}-${fromMonth}`,
        validTo: `${fromYear + 1}-04`,
        confirmationState: isPrintOrders || isSaysNo || isWaiting ? "inferred" : "owner_confirmed",
      },
      at,
    );
    const edge = linkCareerNodes({ fromId: proj.id, toId: larkspur.id, relation: "part_of", confirmationState: isPrintOrders || isSaysNo || isWaiting ? "inferred" : "owner_confirmed" }, at);
    if (!isPrintOrders && !isSaysNo && !isWaiting) sayYes(db, proj.id, { now: "2026-06-01T10:00:00.000Z" });
    if (isPrintOrders) {
      db.prepare(
        `INSERT INTO auto_accepts (pass_id, line_kind, target, made, added, open_dates, sources_count, accepted_at, state)
         VALUES (?, 'fact', ?, 1, '[]', '[]', 2, '2026-06-01T10:00:01.000Z', 'active')`,
      ).run(passId, `node:${proj.id}`);
      db.prepare(
        `INSERT INTO auto_accepts (pass_id, line_kind, target, made, added, open_dates, sources_count, accepted_at, state)
         VALUES (?, 'tie', ?, 1, '[]', '[]', 2, '2026-06-01T10:00:01.000Z', 'active')`,
      ).run(passId, `edge:${edge.id}`);
    }
    const doc = docs[idx % docs.length]!;
    addCareerEvidence(
      { nodeId: proj.id },
      {
        sourceKind: "document",
        source: `${doc.link}#line=2`,
        passage: `Project ${name} at Larkspur Maps.`,
      },
      at,
    );
    if (isSaysNo) {
      addCareerEvidence(
        { nodeId: proj.id },
        {
          sourceKind: "document",
          source: `${docs[2]!.link}#line=2`,
          passage: `Did not work on ${name} at Larkspur Maps.`,
          stance: "denies",
        },
        at,
      );
    }
    if (isPrintOrders) {
      addCareerEvidence({ nodeId: proj.id }, { sourceKind: "document", source: `${docs[1]!.link}#line=2`, passage: "Confirmed Print orders at Larkspur Maps." }, at);
    }
  });

  // 4. Thistledown Tools: open-ended role (44 px start, end not on file), nothing under opened job, only owner's own word.
  const rThistle = upsertCareerNode({ kind: "role", name: "Workshop manager", validFrom: "2012-05", validTo: null, confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: rThistle.id, toId: thistledown.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  sayYes(db, thistledown.id, { now: "2026-06-01T10:00:00.000Z" });
  sayYes(db, rThistle.id, { now: "2026-06-01T10:00:00.000Z" });

  // 5. Corrigan & Vale Print (Mar 2009 to Aug 2012) + Orderbase skill for years-from ink line.
  const rCorrigan = upsertCareerNode({ kind: "role", name: "Systems builder", validFrom: "2009-03", validTo: "2012-08", confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: rCorrigan.id, toId: corrigan.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  addCareerEvidence({ nodeId: rCorrigan.id }, { sourceKind: "document", source: `${docs[0]!.link}#line=3`, passage: "Earlier worked at Corrigan & Vale Print from Mar 2009 to Aug 2012 using Orderbase." }, at);
  const orderbase = upsertCareerNode({ kind: "skill", name: "Orderbase", confirmationState: "owner_confirmed" }, at);
  const eOrder = linkCareerNodes({ fromId: rCorrigan.id, toId: orderbase.id, relation: "uses_skill", confirmationState: "owner_confirmed" }, at);
  addCareerEvidence({ edgeId: eOrder.id }, { sourceKind: "document", source: `${docs[0]!.link}#line=3`, passage: "Used Orderbase at Corrigan & Vale Print." }, at);
  sayYes(db, corrigan.id, { now: "2026-06-01T10:00:00.000Z" });
  sayYes(db, rCorrigan.id, { now: "2026-06-01T10:00:00.000Z" });
  sayYes(db, orderbase.id, { now: "2026-06-01T10:00:00.000Z" });

  // Add a few extra dated technologies so scrolling down pushes Corrigan & Vale Print out of view when testing years-from.
  for (const extra of ["Ledgerline", "SQLite", "Perl", "Mapmaker", "Pressqueue", "Typeset", "Bindery", "Inkmeter", "Foldplan", "Proofbox", "Sheetsort", "Docklog"]) {
    const s = upsertCareerNode({ kind: "skill", name: extra, confirmationState: "owner_confirmed" }, at);
    const e = linkCareerNodes({ fromId: rLark2.id, toId: s.id, relation: "uses_skill", confirmationState: "owner_confirmed" }, at);
    addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: `${docs[3]!.link}#line=2`, passage: `Used ${extra} at Larkspur Maps.` }, at);
    sayYes(db, s.id, { now: "2026-06-01T10:00:00.000Z" });
  }

  // School and certificates row (item 11): school, active cert, ran-out cert, waiting cert.
  const college = upsertCareerNode({ kind: "employer", name: "Hollowbrook College", confirmationState: "owner_confirmed" }, at);
  const school = upsertCareerNode({ kind: "education", name: "Metalwork diploma", validFrom: "2008", validTo: null, confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: school.id, toId: college.id, relation: "learned_in", confirmationState: "owner_confirmed" }, at);
  addCareerEvidence({ nodeId: school.id }, { sourceKind: "document", source: `${docs[0]!.link}#line=1`, passage: "Metalwork diploma at Hollowbrook College, 2008." }, at);
  sayYes(db, school.id, { now: "2026-06-01T10:00:00.000Z" });

  const activeCert = upsertCareerNode(
    { kind: "certification", name: "First aid", validFrom: "2023-11", validTo: "2028-11", attributes: { issuer: "Red Lantern Training" }, confirmationState: "owner_confirmed" },
    at,
  );
  addCareerEvidence({ nodeId: activeCert.id }, { sourceKind: "document", source: `${docs[1]!.link}#line=1`, passage: "First aid certificate earned Nov 2023 from Red Lantern Training." }, at);
  sayYes(db, activeCert.id, { now: "2026-06-01T10:00:00.000Z" });

  const pastCert = upsertCareerNode(
    { kind: "certification", name: "Brazing level 2", validFrom: "2019-03", validTo: "2024-03", attributes: { issuer: "Guild of Small Forges" }, confirmationState: "owner_confirmed" },
    at,
  );
  addCareerEvidence({ nodeId: pastCert.id }, { sourceKind: "document", source: `${docs[2]!.link}#line=1`, passage: "Brazing level 2 earned Mar 2019, ran out Mar 2024." }, at);
  sayYes(db, pastCert.id, { now: "2026-06-01T10:00:00.000Z" });

  const waitCert = upsertCareerNode(
    { kind: "certification", name: "Wheel truing", validFrom: "2017", validTo: null, attributes: { issuer: "Saddler's Lane Bike Kitchen" }, confirmationState: "inferred" },
    at,
  );
  addCareerEvidence({ nodeId: waitCert.id }, { sourceKind: "document", source: `${docs[3]!.link}#line=1`, passage: "Wheel truing certificate in 2017." }, at);

  // Undated role so the top sentence carries the "1 job has no date" link opening #tray-work (item 9).
  const bikeKitchen = upsertCareerNode({ kind: "employer", name: "Saddler's Lane Bike Kitchen", confirmationState: "owner_confirmed" }, at);
  const undatedRole = upsertCareerNode({ kind: "role", name: "Volunteer mechanic", validFrom: null, validTo: null, confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: undatedRole.id, toId: bikeKitchen.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  addCareerEvidence({ nodeId: undatedRole.id }, { sourceKind: "document", source: `${docs[4]!.link}#line=1`, passage: "Volunteer mechanic at Saddler's Lane Bike Kitchen." }, at);
  sayYes(db, undatedRole.id, { now: "2026-06-01T10:00:00.000Z" });

  // Owner-denied role in 2006 (blocker 1): must be excluded from rows, list, table, counts, and axis span.
  const deniedEmp = upsertCareerNode({ kind: "employer", name: "Denied Co", confirmationState: "inferred" }, at);
  const deniedRole = upsertCareerNode({ kind: "role", name: "Denied night shift", validFrom: "2006-01", validTo: "2007-06", confirmationState: "inferred" }, at);
  linkCareerNodes({ fromId: deniedRole.id, toId: deniedEmp.id, relation: "role_at", confirmationState: "inferred" }, at);
  addCareerEvidence(
    { nodeId: deniedRole.id },
    { sourceKind: "answer", source: "interview:2026-05-20", passage: "Never worked night shift at Denied Co.", stance: "denies" },
    at,
  );
  addCareerEvidence(
    { nodeId: deniedEmp.id },
    { sourceKind: "answer", source: "interview:2026-05-20", passage: "Never worked at Denied Co.", stance: "denies" },
    at,
  );
  db.close();

  // Conflict on top of Hollowbrook's Lead builder page (different start date from another source).
  suggest(home, {
    source: `${conflictDoc.link}#line=1`,
    change: { do: "fact", kind: "role", name: "Lead builder", employer: "Hollowbrook", from: "2020-06" },
    passage: "Hollowbrook confirmation: Lead builder started Jun 2020 and is still going.",
    place: "line 1",
  });
}

// "drawn-few": one employer only (rt-80 "few" state).
if (scenario === "drawn-few") {
  const initDb = createTwin(twinDbPath(home), "own");
  setMeta(initDb, "owner_names", JSON.stringify(["Marlo Quill"]));
  initDb.close();
  const doc = addDocument(home, { name: "single-employer.txt", text: "Hollowbrook: Lead builder since 2021-01." });
  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" };
  const hollow = upsertCareerNode({ kind: "employer", name: "Hollowbrook", confirmationState: "owner_confirmed" }, at);
  const role = upsertCareerNode({ kind: "role", name: "Lead builder", validFrom: "2021-01", validTo: null, attributes: { end: "Present" }, confirmationState: "owner_confirmed" }, at);
  linkCareerNodes({ fromId: role.id, toId: hollow.id, relation: "role_at", confirmationState: "owner_confirmed" }, at);
  addCareerEvidence({ nodeId: role.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Hollowbrook: Lead builder since 2021-01." }, at);
  sayYes(db, hollow.id, { now: "2026-06-01T10:00:00.000Z" });
  sayYes(db, role.id, { now: "2026-06-01T10:00:00.000Z" });
  db.close();
}

// "drawn-edges": two employers of one name, and what the owner said no to (rt-80).
if (scenario === "drawn-edges") {
  const initDb = createTwin(twinDbPath(home), "own");
  setMeta(initDb, "owner_names", JSON.stringify(["Marlo Quill"]));
  initDb.close();
  const doc = addDocument(home, { name: "harbour-notes.txt", text: "Marlo Quill worked twice for a firm called North Star." });
  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" };
  const yes = { now: "2026-06-01T10:00:00.000Z" };
  const passage = { sourceKind: "document" as const, source: `${doc.link}#line=1`, passage: "North Star." };
  const no = { sourceKind: "answer" as const, source: "interview:2026-05-20", passage: "Never.", stance: "denies" as const };
  // Added as rows of their own: upsert would make the two one.
  const twin = () => {
    const first = upsertCareerNode({ kind: "employer", name: `North Star ${Math.random()}`, confirmationState: "owner_confirmed" }, at);
    db.prepare("UPDATE career_nodes SET name = 'North Star' WHERE id = ?").run(first.id);
    addCareerEvidence({ nodeId: first.id }, passage, at);
    sayYes(db, first.id, yes);
    return first;
  };
  const older = twin(), newer = twin();
  const role = (name: string, from: string | null, to: string | null, employer: number) => {
    const r = upsertCareerNode({ kind: "role", name, validFrom: from, validTo: to, confirmationState: "owner_confirmed" }, at);
    const e = linkCareerNodes({ fromId: r.id, toId: employer, relation: "role_at", confirmationState: "owner_confirmed" }, at);
    addCareerEvidence({ nodeId: r.id }, passage, at);
    addCareerEvidence({ edgeId: e.id }, passage, at);
    sayYes(db, r.id, yes);
    return r;
  };
  // Two stays at the first, one stay at the second between them: the dates alone would say otherwise.
  role("Deck hand", "2005-01", "2006-01", older.id);
  role("Mate", "2015-01", "2016-01", older.id);
  role("Harbour pilot", "2009-01", "2010-01", newer.id);
  // Work with no employer on file, short against the long years around it.
  for (const [name, from, to] of [["Independent Advisor", "2015-06", "2016-06"], ["Tide reader", "2025-01", "2025-03"]] as const) {
    const r = upsertCareerNode({ kind: "role", name, validFrom: from, validTo: to, confirmationState: "owner_confirmed" }, at);
    addCareerEvidence({ nodeId: r.id }, passage, at);
    sayYes(db, r.id, yes);
  }
  // Its recording is only gone, and no hold is on record: shown, and it waits.
  for (const [name, from, to] of [["Buoy keeper", "2018-01", "2019-12"], ["Lock hand", null, null]] as const) {
    const r = upsertCareerNode({ kind: "role", name, validFrom: from, validTo: to, confirmationState: "inferred" }, at);
    addCareerEvidence({ nodeId: r.id }, { sourceKind: "document", source: "sosia:recording/9001#turn=0", passage: `${name}.` }, at);
  }
  for (const [kind, name, from, to] of [
    ["role", "DENIED dated role", "2001-01", "2002-01"],
    ["role", "DENIED undated role", null, null],
    ["certification", "DENIED certificate", "2000-05", null],
    ["education", "DENIED diploma", "1999", null],
    ["skill", "DENIED tool", null, null],
  ] as const) {
    const node = upsertCareerNode({ kind, name, validFrom: from, validTo: to, confirmationState: "inferred" }, at);
    addCareerEvidence({ nodeId: node.id }, no, at);
    if (kind === "role") linkCareerNodes({ fromId: node.id, toId: older.id, relation: "role_at", confirmationState: "inferred" }, at);
    if (kind === "skill") {
      const pilot = upsertCareerNode({ kind: "role", name: "Harbour pilot", confirmationState: "owner_confirmed" }, at);
      linkCareerNodes({ fromId: pilot.id, toId: node.id, relation: "uses_skill", confirmationState: "inferred" }, at);
    }
  }
  db.close();
}

// "pieces": a piece for every state of the opened page (rt-81). The addresses go to the spec by name.
const links =
  scenario === "pieces"
    ? await makePieces(home)
    : scenario === "questions" || scenario === "questions-many" || scenario === "questions-copy" || scenario === "questions-again"
      ? await makeQuestions(home, { many: scenario === "questions-many", copy: scenario === "questions-copy", again: scenario === "questions-again" })
      : scenario.startsWith("places")
        ? await makePlaces(home, { many: scenario === "places-many", none: scenario === "places-none", copy: scenario === "places-copy" })
        : scenario === "one-paper"
          ? onePaper
          : walked && Object.fromEntries(walked.facts.map((fact) => [`${fact.kind} ${fact.case}`, `sosia:fact/${fact.id}`]));

// "record-certificates": every state of a certificate in Record (rt-104), made up:
// four by Ledgerline (the certificate itself on file; only in a resume; ran out; two sources), Harbour safety as version
// 4 and 5, Kiln firing with its own paper held beside a list, one the owner typed, and one with no giver on file.
if (scenario === "record-certificates" || scenario === "record-certificates-mirror") {
  createTwin(twinDbPath(home), "own").close();
  const db = new DatabaseSync(twinDbPath(home));
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  const now = "2026-06-01T09:00:00.000Z";
  const resume = addDocument(home, {
    name: "marlo-resume.txt",
    text: "Marlo Quill\nResume\nCertificates: Orderbase Administrator 4, Orderbase Basics, Ledger closing v2, Stock counts\nAlso: First aid, Harbour safety 4 from Thistledown",
  });
  const letter = addDocument(home, { name: "reference-letter.txt", text: "Marlo Quill holds Stock counts and keeps the shelves in order.\nThey passed Harbour safety 5 at Thistledown." });
  const own = addDocument(home, { name: "orderbase-administrator-4.txt", text: "Ledgerline\nCertificate of Completion\nAwarded to Marlo Quill\nOrderbase Administrator 4\nMay 2023 to May 2035" });
  const list = addDocument(home, { name: "course-list.txt", text: "Courses of Marlo Quill\nOn the list: Kiln firing" });
  const sealed = addDocument(home, { name: "SECRET_HELD_CERT_77.txt", text: "Ember Guild certifies that Marlo Quill passed Kiln firing in Feb 2018, number EG-4471, good to Feb 2021." });
  await checkPapers(home, { now: "2027-01-04T12:00:00Z" });
  const cert = (name: string, issuer: string | null, dates: [string | null, string | null], yes: boolean, said: Array<[string, number, string]>, credentialId: string | null = null) => {
    const node = upsertCareerNode({ kind: "certification", name, validFrom: dates[0], validTo: dates[1], attributes: { issuer, credentialId }, ...(yes ? { confirmationState: "owner_confirmed" as const } : {}) }, { db, now });
    for (const [link, line, passage] of said) addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${link}#line=${line}`, passage }, { db, now });
    if (yes) sayYes(db, node.id, { now });
  };
  const listed = "Certificates: Orderbase Administrator 4, Orderbase Basics, Ledger closing v2, Stock counts";
  cert("Orderbase Administrator 4", "Ledgerline", ["2023-05", "2035-05"], true, [[resume.link, 3, listed], [own.link, 4, "Orderbase Administrator 4"]], "LL-2041");
  cert("Orderbase Basics", "Ledgerline", [null, null], false, [[resume.link, 3, listed]]);
  cert("Ledger closing v2", "Ledgerline", ["2019-03", "2022-03"], true, [[resume.link, 3, listed]]);
  cert("Stock counts", "Ledgerline", ["2020", null], false, [[resume.link, 3, listed], [letter.link, 1, "Marlo Quill holds Stock counts"]]);
  cert("First aid", null, [null, null], false, [[resume.link, 4, "Also: First aid"]]);
  cert("Harbour safety 4", "Thistledown", ["2021-09", null], false, [[resume.link, 4, "Harbour safety 4 from Thistledown"]]);
  cert("Kiln firing", "Ember Guild", ["2018-02", "2021-02"], false, [[list.link, 2, "On the list: Kiln firing"], [sealed.link, 1, "Marlo Quill passed Kiln firing in Feb 2018"]], "EG-4471");
  db.close();
  addOwnFact(home, { do: "fact", kind: "certification", name: "Ferry radio", issuer: "Gullwing Ferries", from: "2016" }, { now });
  suggest(home, { source: `${letter.link}#line=2`, change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: "Thistledown", from: "2021-09" }, passage: "They passed Harbour safety 5 at Thistledown." }, { now });
  holdPaper(home, sealed.id);
  if (scenario === "record-certificates-mirror") {
    const mirrored = new DatabaseSync(twinDbPath(home));
    setMeta(mirrored, "mode", "mirror");
    mirrored.close();
  }
}

// The own button (rt-87): a copy of a made-up GigRadar whose program goes on collecting. "own-asked": it has asked Sosia
// before, and its folder gives no sign.
let gigradar: { source: string; gigradar: string } | undefined;
if (scenario === "own" || scenario === "own-asked") {
  fs.mkdirSync(demoParent, { recursive: true });
  gigradar = makeGigradar(demoParent, { slow: 1500, sign: scenario === "own" });
  copyOf(home, gigradar);
  if (scenario === "own-asked") {
    const db = new DatabaseSync(gigradar.source);
    db.exec("CREATE TABLE sosia_switch (id INTEGER PRIMARY KEY, mode TEXT, checked_at TEXT)");
    db.close();
  }
}

// No real Heimdall is ever asked: it is looked for on a port nothing listens on.
const noHeimdall = http.createServer();
const heimdallPort = await listen(noHeimdall);
await new Promise((resolve) => noHeimdall.close(resolve));

// Only "first" is a clean computer: everywhere else the opening was seen already (after the twin is made: makeDemo wants an empty folder).
// The website's pages (rt-70): made-up sites answered here, never the internet.
let sites: { pageRequest: PageRequest; pageLookup: PageLookup } | undefined;
if (scenario.startsWith("website")) {
  sites = madeUpSites();
  makeDemo({ home, mode: scenario === "website" ? "own" : "mirror" });
  if (scenario === "website") for (const path of ["had.example/", "had.example/orderbase"]) await addPage(home, `https://${path}`, { request: sites.pageRequest, lookup: sites.pageLookup });
}

if (scenario !== "first" && scenario !== "journey") markOpeningSeen(home);
const session = new Session();
const files = fileURLToPath(new URL("../dist/", import.meta.url));
// Never the real claude command either: a path where nothing is.
let desktop;
if (scenario === "desktop") {
  const chosen = path.join(demoParent, "Robin");
  createTwin(twinDbPath(chosen), "own").close();
  let invalid = true;
  desktop = installed({ HOME: demoParent, SOSIA_CONFIG: path.join(demoParent, "config"), SOSIA_EXEC: "/example/Sosia", SOSIA_TRAY: "1" }, "linux", async () => {
    if (!invalid) return chosen;
    invalid = false;
    return home;
  });
}
const server = await startServer({ ...sites, desktop, home, demoHome, session, files, ollamaAddress: `http://127.0.0.1:${ollamaPort}`, heimdallAddress: `http://127.0.0.1:${heimdallPort}`, claude: { file: path.join(home, "no-such-claude"), args: [] }, ...(scenario === "chat" || scenario === "one-paper" ? { chatEngine: () => scripted } : {}), ...(scenario.startsWith("auto-") ? { passesOpen: true } : {}) });
process.stdout.write(`${JSON.stringify({ url: server.url, code: session.pageCode, typed: session.typedCode, demoHome, ...(gigradar ? { gigradar: { ...gigradar, home } } : {}), ...(readerAddress ? { readerAddress } : {}), ...(expectedRead !== undefined ? { expectedRead } : {}), ...(links ? { links } : {}), ...(sites ? { pid: process.pid, folders: [home, demoParent] } : {}) })}\n`);

const stop = async () => {
  await server.close();
  standIn?.closeAllConnections();
  standIn?.close();
  reader?.closeAllConnections();
  reader?.close();
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(demoParent, { recursive: true, force: true });
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
