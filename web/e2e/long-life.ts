// A long made-up life for the timeline: many jobs, each with its projects, technologies and papers.
// "long-life" is the size a real one has (30 jobs, 130 projects); "long-life-speed" is for measuring.
import { DatabaseSync } from "node:sqlite";

import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../../src/graph/store.ts";
import { createTwin, twinDbPath } from "../../src/home.ts";
import { addDocument } from "../../src/record.ts";
import { sayYes } from "../../src/yes.ts";

const FIRMS = [
  "Hollowbrook Tools", "Bramblewick Cycles", "Larkspur Maps", "Thistledown Tools", "Corrigan & Vale Print", "Marrow Lane Press", "Quillfeather Books",
  "Tidewater Clocks", "Osprey Yard", "Fernhollow Radio", "Gristmill Theatre", "Applecart Deliveries", "Nettlebed Farm", "Gullwing Ferries", "Lantern Guild",
  "Dovecote Ferries", "Tansy & Rook", "Hobnail Bakery", "Saltmarsh Signals", "Copperleaf Press", "Foxglove Instruments", "Kestrel Lane Studio", "Millrace Water",
  "Juniper Freight", "Ostler & Finch", "Pinderwick Post", "Ravensholt Glass", "Silverbirch Looms", "Umber Kilnworks", "Wickerby Boats",
];
const TITLES = [
  "Lead builder", "Systems developer", "Senior software developer", "Workshop manager", "Order desk", "Release engineer", "Map data developer", "Night operator",
  "Interim operations lead for order systems and print automation", "Shop assistant", "Typesetter", "Support engineer",
];
const WHAT = ["Order", "Harbour", "Route", "Coastal", "Parcel", "Ferry", "Kiln", "Canal", "Station", "Quay", "Mooring", "Tide", "Ledger", "Archive", "Loom"];
const THING = ["desk", "map pack", "planner", "index", "labels", "booklet", "atlas", "survey", "signs", "directory"];
const TECHS = [
  "TypeScript", "SQL", "Python", "Git", "Docker", "React", "Node.js", "PostgreSQL", "Orderbase", "Ledgerline", "Perl", "Linux", "CSS", "HTML", "Redis", "Kafka",
  "Go", "Rust", "Bash", "GraphQL", "Nginx", "Ansible", "Lua", "Awk", "SQLite", "Terraform", "Kubernetes", "Jenkins", "Prometheus", "Grafana", "Vue", "Java", "C", "Make",
];

export function makeLongLife(home: string, { jobs, projects, skills }: { jobs: number; projects: number; skills: number }): void {
  createTwin(twinDbPath(home), "own").close();
  const papers = Array.from({ length: 12 }, (_, i) => addDocument(home, { name: `work-notes-${String(i + 1).padStart(2, "0")}.txt`, text: `Made-up notes ${i + 1} about the work.` }));
  const db = new DatabaseSync(twinDbPath(home));
  const at = { db, now: "2026-06-01T09:00:00.000Z" }, yes = { now: "2026-06-01T10:00:00.000Z" };
  const from = (i: number) => ({ sourceKind: "document" as const, source: `${papers[i % papers.length]!.link}#line=1`, passage: "Made-up notes about the work." });
  db.exec("BEGIN");
  const tools = Array.from({ length: skills }, (_, i) => upsertCareerNode({ kind: "skill", name: TECHS[i] ?? `Made-up tool ${i + 1}`, confirmationState: "inferred" }, at).id);
  const firms: number[] = [];
  const works: Array<{ role: number; firm: number; from: number; to: number }> = [];
  for (let j = 0; j < jobs; j += 1) {
    // Every sixth job is a second one at the firm before it, and overlaps it.
    const again = j % 6 === 5;
    if (!again) firms.push(upsertCareerNode({ kind: "employer", name: FIRMS[firms.length] ?? `Made-up firm ${j + 1}`, confirmationState: "owner_confirmed" }, at).id);
    const firm = firms.at(-1)!, begins = 2024 - Math.floor((j * 28) / jobs), ends = begins + 1 + (j % 3);
    // A few are known by the year only, a few without an end, two are still going.
    const bare = j % 7 === 3, open = j % 11 === 8;
    const role = upsertCareerNode({
      kind: "role", name: `${TITLES[j % TITLES.length]!}${j >= TITLES.length ? ` ${Math.floor(j / TITLES.length) + 1}` : ""}`,
      validFrom: bare ? String(begins) : `${begins}-0${1 + (j % 9)}`, validTo: j < 2 || open ? null : bare ? String(begins) : `${ends}-0${1 + (j % 8)}`,
      ...(j < 2 ? { attributes: { end: "Present" } } : {}), confirmationState: j % 4 === 2 ? "inferred" : "owner_confirmed",
    }, at).id;
    linkCareerNodes({ fromId: role, toId: firm, relation: "role_at", confirmationState: "owner_confirmed" }, at);
    for (let s = 0; s <= j % 5; s += 1) {
      addCareerEvidence({ nodeId: role }, from(j + s), at);
      addCareerEvidence({ nodeId: firm }, from(j + s), at);
    }
    if (j % 4 !== 2) sayYes(db, role, yes);
    if (!again) sayYes(db, firm, yes);
    works.push({ role, firm, from: begins, to: Math.max(begins, j < 2 ? 2026 : ends) });
  }
  const use = (work: number, tool: number, i: number) => {
    const tie = linkCareerNodes({ fromId: work, toId: tool, relation: "uses_skill", confirmationState: "inferred" }, at);
    addCareerEvidence({ edgeId: tie.id }, from(i), at);
  };
  for (let p = 0; p < projects; p += 1) {
    // The first jobs have the most.
    const job = works[p % 4 === 0 ? p % 3 : p % jobs]!;
    const id = upsertCareerNode({ kind: "project", name: `${WHAT[p % WHAT.length]!} ${THING[Math.floor(p / WHAT.length)] ?? `plan ${p}`}`, ...(p % 3 ? { validFrom: `${job.from}-02`, validTo: `${job.from}-11` } : {}), confirmationState: p % 5 ? "owner_confirmed" : "inferred" }, at).id;
    linkCareerNodes({ fromId: id, toId: job.firm, relation: "part_of", confirmationState: "owner_confirmed" }, at);
    for (let s = 0; s <= p % 3; s += 1) addCareerEvidence({ nodeId: id }, from(p + s), at);
    if (p % 5) sayYes(db, id, yes);
    for (let t = 0; t < p % 4; t += 1) use(id, tools[(p * 5 + t * 3) % Math.min(tools.length, TECHS.length)]!, p + t);
  }
  tools.forEach((tool, i) => {
    use(works[i % jobs]!.role, tool, i);
    if (i % 3 === 0) use(works[(i * 7 + 1) % jobs]!.role, tool, i + 1);
  });
  db.exec("COMMIT");
  db.close();
}
