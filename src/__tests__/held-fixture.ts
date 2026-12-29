// The held-twin fixture shared by held.test.ts and chat.test.ts: a GigRadar
// database where every field of a held recording, and of the evidence taken
// from it, carries a word with "marker" in it. All people, companies and
// words here are made up.
import { DatabaseSync } from "node:sqlite";

import { addCareerEvidence, invalidateCareerNode, linkCareerNodes, upsertCareerNode, upsertSkillVersion } from "../graph/index.ts";

export const OWNER = "Robin Vale";

const transcript = (...lines: string[]) => `# Call\n\n## Transcript\n\n${lines.join("\n")}\n`;
/** The held turn, quoted word for word by evidence that does not name its recording. */
export const HELD_TURN = "markerspoken the diagnosis came back about the glaze recipe markerquote";

/** Every field of the held recording, and of the evidence taken from it, carries a word with "marker" in it. */
export function gigradarDb(source: string): void {
  const db = new DatabaseSync(source);
  db.exec("PRAGMA synchronous = OFF"); // a throwaway file: waiting for a busy disk after every row took 30 s
  const opts = { db, now: "2026-10-01T00:00:00.000Z" };
  db.exec(`CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, occurred_at TEXT NOT NULL, body TEXT NOT NULL, metadata TEXT NOT NULL, UNIQUE (source, external_id))`);
  const add = db.prepare("INSERT INTO episodes VALUES (?, ?, ?, ?, '2026-10-02T15:00:00Z', ?, ?)");
  add.run(1, "circleback", "open-1", "Studio call", transcript("- [0:10] **Robin Vale:** I fire the kiln on Sundays and glaze stoneware."), JSON.stringify({ url: "https://recordings.example/1" }));
  add.run(2, "circleback", "markerexternal", "markertitle clinic", transcript(`- [0:05] **${OWNER}:** ${HELD_TURN}`, "- [0:09] **Markerspeaker Orr:** markerother words"), JSON.stringify({ url: "https://markerurl.example/2", note: "markermeta" }));
  add.run(3, "mail", "mail-7", "A letter", "Hello", "{}");

  const glazing = upsertCareerNode({ kind: "skill", name: "Glazing", fluencyTier: "proficient", confirmationState: "owner_confirmed" }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "answer", source: "answer:glazing", passage: "I glaze stoneware every week", ownerConfirmed: true }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "document", source: "episode:circleback:markerexternal", passage: "markerevidence glaze chemistry", ownerConfirmed: true }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "owner", source: "owner via MCP", passage: `As I said, ${HELD_TURN}.`, ownerConfirmed: true }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "document", source: "episode:circleback:markergone", passage: "markerlost kiln wash", ownerConfirmed: true }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "document", source: "episode:circleback:open-1", passage: "fires the kiln on Sundays", ownerConfirmed: true }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "document", source: "episode:mail:mail-7", passage: "wrote about celadon", ownerConfirmed: true }, opts);
  const version = upsertSkillVersion({ skillId: glazing.id, version: "cone 6" }, opts);
  addCareerEvidence({ versionId: version.id }, { sourceKind: "document", source: "episode:circleback:markerexternal", passage: "markerversion cone six" }, opts);
  const studio = upsertCareerNode({ kind: "project", name: "Pottery studio" }, opts);
  const edge = linkCareerNodes({ fromId: studio.id, toId: glazing.id, relation: "uses_skill" }, opts);
  addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: "episode:circleback:markerexternal", passage: "markeredge studio glazes" }, opts);

  const fortran = upsertCareerNode({ kind: "skill", name: "Fortran", fluencyTier: "proficient", confirmationState: "owner_confirmed" }, opts);
  addCareerEvidence({ nodeId: fortran.id }, { sourceKind: "answer", source: "answer:fortran", passage: "Fortran solvers for kiln heat flow", ownerConfirmed: true }, opts);
  invalidateCareerNode(fortran.id, {}, { db, now: "2026-10-01T01:00:00.000Z" });
  db.close();
}
