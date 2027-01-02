// Over generated careers, through the server's own reads: each fact is on the chart or in a tray, once,
// and "N jobs have no date" counts what that name says (rt-80).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { employerRows, trayLeft } from "../../web/src/parts/timeline-rows.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/store.ts";
import { createTwin, twinDbPath } from "../home.ts";
import { type FactRow, listFacts } from "../owner.ts";
import { addDocument } from "../record.ts";
import { trays } from "../untied.ts";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-places-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("where each piece of a career stands", () => {
  it("puts every role, project and employer on the chart or in a tray, once", () => {
    const wrong: string[] = [];
    let seen = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let n = seed * 7919;
      const roll = (of: number) => {
        n = (n * 48271) % 2147483647;
        return n % of;
      };
      const home = path.join(dir, String(seed));
      createTwin(twinDbPath(home), "own").close();
      const doc = addDocument(home, { name: "made-up.txt", text: "A made-up career." });
      const db = new DatabaseSync(twinDbPath(home));
      const at = { db, now: "2026-06-01T09:00:00.000Z" };
      const seenIn = { sourceKind: "document" as const, source: `${doc.link}#line=1`, passage: "Made up." };
      const dates = () => {
        const shape = roll(5), year = 2000 + roll(20);
        return { validFrom: shape < 3 ? `${year}-0${1 + roll(9)}` : null, validTo: shape === 0 || shape === 3 ? `${year + 2}` : null };
      };
      const node = (kind: "employer" | "role" | "project", name: string) => {
        const made = upsertCareerNode({ kind, name, ...dates(), confirmationState: "owner_confirmed" }, at);
        addCareerEvidence({ nodeId: made.id }, seenIn, at);
        return made;
      };
      const employers = Array.from({ length: 1 + roll(4) }, (_, i) => node("employer", i === 0 && roll(3) === 0 ? "Freelance" : `Firm ${seed}-${i}`));
      for (let i = 0; i < 9; i++) {
        const kind = roll(3) === 0 ? "project" : "role";
        const work = node(kind, `${kind} ${seed}-${i}`);
        const of = roll(6) === 0 ? 0 : roll(5) === 0 ? 2 : 1;
        const chosen = new Set(Array.from({ length: of }, () => employers[roll(employers.length)]!.id));
        for (const to of chosen) addCareerEvidence({ edgeId: linkCareerNodes({ fromId: work.id, toId: to, relation: kind === "role" ? "role_at" : "part_of", confirmationState: "owner_confirmed" }, at).id }, seenIn, at);
      }

      const facts: Array<FactRow & { employerLinks?: string[] }> = listFacts(db, { kind: ["employer", "role", "project"], limit: 200 }).items.map((f) =>
        f.employerRefs ? { ...f, employers: f.employerRefs.map((r) => r.name), employerLinks: f.employerRefs.map((r) => r.link) } : f,
      );
      const result = employerRows(facts);
      const server = trays(db);
      const inTray = [...trayLeft(server.undated, result.placed), ...server.untied.filter((row) => !row.alsoInYears), ...server.projectsFromRepositories];
      for (const f of facts) {
        seen += 1;
        const places = Number(result.placed.has(f.link)) + inTray.filter((row) => row.link === f.link).length;
        // An employer whose work alone is undated is shown by that work, as the server has it.
        const carried = f.kind === "employer" && places === 0 && facts.some((w) => w.employerLinks?.includes(f.link));
        if (places !== 1 && !carried) wrong.push(`seed ${seed}: ${f.kind} ${f.name} (${f.validFrom}, ${f.validTo}) is in ${places} places`);
        if (f.kind !== "employer" && f.validFrom && !result.placed.has(f.link)) wrong.push(`seed ${seed}: dated ${f.name} is not on the chart`);
      }
      const jobs = trayLeft(server.undated, result.placed).filter((row) => row.kind === "role" || row.kind === "project");
      for (const row of jobs) if (facts.find((f) => f.link === row.link)!.validFrom) wrong.push(`seed ${seed}: ${row.name} counted as without a date`);
      db.close();
    }
    expect(seen).toBeGreaterThan(100);
    expect(wrong.slice(0, 10), `${wrong.length} wrong`).toEqual([]);
  });
});
