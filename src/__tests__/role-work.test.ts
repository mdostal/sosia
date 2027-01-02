import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addCareerEvidence, invalidateCareerEdge, linkCareerNodes, upsertCareerNode } from "../graph/store.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { opened, type Opened, type OpenedLine } from "../opened.ts";
import { listFacts, type FactRow } from "../owner.ts";
import { holdPaper } from "../paper-hold.ts";
import { addDocument } from "../record.ts";

// The window's own sentences (web/src/parts/head-words.ts), loaded by a computed path so that the root typecheck does not follow it.
interface Words {
  headOf(page: Opened, canAnswer: boolean): { when: string; parts: Array<{ text: string }>; ties: Array<{ before: string; links: Array<{ name: string; link: string }> }> };
  emptyWords(page: Opened, hasConflict: boolean): { none: string | null; ownWord: string | null };
}
let words: Words;
let dir: string;
beforeAll(async () => {
  words = (await import(new URL("../../web/src/parts/head-words.ts", import.meta.url).href)) as Words;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-role-work-"));
});
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

type Kind = Parameters<typeof upsertCareerNode>[0]["kind"];
type Relation = "role_at" | "part_of" | "uses_skill" | "client_of";
const yes = { confirmationState: "owner_confirmed" as const };

function twin(name: string): { home: string; db: DatabaseSync } {
  const home = path.join(dir, name);
  createTwin(twinDbPath(home), "own").close();
  const db = new DatabaseSync(twinDbPath(home));
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  return { home, db };
}

let serial = 0;
const node = (db: DatabaseSync, kind: Kind, name: string) => upsertCareerNode({ kind, name, identityKey: `k${++serial}`, ...yes }, { db }).id;
const tie = (db: DatabaseSync, fromId: number, toId: number, relation: Relation) => linkCareerNodes({ fromId, toId, relation, ...yes }, { db }).id;

const idOf = (line: OpenedLine) => Number(line.link.split("/")[1]);
/** Every id on the page by group kind: at the top, under an employer, and under a project. */
function onPage(page: Opened) {
  const outer = (kind: string) => page.groups.filter((g) => g.kind === kind).flatMap((g) => g.lines.map(idOf));
  const inner = (kind: string) => page.groups.flatMap((g) => g.lines.flatMap((l) => (l.under ?? []).filter((u) => u.kind === kind).flatMap((u) => u.lines.map(idOf))));
  return { outer, inner, all: (kind: string) => new Set([...outer(kind), ...inner(kind)]) };
}
const rowOf = (rows: FactRow[], id: number) => rows.find((r) => r.link === `sosia:fact/${id}`)!;
function allRows(db: DatabaseSync): FactRow[] {
  const rows: FactRow[] = [];
  let after: string | undefined;
  do {
    const page = listFacts(db, { kind: "role", limit: 100, ...(after ? { after } : {}) });
    rows.push(...page.items);
    after = page.next ?? undefined;
  } while (after);
  return rows;
}

function read<T>(name: string, write: (db: DatabaseSync, home: string) => T, check: (db: DatabaseSync, ids: T) => void): void {
  const { home, db } = twin(name);
  let ids: T;
  try {
    ids = write(db, home);
  } finally {
    db.close();
  }
  const r = openTwin(home);
  try {
    check(r, ids);
  } finally {
    r.close();
  }
}

describe("a role's work, the same in the list and on its page (rt-82, review of 569e987b)", () => {
  it("shows what a role's own project used also where no employer is on file", () => {
    read(
      "no-employer",
      (db) => {
        const role = node(db, "role", "Consultant");
        const project = node(db, "project", "Shuttle");
        const rust = node(db, "skill", "Rust");
        const client = node(db, "client", "Tansy");
        tie(db, project, role, "part_of");
        tie(db, project, rust, "uses_skill");
        tie(db, project, client, "part_of");
        return { role, project, rust, client };
      },
      (db, ids) => {
        const page = onPage(opened(db, ids.role)!);
        expect(page.inner("technologies")).toEqual([ids.rust]);
        expect(page.inner("clients")).toEqual([ids.client]);
        expect(rowOf(allRows(db), ids.role)).toMatchObject({ projects: 1, technologies: 1, clients: 1 });
      },
    );
  });

  it("neither shows nor counts at the employer what another role there has", () => {
    read(
      "colleague",
      (db) => {
        const emp = node(db, "employer", "Loomworks");
        const weaver = node(db, "role", "Weaver");
        const dyer = node(db, "role", "Dyer");
        tie(db, weaver, emp, "role_at");
        tie(db, dyer, emp, "role_at");
        const shuttle = node(db, "project", "Shuttle");
        tie(db, shuttle, emp, "part_of");
        tie(db, shuttle, dyer, "part_of");
        const rust = node(db, "skill", "Rust");
        tie(db, emp, rust, "uses_skill");
        tie(db, dyer, rust, "uses_skill");
        return { weaver, dyer };
      },
      (db, ids) => {
        expect(opened(db, ids.weaver)!.groups.map((g) => g.kind)).toEqual(["employers"]);
        const rows = allRows(db);
        expect(rowOf(rows, ids.weaver)).toMatchObject({ projects: 0, technologies: 0 });
        expect(rowOf(rows, ids.dyer)).toMatchObject({ projects: 1, technologies: 1 });
      },
    );
  });

  it("says a piece of two employers once, under the first, with both named", () => {
    read(
      "two-employers",
      (db) => {
        const first = node(db, "employer", "Harbor");
        const second = node(db, "employer", "Harbor");
        const role = node(db, "role", "Mate");
        const berths = node(db, "project", "Berths");
        const zig = node(db, "skill", "Zig");
        const kit = node(db, "skill", "Kit");
        const tansy = node(db, "client", "Tansy");
        const rope = node(db, "skill", "Rope");
        for (const emp of [first, second]) {
          tie(db, role, emp, "role_at");
          tie(db, berths, emp, "part_of");
          tie(db, emp, kit, "uses_skill");
          tie(db, emp, tansy, "client_of");
        }
        tie(db, berths, zig, "uses_skill");
        tie(db, second, rope, "uses_skill");
        return { first, second, role, berths, zig, kit, tansy, rope };
      },
      (db, ids) => {
        const tree = opened(db, ids.role)!;
        const page = onPage(tree);
        expect(page.outer("projects")).toEqual([ids.berths]);
        expect(page.inner("technologies")).toEqual([ids.zig]);
        expect(page.outer("technologies")).toEqual([ids.kit, ids.rope]);
        expect(page.outer("clients")).toEqual([ids.tansy]);
        const parts = tree.groups.filter((g) => g.at !== undefined);
        expect([...new Set(parts.map((g) => g.atId))]).toEqual([ids.first, ids.second]);
        for (const line of parts.filter((g) => g.atId === ids.first).flatMap((g) => g.lines)) expect(line.ats).toEqual(["Harbor", "Harbor"]);
        expect(parts.filter((g) => g.atId === ids.second).flatMap((g) => g.lines).map((l) => l.ats)).toEqual([undefined]);
        expect(rowOf(allRows(db), ids.role)).toMatchObject({ projects: 1, technologies: 3, clients: 1 });
      },
    );
  });

  it("says the kind where two technologies of one name stand in one list", () => {
    read(
      "one-name",
      (db) => {
        const role = node(db, "role", "Mate");
        const skill = node(db, "skill", "Queues");
        const concept = node(db, "concept", "Queues");
        const rust = node(db, "skill", "Rust");
        for (const t of [skill, concept, rust]) tie(db, role, t, "uses_skill");
        return { role, skill, concept };
      },
      (db, ids) => {
        const lines = opened(db, ids.role)!.groups.find((g) => g.kind === "technologies")!.lines;
        expect(Object.fromEntries(lines.map((l) => [idOf(l), l.sameName]))).toMatchObject({ [ids.skill]: "skill", [ids.concept]: "concept" });
        expect(lines.find((l) => l.name === "Rust")!.sameName).toBeUndefined();
        const list = rowOf(allRows(db), ids.role).technologyList!;
        expect(list.kinds!.filter(Boolean).sort()).toEqual(["concept", "skill"]);
      },
    );
  });

  it("agrees with its own record of the ties on 200 made-up careers", { timeout: 10_000 }, () => {
    // A small seeded generator: the same careers on every run.
    let seed = 20270101;
    const roll = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    type Made = { from: number; to: number; relation: Relation; shown: boolean; held: boolean };
    type Career = { roles: number[]; ties: Made[]; kinds: Map<number, Kind> };
    // Forty twins of five: a page reads its whole twin, so a large one would only be slow.
    let checked = 0;
    let sentences = 0;
    for (let batch = 0; batch < 40; batch += 1) read(
      `generated-${batch}`,
      (db, home) => {
        const paper = addDocument(home, { name: "sealed.txt", text: "Nothing to see." });
        const careers: Career[] = [];
        db.exec("BEGIN");
        for (let c = batch * 5; c < batch * 5 + 5; c += 1) {
          const kinds = new Map<number, Kind>();
          const ties: Made[] = [];
          const make = (kind: Kind, name: string) => {
            const id = node(db, kind, name);
            kinds.set(id, kind);
            return id;
          };
          const join = (from: number, to: number, relation: Relation) => {
            if (ties.some((t) => t.from === from && t.to === to && t.relation === relation)) return;
            const fate = roll(12);
            // 0: withdrawn. 1: not confirmed, and its only paper is held. The others are shown.
            const id = fate === 1 ? linkCareerNodes({ fromId: from, toId: to, relation }, { db }).id : tie(db, from, to, relation);
            if (fate === 0) invalidateCareerEdge(id, { db });
            if (fate === 1) addCareerEvidence({ edgeId: id }, { sourceKind: "document", source: `${paper.link}#line=1`, passage: "Nothing to see." }, { db });
            ties.push({ from, to, relation, shown: fate > 1, held: fate === 1 });
          };
          const employers = Array.from({ length: roll(3) }, () => make("employer", roll(3) ? `Firm ${c}` : "Harbor"));
          const role = make("role", "Mate");
          const colleague = roll(2) ? make("role", "Mate") : undefined;
          const roles = colleague === undefined ? [role] : [role, colleague];
          for (const r of roles) for (const e of employers) if (r === role || roll(3)) join(r, e, "role_at");
          const parents = [...roles, ...employers];
          const projects = Array.from({ length: roll(4) }, () => make("project", "Berths"));
          for (const p of projects) {
            for (const parent of parents) if (!roll(3)) join(p, parent, "part_of");
          }
          for (const [kind, relation] of [["skill", "uses_skill"], ["skill", "uses_skill"], ["concept", "uses_skill"], ["skill", "uses_skill"], ["client", "client_of"], ["client", "client_of"]] as const) {
            if (!roll(5)) continue;
            const piece = make(kind, kind === "client" ? "Tansy" : roll(2) ? "Queues" : "Rust");
            for (const holder of [...parents, ...projects]) if (!roll(4)) join(holder, piece, relation);
          }
          careers.push({ roles, ties, kinds });
        }
        db.exec("COMMIT");
        holdPaper(home, paper.id);
        return careers;
      },
      (db, careers) => {
        const rows = new Map(allRows(db).map((row) => [Number(row.link.split("/")[1]), row]));
        /** What the page of any piece says, against the ties the generator wrote. */
        const every = new Map(listFacts(db, { limit: 200 }).items.map((row) => [Number(row.link.split("/")[1]), row]));
        const headSays = (id: number, { ties, kinds }: Career, tree = opened(db, id)) => {
          const label = `piece ${id}`;
          const kind = kinds.get(id)!;
          const page = tree;
          if (!page) return;
          const row = every.get(id)!;
          const head = words.headOf(page, true);
          const empty = words.emptyWords(page, false);
          const said = [head.when, ...head.parts.map((p) => p.text), ...head.ties.map((t) => t.before), empty.none, empty.ownWord].filter(Boolean).join(" | ");
          const shown = ties.filter((t) => t.shown);
          const ends = (t: Made) => [t.from, t.to];
          const other = (t: Made) => (t.from === id ? t.to : t.from);
          // Sources: the number said is the row's. The generator puts no paper behind any piece or shown tie.
          expect(page.head.sources, label).toBe(row.sources);
          expect(row.sources, label).toBe(0);
          expect(said, label).not.toMatch(/agree|1 source|one source|named by/i);
          expect(said, label).not.toMatch(/freelance/i);
          if (kind === "role") {
            const employed = shown.some((t) => t.relation === "role_at" && t.from === id);
            expect(head.when.includes("mployer not on file"), label).toBe(!employed);
          }
          const tied = ties.filter((t) => ends(t).includes(id));
          const heldTie = tied.some((t) => t.held);
          if (kind === "skill" || kind === "concept") {
            const places = new Set<number>();
            for (const t of shown.filter((t) => ends(t).includes(id) && t.relation === "uses_skill")) {
              const work = other(t);
              if (kinds.get(work) === "employer") places.add(work);
              else {
                const at = shown.filter((e) => e.from === work && (e.relation === "role_at" || e.relation === "part_of") && kinds.get(e.to) === "employer").map((e) => e.to);
                for (const p of at.length ? at : [work]) places.add(p);
              }
            }
            const linked = head.ties.flatMap((t) => t.links.map((l) => Number(l.link.split("/")[1])));
            expect(linked.sort((a, b) => a - b), label).toEqual([...places].sort((a, b) => a - b));
            const jobs = [...places].every((p) => kinds.get(p) === "employer");
            if (places.size) expect(head.ties[0]!.before, label).toBe(jobs ? `Used at ${places.size} ${places.size === 1 ? "job" : "jobs"}:` : "Used in:");
            expect(/not tied to any work/i.test(said), label).toBe(places.size === 0 && !heldTie);
            expect(said.includes("Where you used it is not shown"), label).toBe(places.size === 0 && heldTie);
          }
          if (kind === "client") {
            const holders = new Set(shown.filter((t) => ends(t).includes(id)).map(other));
            const named = new Set(head.ties.map((t) => Number(t.links[0]!.link.split("/")[1])));
            for (const holder of holders) {
              if (kinds.get(holder) === "project") expect(named.has(holder), `${label} project ${holder}`).toBe(true);
              if (kinds.get(holder) === "employer") expect(head.ties.some((t) => t.before === "A client at" && t.links[0]!.link === `sosia:fact/${holder}`), label).toBe(true);
            }
            expect(head.ties.length, label).toBe(holders.size);
          }
          expect(empty.none === null || (kind === "employer" ? !said.includes("Used") : tied.every((t) => !t.shown && !t.held)), label).toBe(true);
          if (empty.ownWord) expect(page.fact.state, label).toBe("yes");
          sentences += 1;
        };
        for (const career of careers) {
          const { roles, ties, kinds } = career;
          const shown = ties.filter((t) => t.shown);
          const isA = (id: number, ...k: string[]) => k.includes(kinds.get(id)!);
          const TECH = ["skill", "concept"];
          const held = (id: number) => shown.filter((t) => (t.from === id || t.to === id) && t.relation !== "part_of" && t.relation !== "role_at").map((t) => (t.from === id ? t.to : t.from));
          const heldOf = (id: number) => [...held(id), ...shown.filter((t) => t.relation === "part_of" && t.from === id && isA(t.to, "client")).map((t) => t.to)];
          const projectsAt = (id: number) => shown.filter((t) => t.relation === "part_of" && t.to === id && isA(t.from, "project")).map((t) => t.from);
          const employersOf = (role: number) => shown.filter((t) => t.relation === "role_at" && t.from === role).map((t) => t.to);
          const own = (role: number) => {
            const projects = projectsAt(role);
            return new Set([...projects, ...heldOf(role), ...projects.flatMap(heldOf)]);
          };
          for (const role of roles) {
            const mine = own(role);
            const expected = new Set(mine);
            for (const emp of employersOf(role)) {
              const theirs = new Set(roles.filter((r) => r !== role && employersOf(r).includes(emp)).flatMap((r) => [...own(r)]));
              const projects = projectsAt(emp).filter((p) => !mine.has(p) && !theirs.has(p));
              for (const id of [...projects, ...heldOf(emp), ...projects.flatMap(heldOf)]) if (!theirs.has(id)) expected.add(id);
            }
            const tree = opened(db, role)!;
            const page = onPage(tree);
            const label = `role ${role}`;
            const got = [...page.all("projects"), ...page.all("technologies"), ...page.all("clients")];
            expect(got.sort((a, b) => a - b), label).toEqual([...expected].sort((a, b) => a - b));
            const row = rows.get(role)!;
            expect([row.projects, row.technologies, row.clients], label).toEqual([page.all("projects").size, page.all("technologies").size, page.all("clients").size]);
            expect([...expected].filter((id) => isA(id, ...TECH)).length, label).toBe(row.technologies);
            // Nothing stands twice: once in the role's and employers' lists, and then not under a project too.
            for (const kind of ["projects", "technologies", "clients"]) {
              const outer = page.outer(kind);
              expect(new Set(outer).size, `${label} ${kind}`).toBe(outer.length);
              const inner = new Set(page.inner(kind));
              expect(outer.filter((id) => inner.has(id)), `${label} ${kind}`).toEqual([]);
            }
            checked += 1;
          }
          // Each role's head, and every piece of every fifth career: a page read for each of the 2,400 would take too long.
          for (const id of kinds.keys()) if (roles.includes(id) || (careers.indexOf(career) % 5 === 0)) headSays(id, career);
        }
      },
    );
    expect(checked).toBeGreaterThan(250);
    expect(sentences).toBeGreaterThan(500);
  });
});

describe("the head of an opened page says only what is so (rt-82, review of 4aab964c)", () => {
  const paper = (db: DatabaseSync, home: string, target: { nodeId: number } | { edgeId: number }, name: string) => {
    const doc = addDocument(home, { name: `${name}.txt`, text: `${name} at work.` });
    addCareerEvidence(target, { sourceKind: "document", source: `${doc.link}#line=1`, passage: `${name} at work.`, ownerConfirmed: true }, { db });
    return doc;
  };
  const text = (page: Opened) => {
    const head = words.headOf(page, true);
    return [head.when, ...head.parts.map((p) => p.text)].join(" | ");
  };
  const tieText = (page: Opened) => words.headOf(page, true).ties.map((t) => `${t.before} ${t.links.map((l) => l.name).join(", ")}`);

  it("counts the sources that name the fact, not the papers on its page", () => {
    read(
      "own-sources",
      (db, home) => {
        const role = node(db, "role", "Weaver");
        paper(db, home, { nodeId: role }, "Weaver");
        for (const name of ["Shuttle", "Berths"]) {
          const project = node(db, "project", name);
          tie(db, project, role, "part_of");
          paper(db, home, { nodeId: project }, name);
        }
        return { role };
      },
      (db, ids) => {
        const page = opened(db, ids.role)!;
        expect(page.numbered).toHaveLength(3);
        expect(rowOf(allRows(db), ids.role).sources).toBe(1);
        expect(text(page)).toContain("1 source");
        expect(text(page)).not.toContain("agree");
        expect(text(page)).toContain("employer not on file");
        expect(text(page)).not.toContain("freelance");
      },
    );
  });

  it("names a client's project and job, and where a technology was used", () => {
    read(
      "ties",
      (db) => {
        const emp = node(db, "employer", "Larkspur Maps");
        const other = node(db, "employer", "Harbor");
        const project = node(db, "project", "Print orders");
        const client = node(db, "client", "Tansy & Rook");
        const sql = node(db, "skill", "SQLite");
        const unused = node(db, "skill", "Perl");
        tie(db, project, emp, "part_of");
        tie(db, project, client, "part_of");
        tie(db, project, sql, "uses_skill");
        tie(db, other, sql, "uses_skill");
        return { client, sql, unused };
      },
      (db, ids) => {
        const client = opened(db, ids.client)!;
        expect(tieText(client)).toEqual(["A client of Print orders, Larkspur Maps"]);
        expect(text(client)).not.toContain("freelance");
        const sql = opened(db, ids.sql)!;
        expect(tieText(sql)).toEqual(["Used at 2 jobs: Larkspur Maps, Harbor"]);
        expect(text(sql)).not.toMatch(/not tied/i);
        expect(words.emptyWords(sql, false).none).toBeNull();
        expect(text(opened(db, ids.unused)!)).toMatch(/Not tied to any work/);
      },
    );
  });
});

describe("pages by name keep their place (rt-82, review of 569e987b)", () => {
  for (const change of ["delete", "rename"] as const) {
    it(`loses and repeats nothing when the last row of a page is ${change}d before the next`, () => {
      const { home, db } = twin(`cursor-${change}`);
      try {
        const ids = Array.from({ length: 57 }, (_, i) => node(db, "skill", `Skill ${String(i).padStart(2, "0")}`));
        const first = listFacts(db, { kind: "skill", order: "name", limit: 10 });
        const last = Number(first.items.at(-1)!.link.split("/")[1]);
        if (change === "delete") db.prepare("DELETE FROM career_nodes WHERE id = ?").run(last);
        else db.prepare("UPDATE career_nodes SET name = 'zzz' WHERE id = ?").run(last);
        const rest: number[] = [];
        let after = first.next ?? undefined;
        while (after) {
          const page = listFacts(db, { kind: "skill", order: "name", limit: 10, after });
          rest.push(...page.items.map((r) => Number(r.link.split("/")[1])));
          after = page.next ?? undefined;
        }
        // A renamed row may come again at its new place; every other row comes exactly once.
        expect(rest.filter((id) => id !== last)).toEqual(ids.slice(10));
        expect(home).toBeTruthy();
      } finally {
        db.close();
      }
    });
  }
});
