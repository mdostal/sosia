// A made-up GigRadar: its database file, its program folder that says it goes on collecting, and a twin that is a copy
// of it. For the tests of the own button (rt-87), in the server and in the built window. Nobody here is real.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { importGigradar } from "../import-gigradar.ts";

export interface MadeGigradar {
  source: string;
  gigradar: string;
}

export function makeGigradar(root: string, { slow = 0, sign = true }: { slow?: number; sign?: boolean } = {}): MadeGigradar {
  const source = path.join(root, "gigradar.db"), gigradar = path.join(root, "gigradar");
  const db = new DatabaseSync(source);
  for (const [name, confirmed] of [["Soldering", true], ["Kiln building", true], ["Glazing", false]] as const) {
    const skill = upsertCareerNode({ kind: "skill", name, fluencyTier: "working", confirmationState: confirmed ? "owner_confirmed" : "proposed" }, { db });
    addCareerEvidence({ nodeId: skill.id }, { sourceKind: "repo", source: "drone-board", passage: `${name}, done by hand`, ownerConfirmed: confirmed }, { db });
  }
  db.exec(`CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, title TEXT NOT NULL, occurred_at TEXT NOT NULL, body TEXT NOT NULL, metadata TEXT NOT NULL,
      external_id TEXT NOT NULL DEFAULT 'call-1', content_hash TEXT NOT NULL DEFAULT 'made-up-kiln-hash', file_path TEXT, ingested_at TEXT NOT NULL DEFAULT '2026-10-02T16:00:00Z');
    INSERT INTO episodes (id, source, title, occurred_at, body, metadata) VALUES(1,'circleback','Kiln project','2026-10-02T15:00:00Z','# Call\n\n## Transcript\n\n- [0:05] **Robin Vale:** I rebuilt the kiln controller.\n','{}');`);
  db.close();
  fs.mkdirSync(gigradar);
  fs.writeFileSync(path.join(gigradar, "package.json"), JSON.stringify({ scripts: { "sosia:capabilities": "node capabilities.cjs" } }));
  fs.writeFileSync(path.join(gigradar, "capabilities.cjs"), sign ? `setTimeout(() => console.log(JSON.stringify({keepsCollecting:true,version:1})), ${slow})` : "process.exit(1)");
  return { source, gigradar };
}

export function copyOf(home: string, made: MadeGigradar): void {
  importGigradar({ source: made.source, home, ownerNames: ["Robin Vale"] });
}
